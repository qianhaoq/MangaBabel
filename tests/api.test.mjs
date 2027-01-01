import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'
import { startWorkspace } from './server-helper.mjs'
const status = (n) => (e) => e.status === n
const img = await sharp({ create: { width: 180, height: 260, channels: 3, background: '#f1f1f1' } })
  .png()
  .toBuffer()
async function isolated(t) {
  const s = await startWorkspace()
  t.after(() => s.close())
  return s.request
}

test('清理精修目录失败时保留漫画和译稿，修正权限或路径后可重新删除', async (t) => {
  const s = await startWorkspace()
  t.after(() => s.close())
  const book = await s.request('books', 'POST', { title: '清晨' })
  const url = 'books/' + book.id
  const { page } = await s.request(url + '/images', 'POST', img)
  const blocks = [{ text: 'quiet', zh: '安静', box: [50, 100, 230, 260] }]
  await s.request(url + '/pages/1', 'PUT', { version: page.version, target: page.target, blocks })
  const root = path.join(s.dir, 'editions')
  await fs.writeFile(root, 'not a directory')
  await assert.rejects(s.request(url, 'DELETE'), status(500))
  assert.equal((await s.request(url + '/translations')).pages[0].blocks[0].zh, '安静')
  await fs.unlink(root)
  await s.request(url, 'DELETE')
  assert.equal((await s.request('state')).books.length, 0)
})

