import { useState, type CSSProperties } from 'react'
import { Cover } from './ui'
import type { Book } from './model'

// Sample the cover locally. Paper, black lettering and near-white highlights
// are common to most covers, so give the strongest colour family more weight.
function coverInk(image: HTMLImageElement) {
  const canvas = document.createElement('canvas')
  canvas.width = 32
  canvas.height = 46
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  try {
    ctx.drawImage(image, 0, 0, 32, 46)
    const data = ctx.getImageData(0, 0, 32, 46).data
    const bins = Array.from({ length: 18 }, () => ({ weight: 0, r: 0, g: 0, b: 0 }))
    for (let i = 0; i < data.length; i += 4) {
      const [r, g, b] = [data[i], data[i + 1], data[i + 2]]
      const hi = Math.max(r, g, b),
        lo = Math.min(r, g, b),
        delta = hi - lo
      if (delta < 26 || hi < 70 || lo > 216 || data[i + 3] < 180) continue
      const h = hi === r ? (g - b) / delta : hi === g ? 2 + (b - r) / delta : 4 + (r - g) / delta
      const bin = bins[(Math.round(h * 3) + 18) % 18]
      const weight = (delta / 180) ** 1.6
      bin.weight += weight
      bin.r += weight * r
      bin.g += weight * g
      bin.b += weight * b
    }
    const main = bins.sort((a, b) => b.weight - a.weight)[0]
    if (main.weight < 9) return
    const ink = [main.r, main.g, main.b].map((n) => n / main.weight)
    const max = Math.max(...ink)
    const rgb = ink.map((c) => Math.round(29 + (148 * c) / max))
    return 'rgb(' + rgb.join(' ') + ')'
  } catch {
    return
  }
}

export function FeatureVisual({ book }: { book: Book }) {
  const demo = book.seriesKey === 'night-mail'
  const [jacket, loaded] = useState<{ src: string; ink?: string; ratio: number }>()
  const [missing, fail] = useState(false)
  // This endpoint only reads pages from the local library. Never trigger a
  // remote viewer request or reveal another page for the sake of a banner.
  const page =
    book.lastRead && book.available && book.position && !missing && !demo
      ? '/api/books/' + book.id + '/images/' + book.position
      : undefined
  const art = page || jacket?.src
  return (
    <div
      className={'issue-art' + (demo ? ' sample' : '') + (page ? ' current-page' : '')}
      style={{ '--book-ink': jacket?.ink, '--cover-ratio': jacket?.ratio } as CSSProperties}
    >
      <div className="issue-tone" />
      <div className="issue-frame" aria-hidden="true">
        {art && (
          <div className="issue-crop">
            <img
              className="issue-detail"
              key={art}
              src={art}
              draggable={false}
              alt=""
              onError={() => fail(true)}
            />
          </div>
        )}
      </div>
      <div className="issue-book">
        <Cover
          book={book}
          onReady={(img) =>
            loaded({ src: img.src, ink: coverInk(img), ratio: img.naturalWidth / img.naturalHeight })
          }
        />
      </div>
    </div>
  )
}
