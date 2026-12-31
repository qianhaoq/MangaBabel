import test from 'node:test'
import assert from 'node:assert/strict'
import {
  fitPaper,
  graphicNotes,
  typeset,
  isVertical,
  overlappingLetters,
  separateDeliveries,
  hasArtBackdrop,
  notePlacement,
} from '../src/lettering.ts'
import { restorePaper } from '../src/retouch.ts'
import { normalizeBlocks } from '../server/translate.mjs'

function layout(zh, w = 130, h = 93, target = 'zh-Hans', extra = {}) {
  const box = [0, 0, w, h]
  return typeset({ zh, box, ...extra }, target, box, 1)
}

test('对照只提示明显重叠的可见译文，保留邻框间小幅留白和对照专用条目', () => {
  const caption = { box: [100, 200, 300, 420], zh: '下一站' }
  const list = [
    caption,
    { box: [290, 210, 370, 420], zh: '快走！' },
    { ...caption, zh: '' },
    { ...caption, box: null },
    { box: [180, 250, 220, 350], zh: '等等' },
    { box: [260, 220, 340, 355], zh: '不要！' },
  ]
  assert.deepEqual(overlappingLetters(list.slice(0, 4)), [])
  assert.deepEqual(overlappingLetters(list), [0, 1, 4, 5])
})

test('嵌字保留标点、词组、专名与手动断行', () => {
  assert.deepEqual(layout('那怎么办？', 116, 75).lines, ['那怎么办？'])
  assert.deepEqual(layout('下一班船，明天才来。').lines, ['下一班船，', '明天才来。'])
  assert.deepEqual(layout('「夜邮」准时送达。').lines, ['「夜邮」', '准时送达。'])
  assert.deepEqual(layout('别急。\n还有时间！', 200, 80).lines, ['别急。', '还有时间！'])
  for (const text of [
    '……还有三分钟。',
    '嗯？你说什么？！',
    '等等，我还没准备好！',
    '夜里能看到星星吗？',
    '快点，船要开了！',
    '「星图」到底在哪儿？',
  ]) {
    const { lines, size } = layout(text)
    assert.equal(lines.join(''), text)
    assert.ok(size > 10)
    for (const line of lines) {
      assert.doesNotMatch(line, /^[。？！、，》」]/u)
      assert.doesNotMatch(line, /[《「]$/u)
    }
  }
  assert.deepEqual(layout(' \n ').lines, [])
  const long = '城市的灯一盏接一盏地亮起来了。'.repeat(30)
  assert.equal(layout(long).lines.join(''), long)
})

test('竖排标题后紧跟的标点不会孤立在正文列首', () => {
  const result = layout('星之都，今晚的最后一班船已经开走了。', 250, 310, 'zh-Hans', {
    heading: '星之都',
    flow: 'vertical',
    lines: 3,
  })
  assert.equal(result.lines[0], '星之都，')
  assert.equal(result.lines.join(''), '星之都，今晚的最后一班船已经开走了。')
})

test('同一气泡的两段话分开嵌入，原稿位置和人工框选不可变', () => {
  const a = { box: [300, 120, 525, 375], flow: 'vertical', zh: '下一班船，明天才来。' }
  const b = { box: [270, 130, 365, 360], flow: 'vertical', zh: '怎么办？' }
  const source = structuredClone([a, b])
  const [first, second] = separateDeliveries([a, b])
  assert.ok(first.box[0] >= second.box[2])
  assert.ok(first.box[2] === a.box[2] && second.box[0] === b.box[0])
  assert.deepEqual([a, b], source)
  for (const override of [{ angle: 9 }, { kind: 'effect' }, { fixedBox: true }, { solid: true }]) {
    const pinned = [a, { ...b, ...override }]
    assert.deepEqual(separateDeliveries(pinned), pinned)
  }
})

