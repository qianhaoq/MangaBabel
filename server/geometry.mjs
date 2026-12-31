import sharp from 'sharp'
import { anchorColumns } from './anchors.mjs'
const clamp = (v, l, h) => Math.min(h, Math.max(l, v))
const bounds = (b, w, h) => b.map((n, i) => Math.round((n * (i % 2 ? h : w)) / 1000))
const normalized = (b, w, h) => b.map((n, i) => clamp(Math.round((n * 1000) / (i % 2 ? h : w)), 0, 1000))
const area = (b) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1])
const intersection = (a, b) => [
  Math.max(a[0], b[0]),
  Math.max(a[1], b[1]),
  Math.min(a[2], b[2]),
  Math.min(a[3], b[3]),
]
const quantile = (values, f) => values.sort((a, b) => a - b)[Math.floor((values.length - 1) * f)]
const hex = (rgb) => '#' + rgb.map((n) => n.toString(16).padStart(2, '0')).join('')
// Some vision models return a continued sentence twice, once as a single
// block and again in its actual balloons. Only drop the long copy when the
// remainder already has its own location. Never merge repeated dialogue in
// different positions, or infer duplicates just from the translation.
export function distinctCaptions(blocks) {
  const text = blocks.map((b) => b.text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''))
  return blocks.filter((line, i) => {
    if (!line.box || !text[i]) return true
    return !blocks.some((other, j) => {
      if (i === j || !other.box || !text[j]) return false
      const overlap = area(intersection(line.box, other.box))
      if (overlap < 0.78 * Math.max(area(line.box), area(other.box))) return false
      if (text[i] === text[j]) return !!other.zh && (!line.zh || j < i)
      if (text[j].length < 3 || !other.zh) return false
      const rest = text[i].startsWith(text[j])
        ? text[i].slice(text[j].length)
        : text[i].endsWith(text[j])
          ? text[i].slice(0, -text[j].length)
          : ''
      return (
        rest.length >= 3 &&
        blocks.some(
          (part, k) =>
            k !== i &&
            k !== j &&
            part.box &&
            part.zh &&
            text[k] === rest &&
            !area(intersection(part.box, line.box))
        )
      )
    })
  })
}

/** Group substantially overlapping lines, then read each group right to left.
 * Distinct rows keep their order, regardless of the order in the OCR reply. */
