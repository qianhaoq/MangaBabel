import type { Patch } from './retouch.ts'

type Rect = [number, number, number, number]

// The model predicts a rectangle for typesetting. Source lettering can run
// beyond that rectangle. On plain paper, paint just the ink islands surrounded
// by the same connected background, never the enclosing contour or its other side.
export function balloonPatch(
  pixels: Uint8ClampedArray,
  lum: Uint8Array,
  hist: Uint32Array,
  w: number,
  h: number,
  rect: Rect,
  pageWidth: number,
  expand: boolean
): Patch | null {
  const [l, t, r, d] = rect
  const area = (r - l) * (d - t)
  if (area < 24) return null
  // Look within the selection, not at its border. Black narration boxes
  // frequently have a white keyline or a notch crossing the model's box.
  let peak = 0
  for (let i = 1; i < 256; i++) if (hist[i] > hist[peak]) peak = i
  if (peak > 68 && peak < 246) return null
  let uniform = 0
  for (let v = Math.max(0, peak - 10); v <= Math.min(255, peak + 10); v++) uniform += hist[v]
  if (uniform < area * 0.43) return null
  const reversed = peak < 100
  const size = w * h
  const marks = new Uint8Array(size)
  const queue = new Int32Array(size)
  const paper = (i: number) => (reversed ? lum[i] < peak + 53 : lum[i] > peak - 44)
  for (let i = 0; i < size; i++) if (paper(i)) marks[i] = 1
  // Four-connected paper and eight-connected ink keep thin sloping borders
  // intact. Select the paper component with the largest area inside the box.
  function spread(start: number, from: number, to: number) {
    let head = 0,
      tail = 0,
      inside = 0
    function push(i: number) {
      if (marks[i] !== from) return
      marks[i] = to
      queue[tail++] = i
    }
    push(start)
    while (head < tail) {
      const i = queue[head++],
        x = i % w,
        y = Math.floor(i / w)
      if (x >= l && x < r && y >= t && y < d) inside++
      if (x) push(i - 1)
      if (x + 1 < w) push(i + 1)
      if (y) push(i - w)
      if (y + 1 < h) push(i + w)
    }
    return inside
  }
  let seed = -1,
    best = 0
  for (let y = t; y < d; y++)
    for (let x = l; x < r; x++) {
      const i = y * w + x
      if (marks[i] !== 1) continue
      const overlap = spread(i, 1, 2)
      if (overlap > best) {
        best = overlap
        seed = i
      }
    }
  if (best < area * 0.36 || seed < 0) return null
  spread(seed, 2, 3)
  const rgb = [0, 0, 0]
  let samples = 0
  for (let i = 0; i < size; i++) {
    if (marks[i] !== 3 || Math.abs(lum[i] - peak) > 2) continue
    for (let k = 0; k < 3; k++) rgb[k] += pixels[4 * i + k]
    samples++
  }
  if (!samples) return null
  for (let k = 0; k < 3; k++) rgb[k] = Math.round(rgb[k] / samples)
  // Preserve tinted paper, halftones and textured art for the normal
  // neighbourhood-based inpainting path.
  if (Math.max(...rgb) - Math.min(...rgb) > 9) return null

  type Island = { start: number; end: number; inside: number; bounds: Rect }
  const islands: Island[] = []
  const display: Island[] = []
  const mask = new Uint8Array(size)
  const coreThreshold = peak - 103
  function core(i: number) {
    return marks[i] === 4 && !mask[i] && lum[i] < coreThreshold
  }
  // Keep the component offsets in a shared queue until painting. The
  // optional second scan reuses this buffer for dense ink inside a fringe.
  function island(i: number, start: number, dense = false) {
    let head = start,
      end = start,
      adjacent = 0
    const label = dense ? 5 : 4
    queue[end++] = i
    marks[i] = label
    let x1 = w,
      x2 = 0,
      y1 = h,
      y2 = 0,
      hits = 0,
      ink = 0
    while (head < end) {
      const j = queue[head++],
        x = j % w,
        y = Math.floor(j / w)
      x1 = Math.min(x1, x)
      x2 = Math.max(x2, x)
      y1 = Math.min(y1, y)
      y2 = Math.max(y2, y)
      if (x >= l && x < r && y >= t && y < d) hits++
      if (Math.abs(lum[j] - peak) > 85) ink++
      for (let yy = Math.max(y - 1, 0); yy <= Math.min(h - 1, y + 1); yy++)
        for (let xx = Math.max(x - 1, 0); xx <= Math.min(w - 1, x + 1); xx++) {
          const p = yy * w + xx
          if (dense && marks[p] === 3) adjacent++
          if (dense ? !core(p) : marks[p] >= 3) continue
          marks[p] = label
          queue[end++] = p
        }
    }
    return { x1, y1, x2, y2, hits, ink, end, adjacent }
  }
  let used = 0
  for (let i = 0; i < size; i++) {
    if (marks[i] >= 3) continue
    const start = used
    const { x1, y1, x2, y2, hits, ink, end } = island(i, start)
    used = end
    if (x1 === 0 || y1 === 0 || x2 === w - 1 || y2 === h - 1 || !ink) continue
    const cw = x2 - x1 + 1,
      ch = y2 - y1 + 1
    if (ink > area * 0.4 || ink < cw * ch * 0.045) continue
    const part: Island = { start, end: used, inside: hits / (used - start), bounds: [x1, y1, x2 + 1, y2 + 1] }
    if (cw > Math.max(pageWidth * 0.17, (r - l) * 0.99) || (cw > ch * 7 && cw > (r - l) * 0.58)) continue
    if (ch > Math.max(pageWidth * 0.073, (d - t) * 0.74) || (ch > cw * 7 && ch > (d - t) * 0.58)) {
      if (
        part.inside > 0.98 &&
        cw < (r - l) * 0.42 &&
        ch > (d - t) * 0.57 &&
        ink > cw * ch * 0.15 &&
        ink < cw * ch * 0.88
      )
        display.push(part)
      continue
    }
    islands.push(part)
  }
  // Tall condensed display lettering can resemble panel dividers. Require
  // several fully enclosed shapes on a common baseline and cap line.
  if (display.length >= 3 && display.length < 80) {
    const tolerance = (d - t) * 0.085
    for (const part of display) {
      const row = display.filter(
        ({ bounds: [, y, , z] }) =>
          Math.abs(y - part.bounds[1]) <= tolerance && Math.abs(z - part.bounds[3]) <= tolerance
      )
      if (row.length >= 3) islands.push(part)
    }
  }
  const letters = islands.filter((s) => s.inside >= 0.5)
  if (!letters.length || islands.length > 600) return null
  const heights = letters.map(({ bounds: [, t, , d] }) => d - t).sort((a, b) => a - b)
  const cap = heights[Math.floor(heights.length * 0.68)]
  const reach = Math.min(pageWidth * 0.048, Math.max(pageWidth * 0.012, cap * 1.45))
  const radius = Math.min(4, Math.max(1, Math.round(pageWidth * 0.002)))
  let painted = 0
  function paint(start: number, end: number, dense = false) {
    for (let k = start; k < end; k++) {
      const j = queue[k],
        y = Math.floor(j / w),
        x = j % w
      for (let yy = Math.max(y - radius, 0); yy <= Math.min(y + radius, h - 1); yy++)
        for (let xx = Math.max(x - radius, 0); xx <= Math.min(x + radius, w - 1); xx++) {
          const p = yy * w + xx
          if (!expand && (xx < l || xx >= r || yy < t || yy >= d)) continue
          if (p !== j && marks[p] !== 3 && (!dense || lum[p] < coreThreshold)) continue
          if (!mask[p]) {
            mask[p] = 1
            painted++
          }
        }
    }
  }
  for (const part of islands) {
    const [x1, y1, x2, y2] = part.bounds
    if (part.inside < 0.5) {
      if (!expand || letters.length < 2 || y2 - y1 > cap * 2.1) continue
      if (Math.max(l - x2, x1 - r, t - y2, y1 - d) > reach) continue
      // A clipped letter should have a neighbour on the same line, or
      // belong to the line immediately above/below some in-box lettering.
      const nearby = letters.some(
        ({ bounds: [a, b, c, e] }) =>
          Math.max(x1 - c, a - x2, y1 - e, b - y2) < reach &&
          (Math.min(c, x2) >= Math.max(a, x1) - cap * 0.42 || Math.min(e, y2) >= Math.max(b, y1) - cap * 0.32)
      )
      if (!nearby) continue
    }
    paint(part.start, part.end)
  }
  // Compression can join a word to a thin balloon outline through pale
  // edge pixels. Recheck only unpainted, dark cores at the size of the
  // detected type. A candidate must line up with neighbouring letters.
  if (expand && !reversed && letters.length >= 4 && cap >= 7 && cap <= pageWidth * 0.045) {
    const reachX = Math.round(Math.min(reach, cap * 1.15))
    const regular = letters.filter(({ bounds: [, y, , z] }) => z - y >= cap * 0.71 && z - y <= cap * 1.34)
    const left = Math.max(1, l - reachX),
      right = Math.min(w - 1, r + reachX)
    const top = Math.max(1, t - reachX),
      bottom = Math.min(h - 1, d + reachX)
    for (let y = top; y < bottom; y++)
      for (let x = left; x < right; x++) {
        const i = y * w + x
        if (!core(i)) continue
        const { x1, y1, x2: rx, y2: ry, end: tail, adjacent } = island(i, 0, true)
        const x2 = rx + 1,
          y2 = ry + 1
        if (x1 < left || x2 > right || y1 < top || y2 > bottom) continue
        const cw = x2 - x1,
          ch = y2 - y1,
          density = tail / (cw * ch)
        if (
          adjacent < cap * 0.4 ||
          ch < cap * 0.72 ||
          ch > cap * 1.32 ||
          cw < cap * 0.16 ||
          cw > cap * 7.5 ||
          density < 0.16 ||
          density > 0.72
        )
          continue
        let above = false,
          below = false,
          row = false
        for (const {
          bounds: [a, b, c, e],
        } of regular) {
          const gap = Math.max(x1 - c, a - x2)
          if (gap < cap * 1.25 && Math.abs(y1 + y2 - b - e) < cap * 0.55) row = true
          if (gap > cap * 0.4) continue
          if (y1 >= e && y1 - e < cap * 0.92) above = true
          if (y2 <= b && b - y2 < cap * 0.92) below = true
        }
        if (!(row || (above && below))) continue
        paint(0, tail, true)
      }
  }
  if (!painted || painted > area * 1.08) return null
  // JPEG ringing outside the strokes shows up on a large white balloon
  // after zooming. Clear only almost-white pixels in the same paper island.
  // Never traverse a dark edge or fill the rectangle surrounding a letter.
  if (peak >= 252 && cap >= 9) {
    const steps = Math.min(7, Math.ceil(cap * 0.25))
    let last = 0,
      first = 0
    for (let y = t; y < d; y++)
      for (let x = l; x < r; x++) {
        const i = y * w + x
        if (mask[i]) queue[last++] = i
      }
    for (let depth = 0; depth < steps && first < last; depth++) {
      const stop = last
      while (first < stop) {
        const i = queue[first++],
          x = i % w,
          y = Math.floor(i / w)
        for (const j of [i - w, i + w, i - 1, i + 1]) {
          if (mask[j] || marks[j] !== 3 || lum[j] < peak - 16) continue
          if (
            (j === i - w && y <= t) ||
            (j === i + w && y >= d - 1) ||
            (j === i - 1 && x <= l) ||
            (j === i + 1 && x >= r - 1)
          )
            continue
          mask[j] = 2
          queue[last++] = j
        }
      }
    }
  }
  const out = new Uint8ClampedArray(size * 4)
  for (let i = 0; i < size; i++)
    if (mask[i] === 1 || (mask[i] === 2 && lum[i] !== peak)) {
      out[4 * i] = rgb[0]
      out[4 * i + 1] = rgb[1]
      out[4 * i + 2] = rgb[2]
      out[4 * i + 3] = 255
    }
  // Keep only a small occupancy map for fitting the translated lines. Paper
  // inside this balloon and the ink we actually removed may be used. Borders,
  // neighbouring bubbles and surviving illustrations remain excluded.
  const contour = expand ? paperContour(marks, mask, w, rect) : undefined
  return { data: out, contour, kind: reversed ? 'reversed' : 'paper', coverage: painted / area }
}