test('书签去重、收藏夹迁移、阅读进度和译稿不会被重复导入覆盖', async (t) => {
  const api = await isolated(t)
  assert.equal((await api('state')).books.length, 0)
  const info = await api('inspect', 'POST', {
    url: 'https://mangaplus.shueisha.co.jp/viewer/1031311?utm_campaign=1',
  })
  const b = await api('books', 'POST', info)
  assert.equal(b.title, '神乐钵')
  await api('folders', 'PUT', { folders: ['待看'] })
  await api('books/' + b.id, 'PATCH', {
    title: '中文别名',
    folder: '待看',
    position: 4,
    opened: true,
    saved: false,
  })
  await api('folders', 'PUT', { folders: ['周末'], from: '待看', to: '周末' })
  const dup = await api('books', 'POST', info)
  assert.equal(dup.id, b.id)
  assert.equal(dup.folder, '周末')
  assert.equal(dup.position, 4)
  assert.equal(dup.title, '中文别名')
  assert.equal(dup.saved, true)
  assert.equal((await api('state')).books.length, 1)
  const link = await api('inspect', 'POST', { url: 'https://example.org/view/12?auth=secret' })
  assert.equal(link.kind, 'link')
  assert.equal(link.url, 'https://example.org/view/12')
  const saved = await api('books', 'POST', { ...link, title: '收藏站点' })
  await assert.rejects(api('books/' + saved.id + '/pages/1', 'POST', {}), status(422))
  const attach = await api('books/' + saved.id + '/images', 'POST', img)
  assert.equal(attach.book.available, 1)
  assert.equal((await api('books/' + saved.id + '/pages/1', 'POST', {})).page.height, 260)
})
test('只接受已导入的封面，换图不影响原页，离线无图时不生成替代封面', async (t) => {
  const api = await isolated(t)
  const { catalog } = await api('state')
  assert.equal(new Set(catalog.map((b) => b.seriesKey)).size, 14)
  await assert.rejects(api('publisher-cover/unknown'), status(404))
  await assert.rejects(api('publisher-cover/' + catalog[0].seriesKey), status(404))
  const b = await api('books', 'POST', { title: '图像测试', lang: 'ja' })
  assert.equal(b.cover, '')
  const key = 'books/' + b.id
  const { book } = await api(key + '/images', 'POST', img)
  const original = await api(key + '/images/1')
  const coverImage = await sharp({ create: { width: 265, height: 360, channels: 3, background: '#433f3a' } })
    .png()
    .toBuffer()
  const { cover } = await api('cover', 'POST', coverImage)
  assert.notEqual(cover, book.cover)
  await assert.rejects(api(key, 'PATCH', { cover: 'https://example.org/image.jpg' }), status(400))
  await assert.rejects(api('cover', 'POST', Buffer.from('invalid')), status(400))
  const updated = await api(key, 'PATCH', { cover })
  assert.equal(updated.coverSource, 'user')
  assert.equal((await api(key)).book.cover, cover)
  assert.equal((await sharp(await api(cover.slice(5))).metadata()).width, 265)
  assert.deepEqual(await api(key + '/images/1'), original)
})
test('导入、版本冲突、图像与译文导出、移除整话', async (t) => {
  const api = await isolated(t)
  const b = await api('books', 'POST', { title: '海上灯塔', chapter: '5', lang: 'ja' })
  const key = 'books/' + b.id
  assert.equal(b.chapter, '第 5 话')
  await assert.rejects(api(key + '/images', 'POST', Buffer.from('not an image')), status(400))
  const { page, book } = await api(key + '/images', 'POST', img)
  assert.equal(page.width, 180)
  await assert.rejects(api(key + '/images/1', 'POST', img), status(409))
  assert.ok((await api('cover/' + book.cover.split('/').at(-1))).length > 0)
  const blocks = [{ text: 'おはよう', zh: '早上好', box: [500, 180, 640, 445] }]
  const saved = await api(key + '/pages/1', 'PUT', { blocks, version: 1 })
  assert.equal(saved.page.version, 2)
  assert.equal(saved.book.translated, 1)
  await assert.rejects(api(key + '/pages/1', 'PUT', { blocks: [], version: 1 }), status(409))
  const result = await api(key + '/translations')
  assert.equal(result.pages[0].blocks[0].zh, '早上好')
  assert.equal((await api('backup')).books[0].pages[0].blocks[0].text, 'おはよう')
  const thumbnail = await api(key + '/thumbs/1')
  assert.ok((await sharp(thumbnail).metadata()).width <= 164)
  const bytes = await api(key + '/images/1')
  assert.equal((await sharp(bytes).metadata()).format, 'jpeg')
  await api(key, 'DELETE')
  await assert.rejects(api(key), status(404))
  await assert.rejects(api('cover/' + book.cover.split('/').at(-1)), status(404))
})
test('密钥运行期间有效，JSON 与可独立恢复的 SQLite 快照均不含密钥', async (t) => {
  const workspace = await startWorkspace()
  const { request: api, dir } = workspace
  t.after(() => workspace.close())
  await assert.rejects(api('settings', 'PUT', { provider: 'qwen' }), status(400))
  const apiKey = 'temporary-credential-test'
  const updated = await api('settings', 'PUT', { provider: 'qwen', apiKey })
  assert.equal(updated.providers.find((p) => p.id === 'qwen').temporary, true)
  const b = await api('books', 'POST', { title: '归途' })
  await api('books/' + b.id + '/images', 'POST', img)
  const source = '夜行列車'
  await api('terms', 'POST', { source, target: '夜行列车' })
  await api('terms', 'POST', { source, target: '夜行火车', scope: b.seriesKey })
  await assert.rejects(api('terms', 'POST', { source, target: '夜班火车' }), status(409))
  for (const route of ['state', 'backup']) assert.ok(!JSON.stringify(await api(route)).includes(apiKey))
  const snapshot = await api('snapshot')
  assert.ok(!snapshot.includes(Buffer.from(apiKey)))
  const file = path.join(dir, 'snapshot.sqlite')
  await fs.writeFile(file, snapshot)
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok')
    assert.equal(db.prepare('SELECT COUNT(*) n FROM terms').get().n, 2)
    assert.ok(db.prepare('SELECT length(image) bytes FROM pages').get().bytes > 10)
  } finally {
    db.close()
  }
  await workspace.close(false)
  const reboot = await startWorkspace({ dir })
  try {
    const state = await reboot.request('state')
    assert.equal(state.books[0].available, 1)
    assert.equal(state.providers.find((p) => p.id === 'qwen').ready, false)
    await assert.rejects(
      reboot.request('books/' + b.id + '/translate', 'POST', { mode: 'chapter' }),
      status(400)
    )
  } finally {
    await reboot.close(false)
  }
})
test('只接受工作台同源写入和安全的输入类型', async (t) => {
  const api = await isolated(t)
  await assert.rejects(
    api('books', 'POST', { title: 'test' }, { Origin: 'https://example.org' }),
    status(403)
  )
  await assert.rejects(api('state', 'GET', undefined, { 'sec-fetch-site': 'cross-site' }), status(403))
  await assert.rejects(api('books', 'POST', { title: 'test' }, { 'X-MangaBabel': '' }), status(403))
  await assert.rejects(api('books', 'POST', { url: 'javascript:alert(1)', title: 'test' }), status(400))
  await assert.rejects(api('books', 'POST', { title: '   ' }), status(400))
  await assert.rejects(api('folders', 'PUT', { folders: [''] }), status(400))
  await assert.rejects(api('settings', 'PUT', { provider: 'local', model: 'any/cloud' }), status(400))
  await assert.rejects(api('text', 'POST', { content: [] }), status(400))
  await assert.rejects(api('text', 'POST', { content: Array(42).fill('x') }), status(400))
})
test('任务失败可查看和清除，不把未导入的页面标成已译', async (t) => {
  const api = await isolated(t)
  const b = await api('books', 'POST', { title: '未上传' })
  const key = 'books/' + b.id + '/translate'
  await assert.rejects(api(key, 'POST', { mode: 'region', box: [1, 1, 1, 1] }), status(400))
  const j = await api(key, 'POST', { mode: 'chapter', page: 1 })
  assert.equal(j.status, 'queued')
  for (let i = 0; i < 50; i++) {
    const { jobs } = await api('jobs')
    if (jobs[0]?.status === 'failed') break
    await new Promise((r) => setTimeout(r, 20))
  }
  const { jobs, books } = await api('jobs')
  assert.equal(jobs[0].status, 'failed')
  assert.match(jobs[0].error, /图片|原图/)
  assert.equal(books[0].translated, 0)
  await api('jobs', 'DELETE')
  assert.equal((await api('jobs')).jobs.length, 0)
})

test('作品译名仅在首次收藏时加入简中词表，不覆盖个人译名，也不影响其他语言', async (t) => {
  const api = await isolated(t)
  const info = await api('inspect', 'POST', { url: 'https://mangaplus.shueisha.co.jp/viewer/1000486' })
  const b = await api('books', 'POST', info)
  const { terms } = await api('state')
  const name = terms.find((x) => x.source === 'Makino')
  assert.equal(name.scope, b.seriesKey)
  assert.equal(name.target, '玛琪诺')
  assert.ok(terms.every((t) => t.scope === b.seriesKey && t.language === 'zh-Hans'))
  await api('terms', 'POST', { ...name, target: '个人译名' })
  await api('books', 'POST', info)
  const result = (await api('state')).terms
  assert.equal(result.length, terms.length)
  assert.equal(result.find((t) => t.id === name.id).target, '个人译名')
  await api('target', 'PUT', { target: 'fr' })
  assert.equal((await api('state')).terms.length, 0)
})