export function readingOrder(blocks) {
  if (blocks.some((b) => !b.box)) return blocks
  const gap = (items, axis) => {
    const ordered = [...items].sort((a, b) => a.box[axis] - b.box[axis])
    let edge = 0,
      best = 0,
      split = 0
    for (const [i, item] of ordered.entries()) {
      if (i && item.box[axis] - edge > best) {
        best = item.box[axis] - edge
        split = i
      }
      edge = Math.max(edge, item.box[axis + 2])
    }
    const parts = [ordered.slice(0, split), ordered.slice(split)]
    return { size: best, parts: axis ? parts : parts.reverse() }
  }
  const order = (items) => {
    if (items.length < 2) return items
    const across = gap(items, 0),
      down = gap(items, 1)
    if (down.size > 43) return down.parts.flatMap(order)
    if (across.size > 92) return across.parts.flatMap(order)
    if (down.size > 15) return down.parts.flatMap(order)
    if (across.size > 0) return across.parts.flatMap(order)
    return items.sort((a, b) =>
      Math.abs(a.box[1] - b.box[1]) > 35 ? a.box[1] - b.box[1] : b.box[2] - a.box[2]
    )
  }
  return order([...blocks]).sort(
    (a, b) => Number(/^(chapter|第)\s*\d+/i.test(b.text)) - Number(/^(chapter|第)\s*\d+/i.test(a.text))
  )
}
function colorAt(data, i) {
  return [data[i], data[i + 1], data[i + 2]]
}
function panel(data, w, h, box) {
  const [l, t, r, d] = box
  const sample = []
  for (let y = t; y < d; y += Math.max(1, Math.floor((d - t) / 17))) {
    for (let x = l; x < r; x += Math.max(1, Math.floor((r - l) / 13)))
      sample.push(colorAt(data, (y * w + x) * 3))
  }
  if (sample.length < 5) return
  const bg = [0, 1, 2].map((i) =>
    quantile(
      sample.map((s) => s[i]),
      0.68
    )
  )
  const lum = bg[0] * 0.3 + bg[1] * 0.59 + bg[2] * 0.11
  if (lum < 178) return
  const colorful = Math.max(...bg) - Math.min(...bg) > 13
  const channelDiff = colorful ? 17 : 29
  const match = (x, y) => {
    const i = (w * y + x) * 3
    return (
      Math.abs(data[i] - bg[0]) <= channelDiff &&
      Math.abs(data[i + 1] - bg[1]) <= channelDiff &&
      Math.abs(data[i + 2] - bg[2]) <= channelDiff
    )
  }
  // Find a connected paper-coloured area starting near the centre of the
  // predicted text. Only accept bounded panels; never expand into white gutters.
  const x1 = Math.max(0, l - Math.ceil(w * 0.16)),
    x2 = Math.min(w, r + Math.ceil(w * 0.16))
  const y1 = Math.max(0, t - Math.ceil(h * 0.135)),
    y2 = Math.min(h, d + Math.ceil(h * 0.135))
  const width = x2 - x1,
    height = y2 - y1
  if (width * height > w * h * 0.34) return
  const seen = new Uint8Array(width * height)
  const stack = new Int32Array(width * height)
  const rows = new Int32Array(height),
    cols = new Int32Array(width)
  let start = -1,
    dist = Infinity
  for (let y = t; y < d; y += 3)
    for (let x = l; x < r; x += 3) {
      if (!match(x, y)) continue
      const score = (x - (l + r) / 2) ** 2 + (y - (t + d) / 2) ** 2
      if (score < dist) {
        start = (y - y1) * width + x - x1
        dist = score
      }
    }
  if (start < 0) return
  stack[0] = start
  seen[start] = 1
  let head = 0,
    tail = 1,
    left = x2,
    right = x1,
    top = y2,
    bottom = y1
  function enqueue(index) {
    if (seen[index]) return
    seen[index] = 1
    if (match(x1 + (index % width), y1 + Math.floor(index / width))) stack[tail++] = index
  }
  while (head < tail) {
    const i = stack[head++],
      x = i % width,
      y = Math.floor(i / width)
    if (x === 0 || y === 0 || x === width - 1 || y === height - 1) return
    if (tail > w * h * 0.14) return
    rows[y]++
    cols[x]++
    left = Math.min(left, x + x1)
    right = Math.max(right, x + x1)
    top = Math.min(top, y + y1)
    bottom = Math.max(bottom, y + y1)
    enqueue(i + 1)
    enqueue(i - 1)
    enqueue(i + width)
    enqueue(i - width)
  }
  const pw = right - left + 1,
    ph = bottom - top + 1
  // Reject stray hairs or speech balloon tails along the outside edge.
  const trim = (arr, threshold) => {
    const from = arr.findIndex((n) => n > threshold),
      to = arr.findLastIndex((n) => n > threshold)
    return [from, to]
  }
  const [a, c] = trim(cols, ph * 0.23),
    [b, e] = trim(rows, pw * 0.23)
  if (a < 1 || b < 1) return
  const panel = [a + x1, b + y1, c + x1 + 1, e + y1 + 1]
  const size = area(panel),
    overlap = area(intersection(panel, box))
  if (!size || size > area(box) * 7.5 || overlap < area(box) * 0.64 || tail / size < 0.56) return
  const ratio = tail / size
  const padding = Math.max(2, Math.round(w * 0.005))
  const rect = panel.map((n, i) => n + (i < 2 ? padding : -padding))
  if (area(rect) < area(box) * 0.6) return
  return { rect, ratio, colorful, bg: colorful ? hex(bg) : '#ffffff' }
}

async function sourcePixels(image) {
  const { data, info } = await sharp(image)
    .resize({ width: 1060, height: 1550, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#fff' })
    .removeAlpha()
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true })
  const w = info.width,
    h = info.height
  return { data, w, h }
}

