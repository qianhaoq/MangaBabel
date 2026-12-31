import { samplePrint, type PrintSample } from './printSample.ts'
import { outlinedPatch } from './outline.ts'
import { balloonPatch, type PaperContour } from './balloon.ts'

// Make a temporary transparent patch for the source lettering. The original
// image and the editor coordinates are deliberately kept separate from it.
export type Relief = 'paper' | 'tone' | 'reversed' | 'plain'
export type Patch = { contour?: PaperContour; data: Uint8ClampedArray; kind: Relief; coverage: number }
type Rect = [number, number, number, number]
function quantile(hist: Uint32Array, q: number) {
  let k = hist.reduce((a, v) => a + v, 0) * q
  for (let i = 0; i < hist.length; i++) {
    k -= hist[i]
    if (k <= 0) return i
  }
  return 255
}
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
const grey = (data: Uint8ClampedArray, i: number) =>
  (data[4 * i] * 77 + data[4 * i + 1] * 150 + data[4 * i + 2] * 29) >> 8

export function restorePaper(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  rect: Rect,
  pageWidth: number,
  expand = false,
  columns = 0
): Patch {
  const count = w * h
  const [l, t, r, d] = rect
  const iw = r - l,
    ih = d - t
  // A wider crop helps trace a balloon boundary, but the inpainting
  // fallback needs the colour immediately next to the lettering.
  const sample = clamp(Math.ceil(pageWidth * 0.006), 3, 10)
  const lum = new Uint8Array(count)
  const inside = new Uint32Array(256),
    edge = new Uint32Array(256)
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i++) {
      const y0 = (lum[i] = grey(data, i))
      if (x >= l && x < r && y >= t && y < d) inside[y0]++
      else if (!expand || (x >= l - sample && x < r + sample && y >= t - sample && y < d + sample)) edge[y0]++
    }
  // White keylines can sit halfway across a pale face or a white sleeve.
  // In that case a majority-white crop still has substantial texture both
  // inside the lettering and along its boundary. Confirm the rim itself
  // before treating it as artwork instead of filling it as balloon paper.
  const mixedArt = quantile(inside, 0.36) < 239 && quantile(edge, 0.28) < 239
  if (columns && expand && (quantile(inside, 0.54) < 239 || mixedArt)) {
    const outlined = outlinedPatch(data, lum, w, h, rect, columns)
    if (outlined) return outlined
  }
  const balloon = balloonPatch(data, lum, inside, w, h, rect, pageWidth, expand)
  if (balloon) return balloon
  const mid = quantile(inside, 0.6),
    outside = quantile(edge, 0.58)
  const dark = (outside < 54 && mid < 139) || (mid < 43 && outside < 125)
  const light = mid > 243 && outside > 242
  const tone = dark
    ? clamp(quantile(edge, 0.32), 0, 22)
    : light
      ? 255
      : clamp(
          Math.abs(mid - outside) < 20
            ? (mid + outside) / 2
            : outside > 164 && mid < 225
              ? outside
              : Math.max(mid, quantile(inside, 0.68)),
          150,
          253
        )
  const kind: Relief = dark ? 'reversed' : light ? 'paper' : 'tone'
  const textured = !dark && quantile(edge, 0.24) < 130 && quantile(edge, 0.82) > 175
  // A band of regular mid-greys around a caption is printed screentone.
  // Reconstruct its horizontal and vertical variation from intact paper.
  const screen =
    !textured && !dark && !light && outside > 140 && outside < 241 && Math.abs(mid - outside) < 18
  const threshold = dark ? 80 : clamp(tone - 41, 117, 196)
  const radius = clamp(Math.round(pageWidth * 0.0022), 1, 6)
  const halo = light && !textured ? radius : Math.ceil(radius * (screen ? 2.6 : 1.95))
  const marks = new Uint8Array(count)
  const queue = new Int32Array(count)
  const mask = new Uint8Array(count)
  const out = new Uint8ClampedArray(count * 4)
  for (let i = 0; i < count; i++) if (dark ? lum[i] > threshold : lum[i] < threshold) marks[i] = 1

  // Segment strokes first. A long contour entering from the outside of the
  // selection is more likely to be a balloon or panel edge than a letter.
  for (let i = 0; i < count; i++) {
    if (marks[i] !== 1) continue
    let head = 0,
      tail = 1,
      left = w,
      right = -1,
      top = h,
      bottom = -1,
      inBox = 0
    queue[0] = i
    marks[i] = 2
    while (head < tail) {
      const k = queue[head++],
        x = k % w,
        y = Math.floor(k / w)
      if (x >= l && x < r && y >= t && y < d) inBox++
      left = Math.min(left, x)
      top = Math.min(top, y)
      right = Math.max(right, x)
      bottom = Math.max(bottom, y)
      for (let yy = Math.max(0, y - 1); yy <= Math.min(y + 1, h - 1); yy++) {
        for (let xx = Math.max(0, x - 1); xx <= Math.min(x + 1, w - 1); xx++) {
          const p = yy * w + xx
          if (marks[p] === 1) {
            marks[p] = 2
            queue[tail++] = p
          }
        }
      }
    }
    const cw = right + 1 - left,
      ch = bottom + 1 - top
    const exits = left === 0 || top === 0 || right === w - 1 || bottom === h - 1
    const contour = (cw > iw * 0.6 && cw > ch * 7) || (ch > ih * 0.6 && ch > cw * 7)
    const veryLarge = tail > iw * ih * 0.35 || (ch > Math.max(ih * 0.65, pageWidth * 0.063) && cw > iw * 0.55)
    const protect = dark ? inBox === 0 || contour : exits || inBox < tail * 0.76 || veryLarge || contour
    for (let m = 0; m < tail; m++) marks[queue[m]] = protect ? 3 : 4
  }
  let painted = 0
  // Include anti-aliasing and white keylines, but never flood the entire
  // bounding rectangle. This keeps slanted frames and the joins of bubbles.
  const dist = new Uint8Array(count)
  dist.fill(255)
  let head = 0,
    tail = 0
  for (let i = 0; i < count; i++)
    if (marks[i] === 4) {
      dist[i] = 0
      queue[tail++] = i
    }
  while (head < tail) {
    const i = queue[head++],
      x = i % w,
      y = Math.floor(i / w),
      step = dist[i]
    if (x < l || x >= r || y < t || y >= d) continue
    if (
      step <= radius ||
      screen ||
      ((textured || !light) && (dark ? lum[i] > tone + 12 : Math.abs(lum[i] - tone) > 10))
    ) {
      mask[i] = 1
      painted++
    }
    if (step >= halo) continue
    for (let yy = Math.max(t, y - 1); yy <= Math.min(y + 1, d - 1); yy++) {
      for (let xx = Math.max(l, x - 1); xx <= Math.min(x + 1, r - 1); xx++) {
        const p = yy * w + xx
        if (dist[p] === 255 && marks[p] !== 3) {
          dist[p] = step + 1
          queue[tail++] = p
        }
      }
    }
  }

  // Preserve the page's paper hue and screentone. Reuse the closest matching
  // samples instead of drawing white UI cards against a printed background.
  if (screen) {
    const axes = new Float64Array((w + h + 1) * 4)
    const avg = w + h
    for (let i = 0; i < count; i++) {
      if (mask[i] || Math.abs(lum[i] - outside) > 7) continue
      const x = i % w,
        y = w + Math.floor(i / w)
      for (let k = 0; k < 4; k++) {
        const value = k === 3 ? 1 : data[i * 4 + k]
        axes[x * 4 + k] += value
        axes[y * 4 + k] += value
        axes[avg * 4 + k] += value
      }
    }
    const mean = (k: number, c: number) => axes[k * 4 + c] / axes[k * 4 + 3]
    for (let i = 0; i < count; i++)
      if (mask[i]) {
        const x = i % w,
          y = w + Math.floor(i / w)
        for (let c = 0; c < 3; c++) {
          const base = axes[avg * 4 + 3] ? mean(avg, c) : tone
          out[i * 4 + c] =
            (axes[x * 4 + 3] > 3 ? mean(x, c) : base) + (axes[y * 4 + 3] > 3 ? mean(y, c) : base) - base
        }
        out[i * 4 + 3] = 255
      }
    return { data: out, kind, coverage: painted / (iw * ih) }
  }
  const neighbours = new Int32Array(count)
  head = tail = 0
  for (let i = 0; i < count; i++) {
    if (!mask[i] && (textured ? lum[i] < 232 || light : Math.abs(lum[i] - tone) < (light ? 4 : 8))) {
      neighbours[i] = i + 1
      queue[tail++] = i
    }
  }
  while (head < tail) {
    const i = queue[head++],
      x = i % w
    for (const p of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
      if (p < 0 || p >= count || neighbours[p]) continue
      neighbours[p] = neighbours[i]
      queue[tail++] = p
    }
  }
  for (let i = 0; i < count; i++) {
    if (!mask[i]) continue
    const source = neighbours[i] - 1
    for (let c = 0; c < 3; c++) out[4 * i + c] = source >= 0 ? data[4 * source + c] : tone
    out[4 * i + 3] = 255
  }
  if (textured) {
    // Propagate the surrounding tones into a missing stroke. The original
    // outline is left untouched. Blend only inside the selected ink mask.
    const taps = [-w, w, -1, 1]
    const size = clamp(Math.floor(pageWidth / 130), 4, 12)
    for (let pass = 0; pass < size; pass++) {
      for (let j = 0; j < count; j++) {
        const i = pass % 2 ? j : count - 1 - j
        if (!mask[i] || i <= w || i >= count - w || i % w === 0 || (i + 1) % w === 0) continue
        for (let ch = 0; ch < 3; ch++) {
          let sum = out[i * 4 + ch] * 2
          for (const step of taps) {
            const p = i + step
            sum += mask[p] ? out[p * 4 + ch] : data[p * 4 + ch]
          }
          out[i * 4 + ch] = sum / 6
        }
      }
    }
  }
  return { data: out, kind, coverage: painted / (iw * ih) }
}

