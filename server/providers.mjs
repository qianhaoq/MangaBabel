import { targetCode, defaultTarget } from './languages.mjs'
import { AppError, check, line, uid } from './common.mjs'

export const providers = {
  deepseek: {
    label: 'DeepSeek',
    endpoint: 'https://api.deepseek.com/chat/completions',
    model: 'deepseek-flash',
    env: 'DEEPSEEK_API_KEY',
  },
  custom: {
    label: '自定义 · OpenAI 兼容',
    endpoint: '',
    model: '',
    env: '',
  },
  qwen: {
    label: '阿里云百炼 · 北京',
    endpoint: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',
    model: 'qwen3.5-plus',
    env: 'DASHSCOPE_API_KEY',
  },
  intl: {
    label: '阿里云百炼 · 国际',
    endpoint: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions',
    model: 'qwen3.5-plus',
    env: 'DASHSCOPE_INTL_API_KEY',
  },
  openai: {
    label: 'OpenAI',
    endpoint: 'https://api.openai.com/v1/chat/completions',
    model: 'gpt-4.1-mini',
    env: 'OPENAI_API_KEY',
  },
  openrouter: {
    label: 'OpenRouter',
    endpoint: 'https://openrouter.ai/api/v1/chat/completions',
    model: 'qwen/qwen3.5-plus',
    env: 'OPENROUTER_API_KEY',
  },
  local: { label: '本机 Ollama', endpoint: 'http://127.0.0.1:11434/api/chat', model: 'qwen4', env: '' },
}

export const settingsDefault = {
  provider: process.env.MANGABABEL_LOCAL === '1' ? 'local' : 'deepseek',
  model: process.env.MANGABABEL_LOCAL === '1' ? 'qwen4' : 'deepseek-flash',
  target: defaultTarget,
  tone: 'literal',
  sfx: false,
  review: true,
  collection: true,
  visionModel: '',
}

