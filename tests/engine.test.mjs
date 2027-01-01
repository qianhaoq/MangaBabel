import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { chapterName, sourceInfo } from '../server/common.mjs'
import { distinctCaptions, readingOrder, refineLayout } from '../server/geometry.mjs'
import {
  config,
  engineChoices,
  normalizeBlocks,
  parseReply,
  providers,
  runModel,
  setKey,
} from '../server/translate.mjs'

test('来源识别去重，仅章节和作品页交给官方阅读器', () => {
  const known = sourceInfo('https://mangaplus.shueisha.co.jp/viewer/1031311')
  assert.equal(known.id, '9c997b9f88aeed5886033a4c')
  assert.deepEqual(sourceInfo(known.url + '/?source=mobile#start'), known)
  assert.equal(sourceInfo('https://mangaplus.shueisha.co.jp/titles/100274').kind, 'series')
  const jp = sourceInfo('https://www.shonenjumpplus.com/episode/10834108156648240735?from=share')
  assert.equal(jp.lang, 'ja')
  assert.equal(jp.url, 'https://shonenjumpplus.com/episode/10834108156648240735')
  assert.equal(
    sourceInfo('https://example.org/episode/1?show=1&token=hidden#page2').url,
    'https://example.org/episode/1?show=1'
  )
  assert.equal(sourceInfo('https://shonenjumpplus.com.example.org/episode/123').kind, 'link')
  assert.throws(() => sourceInfo('file:///tmp/not-a-manga'), /http/)
  assert.throws(() => sourceInfo('https://user:pass@example.org/'), /http/)
  assert.equal(chapterName(' #0143 '), '第 143 话')
  assert.equal(chapterName('[第4.5話]'), '第 4.5 话')
})
test('对白归一化支持小数坐标、清除无效格式并保留手动文本', () => {
  const a = normalizeBlocks([
    { text: ' A ', zh: '  甲 ', box: [0.2, 0.1, 0.4, 0.8], bg: 'url(bad)' },
    { text: '  ', zh: ' ' },
    { zh: '移', box: [800, 100, 200, 400], vertical: true },
  ])
  assert.equal(a.length, 2)
  assert.equal(a[0].bg, '#ffffff')
  assert.deepEqual(a[0].box, [200, 100, 400, 800])
  assert.equal(a[1].box, null)
  assert.equal(a[1].vertical, true)
  assert.equal(parseReply('<think>context</think>\n{"blocks":[{"text":"Hi","zh":"你好"}]}')[0].zh, '你好')
  assert.throws(() => parseReply('{"blocks":['), /不完整/)
  assert.throws(() => config({ provider: 'local', model: 'unsafe:CLOUD' }), /本地模型/)
  assert.throws(() => config({ provider: '__proto__' }))
})
test('按漫画分镜排序，日文竖排适应有色气泡', async () => {
  const parts = [
    { text: 'left', box: [200, 100, 320, 280] },
    { text: 'below', box: [500, 650, 580, 780] },
    { text: 'right', box: [720, 120, 780, 290] },
  ]
  assert.deepEqual(
    readingOrder(parts).map((b) => b.text),
    ['right', 'left', 'below']
  )
  const patch = await sharp({ create: { width: 62, height: 190, channels: 3, background: '#fff1db' } })
    .png()
    .toBuffer()
  const picture = await sharp({ create: { width: 480, height: 600, channels: 3, background: '#121212' } })
    .composite([{ input: patch, left: 300, top: 110 }])
    .png()
    .toBuffer()
  const result = await refineLayout(picture, [{ text: '明日', zh: '明天', box: [649, 220, 736, 435] }], 'ja')
  assert.equal(result[0].vertical, true)
  assert.equal(result[0].bg, '#fff1db')
  assert.ok(result[0].box[0] < 649 && result[0].box[2] > 736)
})
test('云端五个端点用模拟响应校验，不外发真实数据或密钥', async (t) => {
  const key = 'only-a-test-token'
  const book = { lang: 'ja', title: '测试' }
  const image = await sharp({ create: { width: 130, height: 170, channels: 3, background: '#fff' } })
    .jpeg()
    .toBuffer()
  let calls = 0,
    current
  t.mock.method(globalThis, 'fetch', async (dest, init) => {
    calls++
    assert.equal(dest, providers[current].endpoint)
    assert.equal(init.headers.Authorization, 'Bearer ' + key)
    assert.equal(init.redirect, 'error')
    const body = JSON.parse(init.body)
    assert.equal(body.model, providers[current].model)
    assert.ok(!init.body.includes(key))
    assert.equal(body.messages[0].content[0].type, 'image_url')
    assert.match(body.messages[0].content[0].image_url.url, /^data:image\/jpeg;base64,/)
    assert.match(body.messages[0].content[1].text, /测试/)
    if (['qwen', 'intl'].includes(current)) assert.equal(body.enable_thinking, false)
    if (current === 'deepseek') {
      assert.equal(body.model, 'deepseek-flash')
      assert.deepEqual(body.thinking, { type: 'disabled' })
      assert.equal(body.response_format.type, 'json_object')
    }
    return Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({ blocks: [{ text: '待って', zh: '等一下！', box: [0, 0, 0, 0] }] }),
          },
        },
      ],
    })
  })
  for (current of ['deepseek', 'qwen', 'intl', 'openrouter', 'openai']) {
    setKey(current, key)
    try {
      assert.ok(!JSON.stringify(engineChoices()).includes(key))
      const lines = await runModel({
        settings: { provider: current },
        book,
        image,
        selection: [100, 100, 500, 800],
      })
      assert.equal(lines[0].zh, '等一下！')
      assert.deepEqual(lines[0].box, [100, 100, 500, 800])
    } finally {
      setKey(current, '')
    }
  }
  assert.equal(calls, 5)
})
test('连接失败时不回显第三方错误正文或敏感信息', async (t) => {
  setKey('qwen', 'throwaway-value')
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ error: { message: 'throwaway-value' } }, { status: 401 })
  )
  try {
    await assert.rejects(
      runModel({ settings: { provider: 'qwen' }, book: { lang: 'en' }, content: ['Railway'] }),
      (e) => e.status === 502 && !e.message.includes('throwaway-value')
    )
  } finally {
    setKey('qwen', '')
  }
})
test('本机视觉模型仅向回环地址请求，文本逐条保留原句', async (t) => {
  let requests = 0
  t.mock.method(globalThis, 'fetch', async (url, params) => {
    assert.equal(new URL(url).host, '127.0.0.1:11434')
    assert.equal(params.redirect, 'error')
    if (url.endsWith('/tags'))
      return Response.json({ models: [{ name: 'qwen4:latest', capabilities: ['vision'] }] })
    requests++
    assert.equal(JSON.parse(params.body).model, 'qwen4')
    return Response.json({
      message: { content: '{"blocks":[{"text":"irrelevant","zh":"早上好","box":[0,0,0,0]}]}' },
    })
  })
  const r = await runModel({ book: { lang: 'en' }, settings: config({}), content: ['Morning!'] })
  assert.equal(r[0].text, 'Morning!')
  assert.equal(r[0].zh, '早上好')
  assert.equal(r[0].box, null)
  assert.equal(requests, 1)
})
test('独立复核可修正相近的假名，拒绝错位串行或大段缺字', async () => {
  const { reconcileText, focusSheet } = await import('../server/detail.mjs')
  assert.equal(reconcileText('あしたのちず', 'あしたのちづ'), 'あしたのちづ')
  assert.equal(reconcileText('あなたがくれた時計', '右上の残り文字'), 'あなたがくれた時計')
  assert.equal(reconcileText('風の向こうへ', ''), '風の向こうへ')
  const following = { text: '月も星も', crop: '月も星も', before: false }
  assert.equal(reconcileText('雲も空も月も星も', '雲も空も', [following]), '雲も空も')
  assert.equal(
    reconcileText('雲も空も月も星も', '雲も空も', [{ ...following, before: true }]),
    '雲も空も月も星も'
  )
  assert.equal(
    reconcileText('雲も空も月も星も', '雲も空も', [{ ...following, crop: '月の下' }]),
    '雲も空も月も星も'
  )
  const page = await sharp({ create: { width: 720, height: 900, channels: 3, background: '#ffffff' } })
    .jpeg()
    .toBuffer()
  const sheet = await focusSheet(page, [{ box: [600, 100, 780, 300] }, { box: [180, 100, 250, 220] }])
  const meta = await sharp(sheet).metadata()
  assert.equal(meta.width, 680)
  assert.equal(meta.height, 400)
})

