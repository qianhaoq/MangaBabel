import { buildStory } from './memory.mjs'
import { verifyMeanings } from './proof.mjs'
import { randomUUID } from 'node:crypto'
import { AppError, check, plain } from './common.mjs'
import * as store from './store.mjs'
import { readPublicPage } from './reader.mjs'
import { ready } from './providers.mjs'
import { runModel, normalizeBlocks } from './translate.mjs'

import { printable } from './collection.mjs'

let collection,
  closing = false,
  finished
export function useCollection(service) {
  closing = false
  collection = service
}

async function finishEdition(job, cfg, page, signal) {
  signal.throwIfAborted()
  if (!collection?.status.available || cfg.collection === false || !printable(page)) return
  setJob(job, { message: '正在本机精修第 ' + page.idx + ' 页' })
  try {
    const result = await collection.render(
      job.bookId,
      page.idx,
      page.target,
      page.version,
      signal,
      job.mode !== 'edition'
    )
    job.rendered = (job.rendered || 0) + 1
    job.retouched = (job.retouched || 0) + result.count
    if (result.review.length) (job.reviewPages ??= []).push(page.idx)
    if (result.unboxed?.length) (job.inspectPages ??= []).push(page.idx)
  } catch {
    signal.throwIfAborted()
    ;(job.fallbackPages ??= []).push(page.idx)
  }
  signal.throwIfAborted()
}

const pendingPages = new Map()
export async function ensurePage(id, n, target = store.activeTarget()) {
  const b = store.book(id)
  check(Number.isSafeInteger(n) && n >= 1 && n <= (b.total || 1), '页码超出范围')
  const cached = store.pageInfo(id, n, target)
  if (cached) return cached
  check(b.kind === 'chapter', '请先导入漫画原图或粘贴截图。', 422)
  const key = id + ':' + n
  if (!pendingPages.has(key)) {
    const task = (async () => {
      try {
        const { image, meta } = await readPublicPage(b.url, n)
        store.updateMeta(id, {
          ...meta,
          total: b.total && meta.total ? Math.min(b.total, meta.total) : meta.total,
        })
        return await store.addImage(id, image, { idx: n, source: 'viewer' })
      } catch (e) {
        if (e.total) store.updateMeta(id, { total: e.total })
        throw e
      }
    })().finally(() => pendingPages.delete(key))
    pendingPages.set(key, task)
  }
  await pendingPages.get(key)
  return store.pageInfo(id, n, target)
}

const queue = []
let running
const terminal = new Set(['completed', 'failed', 'cancelled'])
// Never automatically restart a cloud request after an unexpected interruption.
for (const j of store.getJobs())
  if (!terminal.has(j.status))
    store.saveJob({ ...j, status: 'cancelled', error: '服务已重启，已保留完成的页面。', endedAt: Date.now() })
