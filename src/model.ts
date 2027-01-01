type DesktopCommand = {
  kind: 'settings' | 'dsh' | 'refresh' | 'open' | 'help' | 'library' | 'add'
  id?: string
  page?: number
}
declare global {
  interface Window {
    mangaBabel?: {
      platform: string
      getView: (key: string) => string
      setView: (key: string, value: string) => void
      onCommand: (fn: (msg: DesktopCommand) => void) => () => void
    }
  }
}
export type Platform = 'plus' | 'jump' | 'local' | 'web'
export type Lang = 'ja' | 'en'
export type Box = [number, number, number, number]
export type Mode = 'original' | 'bilingual' | 'chinese'
export type Book = {
  id: string
  title: string
  original: string
  author: string
  chapter: string
  subtitle?: string
  url: string
  seriesUrl: string
  nextUrl?: string
  feedUrl?: string
  platform: Platform
  lang: Lang
  kind: 'chapter' | 'series' | 'link' | 'files'
  seriesKey: string
  cover: string
  coverSource?: 'user'
  total: number
  position: number
  available: number
  translated: number
  translatedAt?: number
  saved?: boolean
  addedAt?: number
  lastRead?: number
  finished?: boolean
  folder?: string
  note?: string
}
export type Chapter = { url: string; chapter: string; subtitle?: string; date?: string }
export type Block = {
  id: string
  text: string
  zh: string
  box: Box | null
  bg?: string
  vertical?: boolean
  flow?: 'vertical' | 'horizontal'
  angle?: number
  heading?: string
  lines?: number
  kind?: 'dialogue' | 'caption' | 'display' | 'effect' | 'logo'
  face?: 'gothic' | 'mincho' | 'hand'
  bold?: boolean
  fixedFlow?: boolean
  speaker?: string
  listener?: string
  address?: string
  renderedAddress?: string
  voice?: string
  fixedBox?: boolean
  solid?: boolean
  fixedFill?: boolean
  keepBase?: boolean
  allowRegroup?: boolean
}
export type Brief = {
  idx: number
  version: number
  translatedAt: number | null
  source: string
  count: number
}
export type Page = Omit<Brief, 'count'> & {
  target: string
  src: string
  width: number
  height: number
  engine: string
  blocks: Block[]
}
export type PageData = { page: Page; book: Book; pages: Brief[] }
export type Job = {
  id: string
  target: string
  bookId: string
  mode: 'page' | 'region' | 'chapter' | 'edition'
  rendered?: number
  retouched?: number
  preserved?: number
  fallbackPages?: number[]
  reviewPages?: number[]
  inspectPages?: number[]
  title: string
  chapter: string
  engine: string
  provider: string
  page: number
  current: number
  total: number
  done: number
  createdAt: number
  endedAt?: number
  status: 'queued' | 'running' | 'failed' | 'completed' | 'cancelled'
  error?: string
  message: string
  selection?: Box
}
export type Settings = {
  target: string
  endpoint?: string
  visionModel?: string
  provider: string
  model: string
  tone: 'natural' | 'literal' | 'lively'
  collection?: boolean
  sfx: boolean
  review?: boolean
}
export type Provider = {
  id: string
  label: string
  model: string
  ready: boolean
  endpoint: string
  env: string
  baseUrl: string
  remembered: boolean
  fromEnv: boolean
  visionModel: string
  temporary: boolean
}
export type LocalStatus = {
  online: boolean
  models: { name: string; vision: boolean | null; size: number }[]
}
export type Term = {
  language?: string
  id: string
  source: string
  target: string
  scope: string
  note: string
}
export type Bridge = {
  enabled: boolean
  write: boolean
  translate: boolean
  preferences: boolean
  open: boolean
}
export type State = {
  collection?: { available: boolean; revision: string }
  languages: Record<string, string>
  secureStorage: boolean
  vaultWarning: string
  desktop: boolean
  bridge: Bridge
  books: Book[]
  catalog: Book[]
  settings: Settings
  lastCloudProvider: string
  providers: Provider[]
  jobs: Job[]
  terms: Term[]
  folders: string[]
}
export type View = 'home' | 'library' | 'history' | 'tasks' | 'glossary' | 'plus' | 'jump' | 'local'
export type ModalType =
  | { kind: 'add'; url?: string; files?: File[]; forBook?: Book; start?: 'upload' | 'link'; folder?: string }
  | { kind: 'settings'; tab?: 'dsh' }
  | { kind: 'term'; term?: Partial<Term> }
  | { kind: 'folder'; name?: string }
  | { kind: 'updates'; folder: string }
  | { kind: 'print'; book: Book }
  | { kind: 'book'; book: Book }
  | { kind: 'chapters'; book: Book }
  | { kind: 'help' }
  | {
      kind: 'confirm'
      title: string
      message: string
      confirm: string
      action: () => void | Promise<void>
      danger?: boolean
    }
