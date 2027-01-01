// Explicit integration test. No account, provider calls or real library.
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { _electron } from 'playwright-core'
import { root } from '../server/common.mjs'

test('本地修底按笔画连续性、暗边和成组文字判断，适应不同分辨率', () => {
  const exe = process.env.MANGABABEL_EXE
  const resources = exe ? path.resolve(path.dirname(exe), '../Resources') : root
  const runtime = exe ? path.join(resources, 'collection-runtime') : process.env.MANGABABEL_COLLECTION_RUNTIME
  assert.ok(runtime, '请指定本地渲染环境')
  execFileSync(
    path.join(runtime, 'python/bin/python3.12'),
    ['-IB', path.join(root, 'tests/collection_raster.py'), path.join(resources, 'collection')],
    { timeout: 30000, env: { PATH: '/usr/bin:/bin', LANG: 'en_US.UTF-8' } }
  )
})

test('原生收藏级渲染，奇数尺寸、并发复用、失效和图层损坏回退', { timeout: 160000 }, async (t) => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'collection-native-'))
  const env = {
    ...process.env,
    MANGABABEL_OFFLINE: '1',
    MANGABABEL_EMPTY: '1',
    MANGABABEL_DSH_BRIDGE: path.join(home, 'bridge.json'),
    MANGABABEL_HOME: home,
  }
  for (const k in env) if (/API_KEY|ELECTRON_RUN_AS_NODE|TOKEN|SECRET/.test(k)) delete env[k]
  const binary = env.MANGABABEL_EXE
  let app
  t.after(async () => {
    await app?.close()
    await fs.rm(home, { recursive: true, force: true })
  })
  app = await _electron.launch({
    cwd: root,
    env,
    ...(binary ? { executablePath: binary, args: [] } : { args: ['.'] }),
  })
  const win = await app.firstWindow()
  await win.locator('.brand').waitFor()
  const inputs = await win.evaluate(async () => {
    const api = async (p, v, method = 'POST') => {
      const bytes = v instanceof Blob
      const res = await fetch('/api/' + p, {
        method,
        headers: { 'X-MangaBabel': '1', ...(bytes ? {} : { 'Content-Type': 'application/json' }) },
        body: bytes ? v : JSON.stringify(v),
      })
      if (!res.ok) throw Error('HTTP ' + res.status + ' ' + p)
      return res.json()
    }
    const { settings, collection } = await fetch('/api/state').then((r) => r.json())
    if (!collection.available || !settings.collection)
      throw Error('请用带本地运行时的包，或设置 MANGABABEL_COLLECTION_RUNTIME')
    const book = await api('books', { title: '测试手稿' })
    const url = 'books/' + book.id + '/'
    const canvas = document.createElement('canvas')
    canvas.width = 621
    canvas.height = 899
    const c = canvas.getContext('2d')
    c.fillStyle = '#fff'
    c.fillRect(0, 0, 621, 899)
    c.strokeStyle = '#000'
    c.lineWidth = 4
    c.strokeRect(20, 25, 580, 850)
    c.beginPath()
    c.ellipse(280, 240, 124, 165, 0, 0, Math.PI * 2)
    c.stroke()
    c.fillStyle = '#111'
    c.font = '48px sans-serif'
    c.fillText('Hi!', 250, 251)
    const img = await new Promise((r) => canvas.toBlob(r))
    const { page } = await api(url + 'images', img)
    const blocks = [
      {
        text: 'Hi!',
        zh: '你好！',
        box: [370, 205, 550, 317],
        flow: 'horizontal',
        fixedFlow: true,
        kind: 'dialogue',
      },
    ]
    const { page: saved } = await api(
      url + 'pages/1',
      { blocks, version: page.version, target: page.target },
      'PUT'
    )
    const request = { target: saved.target, version: saved.version }
    const render = () => api(url + 'edition/1', request)
    const [a, b] = await Promise.all([render(), render()])
    const cached = await render()
    const size = async (src) => {
      const img = new Image()
      img.src = src
      await img.decode()
      return [img.naturalWidth, img.naturalHeight]
    }
    return {
      id: book.id,
      revision: collection.revision,
      a,
      b,
      cached,
      size: await size(a.src),
      bg: await size(a.background),
    }
  })
  const { a, b, cached, id, revision } = inputs
  assert.equal(a.src, b.src)
  assert.equal(a.src, cached.src)
  assert.ok(cached.cached)
  assert.equal(a.hotspots.length, 1)
  assert.deepEqual(inputs.size, [621, 899])
  assert.deepEqual(inputs.bg, [621, 899])
  const rootDir = path.join(home, 'library', 'editions', revision, id)
  const ready = path.join(rootDir, '1-zh-Hans', a.key, 'ready.json')
  const manifest = JSON.parse(await fs.readFile(ready, 'utf8'))
  delete manifest.hotspots
  await fs.writeFile(ready, JSON.stringify(manifest))
  const repaired = await win.evaluate(
    async ({ id, target, version }) => {
      const result = await fetch('/api/books/' + id + '/edition/1', {
        method: 'POST',
        headers: { 'X-MangaBabel': '1', 'Content-Type': 'application/json' },
        body: JSON.stringify({ target, version }),
      })
      return result.json()
    },
    { id, target: a.target, version: a.version }
  )
  assert.equal(repaired.cached, false)
  assert.deepEqual(repaired.hotspots, a.hotspots)
  assert.deepEqual(repaired.review, a.review)
  const open = () =>
    win.evaluate((id) => {
      location.hash = '#/read/' + id + '?p=1&mode=chinese'
    }, id)
  const image = win.locator('.paper .edition-image')
  // Import via the API bypassed the library screen's refresh handler.
  await win.reload()
  await win.locator('.brand').waitFor()
  await open()
  await image.waitFor({ timeout: 10000 })
  await image.evaluate((e) => e.decode())
  assert.equal(await image.getAttribute('src'), a.src)
  const button = (name) => win.getByRole('button', { name, exact: true })
  await button('收藏级 A').click()
  await image.evaluate((e) => e.decode())
  assert.equal(await image.getAttribute('src'), a.background)
  await win.keyboard.press('f')
  await button('退出专注阅读').waitFor()
  assert.equal(await image.getAttribute('src'), a.src)
  await button('退出专注阅读').click()
  // Simulate a same-length damaged background only. The page must fall back
  // to live lettering without mutating the draft or exposing a broken plate.
  const layer = path.join(rootDir, '1-zh-Hans', a.key, 'paper.png')
  const data = await fs.readFile(layer)
  data[data.length - 1] ^= 1
  await fs.writeFile(layer, data)
  await button('收藏级 A').click()
  await button('基础排字').waitFor()
  assert.equal(await image.count(), 0)
  assert.equal(await win.locator('.paper .ink-zh').count(), 1)
  const outcome = await win.evaluate(
    async ({ id, a }) => {
      const url = '/api/books/' + id
      const read = async () =>
        fetch(url + '/pages/1')
          .then((r) => r.json())
          .then((r) => r.page)
      const current = await read()
      const put = await fetch(url + '/pages/1', {
        method: 'PUT',
        headers: { 'X-MangaBabel': '1', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          version: current.version,
          target: current.target,
          blocks: [{ ...current.blocks[0], zh: '早安！', keepBase: true }],
        }),
      })
      const stale = await fetch(a.src)
      const updated = await read()
      const render = await fetch(url + '/edition/1', {
        method: 'POST',
        headers: { 'X-MangaBabel': '1', 'Content-Type': 'application/json' },
        body: JSON.stringify({ version: updated.version, target: updated.target }),
      }).then((r) => r.json())
      const removed = await fetch(url, { method: 'DELETE', headers: { 'X-MangaBabel': '1' } })
      return {
        saved: put.ok,
        before: current.blocks[0].zh,
        after: updated.blocks[0].zh,
        stale: stale.status,
        newKey: render.key,
        removed: removed.ok,
      }
    },
    { id, a }
  )
  assert.equal(outcome.before, '你好！')
  assert.equal(outcome.after, '早安！')
  assert.equal(outcome.stale, 409)
  assert.ok(outcome.saved && outcome.removed && outcome.newKey && outcome.newKey !== a.key)
  await assert.rejects(fs.access(rootDir), { code: 'ENOENT' })
})
