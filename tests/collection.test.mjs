import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { paperDefaults } from '../src/printSurface.ts'
import { setImmediate as tick } from 'node:timers/promises'
import { equivalentPause, graphicNotes, noteOverlaps, notePlacement, typeset } from '../src/lettering.ts'

function scene(width = 480, height = 640, tone = 238) {
  const data = new Uint8ClampedArray(width * height * 4).fill(tone)
  const rect = (x, y, w, h, value) => {
    for (let r = y; r < y + h; r++) data.fill(value, 4 * (width * r + x), 4 * (width * r + x + w))
  }
  return { width, height, data, rect }
}
test('仅给闭合小气泡或同一纸面内平行斜标临时定位，保留开放声效和手动选择', () => {
  const img = scene(500, 640, 70)
  const sound = {
    id: 'sound',
    text: 'ガタ',
    zh: '咯噔',
    kind: 'effect',
    flow: 'vertical',
    lines: 1,
    box: [402, 302, 470, 420],
  }
  const sign = {
    id: 'sign',
    text: 'attention',
    zh: '注意',
    kind: 'display',
    flow: 'horizontal',
    box: [215, 610, 413, 665],
    angle: -12,
  }
  const row = { ...sign, id: 'row', box: [220, 687, 430, 749], angle: -10 }
  img.rect(192, 181, 55, 98, 250)
  img.rect(215, 208, 7, 39, 19)
  img.rect(90, 370, 145, 120, 248)
  img.rect(112, 401, 70, 10, 5)
  img.rect(121, 451, 64, 9, 5)
  const hints = paperDefaults([sound, sign, row], img)
  assert.deepEqual(
    hints.map((b) => b.fixedBox),
    [true, true, true]
  )
  assert.equal(sound.fixedBox, undefined)
  assert.equal(paperDefaults([sign], img)[0], sign)
  img.rect(90, 431, 145, 4, 0)
  assert.equal(paperDefaults([row, sign], img)[0], row)
  const lock = { ...sound, keepBase: true }
  assert.equal(paperDefaults([lock], img)[0], lock)
  img.rect(0, 210, 193, 28, 250)
  assert.equal(paperDefaults([sound], img)[0], sound)
})

test('页面边角的单向黑线也能阻止旁注飘出页边', () => {
  const image = scene(500, 640, 170)
  image.rect(448, 322, 5, 214, 0)
  image.rect(453, 322, 47, 214, 255)
  const risk = notePlacement(image, true)
  const src = [762, 513, 836, 581]
  assert.ok(risk(src, [911, 502, 975, 543]) > 150)
  assert.ok(risk(src, [633, 502, 708, 543]) < 50)
})

test('收藏级旁注避开画格、黑白分隔带和别人的气泡', () => {
  const image = scene(500, 600, 160)
  image.rect(0, 193, 500, 8, 10)
  image.rect(0, 201, 500, 24, 255)
  image.rect(0, 225, 500, 9, 10)
  image.rect(183, 273, 138, 151, 255)
  const b = { box: [410, 490, 540, 638], zh: '说话', text: 'Speech', kind: 'dialogue' }
  const cost = notePlacement(image, true, [b])
  const src = [300, 389, 330, 400]
  assert.ok(cost(src, [240, 326, 270, 360]) > 600)
  assert.ok(cost([100, 339, 125, 362], [240, 345, 270, 364]) > 600)
  assert.ok(cost(src, [383, 520, 412, 549]) > 400)
  assert.ok(cost(src, [240, 502, 270, 532]) < 50)
})

test('保留基础排字也保留原旁注位置，不让其他声效占用', () => {
  const image = scene(560, 840, 156)
  const mark = {
    id: 'locked',
    text: 'sound',
    zh: '声音',
    kind: 'display',
    box: [400, 450, 550, 560],
    flow: 'vertical',
    keepBase: true,
  }
  const basic = graphicNotes([mark], 'zh-Hans', 1.5, notePlacement(image))
  const free = { ...mark, id: 'next', keepBase: false }
  const results = graphicNotes(
    [free, mark],
    'zh-Hans',
    1.5,
    notePlacement(image, true, [free, mark]),
    true,
    basic
  )
  assert.deepEqual(results.get(mark.id), basic.get(mark.id))
  assert.notDeepEqual(results.get(free.id), basic.get(mark.id))
})

