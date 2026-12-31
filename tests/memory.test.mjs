import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import {
  initMemory,
  buildStory,
  saveObservation,
  observePage,
  chooseMemory,
  memoryAt,
  forgetChangedEvidence,
} from '../server/memory.mjs'
import { reasons, verifyMeanings } from '../server/proof.mjs'
import { parseReply } from '../server/translate.mjs'

const cfg = { provider: 'custom', endpoint: 'http://localhost:9812/v1', target: 'zh-Hans' }
const one = { id: 'a', seriesKey: 'snow', platform: 'jump', chapter: '第 1 话', total: 3, lang: 'ja' }
const two = { ...one, id: 'b', chapter: '第２話' }
const lines = [
  {
    id: 'a1',
    text: '北村先輩、ちょっと！',
    zh: '北村前辈，等一下！',
    speaker: '田中',
    listener: '北村',
    address: '先輩',
    renderedAddress: '前辈',
    voice: '敬语',
    box: [1, 2, 340, 562],
  },
  {
    id: 'a2',
    text: '田中、どうした？',
    zh: '田中，怎么了？',
    speaker: '北村',
    listener: '田中',
    voice: '平语',
  },
]
const reply = {
  names: [
    ['北村', '北村'],
    ['田中', '田中'],
    ['幽霊', '幽灵'],
  ],
  scene: '在车站相遇。',
}
const setup = (t) => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec(
    'PRAGMA foreign_keys=ON; CREATE TABLE books (id TEXT PRIMARY KEY, meta TEXT); CREATE TABLE drafts(book TEXT,idx INTEGER,target TEXT,PRIMARY KEY(book,idx,target));'
  )
  initMemory(db)
  for (const b of [one, two]) db.prepare('INSERT INTO books VALUES(?,?)').run(b.id, JSON.stringify(b))
  const save = (book, idx, blocks = lines, content = reply) => {
    db.prepare('INSERT OR IGNORE INTO drafts VALUES(?,?,?)').run(book.id, idx, cfg.target)
    saveObservation(db, book, idx, cfg, { reply: content }, blocks, [])
  }
  return { db, save }
}
test('记忆只能使用同作、同平台、同语种、同服务的前文，顺序与导入时间无关', (t) => {
  const { db, save } = setup(t)
  save(two, 2, [{ text: '光子', zh: '小光' }], { names: [['光子', '小光']], scene: '结局' })
  save(one, 1)
  const get = (b = two, n = 1, c = cfg) => buildStory(db, b, n, c)
  assert.deepEqual(get(one, 1).used, [])
  assert.deepEqual(get().used, [])
  assert.deepEqual(get().hint.姓名, [])
  assert.deepEqual(get().hint.最近场景, [])
  assert.deepEqual(
    get(one, 2)
      .hint.姓名.map((p) => p[0])
      .sort(),
    ['北村', '田中']
  )
  for (const change of [{ seriesKey: 'sun' }, { platform: 'local' }, { lang: 'en' }, { chapter: '不明' }]) {
    assert.deepEqual(get({ ...two, ...change }).used, [])
  }
  for (const diff of [
    { target: 'fr' },
    { endpoint: 'http://localhost:9812/other' },
    { provider: 'deepseek' },
  ])
    assert.deepEqual(get(two, 1, { ...cfg, ...diff }).used, [])
  assert.deepEqual(get().hint.语气, [])
  assert.deepEqual(get().hint.称呼, [])
  save(one, 2)
  save(one, 3)
  assert.deepEqual(get().hint.最近场景, [reply.scene, reply.scene])
  assert.equal(get().hint.语气.length, 2)
  assert.deepEqual(get().hint.称呼, [['田中', '北村', '先輩', '前辈']])
  assert.ok(!JSON.stringify(get()).includes('结局'))
  assert.ok(JSON.stringify(get(two, 3)).includes('结局'))
})
test('证据须来自同一个翻译框，单页重复不能加权，关系冲突不能自动套用', (t) => {
  const { db, save } = setup(t)
  const fake = {
    ...lines[0],
    text: '連チャン',
    zh: '连着两天',
    address: '連チャン',
    listener: '連チャン',
    renderedAddress: '连着两天',
  }
  assert.ok(!observePage([fake], { reply }).events.some((e) => e.kind === 'address' || e.kind === 'name'))
  const conflicting = [{ source: '北村', target: '北村君' }]
  assert.ok(
    !observePage(lines, { reply }, conflicting).events.some((e) => e.source === '北村' && e.kind === 'name')
  )
  for (let i = 1; i <= 3; i++) save(one, i, [...lines, lines[0]])
  for (let i = 1; i <= 2; i++) save(two, i, [{ ...lines[0], speaker: '北村', listener: '田中' }])
  assert.equal(memoryAt(db, one, 3, cfg, true).items.find((e) => e.kind === 'address').count, 3)
  assert.deepEqual(buildStory(db, two, 3, cfg).hint.称呼, [])
})
test('确认、忽略、跨话撤销按页生效。手改撤回失效证据，删除原稿清理记忆', (t) => {
  const { db, save } = setup(t)
  save(one, 1)
  save(two, 1, lines, { names: [['田中', '田中']] })
  const ref = memoryAt(db, one, 1, cfg, true).items.find((e) => e.kind === 'name' && e.source === '田中').ref
  const current = (b, i) => buildStory(db, b, i, cfg).hint.姓名.find((a) => a[0] === '田中')?.[1]
  chooseMemory(db, one, 1, cfg, { ref, value: '小田' })
  assert.equal(current(two, 1), '小田')
  chooseMemory(db, two, 1, cfg, { ref, ignore: true })
  assert.equal(current(two, 2), undefined)
  chooseMemory(db, two, 1, cfg, { ref, reset: true })
  assert.equal(current(two, 2), '田中')
  assert.equal(current(one, 2), '小田')
  assert.throws(() => chooseMemory(db, two, 1, cfg, { ref: 'not-a-ref', ignore: true }))
  const edit = lines.map((b) => ({ ...b, box: null }))
  forgetChangedEvidence(db, one.id, 1, cfg.target, edit, lines)
  assert.equal(current(one, 2), '小田')
  edit[1].zh = '私人笔记'
  forgetChangedEvidence(db, one.id, 1, cfg.target, edit, lines)
  assert.equal(current(one, 2), undefined)
  assert.equal(memoryAt(db, one, 1, cfg, true).scene, '')
  assert.ok(!JSON.stringify(buildStory(db, two, 2, cfg)).includes('私人笔记'))
  db.exec('DELETE FROM drafts')
  for (const table of ['story_choices', 'story_pages'])
    assert.equal(db.prepare('SELECT count(*) n FROM ' + table).get().n, 0)
})
test('解析识图结果时角色信息独立保存，文本复核不接触图片、原文、框或编号', async () => {
  const story = {}
  const data = { ...reply, blocks: lines }
  const blocks = parseReply(JSON.stringify(data), story)
  assert.deepEqual(story.reply, reply)
  const options = { settings: cfg, terms: [], book: one }
  const text = { ...blocks[0], text: '残り１２本じゃない？', zh: '只剩下12支' }
  const page = [text, blocks[1]]
  let count = 0
  const result = await verifyMeanings(page, story, options, async (input) => {
    count++
    assert.deepEqual(input.content, [text.text])
    assert.equal(input.image, undefined)
    return [{ id: 'other', text: 'other', box: null, zh: '只剩12支了吧？' }]
  })
  assert.equal(count, 1)
  assert.deepEqual(result, [{ ...text, zh: '只剩12支了吧？' }, page[1]])
  assert.deepEqual(story.review.changes, [text.id])
  assert.deepEqual(await verifyMeanings(page, story, options, async () => [{ zh: '只剩13支了吧？' }]), page)
  assert.deepEqual(story.review.pending, [text.id])
  assert.deepEqual(
    await verifyMeanings(page, story, options, async () => {
      throw Error('offline')
    }),
    page
  )
  assert.equal(story.review.unavailable, true)
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(
    verifyMeanings(page, story, { ...options, signal: controller.signal }, async () => {
      throw Error('stop')
    }),
    /abort/i
  )
})
test('范围词、数值、全角数字、复合术语及画外拟声分开判定', () => {
  const why = (text, zh, terms = [], kind) => reasons({ text, zh, kind }, terms, 'zh-Hans')
  assert.ok(why('国内でも指折り', '国内屈指可数').includes('范围'))
  assert.deepEqual(why('最大１，０２４', '最大1024'), [])
  assert.ok(why('最大１６', '最大17').includes('数值'))
  assert.deepEqual(
    why('新　東京', '新东都', [
      { source: '東京', target: '东京' },
      { source: '新東京', target: '新东都' },
    ]),
    []
  )
  assert.deepEqual(why('カーン', 'カーン', [], 'effect'), [])
})

