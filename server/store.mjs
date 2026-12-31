import { initMemory, saveObservation, forgetChangedEvidence } from './memory.mjs'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, chmodSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { dataDir, uid, check, line, plain, sourceInfo, chapterName, AppError } from './common.mjs'
import { catalog } from './catalog.mjs'
import { validFeed } from './jump-feed.mjs'
import { presets } from './presets.mjs'
import { defaultTarget, targetCode } from './languages.mjs'
import { config, providers } from './providers.mjs'
import { settingsDefault, normalizeBlocks } from './translate.mjs'

mkdirSync(dataDir, { recursive: true, mode: 0o700 })
const file = path.join(dataDir, 'library.sqlite')
export const db = new DatabaseSync(file)
chmodSync(file, 0o600)
db.exec(`
 PRAGMA journal_mode=WAL;
 PRAGMA foreign_keys=ON;
 PRAGMA busy_timeout=8000;
 CREATE TABLE IF NOT EXISTS prefs (name TEXT PRIMARY KEY, value TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS books (id TEXT PRIMARY KEY, meta TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS covers (id TEXT PRIMARY KEY, image BLOB NOT NULL);
 CREATE TABLE IF NOT EXISTS pages (
   book TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE, idx INTEGER NOT NULL,
   width INTEGER NOT NULL, height INTEGER NOT NULL, image BLOB NOT NULL,
   source TEXT NOT NULL, blocks TEXT NOT NULL DEFAULT '[]', engine TEXT NOT NULL DEFAULT '',
   version INTEGER NOT NULL DEFAULT 1, translatedAt INTEGER DEFAULT NULL,
   PRIMARY KEY (book,idx)
 );
 CREATE TABLE IF NOT EXISTS terms (
   id TEXT PRIMARY KEY, source TEXT NOT NULL, target TEXT NOT NULL, scope TEXT NOT NULL, note TEXT NOT NULL, created INTEGER NOT NULL,
   UNIQUE(source COLLATE NOCASE,scope)
 );
 CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, data TEXT NOT NULL);
`)
export const getPref = (k, defaultValue) => {
  const r = db.prepare('SELECT value FROM prefs WHERE name=?').get(k)
  return r ? JSON.parse(r.value) : defaultValue
}
export const putPref = (k, v) =>
  db.prepare('INSERT OR REPLACE INTO prefs VALUES(?,?)').run(k, JSON.stringify(v))
