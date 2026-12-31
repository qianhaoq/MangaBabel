import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { planCrops, textZones } from '../server/panels.mjs'
import { recoverCaptions, applyCrops } from '../server/recover.mjs'
import { runModel } from '../server/translate.mjs'

const local = { provider: 'local', review: true, target: 'zh-Hans', model: 'qwen4' }
const book = { platform: 'plus', lang: 'en' }
const merged = { text: 'Last train... Wait for me!', zh: '末班车……等等我！', box: [480, 120, 810, 545] }
const first = { text: 'Last train...', zh: '末班车……', box: [540, 157, 741, 245] }
const second = { text: 'Wait for me!', zh: '等等我！', box: [540, 405, 741, 494] }

// Render strokes directly so the fixture is independent of installed fonts.
// Each rectangle has two lines of separate glyphs, with a large gap between
// rectangles. The dark caption and the empty white panel exercise both masks.
function caption(x, y, paper, ink, vertical = false) {
  const marks = Array.from({ length: 14 }, (_, j) => {
    const l = x + (vertical ? 60 + Math.floor(j / 7) * 24 : 33 + (j % 7) * 15)
    const t = y + (vertical ? 14 + (j % 7) * 18 : 33 + Math.floor(j / 7) * 19)
    return '<path fill="' + ink + '" d="M' + l + ' ' + t + 'h9v2h-7v4h6v2h-6v4h7v2h-9z"/>'
  }).join('')
  return (
    '<rect x="' +
    x +
    '" y="' +
    y +
    '" width="165" height="' +
    (vertical ? 150 : 105) +
    '" fill="' +
    paper +
    '"/>' +
    marks
  )
}
function draw(contents) {
  return sharp(
    Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="800"><rect width="640" height="800" fill="#aaa"/>' +
        contents +
        '</svg>'
    )
  )
    .png()
    .toBuffer()
}
const page = await draw(
  caption(320, 110, 'white', 'black') +
    caption(320, 310, 'black', 'white') +
    '<rect x="45" y="435" width="180" height="110" fill="white"/>'
)
const pieces = [
  { ...second, id: 2 },
  { ...first, id: 1 },
]
function localModel(t, answer) {
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (url.endsWith('/tags'))
      return Response.json({ models: [{ name: 'qwen4:latest', capabilities: ['vision'] }] })
    const payload = JSON.parse(init.body)
    const type = Object.keys(payload.format.properties)[0]
    requests.push({ url, type, payload })
    const output = await answer(type, payload)
    return Response.json({ message: { content: JSON.stringify(output) } })
  })
  return requests
}

test('按底色连通区域找到白底对白和黑底旁白，不把空白框当作文字', async () => {
  const zones = await textZones(page, 'en')
  assert.equal(zones.length, 2)
  assert.ok(zones.every((z) => z.reliable))
  assert.equal(planCrops([merged], zones)[0].boxes.length, 2)
  assert.deepEqual(planCrops([first, second], zones), [])
  assert.deepEqual(planCrops([first], zones), [{ boxes: [zones[1].crop] }])
  assert.deepEqual(await textZones(await draw(''), 'ja'), [])
})

test('本机整页对跨框句只发一张编号裁片，按编号和位置还原，忽略模型返回的坐标', async (t) => {
  const calls = localModel(t, (type) => {
    if (type === 'blocks') return { blocks: [merged] }
    if (type === 'regions') return { regions: pieces.map((p) => ({ ...p, box: [0, 0, 1000, 1000] })) }
    return {
      lines: [
        { id: 2, zh: '等等我啊！' },
        { id: 1, zh: '末班车……' },
      ],
    }
  })
  const result = await runModel({
    book,
    settings: local,
    image: page,
    terms: [{ source: 'Last train', target: '末班车' }],
  })
  assert.deepEqual(
    calls.map((c) => c.type),
    ['blocks', 'regions', 'lines']
  )
  assert.ok(calls.every((c) => c.url === 'http://127.0.0.1:11434/api/chat'))
  const { messages, format } = calls[1].payload
  assert.equal(format.properties.regions.minItems, 2)
  assert.equal(messages[0].images.length, 1)
  assert.match(messages[0].content, /末班车/)
  assert.deepEqual(
    result.map((b) => b.text),
    [first.text, second.text]
  )
  assert.deepEqual(
    result.map((b) => b.zh),
    ['末班车……', '等等我啊！']
  )
  assert.ok(result[0].box[3] < result[1].box[1])
  assert.notEqual(result[0].id, result[1].id)
})

