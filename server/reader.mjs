/**
 * Read only public content through the official viewer in a fresh guest browser.
 * Each page is a screenshot of the visible, rendered panel. No account,
 * background API, protected image URL, canvas readback or browser profile.
 */
let desktopGuest
export function useGuest(factory) {
  desktopGuest = factory
}
import { existsSync } from 'node:fs'
import { AppError, check, sourceInfo, chapterName, line, pause, uid } from './common.mjs'
import { catalog, matchCatalog } from './catalog.mjs'
import { validFeed, jumpDetails } from './jump-feed.mjs'

const sessions = new Map()
let browserPromise
const blocked = '原站暂时未展示可读页，可能需要登录、订阅或已超过免费期限。可打开原站，或导入有权使用的图片。'
async function browser() {
  if (!browserPromise) {
    const chrome =
      process.env.CHROME_PATH ||
      [
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        '/usr/bin/google-chrome',
        '/usr/bin/chromium',
        '/usr/bin/chromium-browser',
      ].find((p) => existsSync(p))
    browserPromise = import('playwright-core')
      .then(({ chromium }) => chromium.launch({ executablePath: chrome, headless: true }))
      .then((b) => {
        b.on('disconnected', () => {
          browserPromise = undefined
          sessions.clear()
        })
        return b
      })
      .catch(() => {
        browserPromise = undefined
        throw new AppError('未找到可用的 Chrome 浏览器，请安装 Chrome 或直接导入漫画图片。')
      })
  }
  return browserPromise
}
async function open(info) {
  check(info.kind !== 'link', '这个链接只能作为书签收藏，请导入截图或图片后翻译。')
  const jump = info.platform === 'jump'
  if (desktopGuest) {
    try {
      return await desktopGuest(info)
    } catch {
      throw new AppError('连接漫画原站失败，请检查网络或稍后重试。', 502)
    }
  }
  const b = await browser()
  const p = await b.newPage({
    viewport: jump ? { width: 736, height: 1200 } : { width: 1440, height: 1600 },
    deviceScaleFactor: jump ? 1.5 : 1,
    locale: jump ? 'ja-JP' : 'en-US',
    acceptDownloads: false,
    serviceWorkers: 'block',
  })
  p.setDefaultTimeout(14500)
  p.on('popup', (w) => w.close().catch(() => {}))
  await p.route('**/*', (route) => {
    const req = route.request()
    if (req.isNavigationRequest() && req.frame() === p.mainFrame()) {
      try {
        const u = new URL(req.url())
        if (u.protocol !== 'https:' || u.host !== new URL(info.url).host) return route.abort()
      } catch {
        return route.abort()
      }
    }
    return route.continue()
  })
  try {
    await p.goto(info.url, { waitUntil: 'domcontentloaded', timeout: 26000 })
    return p
  } catch {
    await p.close()
    throw new AppError('连接漫画原站失败，请检查网络或稍后重试。', 502)
  }
}
const isReady = (el) => el && el.naturalWidth > 80 && el.complete

