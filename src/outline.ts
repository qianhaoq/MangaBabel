import type { Patch } from './retouch.ts'
type Rect = [number, number, number, number]

// Dialogue with a white keyline printed directly on art needs different
// treatment from a balloon. Locate the dark glyphs and their white rim.
// Never sample the white rim itself as the replacement background.
export function outlinedPatch(
  rgba: Uint8ClampedArray,
  light: Uint8Array,
  w: number,
  h: number,
  rect: Rect,
  columns: number
): Patch | null {
  const [l, t, r, d] = rect,
    width = r - l,
    height = d - t
  const em = width / columns
  if (em < 11 || width * height > 550000 || columns > 12) return null
  const ink = new Uint8Array(w * h)
  const queue = new Int32Array(w * h)
  const reach = Math.max(2, Math.round(em * 0.14))
  const margin = Math.max(1, Math.round(em * 0.1))
  let strokes = 0,
    evidence = 0
  for (let y = t; y < d; y++)
    for (let x = l; x < r; x++) {
      const start = y * w + x
      if (ink[start] || light[start] > 123) continue
      let head = 0,
        tail = 1,
        x1 = x,
        x2 = x,
        y1 = y,
        y2 = y
      queue[0] = start
      ink[start] = 1
      while (head < tail) {
        const k = queue[head++],
          u = k % w,
          v = Math.floor(k / w)
        x1 = Math.min(x1, u)
        x2 = Math.max(x2, u)
        y1 = Math.min(y1, v)
        y2 = Math.max(y2, v)
        for (let j = Math.max(0, v - 1); j <= Math.min(h - 1, v + 1); j++)
          for (let i = Math.max(0, u - 1); i <= Math.min(w - 1, u + 1); i++) {
            const p = j * w + i
            if (light[p] > 123 || ink[p]) continue
            ink[p] = 1
            queue[tail++] = p
          }
      }
      const cw = x2 + 1 - x1,
        ch = y2 + 1 - y1
      if (
        x1 < l - margin ||
        x2 >= r + margin ||
        y1 < t - margin ||
        y2 >= d + margin ||
        cw > em * 1.27 ||
        ch > em * 2.02 ||
        tail < cw * ch * 0.065 ||
        tail < 3 ||
        (cw > ch * 6 && cw > em * 0.45 && ch < em * 0.063)
      )
        continue
      // Count dark-light-dark transitions outwards from each connected stroke.
      // A uniform white panel has almost none, even when the type is bold.
      let edge = 0,
        bright = 0,
        rim = 0
      for (let j = 0; j < tail; j++) {
        const k = queue[j]
        for (const step of [-1, 1, -w, w]) {
          if (light[k + step] <= 123) continue
          edge++
          let a = 1
          while (a <= 3 && light[k + step * a] < 218) a++
          if (a > 3) continue
          bright++
          while (a <= reach + 3 && light[k + step * a] > 218) a++
          if (a <= reach + 3 && light[k + step * a] < 198) rim++
        }
      }
      // On slanted outlined type, a thin stroke can be antialiased from
      // black straight to grey. A strong double transition around a whole
      // letter is better evidence here than isolated white specks.
      const rimmed = tail >= em * em * 0.024 && rim >= edge * 0.27 && bright >= edge * 0.56
      if (!edge || (!rimmed && bright < edge * 0.68)) continue
      for (let j = 0; j < tail; j++) ink[queue[j]] = 2
      evidence += (tail * rim) / edge
      strokes += tail
    }
  if (strokes < width * height * 0.032 || evidence < strokes * 0.09) return null
  // Expand through the outline. Leave a feathered edge at the transition
  // into real panel texture. Fill the core from intact pixels on all sides.
  const dist = new Uint8Array(w * h)
  dist.fill(255)
  let head = 0,
    tail = 0
  for (let i = 0; i < ink.length; i++)
    if (ink[i] === 2) {
      dist[i] = 0
      queue[tail++] = i
    }
  const rad = Math.max(3, Math.round(em * 0.121))
  while (head < tail) {
    const k = queue[head++],
      x = k % w,
      y = Math.floor(k / w),
      level = dist[k] + 1
    if (level > rad) continue
    for (let j = Math.max(0, y - 1, t - margin); j <= Math.min(h - 1, y + 1, d + margin - 1); j++)
      for (let i = Math.max(0, x - 1, l - margin); i <= Math.min(w - 1, x + 1, r + margin - 1); i++) {
        const p = j * w + i
        if (dist[p] === 255) {
          dist[p] = level
          queue[tail++] = p
        }
      }
  }
  // A harmonic extension on progressively finer grids avoids hard bands
  // across gradients without blurring pixels outside of the stroke mask.
  const out = new Uint8ClampedArray(rgba.length)
  const offsets = [-1, 1, -w, w]
  const depth = new Uint16Array(w * h)
  let first = 0,
    last = 0
  for (let j = 0; j < tail; j++) {
    const i = queue[j]
    if (i % w === 0 || i % w === w - 1 || i < w || i >= w * (h - 1)) continue
    if (offsets.some((k) => dist[i + k] === 255)) {
      depth[i] = 1
    } else depth[i] = 65535
  }
  for (let i = 0; i < depth.length; i++) if (depth[i] === 1) queue[last++] = i
  if (!last) return null
  while (first < last) {
    const i = queue[first++],
      z = depth[i]
    let red = 0,
      green = 0,
      blue = 0,
      total = 0
    for (const k of offsets) {
      const p = i + k
      if (depth[p] === 65535) {
        depth[p] = z + 1
        queue[last++] = p
      }
      if (depth[p] >= z) continue
      const sample = depth[p] ? out : rgba
      red += sample[4 * p]
      green += sample[4 * p + 1]
      blue += sample[4 * p + 2]
      total++
    }
    out[i * 4] = red / total
    out[i * 4 + 1] = green / total
    out[i * 4 + 2] = blue / total
    out[i * 4 + 3] = Math.min(255, Math.round(((rad + 0.6 - dist[i]) * 660) / rad))
  }
  for (let stride = 2 ** Math.floor(Math.log2(rad)); stride >= 1; stride /= 2) {
    for (let pass = 0; pass < 4; pass++) {
      for (let j = 0; j < last; j++) {
        const i = queue[pass % 2 ? last - 1 - j : j]
        if (
          depth[i] < stride ||
          i % w < stride ||
          (i % w) + stride >= w ||
          i < w * stride ||
          i >= w * (h - stride)
        )
          continue
        for (let c = 0; c < 3; c++) {
          let sum = 0
          for (const k of offsets) {
            const p = i + k * stride
            sum += (depth[p] ? out : rgba)[p * 4 + c]
          }
          out[i * 4 + c] = sum / 4
        }
      }
    }
  }
  // A directional field of speed lines is damaged by ordinary diffusion.
  // Detect coherent horizontal texture immediately outside the glyphs, then
  // continue those scan lines between the two intact sides of the mask.
  let dx = 0,
    dy = 0,
    n = 0
  const x0 = Math.max(1, l - margin),
    x1 = Math.min(w - 2, r + margin)
  for (let v = Math.max(t, 1); v < Math.min(d, h - 1); v++)
    for (let u = x0; u < x1; u++) {
      const k = v * w + u
      if (depth[k] || depth[k + 1] || depth[k + w]) continue
      dx += Math.abs(light[k] - light[k + 1])
      dy += Math.abs(light[k] - light[k + w])
      n++
    }
  if (n > width * height * 0.1 && dy > dx * 1.93 && dy > n * 12) {
    for (let y = Math.max(1, t - margin); y < Math.min(d + margin, h - 1); y++) {
      for (let x = x0; x < x1; x++) {
        const k = y * w + x
        if (!depth[k]) continue
        let j = k
        while (j < (y + 1) * w - 1 && depth[j]) j++
        x += j - k - 1
        if (depth[k - 1] || depth[j] || k % w < 3 || j % w >= w - 3) continue
        for (let c = 0; c < 3; c++) {
          const edge = (p: number, side: number) => {
            let sum = 0,
              weight = 0
            for (let q = 0; q < 3 && !depth[p + q * side]; q++) {
              sum += rgba[4 * (p + q * side) + c]
              weight++
            }
            return sum / weight
          }
          const a = edge(k - 1, -1),
            b = edge(j, 1)
          for (let i = k; i < j; i++) {
            const f = (i - k + 1) / (j - k + 1)
            const mix = Math.min(0.96, depth[i] / 4 + 0.35)
            out[i * 4 + c] = out[i * 4 + c] * (1 - mix) + mix * (a + (b - a) * f)
          }
        }
      }
    }
  }
  return { data: out, kind: 'tone', coverage: last / (width * height) }
}
