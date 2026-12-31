import sharp from 'sharp'

// Find distinct areas of flat paper with enclosed lettering. The model still
// reads the text. These geometric candidates only guide a local second look.
const area = ([l, t, r, b]) => Math.max(0, r - l) * Math.max(0, b - t)
function fraction(a, b) {
  const [l, t, r, d] = a,
    [x, y, u, v] = b
  return area([Math.max(l, x), Math.max(t, y), Math.min(r, u), Math.min(d, v)]) / Math.max(1, area(a))
}
function envelope(items) {
  return [0, 1, 2, 3].map((j) => (j < 2 ? Math.min : Math.max)(...items.map((b) => b[j])))
}
function pairedColumns(row, j, cap) {
  if (j < 4 || row.length - j < 4) return false
  const [, t, , b] = envelope(row.slice(0, j))
  const [, y, , d] = envelope(row.slice(j))
  return (
    Math.min(b - t, d - y) > cap * 2.15 && Math.min(b, d) - Math.max(t, y) > 0.65 * Math.max(b - t, d - y)
  )
}
function groups(glyphs, cap, ja) {
  // Two speech balloons may be joined by a neck, or a caption may have
  // two lobes. Split at gaps wider than normal line and word spacing.
  if (glyphs.length < 4 || ja) return [glyphs]
  let best = 0,
    split
  for (const axis of [1, 0]) {
    const row = [...glyphs].sort((a, b) => a[axis] - b[axis])
    const tall = axis === 1 && row.at(-1)[3] - row[0][1] > 13 * cap
    let edge = row[0][axis + 2]
    for (let j = 1; j < row.length; j++) {
      const gap = (row[j][axis] - edge) / cap
      edge = Math.max(edge, row[j][axis + 2])
      const paragraphs = tall && j >= 12 && row.length - j >= 12
      if (gap <= Math.max(1, best)) continue
      if (axis ? gap > (paragraphs ? 1.8 : 1.95) : gap > 1.45 || pairedColumns(row, j, cap)) {
        best = gap
        split = [row.slice(0, j), row.slice(j)]
      }
    }
  }
  return split ? split.flatMap((part) => groups(part, cap, ja)) : [glyphs]
}

// Some publishers draw a single response entirely in punctuation. Use a
// second, tighter threshold to separate the dot from a tilted stroke. Both
// components must be present. Retain the original artwork without repainting.
function printedMarks(box, data, w) {
  const [l, t, r, d] = box,
    width = r - l,
    height = d - t
  const seen = new Uint8Array(width * height),
    groups = []
  for (let y = t; y < d; y++)
    for (let x = l; x < r; x++) {
      const i = (y - t) * width + x - l
      if (seen[i] || data[y * w + x] > 96) continue
      seen[i] = 1
      const q = [i]
      let left = x,
        top = y,
        right = x,
        bottom = y
      for (const k of q) {
        const u = (k % width) + l,
          v = Math.floor(k / width) + t
        left = Math.min(left, u)
        top = Math.min(top, v)
        right = Math.max(right, u)
        bottom = Math.max(bottom, v)
        const extend = (a, b) => {
          const p = (b - t) * width + a - l
          if (a >= l && a < r && b >= t && b < d && !seen[p] && data[b * w + a] <= 96) {
            seen[p] = 1
            q.push(p)
          }
        }
        extend(u - 1, v)
        extend(u + 1, v)
        extend(u, v - 1)
        extend(u, v + 1)
      }
      const dx = right + 1 - left,
        dy = bottom + 1 - top
      if (q.length >= Math.max(4, width * height * 0.003))
        groups.push({
          x: (left + right) / 2,
          y: (top + bottom) / 2,
          dx,
          dy,
          top,
          bottom,
          density: q.length / (dx * dy),
        })
      if (groups.length > 8) return
    }
  const byX = (a, b) => a.x - b.x
  if (
    height < w * 0.01 &&
    groups.length >= 3 &&
    groups.every((b) => b.dy >= height * 0.53 && b.dy < 1.7 * b.dx && b.dx < 1.7 * b.dy && b.density > 0.52)
  ) {
    groups.sort(byX)
    const gap = (groups.at(-1).x - groups[0].x) / (groups.length - 1)
    if (groups.every((g, i) => Math.abs(g.x - groups[0].x - gap * i) < gap * 0.27))
      return '.'.repeat(groups.length)
  }
  if (height < w * 0.024 || !groups.length || groups.length % 2) return
  const dots = groups
    .filter(
      (b) =>
        b.dy >= height * 0.105 &&
        b.dy <= height * 0.345 &&
        b.y > t + height * 0.72 &&
        b.dx >= b.dy * 0.5 &&
        b.dx <= b.dy * 1.33 &&
        b.density > 0.55
    )
    .sort(byX)
  const stems = groups
    .filter(
      (b) => b.top < t + height * 0.12 && b.dy > height * 0.5 && b.dy < height * 0.86 && b.density > 0.2
    )
    .sort(byX)
  if (!stems.length || stems.length !== dots.length || stems.length * 2 !== groups.length) return
  let out = ''
  for (const [i, g] of stems.entries()) {
    const dot = dots[i],
      delta = Math.abs(dot.x - g.x) / g.dy
    if (dot.top - g.bottom > height * 0.19 || g.bottom - dot.top > height * 0.11) return
    if (
      (g.dx < g.dy * 0.54 && delta < 0.2 && g.density > 0.4) ||
      (g.dx <= g.dy * 0.88 && delta > 0.22 && delta < 0.55 && dot.dx > g.dx * 0.37 && g.density > 0.34)
    )
      out += '!'
    else if (
      g.dx >= g.dy * 0.55 &&
      g.dx <= g.dy * 1.15 &&
      delta < 0.15 &&
      dot.dx < g.dx * 0.59 &&
      g.density < 0.68
    )
      out += '?'
    else return
  }
  return out
}