async function initChapter(info) {
  const p = await open(info)
  try {
    let total = 0,
      chapter = '',
      original = '',
      author = '',
      seriesUrl = '',
      feedUrl = '',
      nextUrl = '',
      coverBytes
    if (info.platform === 'plus') {
      await p.locator('img.zao-image').first().waitFor({ state: 'visible' })
      const raw = (await p.title()).replace(/\s*\|.*/, '')
      const m = raw.match(/^\[(.*?)\]\s*(.*)$/)
      const anchor = p.locator('a[href*="/titles/"]').first()
      seriesUrl = await anchor.evaluate((a) => a.href).catch(() => '')
      original = line(m?.[2] || (await anchor.innerText()))
      chapter = chapterName(m?.[1] || raw)
      const size = await p.locator('body').innerText()
      total = Number(size.match(/(?:^|\n)\s*\d+\s*\/\s*(\d+)\b/)?.[1] || 0)
      // A single click in the centre toggles the official reader controls.
      const menu = p.locator('[class*="Navigation-module_logo"]').first()
      if (await menu.isVisible()) {
        await p.mouse.click(709, 623)
        await pause(490)
      }
      await p
        .waitForFunction(
          () => {
            const el = document.querySelector('[class*="Viewer-module_modeIcon"]')
            return !el || Number(getComputedStyle(el.parentElement).opacity) < 0.001
          },
          null,
          { timeout: 4500 }
        )
        .catch(() => {})
    } else {
      await p.locator('.js-viewer-content p.js-page-area').first().waitFor({ state: 'attached' })
      original = line(
        await p
          .locator('.series-header-title')
          .first()
          .innerText({ timeout: 2600 })
          .catch(() => '')
      )
      author = line(
        await p
          .locator('.series-header-author')
          .first()
          .innerText({ timeout: 1400 })
          .catch(() => '')
      )
      chapter = chapterName(
        await p
          .locator('.episode-header-title')
          .first()
          .innerText({ timeout: 1300 })
          .catch(() => '')
      )
      total = await p.locator('.js-viewer-content p.js-page-area').count()
      feedUrl = validFeed(
        await p
          .locator('a[href*="/rss/series/"]')
          .first()
          .evaluate((a) => a.href, null, { timeout: 1200 })
          .catch(() => '')
      )
      nextUrl = await p
        .locator('a.next-link')
        .first()
        .evaluate((a) => a.href, null, { timeout: 900 })
        .catch(() => '')
      const img = p.locator('img.series-header-image').first()
      if (await img.count()) {
        // A series thumbnail, separate from the actual comic pages.
        await img.scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {})
        await p.waitForFunction(isReady, await img.elementHandle(), { timeout: 2200 }).catch(() => {})
        if (await img.evaluate(isReady))
          coverBytes = await img
            .screenshot({ type: 'jpeg', quality: 90, timeout: 2100 })
            .catch(() => undefined)
        await p.evaluate(() => scrollTo(0, 0))
      }
    }
    check(total > 0 && total < 3000 && original, blocked)
    const known = matchCatalog(info.url, feedUrl || seriesUrl, original)
    if (known?.url === info.url && known.total) total = Math.min(known.total, total)
    const meta = {
      ...info,
      title: known?.title || original,
      original,
      author: known?.author || author,
      cover: known?.cover || '',
      seriesKey: known?.seriesKey || uid(feedUrl || seriesUrl || info.platform + ':' + original),
      feedUrl,
      chapter,
      total,
      seriesUrl: seriesUrl || known?.seriesUrl || '',
      nextUrl,
    }
    return { p, meta, coverBytes, jumpIndex: -1, last: Date.now(), active: 0, previous: Promise.resolve() }
  } catch (e) {
    await p.close().catch(() => {})
    throw e instanceof AppError ? e : new AppError(blocked, 422)
  }
}
async function withChapter(input, fn) {
  const info = sourceInfo(input)
  check(info.kind === 'chapter', '请使用具体的章节链接')
  const key = info.url
  if (!sessions.has(key)) {
    const task = initChapter(info).catch((e) => {
      sessions.delete(key)
      throw e
    })
    sessions.set(key, task)
  }
  const s = await sessions.get(key)
  s.active++
  const next = s.previous.catch(() => {}).then(() => fn(s))
  s.previous = next
  try {
    return await next
  } catch (e) {
    if (s.active === 1) {
      sessions.delete(key)
      await s.p.close().catch(() => {})
    }
    if (e instanceof AppError) throw e
    if (process.env.DEBUG_READER) console.error(e)
    throw new AppError('原站翻页超时，请重试或导入这一页的截图。', 502)
  } finally {
    s.active--
    s.last = Date.now()
  }
}
async function plusPage(s, page) {
  const p = s.p,
    panels = p.locator('.zao-surface > .zao-container')
  // Public MANGA Plus desktop reader adds elements lazily as the user scrolls.
  for (let i = 0; i < page + 3; i++) {
    const count = await panels.count()
    const end = await panels.evaluateAll((els) =>
      els.findIndex((e) => e.querySelector('.zao-html-container'))
    )
    if (end > 0) {
      s.meta.total = Math.min(s.meta.total, end)
      if (page > end) {
        const e = new AppError('已到本话末页', 416)
        e.total = end
        throw e
      }
    }
    if (count >= page) break
    check(count > 0, blocked)
    await panels.nth(count - 1).evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }))
    await p.waitForFunction(
      (n) =>
        document.querySelectorAll('.zao-surface > .zao-container').length > n ||
        document.querySelector('.zao-surface .zao-html-container'),
      count,
      { timeout: 7000 }
    )
  }
  const target = panels.nth(page - 1)
  await target.evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }))
  const img = target.locator('img.zao-image').first()
  await img.waitFor({ state: 'visible', timeout: 9000 })
  await p.waitForFunction(isReady, await img.elementHandle(), { timeout: 6500 })
  await img.evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }))
  const controls = p.locator('[class*="Navigation-module_logo"]').first()
  const r = await controls.boundingBox({ timeout: 350 }).catch(() => null)
  if (
    r &&
    r.y >= 0 &&
    r.y < 150 &&
    (await controls.evaluate((e) => {
      for (let t = e; t; t = t.parentElement) {
        if (getComputedStyle(t).opacity === '0' || getComputedStyle(t).visibility === 'hidden') return false
      }
      return true
    }))
  ) {
    await p.mouse.click(732, 582)
    await pause(480)
  }
  await pause(210)
  const end = await panels.evaluateAll((els) => els.findIndex((e) => e.querySelector('.zao-html-container')))
  if (end > 0) s.meta.total = Math.min(s.meta.total, end)
  const rect = await img.boundingBox()
  check(rect && rect.height > 140 && rect.y >= -2 && rect.y + rect.height < 1510, blocked)
  return img.screenshot({ type: 'png', timeout: 6000 })
}
async function jumpPage(s, page) {
  const p = s.p,
    panel = p.locator('.js-viewer-content p.js-page-area').nth(page - 1)
  const target = await panel.evaluate((e) => Array.from(e.parentElement.children).indexOf(e))
  const current = () =>
    p.evaluate(() => {
      const els = Array.from(document.querySelectorAll('.js-viewer-content > .js-page-area'))
      const mid = innerWidth / 2
      return els.findIndex((e) => {
        const b = e.getBoundingClientRect()
        return b.left <= mid && b.right > mid
      })
    })
  let now = await current()
  for (let tries = 0; now !== target && tries <= s.meta.total + 2; tries++) {
    check(now !== -1, blocked)
    await p.keyboard.press(now < target ? 'ArrowLeft' : 'ArrowRight')
    await p.waitForFunction(
      (n) => {
        const el = document.querySelectorAll('.js-viewer-content > .js-page-area')[n]
        const r = el.getBoundingClientRect()
        return r.right < innerWidth / 2 || r.left > innerWidth / 2
      },
      now,
      { timeout: 4000 }
    )
    await pause(255)
    now = await current()
  }
  check(now === target, blocked)
  const img = panel.locator('canvas.js-page-image').first()
  await img.waitFor({ state: 'visible', timeout: 8500 })
  await pause(330)
  const box = await img.boundingBox()
  check(box && box.x >= -1 && box.x + box.width < 738 && box.height > 200, blocked)
  return img.screenshot({ type: 'png', timeout: 5200 })
}
export async function readPublicPage(input, page) {
  return withChapter(input, async (s) => {
    check(Number.isSafeInteger(page) && page > 0 && page <= s.meta.total, '页码超出原站范围')
    const image = s.meta.platform === 'plus' ? await plusPage(s, page) : await jumpPage(s, page)
    return { image, meta: s.meta }
  })
}
export async function seriesDetails(input) {
  const info = sourceInfo(input)
  check(info.kind === 'series' && info.platform === 'plus', '没有可用的作品目录')
  const p = await open(info)
  try {
    const cover = p.locator('img[class*="coverImage"]').first()
    await cover.waitFor({ state: 'visible' })
    await p.waitForFunction(isReady, await cover.elementHandle(), { timeout: 5500 }).catch(() => {})
    const [original, author] = (await p.title()).split(' | ')[0].split(' - ')
    const known = matchCatalog('', info.url, original)
    const bytes = await cover.screenshot({ type: 'jpeg', quality: 90, timeout: 4200 }).catch(() => null)
    const chapters = await p
      .locator('[class*="ChapterListItem-module_chapterWrapper"]')
      .evaluateAll((items) =>
        items
          .map((row) => {
            // The public list includes grey, non-clickable cards either side of the
            // subscription separator, including when they are outside the viewport.
            if (
              getComputedStyle(row).pointerEvents === 'none' ||
              row.closest('[aria-disabled="true"],[inert]') ||
              Number(getComputedStyle(row.parentElement).opacity) < 0.8
            )
              return null
            const lines = row.innerText.split(/\n+/)
            const at = lines.findIndex((l) => l.trim().startsWith('#'))
            if (at < 0) return null
            const [n, , date, name] = lines.slice(at)
            // The public chapter card thumbnail carries its chapter number in its path.
            const thumb = row.querySelector('img[alt="thumbnail"]')
            const id = (thumb?.getAttribute('data-src') || thumb?.src || '').match(/\/chapter\/(\d+)\//)?.[1]
            if (!id || !n || !row.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
              return null
            const r = row.getBoundingClientRect()
            const top = document.elementFromPoint(r.x + 36, r.y + 24)
            if (
              top &&
              !row.contains(top) &&
              top.closest('[class*="appBanner"],[class*="mask"],[class*="Overlay"]')
            )
              return null
            return {
              url: 'https://mangaplus.shueisha.co.jp/viewer/' + id,
              chapter: n,
              subtitle: name || '',
              date: date || '',
            }
          })
          .filter(Boolean)
      )
    return {
      original: line(original),
      title: known?.title || line(original),
      author: known?.author || line(author),
      cover: known?.cover || '',
      coverBytes: bytes,
      seriesKey: known?.seriesKey || info.id,
      seriesUrl: info.url,
      chapters: chapters.map((c) => ({ ...c, chapter: chapterName(c.chapter) })),
    }
  } catch (e) {
    if (e instanceof AppError) throw e
    throw new AppError('暂时无法读取作品目录，请复制原站的具体章节链接。', 422)
  } finally {
    await p.close()
  }
}
export async function inspectLink(input, { force = false } = {}) {
  const info = sourceInfo(input)
  const entry = catalog.find((c) => c.url === info.url)
  if (entry && !force) return { ...entry }
  if (info.kind === 'link')
    return {
      ...info,
      title: '',
      original: '',
      author: '',
      chapter: '',
      seriesKey: info.id,
      cover: '',
      total: 0,
    }
  if (info.kind === 'series') {
    const d = info.platform === 'jump' ? await jumpDetails(info.url) : await seriesDetails(info.url)
    const first = d.chapters[0]
    check(first, '未找到公开章节，请粘贴章节链接。')
    if (info.platform === 'jump' && !d.cover && !d.coverBytes) {
      const coverBytes = await withChapter(first.url, (s) => s.coverBytes).catch(() => null)
      if (coverBytes) d.coverBytes = coverBytes
    }
    return { ...sourceInfo(first.url), ...d, ...first, total: 0 }
  }
  const { meta, coverBytes } = await withChapter(input, (s) => ({ meta: s.meta, coverBytes: s.coverBytes }))
  if (meta.platform === 'plus' && !meta.cover && meta.seriesUrl) {
    const details = await seriesDetails(meta.seriesUrl).catch(() => null)
    if (details)
      return {
        ...meta,
        coverBytes: details.coverBytes,
        author: details.author,
        chapters: details.chapters,
        subtitle: details.chapters.find((c) => c.url === info.url)?.subtitle || '',
      }
  }
  return { ...meta, coverBytes }
}
const cleanup = setInterval(async () => {
  for (const [key, t] of sessions) {
    const s = await t.catch(() => null)
    if (s && !s.active && Date.now() - s.last > (sessions.size > 3 ? 15000 : 150000)) {
      sessions.delete(key)
      await s.p.close().catch(() => {})
    }
  }
  if (!sessions.size && browserPromise) {
    const b = await browserPromise.catch(() => null)
    if (b && !b.contexts().length) await b.close()
  }
}, 26000)
cleanup.unref()
export async function stopReader() {
  clearInterval(cleanup)
  if (browserPromise) await (await browserPromise.catch(() => null))?.close()
}
