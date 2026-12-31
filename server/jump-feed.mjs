import { SaxesParser } from 'saxes'
import { AppError, check, line, sourceInfo, chapterName } from './common.mjs'
import { matchCatalog } from './catalog.mjs'

const unavailable = '少年 Jump+ 的公开目录暂时不可用，请直接粘贴章节链接。'
export function validFeed(url) {
  try {
    const info = sourceInfo(url)
    return info.kind === 'series' && info.platform === 'jump' ? info.url : ''
  } catch {
    return ''
  }
}
function chapterLink(url) {
  try {
    const info = sourceInfo(url)
    return info.platform === 'jump' && info.kind === 'chapter' ? info.url : ''
  } catch {
    return ''
  }
}

// Only the publicly linked RSS feed is used. Do not present paid, future,
// expired, or unlabelled episodes as free-to-read chapters.
export function parseFeed(xml, url, now = Date.now()) {
  const info = sourceInfo(validFeed(url))
  const channel = {},
    items = [],
    tags = []
  const parser = new SaxesParser()
  let item
  parser.on('doctype', () => {
    throw new AppError(unavailable, 422)
  })
  parser.on('opentag', ({ name }) => {
    tags.push(name)
    if (name === 'item') item = {}
  })
  function receive(value) {
    const key = tags.at(-1)
    if (
      !['title', 'link', 'author', 'pubDate', 'giga:freeTermStartDate', 'giga:freeTermEndDate'].includes(key)
    )
      return
    const node = item || channel
    node[key] = (node[key] || '') + value
  }
  parser.on('text', receive)
  parser.on('cdata', receive)
  parser.on('closetag', ({ name }) => {
    tags.pop()
    if (name === 'item' && item) {
      items.push(item)
      item = undefined
    }
  })
  parser.write(xml).close()
  const original = line(channel.title)
    .replace(/^少年ジャンプ[＋+][（(]/, '')
    .replace(/[）)]$/, '')
  const seriesUrl = chapterLink(channel.link)
  const known = matchCatalog(seriesUrl, info.url, original)
  const seen = new Set()
  const chapters = []
  for (const i of items) {
    const url = chapterLink(i.link)
    const start = Date.parse(i['giga:freeTermStartDate'])
    const end = i['giga:freeTermEndDate'] ? Date.parse(i['giga:freeTermEndDate']) : Infinity
    if (!url || seen.has(url) || !(start <= now && now < end) || Date.parse(i.pubDate) > now) continue
    const title = line(i.title)
    if (!title) continue
    const name = title.match(/^[\[【]([^\]】]+)[\]】](.*)$/)
    const chapter = chapterName(name?.[1] || title)
    const sub = line(name?.[2]).replace(original, '').trim()
    const stamp = Date.parse(i.pubDate)
    const date = Number.isFinite(stamp) ? new Date(stamp + 9 * 3600000).toISOString().slice(0, 10) : ''
    seen.add(url)
    chapters.push({ url, chapter, subtitle: sub, date })
  }
  return {
    title: known?.title || original,
    original,
    author: known?.author || line(items[0]?.author),
    cover: known?.cover || '',
    seriesUrl,
    feedUrl: info.url,
    seriesKey: known?.seriesKey || info.id,
    chapters,
  }
}
export async function jumpDetails(input) {
  const url = validFeed(input)
  check(url, '请粘贴少年 Jump+ 作品的公开订阅链接。')
  try {
    const r = await fetch(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(12500),
      headers: { Accept: 'application/rss+xml, application/xml, text/xml' },
    })
    check(r.ok && r.body, unavailable, 502)
    const chunks = []
    let size = 0
    for await (const bytes of r.body) {
      size += bytes.length
      check(size < 4 * 1024 * 1024, unavailable, 422)
      chunks.push(bytes)
    }
    return parseFeed(Buffer.concat(chunks).toString('utf8'), url)
  } catch (e) {
    if (e instanceof AppError) throw e
    throw new AppError(unavailable, 502)
  }
}
