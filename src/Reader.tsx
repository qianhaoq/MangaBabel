import { enabledFor, useEdition, type Edition } from './collection'
import { TargetPicker } from './Settings'
import { StoryDialog } from './StoryDialog'
import { PolishDialog } from './PolishDialog'
import { isVertical, overlappingLetters } from './lettering'
import { InkText, rectStyle, useLettering } from './InkText'
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointer } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  TriangleAlert,
  BookOpen,
  Bookmark,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Ellipsis,
  Feather,
  FileImage,
  FileText,
  ImagePlus,
  Languages,
  Library,
  Maximize,
  Minimize,
  Minus,
  MoveDiagonal2,
  PanelLeft,
  PanelLeftClose,
  PencilLine,
  Plus,
  RefreshCcw,
  RotateCcw,
  Save,
  ScanText,
  Settings,
  SquareDashedMousePointer,
  Trash2,
  BookA,
  List,
  ChevronUp,
  X,
  Printer,
  Layers,
  LockKeyhole,
  LockOpen,
  WandSparkles,
} from 'lucide-react'
import {
  api,
  jobLive,
  engineName,
  langName,
  remember,
  safeRead,
  errorMessage,
  exportTranslation,
  type State,
  type Actions,
  type Book,
  type Job,
  type Mode,
  type Brief,
  type Block,
  type Box,
  type Page,
  type PageData,
} from './model'
import { SourceLink, IconBtn, Spinner, Empty, Menu } from './ui'

type Props = {
  book: Book
  state: State
  actions: Actions
  onClose: () => void
  initialMode?: Mode
  initialPage?: number
  modal: boolean
}
const modes: Mode[] = ['original', 'bilingual', 'chinese']
const bound = (n: number, min = 0, max = 1000) => Math.min(max, Math.max(min, n))
const pixels = (e: ReactPointer, rect: DOMRect) =>
  [
    bound(Math.round(((e.clientX - rect.x) / rect.width) * 1000)),
    bound(Math.round(((e.clientY - rect.y) / rect.height) * 1000)),
  ] as const
