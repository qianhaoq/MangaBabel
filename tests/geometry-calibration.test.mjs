import { test } from 'node:test'
import assert from 'node:assert/strict'
import { assignRegions } from '../server/anchors.mjs'
import { refineLayout, recalibrateLayout } from '../server/geometry.mjs'

const picture = (ink) =>
  Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000"><rect width="100%" height="100%" fill="#444"/>' +
      ink +
      '</svg>'
  )
const paper = (x, y, w, h) =>
  '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="#fff"/>'
const glyph = (x, y) => '<path d="M' + x + ' ' + y + 'h24v4h-19v6h18v4h-18v6h19v4h-24z"/>'
const column = (x, y, n) => Array.from({ length: n }, (_, k) => glyph(x, y + 29 * k)).join('')
const box = (id, rect, opts = {}) => ({
  id,
  text: '雪の降る朝です',
  zh: '下雪的早晨。',
  flow: 'vertical',
  kind: 'dialogue',
  lines: 1,
  box: rect,
  ...opts,
})

test('全页匹配保护只有一处可选的对白，无法确定时不挪动', () => {
  assert.deepEqual(
    assignRegions(
      [
        [0.1, 0.21],
        [0.12, Infinity],
        [Infinity, Infinity],
      ],
      1.9
    ),
    [
      [1, 0],
      [0, 1],
    ]
  )
  assert.deepEqual(assignRegions([[0.18], [0.12]], 1.9), [[1, 0]])
  assert.deepEqual(assignRegions([[3.41, Infinity]], 1.9), [])
  assert.deepEqual(assignRegions([], 1.9), [])
  assert.deepEqual(assignRegions([[], []], 1.9), [])
  assert.throws(() => assignRegions([[0]], Infinity), TypeError)
})

test('同一块白纸上的相邻台词仍各自对应，文字、说话人、顺序和编号不随二次校准改变', async () => {
  const source = picture(paper(95, 83, 225, 291) + column(126, 162, 6) + column(229, 119, 6))
  const original = [
    box('left', [122, 214, 160, 371], { speaker: 'A', listener: 'B' }),
    box('right', [221, 143, 255, 332], { speaker: 'B', listener: 'A' }),
  ]
  const before = structuredClone(original)
  const aligned = await recalibrateLayout(source, original, 'ja')
  assert.deepEqual(original, before)
  assert.ok(aligned[0].box[1] < 162)
  assert.ok(aligned[1].box[1] < 119)
  assert.ok(aligned[0].box[2] < aligned[1].box[0])
  assert.deepEqual(
    aligned.map((b, i) => ({ ...b, box: before[i].box })),
    before
  )
  assert.deepEqual(await recalibrateLayout(source, aligned, 'ja'), aligned)
  const legacy = before.map((b) => ({
    ...b,
    kind: undefined,
    lines: undefined,
    box: b.id === 'left' ? [130, 166, 170, 315] : [204, 148, 240, 315],
  }))
  const first = await refineLayout(source, legacy, 'ja')
  assert.deepEqual(first.map((b) => b.id).sort(), ['left', 'right'])
  assert.ok(first.every((b) => b.zh === before[0].zh && b.text === before[0].text))
})

test('重新定位不扩张空白区域，不覆盖人工框、倾斜字或未定位的手改文本', async () => {
  const source = picture(paper(10, 20, 192, 232) + column(72, 35, 6) + paper(222, 120, 100, 142))
  const original = [
    box('locked', [69, 47, 97, 171], { fixedBox: true }),
    box('rotated', [57, 42, 99, 165], { angle: 12 }),
    box('filled', [54, 43, 104, 166], { solid: true, bg: '#121212' }),
    box('orientation', [46, 41, 126, 166], { fixedFlow: true, vertical: false }),
    box('free', [400, 300, 444, 496]),
    box('empty', [245, 142, 290, 240]),
    box('note', null),
  ]
  assert.deepEqual(await recalibrateLayout(source, original, 'ja'), original)
  const encounter = box('another', [117, 68, 162, 221])
  const kept = await recalibrateLayout(source, [original[0], encounter], 'ja')
  assert.deepEqual(kept, [original[0], encounter])
})