function setJob(j, patch) {
  Object.assign(j, patch)
  store.saveJob(j)
  return j
}
export function enqueue(id, input, cfg = store.settings()) {
  check(!closing, '漫画塔正在退出。', 503)
  const b = store.book(id, cfg.target)
  const onlyEdition = input.mode === 'edition'
  if (onlyEdition) {
    check(collection?.status.available && cfg.collection !== false, '请先启用本机收藏级汉化。')
    check(
      ['zh-Hans', 'zh-Hant', 'yue-Hant'].includes(cfg.target) && b.translated > 0,
      '这部作品还没有可用的中文译稿。'
    )
  } else check(ready(cfg), '请先在翻译设置里填入云端 API 密钥。')
  const mode = ['page', 'chapter', 'region', 'edition'].includes(input.mode) ? input.mode : 'page'
  const n = Number(input.page || 1)
  check(Number.isInteger(n) && n >= 1 && n <= (b.total || 1), '无效页码')
  const selection = mode === 'region' ? normalizeBlocks([{ box: input.box, text: 'selection' }])[0].box : null
  if (mode === 'region') check(selection, '请框选对白区域')
  const existing = [running, ...queue].find(
    (r) =>
      r &&
      r.job.bookId === id &&
      r.cfg.target === cfg.target &&
      (['chapter', 'edition'].includes(r.job.mode) || mode === 'chapter' || onlyEdition || r.job.page === n)
  )
  if (existing) throw new AppError('此页已在翻译队列中，请稍候。', 409)
  const j = {
    id: randomUUID(),
    bookId: id,
    title: b.title,
    chapter: b.chapter,
    mode,
    page: n,
    selection,
    total: onlyEdition ? b.translated : mode === 'chapter' ? b.total || 1 : 1,
    done: 0,
    current: n,
    status: 'queued',
    createdAt: Date.now(),
    engine: onlyEdition ? '收藏级 A' : cfg.model,
    target: cfg.target,
    provider: onlyEdition ? 'local' : cfg.provider,
    error: '',
    message: onlyEdition ? '等待本机精修' : '等待翻译',
  }
  const ctrl = new AbortController()
  store.saveJob(j)
  queue.push({
    job: j,
    ctrl,
    cfg,
    skipTranslated: !!input.skipTranslated || mode === 'chapter',
    proof:
      mode === 'chapter' &&
      input.proof === true &&
      (cfg.provider === 'deepseek' || (cfg.provider === 'custom' && /^deepseek[-/]/i.test(cfg.model))) &&
      !cfg.visionModel,
  })
  setImmediate(drain)
  return j
}
export function cancel(id) {
  if (running?.job.id === id) {
    running.ctrl.abort()
    setJob(running.job, { message: '正在停止…' })
    return
  }
  const at = queue.findIndex((r) => r.job.id === id)
  if (at >= 0) {
    const [r] = queue.splice(at, 1)
    setJob(r.job, { status: 'cancelled', message: '已停止', endedAt: Date.now() })
  }
}
export function inUse(id) {
  return [running, ...queue].some((j) => j && j.job.bookId === id)
}
export function stopJobs() {
  closing = true
  while (queue.length) cancel(queue[0].job.id)
  if (!running) return
  const done = new Promise((resolve) => {
    finished = resolve
  })
  running.ctrl.abort()
  return done
}
async function drain() {
  if (closing || running || !queue.length) return
  running = queue.shift()
  const { job: j, cfg, ctrl } = running
  const signal = ctrl.signal
  try {
    setJob(j, { status: 'running', message: '正在读取页面', startedAt: Date.now() })
    // Local-only command. Never load an uncached page, run a language
    // model or overwrite a saved translation, even if the binding changes.
    if (j.mode === 'edition') {
      const drafts = store.pageList(j.bookId, cfg.target).filter((p) => p.translatedAt)
      setJob(j, { total: drafts.length })
      for (const record of drafts) {
        signal.throwIfAborted()
        const p = store.pageInfo(j.bookId, record.idx, cfg.target)
        check(
          p?.version === record.version &&
            store.settings().target === cfg.target &&
            store.settings().collection !== false,
          '本话译稿或精修设置已改变，请重新启动。',
          409
        )
        setJob(j, { current: p.idx, message: '正在检查第 ' + p.idx + ' 页' })
        await finishEdition(j, cfg, p, signal)
        if (!printable(p)) j.preserved = (j.preserved || 0) + 1
        setJob(j, { done: j.done + 1 })
      }
      const missed = j.fallbackPages?.length || 0
      check(!missed || j.rendered, '本地精修未能完成，已保留全部原稿和基础排字。', 503)
      setJob(j, {
        status: 'completed',
        message:
          '本地精修完成 · ' +
          (j.retouched || 0) +
          ' 处精修' +
          (missed ? ' · ' + missed + ' 页使用基础排字' : ''),
        endedAt: Date.now(),
      })
      return
    }
    const chapter = j.mode === 'chapter'
    // Never send past drafts, proofreader edits or another provider's output
    // to a cloud engine. Only carry over its immediately preceding response.
    let context = []
    for (let i = 1; i <= j.total; i++) {
      signal.throwIfAborted()
      const n = chapter ? i : j.page
      setJob(j, { current: n, message: '正在读取第 ' + n + ' 页' })
      let p
      try {
        p = await ensurePage(j.bookId, n, cfg.target)
      } catch (e) {
        if (chapter && e.status === 416 && i > 1) {
          setJob(j, { total: i - 1 })
          break
        }
        throw e
      }
      signal.throwIfAborted()
      const book = store.book(j.bookId)
      if (chapter) j.total = book.total
      if ((!chapter && !running.skipTranslated) || !p.translatedAt) {
        setJob(j, { message: '正在识别并翻译第 ' + n + ' 页' })
        const image = store.imageBytes(book.id, n)
        const previous =
          cfg.provider === 'local' && n > 1
            ? store.pageInfo(book.id, n - 1, cfg.target)?.blocks.slice(-3)
            : chapter
              ? context
              : []
        const terms = store.getTerms(book.seriesKey, cfg.target)
        const story = j.selection ? undefined : buildStory(store.db, book, n, cfg, terms)
        let blocks = await runModel({
          book,
          settings: cfg,
          image,
          terms,
          story,
          repairMissing: running.proof,
          selection: j.selection,
          signal,
          previous,
        })
        signal.throwIfAborted()
        if (running.proof && !story?.review) {
          blocks = await verifyMeanings(blocks, story, { book, terms, settings: cfg, signal })
          signal.throwIfAborted()
        }
        if (j.mode === 'region') check(blocks.length > 0, '选区内没有识别到文字，请扩大范围重试。')
        p = store.saveBlocks(
          book.id,
          n,
          j.mode === 'region' ? [...p.blocks, ...blocks] : blocks,
          cfg.model,
          p.version,
          cfg.target,
          story ? { story, cfg, terms } : undefined
        )
        if (chapter && cfg.provider !== 'local') {
          context = blocks.filter((b) => b.text && b.kind !== 'effect' && b.kind !== 'display').slice(-3)
        }
      } else context = []
      await finishEdition(j, cfg, p, signal)
      setJob(j, { done: i })
    }
    setJob(j, {
      status: 'completed',
      message: j.fallbackPages?.length
        ? '翻译已完成 · ' + j.fallbackPages.length + ' 页使用基础排字'
        : '已完成',
      endedAt: Date.now(),
    })
  } catch (e) {
    if (signal.aborted) setJob(j, { status: 'cancelled', message: '已停止', endedAt: Date.now() })
    else {
      if (!(e instanceof AppError)) console.error(e)
      setJob(j, {
        status: 'failed',
        message: '未完成',
        error: e instanceof AppError ? e.message : '翻译服务异常，请重试。',
        endedAt: Date.now(),
      })
    }
  } finally {
    running = undefined
    finished?.()
    finished = undefined
    if (!closing) setImmediate(drain)
  }
}
export async function translateText(input, signal, cfg = store.settings()) {
  const content = (Array.isArray(input.content) ? input.content : [input.content])
    .map((s) => plain(s, 1600))
    .filter(Boolean)
  check(
    content.length && content.length <= 40 && content.join('').length <= 5500,
    '每次请输入 1 到 40 段文字，合计不超过 5500 字。'
  )
  const b = input.bookId
    ? store.book(input.bookId)
    : { lang: input.lang === 'ja' ? 'ja' : 'en', title: '', seriesKey: '' }
  let terms = store.getTerms(b.seriesKey, cfg.target)
  let revisions
  if (input.revisions !== undefined) {
    const expect = input.expected
    check(
      expect && ['target', 'provider', 'endpoint', 'model', 'tone'].every((k) => expect[k] === cfg[k]),
      '翻译设置已经更改，请重新打开润色窗口。',
      409
    )
    check(
      Array.isArray(input.content) &&
        input.content.length === content.length &&
        input.content.every((t) => typeof t === 'string' && t.length <= 1600) &&
        Array.isArray(input.revisions) &&
        input.revisions.length === content.length &&
        input.revisions.every((t) => typeof t === 'string' && t.trim() && t.length <= 1600) &&
        input.revisions.join('').length <= 5500,
      '原文和译文要逐条对应。单条最多 1600 字，原文和译文分别不超过 5500 字。'
    )
    revisions = input.revisions.map((t) => plain(t, 1600))
    terms = terms.filter((t) => content.some((s) => s.toLowerCase().includes(t.source.toLowerCase())))
  }
  const blocks = await runModel({
    book: b,
    content,
    revisions,
    terms,
    settings: cfg,
    signal,
  })
  return { blocks, target: cfg.target, model: cfg.model }
}
