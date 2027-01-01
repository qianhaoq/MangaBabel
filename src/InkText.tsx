import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import type { Block, Box } from './model'
import type { PrintSample } from './printSample'
import type { PaperContour } from './balloon'
import {
  typeset,
  isVertical,
  equivalentPause,
  fitPaper,
  separateDeliveries,
  graphicNotes,
  hasArtBackdrop,
  notePlacement,
} from './lettering'
import { drawPatch, type Relief } from './retouch'
import { paperDefaults } from './printSurface'

export const rectStyle = ([l, t, r, b]: Box) => ({
  left: l / 10 + '%',
  top: t / 10 + '%',
  width: (r - l) / 10 + '%',
  height: (b - t) / 10 + '%',
})

// The reader and printed pages must use the same paper/illustration decision.
// Sampling happens once per page or edit, independent of viewport scale.
export function useLettering(
  paper: RefObject<HTMLDivElement | null>,
  blocks: Block[],
  target: string,
  aspect: number,
  src: string,
  inPlace = false
) {
  const [plan, setPlan] = useState<{
    measured: true
    blocks: Block[]
    target: string
    src: string
    lettering: Block[]
    notes: ReturnType<typeof graphicNotes>
    pauses: Set<string>
  }>()
  useLayoutEffect(() => {
    const image = paper.current?.querySelector<HTMLImageElement>('.page-img')
    if (!image) return
    const check = () => {
      if (!image.naturalWidth) return
      const canvas = document.createElement('canvas')
      const width = (canvas.width = Math.max(1, Math.floor(Math.min(image.naturalWidth, 560, 2400 / aspect))))
      const height = (canvas.height = Math.max(1, Math.round(width * aspect)))
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (!ctx) return
      ctx.drawImage(image, 0, 0, width, height)
      const scan =
        inPlace || blocks.some((b) => b.kind === 'effect' || b.kind === 'display')
          ? ctx.getImageData(0, 0, width, height)
          : undefined
      const calculate = (inPlace: boolean, base?: { lettering: Block[]; notes: Map<string, Box> }) => {
        const ids = new Set<string>()
        for (const b of blocks) {
          if (
            inPlace ||
            !b.box ||
            b.solid ||
            b.fixedBox ||
            b.angle ||
            b.bg === '#101010' ||
            b.kind === 'effect' ||
            b.kind === 'display' ||
            b.kind === 'logo'
          )
            continue
          const [l, t, r, d] = b.box.map((v, i) => Math.round((v * (i % 2 ? height : width)) / 1000))
          if (r <= l || d <= t) continue
          if (hasArtBackdrop(ctx.getImageData(l, t, r - l, d - t).data, b, aspect)) ids.add(b.id)
        }
        // Stacked captions over a drawing are one graphic, even when one line
        // happens to fall mostly over a white wall or sky.
        for (const b of blocks) {
          if (!b.box || b.kind !== 'caption' || b.flow !== 'horizontal' || b.solid || b.fixedBox || b.angle)
            continue
          const [x, y, r, d] = b.box
          if (
            blocks.some(
              (a) =>
                a.box &&
                ids.has(a.id) &&
                a.kind === 'caption' &&
                a.flow === 'horizontal' &&
                Math.abs(a.box[0] - x) < (r - x) * 0.1 &&
                Math.max(a.box[1] - d, y - a.box[3]) < (d - y) * 0.25
            )
          )
            ids.add(b.id)
        }
        const plan = inPlace && scan ? paperDefaults(blocks, scan) : blocks
        const lettering = separateDeliveries(
          plan.map((b) => {
            if (inPlace && b.kind === 'display' && b.box && !b.keepBase && !b.fixedBox) {
              // A simple reversed chapter slug is already on a uniform plaque.
              // Set it there instead of duplicating it as a marginal note.
              if (!b.vertical && /第\s*[0-9０-９一二三四五六七八九十百]+\s*[话話章回卷巻]/u.test(b.text)) {
                const [l, t, r, d] = b.box.map((v, i) => Math.round((v * (i % 2 ? height : width)) / 1000))
                if (r > l && d > t) {
                  const sample = ctx.getImageData(l, t, r - l, d - t).data
                  let dark = 0
                  for (let i = 0; i < sample.length; i += 4) if (sample[i + 1] < 34) dark++
                  if (dark > sample.length * 0.15)
                    return { ...b, kind: 'caption' as const, flow: 'horizontal' as const, lines: 1 }
                }
              }
              if (!b.fixedFlow && b.vertical === false && b.lines && b.lines > 1)
                return { ...b, flow: 'horizontal' as const }
            }
            return ids.has(b.id) ? { ...b, kind: 'display' as const } : b
          })
        )
        if (base) {
          for (const [i, b] of blocks.entries()) if (b.keepBase) lettering[i] = base.lettering[i]
        }
        const placement = lettering.some((b) => b.kind === 'effect' || b.kind === 'display')
          ? notePlacement(scan ?? ctx.getImageData(0, 0, width, height), inPlace, lettering)
          : undefined
        const pauses = new Set(
          inPlace ? lettering.filter((b) => equivalentPause(b, scan)).map((b) => b.id) : []
        )
        return {
          lettering,
          pauses,
          notes: graphicNotes(lettering, target, aspect, placement, inPlace, base?.notes),
        }
      }
      // A manual lock includes the position chosen by the original page-wide
      // layout. Reserve it before placing any neighbouring refined labels.
      const base =
        inPlace && blocks.some((b) => b.keepBase || b.fixedBox || b.fixedFill) ? calculate(false) : undefined
      setPlan({ measured: true, blocks, src, target, ...calculate(inPlace, base) })
    }
    if (image.complete) check()
    else image.addEventListener('load', check)
    return () => image.removeEventListener('load', check)
  }, [paper, blocks, aspect, src, target, inPlace])
  return useMemo(() => {
    if (plan?.blocks === blocks && plan.src === src && plan.target === target) return plan
    const lettering = separateDeliveries(blocks)
    return {
      measured: false,
      lettering,
      pauses: new Set<string>(),
      notes: graphicNotes(lettering, target, aspect),
    }
  }, [blocks, plan, target, aspect, src])
}