test('画面上的文字保留原画，白底和反白对白仍按纸面嵌字', () => {
  const sample = (background, stroke) =>
    new Uint8ClampedArray(
      Array.from({ length: 100 }, (_, i) => [...(i % 9 === 0 ? stroke : background), 255]).flat()
    )
  const ink = [0, 0, 0],
    paper = [255, 255, 255]
  assert.equal(hasArtBackdrop(sample(paper, ink)), false)
  assert.equal(hasArtBackdrop(sample(ink, paper)), false)
  assert.equal(hasArtBackdrop(sample([143, 91, 120], paper)), true)
})

test('拟声字的边注优先留在同一分格，避免跨越粗黑边线', () => {
  const width = 180,
    height = 200
  const data = new Uint8ClampedArray(width * height * 4).fill(255)
  for (let i = 98; i <= 101; i++) data.fill(0, i * width * 4, (i + 1) * width * 4)
  const cost = notePlacement({ data, width, height })
  const box = [300, 340, 650, 465]
  assert.ok(cost(box, [350, 520, 570, 575]) > cost(box, [350, 220, 570, 285]))
  const note = graphicNotes(
    [{ id: 'sound', text: 'バタ', zh: '啪嗒', box, kind: 'effect', flow: 'horizontal' }],
    'zh-Hans',
    height / width,
    cost
  ).get('sound')
  assert.ok(note[3] < 500)
})

test('按气泡形状选字向，保留手动校对，其他语种保留单词与组合字符', () => {
  const tall = layout('放开我！', 52, 215)
  assert.ok(tall.vertical && tall.shout)
  assert.equal(layout('别走。', 190, 54).vertical, false)
  assert.equal(layout('また明日。', 55, 160, 'ja').vertical, true)
  assert.equal(layout('WAIT!', 45, 220, 'en', { vertical: true }).vertical, false)
  assert.equal(layout('我会\n回来', 57, 240).vertical, false)
  const [manual] = normalizeBlocks([
    { zh: '等等！', box: [100, 120, 150, 338], vertical: false, fixedFlow: true, solid: true, bg: '#101010' },
  ])
  assert.equal(isVertical(manual, 'zh-Hans', 1.6), false)
  assert.equal(manual.solid, true)
  assert.equal(isVertical({ ...manual, vertical: true }, 'zh-Hans', 0.5), true)
  for (const [text, target] of [
    ['THE LAST BOAT IS GONE!', 'en'],
    ['Sprechen Sie bitte langsamer.', 'de'],
    ['هل سنبقى هنا حتى الصباح؟', 'ar'],
    ['Un café pour nous deux.', 'fr'],
  ]) {
    const { lines } = layout(text, 145, 91, target)
    assert.equal(lines.join(' '), text)
  }
})

// Original synthetic fixtures. The line that continues outside the crop is
// the border of the panel. The two isolated shapes are mock source letters.
function paper(rgb, ink) {
  const w = 100,
    h = 70,
    rect = [8, 7, 92, 64]
  const pixels = new Uint8ClampedArray(w * h * 4)
  const pos = (x, y) => (y * w + x) * 4
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const stroke =
        x === 14 || (x >= 24 && x <= 29 && y >= 21 && y <= 47) || (x >= 49 && x <= 65 && y >= 33 && y <= 39)
      pixels.set([...(stroke ? ink : rgb), 255], pos(x, y))
    }
  const original = pixels.slice()
  const patch = restorePaper(pixels, w, h, rect, 800)
  assert.deepEqual(pixels, original)
  const read = (x, y) => Array.from(patch.data.slice(pos(x, y), pos(x, y) + 4))
  assert.equal(read(14, 32)[3], 0)
  assert.equal(read(0, 0)[3], 0)
  assert.equal(read(80, 31)[3], 0)
  assert.deepEqual(read(27, 28), [...rgb, 255])
  assert.deepEqual(read(58, 34), [...rgb, 255])
  assert.ok(patch.coverage > 0 && patch.coverage < 0.33)
  return patch.kind
}

