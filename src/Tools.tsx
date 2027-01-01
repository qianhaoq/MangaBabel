import { useState } from 'react'
import {
  Copy,
  Cloud,
  Cpu,
  Download,
  FileDown,
  ImagePlus,
  Languages,
  Pencil,
  Plus,
  RefreshCcw,
  Search,
  Settings,
  Trash2,
  X,
  ChevronRight,
  CircleCheck,
  CircleX,
} from 'lucide-react'
import {
  api,
  jobLive,
  saveFile,
  engineName,
  errorMessage,
  timeText,
  exportTranslation,
  type Actions,
  type State,
  type Lang,
  type Block,
} from './model'
import { Combo, Cover, Empty, IconBtn, Spinner } from './ui'
import { TargetPicker } from './Settings'
import { LanguageChoice } from './Add'
type Props = { state: State; actions: Actions }
export function Glossary({ state: s, actions: a }: Props) {
  const [q, search] = useState(''),
    [filter, apply] = useState('all')
  const titles = new Map([...s.catalog, ...s.books].map((b) => [b.seriesKey, b.title]))
  const terms = s.terms.filter(
    (t) =>
      (filter === 'all' || t.scope === filter) &&
      [t.source, t.target, t.note].join(' ').toLowerCase().includes(q.toLowerCase())
  )
  const exportTerms = () =>
    saveFile(
      '漫画塔术语库-' + s.settings.target + '.json',
      JSON.stringify(terms, null, 2),
      'application/json'
    )
  return (
    <section className="tool-page">
      <div className="tool-intro">
        <div>
          <h2>
            固定译名 <span className="tiny-count">{s.terms.length}</span>
          </h2>
          <p>统一不同章节中的人名、地名和招式。翻译时优先使用作品专属术语。</p>
        </div>
        <button
          className="btn dark"
          onClick={() => a.show({ kind: 'term', term: { scope: filter === 'all' ? '' : filter } })}
        >
          <Plus size={17} />
          添加术语
        </button>
      </div>
      <div className="tool-controls">
        <label className="search">
          <Search size={16} />
          <input
            aria-label="搜索术语"
            placeholder="搜索原文或译名"
            value={q}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <Combo
          label="筛选作品"
          value={filter}
          onChange={apply}
          items={[
            { value: 'all', label: '全部范围' },
            { value: '', label: '全局术语' },
            ...Array.from(new Set(s.terms.map((t) => t.scope).filter(Boolean))).map((v) => ({
              value: v,
              label: titles.get(v) || '已删除的漫画',
            })),
          ]}
        />
        <button className="text-btn" onClick={exportTerms} disabled={!terms.length}>
          <FileDown size={16} />
          导出
        </button>
      </div>
      {terms.length ? (
        <div className="term-wrap">
          <table className="terms">
            <thead>
              <tr>
                <th>原文</th>
                <th>{s.languages[s.settings.target]}译名</th>
                <th>适用范围</th>
                <th>备注</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {terms.map((t) => (
                <tr key={t.id}>
                  <td>{t.source}</td>
                  <td>{t.target}</td>
                  <td>{t.scope ? titles.get(t.scope) || '已删除的漫画' : '所有作品'}</td>
                  <td>{t.note || '—'}</td>
                  <td>
                    <div className="row-btns">
                      <IconBtn label={'编辑 ' + t.source} onClick={() => a.show({ kind: 'term', term: t })}>
                        <Pencil size={15} />
                      </IconBtn>
                      <IconBtn
                        label={'删除 ' + t.source}
                        onClick={() =>
                          a.show({
                            kind: 'confirm',
                            title: '删除术语？',
                            message: '以后翻译将不再优先采用“' + t.source + '”的固定译名，已有译文不变。',
                            confirm: '删除',
                            danger: true,
                            action: async () => {
                              await api('terms/' + t.id, 'DELETE')
                              await a.refresh()
                            },
                          })
                        }
                      >
                        <Trash2 size={15} />
                      </IconBtn>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty title={q ? '没有匹配的术语' : '暂无术语'}>可从校对栏直接添加，也可以手动录入。</Empty>
      )}
    </section>
  )
}
export function Tasks({ state: s, actions: a }: Props) {
  const [lang, setLang] = useState<Lang>('en')
  const [text, setText] = useState(''),
    [result, setResult] = useState(''),
    [busy, work] = useState(false),
    [error, report] = useState('')
  const [tab, filter] = useState('all')
  const jobs = s.jobs.filter((j) => tab === 'all' || (tab === 'working' ? jobLive(j) : j.status === tab))
  const cfg = s.settings
  const [resultLang, setResultLang] = useState(cfg.target)
  const translate = async () => {
    try {
      work(true)
      report('')
      setResult('')
      const data = await api<{ blocks: Block[]; target: string }>('text', 'POST', {
        content: text.trim().split(/\n+/).filter(Boolean),
        lang,
      })
      setResultLang(data.target)
      setResult(data.blocks.map((b) => b.zh).join('\n'))
    } catch (e) {
      report(errorMessage(e))
    } finally {
      work(false)
    }
  }
  return (
    <section className="tool-page tasks">
      <div className="tool-intro">
        <div>
          <h2>快速翻译</h2>
          <p>粘贴对白逐行翻译，或导入漫画图片进行整页翻译。</p>
        </div>
        <button className="btn light" onClick={() => a.show({ kind: 'settings' })}>
          {cfg.provider === 'local' ? <Cpu size={17} /> : <Cloud size={17} />}
          {engineName(cfg)}
          <Settings size={15} />
        </button>
      </div>
      <div className="quick">
        <div className="quick-left">
          <div className="quick-head">
            <LanguageChoice
              lang={lang}
              set={(l) => {
                setLang(l)
                setResult('')
              }}
            />
            <IconBtn
              label="清空"
              onClick={() => {
                setText('')
                setResult('')
                report('')
              }}
              disabled={!text || busy}
            >
              <X size={16} />
            </IconBtn>
          </div>
          <textarea
            placeholder="在这里输入或粘贴对白…"
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={5500}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && text && !busy) translate()
            }}
          />
          <div className="quick-foot">
            <button className="text-btn" onClick={() => a.show({ kind: 'add', start: 'upload' })}>
              <ImagePlus size={16} />
              导入图片
            </button>
            <button className="btn primary small" disabled={!text.trim() || busy} onClick={translate}>
              {busy ? <Spinner size={16} /> : <Languages size={16} />}
              {busy ? '翻译中' : '翻译成' + s.languages[cfg.target]}
            </button>
          </div>
        </div>
        <div className="quick-right">
          <div className="quick-head">
            <TargetPicker state={s} actions={a} />
            <IconBtn
              label="复制翻译"
              disabled={!result}
              onClick={async () => {
                await navigator.clipboard.writeText(result)
                a.notice('译文已复制')
              }}
            >
              <Copy size={16} />
            </IconBtn>
          </div>
          {error ? (
            <p className="form-error">{error}</p>
          ) : (
            <textarea
              aria-label="译文"
              lang={resultLang}
              dir="auto"
              placeholder={busy ? '正在翻译…' : '译文将显示在这里'}
              readOnly
              value={result}
            />
          )}
          <div className="quick-foot">
            <small>
              {result && resultLang !== cfg.target
                ? '上次译文 · ' + s.languages[resultLang]
                : cfg.provider === 'local'
                  ? '本机处理'
                  : '发送到 ' + (s.providers.find((p) => p.id === cfg.provider)?.endpoint || '云端')}
            </small>
          </div>
        </div>
      </div>
      <div className="tool-intro">
        <h2>翻译任务</h2>
        <button
          className="text-btn"
          disabled={!s.jobs.some((j) => !jobLive(j))}
          onClick={() =>
            a.show({
              kind: 'confirm',
              title: '清空任务记录？',
              message: '已保存的译文和正在运行的任务都会保留。',
              confirm: '清空记录',
              action: async () => {
                await api('jobs', 'DELETE')
                await a.refresh()
              },
            })
          }
        >
          清空记录
        </button>
      </div>
      <div className="shelf-tabs">
        {Object.entries({ all: '全部', working: '进行中', completed: '已完成', failed: '失败' }).map(
          ([k, l]) => (
            <button key={k} className={tab === k ? 'active' : ''} onClick={() => filter(k)}>
              {l}
            </button>
          )
        )}
      </div>
      <div className="job-list">
        {jobs.map((j) => {
          const b = s.books.find((b) => b.id === j.bookId)
          if (!b) return null
          const working = jobLive(j)
          const target = j.target || 'zh-Hans'
          const current = target === cfg.target
          const viewLabel = current ? '查看译文' : '切到' + s.languages[target]
          const view = async () => {
            try {
              if (!current) {
                await api('target', 'PUT', { target })
                await a.refresh()
                a.notice('目标语言已切换为' + s.languages[target])
              }
              await a.open(b, 'chinese', j.page)
            } catch (e) {
              a.notice(errorMessage(e), 'error')
            }
          }
          return (
            <div className={'job-row ' + j.status} key={j.id}>
              <button className="job-cover" title={viewLabel} onClick={view}>
                <Cover book={b} />
              </button>
              <div className="job-text">
                <b>
                  {j.title} · {j.chapter}
                </b>
                <p>
                  {j.mode === 'edition'
                    ? '整话精修'
                    : j.mode === 'chapter'
                      ? '整话翻译'
                      : (j.mode === 'region' ? '框选' : '单页') + '翻译 · 第 ' + j.page + ' 页'}{' '}
                  · {s.languages[target]} · {engineName({ model: j.engine })} · {timeText(j.createdAt)}
                </p>
                {!!j.rendered && (
                  <p>
                    本机排版 {j.rendered} 页 · 其中精修 {j.retouched || 0} 处
                    {j.preserved ? ' · 无字框 ' + j.preserved + ' 页' : ''}
                  </p>
                )}
                {!!j.inspectPages?.length && <p>疑似还有原文未框选 · 第 {j.inspectPages.join('、')} 页</p>}
                {!!j.reviewPages?.length && <p>建议复看插画和网点 · 第 {j.reviewPages.join('、')} 页</p>}
                {!!j.fallbackPages?.length && (
                  <p className="form-error">已保留基础排字 · 第 {j.fallbackPages.join('、')} 页</p>
                )}
                {working && <progress value={j.done} max={j.total} />}
                {j.error && <p className="form-error">{j.error}</p>}
              </div>
              <div className="job-status">
                {working ? (
                  <Spinner size={15} />
                ) : j.status === 'completed' ? (
                  <CircleCheck size={15} />
                ) : (
                  <CircleX size={15} />
                )}
                {j.message} {(j.mode === 'chapter' || j.mode === 'edition') && j.done + ' / ' + j.total}
              </div>
              <div className="job-btns">
                {working ? (
                  <button
                    className="btn light small"
                    onClick={async () => {
                      await api('jobs/' + j.id, 'DELETE')
                      await a.refresh()
                    }}
                  >
                    停止
                  </button>
                ) : (
                  <>
                    {current && j.status !== 'completed' && (
                      <IconBtn
                        label="继续翻译"
                        onClick={() =>
                          a.translate(b, j.mode, j.page, j.selection, !!b.translated && j.mode === 'page')
                        }
                      >
                        <RefreshCcw size={16} />
                      </IconBtn>
                    )}
                    {(current ? b.translated > 0 : j.status === 'completed' || j.done > 0) && (
                      <IconBtn
                        label={'导出译稿 · ' + s.languages[target]}
                        onClick={() =>
                          exportTranslation(b, false, target).catch((e) => a.notice(errorMessage(e), 'error'))
                        }
                      >
                        <Download size={16} />
                      </IconBtn>
                    )}
                    <button className="btn light small" onClick={view}>
                      {viewLabel}
                      <ChevronRight size={14} />
                    </button>
                  </>
                )}
              </div>
            </div>
          )
        })}
        {!jobs.length && (
          <Empty title="暂无翻译任务">在漫画阅读器中翻译本页或整话后，可以在这里查看进度。</Empty>
        )}
      </div>
    </section>
  )
}