export function InkText({
  line: b,
  printed = false,
  preservePause = false,
  note,
  target,
  width,
  height,
  aspect = height / width,
  open,
  expand,
}: {
  line: Block
  printed?: boolean
  preservePause?: boolean
  note?: Box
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
  const [sample, measure] = useState<PrintSample>()
  const [contour, setContour] = useState<PaperContour>()
  const graphic = !!note
  const angle = graphic ? 0 : b.angle || 0
  const sameMarks = (s: string) => s.normalize('NFKC').replace(/\s/g, '')
  const unchanged =
    (!!b.text && sameMarks(b.text) === sameMarks(b.zh) && !b.fixedBox && !b.solid) ||
    (printed && preservePause)
  const box = note || b.box
  const verticalSource = isVertical(b, target, aspect)
  const shown = !!b.zh.trim() && !!box
  const solid = !!b.solid || b.bg === '#101010'
  const aligned = !graphic && !solid && !unchanged && sample?.start !== undefined && verticalSource
  const layout = useMemo(
    () =>
      shown
        ? typeset(
            note
              ? {
                  ...b,
                  box,
                  lines: undefined,
                  heading: undefined,
                  vertical: verticalSource,
                  flow: verticalSource ? 'vertical' : 'horizontal',
                }
              : b,
            target,
            box!,
            aspect,
            graphic || solid ? undefined : sample,
            printed && !b.keepBase && kind === 'paper'
          )
        : null,
    [aspect, box, shown, b, target, sample, graphic, note, solid, verticalSource, printed, kind]
  )
  useLayoutEffect(() => {
    if (!shown || !box || solid || graphic || unchanged) {
      measure(undefined)
      setContour(undefined)
      return
    }
    const c = mask.current
    const img = c?.parentElement?.querySelector<HTMLImageElement>('img.page-img')
    if (!c || !img) return
    const draw = () => {
      if (!img.naturalWidth) return
      try {
        const result = drawPatch(
          c,
          img,
          box,
          !b.fixedBox,
          verticalSource,
          (source, shape) => {
            measure(source)
            setContour(shape)
          },
          b.flow === 'vertical' ? b.lines : 0,
          angle
        )
        if (result === 'plain') {
          c.width = 0
          measure(undefined)
          setContour(undefined)
        }
        setKind(result)
      } catch {
        c.width = 0
        measure(undefined)
        setContour(undefined)
        setKind('plain')
      }
    }
    if (img.complete) draw()
    else img.addEventListener('load', draw)
    return () => img.removeEventListener('load', draw)
  }, [box, shown, solid, b.fixedBox, graphic, unchanged, verticalSource, b.lines, b.flow, angle])
  useLayoutEffect(() => {
    const node = stack.current,
      area = node?.parentElement
    if (!node || !area) return
    // A fallback font, diacritic, joined script or system minimum font
    // size may exceed the estimate. Keep all glyphs, including in print.
    const fit = () => {
      const text = getComputedStyle(node),
        region = getComputedStyle(area)
      const width = parseFloat(region.width),
        height = parseFloat(region.height)
      const tw = parseFloat(text.width),
        th = parseFloat(text.height)
      if (!(width > 0 && height > 0 && tw > 0 && th > 0)) return
      const scale = Math.min(1, width / tw, height / th)
      const free = Math.max(0, height - scale * th)
      const baseline =
        aligned && sample?.start !== undefined
          ? Math.max(-height * 0.087, Math.min(0, sample.start * height - free * 0.5))
          : 0
      let fit = { scale, x: 0, y: baseline, blocked: 0 }
      if (contour && !unchanged && !solid && !graphic && !b.fixedBox) {
        const lines = Array.from(node.children, (row): Box => {
          const el = row as HTMLElement
          const style = getComputedStyle(el)
          const w = parseFloat(style.width),
            h = parseFloat(style.height)
          const em = parseFloat(style.fontSize)
          // Ignore leading and the hanging blank half of the end punctuation.
          const padX = Math.max(0, verticalSource ? (w - em) * 0.5 : em * 0.026)
          const padY = Math.max(0, verticalSource ? em * 0.026 : (h - em) * 0.5)
          const tail = el.classList.contains('hangs') ? em * 0.39 : 0
          const l = el.offsetLeft - tw / 2,
            t = el.offsetTop - th / 2
          return [
            l + padX,
            t + padY,
            l + w - padX - (verticalSource ? 0 : tail),
            t + h - padY - (verticalSource ? tail : 0),
          ]
        })
        fit = fitPaper(contour, lines, width, height, tw, th, scale, baseline)
      }
      node.style.transform = fit.scale < 1 ? 'scale(' + fit.scale + ')' : ''
      node.style.translate = fit.x || fit.y ? fit.x + 'px ' + fit.y + 'px' : ''
      area.dataset.fitScale = fit.scale.toFixed(3)
      area.dataset.protectedOverlap = fit.blocked.toFixed(4)
    }
    fit()
    const watcher = new ResizeObserver(fit)
    watcher.observe(node)
    watcher.observe(area)
    return () => watcher.disconnect()
  }, [
    shown,
    !!expand,
    aligned,
    sample,
    contour,
    verticalSource,
    graphic,
    solid,
    unchanged,
    b.fixedBox,
    layout,
  ])
  if (!shown || !box || !layout) return null
  const surface = graphic || unchanged ? 'paper' : solid ? 'plain' : kind === 'plain' ? 'tone' : kind
  const bg = surface === 'plain' ? b.bg || '#fff' : 'transparent'
  const { lines, size, vertical, cjk, shout, leading, emphasized, headerRatio } = layout
  const measured = !graphic && !solid && !unchanged && cjk && b.flow ? sample : undefined
  const face =
    (b.face === 'hand' ? 'hand' : measured?.face) ||
    b.face ||
    (vertical && /[ぁ-ヿ]/u.test(b.text) ? 'mincho' : '')
  const strong = b.bold || measured?.bold
  const props = {
    className: [
      'ink-zh',
      vertical ? 'vertical' : '',
      cjk ? 'cjk' : '',
      shout ? 'shout' : '',
      strong ? 'heavy' : '',
      graphic ? 'graphic-note' : '',
      printed && !b.keepBase ? 'collection-type' : '',
      unchanged ? 'original-mark' : '',
      lines.length > 1 && (aligned || b.kind === 'caption' || emphasized) ? 'align-start' : '',
    ].join(' '),
    'data-ink-id': b.id,
    'data-fixed': printed && b.fixedBox ? (b.solid ? 'solid' : 'paper') : undefined,
    'data-kind': surface,
    'data-face': face,
    'data-lettering': b.kind,
    'data-source-em': sample?.em.toFixed(1),
    'data-source-lines': sample?.lines,
    'data-source-align': aligned ? 'start' : undefined,
    style: {
      ...rectStyle(box),
      rotate: angle ? angle + 'deg' : undefined,
      fontSize: (size * width) / 1000,
      lineHeight: leading,
      background: bg,
      color: bg === '#101010' || surface === 'reversed' ? '#fff' : measured?.ink || '#0c0b0a',
    },
    lang: target,
    dir: 'auto' as const,
  }
  const words = (
    <span ref={stack} className="letter-stack">
      {lines.map((row, n) => (
        <span
          key={n}
          className={
            'letter-line' +
            (/[。，、．]$/.test(row) ? ' hangs' : '') +
            (n === 0 && emphasized ? ' letter-heading' : '')
          }
          style={n === 0 && emphasized ? { fontSize: headerRatio + 'em' } : undefined}
        >
          {row
            .split(vertical ? /(……|\s|[!?！？]{2}|(?<![0-9])[0-9]{1,2}(?![0-9]))/u : /(……)/u)
            .map((part, i) =>
              vertical && emphasized && n === 0 && /^\s$/u.test(part) ? (
                <span className="heading-gap" key={i}>
                  {part}
                </span>
              ) : vertical && /^(?:\d{1,2}|[!?！？]{2})$/.test(part) ? (
                <span key={i} className="tate-chu-yoko">
                  {part}
                </span>
              ) : part === '……' ? (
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
      {!solid && !graphic && !unchanged && <canvas ref={mask} className="retouched" aria-hidden="true" />}
      {expand ? (
        <button
          {...props}
          onClick={expand}
          aria-expanded={!!open}
          aria-label={'放大对白 · ' + b.zh}
          title="点击放大查看原文和译文"
        >
          {words}
        </button>
      ) : (
        <div {...props}>{words}</div>
      )}
    </>
  )
}
