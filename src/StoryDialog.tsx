import { useEffect, useState } from 'react'
import { ArrowRight, BookOpen, Check, PencilLine, MessageCircle } from 'lucide-react'
import { api, errorMessage, type Book, type Page } from './model'
import { Dialog, Spinner } from './ui'
import './story.css'

type Memory = {
  kind: 'name' | 'address' | 'voice'
  ref: string
  source: string
  target: string
  from?: string
  to?: string
  chapter: string
  idx: number
  count: number
  choice?: string
}
type Report = {
  scene: string
  review: { checked: string[]; changes: string[]; pending: string[]; unavailable?: boolean } | null
  used: string[]
  items: Memory[]
}
const labels = { name: '角色译名', address: '人物称呼', voice: '语气线索' }
export function StoryDialog({
  book,
  page,
  close,
  inspect,
}: {
  book: Book
  page: Page
  close: () => void
  inspect: (id: string) => void
}) {
  const [data, setData] = useState<Report>()
  const [error, setError] = useState('')
  const [busy, lock] = useState(false)
  const [editing, setEditing] = useState('')
  const [value, write] = useState('')
  const [reverse, swap] = useState(false)
  const key = 'books/' + book.id + '/memory/' + page.idx
  useEffect(() => {
    let mounted = true
    api<Report>(key)
      .then((d) => {
        if (mounted) setData(d)
      })
      .catch((e) => {
        if (mounted) setError(errorMessage(e))
      })
    return () => {
      mounted = false
    }
  }, [key])
  async function choose(item: Memory, action: 'ignore' | 'reset' | 'save') {
    lock(true)
    setError('')
    try {
      setData(
        await api<Report>(key, 'PUT', {
          target: page.target,
          version: page.version,
          ref: item.ref,
          reverse: action === 'save' && item.kind === 'address' && reverse,
          value: action === 'save' ? value : '',
          ignore: action === 'ignore',
          reset: action === 'reset',
        })
      )
      setEditing('')
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      lock(false)
    }
  }
  const issues = data?.review?.pending.filter((id) => page.blocks.some((b) => b.id === id)) || []
  return (
    <Dialog
      title="作品记忆"
      desc={book.title + ' · ' + book.chapter + ' · 第 ' + page.idx + ' 页'}
      onClose={close}
      wide
      locked={busy}
      className="story-dialog"
    >
      {!data && !error && <Spinner size={18} />}
      {data && (
        <>
          <div className="scene-summary">
            <b>
              <BookOpen size={16} />
              场景推测
            </b>
            <p>{data.scene || '本页没有场景记录。翻译新页面时，会从画面和对白中提取线索。'}</p>
            <small>
              本页参考了 {data.used.length} 页的记忆
              {data.review?.unavailable
                ? ' · 文本复核未完成，已保留初译'
                : data.review
                  ? ' · 复核 ' +
                    data.review.checked.length +
                    ' 处，修订 ' +
                    data.review.changes.length +
                    ' 处'
                  : ''}
            </small>
            {issues.length > 0 && (
              <button className="story-risk" onClick={() => inspect(issues[0])}>
                查看 {issues.length} 处待核对白 <ArrowRight size={13} />
              </button>
            )}
          </div>
          <p className="story-note">
            只展示当前页及以前的线索。确认的译法从这里起用于后续翻译，不改动已有译稿。
          </p>
          {(['address', 'name', 'voice'] as const).map((kind) => {
            const list = data.items.filter((m) => m.kind === kind)
            if (!list.length) return null
            return (
              <details className="memory-list" key={kind} open={kind !== 'voice'}>
                <summary>
                  {labels[kind]} <span>{list.length}</span>
                </summary>
                {list.map((m) => {
                  const voice = kind === 'voice'
                  const ignored = m.choice === ''
                  const reversed = editing === m.ref && reverse && kind === 'address'
                  const who = kind === 'address' ? (reversed ? m.to : m.from) : voice ? m.source : ''
                  const listener = reversed ? m.from : m.to
                  return (
                    <div className={'memory-item' + (ignored ? ' ignored' : '')} key={m.ref}>
                      <div className="story-line">
                        <div>
                          {who && (
                            <div className="story-who">
                              <MessageCircle size={12} />
                              {who}
                              {listener && <> 对 {listener}</>}
                            </div>
                          )}
                          <strong>
                            {!voice && (
                              <>
                                {m.source}
                                <ArrowRight size={13} />
                              </>
                            )}
                            {m.choice || m.target}
                          </strong>
                          <small>
                            {m.chapter} · 第 {m.idx} 页 ·{' '}
                            {ignored ? '已忽略' : m.choice ? '已确认' : '推断 · ' + m.count + ' 页'}
                          </small>
                        </div>
                        {m.choice !== undefined ? (
                          <button
                            className="btn small light"
                            disabled={busy}
                            onClick={() => choose(m, 'reset')}
                          >
                            撤销
                          </button>
                        ) : (
                          editing !== m.ref && (
                            <button
                              className="btn small light"
                              disabled={busy}
                              onClick={() => {
                                swap(false)
                                setEditing(m.ref)
                                write(m.target)
                              }}
                            >
                              <PencilLine size={13} />
                              核对
                            </button>
                          )
                        )}
                      </div>
                      {editing === m.ref && (
                        <div className="story-edit">
                          {voice ? (
                            <span>{value}</span>
                          ) : (
                            <input
                              aria-label="确认译法"
                              value={value}
                              maxLength={32}
                              onChange={(e) => write(e.target.value)}
                            />
                          )}
                          {kind === 'address' && (
                            <button disabled={busy} aria-pressed={reverse} onClick={() => swap(!reverse)}>
                              调换双方
                            </button>
                          )}
                          <button disabled={busy} onClick={() => choose(m, 'ignore')}>
                            忽略
                          </button>
                          <button
                            className="btn small dark"
                            disabled={busy || !value.trim()}
                            onClick={() => choose(m, 'save')}
                          >
                            <Check size={14} />
                            确认
                          </button>
                        </div>
                      )}
                    </div>
                  )
                })}
              </details>
            )
          })}
          {!data.items.length && <p className="dialog-desc">还没有能从原文验证的角色信息。</p>}
        </>
      )}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      <div className="dialog-foot">
        <span className="story-note">按作品、语言和翻译服务保存在本机</span>
        <button className="btn dark" disabled={busy} onClick={close}>
          完成
        </button>
      </div>
    </Dialog>
  )
}
