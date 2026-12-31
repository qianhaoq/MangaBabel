import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Block, Box } from './model'
import { typeset } from './lettering'
import { drawPatch, type Relief } from './retouch'

export const rectStyle = ([l, t, r, b]: Box) => ({
  left: l / 10 + '%',
  top: t / 10 + '%',
  width: (r - l) / 10 + '%',
  height: (b - t) / 10 + '%',
})

export function InkText({
  line: b,
  target,
  width,
  height,
  aspect = height / width,
  open,
  expand,
}: {
  line: Block
  target: string
  width: number
  height: number
  aspect?: number
  open?: boolean
  expand?: () => void
}) {
  const mask = useRef<HTMLCanvasElement>(null)
  const stack = useRef<HTMLSpanElement>(null)
  const [kind, setKind] = useState<Relief>('plain')
  const { box } = b
  const shown = !!b.zh.trim() && !!box
  const solid = !!b.solid || b.bg === '#101010'
  const layout = useMemo(
    () => (shown ? typeset(b, target, box!, aspect) : null),
    [aspect, box, shown, b, target]
  )
  useLayoutEffect(() => {
    if (!shown || !box || solid) return
    const c = mask.current
    const img = c?.parentElement?.querySelector<HTMLImageElement>('img.page-img')
    if (!c || !img) return
    const draw = () => {
      if (!img.naturalWidth) return
      try {
        setKind(drawPatch(c, img, box, !b.fixedBox))
      } catch {
        c.width = 0
        setKind('plain')
      }
    }
    if (img.complete) draw()
    else img.addEventListener('load', draw)
    return () => img.removeEventListener('load', draw)
  }, [box, shown, solid, b.fixedBox])
  useLayoutEffect(() => {
    const node = stack.current,
      area = node?.parentElement
    if (!node || !area) return
    // A fallback font, diacritic, joined script or system minimum font
    // size may exceed the estimate. Keep all glyphs, including in print.
    const fit = () => {
      const text = getComputedStyle(node),
        region = getComputedStyle(area)
      const scale = Math.min(
        1,
        parseFloat(region.width) / parseFloat(text.width),
        parseFloat(region.height) / parseFloat(text.height)
      )
      node.style.transform = scale > 0 && scale < 1 ? 'scale(' + scale + ')' : ''
    }
    const watcher = new ResizeObserver(fit)
    watcher.observe(node)
    watcher.observe(area)
    return () => watcher.disconnect()
  }, [shown, !!expand])
  if (!shown || !box || !layout) return null
  const surface = solid ? 'plain' : kind
  const bg = surface === 'plain' ? b.bg || '#fff' : 'transparent'
  const { lines, size, vertical, cjk, shout, leading } = layout
  const props = {
    className: ['ink-zh', vertical ? 'vertical' : '', cjk ? 'cjk' : '', shout ? 'shout' : ''].join(' '),
    'data-kind': surface,
    style: {
      ...rectStyle(box),
      fontSize: (size * width) / 1000,
      lineHeight: leading,
      background: bg,
      color: bg === '#101010' || surface === 'reversed' ? '#fff' : '#0c0b0a',
    },
    lang: target,
    dir: 'auto' as const,
  }
  const words = (
    <span ref={stack} className="letter-stack">
      {lines.map((row, n) => (
        <span key={n} className={'letter-line' + (/[。，、．]$/.test(row) ? ' hangs' : '')}>
          {row.split(/(……)/).map((part, i) =>
            part === '……' ? (
              <span className="comic-pause" key={i}>
                {part}
              </span>
            ) : (
              part
            )
          )}
        </span>
      ))}
    </span>
  )
  return (
    <>
      {!solid && <canvas ref={mask} className="retouched" aria-hidden="true" />}
      {expand ? (
        <button
          {...props}
          onClick={expand}
          aria-expanded={!!open}
          aria-label={'放大对白 · ' + b.zh}
          title="点击放大并对照原文"
        >
          {words}
        </button>
      ) : (
        <div {...props}>{words}</div>
      )}
    </>
  )
}
