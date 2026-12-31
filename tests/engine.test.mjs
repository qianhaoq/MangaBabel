import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { chapterName, sourceInfo } from '../server/common.mjs'
import { readingOrder, refineLayout } from '../server/geometry.mjs'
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
  const page = await sharp({ create: { width: 720, height: 900, channels: 3, background: '#ffffff' } })
    .jpeg()
    .toBuffer()
  const sheet = await focusSheet(page, [{ box: [600, 100, 780, 300] }, { box: [180, 100, 250, 220] }])
  const meta = await sharp(sheet).metadata()
  assert.equal(meta.width, 680)
  assert.equal(meta.height, 400)
})