const buttonMode = (m?: string): m is Mode => modes.some((i) => i === m)
type Action = {
  kind: 'draw' | 'move' | 'size' | 'place'
  start: readonly [number, number]
  box?: Box
  id?: string
}
function PageCanvas({
  edition,
  onEditionError,
  clean,
  page,
  blocks,
  mode,
  tool,
  setTool,
  active,
  select,
  change,
  region,
  zoom,
  fit,
  focus,
  changePage,
}: {
  page: Page
  edition?: Edition
  onEditionError: () => void
  clean: boolean
  blocks: Block[]
  mode: Mode
  tool: string
  setTool: (t: string) => void
  active: string
  select: (id: string) => void
  change: (list: Block[]) => void
  region: (box: Box) => void
  zoom: number
  fit: boolean
  focus: boolean
  changePage: (n: number) => void
}) {
  const image = useRef<HTMLDivElement>(null),
    viewport = useRef<HTMLDivElement>(null)
  const drag = useRef<Action | null>(null)
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 })
  const [box, preview] = useState<Box | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [expanded, setExpanded] = useState('')
  const selectedIndex = blocks.findIndex((b) => b.id === expanded)
  const card = mode === 'chinese' && !clean ? blocks[selectedIndex] : undefined
  useEffect(() => {
    setExpanded('')
  }, [mode])
  useEffect(() => {
    if (!card) return
    const dismiss = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) {
        e.preventDefault()
        e.stopImmediatePropagation()
        setExpanded('')
      }
    }
    const clickAway = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest('.ink-zh,.line-card')) setExpanded('')
    }
    window.addEventListener('keydown', dismiss, true)
    window.addEventListener('pointerdown', clickAway, true)
    return () => {
      window.removeEventListener('keydown', dismiss, true)
      window.removeEventListener('pointerdown', clickAway, true)
    }
  }, [card])
  useLayoutEffect(() => {
    if (!card) return
    const pin = image.current?.querySelector('.ink-zh[aria-expanded=true]')
    if (pin && viewport.current) {
      const a = pin.getBoundingClientRect(),
        r = viewport.current.getBoundingClientRect()
      if (a.top < r.top + 10 || a.bottom > r.bottom - 10 || a.left < r.left || a.right > r.right)
        pin.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' })
    }
  }, [card])
  useLayoutEffect(() => {
    const node = viewport.current
    if (!node) return
    const resize = () => setDimensions({ width: node.clientWidth, height: node.clientHeight })
    resize()
    const ob = new ResizeObserver(resize)
    ob.observe(node)
    return () => ob.disconnect()
  }, [])
  useEffect(() => {
    if (viewport.current) {
      viewport.current.scrollTop = 0
      viewport.current.scrollLeft = (viewport.current.scrollWidth - viewport.current.clientWidth) / 2
    }
  }, [page.idx, zoom, fit, dimensions.width])
  const ratio = page.height / page.width
  const { lettering, notes } = useLettering(image, blocks, page.target, ratio, page.src)
  const pad = dimensions.width < 630 ? 12 : 42
  const base = Math.max(
    190,
    fit
      ? Math.min(dimensions.width - pad, 1090)
      : Math.min(dimensions.width - pad, (dimensions.height - (focus ? 10 : 32)) / ratio)
  )
  const width = Math.round(base * zoom),
    height = Math.round(width * ratio)
  const isEdit = mode === 'bilingual' && !focus
  function start(e: ReactPointer, kind: Action['kind'], block?: Block) {
    if (!image.current || e.button !== 0) return
    if (kind === 'draw' && tool === 'select') return
    if (kind === 'draw' && tool === 'place') kind = 'place'
    e.preventDefault()
    e.stopPropagation()
    const point = pixels(e, image.current.getBoundingClientRect())
    drag.current = { kind, start: point, box: block?.box ?? undefined, id: block?.id }
    image.current.setPointerCapture(e.pointerId)
  }
  function move(e: ReactPointer) {
    const act = drag.current
    if (!act || !image.current) return
    const [x, y] = pixels(e, image.current.getBoundingClientRect())
    const [a, b] = act.start
    if (!act.box) return preview([Math.min(x, a), Math.min(y, b), Math.max(x, a), Math.max(y, b)])
    const [l, t, r, d] = act.box
    if (act.kind === 'move') {
      const dx = bound(x - a, -l, 1000 - r),
        dy = bound(y - b, -t, 1000 - d)
      preview([l + dx, t + dy, r + dx, d + dy])
    } else preview([l, t, bound(x, l + 10, 1000), bound(y, t + 8, 1000)])
  }
  function finish() {
    const act = drag.current
    if (!act) return
    if (box && box[2] - box[0] >= 9 && box[3] - box[1] >= 6) {
      if (act.kind === 'draw') region(box)
      else
        change(
          blocks.map((bl) =>
            bl.id === (act.kind === 'place' ? active : act.id) ? { ...bl, box, fixedBox: true } : bl
          )
        )
      setTool('select')
    }
    preview(null)
    drag.current = null
  }
  return (
    <div ref={viewport} className={'page-viewport ' + (focus ? 'focus-viewport' : '')}>
      <div
        className="paper-outer"
        style={{ width: Math.max(width + pad, dimensions.width), minHeight: dimensions.height }}
      >
        <div
          ref={image}
          className={'paper ' + (isEdit && tool !== 'select' ? 'drawing' : '')}
          style={{ width, height, visibility: dimensions.width ? 'visible' : 'hidden' }}
          onPointerDown={(e) => {
            if (isEdit) start(e, 'draw')
          }}
          onPointerMove={move}
          onPointerUp={finish}
          onPointerCancel={() => {
            drag.current = null
            preview(null)
          }}
        >
          <img
            className="page-img"
            src={page.src}
            onLoad={() => setLoaded(true)}
            draggable="false"
            alt={'漫画原图 第 ' + page.idx + ' 页'}
          />
          {!loaded && (
            <span className="img-load">
              <Spinner />
            </span>
          )}
          {mode === 'chinese' && edition && (
            <>
              <img
                className="edition-image"
                onError={onEditionError}
                draggable="false"
                src={clean ? edition.background : edition.src}
                alt={clean ? '精修底图' : '收藏级汉化 第 ' + page.idx + ' 页'}
              />
              {!clean &&
                edition.hotspots.map(({ index, box, angle }) => {
                  const b = blocks[index - 1]
                  return (
                    b && (
                      <button
                        key={b.id}
                        className="ink-zh edition-hotspot"
                        style={{ ...rectStyle(box), rotate: angle ? angle + 'deg' : undefined }}
                        title="点击放大查看原文和译文"
                        aria-expanded={card?.id === b.id}
                        aria-label={'放大对白 · ' + b.zh}
                        onClick={() => setExpanded(expanded === b.id ? '' : b.id)}
                      />
                    )
                  )
                })}
            </>
          )}
          {mode === 'chinese' &&
            !edition &&
            lettering.map((b) => (
              <InkText
                target={page.target}
                note={notes.get(b.id)}
                key={b.id}
                line={b}
                aspect={page.height / page.width}
                width={width}
                height={height}
                open={card?.id === b.id}
                expand={() => setExpanded(expanded === b.id ? '' : b.id)}
              />
            ))}
          {isEdit &&
            edition?.unboxed?.map((area, i) => (
              <span className="edition-gap" aria-hidden="true" key={i} style={rectStyle(area)} />
            ))}
          {isEdit &&
            blocks.map((b, i) => {
              if (!b.box) return null
              const selected = b.id === active
              const rect = selected && drag.current?.id === b.id && box ? box : b.box
              return (
                <div
                  className={
                    'region ' + (selected ? 'active' : '') + ' ' + (tool !== 'select' ? 'passive' : '')
                  }
                  key={b.id}
                  style={{ ...rectStyle(rect), rotate: b.angle ? b.angle + 'deg' : undefined }}
                  onClick={() => select(b.id)}
                >
                  <button
                    className="pin"
                    aria-label={'定位对白 ' + (i + 1)}
                    onClick={(e) => {
                      e.stopPropagation()
                      select(b.id)
                    }}
                    style={{ left: rect[0] < 23 ? '0' : undefined }}
                  >
                    {i + 1}
                  </button>
                  {selected && (
                    <>
                      <div
                        className="move-zone"
                        title="拖动调整位置"
                        onPointerDown={(e) => start(e, 'move', b)}
                      />
                      <div
                        className="resize"
                        title="拖动调整大小"
                        onPointerDown={(e) => start(e, 'size', b)}
                      />
                    </>
                  )}
                </div>
              )
            })}
          {box && !drag.current?.box && <div className="rubberband" style={rectStyle(box)} />}
          {focus && (
            <>
              <button className="tap-zone prev" title="上一页" onClick={() => changePage(-1)} />
              <button className="tap-zone next" title="下一页" onClick={() => changePage(1)} />
            </>
          )}
        </div>
      </div>
      {card && (
        <section
          className={'line-card ' + (card.box && card.box[1] + card.box[3] > 1000 ? 'upper' : 'lower')}
          role="region"
          aria-label="放大对白"
          aria-live="polite"
        >
          <div className="line-nav">
            <IconBtn
              label="上一句"
              disabled={selectedIndex <= 0}
              onClick={() => setExpanded(blocks[selectedIndex - 1].id)}
            >
              <ChevronLeft size={17} />
            </IconBtn>
            <span>
              {selectedIndex + 1} / {blocks.length}
            </span>
            <IconBtn
              label="下一句"
              disabled={selectedIndex === blocks.length - 1}
              onClick={() => setExpanded(blocks[selectedIndex + 1].id)}
            >
              <ChevronRight size={17} />
            </IconBtn>
            <IconBtn label="关闭放大对白" onClick={() => setExpanded('')}>
              <X size={17} />
            </IconBtn>
          </div>
          <div className="line-content">
            <p dir="auto" lang={page.target}>
              {card.zh}
            </p>
            {card.text && <small>{card.text}</small>}
          </div>
        </section>
      )}
    </div>
  )
}
export function Reader({
  book: b,
  state: s,
  actions: a,
  onClose,
  initialMode,
  initialPage,
  modal: outerModal,
}: Props) {
  const [polishing, setPolishing] = useState(false)
  const [memory, setMemory] = useState(false)
  const modal = outerModal || polishing || memory
  const target = s.languages[s.settings.target]
  // Normal opening always paints the selected language on the page as soon
  // as its draft exists. A deep link can still explicitly open proofreading.
  const [mode, setMode] = useState<Mode>(buttonMode(initialMode) ? initialMode : 'chinese')
  const [peeking, peek] = useState(false)
  const [idx, setIdx] = useState(bound(initialPage || b.position || 1, 1, b.total || 1))
  const [page, loadPage] = useState<Page | null>(null),
    [pages, setPages] = useState<Brief[]>([])
  const [blocks, setBlocks] = useState<Block[]>([]),
    [active, activate] = useState('')
  const [zoom, setZoom] = useState(1),
    [fit, setFit] = useState(window.innerWidth < 760)
  const [thumbs, showThumbs] = useState(safeRead('thumbnails', 'yes') !== 'no' && window.innerWidth > 1090)
  const [focus, fullscreen] = useState(false),
    [tool, setTool] = useState('select')
  const [loading, work] = useState(false),
    [saving, setSaving] = useState(false),
    [error, report] = useState('')
  const [revision, reload] = useState(0),
    [mobileList, expand] = useState(false)
  const [textJob, setTextJob] = useState('')
  const request = useRef(0),
    lastPage = useRef(0),
    seenJobs = useRef(new Set(s.jobs.filter((j) => !jobLive(j)).map((j) => j.id)))
  const compare = mode === 'bilingual' && !focus
  const overlaps = compare ? overlappingLetters(blocks) : []
  const currentOverlap = overlaps.findIndex((i) => blocks[i].id === active)
  const locate = overlaps[currentOverlap + 1] ?? overlaps[0]
  const dirty = !!page && JSON.stringify(blocks) !== JSON.stringify(page.blocks)
  const live = s.jobs.find(
    (j) => j.bookId === b.id && (j.target || 'zh-Hans') === s.settings.target && jobLive(j)
  )
  const livePage = live && (live.mode === 'chapter' || live.mode === 'edition' || live.page === idx)
  const completed = s.jobs.find(
    (j) => j.bookId === b.id && (j.target || 'zh-Hans') === s.settings.target && !jobLive(j)
  )
  const ready = !!page?.translatedAt
  const collection = !!enabledFor(s)
  const {
    pending,
    edition,
    error: editionError,
    onFailure: onEditionError,
  } = useEdition(
    b.id,
    page,
    collection && !dirty && page?.idx === idx && page.target === s.settings.target && mode !== 'original'
  )
  const [cleanPage, showClean] = useState<Edition>()
  const clean = !!edition && edition === cleanPage && mode === 'chinese' && !focus
  const canPolish = blocks.some((bl) => bl.text.trim() && bl.zh.trim())
  const polishBusy = !!live || !!textJob || saving || loading || !page
  const total = b.total || 1
  const cfg = s.settings
  const draftKey = (p: Page) => 'mangababel.draft.' + p.target + '.' + b.id + '.' + p.idx + '.' + p.version
  const apply = (r: PageData) => {
    let list = r.page?.blocks || []
    try {
      const pending = r.page && sessionStorage.getItem(draftKey(r.page))
      if (pending) {
        const data = JSON.parse(pending)
        if (Array.isArray(data) && JSON.stringify(list) !== pending) {
          list = data
          a.notice('已恢复本标签页未保存的校对')
        }
      }
    } catch {}
    loadPage(r.page)
    setPages(r.pages)
    setBlocks(list)
    setTool('select')
    activate('')
    report('')
  }
  useEffect(() => {
    if (!page || page.idx !== idx) return
    try {
      if (dirty) sessionStorage.setItem(draftKey(page), JSON.stringify(blocks))
      else sessionStorage.removeItem(draftKey(page))
    } catch {}
  }, [page, blocks, idx, dirty])
  useEffect(() => {
    if (location.hash.startsWith('#/read/' + b.id))
      history.replaceState(null, '', '#/read/' + b.id + '?mode=' + mode + '&p=' + idx)
  }, [mode, idx, b.id])
  const switchMode = (m: Mode) => {
    setMode(m)
    peek(false)
    setTool('select')
    expand(false)
    if (m === 'bilingual') fullscreen(false)
  }
  const select = (id: string) => {
    activate(id)
    expand(true)
    window.setTimeout(
      () => document.getElementById('block-' + id)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }),
      50
    )
  }
  const goBack = async () => {
    if (dirty && !(await save())) return
    onClose()
  }
  useEffect(() => {
    const current = ++request.current
    work(true)
    report('')
    activate('')
    setTool('select')
    if (lastPage.current !== idx) {
      loadPage(null)
      setBlocks([])
    }
    lastPage.current = idx
    const ctrl = new AbortController()
    api<PageData>('books/' + b.id + '/pages/' + idx, 'POST', {}, ctrl.signal)
      .then(async (r) => {
        if (request.current !== current) return
        apply(r)
        if (r.book.position !== idx || !r.book.lastRead || (!r.book.finished && r.book.total === 1))
          await a.patch(r.book, { position: idx, opened: true })
        else if (r.book.total !== b.total || b.available !== r.book.available) await a.refresh()
      })
      .catch((e) => {
        if (request.current === current && !ctrl.signal.aborted) {
          if (e.status === 416 && e.total) {
            a.refresh()
            setIdx(e.total)
            a.notice('已到本话最后一页')
            return
          }
          report(errorMessage(e))
        }
      })
      .finally(() => {
        if (current === request.current) work(false)
      })
    return () => {
      ctrl.abort()
      request.current++
    }
  }, [b.id, idx, revision])
  useEffect(() => {
    if (!completed || seenJobs.current.has(completed.id)) return
    seenJobs.current.add(completed.id)
    if (completed.status === 'completed')
      a.notice(
        completed.mode === 'edition'
          ? completed.message
          : completed.mode === 'chapter'
            ? '整话翻译已完成'
            : '翻译已完成'
      )
    if (completed.status === 'failed') a.notice(completed.error || '翻译失败', 'error')
    if (!dirty && (completed.mode === 'chapter' || completed.mode === 'edition' || completed.page === idx))
      reload((n) => n + 1)
  }, [completed, idx, dirty])
  useEffect(() => {
    if (!live || live.mode !== 'chapter' || !live.done) return
    let valid = true
    api<PageData>('books/' + b.id + '/pages/' + idx)
      .then((r) => {
        if (!valid) return
        setPages(r.pages)
        if (r.page && r.page.version !== page?.version && !dirty) apply(r)
      })
      .catch(() => {})
    return () => {
      valid = false
    }
  }, [live?.done, idx])
  useEffect(() => {
    if (!dirty) return
    const unload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', unload)
    return () => window.removeEventListener('beforeunload', unload)
  }, [dirty])
  useEffect(() => {
    document.querySelector('.thumb.chosen')?.scrollIntoView({ block: 'nearest' })
  }, [idx, thumbs])
  const save = async () => {
    if (!page || !dirty) return true
    if (saving) return false
    if (blocks.some((b) => !b.zh.trim() && !b.text.trim())) {
      a.notice('有空白对白，请补充文字或移除。', 'error')
      return false
    }
    setSaving(true)
    try {
      const r = await api<PageData>('books/' + b.id + '/pages/' + idx, 'PUT', {
        blocks,
        version: page.version,
        target: page.target,
      })
      const newer = latestBlocks.current !== blocks
      try {
        if (newer) sessionStorage.setItem(draftKey(r.page), JSON.stringify(latestBlocks.current))
        sessionStorage.removeItem(draftKey(page))
      } catch {}
      if (newer) {
        loadPage(r.page)
        setPages(r.pages)
        a.notice('已保存上一版，刚才的修改仍在校对区。')
        return false
      }
      apply(r)
      await a.refresh()
      a.notice('译文与位置已保存')
      return true
    } catch (e) {
      a.notice(errorMessage(e), 'error')
      return false
    } finally {
      setSaving(false)
    }
  }
  const finishEdit = async () => {
    if (dirty && !(await save())) return
    activate('')
    switchMode('chinese')
  }
  const turn = async (n: number) => {
    if (saving || n < 1 || n > total || n === idx) return
    if (textJob) {
      a.notice('请等待当前对白翻译完成')
      return
    }
    if (dirty && !(await save())) return
    setIdx(n)
    peek(false)
    if (mode === 'original') switchMode('chinese')
    expand(false)
  }
  const translate = async (kind: Job['mode'], box?: Box) => {
    if (dirty && !(await save())) return
    if (!page || livePage) return
    if (mode === 'original') switchMode('chinese')
    await a.translate(b, kind, idx, box, kind === 'page' && !!page.translatedAt)
  }
  const latestBlocks = useRef(blocks)
  latestBlocks.current = blocks
  const calibrate = async () => {
    if (!page || polishBusy) return
    setTextJob('calibration')
    const current = request.current
    try {
      const { boxes } = await api<{ boxes: (Box | null)[] }>('books/' + b.id + '/calibrate/' + idx, 'POST', {
        blocks,
        version: page.version,
        target: page.target,
      })
      if (current !== request.current) return
      if (latestBlocks.current !== blocks || blocks.length !== boxes.length) {
        a.notice('对白已修改，请重新校准。')
        return
      }
      let changes = 0
      const next = blocks.map((bl, i) => {
        const box = boxes[i]
        if (bl.fixedBox || !box || JSON.stringify(box) === JSON.stringify(bl.box)) return bl
        changes++
        return { ...bl, box }
      })
      if (!changes) return a.notice('没有需要调整的位置，已保留手动框。')
      setBlocks(next)
      switchMode('bilingual')
      a.notice('已调整 ' + changes + ' 处位置，核对后保存。')
    } catch (e) {
      a.notice(errorMessage(e), 'error')
    } finally {
      setTextJob('')
    }
  }
  const translateOne = async (bl: Block) => {
    if (!bl.text.trim()) return
    setTextJob(bl.id)
    try {
      const r = await api<{ blocks: Block[] }>('text', 'POST', { bookId: b.id, content: [bl.text] })
      setBlocks((bs) => bs.map((x) => (x.id === bl.id ? { ...x, zh: r.blocks[0].zh } : x)))
    } catch (e) {
      a.notice(errorMessage(e), 'error')
    } finally {
      setTextJob('')
    }
  }
  const changeBlock = (id: string, data: Partial<Block>) =>
    setBlocks((list) => list.map((bl) => (bl.id === id ? { ...bl, ...data } : bl)))
  const createBlock = (box: Box | null = null) => {
    const id = crypto.randomUUID()
    setBlocks((list) => [...list, { id, text: '', zh: '', box, ...(box ? { fixedBox: true } : {}) }])
    select(id)
    window.setTimeout(
      () => document.querySelector<HTMLTextAreaElement>('#block-' + id + ' textarea')?.focus(),
      90
    )
  }
  const addFiles = async (files?: File[]) => {
    if (dirty && !(await save())) return
    a.show({ kind: 'add', forBook: { ...b, position: idx }, files })
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (modal || e.defaultPrevented || e.isComposing || document.querySelector('.reader .drop .menu'))
        return
      if ((e.metaKey || e.ctrlKey) && e.key === 's') {
        e.preventDefault()
        save()
        return
      }
      if (
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName || '') ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey
      )
        return
      if (
        e.code === 'Space' &&
        mode === 'chinese' &&
        ready &&
        !document.activeElement?.closest('button,a,[contenteditable]')
      ) {
        e.preventDefault()
        peek(true)
      } else if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        e.preventDefault()
        turn(idx + 1)
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault()
        turn(idx - 1)
      } else if (e.key === 'Escape') {
        if (tool !== 'select') setTool('select')
        else if (focus) fullscreen(false)
        else if (active) activate('')
        else if (compare) finishEdit()
        else if (mode === 'original') switchMode('chinese')
        else goBack()
      } else if (e.key.toLowerCase() === 'f') {
        toggleFocus()
      } else if (['1', '2', '3'].includes(e.key)) switchMode(modes[Number(e.key) - 1])
    }
    const onPaste = (e: ClipboardEvent) => {
      if (modal || ['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName || '')) return
      const images = Array.from(e.clipboardData?.files || []).filter((f) => f.type.startsWith('image/'))
      if (images.length) {
        e.preventDefault()
        addFiles(images)
      }
    }
    const release = (event: Event) => {
      if (!(event instanceof KeyboardEvent) || event.code === 'Space') peek(false)
    }
    window.addEventListener('blur', release)
    window.addEventListener('keyup', release)
    window.addEventListener('keydown', onKey)
    window.addEventListener('paste', onPaste)
    return () => {
      window.removeEventListener('blur', release)
      window.removeEventListener('keyup', release)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('paste', onPaste)
    }
  })
  const download = async (onlyZH: boolean) => {
    if (dirty && !(await save())) return
    try {
      await exportTranslation(b, onlyZH)
    } catch (e) {
      a.notice(errorMessage(e), 'error')
    }
  }
  const openChapters = async () => {
    if (dirty && !(await save())) return
    a.show({ kind: 'chapters', book: b })
  }
  const nextOnSite = async () => {
    if (dirty && !(await save())) return
    a.show({ kind: 'add', url: b.nextUrl })
  }
  const toggleFocus = () => {
    if (compare) setMode('chinese')
    showClean(undefined)
    fullscreen(!focus)
  }
  const toggleRail = () => {
    showThumbs(!thumbs)
    remember('thumbnails', thumbs ? 'no' : 'yes')
  }
  const stop = async () => {
    if (live) {
      await api('jobs/' + live.id, 'DELETE')
      await a.refresh()
    }
  }
  const cancelEdits = () => {
    setBlocks(page?.blocks || [])
    activate('')
    setTool('select')
  }
  return (
    <div
      className={
        'reader ' +
        (focus ? 'focus ' : '') +
        (compare ? 'compare ' : '') +
        (mobileList ? 'mobile-list ' : '') +
        (thumbs ? 'has-thumbs ' : '')
      }
      onDragOver={(e) => {
        if (!modal) e.preventDefault()
      }}
      onDrop={(e) => {
        if (!modal && e.dataTransfer.files.length) {
          e.preventDefault()
          addFiles(Array.from(e.dataTransfer.files))
        }
      }}
    >
      <header className="r-head">
        <div className="r-heading">
          <IconBtn label="返回工作台" className="back" onClick={goBack}>
            <ArrowLeft size={21} />
          </IconBtn>
          <i />
          <button className="r-title" onClick={openChapters}>
            <b>{b.title}</b>
            <span>{b.chapter}</span>
            <ChevronDown size={14} />
          </button>
        </div>
        <div className="r-actions">
          <IconBtn
            label={b.saved ? '取消收藏' : '加入收藏'}
            className={'r-bookmark' + (b.saved ? ' accent' : '')}
            onClick={() => a.star(b)}
          >
            <Bookmark size={18} fill={b.saved ? 'currentColor' : 'none'} />
          </IconBtn>
          <IconBtn label="专注阅读 · F" className="focus-btn" onClick={toggleFocus}>
            <Maximize size={17} />
          </IconBtn>
          <Menu label="阅读器选项" trigger={<Ellipsis size={20} />}>
            {!compare && ready && (
              <button onClick={() => switchMode(mode === 'original' ? 'chinese' : 'original')}>
                <FileImage />
                {mode === 'original' ? '显示译文' : '查看原图'}
              </button>
            )}
            <button className="mobile-bookmark" onClick={() => a.star(b)}>
              <Bookmark />
              {b.saved ? '取消收藏' : '加入收藏'}
            </button>
            <button onClick={() => a.show({ kind: 'book', book: b })}>
              <PencilLine />
              作品信息与笔记
            </button>
            <button disabled={polishBusy || dirty} onClick={() => setMemory(true)}>
              <BookA />
              作品记忆
            </button>
            <button disabled={polishBusy || !blocks.length} onClick={calibrate}>
              <ScanText />
              校准本页位置
            </button>
            <button onClick={openChapters}>
              <Library />
              章节目录
            </button>
            <SourceLink b={b} cls="item">
              <ArrowUpRight size={16} />
              打开原站
            </SourceLink>
            <button onClick={() => addFiles()}>
              <ImagePlus />
              导入漫画页
            </button>
            <button onClick={toggleFocus}>
              <Maximize />
              专注阅读
            </button>
            <div className="line" />
            {canPolish && (
              <button disabled={polishBusy} onClick={() => setPolishing(true)}>
                <Feather /> 润色本页对白
              </button>
            )}
            <button
              onClick={async () => {
                if (dirty && !(await save())) return
                a.show({ kind: 'print', book: b })
              }}
            >
              <Printer />
              {cfg.target === 'zh-Hans' ? '打印中文版' : '打印译文'} / 存为 PDF
            </button>
            <button onClick={() => download(false)}>
              <Download />
              导出双语稿
            </button>
            <button onClick={() => download(true)}>
              <FileText />
              导出译稿
            </button>
            <button onClick={() => a.show({ kind: 'settings' })}>
              <Settings />
              翻译设置
            </button>
            <button onClick={() => a.show({ kind: 'help' })}>
              <BookOpen />
              使用帮助
            </button>
          </Menu>
          <span className="r-divider" />
          {!compare && (
            <TargetPicker state={s} actions={a} reader disabled={dirty || saving || !!textJob || !!live} />
          )}
          {compare ? (
            <button className="btn dark small r-finish" disabled={saving || !!textJob} onClick={finishEdit}>
              <Check size={15} />
              完成校对
            </button>
          ) : mode === 'original' && ready ? (
            <button className="btn dark small r-finish" onClick={() => switchMode('chinese')}>
              显示译文
            </button>
          ) : livePage ? (
            <div className="r-progress">
              <span role="status" title={live.message}>
                <Spinner size={14} />
                {live.mode === 'chapter' || live.mode === 'edition'
                  ? live.done + ' / ' + live.total
                  : '翻译中'}
              </span>
              <IconBtn label={live.mode === 'edition' ? '停止精修' : '停止翻译'} onClick={stop}>
                <X size={14} />
              </IconBtn>
            </div>
          ) : (
            <div className={'page-action' + (ready ? ' proof-action' : '')}>
              <button
                className="r-translate"
                disabled={loading || !page}
                onClick={() => (ready ? switchMode('bilingual') : translate('page'))}
              >
                {ready ? <PencilLine size={15} /> : <Languages size={16} />}
                {ready ? '校对译文' : '翻译本页'}
              </button>
              <Menu label="更多翻译选项" trigger={<ChevronDown size={15} />}>
                {collection && b.translated > 0 && (
                  <button
                    disabled={loading || !page || !!live}
                    title="仅在本机排版已保存的中文译稿"
                    onClick={() => translate('edition')}
                  >
                    <WandSparkles /> 精修整话
                  </button>
                )}
                {total > 1 && b.translated < total && (
                  <button disabled={loading || !page || !!live} onClick={() => translate('chapter')}>
                    <BookOpen />
                    翻译整话
                  </button>
                )}
                {ready ? (
                  <button disabled={loading || !page} onClick={() => translate('page')}>
                    <RefreshCcw />
                    重译本页
                  </button>
                ) : (
                  <button disabled={loading || !page} onClick={() => switchMode('bilingual')}>
                    <PencilLine />
                    校对译文
                  </button>
                )}
                <button
                  disabled={loading || !page}
                  onClick={() => {
                    switchMode('bilingual')
                    setTool('draw')
                  }}
                >
                  <ScanText />
                  框选补译
                </button>
                <button onClick={() => a.show({ kind: 'settings' })}>
                  <Settings />
                  翻译设置
                </button>
              </Menu>
            </div>
          )}
        </div>
      </header>
      <div className="reader-main">
        {thumbs && !focus && (
          <aside className="thumb-strip">
            <div className="thumb-head">
              <span>页面</span>
              <IconBtn label="收起缩略图" onClick={toggleRail}>
                <PanelLeftClose size={16} />
              </IconBtn>
            </div>
            <div className="thumb-scroll">
              {Array.from({ length: total }, (_, i) => i + 1).map((n) => {
                const brief = pages.find((p) => p.idx === n)
                return (
                  <button
                    className={'thumb ' + (n === idx ? 'chosen' : '')}
                    title={'第 ' + n + ' 页'}
                    key={n}
                    onClick={() => turn(n)}
                  >
                    <div>
                      {brief ? (
                        <img loading="lazy" alt="" src={'/api/books/' + b.id + '/thumbs/' + n} />
                      ) : (
                        <FileImage size={19} />
                      )}
                    </div>
                    <span>
                      {n}
                      {brief?.translatedAt && <Check size={11} />}
                    </span>
                  </button>
                )
              })}
            </div>
          </aside>
        )}
        <section className="r-stage">
          {focus && (
            <IconBtn label="退出专注阅读" className="exit-focus" onClick={() => fullscreen(false)}>
              <Minimize size={18} />
            </IconBtn>
          )}
          {page && page.idx === idx ? (
            <PageCanvas
              key={page.idx}
              edition={edition}
              onEditionError={onEditionError}
              clean={clean}
              page={page}
              blocks={blocks}
              mode={peeking ? 'original' : mode}
              tool={tool}
              setTool={setTool}
              active={active}
              select={select}
              change={setBlocks}
              region={(box) => translate('region', box)}
              zoom={zoom}
              fit={fit}
              focus={focus}
              changePage={(n) => turn(idx + n)}
            />
          ) : loading ? (
            <div className="r-loading">
              <Spinner size={26} />
              <b>正在载入第 {idx} 页</b>
              <small>{b.kind === 'chapter' ? '首次打开需要从原站读取，请稍候。' : '正在读取漫画原图…'}</small>
            </div>
          ) : (
            <div className="r-error">
              <Empty title="暂时无法载入本页">{error || '请选择其他页码，或导入本页图片。'}</Empty>
              <div>
                {b.kind === 'chapter' && (
                  <button className="btn light small" onClick={() => reload((i) => i + 1)}>
                    <RefreshCcw size={15} />
                    重试
                  </button>
                )}
                <SourceLink b={b} cls="btn light small" />
                <button className="btn dark small" onClick={() => addFiles()}>
                  <ImagePlus size={16} />
                  导入图片
                </button>
              </div>
            </div>
          )}
          {tool !== 'select' && compare && (
            <div className="selection-help">
              {tool === 'draw' ? '在原图上拖出需要翻译的区域' : '拖出放置这条译文的区域'}
              <button onClick={() => setTool('select')}>取消</button>
            </div>
          )}
          {!compare &&
            !focus &&
            completed?.status === 'failed' &&
            !livePage &&
            completed.current === idx &&
            !ready && (
              <div role="alert" className="selection-help">
                {completed.error}
              </div>
            )}
          <div className="r-dock">
            <div className="dock-start">
              <IconBtn label={thumbs ? '隐藏页面' : '显示页面'} onClick={toggleRail}>
                <PanelLeft size={17} />
              </IconBtn>
              <button className="text-btn" onClick={openChapters}>
                <List size={17} />
                <span>目录</span>
              </button>
              {mode === 'chinese' && !peeking && (pending || editionError || edition) && (
                <button
                  type="button"
                  className={
                    'edition-status' + (editionError ? ' fallback' : '') + (clean ? ' inspecting' : '')
                  }
                  aria-pressed={clean}
                  disabled={!edition}
                  title={
                    editionError ||
                    (pending
                      ? '正在本机精修，暂时显示基础排字'
                      : clean
                        ? '返回汉化成稿'
                        : '查看擦字底图 · ' +
                          (edition?.count ? '已精修 ' + edition.count + ' 处' : '按已保存的译稿排版') +
                          (edition?.unboxed?.length ? ' · 请在校对区查看疑似漏框' : '') +
                          (edition?.review.length
                            ? ' · 建议复看第 ' + edition.review.join('、') + ' 框'
                            : ''))
                  }
                  onClick={() => showClean(clean ? undefined : edition)}
                >
                  {pending ? (
                    <Spinner size={14} />
                  ) : editionError ? (
                    <TriangleAlert size={14} />
                  ) : (
                    <Layers size={14} />
                  )}
                  {!!edition?.unboxed?.length && !clean && (
                    <i className="edition-flag" aria-label="疑似漏框" />
                  )}
                  <span>
                    {pending ? '精修中' : editionError ? '基础排字' : clean ? '返回成稿' : '收藏级 A'}
                  </span>
                </button>
              )}
            </div>
            <div className="pager">
              <IconBtn label="上一页" disabled={idx === 1} onClick={() => turn(idx - 1)}>
                <ChevronLeft size={21} />
              </IconBtn>
              <div className="page-numbers">
                <select
                  className="page-select"
                  aria-label="选择页码"
                  value={idx}
                  onChange={(e) => turn(Number(e.target.value))}
                >
                  {Array.from({ length: total }, (_, i) => (
                    <option key={i + 1} value={i + 1}>
                      第 {i + 1} 页
                    </option>
                  ))}
                </select>
                <b>{idx}</b>
                <span>/</span>
                {total}
                <ChevronDown size={13} />
              </div>
              {idx === total && b.nextUrl ? (
                <button className="text-btn" onClick={nextOnSite}>
                  下一话
                  <ChevronRight size={16} />
                </button>
              ) : (
                <IconBtn label="下一页" disabled={idx >= total} onClick={() => turn(idx + 1)}>
                  <ChevronRight size={21} />
                </IconBtn>
              )}
            </div>
            <div className="zooms">
              <IconBtn
                label="缩小"
                disabled={zoom <= 0.6}
                onClick={() => setZoom((n) => Math.max(0.6, n - 0.2))}
              >
                <Minus size={16} />
              </IconBtn>
              <button title="还原缩放" onClick={() => setZoom(1)}>
                {Math.round(zoom * 100)}%
              </button>
              <IconBtn
                label="放大"
                disabled={zoom > 2.9}
                onClick={() => setZoom((n) => Math.min(3, n + 0.2))}
              >
                <Plus size={16} />
              </IconBtn>
              <IconBtn
                label={fit ? '适应整页' : '适应宽度'}
                className={fit ? 'active' : ''}
                onClick={() => {
                  setZoom(1)
                  setFit(!fit)
                }}
              >
                <MoveDiagonal2 size={16} />
              </IconBtn>
            </div>
          </div>
        </section>
        {compare && (
          <aside className="translations">
            <div className="tx-header">
              <div className="tx-title">
                <h3>校对译文</h3>
                <span>
                  {langName[b.lang]} <ArrowRight size={13} /> {target}
                </span>
                <button onClick={() => a.show({ kind: 'settings' })} title="翻译设置">
                  {engineName(cfg)} <Settings size={15} />
                </button>
                <IconBtn
                  className="drawer-btn"
                  label={mobileList ? '收起译文' : '展开译文'}
                  onClick={() => expand(!mobileList)}
                >
                  {mobileList ? <ChevronDown size={20} /> : <ChevronUp size={20} />}
                </IconBtn>
              </div>
              <div className="tx-controls">
                <button
                  className={'btn small ' + (ready ? 'light' : 'primary')}
                  disabled={!page || !!livePage || loading || saving}
                  onClick={() => translate('page')}
                >
                  {livePage ? (
                    <Spinner size={15} />
                  ) : ready ? (
                    <RefreshCcw size={15} />
                  ) : (
                    <Languages size={15} />
                  )}
                  {livePage ? '翻译中' : ready ? '重译本页' : '翻译本页'}
                </button>
                <button
                  className={'btn light small ' + (tool === 'draw' ? 'selected' : '')}
                  disabled={!page || !!livePage}
                  onClick={() => setTool(tool === 'draw' ? 'select' : 'draw')}
                >
                  <ScanText size={15} />
                  框选补译
                </button>
                <button
                  className="btn light small whole"
                  title="仅处理未翻译的页面"
                  disabled={!!live || !page || b.total === b.translated}
                  onClick={() => translate('chapter')}
                >
                  {b.total && b.total === b.translated ? (
                    <>
                      <Check size={15} />
                      全话已译
                    </>
                  ) : (
                    '翻译整话'
                  )}
                </button>
              </div>
              {live && (
                <div className="tx-live">
                  <Spinner size={14} />
                  <span>{live.message}</span>
                  <button onClick={stop}>停止</button>
                </div>
              )}
              {!live && completed?.status === 'failed' && completed.current === idx && (
                <p className="form-error">{completed.error}</p>
              )}
              {cfg.provider !== 'local' && (
                <p className="cloud-msg">
                  重新翻译与框选补译将发送到 {s.providers.find((p) => p.id === cfg.provider)?.endpoint}
                </p>
              )}
              {!!edition?.unboxed?.length && !livePage && (
                <div className="overlap-notice">
                  <ScanText size={15} aria-hidden />
                  <span>虚线处可能有漏译</span>
                  {edition.unboxed.map((area, i) => (
                    <button
                      type="button"
                      key={i}
                      title="添加空白译稿，不调用翻译服务"
                      onClick={() => createBlock(area)}
                    >
                      补框{edition.unboxed.length > 1 ? i + 1 : ''}
                    </button>
                  ))}
                </div>
              )}
              {locate !== undefined && (
                <div className="overlap-notice">
                  <TriangleAlert size={15} aria-hidden />
                  <span role="status">
                    {overlaps.length === 2
                      ? '第 ' + overlaps.map((i) => i + 1).join('、') + ' 条对白重叠'
                      : overlaps.length + ' 条对白位置重叠'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setTool('select')
                      select(blocks[locate].id)
                      requestAnimationFrame(() =>
                        document
                          .querySelector('.page-viewport .region.active')
                          ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
                      )
                    }}
                  >
                    定位第 {locate + 1} 条
                  </button>
                </div>
              )}
            </div>
            <div className="tx-scroll">
              {blocks.length > 0 ? (
                <div className="tx-blocks">
                  {blocks.map((bl, i) => {
                    const vertical = isVertical(bl, cfg.target, page ? page.height / page.width : 1.5)
                    const black = bl.bg === '#101010'
                    return (
                      <article
                        key={bl.id}
                        id={'block-' + bl.id}
                        className={'block ' + (bl.id === active ? 'selected' : '')}
                        onClick={() => activate(bl.id)}
                        onFocus={() => activate(bl.id)}
                      >
                        <div className="block-top">
                          <button className="block-num" title="定位原文" onClick={() => select(bl.id)}>
                            {i + 1}
                          </button>
                          <div className="block-actions">
                            {collection && bl.box && bl.kind !== 'logo' && (
                              <IconBtn
                                label={bl.keepBase ? '恢复收藏级精修' : '保留基础排字'}
                                className={bl.keepBase ? 'keep-base' : ''}
                                onClick={() => changeBlock(bl.id, { keepBase: !bl.keepBase })}
                              >
                                {bl.keepBase ? <LockKeyhole size={14} /> : <LockOpen size={14} />}
                              </IconBtn>
                            )}
                            <IconBtn
                              label={vertical ? '切为横排' : '切为竖排'}
                              className="flow-btn"
                              onClick={() => changeBlock(bl.id, { vertical: !vertical, fixedFlow: true })}
                            >
                              {vertical ? '竖' : '横'}
                            </IconBtn>
                            <IconBtn
                              label={black ? '改为白底黑字' : bl.solid ? '恢复自动修底' : '改为黑底白字'}
                              onClick={() =>
                                changeBlock(
                                  bl.id,
                                  bl.solid && !black
                                    ? { solid: false, fixedFill: false }
                                    : { solid: true, fixedFill: true, bg: black ? '#ffffff' : '#101010' }
                                )
                              }
                            >
                              <i className="bg-swatch" style={{ backgroundColor: bl.bg || 'white' }} />
                            </IconBtn>
                            <IconBtn
                              label="重新框定位置"
                              onClick={() => {
                                activate(bl.id)
                                setTool('place')
                                expand(false)
                              }}
                            >
                              <SquareDashedMousePointer size={14} />
                            </IconBtn>
                            <IconBtn
                              label="加入术语库"
                              onClick={() => {
                                const selection = window.getSelection()?.toString()
                                a.show({
                                  kind: 'term',
                                  term: {
                                    source: selection || bl.text,
                                    target: selection ? '' : bl.zh,
                                    scope: b.seriesKey,
                                  },
                                })
                              }}
                            >
                              <BookA size={15} />
                            </IconBtn>
                            <IconBtn
                              label="复制这条译文"
                              onClick={async () => {
                                await navigator.clipboard.writeText(bl.zh)
                                a.notice('译文已复制')
                              }}
                            >
                              <Copy size={14} />
                            </IconBtn>
                            <IconBtn
                              label="移除这条对白"
                              onClick={() => setBlocks(blocks.filter((x) => x !== bl))}
                            >
                              <Trash2 size={14} />
                            </IconBtn>
                          </div>
                        </div>
                        {bl.speaker && (
                          <div className="speaker-hint">
                            推测 · {bl.speaker}
                            {bl.listener && ' 对 ' + bl.listener}
                            {bl.voice && ' · ' + bl.voice}
                          </div>
                        )}
                        <textarea
                          className="source-txt"
                          aria-label={'原文 ' + (i + 1)}
                          value={bl.text}
                          onChange={(e) => changeBlock(bl.id, { text: e.target.value })}
                          placeholder="原文"
                          rows={Math.min(
                            5,
                            Math.max(1, Math.ceil(bl.text.length / (b.lang === 'ja' ? 22 : 36)))
                          )}
                        />
                        <div className="target-wrap">
                          <textarea
                            className="target-txt"
                            aria-label={'译文 ' + (i + 1)}
                            lang={cfg.target}
                            dir="auto"
                            value={bl.zh}
                            onChange={(e) => changeBlock(bl.id, { zh: e.target.value })}
                            rows={Math.min(6, Math.max(1, Math.ceil(bl.zh.length / 18)))}
                            placeholder="输入或生成译文…"
                          />
                          <IconBtn
                            label="按当前原文重新翻译"
                            disabled={!!textJob || !bl.text.trim()}
                            onClick={() => translateOne(bl)}
                          >
                            {textJob === bl.id ? <Spinner size={13} /> : <Languages size={15} />}
                          </IconBtn>
                        </div>
                        {!bl.box && (
                          <button
                            className="text-btn accent"
                            onClick={() => {
                              setTool('place')
                              activate(bl.id)
                              expand(false)
                            }}
                          >
                            框定嵌字位置
                          </button>
                        )}
                      </article>
                    )
                  })}
                </div>
              ) : (
                <div className="empty-page">
                  <ScanText size={34} />
                  <b>{livePage ? '正在识别对白…' : ready ? '本页未识别到对白' : '等待翻译'}</b>
                  <p>
                    {livePage
                      ? '完成后会自动显示结果。'
                      : ready
                        ? '可以框选气泡补译，或手动添加对白。'
                        : '选择翻译本页、整话翻译，或在原图上框选一个气泡。'}
                  </p>
                </div>
              )}
              {!!page && !livePage && (
                <button className="add-block" onClick={() => createBlock()}>
                  <Plus size={15} />
                  添加对白
                </button>
              )}
            </div>
            <div className="tx-foot">
              <span>{dirty ? '未保存' : ready ? blocks.length + ' 条对白 · 已保存' : '尚未翻译'}</span>
              {canPolish && (
                <button
                  className="btn small light polish-open"
                  disabled={polishBusy}
                  onClick={() => setPolishing(true)}
                >
                  <Feather size={15} />
                  润色本页
                </button>
              )}
              {dirty && (
                <IconBtn label="撤销本页更改" onClick={cancelEdits}>
                  <RotateCcw size={16} />
                </IconBtn>
              )}
              <button className="btn small dark" onClick={save} disabled={!dirty || saving || !!textJob}>
                {saving ? <Spinner size={15} /> : <Save size={15} />}保存校对
              </button>
            </div>
          </aside>
        )}
      </div>
      {memory && page && (
        <StoryDialog
          book={b}
          page={page}
          close={() => setMemory(false)}
          inspect={(id) => {
            setMemory(false)
            switchMode('bilingual')
            select(id)
          }}
        />
      )}
      {polishing && page && (
        <PolishDialog
          state={s}
          bookId={b.id}
          page={idx}
          lines={blocks}
          close={() => setPolishing(false)}
          settings={() => {
            setPolishing(false)
            a.show({ kind: 'settings' })
          }}
          apply={(updated) => {
            setBlocks(updated)
            setPolishing(false)
            if (!compare) switchMode('bilingual')
            expand(true)
            a.notice('已放入校对草稿')
          }}
        />
      )}
    </div>
  )
}