test('即使需要跨过粗分格，旁注也不能挡住人工保护的对白', () => {
  const image = scene(500, 600, 160)
  for (const x of [195, 245]) image.rect(x, 0, 4, 600, 0)
  for (const y of [282, 318]) image.rect(0, y, 500, 4, 0)
  const sound = {
    id: 'free',
    text: 'B',
    zh: '嘭',
    kind: 'effect',
    box: [450, 480, 485, 520],
    flow: 'vertical',
    lines: 1,
  }
  for (const flags of [
    { keepBase: true, solid: true },
    { fixedBox: true },
    { fixedFill: true, solid: true },
  ]) {
    const line = {
      id: 'locked',
      text: 'A',
      zh: '答',
      kind: 'dialogue',
      box: [402, 485, 442, 515],
      flow: 'vertical',
      ...flags,
    }
    const blocks = [sound, line]
    const base = graphicNotes(blocks, 'zh-Hans', 1.2, notePlacement(image, false, blocks))
    const notes = graphicNotes(blocks, 'zh-Hans', 1.2, notePlacement(image, true, blocks), true, base)
    const [x, y, r, d] = notes.get(sound.id)
    assert.ok(r <= 402 || x >= 442 || d <= 485 || y >= 515)
  }
})

test('斜排字幕按实际旋转避让，无安全位置时不把旁注塞回原画', () => {
  const image = scene(500, 600, 160)
  for (const x of [195, 245]) image.rect(x, 0, 4, 600, 0)
  for (const y of [282, 318]) image.rect(0, y, 500, 4, 0)
  const free = {
    id: 'free',
    text: 'B',
    zh: '嘭',
    kind: 'effect',
    box: [450, 502, 485, 542],
    flow: 'vertical',
    lines: 1,
  }
  const fixed = {
    id: 'locked',
    text: 'A',
    zh: '这是有明确位置的人工锁定斜排字幕',
    kind: 'caption',
    box: [350, 430, 770, 470],
    angle: -30,
    flow: 'horizontal',
    fixedBox: true,
    solid: true,
    fixedFill: true,
  }
  const blocks = [free, fixed]
  const original = graphicNotes(blocks, 'zh-Hans', 1.2, notePlacement(image, false, blocks))
  const notes = graphicNotes(blocks, 'zh-Hans', 1.2, notePlacement(image, true, blocks), true, original)
  assert.ok(noteOverlaps([412.8, 502, 444, 528], fixed.box, -30, 1.2))
  assert.ok(!noteOverlaps([412.8, 502, 444, 528], fixed.box, 0, 1.2))
  assert.ok(notes.has('free'))
  assert.ok(!noteOverlaps(notes.get('free'), fixed.box, -30, 1.2))
  const surround = [
    [390, 410, 449, 590],
    [486, 410, 550, 590],
    [450, 410, 485, 479],
    [450, 521, 485, 590],
  ]
  const full = [
    { ...free, box: [450, 480, 485, 520] },
    ...surround.map((box, i) => ({ ...fixed, id: String(i), angle: 0, box })),
  ]
  const unsafe = graphicNotes(full, 'zh-Hans', 1.2, () => 170, true, graphicNotes(full, 'zh-Hans', 1.2))
  assert.ok(!unsafe.has('free'))
  assert.ok(unsafe.unplaced.has('free'))
})

test('手动框中的长停顿须有原画笔触，空框按指定方向重排', () => {
  const b = { text: '――…', zh: '——……', box: [300, 100, 400, 900], flow: 'vertical', fixedBox: true }
  for (const tone of [0, 255]) {
    const img = scene(300, 350, tone)
    assert.ok(!equivalentPause(b, img))
    img.rect(100, 49, 8, 148, 255 - tone)
    assert.ok(!equivalentPause(b, img))
    for (const y of [217, 251, 285]) img.rect(100, y, 8, 8, 255 - tone)
    assert.ok(equivalentPause(b, img))
    assert.ok(!equivalentPause({ ...b, box: [100, 100, 200, 900] }, img))
    assert.ok(!equivalentPause({ ...b, fixedFlow: true }, img))
    assert.ok(!equivalentPause({ ...b, solid: true }, img))
  }
  assert.ok(typeset(b, 'zh-Hans', b.box, 1.2, undefined, true).vertical)
})