export interface Actions {
  go: (view: View, folder?: string) => void
  show: (dialog: ModalType | null) => void
  notice: (msg: string, kind?: 'error' | 'info') => void
  refresh: () => Promise<void>
  open: (book: Book, mode?: Mode, page?: number) => Promise<void>
  star: (book: Book) => Promise<void>
  patch: (book: Book, updates: Partial<Book> & { opened?: boolean; resetHistory?: boolean }) => Promise<Book>
  translate: (
    book: Book,
    mode: Job['mode'],
    page?: number,
    box?: Box,
    replace?: boolean
  ) => Promise<Job | undefined>
}
export const platformName: Record<Platform, string> = {
  plus: 'MANGA Plus',
  jump: '少年 Jump+',
  local: '本地导入',
  web: '其他网站',
}
export const langName = { en: '英语', ja: '日语' }
export const langShort = { en: 'EN', ja: 'JP' }
export const pageTitle: Record<View, string> = {
  home: '工作台',
  library: '我的收藏',
  history: '阅读历史',
  tasks: '翻译中心',
  glossary: '术语库',
  plus: 'MANGA Plus',
  jump: '少年 Jump+',
  local: '本地漫画',
}
export const jobLive = (j: Job) => ['running', 'queued'].includes(j.status)
export const isUrl = (value: string) => /^https?:\/\//i.test(value.trim())
export const matches = (b: Book, q: string) =>
  [b.title, b.original, b.author, b.chapter, b.url, b.subtitle, platformName[b.platform], b.note].some((f) =>
    (f || '').toLowerCase().replace(/\s/g, '').includes(q.toLowerCase().replace(/\s/g, ''))
  )
export const pct = (value: number, count: number) =>
  count > 0 ? Math.min(100, Math.round((value / count) * 100)) : 0
export const engineName = (settings: Pick<Settings, 'model'>) =>
  /^qwen4(:latest)?$/.test(settings.model) ? 'Qwen 4' : settings.model
export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : '操作失败，请稍后重试。')
export function timeText(ts?: number | null) {
  if (!ts) return ''
  const d = new Date(ts),
    now = new Date()
  const min = Math.floor((Date.now() - ts) / 60000)
  if (min < 1) return '刚刚'
  if (min < 60) return min + ' 分钟前'
  if (d.toDateString() === now.toDateString())
    return '今天 ' + d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
  const yesterday = new Date()
  yesterday.setDate(now.getDate() - 1)
  if (d.toDateString() === yesterday.toDateString()) return '昨天'
  return (
    (d.getFullYear() !== now.getFullYear() ? d.getFullYear() + ' 年 ' : '') +
    (d.getMonth() + 1) +
    ' 月 ' +
    d.getDate() +
    ' 日'
  )
}

export async function api<T = any>(
  path: string,
  method = 'GET',
  data?: unknown,
  signal?: AbortSignal
): Promise<T> {
  const bytes = data instanceof Blob
  let r
  try {
    r = await fetch('/api/' + path, {
      method,
      headers: {
        'X-MangaBabel': '1',
        ...(!bytes && data !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: bytes ? data : data === undefined ? undefined : JSON.stringify(data),
      signal,
      cache: 'no-store',
    })
  } catch (e) {
    if (signal?.aborted) throw e
    throw new Error('工作台连接已断开，请重新启动漫画塔。')
  }
  const d = await r.json().catch(() => ({ error: '无法读取服务响应。' }))
  if (!r.ok) throw Object.assign(new Error(d.error || '操作无法完成。'), { status: r.status, total: d.total })
  return d
}
export const saveFile = (name: string, content: Blob | string, kind = 'text/plain') => {
  const blob = typeof content === 'string' ? new Blob([content], { type: kind + ';charset=utf-8' }) : content
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name.replace(/[\\/:*?"<>|]/g, '_')
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 8000)
}
export async function exportTranslation(b: Book, zhOnly = false, target?: string) {
  const suffix = target ? '?target=' + encodeURIComponent(target) : ''
  const { pages } = await api<{ pages: Page[] }>('books/' + b.id + '/translations' + suffix)
  if (!pages.length) throw new Error('暂无译文，请先翻译一页。')
  const text = [
    '# ' + b.title + ' · ' + b.chapter,
    b.author,
    b.url,
    ...pages.map(
      (p) =>
        '## 第 ' +
        p.idx +
        ' 页\n\n' +
        (p.blocks.length
          ? p.blocks.map((a) => (zhOnly ? '' : a.text + '\n\n') + a.zh).join('\n\n')
          : '（无对白）')
    ),
  ]
    .filter(Boolean)
    .join('\n\n')
  saveFile(
    b.title + ' ' + b.chapter + (zhOnly ? ' 译文' : ' 双语') + ' ' + pages[0].target + '.md',
    text,
    'text/markdown'
  )
}
export const safeRead = (key: string, def = '') => {
  try {
    return (
      (window.mangaBabel ? window.mangaBabel.getView(key) : localStorage.getItem('mangababel-' + key)) || def
    )
  } catch {
    return def
  }
}
export const remember = (key: string, value: string) => {
  try {
    if (window.mangaBabel) window.mangaBabel.setView(key, value)
    else localStorage.setItem('mangababel-' + key, value)
  } catch {}
}
