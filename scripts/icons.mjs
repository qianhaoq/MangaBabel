import { execFileSync } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'

const out = path.resolve('resources')
await fs.mkdir(out, { recursive: true })
// Use the same unmodified mascot illustration in all platform icon resources.
const mascot = await fs.readFile('resources/mangababel.png')
const svg = Buffer.from(
  (await fs.readFile('resources/icon-template.svg', 'utf8')).replace(
    'MASCOT_SOURCE',
    mascot.toString('base64')
  )
)
async function png(size, padding = 0) {
  return sharp(svg, { density: 800 })
    .resize(size - padding * 2)
    .extend({ top: padding, bottom: padding, left: padding, right: padding, background: '#00000000' })
    .png()
    .toBuffer()
}
await sharp(mascot).resize(440).webp({ quality: 93 }).toFile('assets/art/penguin.webp')
await fs.writeFile('assets/icon.png', await png(512))
const sizes = [16, 24, 32, 48, 64, 128, 256]
const data = await Promise.all(sizes.map((n) => png(n)))
const header = Buffer.alloc(6 + 16 * data.length)
header.writeUInt16LE(1, 2)
header.writeUInt16LE(data.length, 4)
let offset = header.length
for (const [i, entry] of data.entries()) {
  const idx = 6 + 16 * i
  header[idx] = header[idx + 1] = sizes[i] % 256
  header.writeUInt16LE(1, idx + 4)
  header.writeUInt16LE(32, idx + 6)
  header.writeUInt32LE(entry.length, idx + 8)
  header.writeUInt32LE(offset, idx + 12)
  offset += entry.length
}
await fs.writeFile(path.join(out, 'icon.ico'), Buffer.concat([header, ...data]))
if (process.platform === 'darwin') {
  const set = path.resolve('build/MangaBabel.iconset')
  await fs.mkdir(set, { recursive: true })
  for (const size of [16, 32, 128, 256, 512]) {
    for (const scale of [1, 2]) {
      const name = 'icon_' + size + 'x' + size + (scale === 2 ? '@2x' : '') + '.png'
      const width = size * scale
      await fs.writeFile(path.join(set, name), await png(width, Math.round(width * 0.092)))
    }
  }
  execFileSync('iconutil', ['-c', 'icns', set, '-o', path.join(out, 'icon.icns')])
}