// Summed-area table over the paper, in bubble coordinates. A cell is blocked
// if any source pixel inside it was protected. Each subsequent fit then uses
// four lookups per line, regardless of zoom or the original raster resolution.
export type PaperContour = { cols: number; rows: number; blocked: Uint16Array }
function paperContour(marks: Uint8Array, mask: Uint8Array, w: number, rect: Rect): PaperContour | undefined {
  const [l, t, r, d] = rect
  const cols = Math.min(r - l, 64),
    rows = Math.min(d - t, 64)
  if (cols < 8 || rows < 8) return
  const stride = cols + 1
  const blocked = new Uint16Array(stride * (rows + 1))
  let count = 0
  for (let y = t; y < d; y++) {
    const offset = (1 + Math.floor(((y - t) * rows) / (d - t))) * stride + 1
    for (let x = l; x < r; x++) {
      const i = y * w + x
      if (marks[i] === 3 || mask[i]) continue
      const cell = offset + Math.floor(((x - l) * cols) / (r - l))
      if (!blocked[cell]) {
        blocked[cell] = 1
        count++
      }
    }
  }
  if (count < 2 || count > cols * rows * 0.46) return
  for (let y = 1; y <= rows; y++) {
    let sum = 0
    for (let x = 1; x <= cols; x++) {
      const k = y * stride + x
      sum += blocked[k]
      blocked[k] = blocked[k - stride] + sum
    }
  }
  return { cols, rows, blocked }
}