test('短数词连读；停顿保留限定等义符号，不略去字词或人工指定排法', () => {
  const b = { zh: '二、三……', text: '2・3のー…', box: [420, 200, 532, 306], flow: 'vertical', lines: 2 }
  const type = typeset(b, 'zh-Hans', b.box, 1.46, undefined, true)
  assert.deepEqual(type.lines, [b.zh])
  assert.ok(type.size > 20)
  const pause = { text: '――…', zh: '——……' }
  assert.ok(equivalentPause(pause))
  for (const extra of [
    { text: '不要……' },
    { zh: '——' },
    { fixedFlow: true },
    { fixedBox: true },
    { keepBase: true },
    { solid: true },
  ])
    assert.equal(equivalentPause({ ...pause, ...extra }), false)
})
test('离线整话只消费已存中文稿；空白、未处理、失败和取消各自独立', { timeout: 15000 }, async (t) => {
  const data = await mkdtemp(path.join(os.tmpdir(), 'manga-press-'))
  process.env.MANGABABEL_DATA = data
  process.env.MANGABABEL_OFFLINE = '1'
  process.env.MANGABABEL_DSH_BRIDGE = path.join(data, 'bridge.json')
  process.env.MANGABABEL_EMPTY = '1'
  const store = await import('../server/store.mjs')
  const { createCollection, printable } = await import('../server/collection.mjs')
  const jobs = await import('../server/jobs.mjs')
  t.after(async () => {
    await jobs.stopJobs()
    store.db.close()
    await rm(data, { recursive: true, force: true })
  })
  const disabled = createCollection()
  assert.equal(disabled.status.available, false)
  const cfg = store.settings()
  assert.equal(cfg.collection, true)
  store.savePreferences({ ...cfg, collection: false })
  assert.equal(store.settings().collection, false)
  store.savePreferences({ ...cfg, collection: true })
  const b = store.addBook({ title: '夜车' })
  const raw = await sharp({ create: { width: 320, height: 456, channels: 3, background: '#fff' } })
    .png()
    .toBuffer()
  const lines = [
    { text: 'Stop!', zh: '停下！', box: [678, 35, 933, 286], keepBase: true, solid: true, fixedFill: true },
  ]
  for (let i = 1; i <= 4; i++) {
    const p = await store.addImage(b.id, raw, { idx: i })
    if (i !== 4) store.saveBlocks(b.id, i, i === 2 ? [] : lines, '校订', p.version, 'zh-Hans')
  }
  const original = store.pageInfo(b.id, 1)
  assert.equal(original.blocks[0].keepBase, true)
  assert.equal(original.blocks[0].fixedFill, true)
  assert.ok(printable(original))
  assert.ok(!printable({ ...original, target: 'en' }))
  assert.ok(!printable(store.pageInfo(b.id, 2)))
  assert.ok(!printable(store.pageInfo(b.id, 4)))
  assert.throws(() => jobs.enqueue(b.id, { mode: 'edition' }), /请先启用/)
  const wait = async (job) => {
    while (['queued', 'running'].includes(job.status)) await tick()
  }
  let calls = []
  t.mock.method(globalThis, 'fetch', async () => {
    throw Error('精修不应发出网络请求')
  })
  jobs.useCollection({
    status: { available: true },
    render: async (id, idx, target, version) => {
      calls.push(idx)
      if (idx === 3) throw Error('故障注入')
      assert.equal(id, b.id)
      assert.equal(target, 'zh-Hans')
      assert.equal(version, original.version)
      return { count: 1, review: [1], unboxed: [[1, 2, 4, 5]] }
    },
  })
  const run = jobs.enqueue(b.id, { mode: 'edition' })
  assert.throws(() => jobs.enqueue(b.id, { mode: 'edition' }), /队列中/)
  await wait(run)
  assert.equal(run.status, 'completed')
  assert.deepEqual(calls, [1, 3])
  assert.deepEqual([run.total, run.done, run.preserved, run.rendered, run.retouched], [3, 3, 1, 1, 1])
  assert.deepEqual(run.fallbackPages, [3])
  assert.deepEqual(run.inspectPages, [1])
  assert.deepEqual(store.pageInfo(b.id, 1), original)
  assert.equal(globalThis.fetch.mock.callCount(), 0)
  const cancelled = jobs.enqueue(b.id, { mode: 'edition' })
  jobs.cancel(cancelled.id)
  await wait(cancelled)
  assert.equal(cancelled.status, 'cancelled')
  assert.deepEqual(calls, [1, 3])
  // A newly translated page should enter the press with the saved version.
  const reply = { text: 'Come on!', zh: '快来！', box: [120, 73, 411, 326] }
  globalThis.fetch.mock.mockImplementation(async (url) => {
    if (url.endsWith('/tags'))
      return Response.json({ models: [{ name: 'qwen4:latest', capabilities: ['vision'] }] })
    return Response.json({ message: { content: JSON.stringify({ blocks: [reply] }) } })
  })
  let snapshot
  jobs.useCollection({
    status: { available: true },
    render: async (id, idx, target, version) => {
      snapshot = { id, idx, target, version }
      return { count: 0, review: [] }
    },
  })
  const fresh = jobs.enqueue(
    b.id,
    { mode: 'page', page: 4 },
    { ...cfg, provider: 'local', review: false, model: 'qwen4' }
  )
  await wait(fresh)
  assert.equal(fresh.status, 'completed', fresh.error)
  assert.equal(fresh.rendered, 1)
  const saved = store.pageInfo(b.id, 4)
  assert.equal(saved.blocks[0].zh, reply.zh)
  assert.deepEqual(snapshot, { id: b.id, idx: 4, target: 'zh-Hans', version: saved.version })
})
