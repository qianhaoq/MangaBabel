import { useEffect, useRef, useState } from 'react'
import { Feather, Settings as Cog } from 'lucide-react'
import { api, engineName, errorMessage, type Block, type State } from './model'
import { Dialog, Spinner } from './ui'

type Props = {
  state: State
  bookId: string
  page: number
  lines: Block[]
  close: () => void
  settings: () => void
  apply: (lines: Block[]) => void
}

const styles = { natural: '自然流畅', literal: '忠实原文', lively: '生动漫画感' }
type Suggestion = { line: Block; index: number; next: string }

export function PolishDialog({ state, bookId, page, lines, close, apply, settings }: Props) {
  // Keep the requested destination and the source draft fixed during review.
  const [{ cfg, providers, original }] = useState(() => ({
    cfg: state.settings,
    providers: state.providers,
    original: lines,
  }))
  const provider = providers.find((p) => p.id === cfg.provider)
  const local = cfg.provider === 'local'
  const candidates = original
    .map((line, index) => ({ line, index, next: '' }))
    .filter(
      ({ line }) => line.text.trim() && line.zh.trim() && line.text.length <= 1600 && line.zh.length <= 1600
    )
  const [choices, setChoices] = useState(() => new Set(candidates.map((c) => c.index)))
  const [suggestions, review] = useState<Suggestion[]>()
  const [busy, wait] = useState(false)
  const [warning, report] = useState('')
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])
  const list = suggestions || candidates
  const selected = list.filter((c) => choices.has(c.index))
  const tooMany =
    selected.length > 40 ||
    (['text', 'zh'] as const).some((k) => selected.reduce((n, x) => n + x.line[k].length, 0) > 5500)
  const stale = lines !== original
  const disabled = stale || !selected.length || (!suggestions && tooMany)
  const toggle = (id: number) => {
    const next = new Set(choices)
    if (!next.delete(id)) next.add(id)
    setChoices(next)
  }
  const send = async () => {
    if (disabled || request.current) return
    const ctrl = new AbortController()
    request.current = ctrl
    report('')
    wait(true)
    try {
      const result = await api<{ blocks: Block[]; target: string }>(
        'text',
        'POST',
        {
          bookId,
          expected: cfg,
          content: selected.map((c) => c.line.text),
          revisions: selected.map((c) => c.line.zh),
        },
        ctrl.signal
      )
      if (ctrl.signal.aborted) return
      if (result.target !== cfg.target || result.blocks.length !== selected.length)
        throw new Error('建议与原稿不对应，请重试。')
      const diff = selected
        .map((c, i) => ({ ...c, next: result.blocks[i].zh }))
        .filter((c) => {
          const originalText = c.line.zh
            .trim()
            .replace(/\s*\n\s*/g, /^(zh|ja|yue)\b/.test(cfg.target) ? '' : ' ')
          return c.next !== originalText
        })
      review(diff)
      setChoices(new Set(diff.map((c) => c.index)))
    } catch (e) {
      if (!ctrl.signal.aborted) report(errorMessage(e))
    } finally {
      request.current = null
      if (!ctrl.signal.aborted) wait(false)
    }
  }
  const commit = () => {
    if (disabled || !suggestions) return
    const updated = original.slice()
    for (const { index, line, next } of selected) updated[index] = { ...line, zh: next }
    apply(updated)
  }
  const checklist = (
    <div className="polish-lines">
      {list.map(({ line, index, next }) => (
        <label key={index}>
          <input
            type="checkbox"
            disabled={busy}
            checked={choices.has(index)}
            aria-label={'第 ' + (index + 1) + ' 条对白'}
            onChange={() => toggle(index)}
          />
          <span className="polish-num">{String(index + 1).padStart(2, '0')}</span>
          <span className="polish-copy">
            <small dir="auto">{line.text}</small>
            <span lang={cfg.target} dir="auto">
              {line.zh}
            </span>
            {next && (
              <strong lang={cfg.target} dir="auto">
                {next}
              </strong>
            )}
          </span>
        </label>
      ))}
    </div>
  )
  return (
    <Dialog
      title={suggestions ? '对比润色建议' : '润色本页对白'}
      wide
      className="polish"
      desc={['第 ' + page + ' 页', state.languages[cfg.target], engineName(cfg), styles[cfg.tone]].join(
        ' · '
      )}
      onClose={close}
    >
      {!suggestions ? (
        <div className="polish-intro">
          <p>结合上下句调整生硬的表达，保留人物语气和专名。生成后可逐句挑选。</p>
          <details open={tooMany || undefined}>
            <summary>已选 {selected.length} 条对白</summary>
            {checklist}
          </details>
          {candidates.length < original.length && (
            <small>已跳过缺少原文、译文或单条超过 1600 字的对白。</small>
          )}
          {tooMany && <p className="form-error">请分批选择。每次最多 40 条，原文和译文各 5500 字以内。</p>}
          <p className="polish-destination">
            {local ? '由本机 Ollama 处理。' : '发送至 ' + provider?.endpoint + '，服务商可能计费。'}
            仅使用作品名、所选原文、译文和匹配的术语，不发送图片。
          </p>
        </div>
      ) : suggestions.length ? (
        <div className="polish-review">
          <p>勾选要采用的建议。原图、气泡位置和未选中的译文会保留。</p>
          {checklist}
        </div>
      ) : (
        <p className="dialog-desc">模型认为当前对白已经自然，没有建议修改的句子。</p>
      )}
      {stale ? (
        <p className="form-error">本页校对已更新，请关闭后重新润色。</p>
      ) : (
        warning && (
          <p className="form-error" role="alert">
            {warning}
          </p>
        )
      )}
      <div className="dialog-foot">
        {!suggestions && !busy && provider?.ready && (
          <button className="polish-settings" onClick={settings}>
            <Cog size={15} />
            翻译设置
          </button>
        )}
        <span />
        <button className="btn light" onClick={close}>
          {busy ? '停止' : suggestions?.length === 0 ? '完成' : '取消'}
        </button>
        {suggestions ? (
          !!suggestions.length && (
            <button className="btn dark" disabled={disabled} onClick={commit}>
              采用 {selected.length} 条
            </button>
          )
        ) : !provider?.ready ? (
          <button className="btn dark" onClick={settings}>
            <Cog size={16} />
            配置翻译模型
          </button>
        ) : (
          <button className="btn dark" disabled={disabled || busy} onClick={send}>
            {busy ? (
              <>
                <Spinner size={16} />
                正在润色…
              </>
            ) : (
              <>
                <Feather size={16} />
                生成建议
              </>
            )}
          </button>
        )}
      </div>
    </Dialog>
  )
}