// Layout never merges, drops or rewrites transcripts. Cloud and local
// translation stages keep the same region ID through every correction.
function place({ data, w, h }, blocks, lang, saved) {
  const others = blocks.map((b) => b.box && bounds(b.box, w, h))
  const plates = new Set(),
    upright = new Set(),
    tight = new Set(),
    anchored = new Set()
  if (lang === 'ja' && blocks.some((b) => b.flow)) {
    const grey = new Uint8Array(w * h)
    for (let i = 0; i < grey.length; i++)
      grey[i] = (77 * data[i * 3] + 150 * data[i * 3 + 1] + 29 * data[i * 3 + 2]) >> 8
    for (const [i, rect] of anchorColumns(grey, w, h, blocks, others, upright, tight)) {
      anchored.add(i)
      others[i] = rect
      if (blocks[i].flow === 'horizontal' && !upright.has(i)) plates.add(i)
    }
  }
  const result = blocks.map((b, i) => {
    const original = others[i]
    if (!original || b.fixedBox || b.solid || b.fixedFlow || b.angle) return b
    if (plates.has(i)) return { ...b, box: normalized(original, w, h), kind: 'caption', vertical: false }
    if (tight.has(i)) return { ...b, box: normalized(original, w, h), vertical: true }
    if (b.kind === 'effect' || b.kind === 'display') return b
    const match = panel(data, w, h, original)
    // Uncorroborated boxes get a one-time OCR margin only. Repeated
    // validation must never cause a free-floating box to creep outwards.
    if (saved && !anchored.has(i) && (!match || match.ratio > 0.998)) return b
    const gap = Math.max(3, Math.round(w * 0.006))
    let rect = original.map((n, k) => n + (k < 2 ? -gap : gap))
    let bg = '#ffffff'
    if (match) {
      const box = match.rect
      bg = match.bg
      const rectangular = match.ratio > (match.colorful ? 0.71 : 0.81)
      const padX = rectangular ? 1 : Math.round((box[2] - box[0]) * 0.115)
      const padY = rectangular ? 1 : Math.round((box[3] - box[1]) * 0.115)
      const inside = [box[0] + padX, box[1] + padY, box[2] - padX, box[3] - padY]
      if (area(inside) > area(original) * 0.66) rect = inside
      else rect = intersection(rect, box)
    }
    // Neighbouring lines sometimes share one background, e.g. two connected bubbles.
    if (
      others.some(
        (other, j) =>
          j !== i &&
          other &&
          area(intersection(rect, other)) > area(other) * (anchored.has(i) && anchored.has(j) ? 0 : 0.08)
      )
    ) {
      rect = original
    }
    const [l, t, r, d] = rect
    if (area(rect) < 25) return b
    const box = normalized(rect, w, h)
    if (box[2] - box[0] < 4 || box[3] - box[1] < 4) return b
    return {
      ...b,
      box,
      bg,
      ...(upright.has(i) ? { flow: 'vertical' } : {}),
      vertical: upright.has(i) || (b.flow ? b.flow === 'vertical' : lang === 'ja' && d - t > (r - l) * 1.04),
    }
  })
  // Never introduce a new collision over a user-selected region, including
  // plates and punctuation whose physical match may be far from the estimate.
  const fixed = blocks.filter((b) => b.box && (b.fixedFlow || b.fixedBox || b.solid || b.angle))
  return result.map((b, i) => {
    const initial = blocks[i]
    if (!initial.box || !b.box || b === initial) return b
    if (fixed.some((f) => area(intersection(f.box, b.box)) > area(intersection(f.box, initial.box))))
      return initial
    return b
  })
}

export async function refineLayout(image, blocks, lang) {
  if (!blocks.some((b) => b.box)) return blocks
  return readingOrder(place(await sourcePixels(image), blocks, lang, false))
}

const sameBox = (a, b) => a === b || !!(a && b && a.every((v, i) => b[i] === v))

// Only change coordinates that are independently confirmed by source ink
// or a well-defined panel. The caller receives a draft in the original order.
export async function recalibrateLayout(image, blocks, lang) {
  if (!blocks.some((b) => b.box && !b.fixedBox && !b.solid && !b.fixedFlow)) return blocks
  const pixels = await sourcePixels(image)
  const proposed = place(pixels, blocks, lang, true)
  return blocks.map((b, i) => {
    const box = proposed[i].box
    return sameBox(b.box, box) ? b : { ...b, box }
  })
}