test('整话识图漏译时使用唯一一次纯文本补译，缺省不追加计费请求', async (t) => {
  const { mockProvider } = await import('./fake-provider.mjs')
  const { runModel } = await import('../server/translate.mjs')
  const sharp = (await import('sharp')).default
  const service = await mockProvider({
    translate: (_prompt, image) =>
      image
        ? [
            { text: '朝だ', zh: '', box: [40, 60, 300, 400] },
            { text: 'おい', zh: '喂！', box: [550, 600, 750, 900] },
          ]
        : [{ text: '朝だ', zh: '早上了！', box: [0, 0, 0, 0] }],
  })
  t.after(() => service.close())
  const image = await sharp({ create: { width: 360, height: 550, channels: 3, background: '#fff' } })
    .png()
    .toBuffer()
  const story = { hint: {} }
  const options = {
    book: one,
    image,
    settings: { ...cfg, model: 'deepseek-mock', endpoint: service.url },
    terms: [],
    story,
  }
  await assert.rejects(runModel(options), /遗漏/)
  assert.equal(service.calls.length, 1)
  const blocks = await runModel({ ...options, repairMissing: true })
  assert.deepEqual(
    blocks.map((b) => b.zh),
    ['早上了！', '喂！']
  )
  assert.deepEqual(story.review.checked, [blocks[0].id])
  assert.equal(service.calls.length, 3)
  assert.ok(!service.calls.at(-1).image)
  assert.doesNotMatch(service.calls.at(-1).prompt, /おい/)
  assert.match(service.calls[1].prompt, /"speaker":""/)
})

test('称呼的双方可调换，确认只向后生效，撤销后恢复弱证据限制', (t) => {
  const { db, save } = setup(t)
  save(one, 1)
  const ref = memoryAt(db, one, 1, cfg, true).items.find((m) => m.kind === 'address').ref
  chooseMemory(db, one, 1, cfg, { ref, reverse: true, value: '学长' })
  assert.deepEqual(buildStory(db, two, 1, cfg).hint.称呼, [['北村', '田中', '先輩', '学长']])
  chooseMemory(db, one, 1, cfg, { ref, reset: true })
  assert.deepEqual(buildStory(db, two, 1, cfg).hint.称呼, [])
})
