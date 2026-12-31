import test from 'node:test'
import assert from 'node:assert/strict'
import { typeset, isVertical, overlappingLetters } from '../src/lettering.ts'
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

function testBalloon(rect, pixel, expand) {
  const w = 148,
    h = 100
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = pixel(x, y)
      data.set([v, v, v, 255], (y * w + x) * 4)
    }
  const original = data.slice()
  const { kind, data: painted } = restorePaper(data, w, h, rect, 600, expand)
  assert.deepEqual(data, original)
  return {
    kind,
    at(x, y) {
      const i = (y * w + x) * 4
      return [...painted.slice(i, i + 4)]
    },
  }
}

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
