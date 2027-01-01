import http from 'node:http'
import { memoryAt, chooseMemory } from './memory.mjs'
import { recalibrateLayout } from './geometry.mjs'
import { normalizeBlocks } from './translate.mjs'
import os from 'node:os'
import { backup, DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { languages, targetCode } from './languages.mjs'
import { publisherCover } from './covers.mjs'
import { catalog } from './catalog.mjs'
import { root, AppError, check } from './common.mjs'
import * as store from './store.mjs'
import { inspectLink, seriesDetails, stopReader } from './reader.mjs'
import { jumpDetails } from './jump-feed.mjs'
import { localStatus, runModel } from './translate.mjs'
import {
  config,
  engineChoices,
  saveCredential,
  modelCatalog,
  vaultAvailable,
  vaultWarning,
  useVault,
} from './providers.mjs'
import { createBridge, validDesktop } from './bridge.mjs'
import { createCollection } from './collection.mjs'
import { enqueue, cancel, inUse, ensurePage, translateText, useCollection, stopJobs } from './jobs.mjs'

export async function startServer({ desktopToken, vault, openBook, notify, collectionOptions } = {}) {
  const collection = createCollection({ ...collectionOptions, desktop: !!desktopToken })
  useCollection(collection)
  useVault(vault)
  const port = desktopToken ? 0 : Number(process.env.PORT || 4317)
  const dev = !desktopToken && process.argv.includes('--dev')
  const host = '127.0.0.1'
  const dist = path.join(root, 'build', 'ui')
  const base = () => 'http://' + host + ':' + server.address().port
  const bridge = createBridge({ base, notify, openBook })
  const choices = () =>
    engineChoices({ ...store.getPref('profiles', {}), [store.settings().provider]: store.settings() })

  const sites = new Set()
  const header = (res, status, kind = 'application/json; charset=utf-8') =>
    res.writeHead(status, { 'Content-Type': kind, 'Cache-Control': 'no-store' })
  const send = (res, data, status = 200) => {
    header(res, status)
    res.end(JSON.stringify(data))
  }
  async function body(req, binary = false) {
    const max = binary ? 28 * 1024 * 1024 : 2 * 1024 * 1024
    check(Number(req.headers['content-length'] || 0) <= max, '文件太大', 413)
    let size = 0
    const buf = []
    for await (const chunk of req) {
      size += chunk.length
      check(size <= max, '文件太大', 413)
      buf.push(chunk)
    }
    const data = Buffer.concat(buf)
    if (binary) return data
    if (!data.length) return {}
    try {
      const parsed = JSON.parse(data.toString('utf8'))
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed
    } catch {}
    throw new AppError('无法解析请求')
  }
  function auth(req) {
    check(sites.has(req.headers.host), '仅允许这台电脑访问。', 403)
    if (req.headers.origin) check(req.headers.origin === 'http://' + req.headers.host, '来源不匹配。', 403)
    if (req.headers['sec-fetch-site'])
      check(['same-origin', 'none'].includes(req.headers['sec-fetch-site']), '仅允许工作台内的请求。', 403)
    if (req.method !== 'GET') check(req.headers['x-mangababel'] === '1', '请从工作台发起请求。', 403)
  }
  const state = () => ({
    books: store.listBooks(),
    catalog,
    languages,
    settings: store.settings(),
    collection: collection.status,
    lastCloudProvider: store.getPref('lastCloudProvider', 'deepseek'),
    providers: choices(),
    desktop: !!desktopToken,
    secureStorage: vaultAvailable(),
    vaultWarning: vaultWarning(),
    bridge: bridge.status(),
    jobs: store.getJobs(),
    terms: store.getTerms(),
    folders: store.getPref('folders', []),
  })
  async function api(req, res, url) {
    const parts = url.pathname.split('/').slice(2)
    const [resource, id, sub, n] = parts
    const method = req.method
    const action = method + ' ' + resource
    const photo = (bytes) => {
      header(res, 200, 'image/jpeg')
      res.end(bytes)
    }
    const ok = (data = { ok: true }) => send(res, data)
    if (action === 'GET health') return ok({ app: 'mangababel', version: 1, pid: process.pid })
    if (action === 'GET state') return ok(state())
    if (action === 'PUT bridge') return ok(await bridge.configure(await body(req)))
    if (action === 'POST models') {
      const entries = await modelCatalog(await body(req))
      return ok({ models: entries.map((e) => e.id), entries })
    }
    if (action === 'GET status') return ok(await localStatus())
    if (action === 'GET publisher-cover') return photo(await publisherCover(id))
    if (action === 'POST cover') return ok({ cover: await store.storeCover(await body(req, true)) })
    if (action === 'GET cover') return photo(store.getCover(id))
    if (action === 'POST inspect') {
      const { url: href } = await body(req)
      const { coverBytes, ...meta } = await inspectLink(href)
      if (coverBytes && !meta.cover) meta.cover = await store.storeCover(coverBytes)
      return ok(meta)
    }
    if (action === 'POST books' && !id) return ok(store.addBook(await body(req)))
    if (resource === 'books' && id) {
      const b = store.book(id)
      const idx = Number(n)
      if (method === 'GET' && !sub) return ok({ book: b, pages: store.pageList(id) })
      if (method === 'DELETE' && !sub) {
        check(!inUse(id), '请先停止此漫画的翻译任务。', 409)
        await collection.purge(id, () => {
          check(!inUse(id), '请先停止此漫画的翻译任务。', 409)
          store.deleteBook(id)
        })
        return ok()
      }
      if (method === 'PATCH' && !sub) return ok(store.patchBook(id, await body(req)))
      if (sub === 'edition') {
        if (method === 'POST') {
          const { target, version } = await body(req)
          const ctrl = new AbortController()
          res.on('close', () => {
            if (!res.writableEnded) ctrl.abort()
          })
          return ok(await collection.render(id, idx, target, version, ctrl.signal))
        }
        if (method === 'GET') {
          const params = url.searchParams
          const data = await collection.image(
            id,
            idx,
            params.get('target'),
            Number(params.get('v')),
            params.get('key'),
            params.get('layer') || 'result'
          )
          header(res, 200, 'image/png')
          return res.end(data)
        }
      }
      if (sub === 'thumbs' && method === 'GET') return photo(await store.thumbnail(id, idx))
      if (sub === 'images' && method === 'GET') return photo(store.imageBytes(id, idx))
      if (sub === 'images' && method === 'POST') {
        check(!inUse(id), '请先等待整话翻译结束。', 409)
        const page = await store.addImage(id, await body(req, true), { idx: n ? Number(n) : undefined })
        return ok({ page, book: store.book(id) })
      }
      if (sub === 'memory' || sub === 'calibrate') {
        const cfg = store.settings()
        check(Number.isSafeInteger(idx) && idx > 0, '无效页码')
        const page = store.pageInfo(id, idx, cfg.target)
        check(page, '请先加载本页。', 404)
        if (sub === 'memory' && method === 'GET') return ok(memoryAt(store.db, b, idx, cfg, true))
        const input = await body(req)
        check(
          input.target === cfg.target && input.version === page.version,
          '译文或语言已变化，请刷新。',
          409
        )
        if (sub === 'memory' && method === 'PUT') {
          check(page.translatedAt, '请先翻译当前页面。')
          return ok(chooseMemory(store.db, b, idx, cfg, input))
        }
        if (sub === 'calibrate' && method === 'POST') {
          const lines = normalizeBlocks(input.blocks)
          const out = await recalibrateLayout(store.imageBytes(id, idx), lines, b.lang)
          return ok({ boxes: out.map((b) => b.box) })
        }
      }
      if (sub === 'pages' && method === 'POST') {
        const page = await ensurePage(id, idx)
        return ok({ page, book: store.book(id), pages: store.pageList(id) })
      }
      if (sub === 'pages' && method === 'GET')
        return ok({ page: store.pageInfo(id, idx), book: b, pages: store.pageList(id) })
      if (sub === 'pages' && method === 'PUT') {
        const { blocks, version, target } = await body(req)
        const page = store.saveBlocks(id, idx, blocks, '手动校对', version, target)
        return ok({ page, book: store.book(id), pages: store.pageList(id) })
      }
      if (sub === 'translations' && method === 'GET') {
        const choice = url.searchParams.get('target')
        const target = choice === null ? undefined : targetCode(choice)
        return ok({ book: b, pages: store.translations(id, target) })
      }
      if (sub === 'chapters' && method === 'GET') {
        if (b.platform === 'plus' && b.seriesUrl) {
          const data = await seriesDetails(b.seriesUrl)
          return ok(data.chapters)
        }
        const feed =
          b.platform === 'jump' && (b.feedUrl || catalog.find((c) => c.seriesKey === b.seriesKey)?.feedUrl)
        if (feed) {
          const data = await jumpDetails(feed)
          return ok(data.chapters)
        }
        return ok(b.nextUrl ? [{ chapter: '下一话', url: b.nextUrl }] : [])
      }
      if (sub === 'translate' && method === 'POST') return ok(enqueue(id, await body(req)))
    }
    if (action === 'GET jobs') return ok({ jobs: store.getJobs(), books: store.listBooks() })
    if (action === 'DELETE jobs') {
      if (id) cancel(id)
      else store.clearJobs()
      return ok()
    }
    if (action === 'POST text') {
      const ctrl = new AbortController()
      res.on('close', () => {
        if (!res.writableEnded) ctrl.abort()
      })
      return ok(await translateText(await body(req), ctrl.signal))
    }
    if (action === 'POST terms') return ok(store.saveTerm(await body(req)))
    if (action === 'DELETE terms') {
      store.removeTerm(id)
      return ok()
    }
    if (action === 'PUT folders') {
      const { folders, from, to } = await body(req)
      check(
        Array.isArray(folders) &&
          folders.length < 100 &&
          folders.every((s) => typeof s === 'string' && s.length <= 36 && s.trim()),
        '收藏夹名称需要 1 到 36 个字符。'
      )
      store.transaction(() => {
        store.putPref('folders', [...new Set(folders)])
        if (from)
          for (const b of store.listBooks().filter((b) => b.folder === from))
            store.patchBook(b.id, { folder: to || '' })
      })
      return ok()
    }
    if (action === 'PUT settings') {
      const data = await body(req)
      const settings = config(data)
      await saveCredential(settings, data)
      if (!data.forget) store.savePreferences(settings)
      return ok({ settings: store.settings(), providers: choices() })
    }
    if (action === 'PUT target') {
      const { target } = await body(req)
      const settings = store.savePreferences({ ...store.settings(), target })
      return ok({ settings })
    }
    if (action === 'POST verify') {
      const input = await body(req)
      const cfg = input.provider ? config(input) : store.settings()
      const blocks = await runModel({
        book: { lang: 'en' },
        settings: cfg,
        apiKey: input.apiKey,
        content: ['The train is about to leave.'],
      })
      return ok({ translation: blocks[0].zh })
    }
    if (action === 'GET snapshot') {
      const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'mangababel-snapshot-'))
      try {
        const file = path.join(dir, 'library.sqlite')
        await backup(store.db, file)
        // A downloaded snapshot must also open on read-only volumes without WAL sidecars.
        const standalone = new DatabaseSync(file)
        try {
          standalone.exec('PRAGMA journal_mode=DELETE')
        } finally {
          standalone.close()
        }
        res.setHeader(
          'Content-Disposition',
          'attachment; filename="mangababel-' + new Date().toISOString().slice(0, 10) + '.sqlite"'
        )
        res.setHeader('Content-Length', (await fs.promises.stat(file)).size)
        header(res, 200, 'application/octet-stream')
        await pipeline(fs.createReadStream(file), res)
      } finally {
        await fs.promises.rm(dir, { recursive: true, force: true })
      }
      return
    }
    if (action === 'GET backup') {
      const data = {
        app: 'mangababel',
        version: 1,
        createdAt: Date.now(),
        folders: store.getPref('folders', []),
        books: store.listBooks().map((b) => ({ ...b, pages: store.translations(b.id, null) })),
        terms: store.getTerms(undefined, null),
      }
      return ok(data)
    }
    throw new AppError('找不到这个操作。', 404)
  }
  const mime = {
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.html': 'text/html; charset=utf-8',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.jpg': 'image/jpeg',
    '.webp': 'image/webp',
    '.woff2': 'font/woff2',
  }
  let vite
  const server = http.createServer(async (req, res) => {
    try {
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('X-Frame-Options', 'DENY')
      res.setHeader('Referrer-Policy', 'no-referrer')
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
      const url = new URL(req.url, 'http://localhost')
      check(sites.has(req.headers.host), '仅允许本机请求。', 403)
      if (url.pathname === '/dsh/v1') {
        const auth = bridge.authorize(req)
        const ctrl = new AbortController()
        res.on('close', () => {
          if (!res.writableEnded) ctrl.abort()
        })
        return send(res, await bridge.run(auth, await body(req), ctrl.signal))
      }
      if (desktopToken)
        check(validDesktop(req.headers['x-mangababel-client'], desktopToken), '请在漫画塔桌面窗口操作。', 403)
      if (url.pathname.startsWith('/api/')) {
        auth(req)
        return await api(req, res, url)
      }
      if (vite) return vite.middlewares(req, res)
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; frame-ancestors 'none'; img-src 'self' blob: data:; connect-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; worker-src 'self' blob:"
      )
      const file = path.resolve(dist, '.' + (url.pathname === '/' ? '/index.html' : url.pathname))
      check(
        file.startsWith(dist + path.sep) && fs.statSync(file, { throwIfNoEntry: false })?.isFile(),
        '页面不存在',
        404
      )
      const type = mime[path.extname(file)] || 'application/octet-stream'
      res.writeHead(200, {
        'Content-Type': type,
        'Cache-Control': file.includes('/assets/') ? 'public,max-age=31536000,immutable' : 'no-cache',
      })
      await pipeline(fs.createReadStream(file), res)
    } catch (e) {
      if (res.destroyed || res.writableEnded) return
      if (!(e instanceof AppError)) console.error(e)
      if (res.headersSent) return res.destroy()
      send(
        res,
        { error: e instanceof AppError ? e.message : '服务暂时不可用，请稍后重试。', total: e.total },
        e.status || 500
      )
    }
  })
  if (dev) {
    const { createServer } = await import('vite')
    vite = await createServer({ server: { middlewareMode: true, ws: { server } }, appType: 'spa' })
  }
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, () => {
      for (const name of [host, 'localhost']) sites.add(name + ':' + server.address().port)
      resolve()
    })
  })
  let closed = false
  async function close() {
    if (closed) return
    closed = true
    server.close()
    server.closeAllConnections()
    await Promise.all([stopJobs(), collection.close(), bridge.disable(), stopReader()])
    await vite?.close()
    store.db.close()
  }
  return {
    base: base(),
    close,
    pending: () => store.getJobs().some((j) => ['queued', 'running'].includes(j.status)),
  }
}
if (!process.versions.electron) {
  const app = await startServer()
  console.log('漫画塔 · MangaBabel  ' + app.base)
  for (const event of ['SIGINT', 'SIGTERM'])
    process.on(event, async () => {
      await app.close()
      process.exit(0)
    })
}