// Short responses are easy to miss on a page and too small for the paragraph
// detector. Require a centred group in its own balloon. This only proposes a
// crop to the local reader, never text or replacement punctuation.
function shortResponse(ink, paper, fill, w, h, data) {
  if (!ink.length || ink.length > 12 || fill < 0.35) return
  const [x, y, u, v] = paper
  const box = envelope(ink)
  const [l, t, r, d] = box
  const width = r - l,
    height = d - t
  if (
    width > w * 0.156 ||
    height > h * 0.112 ||
    width < w * 0.009 ||
    Math.abs(l + r - x - u) > (u - x) * 0.38 ||
    Math.abs(t + d - y - v) > (v - y) * 0.45 ||
    u - x > w * 0.26 ||
    v - y > h * 0.23
  )
    return
  const density = ink.reduce((s, g) => s + g[4], 0) / (height * width)
  if (density < 0.127 || density > 0.75) return
  const heights = ink.map((g) => g[3] - g[1])
  const tallest = Math.max(...heights)
  const dots =
    ink.length >= 3 &&
    height <= w * 0.009 &&
    width > height * 2.1 &&
    ink.every(([left, top, right, bottom]) => Math.abs(right - left - (bottom - top)) < height * 0.6)
  const reaction =
    ink.length <= 8 &&
    tallest >= w * 0.019 &&
    tallest <= w * 0.085 &&
    height <= tallest * 1.65 &&
    width <= height * 2.25 &&
    ink.some((g) => g[2] - g[0] < (g[3] - g[1]) * 0.86)
  const syllable =
    ink.length >= 3 &&
    tallest >= w * 0.013 &&
    tallest < w * 0.049 &&
    height <= tallest * 2.6 &&
    width >= tallest * 1.6 &&
    fill >= 0.51 &&
    heights.filter((a) => a >= tallest * 0.54).length >= 3
  if (!dots && !reaction && !syllable) return
  const pad = Math.round(Math.max(w * 0.009, tallest * 0.41))
  const mark = printedMarks(box, data, w)
  if (!mark && !syllable && ink.length < 3) return
  return {
    box,
    mark,
    crop: [Math.max(l - pad, x), Math.max(t - pad, y), Math.min(r + pad, u), Math.min(d + pad, v)],
  }
}