test('独立漏框有可信原文和译文才补回，已有框不改动', async (t) => {
  let row = { ...second, id: 1 }
  localModel(t, () => ({ regions: [row] }))
  const source = [first]
  const restored = await recoverCaptions(page, source, local, 'en')
  assert.equal(restored.length, 2)
  assert.equal(restored[0], first)
  assert.equal(restored[1].text, second.text)
  for (row of [
    { ...row, zh: '' },
    { ...row, text: '99' },
    { ...row, zh: 'English only' },
    { ...row, text: '#1 title' },
  ]) {
    assert.deepEqual(await recoverCaptions(page, source, local, 'en'), source)
  }
})

test('校对框缺项、重复编号、错号、漏词、增词和读图失败均保留完整初译', async (t) => {
  let response
  localModel(t, () => {
    if (response instanceof Error) throw response
    return { regions: response }
  })
  for (response of [
    [pieces[0]],
    [pieces[1], pieces[1]],
    [pieces[0], { ...pieces[1], id: 0 }],
    [pieces[0], { ...pieces[1], id: '1' }],
    [pieces[0], { ...pieces[1], text: 'Train' }],
    [{ ...pieces[0], text: 'Wait for me here' }, pieces[1]],
    new Error('offline'),
  ]) {
    assert.deepEqual(await recoverCaptions(page, [merged], local, 'en'), [merged])
  }
  await assert.rejects(
    recoverCaptions(page, [merged], local, 'en', AbortSignal.abort()),
    (e) => e.status === 409
  )
})

test('右起竖排中相邻的独立日文框按实物位置拆开，跨框删字需要其他实物框印证', async (t) => {
  const jp = await draw(
    caption(400, 130, '#fffbef', 'black', true) + caption(165, 130, 'white', 'black', true)
  )
  const zones = await textZones(jp, 'ja')
  assert.equal(zones.length, 2)
  const right = { text: '待って！', zh: '等等！', id: 2 },
    left = { text: '今行く！', zh: '就来！', id: 1 }
  const line = { text: '待って！今行く！', zh: '等等！就来！', box: [225, 120, 950, 410] }
  localModel(t, () => ({ regions: [right, left] }))
  const output = await recoverCaptions(jp, [line], local, 'ja')
  assert.equal(output.length, 2)
  assert.deepEqual(
    output.toSorted((a, b) => b.box[0] - a.box[0]).map((b) => b.text),
    [right.text, left.text]
  )
  const actions = [{ boxes: [second.box] }, { index: 0, boxes: [first.box] }]
  assert.deepEqual(applyCrops([merged], actions, [second, null]), [merged])
  assert.deepEqual(applyCrops([merged], actions, [null, first]), [merged])
  const split = applyCrops([merged], actions, [second, first])
  assert.deepEqual(
    split.map((b) => b.text),
    [first.text, second.text]
  )
  assert.equal(applyCrops([second], [actions[0]], [{ ...second, box: first.box }]).length, 2)
  assert.equal(applyCrops(Array(100).fill(first), [actions[0]], [second]).length, 100)
})

test('手动框选、关闭本地校对、云端翻译都不发额外的裁片请求', async (t) => {
  const calls = localModel(t, (type) => (type === 'blocks' ? { blocks: [merged] } : { lines: [] }))
  const selection = [360, 105, 932, 684]
  const chosen = await runModel({ book, image: page, settings: local, selection })
  assert.deepEqual(chosen[0].box, selection)
  assert.equal(chosen[0].fixedBox, true)
  await runModel({ book, image: page, settings: { ...local, review: false } })
  assert.deepEqual(
    calls.map((c) => c.type),
    ['blocks', 'lines', 'blocks']
  )
  t.mock.restoreAll()
  const urls = []
  t.mock.method(globalThis, 'fetch', async (url) => {
    urls.push(url)
    return Response.json({ choices: [{ message: { content: JSON.stringify({ blocks: [merged] }) } }] })
  })
  const output = await runModel({
    book,
    image: page,
    apiKey: 'test-fixture',
    settings: { provider: 'qwen', target: 'zh-Hans', review: true },
  })
  assert.equal(output.length, 1)
  assert.deepEqual(urls, ['https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions'])
})

test('同一连通底色的两列多行短句按视觉间距复核，普通词间距不分框', async () => {
  const inline = (dx) =>
    draw(
      caption(120, 130, 'white', 'black').replace('width="165"', 'width="285"') +
        caption(120 + dx, 130, 'white', 'black').replace(/^<rect[^>]*>/, '')
    )
  const boxes = await textZones(await inline(114), 'en')
  assert.equal(boxes.length, 2)
  assert.ok(boxes[0].box[2] < boxes[1].box[0])
  assert.ok(boxes.every((b) => b.glyphs === 14))
  const line = { ...merged, box: [190, 175, 625, 290] }
  assert.deepEqual(planCrops([line], boxes), [{ index: 0, boxes: boxes.map((b) => b.crop) }])
  assert.equal((await textZones(await inline(109), 'en')).length, 1)
})
