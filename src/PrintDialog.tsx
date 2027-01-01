import { useCallback, useEffect, useState, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Printer } from 'lucide-react'
import { api, errorMessage, type Actions, type Book, type Page, type State } from './model'
import { enabledFor, fetchEdition, hasText } from './collection'
import { InkText, useLettering } from './InkText'
import { Dialog, Spinner } from './ui'

type Sheet = Pick<Page, 'idx' | 'blocks' | 'height' | 'width' | 'version' | 'target' | 'translatedAt'> & {
  artwork?: string
}

const blank: Page['blocks'] = []
function PrintPage({ id, page }: { id: string; page: Sheet }) {
  const aspect = page.height / page.width
  const paper = useRef<HTMLDivElement>(null)
  const src = page.artwork || '/api/books/' + id + '/images/' + page.idx + '?v=' + page.version
  const { lettering, notes } = useLettering(
    paper,
    page.artwork ? blank : page.blocks,
    page.target,
    aspect,
    src
  )
  const width = Math.floor((Math.min(197, 284 / aspect) * 96) / 25.4),
    height = Math.round(width * aspect)
  return (
    <section className="print-sheet">
      <div className="paper" ref={paper} style={{ width, height }}>
        <img className="page-img" alt={'第 ' + page.idx + ' 页'} src={src} />
        {lettering.map((b) => (
          <InkText
            note={notes.get(b.id)}
            target={page.target}
            key={b.id}
            line={b}
            width={width}
            height={height}
            aspect={aspect}
          />
        ))}
      </div>
    </section>
  )
}