test('只还原字迹，保留边框、纸色、灰色网点与黑底反白', () => {
  const white = [255, 255, 255],
    black = [0, 0, 0]
  assert.equal(paper(white, black), 'paper')
  assert.equal(paper([219, 219, 219], black), 'tone')
  assert.equal(paper([249, 230, 212], black), 'tone')
  assert.equal(paper(black, white), 'reversed')
})

function testBalloon(rect, pixel, expand, columns = 0) {
  const w = 148,
    h = 100
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = pixel(x, y)
      data.set([v, v, v, 255], (y * w + x) * 4)
    }
  const original = data.slice()
  const { kind, data: painted } = restorePaper(data, w, h, rect, 600, expand, columns)
  assert.deepEqual(data, original)
  return {
    kind,
    at(x, y) {
      const i = (y * w + x) * 4
      return [...painted.slice(i, i + 4)]
    },
  }
}

test('白描边文字跨过浅色和网灰区时延续原底色，保护旁边的线稿', () => {
  const patch = testBalloon(
    [30, 14, 86, 76],
    (x, y) => {
      if (x === 33) return 0
      const block = Math.min(Math.abs(y - 28), Math.abs(y - 62))
      if (Math.abs(x - 56) <= 3 && block <= 8) return 0
      if (Math.abs(x - 56) <= 5 && block <= 10) return 255
      return y < 50 ? 255 : 156
    },
    true,
    2
  )
  assert.equal(patch.kind, 'tone')
  assert.deepEqual(patch.at(56, 28), [255, 255, 255, 255])
  assert.deepEqual(patch.at(56, 62), [156, 156, 156, 255])
  assert.equal(patch.at(33, 45)[3], 0)
})

test('贴边漏字只在同一气泡内补擦，手动框选严格保留边界', () => {
  const pixel = (x, y) =>
    x === 91 || (y > 32 && y < 52 && [32, 51, 72, 94].some((a) => x >= a && x < a + 8)) ? 0 : 255
  const box = [21, 19, 69, 77]
  const auto = testBalloon(box, pixel, true)
  assert.equal(auto.kind, 'paper')
  for (const x of [34, 53, 75]) assert.deepEqual(auto.at(x, 40), [255, 255, 255, 255])
  for (const x of [90, 91, 95]) assert.equal(auto.at(x, 40)[3], 0)
  const fixed = testBalloon(box, pixel, false)
  assert.equal(fixed.at(53, 40)[3], 255)
  assert.equal(fixed.at(75, 40)[3], 0)
  assert.equal(normalizeBlocks([{ text: 'Hey', fixedBox: true, box }])[0].fixedBox, true)
})

test('有缺口的反白旁白框按主体纸色修复，保留缺口、描边与画面', () => {
  const pixel = (x, y) => {
    if (x < 12 || x > 126 || y < 9 || y > 88 || (x < 63 && y < 28)) return 255
    if (y > 34 && y < 56 && [40, 64, 83, 103].some((a) => x >= a && x < a + 9)) return 253
    return 33
  }
  const patch = testBalloon([22, 16, 116, 73], pixel, true)
  assert.equal(patch.kind, 'reversed')
  assert.deepEqual(patch.at(42, 44), [33, 33, 33, 255])
  assert.deepEqual(patch.at(105, 51), [33, 33, 33, 255])
  for (const xy of [
    [34, 20],
    [11, 27],
    [100, 8],
    [127, 60],
    [64, 59],
  ])
    assert.equal(patch.at(...xy)[3], 0)
})

test('大气泡中的成排高字能还原，孤立竖线和贯通边框不动，短喊声随大框放大', () => {
  const glyphs = (xs) =>
    testBalloon(
      [19, 10, 129, 90],
      (x, y) => {
        if (x === 111 || (x === 97 && y >= 14 && y < 86)) return 0
        if (y < 18 || y > 81) return 255
        return xs.some((a) => x >= a && x < a + 13 && (x < a + 5 || y < 25 || y > 74)) ? 0 : 255
      },
      true
    )
  const group = glyphs([29, 50, 73])
  for (const x of [30, 52, 75]) assert.deepEqual(group.at(x, 47), [255, 255, 255, 255])
  assert.equal(group.at(111, 47)[3], 0)
  assert.equal(group.at(97, 47)[3], 0)
  assert.equal(glyphs([]).at(97, 47)[3], 0)
  assert.ok(layout('快跑！', 292, 235).size > layout('快跑！', 132, 93).size)
  assert.equal(layout('快跑。', 292, 235).size, layout('快跑。', 132, 93).size)
})

