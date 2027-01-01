import type { Block } from './model'

type Scan = Pick<ImageData, 'width' | 'height' | 'data'>
type Sheet = { area: number; left: number; top: number; right: number; bottom: number }

// Derive temporary layout hints from local paper evidence. Never persist
// these as manual geometry or overwrite a reader's instructions. Each
// candidate must pass a separate ink, paper and enclosure check.
export function paperDefaults(blocks: Block[], image: Scan) {
  const { width: w, height: h, data } = image
  const editable = (b: Block) =>
    b.box &&
    !b.fixedBox &&
    !b.fixedFlow &&
    !b.solid &&
    !b.keepBase &&
    b.bg !== '#101010' &&
    b.text.trim() &&
    b.zh.trim() &&
    b.text.trim() !== b.zh.trim()
  const candidates = blocks.filter(
    (b) =>
      editable(b) &&
      ((b.kind === 'effect' &&
        b.flow === 'vertical' &&
        !b.angle &&
        ((b.lines === 1 && b.text.length <= 6) || ((b.lines || 0) > 1 && b.zh.length >= 4))) ||
        (b.kind === 'display' && b.flow === 'horizontal' && Math.abs(b.angle || 0) >= 3) ||
        (b.kind === 'caption' && !b.angle && (b.lines || 1) > 1))
  )
  if (!candidates.length) return blocks
  const labels = new Int32Array(w * h)
  const queue = new Int32Array(w * h)
  const sheets: Sheet[] = []
  const green = (i: number) => data[i * 4 + 1]
  function label(seed: number) {
    if (labels[seed]) return labels[seed]
    const id = sheets.length + 1
    let end = 1,
      left = w,
      top = h,
      right = 0,
      bottom = 0
    labels[seed] = id
    queue[0] = seed
    const visit = (pos: number) => {
      if (!labels[pos] && green(pos) > 215) {
        labels[pos] = id
        queue[end++] = pos
      }
    }
    for (let i = 0; i < end; i++) {
      const p = queue[i],
        x = p % w,
        y = Math.floor(p / w)
      left = Math.min(x, left)
      top = Math.min(y, top)
      right = Math.max(x, right)
      bottom = Math.max(y, bottom)
      if (x) visit(p - 1)
      if (y) visit(p - w)
      if (x + 1 < w) visit(p + 1)
      if (y + 1 < h) visit(p + w)
    }
    sheets.push({ left, top, right, bottom, area: end })
    return id
  }
  const pins = new Map<string, Block>()
  const labelsOnSign: { b: Block; sheet: number }[] = []
  for (const b of candidates) {
    const [l, t, r, d] = b.box!.map((v, i) => Math.round((v * (i % 2 ? h : w)) / 1000))
    const bw = r - l,
      bh = d - t,
      n = bw * bh
    if (Math.min(bw, bh) < 7 || n > w * h * 0.085) continue
    let dark = 0,
      neutral = 0,
      pale = 0,
      plain = 0,
      saturated = 0,
      shared = 0,
      sheet = 0
    const seen = new Map<number, number>()
    for (let y = t; y < d; y++)
      for (let x = l; x < r; x++) {
        const p = y * w + x
        const red = data[p * 4],
          g = green(p),
          blue = data[p * 4 + 2]
        const low = Math.min(red, g, blue),
          high = Math.max(red, g, blue),
          colour = high - low
        if (g < 105) dark++
        if (low >= 231) plain++
        if (g < 122 && colour < 52) neutral++
        if (low > 125 && high < 239 && colour >= 11 && colour <= 60) pale++
        if (colour > 60) saturated++
        if (g <= 215) continue
        const id = label(p),
          hits = (seen.get(id) || 0) + 1
        seen.set(id, hits)
        if (hits > shared) {
          shared = hits
          sheet = id
        }
      }
    if (!sheet) continue
    const q = sheets[sheet - 1]
    if (b.kind === 'caption') {
      // Light-coloured type can be almost invisible to a black-ink mask.
      // Only allow a white backing on nearly plain paper with very little
      // neutral line art. The native edge repair protects coloured trim.
      if (
        n > w * h * 0.014 &&
        plain > n * 0.73 &&
        shared > n * 0.78 &&
        neutral < n * 0.003 &&
        pale > n * 0.055 &&
        saturated < n * 0.035 &&
        dark < n * 0.025
      )
        pins.set(b.id, { ...b, fixedBox: true, solid: true, bg: '#ffffff' })
      continue
    }
    if (dark < n * 0.04 || dark > n * 0.38) continue
    if (b.kind === 'effect') {
      if ((b.lines || 0) > 1) {
        // Long, multicolumn sound lettering may span objects. When it
        // has spare room in its own artwork, let the pixel-aware native
        // compositor fit a compact gloss inside rather than covering
        // a nearby character. It must return the original drawing.
        if (
          bw > w * 0.1 &&
          bh > bw * 1.38 &&
          shared < n * 0.48 &&
          dark < n * 0.24 &&
          plain > n * 0.24 &&
          b.zh.length <= 12
        )
          pins.set(b.id, { ...b, fixedBox: true })
        continue
      }
      // A tiny voice inside one closed bubble (possibly two joined
      // bubbles) is print. A brush effect in open art stays a gloss.
      if (
        bw < w * 0.105 &&
        bh > bw * 1.2 &&
        shared > n * 0.54 &&
        q.area < n * 2.85 &&
        q.right - q.left < bw * 3 &&
        q.bottom - q.top < bh * 2.6 &&
        q.left > 0 &&
        q.top > 0 &&
        q.right < w - 1 &&
        q.bottom < h - 1
      )
        pins.set(b.id, { ...b, fixedBox: true })
    } else if (shared > n * 0.34 && q.area < n * 9 && q.area < w * h * 0.055) {
      labelsOnSign.push({ b, sheet })
    }
  }
  // Neighbouring parallel rows on the very same paper are useful evidence
  // of a sign/screen. Do not paint over isolated slanted display lettering.
  for (const { b, sheet } of labelsOnSign) {
    if (labelsOnSign.some((o) => o.b !== b && o.sheet === sheet && Math.abs(o.b.angle! - b.angle!) <= 4))
      pins.set(b.id, { ...b, fixedBox: true })
  }
  return pins.size ? blocks.map((b) => pins.get(b.id) ?? b) : blocks
}
