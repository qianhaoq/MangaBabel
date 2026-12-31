import { useState } from 'react'
import {
  Cloud,
  Cpu,
  Plug,
  Globe2,
  ChevronDown,
  Copy,
  Check,
  Eye,
  EyeOff,
  RefreshCw,
  KeyRound,
  ArrowUpRight,
  Languages,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react'
import {
  api,
  engineName,
  errorMessage,
  type State,
  type Actions,
  type LocalStatus,
  type Settings,
  type Bridge,
} from './model'
import { Dialog, Combo, Toggle, Spinner, IconBtn } from './ui'

type Props = { state: State; actions: Actions; status?: LocalStatus; tab?: 'dsh' }
const langItems = (s: State) => Object.entries(s.languages).map(([value, label]) => ({ value, label }))
export function TargetPicker({
  state: s,
  actions: a,
  compact = false,
}: {
  state: State
  actions: Actions
  compact?: boolean
}) {
  const [busy, setBusy] = useState(false)
  const change = async (target: string) => {
    setBusy(true)
    try {
      await api('target', 'PUT', { target })
      await a.refresh()
      a.notice('目标语言已记住 · ' + s.languages[target])
    } catch (e) {
      a.notice(errorMessage(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <label className={'target-picker' + (compact ? ' compact' : '')} title="切换目标语言，已保存的译文会保留">
      {busy ? <Spinner size={16} /> : <Languages size={17} />}
      <span>{s.languages[s.settings.target]}</span>
      <ChevronDown size={13} />
      <select
        disabled={busy}
        value={s.settings.target}
        aria-label={compact ? '工作台目标语言' : '快速翻译目标语言'}
        onChange={(e) => change(e.target.value)}
      >
        {langItems(s).map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  )
}
function Switch({
  label,
  hint,
  value,
  onChange,
}: {
  label: string
  hint?: string
  value: boolean
  onChange: (next: boolean) => void
}) {
  return (
    <div className="field-row pref-switch">
      <div>
        <b>{label}</b>
        {hint && <p>{hint}</p>}
      </div>
      <Toggle label={label} checked={value} onChange={onChange} />
    </div>
  )
}
const install =
  'dsh plugin --profile web add https://github.com/qianhaoq/MangaBabel/releases/download/v1.1.1/dsh-mangababel-1.0.0.tgz'
function DshPanel({ state: s, actions: a }: Props) {
  const [busy, setBusy] = useState(false),
    [copied, copy] = useState(false)
  const [error, setError] = useState('')
  const bridge = s.bridge
  const update = async (patch: Partial<Bridge>) => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await api('bridge', 'PUT', { ...bridge, ...patch })
      await a.refresh()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="dsh-panel">
      <div className="pref-callout">
        <Plug size={20} />
        <div>
          <b>DeepSeek Harness</b>
          <p>
            在 DSH 里查书架、打开漫画、读双语对白。翻译默认使用 {engineName(s.settings)}，目标为
            {s.languages[s.settings.target]}。
          </p>
        </div>
      </div>
      <div className="install-guide">
        <b>1　安装插件</b>
        <p>在终端运行一次，再重启 dsh web。其他配置可把 web 换成对应的名称。</p>
        <div className="command-copy">
          <code>{install}</code>
          <IconBtn
            label="复制安装命令"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(install)
                copy(true)
                setTimeout(() => copy(false), 1800)
              } catch {
                setError('请选中命令手动复制。')
              }
            }}
          >
            {copied ? <Check size={16} /> : <Copy size={16} />}
          </IconBtn>
        </div>
      </div>
      <div className="install-guide">
        <b>2　连接本机漫画塔</b>
        <Switch
          label="启用 DSH"
          hint="允许本机插件查阅已收藏的书目和对白。退出客户端自动断开。"
          value={bridge.enabled}
          onChange={(enabled) => update({ enabled })}
        />
        {bridge.enabled && (
          <div className="bridge-choices">
            <Switch label="允许添加收藏" value={bridge.write} onChange={(write) => update({ write })} />
            <Switch
              label="允许调用翻译"
              hint="可为单次翻译选择已配置的服务、模型和语言。云端调用可能计费。"
              value={bridge.translate}
              onChange={(translate) => update({ translate })}
            />
            <Switch
              label="允许修改翻译偏好"
              hint="允许 DSH 保存默认模型和目标语言。不会分享 API Key。"
              value={bridge.preferences}
              onChange={(preferences) => update({ preferences })}
            />
          </div>
        )}
      </div>
      <p className="pref-muted">
        插件返回的书名和对白可能进入 DSH 的模型上下文。只在可信的设备和配置中启用。
      </p>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-foot">
        <a
          className="text-btn"
          href="https://github.com/qianhaoq/MangaBabel/tree/main/plugin"
          target="_blank"
          rel="noopener noreferrer"
        >
          使用示例
          <ArrowUpRight size={15} />
        </a>
        <span />
        {busy ? (
          <Spinner />
        ) : (
          <small className="pref-muted">{bridge.enabled ? '已连接 · 本次运行有效' : '未启用'}</small>
        )}
        <button className="btn dark" disabled={busy} onClick={() => a.show(null)}>
          完成
        </button>
      </div>
    </div>
  )
}
const presetModels: Record<string, string[]> = {
  deepseek: ['deepseek-flash'],
  qwen: ['qwen3.5-plus'],
  intl: ['qwen3.5-plus'],
  openai: ['gpt-4.1-mini'],
  openrouter: ['qwen/qwen3.5-plus'],
}
export function SettingsModal({ state: s, actions: a, status, tab }: Props) {
  const [dsh, openDsh] = useState(tab === 'dsh')
  const [lastCloud, lastSelected] = useState(
    s.settings.provider === 'local' ? s.lastCloudProvider : s.settings.provider
  )
  const initial = s.providers.find((p) => p.id === s.settings.provider)!
  const [cfg, set] = useState<Settings>({ ...s.settings, endpoint: initial.baseUrl })
  const [key, setKey] = useState(''),
    [reveal, show] = useState(false),
    [remember, store] = useState(initial.remembered)
  const [busy, work] = useState(''),
    [error, warn] = useState(''),
    [message, info] = useState('')
  const [models, list] = useState<string[]>([])
  const p = s.providers.find((item) => item.id === cfg.provider)!
  const local = cfg.provider === 'local',
    custom = cfg.provider === 'custom'
  const same = !custom || cfg.endpoint?.replace(/\/+$/, '') === p.baseUrl
  const hasKey = same && (p.fromEnv || p.temporary || p.remembered)
  const activeModel = status?.models.find((m) => m.name === cfg.model || m.name === cfg.model + ':latest')
  const modify = (patch: Partial<Settings>) => {
    set({ ...cfg, ...patch })
    info('')
    warn('')
  }
  const selectProvider = (provider: string) => {
    const next = s.providers.find((c) => c.id === provider) || s.providers.find((c) => c.id === 'deepseek')!
    provider = next.id
    if (provider !== 'local') lastSelected(provider)
    modify({ provider, model: next.model, endpoint: next.baseUrl, visionModel: next.visionModel })
    setKey('')
    show(false)
    store(next.remembered)
    list([])
  }
  const payload = { ...cfg, apiKey: key.trim() || undefined, remember, preferencesOnly: true }
  const request = async (kind: string, fn: () => Promise<void>) => {
    if (busy) return
    work(kind)
    warn('')
    info('')
    try {
      await fn()
    } catch (e) {
      warn(errorMessage(e))
    } finally {
      work('')
    }
  }
  const save = () =>
    request('save', async () => {
      if (!cfg.model.trim()) throw Error('请选择或输入模型 ID。')
      const res = await api<Pick<State, 'providers'>>('settings', 'PUT', payload)
      await a.refresh()
      a.show(null)
      a.notice(
        res.providers.find((item) => item.id === cfg.provider)?.ready
          ? '翻译偏好已保存 · ' + s.languages[cfg.target]
          : '偏好已保存，翻译前请补充 API Key'
      )
    })
  const test = () =>
    request('test', async () => {
      const result = await api<{ translation: string }>('verify', 'POST', payload)
      info('文本连接成功 · ' + result.translation)
    })
  const fetchModels = () =>
    request('models', async () => {
      const { models } = await api<{ models: string[] }>('models', 'POST', payload)
      list(models)
      if (!cfg.model) modify({ model: models[0] })
      info('已读取 ' + models.length + ' 个模型，可在下方选择或输入 ID。')
    })
  const forget = () =>
    request('forget', async () => {
      await api('settings', 'PUT', { ...cfg, model: p.model, forget: true })
      setKey('')
      store(false)
      await a.refresh()
      info('已移除这把密钥。')
    })
  const choices = local
    ? status?.models.map((m) => m.name) || []
    : models.length
      ? models
      : presetModels[p.id] || []
  const allModels = [...new Set([cfg.model, ...choices].filter(Boolean))]
  const keyState = p.fromEnv
    ? '使用环境变量 ' + p.env
    : p.remembered
      ? '已保存在本机安全存储'
      : '本次运行已填写'
  return (
    <Dialog title="翻译设置" className="prefs" onClose={() => a.show(null)} locked={!!busy}>
      <div className="prefs-tabs">
        <button
          disabled={!!busy}
          aria-pressed={!local && !dsh}
          onClick={() => {
            openDsh(false)
            if (local) selectProvider(lastCloud)
          }}
        >
          <Cloud size={16} />
          云端翻译
        </button>
        <button
          disabled={!!busy}
          aria-pressed={local && !dsh}
          onClick={() => {
            openDsh(false)
            if (!local) selectProvider('local')
          }}
        >
          <Cpu size={16} />
          本地翻译
        </button>
        <button disabled={!!busy} aria-pressed={dsh} onClick={() => openDsh(true)}>
          <Plug size={16} />
          DSH 插件
        </button>
      </div>
      {dsh ? (
        <DshPanel state={s} actions={a} />
      ) : (
        <form
          className="form settings-form"
          onSubmit={(event) => {
            event.preventDefault()
            save()
          }}
        >
          <fieldset disabled={!!busy}>
            <div className="two">
              <div className="field">
                {local ? '本地服务' : 'API 服务商'}
                <Combo
                  label="服务商"
                  value={cfg.provider}
                  items={s.providers
                    .filter((c) => (c.id === 'local') === local)
                    .map((c) => ({ value: c.id, label: c.label }))}
                  onChange={selectProvider}
                />
              </div>
              <div className="field">
                目标语言
                <Combo
                  label="目标语言"
                  value={cfg.target}
                  items={langItems(s)}
                  onChange={(target) => modify({ target })}
                />
              </div>
            </div>
            {custom && (
              <label>
                API 地址
                <input
                  value={cfg.endpoint || ''}
                  type="url"
                  placeholder="https://example.org/v1"
                  spellCheck={false}
                  autoComplete="off"
                  onChange={(e) => {
                    modify({ endpoint: e.target.value })
                    setKey('')
                    store(false)
                    list([])
                  }}
                />
                <small>兼容 OpenAI Chat Completions。切换地址后请重新填写密钥。</small>
              </label>
            )}
            {!local ? (
              <div className="field">
                <div className="pref-label">
                  <label htmlFor="provider-key">API Key</label>
                  {same && (p.temporary || p.remembered) ? (
                    <button type="button" className="text-btn danger-text" onClick={forget}>
                      移除密钥
                    </button>
                  ) : !custom ? (
                    <small>{p.endpoint}</small>
                  ) : null}
                </div>
                <div className="key-wrap">
                  <KeyRound size={15} />
                  <input
                    id="provider-key"
                    value={key}
                    onChange={(e) => {
                      setKey(e.target.value)
                      list([])
                      warn('')
                      info('')
                    }}
                    type={reveal ? 'text' : 'password'}
                    placeholder={
                      hasKey
                        ? keyState + '，留空沿用'
                        : custom
                          ? '输入密钥，本机接口可留空'
                          : '输入你的 ' + p.label + ' API Key'
                    }
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <IconBtn label={reveal ? '隐藏密钥' : '显示密钥'} onClick={() => show(!reveal)}>
                    {reveal ? <EyeOff size={16} /> : <Eye size={16} />}
                  </IconBtn>
                </div>
                {s.desktop && s.secureStorage && (!p.fromEnv || !!key) ? (
                  <label className="remember-key">
                    <input type="checkbox" checked={remember} onChange={(e) => store(e.target.checked)} />
                    记住密钥<small>由系统安全存储保护</small>
                  </label>
                ) : (
                  <small className="pref-muted">{p.fromEnv ? keyState : '密钥只在本次运行中使用。'}</small>
                )}
                {s.vaultWarning && <p className="form-error">{s.vaultWarning}</p>}
              </div>
            ) : (
              <div className="pref-callout">
                <Cpu size={20} />
                <div>
                  <b>{status?.online ? 'Ollama 已连接' : '等待本机 Ollama'}</b>
                  <p>
                    {status?.online
                      ? '可选已安装的模型，整页翻译需要支持图像输入。'
                      : '请启动 Ollama 并安装视觉模型，例如 qwen4。'}
                  </p>
                </div>
              </div>
            )}
            <div className="field">
              <div className="pref-label">
                <label htmlFor="translation-model">翻译模型</label>
                {!local && (
                  <button type="button" className="text-btn" onClick={fetchModels}>
                    {busy === 'models' ? <Spinner size={13} /> : <RefreshCw size={13} />}读取模型
                  </button>
                )}
              </div>
              <div className="model-choice">
                <input
                  value={cfg.model}
                  id="translation-model"
                  placeholder="输入模型 ID"
                  onChange={(e) => modify({ model: e.target.value })}
                  autoComplete="off"
                  spellCheck={false}
                />
                {allModels.length > 0 && (
                  <label className="model-drop">
                    <ChevronDown size={16} />
                    <select
                      aria-label="选择翻译模型"
                      value={cfg.model}
                      onChange={(e) => modify({ model: e.target.value })}
                    >
                      {allModels.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              <small className="pref-muted">
                {local
                  ? activeModel
                    ? activeModel.vision === false
                      ? '此模型只能翻译文字。'
                      : '图片和对白由本机处理。'
                    : '请确认该模型已安装。'
                  : '整页翻译需要视觉模型。纯文本模型可在高级设置中搭配识图模型。'}
              </small>
            </div>
            <details className="advanced" open={cfg.visionModel ? true : undefined}>
              <summary>
                <SlidersHorizontal size={15} />
                高级设置
                <ChevronDown size={15} />
              </summary>
              {!local && (
                <label>
                  识图模型（可选）
                  <input
                    value={cfg.visionModel || ''}
                    placeholder={p.id === 'deepseek' ? '例如 deepseek-flash' : '留空使用翻译模型'}
                    onChange={(e) => modify({ visionModel: e.target.value })}
                    autoComplete="off"
                    spellCheck={false}
                    list="vision-models"
                  />
                  <datalist id="vision-models">
                    {choices.map((m) => (
                      <option key={m} value={m} />
                    ))}
                  </datalist>
                  <small>使用同一服务商的另一个模型读图，会分两步请求，可能额外计费。</small>
                </label>
              )}
              <div className="field">
                翻译风格
                <Combo
                  label="翻译风格"
                  value={cfg.tone}
                  onChange={(tone) => modify({ tone: tone as Settings['tone'] })}
                  items={[
                    { value: 'natural', label: '自然流畅' },
                    { value: 'literal', label: '忠实原文' },
                    { value: 'lively', label: '生动漫画感' },
                  ]}
                />
              </div>
              <Switch label="翻译拟声词" value={cfg.sfx} onChange={(sfx) => modify({ sfx })} />
              {local && (
                <Switch
                  label="本机二次校对"
                  hint="检查漏框和合并的对白，结合前页润色。耗时更长。"
                  value={cfg.review !== false}
                  onChange={(review) => modify({ review })}
                />
              )}
            </details>
          </fieldset>
          <div className="model-notice" aria-live="polite">
            {error ? (
              <p className="form-error" role="alert">
                {error}
              </p>
            ) : message ? (
              <p className="pref-success">
                <Check size={15} />
                {message}
              </p>
            ) : (
              <p className="pref-muted">
                {local ? <ShieldCheck size={15} /> : <Globe2 size={15} />}
                {local
                  ? '偏好保存在本机，每种语言单独保留译稿。'
                  : '内容直连所选服务，测试会发送一句英文，可能计费。'}
              </p>
            )}
          </div>
          <div className="dialog-foot">
            <button className="btn light" type="button" onClick={test} disabled={!!busy}>
              {busy === 'test' ? <Spinner size={15} /> : <RefreshCw size={14} />}测试连接
            </button>
            <span />
            <button className="btn light" type="button" disabled={!!busy} onClick={() => a.show(null)}>
              取消
            </button>
            <button type="submit" className="btn primary" disabled={!!busy}>
              {busy === 'save' && <Spinner size={15} />}保存偏好
            </button>
          </div>
        </form>
      )}
    </Dialog>
  )
}