test('贴边连字仅在上下行字形印证时清除，不擦同一高度的气泡外文字', () => {
  const render = (extra, expand) =>
    testBalloon(
      [30, 15, 91, 74],
      (x, y) => {
        if (x === 93) return 0
        if (y >= 38 && y < 50) {
          if (x === 92) return 182
          if (x >= 35 && x <= 91 && (y < 40 || y >= 48 || (x - 35) % 12 < 2)) return 0
          if (x >= 96 && x <= 104 && (y < 40 || y >= 48 || x < 98)) return 0
        }
        if (
          ((y >= 20 && y < 32) || (extra && y >= 56 && y < 68)) &&
          [34, 48, 62, 76].some((a) => x >= a && x < a + 6)
        )
          return 0
        return 255
      },
      expand
    )
  const page = render(true, true)
  assert.deepEqual(page.at(47, 44), [255, 255, 255, 255])
  assert.equal(page.at(93, 44)[3], 0)
  assert.equal(page.at(96, 44)[3], 0)
  assert.equal(render(false, true).at(47, 44)[3], 0)
  assert.equal(render(true, false).at(47, 44)[3], 0)
})

test('嵌字服从实际纸面，优先平移避开边框，窄框内限幅缩小，手动定位不重算', () => {
  const w = 160,
    h = 150,
    rect = [30, 25, 130, 125]
  function bubble(from, to, expand = true) {
    const raster = new Uint8ClampedArray(w * h * 4)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const line = x >= from && x < to && y > 15 && y < 135
        const ink = y >= 52 && y < 77 && [64, 79, 94].some((a) => x >= a && x < a + 8)
        const value = line && !ink ? 255 : 0
        raster.set([value, value, value, 255], (y * w + x) * 4)
      }
    return restorePaper(raster, w, h, rect, 850, expand)
  }
  const patch = bubble(20, 114)
  assert.ok(patch.contour)
  const line = [-40, -10, 40, 10]
  const free = fitPaper(patch.contour, [line], 100, 100, 80, 20, 1, 0)
  assert.equal(free.scale, 1)
  assert.ok(free.x < 0 && free.x >= -10 && free.blocked === 0)
  const narrow = bubble(44, 116)
  const fitted = fitPaper(narrow.contour, [line], 100, 100, 80, 20, 1, 0)
  assert.ok(fitted.scale >= 0.82 && fitted.scale < 1)
  assert.equal(fitted.blocked, 0)
  assert.equal(bubble(20, 114, false).contour, undefined)
})

test('竖排短数字与问叹连号各占一格，方向、符号和字形顺序保持原样', () => {
  const label = '第12号！？'
  const out = layout(label, 45, 140, 'zh-Hans', { text: '第12号!?', flow: 'vertical', lines: 1 })
  assert.equal(out.vertical, true)
  assert.deepEqual(out.lines, [label])
  assert.ok(out.size >= 30)
})

test('贴边效果字注译在宽幅画面上仍须留在页面内', () => {
  const [effect] = normalizeBlocks([
    {
      id: 'sfx',
      kind: 'effect',
      text: 'ワアーッ！',
      zh: '哇啊啊啊——！',
      flow: 'vertical',
      box: [800, 300, 995, 660],
    },
  ])
  const note = graphicNotes([effect], 'zh-Hans', 0.17).get(effect.id)
  assert.ok(note.every((n) => n >= 0 && n <= 1000))
  assert.ok(note[2] <= effect.box[0])
})
