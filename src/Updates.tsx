import { useEffect, useState } from 'react'
import { ArrowUpRight, ChevronRight, RefreshCw } from 'lucide-react'
import { api, errorMessage, type Actions, type Book, type Chapter } from './model'
import { Cover, Dialog, Spinner } from './ui'

type Series = { book: Book; number: number; recent?: Chapter; waiting: boolean; error?: string }
const numberOf = (label: string) => {
  const match = label.match(/^(?:第\s*|#|chapter\s*)?(\d+(?:\.\d+)?)(?:\s*[话話])?/i)
  return match ? Number(match[1]) : -1
}
export function groupedSeries(books: Book[], folder: string) {
  const groups = new Map<string, Series>()
  for (const b of books) {
    if (!b.saved || b.kind !== 'chapter' || (folder && b.folder !== folder)) continue
    if (!((b.platform === 'plus' && b.seriesUrl) || (b.platform === 'jump' && (b.feedUrl || b.seriesUrl))))
      continue
    const key = b.platform + '/' + b.seriesKey
    const number = numberOf(b.chapter)
    if (!groups.has(key) || groups.get(key)!.number < number)
      groups.set(key, { book: b, number, waiting: true })
  }
  return Array.from(groups.values())
}
export function Updates({ books, folder, actions: a }: { books: Book[]; folder: string; actions: Actions }) {
  const [series, show] = useState(() => groupedSeries(books, folder))
  const [round, retry] = useState(0)
  const remaining = series.filter((row) => row.waiting).length
  useEffect(() => {
    const controller = new AbortController()
    const check = async () => {
      for (const row of series) {
        if (controller.signal.aborted) break
        const patch = (data: Partial<Series>) => {
          if (!controller.signal.aborted)
            show((all) => all.map((r) => (r.book.id === row.book.id ? { ...r, ...data, waiting: false } : r)))
        }
        try {
          const list = await api<Chapter[]>(
            'books/' + row.book.id + '/chapters',
            'GET',
            undefined,
            controller.signal
          )
          const recent = list
            .filter((c) => numberOf(c.chapter) >= 0)
            .sort((a, b) => numberOf(b.chapter) - numberOf(a.chapter))[0]
          patch({ recent, error: recent ? '' : '未找到可比较的章节号' })
        } catch (e) {
          patch({ error: errorMessage(e) })
        }
      }
    }
    check()
    return () => controller.abort()
  }, [round])
  const next = (row: Series) => row.recent && row.number >= 0 && numberOf(row.recent.chapter) > row.number
  return (
    <Dialog title="检查新话" onClose={() => a.show(null)}>
      <div className="form">
        <p className="dialog-desc">
          {remaining
            ? '正在读取原站目录 · ' + (series.length - remaining) + ' / ' + series.length
            : '已检查 ' + series.length + ' 部作品，' + series.filter(next).length + ' 部有新话。'}
          {!remaining && '按收藏话数与公开目录比较。'}
        </p>
        <div className="updates">
          {series.map((row) => {
            const b = row.book
            const fresh = next(row)
            return (
              <div key={b.id} className="update-row">
                <div className="mini-cover">
                  <Cover book={b} />
                </div>
                <div className="update-info">
                  <b>{b.title}</b>
                  <small>已收藏至{b.chapter}</small>
                  {row.error ? (
                    <small className="danger-text">{row.error}</small>
                  ) : (
                    row.recent && (
                      <span className={fresh ? 'accent' : ''}>
                        {fresh ? '新话 · ' : row.number < 0 ? '原站 · ' : '暂无更新'}
                        {(fresh || row.number < 0) && row.recent.chapter}
                      </span>
                    )
                  )}
                </div>
                {row.waiting ? (
                  <Spinner />
                ) : fresh ? (
                  <button
                    className="btn primary small"
                    onClick={() => a.show({ kind: 'add', url: row.recent!.url, folder: b.folder })}
                  >
                    添加新话
                    <ArrowUpRight size={14} />
                  </button>
                ) : (
                  <button className="text-btn" onClick={() => a.show({ kind: 'chapters', book: b })}>
                    目录
                    <ChevronRight size={15} />
                  </button>
                )}
              </div>
            )
          })}
        </div>
        <div className="dialog-foot">
          <button
            className="text-btn"
            disabled={!!remaining}
            onClick={() => {
              show(groupedSeries(books, folder))
              retry((n) => n + 1)
            }}
          >
            <RefreshCw size={15} />
            重新检查
          </button>
          <span />
          <button className="btn dark" onClick={() => a.show(null)}>
            {remaining ? '停止检查' : '完成'}
          </button>
        </div>
      </div>
    </Dialog>
  )
}
