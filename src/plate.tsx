// A private, non-interactive rendering surface. There are no library APIs in this page.
import { useRef } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import type { Page } from './model'
import { InkText, useLettering } from './InkText'
import { noteOverlaps } from './lettering'
import './style.css'
import './reader.css'
import './preferences.css'
import './ink.css'
import './feature.css'
import './plate.css'

type Input = Pick<Page, 'width' | 'height' | 'blocks' | 'src' | 'target'> & { classic?: boolean }
const root = createRoot(document.getElementById('plate')!)
let generation = 0
function Native({ page }: { page: Input }) {
  const paper = useRef<HTMLDivElement>(null)
  const { width, height, target, blocks, src } = page
  const aspect = height / width
  const { lettering, notes, measured, pauses } = useLettering(
    paper,
    blocks,
    target,
    aspect,
    src,
    !page.classic
  )
  return (
    <div
      ref={paper}
      className="paper"
      style={{ width, height }}
      data-measured={measured ? '1' : '0'}
      data-unplaced={notes.unplaced.size}
    >
      <img className="page-img" alt="" src={src} />
      {lettering.map((b) => (
        <InkText
          printed={!page.classic}
          preservePause={pauses.has(b.id)}
          key={b.id}
          line={b}
          width={width}
          height={height}
          target={target}
          note={notes.get(b.id)}
          expand={() => {}}
        />
      ))}
    </div>
  )
}

const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()))
const same = (a: string, b: string) => a.replace(/\s/g, '') === b.replace(/\s/g, '')
function dimensions(el: Element) {
  const { x, y, width, height } = el.getBoundingClientRect()
  return [x, y, width, height].map((v) => Number(v.toFixed(3)))
}
function measure(page: Input) {
  if (document.querySelector('.paper')?.getAttribute('data-unplaced') !== '0')
    throw Error('no safe annotation position')
  const eligible = page.blocks.flatMap((b, index) => (b.box && b.zh.trim() ? [index] : []))
  const nodes = [...document.querySelectorAll<HTMLElement>('.ink-zh')]
  if (eligible.length !== nodes.length) throw Error('incomplete plate')
  const measured = nodes.map((el, i) => {
    const index = eligible[i],
      b = page.blocks[index]
    if (b.id !== el.dataset.inkId) throw Error('stale text')
    const style = getComputedStyle(el)
    const lines = [...el.querySelectorAll<HTMLElement>('.letter-line')].map((l) => l.textContent ?? '')
    const size = parseFloat(style.fontSize)
    if (
      !same(lines.join(''), b.zh) ||
      !Number.isFinite(size) ||
      size < 1 ||
      !el.dataset.kind ||
      !el.dataset.fitScale
    )
      throw Error('unresolved lettering')
    const graphic = el.classList.contains('graphic-note')
    const original = el.classList.contains('original-mark')
    const inferred = !b.fixedBox && !!el.dataset.fixed
    // The text layer for a marginal note is located outside the original SFX frame.
    const box = ['left', 'top', 'width', 'height'].map((k) => parseFloat(el.style.getPropertyValue(k)) * 10)
    box[2] += box[0]
    box[3] += box[1]
    if (box.some((v) => !Number.isFinite(v)) || box[2] <= box[0] || box[3] <= box[1])
      throw Error('invalid box')
    const face = el.dataset.face || b.face || 'gothic'
    const locked = !!(
      b.keepBase ||
      b.fixedFill ||
      graphic ||
      original ||
      !b.text ||
      b.kind === 'effect' ||
      b.kind === 'logo' ||
      b.kind === 'display'
    )
    return {
      key: String(index + 1),
      text: b.text,
      zh: lines.join('\n'),
      box,
      vertical: el.classList.contains('vertical'),
      angle: graphic ? 0 : b.angle || 0,
      kind: b.kind || 'dialogue',
      face,
      bold: el.classList.contains('heavy'),
      lines: lines.length,
      bg: b.bg,
      solid: !!b.solid || b.bg === '#101010' || el.dataset.fixed === 'solid',
      fixedBox: !!b.fixedBox || inferred,
      ...(inferred ? { inferred: true, inset: b.kind === 'effect' && (b.lines || 0) > 1 } : {}),
      surface: el.dataset.kind,
      size,
      visual: dimensions(el),
      stack: dimensions(el.querySelector('.letter-stack')!),
      fit: Number(el.dataset.fitScale),
      graphic,
      original,
      locked,
      // Older suggested solid captions may have an interrupted colour edge.
      // Only an explicit user fill or a full lock forbids restoring it.
      manual: !!(b.keepBase || b.fixedFill),
      // Treat tilted solid document labels as a group only if the author allowed it.
      allowRegroup: !!b.allowRegroup,
      ...(graphic ? { sourceBox: b.box } : {}),
    }
  })
  if (!page.classic) {
    for (const note of measured) {
      if (!note.graphic || note.manual) continue
      for (const fixed of measured) {
        if (fixed === note || !(fixed.manual || page.blocks[Number(fixed.key) - 1].fixedBox)) continue
        // Never certify a fallback placement that covers a manual plate.
        if (noteOverlaps(note.box, fixed.box, fixed.angle, page.height / page.width))
          throw Error('annotation covers locked lettering')
      }
    }
  }
  return measured
}
async function paint(page: Input) {
  const key = ++generation
  document.body.className = ''
  flushSync(() => root.render(<Native key={key} page={page} />))
  await frame()
  const img = document.querySelector<HTMLImageElement>('.page-img')
  if (!img) throw Error('missing page')
  await img.decode()
  if (img.naturalWidth !== page.width || img.naturalHeight !== page.height)
    throw Error('unexpected resolution')
  await Promise.all([
    document.fonts.load('500 20px "Manga Dialogue"'),
    document.fonts.load('400 24px "Ma Shan Zheng"'),
  ])
  await document.fonts.ready
  let last = ''
  for (let i = 0; i < 40; i++) {
    await frame()
    if (!document.querySelector('[data-measured="1"]') || document.getAnimations().length) continue
    const blocks = measure(page)
    const signature = JSON.stringify(blocks)
    if (last === signature && document.fonts.status === 'loaded') return blocks
    last = signature
  }
  throw Error('unstable page')
}
async function layer(kind: string) {
  document.body.className = kind
  await frame()
  await frame()
  if (document.getAnimations().length) throw Error('plate animation')
}
Object.assign(window, {
  press: {
    paint,
    layer,
    reset: () => {
      generation++
      flushSync(() => root.render(null))
    },
  },
})