export function loopback(url) {
  return ['127.0.0.1', '[::1]', 'localhost'].includes(new URL(url).hostname)
}
export function compatibleEndpoint(value) {
  const raw = typeof value === 'string' ? value.trim() : ''
  check(
    raw && raw.length <= 720 && !/[\u0000-\u0020\\?#]/.test(raw),
    '请输入完整的 API 地址，不要包含查询参数、空格或密钥。'
  )
  let u
  try {
    u = new URL(raw)
  } catch {
    throw new AppError('请填写有效的 API 地址，例如 https://example.org/v1')
  }
  check(!u.username && !u.password && !/@/.test(u.host), 'API 地址不能包含账号或密钥。')
  check(
    u.protocol === 'https:' || (u.protocol === 'http:' && loopback(u)),
    '远程接口必须用 HTTPS。本机服务可用 http://127.0.0.1。'
  )
  check(!/(?:^|\/)(?:sk-|api[-_]?key[\/=]|bearer[-_])/i.test(u.pathname), '请把 API 密钥填在独立的密钥栏。')
  let path = u.pathname.replace(/\/+$/, '')
  if (!path) path = '/v1'
  if (!path.endsWith('/chat/completions')) path += '/chat/completions'
  u.pathname = path
  return u.href
}
function modelName(value) {
  const model = line(value, 201)
  check(
    /^[a-zA-Z0-9._][\w.\-/:+@]{0,199}$/.test(model) && !/^sk-[a-z\d_-]{15,}$/i.test(model),
    '请填写模型 ID，密钥应填入 API Key 栏。'
  )
  return model
}
export function config(input = {}) {
  const provider = input.provider || 'local'
  check(typeof provider === 'string' && Object.hasOwn(providers, provider), '找不到这个翻译引擎')
  const endpoint = provider === 'custom' ? compatibleEndpoint(input.endpoint) : providers[provider].endpoint
  const model = modelName(input.model || providers[provider].model)
  if (provider === 'local') check(!/cloud/i.test(model) && !model.includes('/'), '本机模式仅限本地模型')
  const visionModel = provider !== 'local' && input.visionModel?.trim?.() ? modelName(input.visionModel) : ''
  return {
    provider,
    model,
    target: targetCode(input.target),
    visionModel: visionModel === model ? '' : visionModel,
    ...(provider === 'custom' ? { endpoint } : {}),
    tone: ['natural', 'literal', 'lively'].includes(input.tone) ? input.tone : settingsDefault.tone,
    sfx: !!input.sfx,
    review: input.review !== false,
    collection: input.collection !== false,
  }
}
export const endpointFor = (cfg) =>
  cfg.provider === 'custom' ? compatibleEndpoint(cfg.endpoint) : providers[cfg.provider].endpoint
const identifier = (cfg) => uid(cfg.provider + '\n' + endpointFor(cfg))
const session = new Map()
let vault
export function useVault(next) {
  vault = next
}
export const vaultAvailable = () => !!vault?.available
export const vaultWarning = () => vault?.warning || ''
export function cleanKey(input) {
  check(
    typeof input === 'string' && /^[\x21-\x7e]{1,4096}$/.test(input.trim()),
    'API 密钥格式不正确。请检查换行、空格和特殊字符。'
  )
  return input.trim()
}
export function keyFor(cfg, override) {
  if (cfg.provider === 'local') return ''
  if (override !== undefined && override !== '') return cleanKey(override)
  const id = identifier(cfg)
  const env = providers[cfg.provider].env
  return session.get(id) || vault?.get(id) || (env && process.env[env]) || ''
}
export function needsKey(cfg) {
  return cfg.provider !== 'local' && !(cfg.provider === 'custom' && loopback(endpointFor(cfg)))
}
export function ready(cfg) {
  return !needsKey(cfg) || !!keyFor(cfg)
}
// Unit-test and temporary CLI keys. Never serialize them into preferences.
export function setKey(provider, token) {
  check(Object.hasOwn(providers, provider) && !['local', 'custom'].includes(provider), '请选择云端服务')
  const id = identifier({ provider })
  if (!token) {
    session.delete(id)
    return
  }
  session.set(id, cleanKey(token))
}
export async function saveCredential(cfg, options = {}) {
  if (cfg.provider === 'local') return
  const id = identifier(cfg)
  const stored = !!vault?.get(id)
  if (options.forget) {
    if (stored) await vault.remove(id)
    session.delete(id)
    return
  }
  if (options.preferencesOnly === true && options.apiKey === undefined && !keyFor(cfg) && !options.remember)
    return
  const supplied = options.apiKey !== undefined && options.apiKey !== ''
  const key = keyFor(cfg, options.apiKey)
  check(key || !needsKey(cfg), '请填写 API 密钥。')
  if (!key) return
  // Environment credentials stay in the environment. Changing the custom
  // endpoint never copies an existing secret across destinations.
  if (!supplied && !session.has(id) && !stored) return
  if (options.remember === true || (!supplied && options.remember === undefined && stored)) {
    check(vault?.available, '系统安全存储不可用。取消“记住密钥”后可仅本次使用。')
    await vault.set(id, key)
    session.delete(id)
  } else {
    if (stored) await vault.remove(id)
    session.set(id, key)
  }
}

export function engineChoices(saved = {}) {
  return Object.entries(providers).map(([id, p]) => {
    const cfg = saved[id] || { provider: id, model: p.model }
    const endpoint = id === 'custom' ? cfg.endpoint || '' : p.endpoint
    const key = endpoint ? identifier(cfg) : undefined
    const temporary = !!key && session.has(key)
    const remembered = !!key && !!vault?.get(key)
    const fromEnv = !!p.env && !!process.env[p.env] && !temporary && !remembered
    return {
      id,
      label: p.label,
      model: cfg.model || p.model,
      visionModel: cfg.visionModel || '',
      env: p.env,
      endpoint: endpoint ? new URL(endpoint).host : '',
      baseUrl: endpoint.replace(/\/chat\/completions$/, ''),
      ready: !!endpoint && ready(cfg),
      temporary,
      remembered,
      fromEnv,
    }
  })
}

export function apiError(status, vision = false) {
  if (status === 401 || status === 403)
    return new AppError('鉴权失败。请检查 API 密钥、接入地区和模型权限。', 502)
  if (status === 402) return new AppError('账户余额不足，请查看服务商的账单。', 402)
  if (status === 404) return new AppError('找不到接口或模型。请检查 API 地址和模型 ID。', 502)
  if (status === 429) return new AppError('请求频率或额度已达上限，请稍后再试。', 429)
  if (status === 413) return new AppError('图片或请求过大，请框选一处对白再试。', 413)
  if (vision && [400, 415, 422].includes(status))
    return new AppError(
      '模型未接收图片。请指定支持读图的模型，例如 deepseek-flash，或检查服务商的图片限制。',
      502
    )
  return new AppError('服务商返回 ' + status + '。请检查接口地址、模型 ID 和权限。', 502)
}

export async function listModels(input) {
  return (await modelCatalog(input)).map((entry) => entry.id)
}

export async function modelCatalog(input) {
  const cfg = config({ ...input, model: input.model || 'placeholder' })
  check(cfg.provider !== 'local', '请通过 Ollama 查看本机模型。')
  const url = endpointFor(cfg).replace(/\/chat\/completions$/, '/models')
  const key = keyFor(cfg, input.apiKey)
  check(key || !needsKey(cfg), '请先填写 API 密钥。')
  try {
    const r = await fetch(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
      headers: key ? { Authorization: 'Bearer ' + key } : {},
    })
    if (!r.ok) throw apiError(r.status)
    const reply = await r.json()
    const models = new Map()
    for (const entry of Array.isArray(reply?.data) ? reply.data : []) {
      if (!entry || typeof entry.id !== 'string') continue
      const id = entry.id
      try {
        if (modelName(id) !== id || models.has(id)) continue
      } catch {
        continue
      }
      const inputs = entry.input_modalities || entry.architecture?.input_modalities
      const vision = Array.isArray(inputs) && inputs.length ? inputs.includes('image') : null
      const name = typeof entry.name === 'string' && !/sk-/i.test(entry.name) ? line(entry.name, 90) : ''
      models.set(id, { id, name, vision })
      if (models.size === 1000) break
    }
    check(models.size, '接口没有返回可选模型，请选择「手动输入模型 ID」。', 502)
    return [...models.values()]
  } catch (e) {
    if (e instanceof AppError) throw e
    throw new AppError('无法读取模型列表，请检查地址或手动填写模型 ID。', 502)
  }
}