const panel = await sharp({ create: { width: 300, height: 400, channels: 3, background: '#fff' } })
  .png()
  .toBuffer()
const plusBook = { platform: 'plus', lang: 'en' }
const offline = { provider: 'local', model: 'qwen4', target: 'zh-Hans', review: true }
function localReply(t, reply) {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (url.endsWith('/tags'))
      return Response.json({ models: [{ name: 'qwen4:latest', capabilities: ['vision'] }] })
    const payload = JSON.parse(init.body)
    const type = payload.format.properties.lines
      ? 'review'
      : payload.messages[0].images?.length
        ? 'image'
        : 'text'
    calls.push(type)
    const content = reply(type, payload)
    return Response.json({ message: { content: JSON.stringify(content) } })
  })
  return calls
}

test('本机只补译缺失的句子，按编号还原校对顺序，并排除页边阅读提示', async (t) => {
  const calls = localReply(t, (type, payload) => {
    if (type === 'image')
      return {
        blocks: [
          {
            text: 'FIRST',
            zh: '第一句',
            box: [670, 240, 820, 360],
            fixedBox: true,
            keepBase: true,
            allowRegroup: true,
          },
          { text: 'SECOND', zh: '', box: [120, 240, 280, 360] },
          { text: 'Read this way →', zh: '从这边看', box: [14, 22, 106, 54] },
        ],
      }
    if (type === 'text') {
      assert.match(payload.messages[0].content, /\["SECOND"\]/)
      return { blocks: [{ text: 'SECOND', zh: '第二句', box: [0, 0, 0, 0] }] }
    }
    return {
      lines: [
        { id: 2, zh: '第二句。' },
        { id: 1, zh: '第一句！' },
      ],
    }
  })
  const result = await runModel({ book: plusBook, settings: offline, image: panel })
  assert.ok(result.every((b) => !b.keepBase && !b.allowRegroup))
  assert.deepEqual(
    result.map((r) => [r.text, r.zh, r.fixedBox]),
    [
      ['FIRST', '第一句！', undefined],
      ['SECOND', '第二句。', undefined],
    ]
  )
  assert.deepEqual(calls, ['image', 'text', 'review'])
})

