import test from 'node:test'
import assert from 'node:assert/strict'
import { typeset, isVertical } from '../src/lettering.ts'
import { restorePaper } from '../src/retouch.ts'
import { normalizeBlocks } from '../server/translate.mjs'

function layout(zh, w = 130, h = 93, target = 'zh-Hans', extra = {}) {
  const box = [0, 0, w, h]
  return typeset({ zh, box, ...extra }, target, box, 1)
}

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
