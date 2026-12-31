import sharp from 'sharp'
import { plain } from './common.mjs'

// Keep the first reading if the second pass moves to another balloon or loses
// a line. Minor kana, punctuation and line-end differences are expected.
export function reconcileText(current, candidate, neighbours = []) {
  const simplify = (s) =>
    s
      .normalize('NFKC')
      .replace(/[\p{P}\p{Z}\p{S}]/gu, '')
      .toLowerCase()
  const next = plain(candidate, 1500)
    .replace(/\s*\n\s*/g, '')
    .replace(/(?<=[ァ-ヶ])[―—](?![―—])/gu, 'ー')
  if (!next || !current || next.startsWith('#')) return current
  const a = simplify(current),
    b = simplify(next)
  // A first pass can read two adjacent vertical captions into one. Only
  // allow a large deletion if an independent crop of the neighbouring
  // caption confirms exactly the missing portion, including its position.
  if (b.length >= 3 && a.length >= b.length + 3) {
    for (const { text, crop, before } of neighbours) {
      if (!text || typeof crop !== 'string') continue
      const other = simplify(text)
      if (other !== simplify(crop)) continue
      if (a === (before ? other + b : b + other)) return next
    }
  }
  const length = Math.max(a.length, b.length)
  if (!length || length > 325 || Math.min(a.length, b.length) < length * 0.66 || a === b) return current
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    for (let j = 1; j <= b.length; j++)
      row[j] = Math.min(row[j - 1] + 1, prev[j] + 1, prev[j - 1] + Number(a[i - 1] !== b[j - 1]))
    prev = row
  }
  if (prev[b.length] > Math.floor(length * 0.34)) return current
  return next
}

export async function focusSheet(input, lines, signal) {
  // A numbered collage preserves reading order and avoids one model call per
  // balloon. The crop source is always the unmodified page.
  const { data: rgb, info: raw } = await sharp(input)
    .resize({ width: 1800, height: 2500, fit: 'inside', withoutEnlargement: true })
    .removeAlpha()
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true })
  const { width: W, height: H } = raw
  const cols = lines.length <= 4 ? 2 : lines.length <= 9 ? 3 : 4
  const rows = Math.ceil(lines.length / cols)
  const w = 340,
    h = 400
  const composite = []
  for (const [i, line] of lines.entries()) {
    signal?.throwIfAborted()
    const [x, y, r, z] = line.box.map((a, i) => Math.round((a * (i % 2 ? H : W)) / 1000))
    const pad = Math.max(2, Math.round(W * 0.013))
    const left = Math.max(0, x - pad),
      top = Math.max(0, y - pad)
    const rect = { left, top, width: Math.min(W, r + pad) - left, height: Math.min(H, z + pad) - top }
    const offsetX = (i % cols) * w,
      offsetY = Math.floor(i / cols) * h
    const { data, info } = await sharp(rgb, { raw })
      .extract(rect)
      .resize({ width: w - 18, height: h - 47, fit: 'inside' })
      .sharpen({ sigma: 1.3, m1: 0.5, m2: 1.1 })
      .png()
      .toBuffer({ resolveWithObject: true })
    composite.push({
      input: data,
      left: offsetX + Math.round((w - info.width) / 2),
      top: offsetY + 34 + Math.round((h - 40 - info.height) / 2),
    })
    const label =
      '<svg xmlns="http://www.w3.org/2000/svg" width="' +
      (w - 6) +
      '" height="32"><rect width="100%" height="100%" fill="#333"/><text x="15" y="24" font-family="sans-serif" font-size="21" font-weight="bold" fill="#fff">#' +
      (i + 1) +
      '</text></svg>'
    composite.push({ input: Buffer.from(label), left: offsetX + 3, top: offsetY })
  }
  return sharp({ create: { width: w * cols, height: h * rows, channels: 3, background: '#cccccc' } })
    .composite(composite)
    .jpeg({ quality: 94 })
    .toBuffer()
}