test('校对结果缺项、错号或重复时完整保留初译，不把词表中的译名移到另一格', async (t) => {
  const blocks = [
    { text: 'Hi, Sam!', zh: '山姆，你好！', box: [670, 250, 810, 390] },
    { text: 'Hi!', zh: '嗨！', box: [125, 260, 280, 390] },
  ]
  const one = { id: 1, zh: '早！' },
    two = { id: 2, zh: '早啊！' }
  let lines
  const calls = localReply(t, (type) => (type === 'review' ? { lines } : { blocks }))
  for (lines of [
    [one],
    [one, one],
    [one, { ...two, id: 3 }],
    [one, { ...two, id: '2' }],
    [one, { ...two, zh: '山姆，早！' }],
  ]) {
    const out = await runModel({
      book: plusBook,
      settings: offline,
      image: panel,
      terms: [{ source: 'Sam', target: '山姆' }],
    })
    assert.deepEqual(
      out.map((b) => b.zh),
      blocks.map((b) => b.zh)
    )
  }
  assert.equal(calls.filter((k) => k === 'review').length, 5)
})

test('同样的阅读提示在画格内或手选区域保留，手选位置不会被模型改动', async (t) => {
  const line = { text: 'READ THIS WAY', zh: '看这边', box: [18, 27, 104, 62] }
  localReply(t, () => ({ blocks: [line] }))
  const run = (selection) =>
    runModel({ book: plusBook, settings: { ...offline, review: false }, image: panel, selection })
  const box = [6, 11, 190, 115]
  const [selected] = await run(box)
  assert.equal(selected.fixedBox, true)
  assert.deepEqual(selected.box, box)
  assert.deepEqual(await run(), [])
  line.box = [861, 31, 929, 67]
  assert.deepEqual(await run(), [])
  line.box = [403, 31, 498, 67]
  assert.equal((await run())[0].text, line.text)
  line.box = [140, 255, 280, 368]
  assert.equal((await run())[0].text, line.text)
})

test('中文润色不会新夹入普通英文单词，保留缩写、指定拼写和其他目标语言', async (t) => {
  const blocks = [
    { text: 'One ticket', zh: '一张票', box: [760, 205, 888, 333] },
    { text: 'My GPS', zh: '导航', box: [420, 223, 546, 326] },
    { text: 'Hi Rui!', zh: '你好！', box: [54, 221, 183, 301] },
  ]
  const sentences = ['一张 ticket。', '我的 GPS。', '嗨，Rui！']
  localReply(t, (type) =>
    type === 'review' ? { lines: sentences.map((zh, i) => ({ id: i + 1, zh })) } : { blocks }
  )
  const run = async (target) =>
    (
      await runModel({
        book: plusBook,
        image: panel,
        settings: { ...offline, target },
        terms: [{ source: 'Rui', target: 'Rui' }],
      })
    ).map((b) => b.zh)
  assert.deepEqual(await run('zh-Hans'), [blocks[0].zh, ...sentences.slice(1)])
  sentences.splice(0, 3, 'Un billet.', 'Mon GPS.', 'Salut, Rui !')
  assert.deepEqual(await run('fr'), sentences)
})

