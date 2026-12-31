import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { setTimeout as delay } from 'node:timers/promises'
import { samplePrint } from '../src/printSample.ts'
import { isVertical, typeset, graphicNotes } from '../src/lettering.ts'
import { anchorColumns } from '../server/anchors.mjs'
import { planCrops, textZones } from '../server/panels.mjs'
import { normalizeBlocks } from '../server/translate.mjs'
import { mockProvider } from './fake-provider.mjs'
import { startWorkspace } from './server-helper.mjs'

test('从原始墨迹量取印刷字号、列距和加粗的首列，排除注音和框线', () => {
  const width = 200,
    height = 198
  const data = new Uint8ClampedArray(width * height * 4)
  const pixels = new Uint8ClampedArray(data.length).fill(255)
  const paint = (start, end, thick, restore = true) => {
    for (let u = start; u < end; u++)
      for (let v = 18; v < 174; v++) {
        if (!thick && u > start + 1 && u < end - 2 && v % 20 > 2) continue
        const offset = (v * width + u) * 4
        pixels.set([0, 0, 0, 255], offset)
        if (restore) data.set([255, 255, 255, 255], offset)
      }
  }
  paint(4, 14, true, false)
  for (const x of [24, 56, 88]) paint(x, x + 22, false)
  paint(114, 120, true)
  paint(128, 155, true)
  const patch = { data, kind: 'paper', coverage: 0.16 }
  const measured = samplePrint(pixels, patch, width, [0, 0, width, height], 500, true)
  assert.equal(measured.lines, 4)
  assert.equal(measured.em, 44)
  assert.equal(measured.lead, 32 / 22)
  assert.ok(measured.heading > 1.2 && measured.heading < 1.3)
  assert.ok(measured.start > 0.07 && measured.start < 0.1)
  assert.equal(measured.bold, false)
  assert.equal(
    samplePrint(pixels, { ...patch, kind: 'tone' }, width, [0, 0, width, height], 500, true),
    undefined
  )
  const [item] = normalizeBlocks([
    {
      text: '星の都市 未来への旅をここから',
      zh: '星之都\n通往未来的\n旅程，就从\n这里开始。',
      heading: '星之都',
      flow: 'vertical',
      face: 'gothic',
      lines: 4,
      kind: 'caption',
      box: [15, 10, 329, 260],
    },
  ])
  const result = typeset(item, 'zh-Hans', item.box, 1.5, measured)
  assert.equal(result.vertical, true)
  assert.equal(result.headerRatio, measured.heading)
  assert.equal(result.lines[0], item.heading)
  assert.equal(result.lines.length, 4)
  assert.ok(result.size >= measured.em && result.size < measured.em * 1.15)
  assert.equal(isVertical({ ...item, zh: 'Ville des étoiles' }, 'fr', 1.5), false)
  assert.equal(isVertical({ ...item, fixedFlow: true, vertical: false }, 'zh-Hans', 1.5), false)
  const [bad] = normalizeBlocks([
    { ...item, heading: '虚构', lines: 200, face: 'url()', kind: 'unknown', bold: 'yes' },
  ])
  for (const key of ['heading', 'lines', 'face', 'kind', 'bold']) assert.equal(key in bad, false)
})
test('保留拟声字原画，注译避开气泡和相同标点，人工框选优先', () => {
  const [effect, speech, punctuation] = normalizeBlocks([
    {
      id: 'art',
      kind: 'effect',
      flow: 'vertical',
      text: 'カタカタ',
      zh: '咔嗒咔嗒',
      box: [110, 220, 360, 450],
    },
    { id: 'talk', kind: 'dialogue', text: '君', zh: '你', box: [4, 190, 108, 510] },
    { id: 'marks', kind: 'display', text: '!!', zh: '！！', box: [770, 110, 790, 149] },
  ])
  const notes = graphicNotes([effect, speech, punctuation], 'zh-Hans', 1.5)
  assert.equal(notes.size, 1)
  const box = notes.get('art')
  assert.ok(box[0] > effect.box[2] && box.every((n) => n >= 0 && n < 1000))
  assert.equal(graphicNotes([{ ...effect, fixedBox: true }], 'zh-Hans', 1.5).size, 0)
})
// Diagrams and glyphs are drawn from scratch so the tests do not require
// comic pages, network requests, or any installed typeface.
const scene = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1120"><rect width="100%" height="100%" fill="#666"/><rect x="100" y="110" width="140" height="152" fill="white"/><path d="M159 153h19l-5 42h-9z M162 203h13v13h-13z"/><rect x="320" y="124" width="142" height="255" fill="white"/>' +
    [358, 399]
      .map((x) =>
        Array.from(
          { length: 5 },
          (_, i) => '<path d="M' + x + ' ' + (160 + i * 38) + 'h27v4h-21v6h18v4h-18v8h21v4h-27z"/>'
        ).join('')
      )
      .join('') +
    '<rect x="290" y="671" width="220" height="75" fill="white"/>' +
    Array.from(
      { length: 6 },
      (_, i) => '<path d="M' + (320 + i * 28) + ' 689h22v4h-17v12h12v4h-12v11h17v4h-22z"/>'
    ).join('') +
    '</svg>'
)
test('独立感叹号能单独定位，已识别的短句不再补译', async () => {
  const zones = await textZones(scene, 'en')
  const zone = zones.find((z) => z.mark === '!')
  assert.ok(zone?.brief)
  assert.deepEqual(planCrops([], [zone]), [{ boxes: [zone.crop], brief: true, mark: '!' }])
  assert.deepEqual(planCrops([{ text: '!', zh: '！', box: zone.box }], [zone]), [])
})
test('日文竖列和横排姓名框锚定到各自的纸面，不能复用或移动人工位置', async () => {
  const data = await sharp(scene).greyscale().raw().toBuffer()
  const line = { text: 'ここから始まる物語', kind: 'dialogue', flow: 'vertical', lines: 2 }
  const label = { text: '佐藤 28歳', kind: 'caption', flow: 'horizontal', lines: 1 }
  const blocks = [line, line, label, { ...label, fixedBox: true }]
  const boxes = [
    [340, 165, 442, 362],
    [368, 220, 465, 413],
    [324, 702, 471, 745],
    [315, 697, 466, 733],
  ]
  const found = anchorColumns(data, 800, 1120, blocks, boxes)
  assert.deepEqual([...found.keys()].sort(), [0, 2])
  assert.ok(found.get(0)[1] < 160 && found.get(0)[3] > 337)
  assert.ok(found.get(2)[0] < 320 && found.get(2)[3] < 746)
})