test('小气泡里的反应标点要有实物依据，保留原文标点数量', async () => {
  const source = picture(paper(415, 187, 56, 60) + '<path d="M439 199h9v21h-9z M440 224h7v7h-7z"/>')
  const question = box('reaction', [497, 192, 551, 251], { text: '！', zh: '！' })
  const [actual] = await recalibrateLayout(source, [question], 'ja')
  assert.equal(actual.text, '！')
  assert.ok(actual.box[0] > 414 && actual.box[2] < 472)
  assert.deepEqual(await recalibrateLayout(source, [actual], 'ja'), [actual])
  const double = { ...question, text: '！！' }
  assert.deepEqual(await recalibrateLayout(source, [double], 'ja'), [double])
})

test('独立姓名牌分行定位，原文、台词和人工确认的区域保持原样', async () => {
  const source = picture(
    paper(54, 211, 222, 97) +
      glyph(83, 230) +
      glyph(117, 230) +
      glyph(171, 230) +
      glyph(205, 230) +
      '<g transform="translate(179,265) scale(.65)">' +
      glyph(0, 0) +
      glyph(33, 0) +
      '</g>'
  )
  const name = box('name', [98, 544, 240, 606], { kind: 'display', flow: 'horizontal', text: '佐藤 司' })
  const age = box('age', [185, 611, 239, 654], { kind: 'display', flow: 'horizontal', text: '21歳' })
  const result = await recalibrateLayout(source, [name, age], 'ja')
  assert.deepEqual(
    result.map((b) => b.text),
    [name.text, age.text]
  )
  assert.ok(result[0].box[3] <= result[1].box[1])
  assert.ok(result[0].box[1] < 230 && result[1].box[3] < 310)
  assert.deepEqual(await recalibrateLayout(source, result, 'ja'), result)
  const alone = await recalibrateLayout(source, [name], 'ja')
  assert.deepEqual(alone, [name])
})

test('单音节迟疑对白依赖原图内三个连续点，不能当成一般问号或脏点', async () => {
  const short = box('short', [471, 150, 506, 186], { text: 'え…', zh: '诶…' })
  const source = picture(
    paper(391, 123, 72, 90) +
      glyph(415, 140) +
      '<path d="M424 166h6v6h-6z M424 176h6v6h-6z M424 186h6v6h-6z"/>'
  )
  const [located] = await recalibrateLayout(source, [short], 'ja')
  assert.ok(located.box[0] > 391 && located.box[2] < 463)
  assert.deepEqual(await recalibrateLayout(source, [located], 'ja'), [located])
  const other = { ...short, text: '???' }
  assert.deepEqual(await recalibrateLayout(source, [other], 'ja'), [other])
  const specks = picture(
    paper(391, 123, 72, 90) +
      glyph(415, 140) +
      '<path d="M424 166h6v6h-6z M416 176h6v6h-6z M424 186h6v6h-6z"/>'
  )
  assert.deepEqual(await recalibrateLayout(specks, [short], 'ja'), [short])
})

test('三条 OCR 纵向堆叠的日文短句按实物分列，手动框不重写', async () => {
  const source = picture(
    paper(126, 95, 185, 285) + column(151, 123, 4) + column(189, 123, 6) + column(227, 123, 3)
  )
  const draft = [
    box('right', [159, 120, 234, 183], { text: 'あのね' }),
    box('middle', [159, 184, 234, 247]),
    box('left', [159, 248, 234, 311], { text: '楽しみだ' }),
  ]
  const placed = await recalibrateLayout(source, draft, 'ja')
  assert.ok(placed[0].box[0] > placed[1].box[2])
  assert.ok(placed[1].box[0] > placed[2].box[2])
  assert.deepEqual(
    placed.map((x) => x.text),
    draft.map((x) => x.text)
  )
  assert.deepEqual(await recalibrateLayout(source, placed, 'ja'), placed)
  const manual = draft.map((b) => ({ ...b, fixedBox: true }))
  assert.deepEqual(await recalibrateLayout(source, manual, 'ja'), manual)
})

test('两条独立台词共享无缝气泡时，按实际列间隙分配而不合并句子', async () => {
  const source = picture(
    paper(111, 100, 201, 289) + column(154, 132, 5) + column(190, 132, 5) + column(226, 132, 4)
  )
  const draft = [
    box('right', [206, 122, 266, 206], { text: 'よかった' }),
    box('left', [146, 116, 265, 287], { text: 'じゃあ明日も会おうね', lines: 2 }),
  ]
  const placed = await recalibrateLayout(source, draft, 'ja')
  assert.ok(placed[0].box[0] > placed[1].box[2])
  assert.equal(placed[0].text, draft[0].text)
  assert.deepEqual(await recalibrateLayout(source, placed, 'ja'), placed)
})
