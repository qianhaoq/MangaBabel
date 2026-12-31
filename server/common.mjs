import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

export const root = fileURLToPath(new URL('../', import.meta.url))
export const dataDir = process.env.MANGABABEL_DATA
  ? path.resolve(process.env.MANGABABEL_DATA)
  : path.join(root, 'data')
export const uid = (value) => createHash('sha256').update(value).digest('hex').slice(0, 24)
export const line = (value, n = 200) =>
  typeof value === 'string'
    ? value
        .normalize('NFC')
        .replace(/[\u0000-\u001f]+/g, ' ')
        .trim()
        .slice(0, n)
    : ''
export const plain = (value, n = 8000) =>
  typeof value === 'string' ? value.replaceAll('\0', '').trim().slice(0, n) : ''
export class AppError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}
export function check(ok, message, status) {
  if (!ok) throw new AppError(message, status)
}
export const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export function sourceInfo(input) {
  let url
  try {
    url = new URL(line(input, 2048))
  } catch {
    throw new AppError('请粘贴完整的漫画链接，包含 https://')
  }
  check(
    ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password,
    '仅支持 http 或 https 网页链接'
  )
  let platform = 'web',
    kind = 'link',
    lang = 'en'
  const { hostname, pathname } = url
  if (hostname === 'mangaplus.shueisha.co.jp' && !url.port) {
    platform = 'plus'
    if (/^\/(viewer|titles)\/\d+\/?$/.test(pathname))
      kind = pathname.startsWith('/titles/') ? 'series' : 'chapter'
  } else if (['shonenjumpplus.com', 'www.shonenjumpplus.com'].includes(hostname) && !url.port) {
    platform = 'jump'
    lang = 'ja'
    url.hostname = 'shonenjumpplus.com'
    if (/^\/episode\/\d+\/?$/.test(pathname)) kind = 'chapter'
    if (/^\/rss\/series\/\d+\/?$/.test(pathname)) kind = 'series'
  }
  if (kind !== 'link') {
    url.search = ''
    url.protocol = 'https:'
    url.pathname = pathname.replace(/\/$/, '')
  } else {
    for (const name of [...url.searchParams.keys()])
      if (/^(utm_|ref$|fbclid|gclid|token|key$|auth|session)/i.test(name)) url.searchParams.delete(name)
  }
  url.hash = ''
  return { url: url.href, platform, lang, kind, id: uid(url.href) }
}

export function chapterName(value) {
  const s = line(value, 70).replace(/^\[|\]$/g, '')
  const match = s.match(/^(?:#|第|chap(?:ter)?\.?\s*)?\s*(\d+(?:\.\d+)?)\s*(?:話|话)?$/i)
  return match ? '第 ' + Number(match[1]) + ' 话' : s || '未命名章节'
}