test('模型下拉仅列有效且不重复的项，保留图片能力，过滤密钥样式的名称', async (t) => {
  const api = await startWorkspace()
  const service = await mockProvider({
    models: [
      { id: 'mock-vision', name: 'Vision', input_modalities: ['text', 'image'] },
      { id: 'mock-writer', architecture: { input_modalities: ['text'] } },
      { id: 'mock-writer' },
      null,
      { id: 'x y' },
      { id: 'unsafe', name: 'SK-sensitive' },
      { id: 'sk-' + 'x'.repeat(32) },
    ],
  })
  t.after(async () => {
    service.close()
    await api.close()
  })
  const result = await api.request('models', 'POST', { provider: 'custom', endpoint: service.url })
  assert.deepEqual(result.models, ['mock-vision', 'mock-writer', 'unsafe'])
  assert.deepEqual(result.entries, [
    { id: 'mock-vision', name: 'Vision', vision: true },
    { id: 'mock-writer', name: '', vision: false },
    { id: 'unsafe', name: '', vision: null },
  ])
})

test('整话只带入同一任务上一页的末三句，不传旧校对内容或跨过已译页', async (t) => {
  const api = await startWorkspace()
  const service = await mockProvider({
    translate: () =>
      Array.from({ length: 5 }, (_, i) => ({
        text: 'SOURCE_' + i,
        zh: '译文' + i,
        box: [110, 20 + i * 160, 344, 119 + i * 160],
        kind: i === 4 ? 'effect' : 'dialogue',
      })),
  })
  t.after(async () => {
    service.close()
    await api.close()
  })
  await api.request('settings', 'PUT', {
    provider: 'custom',
    endpoint: service.url,
    model: 'mock-vision',
    target: 'zh-Hans',
  })
  assert.equal((await api.request('state')).settings.tone, 'literal')
  const b = await api.request('books', 'POST', { title: '夜行列车', chapter: '3', lang: 'ja' })
  const key = 'books/' + b.id
  for (let i = 1; i <= 4; i++) {
    const png = await sharp({
      create: { width: 250, height: 340, channels: 3, background: { r: 220 + i, g: 244, b: 242 } },
    })
      .png()
      .toBuffer()
    await api.request(key + '/images', 'POST', png)
  }
  await api.request(key + '/pages/3', 'PUT', {
    version: 1,
    blocks: [{ text: 'NOT_FOR_UPLOAD', zh: '个人校对内容', box: [20, 40, 230, 340] }],
  })
  await api.request(key + '/translate', 'POST', { mode: 'chapter', page: 1 })
  let job
  for (let i = 0; i < 200; i++) {
    job = (await api.request('jobs')).jobs[0]
    if (['completed', 'failed', 'cancelled'].includes(job.status)) break
    await delay(25)
  }
  assert.equal(job.status, 'completed', job.error)
  const calls = service.calls.filter((c) => c.image)
  assert.equal(calls.length, 3)
  for (const c of calls) assert.doesNotMatch(c.prompt, /个人校对内容|NOT_FOR_UPLOAD/)
  assert.doesNotMatch(calls[0].prompt + calls[2].prompt, /SOURCE_/)
  assert.doesNotMatch(calls[1].prompt, /SOURCE_[04]/)
  for (const i of [1, 2, 3]) assert.ok(calls[1].prompt.includes('SOURCE_' + i))
})
