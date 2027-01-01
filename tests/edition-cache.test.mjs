import test from 'node:test'
import assert from 'node:assert/strict'
import { getEventListeners } from 'node:events'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import sharp from 'sharp'

const data = await fs.mkdtemp(path.join(os.tmpdir(), 'edition-test-'))
process.env.MANGABABEL_DATA = data
process.env.MANGABABEL_OFFLINE = '1'
process.env.MANGABABEL_EMPTY = '1'
const store = await import('../server/store.mjs')
const { createCollection, collectionRevision } = await import('../server/collection.mjs')
const root = path.join(data, 'editions')
const runtime = path.join(data, 'runtime')
const python = path.join(runtime, 'python/bin/python3.12')
const spool = path.join(root, collectionRevision, '.work')
const book = store.addBook({ title: '夜车' })
const img = await sharp({ create: { width: 280, height: 340, channels: 3, background: '#fff' } })
  .png()
  .toBuffer()
const page = await store.addImage(book.id, img, { idx: 1 })
store.saveBlocks(
  book.id,
  1,
  [{ text: 'Here!', zh: '这边！', box: [43, 62, 138, 367] }],
  '校订',
  page.version,
  'zh-Hans'
)
const saved = store.pageInfo(book.id, 1)
const render = (press, ctrl) => press.render(book.id, 1, saved.target, saved.version, ctrl?.signal)
const exists = async (file) =>
  fs.access(file).then(
    () => true,
    () => false
  )
test.before(async () => {
  await fs.mkdir(path.dirname(python), { recursive: true })
  await fs.writeFile(python, '', { mode: 0o700 })
  await fs.writeFile(path.join(runtime, 'worker.py'), '')
  await fs.mkdir(path.join(runtime, 'weights'))
  const weights = JSON.parse(await fs.readFile(new URL('../collection/assets.lock.json', import.meta.url)))
  for (const name of Object.keys(weights)) await fs.writeFile(path.join(runtime, 'weights', name), '')
})
test.after(async () => {
  store.db.close()
  await fs.rm(data, { recursive: true, force: true })
})

test('桌面基础版启动也清理旧版未完成图层，删除仅清除该书的成稿和特征', async () => {
  const old = path.join(root, 'a-0.8.1')
  const stale = path.join(old, '.work/page-ABC123')
  const kept = [
    path.join(old, '.work/page-memo'),
    path.join(old, '.work/features', 'd'.repeat(24)),
    path.join(root, 'other/.work/page-ABC123'),
  ]
  const own = [path.join(old, book.id), path.join(old, '.work/features', book.id)]
  for (const dir of [stale, ...kept, ...own]) await fs.mkdir(dir, { recursive: true })
  await fs.writeFile(path.join(stale, 'request.json'), '{}')
  const web = createCollection()
  await web.close()
  assert.equal(await exists(stale), true)
  const basic = createCollection({ desktop: true })
  assert.equal(basic.status.available, false)
  let inside
  await basic.purge(book.id, () => {
    inside = basic.purge(book.id)
  })
  await assert.rejects(inside, { status: 409 })
  await basic.close()
  for (const dir of [stale, ...own]) assert.equal(await exists(dir), false)
  for (const dir of kept) assert.equal(await exists(dir), true)
})

test('仅最后一位读者取消时丢弃截图，不读取图层或启动进程', { timeout: 6000 }, async (t) => {
  const entered = Promise.withResolvers(),
    finish = Promise.withResolvers()
  let captures = 0,
    reads = 0
  const plate = {
    close: () => finish.resolve(),
    async capture() {
      captures++
      entered.resolve()
      await finish.promise
      return {
        blocks: [],
        layers: {
          get A() {
            reads++
            return img
          },
        },
      }
    },
  }
  const press = createCollection({ runtime, code: runtime, plate })
  t.after(() => press.close())
  const a = new AbortController(),
    b = new AbortController()
  const first = render(press, a)
  await entered.promise
  const second = render(press, b)
  while (!getEventListeners(b.signal, 'abort').length) await delay(5)
  a.abort()
  await assert.rejects(first, { status: 499 })
  b.abort()
  await assert.rejects(second, { status: 499 })
  finish.resolve()
  for (let i = 0; i < 200 && (await fs.readdir(spool)).length; i++) await delay(10)
  assert.equal(captures, 1)
  assert.equal(reads, 0)
  assert.deepEqual(await fs.readdir(spool), [])
})

test(
  '共享任务保留到最后一个消费者退出，并能中止运行中的子进程',
  { skip: process.platform === 'win32', timeout: 8000 },
  async (t) => {
    await fs.writeFile(python, '#!/bin/sh\nread id\necho "$$" > started\nexec /bin/sleep 12\n')
    const entered = Promise.withResolvers(),
      finish = Promise.withResolvers()
    let captures = 0
    const plate = {
      close: () => finish.resolve(),
      async capture() {
        captures++
        entered.resolve()
        await finish.promise
        return { blocks: [], layers: { A: img, src: img, text: img, paper: img } }
      },
    }
    const press = createCollection({ runtime, code: runtime, plate })
    t.after(() => press.close())
    const a = new AbortController(),
      b = new AbortController()
    const first = render(press, a)
    await entered.promise
    const second = render(press, b)
    while (!getEventListeners(b.signal, 'abort').length) await delay(5)
    a.abort()
    await assert.rejects(first, { status: 499 })
    finish.resolve()
    const marker = path.join(spool, 'started')
    for (let i = 0; i < 200 && !(await exists(marker)); i++) await delay(10)
    assert.ok(await exists(marker))
    assert.equal(captures, 1)
    b.abort()
    await assert.rejects(second, { status: 499 })
    // Purge waits for the cancelled capture to release its private directory.
    await press.purge(book.id)
    assert.deepEqual(await fs.readdir(spool), ['started'])
    assert.deepEqual(store.pageInfo(book.id, 1), saved)
  }
)