export function drawPatch(
  canvas: HTMLCanvasElement,
  image: HTMLImageElement,
  rect: Rect,
  expand = true,
  vertical = false,
  measure?: (sample: PrintSample | undefined, contour?: PaperContour) => void,
  columns = 0,
  angle = 0
) {
  const scale = Math.min(1, 1610 / image.naturalWidth, 2650 / image.naturalHeight)
  const pageWidth = Math.ceil(image.naturalWidth * scale),
    pageHeight = Math.ceil(image.naturalHeight * scale)
  const [l, t, r, b] = rect.map((v, i) => Math.round((v * (i % 2 ? pageHeight : pageWidth)) / 1000))
  if (r <= l || b <= t) return 'plain'
  const pad = expand
    ? clamp(Math.ceil(pageWidth * 0.062), 6, 102)
    : clamp(Math.ceil(pageWidth * 0.006), 3, 10)
  const x = Math.max(0, l - pad),
    y = Math.max(0, t - pad)
  const w = Math.min(r + pad, pageWidth) - x,
    h = Math.min(b + pad, pageHeight) - y
  if (w * h > 1400000) return 'plain'
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return 'plain'
  canvas.width = w
  canvas.height = h
  Object.assign(canvas.style, {
    left: (x * 100) / pageWidth + '%',
    top: (y * 100) / pageHeight + '%',
    width: (w * 100) / pageWidth + '%',
    height: (h * 100) / pageHeight + '%',
  })
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, w, h)
  // Analyse angled lettering in its own writing direction. Rotate the
  // transparent result back about the exact same point on the source page.
  const cx = (l + r) / 2 - x,
    cy = (t + b) / 2 - y
  canvas.style.transformOrigin = (cx * 100) / w + '% ' + (cy * 100) / h + '%'
  canvas.style.rotate = angle ? angle + 'deg' : ''
  if (angle) {
    ctx.translate(cx, cy)
    ctx.rotate((-angle * Math.PI) / 180)
    ctx.translate(-cx, -cy)
  }
  ctx.drawImage(image, -x, -y, pageWidth, pageHeight)
  const pixels = ctx.getImageData(0, 0, w, h)
  const result = restorePaper(pixels.data, w, h, [l - x, t - y, r - x, b - y], pageWidth, expand, columns)
  if (measure)
    measure(
      samplePrint(pixels.data, result, w, [l - x, t - y, r - x, b - y], pageWidth, vertical),
      result.contour
    )
  pixels.data.set(result.data)
  ctx.putImageData(pixels, 0, 0)
  return result.kind
}