export const settings = () => config({ ...settingsDefault, ...getPref('engine', settingsDefault) })
export const activeTarget = () => settings().target
export function savePreferences(cfg) {
  const value = config(cfg)
  return transaction(() => {
    putPref('engine', value)
    if (value.provider !== 'local') putPref('lastCloudProvider', value.provider)
    putPref('profiles', { ...getPref('profiles', {}), [value.provider]: value })
    return value
  })
}
// DSH may only select a configured service, never its endpoint or credential.
export function withPreferences(input = {}) {
  const current = settings()
  const provider = input.provider ?? current.provider
  check(typeof provider === 'string' && Object.hasOwn(providers, provider), '未知的服务商。')
  const saved = provider === current.provider ? current : getPref('profiles', {})[provider]
  check(saved, '请先在桌面客户端配置此服务商。')
  return config({
    ...current,
    provider,
    endpoint: saved.endpoint,
    model: input.model ?? saved.model,
    visionModel: input.visionModel ?? saved.visionModel,
    target: input.target ?? current.target,
  })
}
export const transaction = (fn) => {
  db.exec('BEGIN IMMEDIATE')
  try {
    const r = fn()
    db.exec('COMMIT')
    return r
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}

function safePublic(input, kind = 'series') {
  if (!input) return ''
  try {
    const u = sourceInfo(input)
    return u.kind === kind ? u.url : ''
  } catch {
    return ''
  }
}
const safeCover = (cover) =>
  typeof cover === 'string' &&
  (/^\/covers\/[\w-]+\.jpg$/.test(cover) || /^\/api\/cover\/[0-9a-f]{24}$/.test(cover))
    ? cover
    : ''
function rawBook(id) {
  const v = db.prepare('SELECT meta FROM books WHERE id=?').get(id)
  return v ? JSON.parse(v.meta) : null
}
function write(b) {
  db.prepare('INSERT INTO books(id,meta) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET meta=excluded.meta').run(
    b.id,
    JSON.stringify(b)
  )
  return b
}
function enrich(b, target = activeTarget()) {
  const { available, translated, translatedAt } = db
    .prepare(
      'SELECT COUNT(*) available,COUNT(d.translatedAt) translated,MAX(d.translatedAt) translatedAt FROM pages p LEFT JOIN drafts d ON d.book=p.book AND d.idx=p.idx AND d.target=? WHERE p.book=?'
    )
    .get(target, b.id)
  return { ...b, available, translated, translatedAt }
}
export function book(id, target) {
  const r = rawBook(id)
  check(r, '这部漫画已移除。', 404)
  return enrich(r, target)
}
export function listBooks(target = activeTarget()) {
  return db
    .prepare('SELECT meta FROM books')
    .all()
    .map((r) => enrich(JSON.parse(r.meta), target))
    .sort((a, b) => b.addedAt - a.addedAt)
}
function initialGlossary(b) {
  const scope = b.seriesKey
  if (!b.saved || b.kind !== 'chapter' || !Object.hasOwn(presets, scope)) return
  const key = 'terms-v1-' + scope
  if (getPref(key, false)) return
  const insert = db.prepare(
    'INSERT OR IGNORE INTO terms(id,source,target,scope,note,created) VALUES(?,?,?,?,?,?)'
  )
  for (const [source, target] of presets[scope])
    insert.run(randomUUID(), source, target, scope, '作品预设 · 可编辑', Date.now())
  putPref(key, true)
}
export function addBook(input) {
  const local = !input.url
  const info = local
    ? { platform: 'local', lang: 'en', kind: 'files', url: '', id: uid(randomUUID()) }
    : sourceInfo(input.url)
  const known = catalog.find((c) => c.url === info.url)
  const old = rawBook(info.id)
  // Saving the same link must never reset reading position, title edits, or translations.
  if (old) {
    if (!old.saved && input.saved !== false)
      initialGlossary(write({ ...old, saved: true, addedAt: Date.now() }))
    return book(old.id)
  }
  const title = line(input.title || known?.title, 120)
  check(title, '请填写漫画名称')
  const chapter = chapterName(input.chapter || known?.chapter || (local ? '第 1 话' : '已收藏的章节'))
  const seriesUrl =
    safePublic(input.seriesUrl, info.platform === 'jump' ? 'chapter' : 'series') || known?.seriesUrl || ''
  const feedUrl = info.platform === 'jump' ? validFeed(input.feedUrl) || known?.feedUrl || '' : ''
  const total =
    known?.total ||
    (!local &&
    info.kind === 'chapter' &&
    Number.isInteger(input.total) &&
    input.total > 0 &&
    input.total <= 2500
      ? input.total
      : 0)
  const seriesKey =
    known?.seriesKey ||
    (typeof input.seriesKey === 'string' && /^[a-z\d_-]{2,80}$/i.test(input.seriesKey)
      ? input.seriesKey
      : uid(feedUrl || seriesUrl || info.platform + ':' + title))
  const b = {
    ...info,
    title,
    chapter,
    author: line(input.author || known?.author),
    original: line(input.original || known?.original),
    subtitle: line(input.subtitle || known?.subtitle),
    seriesUrl,
    seriesKey,
    feedUrl,
    nextUrl: safePublic(input.nextUrl, 'chapter'),
    lang: ['ja', 'en'].includes(input.lang) ? input.lang : info.lang,
    cover: safeCover(input.cover) || known?.cover || '',
    total,
    position: 1,
    saved: input.saved !== false,
    addedAt: Date.now(),
    lastRead: null,
    finished: false,
    folder: line(input.folder, 36),
    note: '',
  }
  initialGlossary(b)
  return enrich(write(b))
}
export function patchBook(id, input) {
  const b = rawBook(id)
  check(b, '未找到漫画', 404)
  for (const k of ['title', 'chapter', 'original', 'author', 'subtitle', 'folder']) {
    if (typeof input[k] === 'string') b[k] = line(input[k], k === 'folder' ? 36 : 150)
  }
  check(b.title && b.chapter, '请保留漫画名称与章节名')
  if (input.cover !== undefined) {
    const cover = safeCover(input.cover)
    check(cover.startsWith('/api/cover/'), '请选择已导入的封面。')
    getCover(cover.split('/').pop())
    b.cover = cover
    b.coverSource = 'user'
  }
  if (typeof input.note === 'string') b.note = plain(input.note, 2000)
  if (typeof input.saved === 'boolean') {
    if (!b.saved && input.saved) b.addedAt = Date.now()
    b.saved = input.saved
    initialGlossary(b)
  }
  if (typeof input.finished === 'boolean') b.finished = input.finished
  if (input.resetHistory) b.lastRead = null
  if (input.opened) b.lastRead = Date.now()
  if (Number.isInteger(input.position) && input.position > 0 && input.position <= (b.total || 1)) {
    b.position = input.position
    if (b.total > 0 && b.position === b.total) b.finished = true
  }
  if (['ja', 'en'].includes(input.lang)) b.lang = input.lang
  return enrich(write(b))
}
export function updateMeta(id, meta) {
  const b = rawBook(id)
  check(b, '未找到漫画', 404)
  if (meta.total) b.total = meta.total
  if (meta.feedUrl && b.platform === 'jump') b.feedUrl = validFeed(meta.feedUrl)
  if (meta.nextUrl) b.nextUrl = safePublic(meta.nextUrl, 'chapter')
  if (meta.seriesUrl) b.seriesUrl = safePublic(meta.seriesUrl, b.platform === 'jump' ? 'chapter' : 'series')
  if (!b.author) b.author = line(meta.author)
  if (!b.original) b.original = line(meta.original)
  if (!b.cover) b.cover = safeCover(meta.cover)
  if (b.total && b.position > b.total) b.position = b.total
  return enrich(write(b))
}
export function deleteBook(id) {
  const b = book(id)
  for (const key of thumbs.keys()) if (key.startsWith(id + ':')) thumbs.delete(key)
  db.prepare('DELETE FROM books WHERE id=?').run(id)
  db.prepare("DELETE FROM jobs WHERE json_extract(data,'$.bookId')=?").run(id)
  const img = b.cover?.split('/').pop()
  if (img && b.cover.startsWith('/api/cover/') && !listBooks().some((x) => x.cover === b.cover))
    db.prepare('DELETE FROM covers WHERE id=?').run(img)
}

const imgOpts = { limitInputPixels: 50e6, failOn: 'error' }
export async function convertImage(bytes, cover = false) {
  try {
    check(bytes?.length > 0 && bytes.length <= 28 * 1024 * 1024, '单张图片最大为 28 MB')
    const img = sharp(bytes, imgOpts)
    const meta = await img.metadata()
    check(
      ['jpeg', 'png', 'webp', 'heif', 'gif', 'tiff'].includes(meta.format),
      '请选择有效的 PNG、JPEG、WebP 或 AVIF 图片。'
    )
    check(meta.width > 16 && meta.height > 16, '图片尺寸太小')
    const d = cover
      ? { width: 540, height: 860, fit: 'inside' }
      : { width: 3600, height: 6500, fit: 'inside' }
    const { data, info } = await img
      .rotate()
      .flatten({ background: '#fff' })
      .resize({ ...d, withoutEnlargement: true })
      .jpeg({ quality: cover ? 88 : 95, chromaSubsampling: '4:4:4', mozjpeg: false })
      .toBuffer({ resolveWithObject: true })
    return { bytes: data, width: info.width, height: info.height }
  } catch (e) {
    throw e instanceof AppError
      ? e
      : new AppError('无法读取图片，请换用 PNG、JPEG 或 WebP 图片（不超过 5000 万像素）。')
  }
}
export async function storeCover(input) {
  if (!input) return ''
  const { bytes } = await convertImage(input, true)
  const key = uid(bytes)
  db.prepare('INSERT OR IGNORE INTO covers VALUES(?,?)').run(key, bytes)
  return '/api/cover/' + key
}
export function getCover(key) {
  const data = db.prepare('SELECT image FROM covers WHERE id=?').get(key)
  check(data, '未找到封面', 404)
  return data.image
}
export function pageInfo(id, idx, target = activeTarget()) {
  const p = db
    .prepare(
      `
   SELECT p.idx,p.width,p.height,p.source,COALESCE(d.blocks,'[]') blocks,
    COALESCE(d.engine,'') engine,COALESCE(d.version,1) version,d.translatedAt
   FROM pages p LEFT JOIN drafts d ON d.book=p.book AND d.idx=p.idx AND d.target=?
   WHERE p.book=? AND p.idx=?`
    )
    .get(target, id, idx)
  return p
    ? {
        ...p,
        target,
        blocks: JSON.parse(p.blocks),
        src: '/api/books/' + id + '/images/' + idx + '?v=' + p.version,
      }
    : null
}
export function pageList(id, target = activeTarget()) {
  return db
    .prepare(
      `SELECT p.idx,d.translatedAt,COALESCE(d.version,1) version,p.source,
 COALESCE(json_array_length(d.blocks),0) count FROM pages p
 LEFT JOIN drafts d ON d.book=p.book AND d.idx=p.idx AND d.target=? WHERE p.book=? ORDER BY p.idx`
    )
    .all(target, id)
}
export function translations(id, target = activeTarget()) {
  return db
    .prepare(
      `SELECT d.idx,d.target,d.blocks,d.engine,d.translatedAt,p.width,p.height,d.version FROM drafts d
 JOIN pages p ON d.book=p.book AND d.idx=p.idx WHERE d.book=? AND (? IS NULL OR d.target=?) ORDER BY d.target,d.idx`
    )
    .all(id, target, target)
    .map((r) => ({ ...r, blocks: JSON.parse(r.blocks) }))
}
const thumbs = new Map()
export async function thumbnail(id, idx) {
  const key = id + ':' + idx
  if (thumbs.has(key)) return thumbs.get(key)
  const preview = sharp(imageBytes(id, idx))
    .resize({ width: 164, height: 246, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 81 })
    .toBuffer()
  thumbs.set(key, preview)
  if (thumbs.size > 180) thumbs.delete(thumbs.keys().next().value)
  try {
    return await preview
  } catch (e) {
    thumbs.delete(key)
    throw e
  }
}
export function imageBytes(id, idx) {
  const d = db.prepare('SELECT image FROM pages WHERE book=? AND idx=?').get(id, idx)
  check(d, '尚未载入本页', 404)
  return d.image
}
export async function addImage(id, bytes, { idx, source = 'file' } = {}) {
  const img = await convertImage(bytes)
  const b = rawBook(id)
  check(b, '漫画已移除', 404)
  let cover = ''
  if (!b.cover && source === 'file') cover = await storeCover(bytes)
  return transaction(() => {
    const meta = rawBook(id)
    check(meta, '漫画已移除', 404)
    const last = db.prepare('SELECT COALESCE(MAX(idx),0) num FROM pages WHERE book=?').get(id).num
    const n = idx ?? last + 1
    check(Number.isSafeInteger(n) && n >= 1 && n <= 2500, '无效的页码')
    if (pageInfo(id, n)) {
      if (source === 'viewer') return pageInfo(id, n)
      throw new AppError('这一页已存在，请选择其他页码。', 409)
    }
    if (source === 'file') check(n <= Math.max(meta.total, last + 1), '请按顺序添加图片。')
    db.prepare('INSERT INTO pages(book,idx,width,height,image,source) VALUES(?,?,?,?,?,?)').run(
      id,
      n,
      img.width,
      img.height,
      img.bytes,
      source
    )
    if (!meta.cover && cover) meta.cover = cover
    if (n > meta.total) {
      meta.total = n
      meta.finished = false
    }
    write(meta)
    return pageInfo(id, n)
  })
}
export function saveBlocks(id, idx, blocks, engine, version, target = activeTarget(), observation) {
  target = targetCode(target)
  const data = normalizeBlocks(blocks)
  check(Number.isInteger(version), '缺少版本信息，请刷新页面')
  return transaction(() => {
    const p = pageInfo(id, idx, target)
    check(
      p && p.version === version,
      '本页译文已更新。为保护你的修改，本次结果未覆盖原稿。请刷新后重试。',
      409
    )
    db.prepare(
      `INSERT INTO drafts(book,idx,target,blocks,engine,translatedAt,version)
     VALUES(?,?,?,?,?,?,?) ON CONFLICT(book,idx,target) DO UPDATE SET
     blocks=excluded.blocks,engine=excluded.engine,translatedAt=excluded.translatedAt,version=excluded.version`
    ).run(id, idx, target, JSON.stringify(data), line(engine), Date.now(), version + 1)
    if (observation)
      saveObservation(db, rawBook(id), idx, observation.cfg, observation.story, data, observation.terms)
    else forgetChangedEvidence(db, id, idx, target, data, p.blocks)
    return pageInfo(id, idx, target)
  })
}
export function getTerms(scope, language = activeTarget()) {
  const all = db
    .prepare('SELECT * FROM terms WHERE ? IS NULL OR language=? ORDER BY created DESC')
    .all(language, language)
  if (scope === undefined) return all
  return all
    .filter((t) => t.scope === scope || !t.scope)
    .sort((a, b) => b.scope.length - a.scope.length)
    .filter((t, i, arr) => arr.findIndex((a) => a.source.toLowerCase() === t.source.toLowerCase()) === i)
}
export function saveTerm(input) {
  const source = line(input.source, 100),
    target = line(input.target, 100),
    scope = line(input.scope, 90),
    note = line(input.note, 140)
  const language = targetCode(input.language ?? activeTarget())
  check(source && target, '请填写原词和译名。')
  const id = line(input.id, 60) || randomUUID()
  if (input.id)
    check(
      db.prepare('SELECT id FROM terms WHERE id=? AND language=?').get(id, language),
      '该术语已移除或语言已切换。',
      409
    )
  const existing = db
    .prepare('SELECT id FROM terms WHERE source=? COLLATE NOCASE AND scope=? AND language=?')
    .get(source, scope, language)
  check(!existing || existing.id === id, '此范围已有相同原词，可直接编辑已有术语。', 409)
  db.prepare(
    'INSERT INTO terms VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET source=excluded.source,target=excluded.target,scope=excluded.scope,note=excluded.note'
  ).run(id, source, target, scope, note, Date.now(), language)
  return { id, source, target, scope, note, language }
}
export const removeTerm = (id) => db.prepare('DELETE FROM terms WHERE id=?').run(id)
export const saveJob = (j) =>
  db.prepare('INSERT OR REPLACE INTO jobs VALUES(?,?)').run(j.id, JSON.stringify(j))
export const getJobs = () =>
  db
    .prepare('SELECT data FROM jobs ORDER BY rowid DESC LIMIT 100')
    .all()
    .map((r) => JSON.parse(r.data))
export const clearJobs = () =>
  db
    .prepare("DELETE FROM jobs WHERE json_extract(data,'$.status') IN ('completed','cancelled','failed')")
    .run()
// The legacy database stored a single Simplified Chinese draft in each page.
// Copy it once. Every language then uses the same optimistic locking rules.
if (!getPref('multilingual-v1', false))
  transaction(() => {
    db.exec(`
   CREATE TABLE IF NOT EXISTS drafts(
     book TEXT NOT NULL,idx INTEGER NOT NULL,target TEXT NOT NULL,blocks TEXT NOT NULL,
     engine TEXT NOT NULL,translatedAt INTEGER NOT NULL,version INTEGER NOT NULL,
     PRIMARY KEY(book,idx,target),FOREIGN KEY(book,idx) REFERENCES pages(book,idx) ON DELETE CASCADE
   );
   INSERT INTO drafts SELECT book,idx,'zh-Hans',blocks,engine,translatedAt,version FROM pages WHERE translatedAt IS NOT NULL;
   ALTER TABLE terms RENAME TO terms_legacy;
   CREATE TABLE terms(
    id TEXT PRIMARY KEY,source TEXT NOT NULL,target TEXT NOT NULL,scope TEXT NOT NULL,note TEXT NOT NULL,created INTEGER NOT NULL,language TEXT NOT NULL DEFAULT 'zh-Hans',
    UNIQUE(source COLLATE NOCASE,scope,language)
   );
   INSERT INTO terms(id,source,target,scope,note,created) SELECT * FROM terms_legacy;
   DROP TABLE terms_legacy;
 `)
    putPref('multilingual-v1', true)
  })
initMemory(db)
if (!getPref('initialized', false))
  transaction(() => {
    if (process.env.MANGABABEL_EMPTY !== '1') {
      const data = readFileSync(
        new URL(
          process.versions.electron ? '../build/ui/demo/night-mail.jpg' : '../assets/demo/night-mail.jpg',
          import.meta.url
        )
      )
      const demo = addBook({
        title: '夜邮',
        original: 'Night Mail',
        lang: 'en',
        chapter: '短篇',
        subtitle: '飞向灯塔',
        seriesKey: 'night-mail',
        author: 'MangaBabel',
      })
      const meta = rawBook(demo.id)
      write({ ...meta, total: 1, cover: '/demo/night-mail.jpg' })
      const lines = normalizeBlocks([
        { text: 'WE MISSED THE LAST FERRY.', zh: '我们没赶上末班渡轮。', box: [738, 50, 924, 128] },
        { text: 'NOW WHAT?', zh: '那怎么办？', box: [863, 360, 979, 410] },
        { text: 'GOOD THING WE HAVE WINGS.', zh: '幸好，咱们还有翅膀。', box: [29, 379, 170, 484] },
        { text: 'NIGHT MAIL, ON TIME.', zh: '夜邮，准时送达。', box: [49, 946, 403, 981] },
      ])
      db.prepare('INSERT INTO pages(book,idx,width,height,image,source) VALUES(?,1,1024,1536,?,?)').run(
        demo.id,
        data,
        'demo'
      )
      db.prepare(
        'INSERT INTO drafts(book,idx,target,blocks,engine,translatedAt,version) VALUES(?,1,?,?,?,?,1)'
      ).run(demo.id, defaultTarget, JSON.stringify(lines), '示例译文', Date.now())
    }
    putPref('initialized', true)
  })
transaction(() => {
  for (const { meta } of db.prepare('SELECT meta FROM books').all()) {
    const b = JSON.parse(meta)
    if (!b.seriesKey) {
      b.seriesKey = uid(b.feedUrl || b.seriesUrl || b.platform + ':' + b.title)
      write(b)
    }
    initialGlossary(b)
  }
})
