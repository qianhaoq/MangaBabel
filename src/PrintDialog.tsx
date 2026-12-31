import { useEffect, useState, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Printer } from 'lucide-react'
import { api, errorMessage, type Actions, type Book, type Page } from './model'
import { InkText, useLettering } from './InkText'
import { Dialog, Spinner } from './ui'

type Sheet = Pick<Page, 'idx' | 'blocks' | 'height' | 'width' | 'version' | 'target'>

function PrintPage({ id, page }: { id: string; page: Sheet }) {
  const aspect = page.height / page.width
  const paper = useRef<HTMLDivElement>(null)
  const src = '/api/books/' + id + '/images/' + page.idx + '?v=' + page.version
  const { lettering, notes } = useLettering(paper, page.blocks, page.target, aspect, src)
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

export function PrintDialog({ book: b, actions: a }: { book: Book; actions: Actions }) {
  const [pages, setPages] = useState<Sheet[]>(),
    [start, from] = useState('1'),
    [end, to] = useState(String(b.total || 1))
  const [ready, setReady] = useState<Sheet[] | null>(null)
  const [warning, report] = useState('')
  const [count, setCount] = useState(0)
  const ref = useRef<HTMLDivElement>(null)
  const selected = (pages || []).filter((p) => p.idx >= Number(start) && p.idx <= Number(end))
  const skipped = selected.flatMap((p) => p.blocks).filter((l) => !l.box && l.zh).length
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
    if (!ready || !ref.current) return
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
  }, [ready])
  return (
    <Dialog title="打印译文" onClose={() => a.show(null)}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          if (!ready && selected.length) {
            report('')
            setCount(0)
            setReady(selected)
          }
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
              disabled={!!ready}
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
              disabled={!!ready}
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
          <button className="btn primary" disabled={!selected.length || !!ready}>
            {ready ? (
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