function findPaper(data, w, h, ja, invert, light = ja ? 230 : 225, collect, locate = false) {
  const size = w * h,
    seen = new Uint8Array(size),
    marks = new Uint8Array(size),
    queue = new Int32Array(size)
  const ink = (i) => (invert ? data[i] > 72 : data[i] < light)
  const zones = []
  let visited = 0
  for (let i = 0; i < size; i++) {
    if (seen[i] || ink(i)) continue
    let head = 0,
      tail = 1,
      left = w,
      right = 0,
      top = h,
      bottom = 0
    queue[0] = i
    seen[i] = 1
    function push(j) {
      if (!seen[j] && !ink(j)) {
        queue[tail++] = j
        seen[j] = 1
      }
    }
    while (head < tail) {
      const j = queue[head++],
        x = j % w,
        y = Math.floor(j / w)
      left = Math.min(left, x)
      top = Math.min(top, y)
      right = Math.max(right, x)
      bottom = Math.max(bottom, y)
      if (x > 0) push(j - 1)
      if (x + 1 < w) push(j + 1)
      if (y > 0) push(j - w)
      if (y + 1 < h) push(j + w)
    }
    const width = right + 1 - left,
      height = bottom + 1 - top
    const fill = tail / (width * height)
    if (
      tail < size * 0.00072 ||
      (!locate && tail > size * 0.15) ||
      width < w * 0.025 ||
      height < h * 0.018 ||
      (!locate && (width > w * 0.62 || height > h * 0.46)) ||
      fill < (locate ? 0.075 : 0.33)
    )
      continue
    // Bound work on nested, noisy artwork independently of model output.
    visited += width * height
    if (visited > size * 4) break
    for (let z = 0; z < tail; z++) marks[queue[z]] = 1
    const glyphs = [],
      isolated = []
    for (let y = top; y <= bottom; y++)
      for (let x = left; x <= right; x++) {
        const j = y * w + x
        if (marks[j]) continue
        let l = w,
          t = h,
          r = 0,
          d = 0,
          k = 0,
          n = 1,
          stroke = 0
        queue[0] = j
        marks[j] = 1
        // Ink connected to the exterior, including diagonal frames, is not text.
        while (k < n) {
          const p = queue[k++],
            u = p % w,
            v = Math.floor(p / w)
          if (invert ? data[p] > 148 : data[p] < 136) stroke++
          l = Math.min(l, u)
          r = Math.max(r, u)
          t = Math.min(t, v)
          d = Math.max(d, v)
          for (let yy = Math.max(v - 1, top); yy <= Math.min(v + 1, bottom); yy++)
            for (let xx = Math.max(u - 1, left); xx <= Math.min(u + 1, right); xx++) {
              const s = yy * w + xx
              if (marks[s]) continue
              marks[s] = 1
              queue[n++] = s
            }
        }
        if (l === left || t === top || r === right || d === bottom) continue
        const cw = r - l + 1,
          ch = d - t + 1
        if (collect && stroke >= Math.max(3, w * w * 0.000005)) isolated.push([l, t, r + 1, d + 1, stroke])
        if (cw < w * 0.002 || ch < w * 0.005 || cw > w * 0.177 || ch > w * 0.074 || stroke < 0.05 * cw * ch)
          continue
        glyphs.push([l, t, r + 1, d + 1, stroke])
      }
    for (let y = top; y <= bottom; y++) marks.fill(0, y * w + left, y * w + right + 1)
    if (collect && isolated.length) collect(isolated, [left, top, right + 1, bottom + 1], fill)
    if (locate || glyphs.length < 2 || glyphs.length > 230) continue
    const heights = glyphs.map((g) => g[3] - g[1]).sort((a, b) => a - b)
    const cap = heights[Math.floor(heights.length * 0.63)]
    if (cap < w * 0.01 || cap > w * 0.045) continue
    const type = glyphs.filter((b) => b[3] - b[1] >= cap * 0.48 && b[3] - b[1] <= cap * 1.65)
    for (const group of groups(type, cap, ja)) {
      if (!group.length) continue
      const box = envelope(group)
      const [l, t, r, d] = box
      if (
        r - l < w * 0.029 ||
        d - t < h * 0.009 ||
        area(box) < size * 0.00039 ||
        r - l > w * 0.36 ||
        d - t > h * 0.33
      )
        continue
      const density = group.reduce((a, g) => a + g[4], 0) / area(box)
      if (density < 0.053 || density > 0.5) continue
      const scale = (b) => b.map((v, i) => Math.round((1000 * v) / (i % 2 ? h : w)))
      // Short fragments can confirm a split, but do not propose them alone
      // unless their paper rectangle is particularly well isolated.
      const reliable =
        fill >= (invert ? 0.6 : 0.51) &&
        cap >= w * 0.012 &&
        cap <= w * 0.035 &&
        area(box) >= size * 0.0012 &&
        d - t >= h * 0.019 &&
        density >= 0.065 &&
        density <= 0.36 &&
        (group.length >= 5 || (group.length >= 3 && fill > 0.7)) &&
        t > h * 0.02 &&
        d < h * 0.97
      const pad = Math.max(2, Math.round(cap * 0.35))
      zones.push({
        box: scale(box),
        crop: scale([
          Math.max(left, l - pad),
          Math.max(top, t - pad),
          Math.min(right + 1, r + pad),
          Math.min(bottom + 1, d + pad),
        ]),
        reliable,
        glyphs: group.length,
      })
    }
  }
  return zones
}
// The locator also needs white paper which runs into the gutter. Isolate
// strokes inside the paper, excluding panel borders connected to the exterior.
export function paperIslands(data, w, h, collect) {
  findPaper(data, w, h, true, false, 230, collect, true)
}
export async function textZones(image, lang) {
  const {
    data,
    info: { width, height },
  } = await sharp(image)
    .resize({ width: 1060, height: 1550, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#fff' })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const brief = []
  const record = (ink, paper, fill) => {
    const candidate = shortResponse(ink, paper, fill, width, height, data)
    if (!candidate) return
    const scale = (b) => b.map((v, i) => Math.round((v * 1000) / (i % 2 ? height : width)))
    brief.push({
      box: scale(candidate.box),
      crop: scale(candidate.crop),
      glyphs: ink.length,
      reliable: true,
      brief: true,
      ...(candidate.mark ? { mark: candidate.mark } : {}),
    })
  }
  const zones = [false, true].flatMap((invert) =>
    findPaper(
      data,
      width,
      height,
      lang === 'ja',
      invert,
      undefined,
      lang === 'en' && !invert ? record : undefined
    )
  )
  // A near-white keyline can leak into the margin at the ordinary cut-off.
  // A stricter pass can recover those panels. It never divides a known one.
  if (lang === 'en') {
    for (const z of findPaper(data, width, height, false, false, 242)) {
      if (!z.reliable) continue
      const same = zones.find((p) => fraction(z.box, p.box) > 0.8 && fraction(p.box, z.box) > 0.8)
      if (same) same.reliable = true
      else if (!zones.some((p) => fraction(z.box, p.box) > 0.16 || fraction(p.box, z.box) > 0.16))
        zones.push(z)
    }
    for (const b of brief) {
      const current = zones.filter((z) => fraction(z.box, b.box) > 0.6 || fraction(b.box, z.box) > 0.6)
      if (current.length === 1 && fraction(current[0].box, b.box) > 0.8) {
        if (!current[0].reliable || fraction(b.box, current[0].box) < 0.88) Object.assign(current[0], b)
      } else if (!current.length) zones.push(b)
    }
  }
  return zones
}
export function planCrops(blocks, zones) {
  const matches = zones.map((zone) => {
    const hits = blocks.flatMap((b, j) =>
      b.box && (fraction(zone.box, b.box) > 0.3 || fraction(b.box, zone.box) > 0.3) ? [j] : []
    )
    return { ...zone, hits }
  })
  const actions = []
  for (const [index, b] of blocks.entries()) {
    if (!b.box || !b.text) continue
    const parts = matches.filter(
      (q) => !q.brief && q.hits.length === 1 && q.hits[0] === index && fraction(q.box, b.box) > 0.51
    )
    if (
      parts.length >= 2 &&
      parts.length <= 5 &&
      (parts.some((z) => z.reliable) || parts.every((z) => z.glyphs >= 10)) &&
      !parts.some((a, j) => parts.some((p, k) => k !== j && fraction(a.box, p.box) > 0.1))
    ) {
      actions.push({ index, boxes: parts.map((p) => p.crop) })
    }
  }
  for (const q of matches) {
    if (q.hits.length || !q.reliable) continue
    if (actions.some((a) => a.boxes.some((p) => fraction(q.box, p) > 0.16 || fraction(p, q.box) > 0.16)))
      continue
    actions.push({
      boxes: [q.crop],
      ...(q.brief ? { brief: true } : {}),
      ...(q.mark ? { mark: q.mark } : {}),
    })
  }
  return actions
}