export function PrintDialog({ book: b, actions: a, state }: { book: Book; actions: Actions; state: State }) {
  const [basic, setBasic] = useState(false)
  const [preparing, prepare] = useState(false)
  const controller = useRef<AbortController | null>(null)
  const useArt = enabledFor(state) && !basic
  const [pages, setPages] = useState<Sheet[]>(),
    [start, from] = useState('1'),
    [end, to] = useState(String(b.total || 1))
  const [ready, setReady] = useState<Sheet[] | null>(null)
  const [warning, report] = useState('')
  const [count, setCount] = useState(0)
  const ref = useRef<HTMLDivElement>(null)
  const selected = (pages || []).filter((p) => p.idx >= Number(start) && p.idx <= Number(end))
  const skipped = selected.flatMap((p) => p.blocks).filter((l) => !l.box && l.zh).length
  useEffect(() => () => controller.current?.abort(), [])
  const busy = !!ready || preparing
  const currentDraft = useCallback(
    async (selected: Sheet[], ctrl: AbortController) => {
      const current = await api<{ pages: Sheet[] }>(
        'books/' + b.id + '/translations',
        'GET',
        undefined,
        ctrl.signal
      )
      if (ctrl.signal.aborted) return false
      const updated = current.pages.filter((p) => p.idx >= Number(start) && p.idx <= Number(end))
      if (
        updated.length !== selected.length ||
        updated.some(
          (p, i) =>
            p.idx !== selected[i].idx || p.version !== selected[i].version || p.target !== selected[i].target
        )
      ) {
        setPages(current.pages)
        report('译稿有更新，已刷新页数。确认范围后即可打印。')
        return false
      }
      return true
    },
    [b.id, start, end]
  )
  const build = async () => {
    if (busy || !selected.length) return
    report('')
    setCount(0)
    const ctrl = new AbortController()
    controller.current = ctrl
    prepare(true)
    const output: Sheet[] = []
    try {
      if (!(await currentDraft(selected, ctrl)) || ctrl.signal.aborted) return
      if (!useArt) {
        setReady(selected)
        return
      }
      for (const p of selected) {
        if (ctrl.signal.aborted) return
        const art = hasText(p) ? await fetchEdition(b.id, p, ctrl.signal) : undefined
        if (ctrl.signal.aborted) return
        output.push({ ...p, artwork: art?.src })
        setCount(output.length)
      }
      if (!(await currentDraft(selected, ctrl)) || ctrl.signal.aborted) return
      setCount(0)
      setReady(output)
    } catch (e) {
      if (!ctrl.signal.aborted)
        report(
          '第 ' +
            (selected[output.length]?.idx || selected[0].idx) +
            ' 页未能精修。' +
            errorMessage(e) +
            ' 可选择基础排字重新打印。'
        )
    } finally {
      if (!ctrl.signal.aborted) prepare(false)
    }
  }
  useEffect(() => {
    const ctrl = new AbortController()
    api<{ pages: Sheet[] }>('books/' + b.id + '/translations', 'GET', undefined, ctrl.signal)
      .then((data) => setPages(data.pages))
      .catch((e) => {
        if (!ctrl.signal.aborted) report(errorMessage(e))
      })
    return () => ctrl.abort()
  }, [b.id])
  useEffect(() => {
    const ctrl = controller.current
    if (!ready || !ref.current || !ctrl) return
    let cancelled = false
    const images = Array.from(ref.current.querySelectorAll('img'))
    const cleanup = () => {
      if (!cancelled) {
        setReady(null)
        setCount(0)
      }
    }
    const prepare = async () => {
      try {
        await document.fonts.load('500 20px "Manga Dialogue"').catch(() => {})
        await document.fonts.ready
        await Promise.all(
          images.map(async (image) => {
            await image.decode()
            if (!cancelled) setCount((n) => n + 1)
          })
        )
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        if (cancelled) return
        // Decoding a long chapter can take seconds. A newer translation can
        // land during that time even after all the edition URLs were fetched.
        if (!(await currentDraft(ready, ctrl))) return cleanup()
        if (cancelled || ctrl.signal.aborted) return
        window.addEventListener('afterprint', cleanup, { once: true })
        window.print()
      } catch {
        if (!cancelled) {
          report('载入页面失败，请重新选择范围后重试。')
          cleanup()
        }
      }
    }
    prepare()
    return () => {
      cancelled = true
      window.removeEventListener('afterprint', cleanup)
    }
  }, [ready, currentDraft])
  return (
    <Dialog title="打印译文" onClose={() => a.show(null)}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          void build()
        }}
      >
        <p className="dialog-desc">
          {b.title} · {b.chapter}
        </p>
        <div className="two">
          <label>
            起始页
            <input
              type="number"
              min="1"
              max={b.total || 1}
              required
              value={start}
              onChange={(e) => from(e.target.value)}
              disabled={busy}
            />
          </label>
          <label>
            结束页
            <input
              type="number"
              min={Number(start) || 1}
              max={b.total || 1}
              required
              value={end}
              onChange={(e) => to(e.target.value)}
              disabled={busy}
            />
          </label>
        </div>
        {pages ? (
          <div className="note-box">
            <strong>将打印 {selected.length} 页</strong>
            <p>
              {!pages.length
                ? '请先翻译需要的页面。'
                : !selected.length
                  ? '这个范围没有已翻译的页面。'
                  : '只打印已译页面，保留嵌字位置。在系统打印窗口选择“存储为 PDF”即可离线阅读。'}
            </p>
            {enabledFor(state) && (
              <label className="edition-print">
                <input
                  type="checkbox"
                  checked={!basic}
                  disabled={busy}
                  onChange={(e) => setBasic(!e.target.checked)}
                />
                使用收藏级 A 成稿，与阅读器一致
              </label>
            )}
            {!!skipped && <p>{skipped} 条译文没有嵌字位置，可在校对译文时框定。</p>}
          </div>
        ) : (
          !warning && <Spinner />
        )}
        {warning && <p className="form-error">{warning}</p>}
        <div className="dialog-foot">
          <button type="button" className="btn light" onClick={() => a.show(null)}>
            取消
          </button>
          <span />
          <button className="btn primary" disabled={!selected.length || busy}>
            {preparing ? (
              <>
                <Spinner size={16} /> 精修页面 {count} / {selected.length}
              </>
            ) : ready ? (
              <>
                <Spinner size={16} />
                准备页面 {count} / {ready.length}
              </>
            ) : (
              <>
                <Printer size={16} />
                打开打印窗口
              </>
            )}
          </button>
        </div>
      </form>
      {ready &&
        createPortal(
          <div className="print-sheets" aria-hidden="true" ref={ref}>
            {ready.map((p) => (
              <PrintPage key={p.idx} id={b.id} page={p} />
            ))}
          </div>,
          document.body
        )}
    </Dialog>
  )
}