test('云端识图漏译时报告错误，不自动产生第二次计费请求', async (t) => {
  let count = 0
  t.mock.method(globalThis, 'fetch', async () => {
    count++
    return Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({ blocks: [{ text: 'WAIT', zh: '', box: [250, 270, 325, 363] }] }),
          },
        },
      ],
    })
  })
  await assert.rejects(
    runModel({ book: plusBook, settings: { provider: 'qwen' }, apiKey: 'test-only', image: panel }),
    /遗漏了部分译文/
  )
  assert.equal(count, 1)
})

test('只移除同一位置的重复识别，跨框长句必须已有完整分段再去重', () => {
  const a = { text: 'WHEN THE SUN...', zh: '太阳……', box: [610, 45, 792, 184] }
  const b = { text: '...SETS!', zh: '……落山时！', box: [50, 693, 200, 851] }
  const both = { text: 'When the sun sets!', zh: '太阳落山时！', box: [609, 43, 794, 181] }
  assert.deepEqual(distinctCaptions([both, a, b]), [a, b])
  assert.deepEqual(distinctCaptions([a, both]), [a, both])
  assert.deepEqual(distinctCaptions([a, { ...a, box: b.box }]).length, 2)
  assert.deepEqual(distinctCaptions([a, { ...b, box: a.box }]).length, 2)
  assert.deepEqual(distinctCaptions([{ ...a, zh: '' }, a, a]), [a])
  assert.deepEqual(distinctCaptions([a, { ...a, box: null }]).length, 2)
})

test('英文长元音落在中文喊声末尾时换成停顿，普通缩写和非喊声不受影响', async (t) => {
  const blocks = [
    { text: 'Whyyyyy?!', zh: '为什么yyyy？！', box: [671, 225, 851, 349] },
    { text: 'Our team!', zh: '我们是 AAAA！', box: [160, 218, 332, 347] },
  ]
  localReply(t, () => ({ blocks }))
  const out = await runModel({ book: plusBook, settings: { ...offline, review: false }, image: panel })
  assert.deepEqual(
    out.map((b) => b.zh),
    ['为什么——？！', '我们是 AAAA！']
  )
})

test('只让本机单独校对夹带普通英文的行，保留指定拼写、缩写和初译位置', async (t) => {
  const blocks = [
    { text: 'Pick an apple!', zh: '摘一个 apple！', box: [725, 150, 875, 285] },
    { text: 'Take the metro.', zh: '坐 metro。', box: [405, 145, 538, 282] },
    { text: 'Where is the GPS?', zh: 'GPS 在哪？', box: [131, 154, 275, 289] },
  ]
  const strict = []
  let correction = '摘个苹果！'
  const calls = localReply(t, (type, payload) => {
    if (type === 'image') return { blocks }
    if (payload.format.properties.lines.items.properties.zh.pattern) {
      strict.push(payload)
      return { lines: [{ id: 1, zh: correction }] }
    }
    return { lines: blocks.map((b, i) => ({ id: i + 1, zh: b.zh })) }
  })
  const run = () =>
    runModel({
      book: plusBook,
      image: panel,
      settings: offline,
      terms: [{ source: 'metro', target: 'metro' }],
    })
  const out = await run()
  assert.deepEqual(calls, ['image', 'review', 'review'])
  assert.equal(strict[0].messages[0].images, undefined)
  assert.equal(strict[0].format.properties.lines.maxItems, 1)
  assert.match(strict[0].messages[0].content, /Pick an apple/)
  assert.doesNotMatch(strict[0].messages[0].content, /Take the metro|Where is the GPS/)
  assert.deepEqual(
    out.map((b) => b.zh),
    [correction, '坐 metro。', 'GPS 在哪？']
  )
  correction = '一个 apple！'
  const fallback = await run()
  assert.deepEqual(
    fallback.map((b) => b.zh),
    blocks.map((b) => b.zh)
  )
  assert.deepEqual(
    fallback.map((b) => b.box),
    out.map((b) => b.box)
  )
})
