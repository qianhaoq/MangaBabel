import os from 'node:os'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import path from 'node:path'
import { mkdir, writeFile, rename, readFile, rm, chmod } from 'node:fs/promises'
import { AppError, check, line, sourceInfo } from './common.mjs'
import * as store from './store.mjs'
import { inspectLink } from './reader.mjs'
import { translateText, enqueue } from './jobs.mjs'
import { languages, targetCode } from './languages.mjs'
import { ready } from './providers.mjs'

// This bridge has a separate, revocable capability. It never shares the
// desktop's session token, API credentials, originals or global settings.
export const bridgePath = () =>
  process.env.MANGABABEL_DSH_BRIDGE || path.join(os.homedir(), '.mangababel', 'dsh.json')
const secret = () => randomBytes(32).toString('base64url')
function equals(a, b) {
  const x = Buffer.from(a),
    y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}
export const validDesktop = (given, expected) => typeof given === 'string' && equals(given, expected)
const summary = (b) => ({
  id: b.id,
  title: b.title,
  chapter: b.chapter,
  lang: b.lang,
  source: b.platform,
  total: b.total,
  translated: b.translated,
  position: b.position,
})
const job = (j) => ({
  id: j.id,
  bookId: j.bookId,
  status: j.status,
  done: j.done,
  total: j.total,
  current: j.current,
  model: j.engine,
  target: j.target || 'zh-Hans',
  error: j.error || undefined,
})
export function createBridge({ base, notify = () => {}, openBook }) {
  let active = null
  const status = () => ({
    enabled: !!active,
    write: !!active?.write,
    translate: !!active?.translate,
    preferences: !!active?.preferences,
    open: !!openBook,
  })
  async function disable() {
    const old = active
    active = null
    if (!old) return
    const filename = bridgePath()
    try {
      const file = JSON.parse(await readFile(filename, 'utf8'))
      if (file.token === old.token) await rm(filename, { force: true })
    } catch {}
  }
  async function configure({ enabled, write, translate, preferences }) {
    await disable()
    if (enabled !== true) return status()
    const filename = bridgePath()
    const temp = filename + '.' + secret().slice(0, 14)
    const token = secret()
    try {
      await mkdir(path.dirname(filename), { recursive: true, mode: 0o700 })
      const target = base() + '/dsh/v1'
      await writeFile(temp, JSON.stringify({ version: 1, target, token }), { mode: 0o600, flag: 'wx' })
      await chmod(temp, 0o600)
      await rename(temp, filename)
      active = {
        token,
        write: write === true,
        translate: translate === true,
        preferences: preferences === true,
      }
    } catch {
      await rm(temp, { force: true }).catch(() => {})
      throw new AppError('无法写入本机插件连接文件，请检查用户目录权限。', 500)
    }
    return status()
  }
  function authorize(req) {
    check(
      req.method === 'POST' && !req.headers.origin && !req.headers['sec-fetch-site'],
      '此入口仅用于本机 DSH。',
      403
    )
    check(
      active && equals(req.headers.authorization || '', 'Bearer ' + active.token),
      '插件未连接。请在漫画塔里启用 DSH 后重试。',
      403
    )
    return active
  }
  async function run(auth, request, signal) {
    const guard = () => check(active && auth === active, '本次连接已停止。', 403)
    guard()
    const { op } = request
    const cfg = store.settings()
    const target = targetCode(request.target ?? cfg.target)
    const report = (p) => ({
      ...status(),
      provider: p.provider,
      model: p.model,
      visionModel: p.visionModel,
      target: p.target,
      language: languages[p.target],
      configured: ready(p),
    })
    if (op === 'status') return report(cfg)
    if (op === 'options') {
      const profiles = { ...store.getPref('profiles', {}), [cfg.provider]: cfg }
      return {
        languages,
        profiles: Object.values(profiles).map((p) => ({
          provider: p.provider,
          model: p.model,
          visionModel: p.visionModel || '',
          configured: ready(p),
        })),
      }
    }
    if (op === 'preferences') {
      check(auth.preferences, '请先在桌面端允许 DSH 修改翻译偏好。', 403)
      check(request.confirm === true, '保存偏好需要用户明确确认。')
      const pref = store.withPreferences(request)
      if (pref.provider !== cfg.provider || pref.model !== cfg.model)
        check(ready(pref), '请先在桌面端配置好服务商。')
      store.savePreferences(pref)
      notify()
      return report(pref)
    }
    if (op === 'library') {
      const q = line(request.query, 160).toLowerCase()
      return store
        .listBooks(target)
        .filter(
          (b) => b.saved && (!q || [b.title, b.chapter, b.original].join(' ').toLowerCase().includes(q))
        )
        .slice(0, 60)
        .map(summary)
    }
    if (op === 'add') {
      check(auth.write, '添加收藏需要在漫画塔中允许 DSH 添加漫画。', 403)
      const info = sourceInfo(request.url)
      check(['series', 'chapter'].includes(info.kind), '插件仅接受 MANGA Plus 或少年 Jump+ 的公开漫画链接。')
      const { coverBytes, ...meta } = await inspectLink(info.url)
      guard()
      if (coverBytes && !meta.cover) meta.cover = await store.storeCover(coverBytes)
      guard()
      const saved = store.addBook({ ...meta, saved: true })
      notify()
      return summary(saved)
    }
    if (op === 'text') {
      check(auth.translate, '请在漫画塔中允许 DSH 调用翻译，云端服务可能收费。', 403)
      const content = line(request.text, 1600)
      check(
        typeof request.text === 'string' && request.text.length <= 1600 && content,
        '请输入 1 到 1600 字的单段对白。'
      )
      const result = await translateText(
        { lang: request.lang === 'ja' ? 'ja' : 'en', content },
        signal,
        store.withPreferences(request)
      )
      return { translation: result.blocks[0].zh, target, model: result.model }
    }
    if (op === 'job') {
      const match = store.getJobs().find((j) => j.id === request.jobId)
      check(match && store.book(match.bookId).saved, '找不到这项任务。', 404)
      return job(match)
    }
    check(['page', 'translate', 'open'].includes(op), '不支持的插件操作。', 404)
    check(typeof request.id === 'string' && /^[a-f\d]{24}$/.test(request.id), '请使用书架返回的漫画 ID。')
    const book = store.book(request.id, target)
    check(book.saved, '该漫画尚未收藏。', 404)
    const page = request.page ?? book.position ?? 1
    check(Number.isInteger(page) && page >= 1 && page <= (book.total || 1), '页码超出范围。')
    if (op === 'page') {
      const p = store.pageInfo(book.id, page, target)
      return {
        book: summary(book),
        page,
        target,
        translated: !!p?.translatedAt,
        dialogue: p?.blocks.map((b) => ({ original: b.text, translation: b.zh })) || [],
      }
    }
    if (op === 'open') {
      check(openBook, '请使用桌面版打开阅读器。')
      await openBook(book.id, page)
      return { opened: true, book: summary(book), page }
    }
    check(auth.translate, '请在漫画塔中允许 DSH 调用翻译，云端服务可能收费。', 403)
    const chapter = request.whole === true
    if (chapter) check(request.confirmChapter === true, '整话翻译需要明确确认。')
    if (!chapter)
      check(
        !store.pageInfo(book.id, page, target)?.translatedAt,
        '已保存的译文不会被插件重写。请在桌面版查看或重译。',
        409
      )
    const task = enqueue(
      book.id,
      { mode: chapter ? 'chapter' : 'page', page, skipTranslated: true },
      store.withPreferences(request)
    )
    notify()
    return job(task)
  }
  return { configure, status, authorize, disable, run }
}
