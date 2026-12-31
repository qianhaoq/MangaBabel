import type { Block, Box } from './model'

// Work in thousandths of the page width. Zooming and printing must not move a
// word into a different row, even at fractional browser/device scales.
const CJK = /^(?:zh|yue|ja)(?:-|$)/
const eastAsian = /[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}]/u
const open = /[“‘「『【《〈〔（［｛(«‹]$/u
const close = /^[、。，．？！：；…—·”’」』】》〉〕）］｝!?.,:;)\]»›]/u
const breakAfter = /[。？！，、：；…!?.,:;]$/u
const cjkStops = /[。，、．]/u
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const words = new Intl.Segmenter('zh', { granularity: 'word' })
const split = (t: string) => Array.from(graphemes.segment(t), (s) => s.segment)
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
export const fitsCjk = (target: string, s: string) => CJK.test(target) && eastAsian.test(s)

// Deliberately allow neighbouring boxes to share a little padding. Flag
// text that is likely to be printed on top of another translation.
export function overlappingLetters(blocks: Block[]) {
  const area = ([l, t, r, b]: Box) => (r - l) * (b - t)
  const conflicts = new Set<number>()
  for (const [i, block] of blocks.entries()) {
    const a = block.box
    if (!a || !block.zh.trim()) continue
    for (let j = i + 1; j < blocks.length; j++) {
      const b = blocks[j].box
      if (!b || !blocks[j].zh.trim()) continue
      const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0])
      const h = Math.min(a[3], b[3]) - Math.max(a[1], b[1])
      if (w > 0 && h > 0 && w * h >= Math.min(area(a), area(b)) / 2) {
        conflicts.add(i)
        conflicts.add(j)
      }
    }
  }
  return [...conflicts].sort((a, b) => a - b)
}

export function isVertical(b: Block, target: string, aspect: number) {
  if (b.fixedFlow) return !!b.vertical
  if (!b.box || !fitsCjk(target, b.zh)) return false
  const [l, t, r, d] = b.box
  if (b.vertical) return true
  return (
    (d - t) * aspect > (r - l) * (b.zh.length <= 6 ? 1.08 : 1.7) &&
    !/[A-Za-z]{3,}/.test(b.zh) &&
    !b.zh.includes('\n')
  )
}

type Item = { text: string; size: number; penalty: number }
const widthCache = new Map<string, number>()
let measure: CanvasRenderingContext2D | null
function advance(g: string, cjk: boolean, vertical: boolean) {
  if (eastAsian.test(g) || /[\u3000-\u303F\uFF01-\uFF60]/u.test(g)) return 1
  if (g === '…' || g === '—') return 1
  if (vertical && /[“”‘’·]/.test(g)) return 1
  if (cjk && /[“”‘’· ]/.test(g)) return 0.36
  if (cjk && /[\x21-\x7E]/.test(g)) return /[WM@]/.test(g) ? 0.96 : /\d/.test(g) ? 0.61 : 0.635
  if (/^\s$/u.test(g)) return 0.31
  if (typeof document !== 'undefined') {
    if (!measure) {
      measure = document.createElement('canvas').getContext('2d')
      if (measure) measure.font = '600 100px Arial, sans-serif'
    }
    if (measure) {
      const old = widthCache.get(g)
      if (old) return old
      const w = clamp(measure.measureText(g).width / 100 + 0.025, 0.14, 2.2)
      if (widthCache.size > 3200) widthCache.clear()
      widthCache.set(g, w)
      return w
    }
  }
  return /^[\x21-\x7e]$/.test(g) ? 0.62 : 1
}
function tokens(raw: string, cjk: boolean, vertical: boolean): Item[] {
  const ends = new Set<number>()
  const halves = new Set<number>()
  const singles = new Set<number>()
  for (const { segment, index } of words.segment(raw)) {
    ends.add(index + segment.length)
    if (segment.length === 1 && eastAsian.test(segment)) singles.add(index)
    // A balanced 2 + 2 is a useful fallback for four-character expressions.
    if (segment.length === 4 && eastAsian.test(segment)) halves.add(index + 2)
  }
  const linked = new Set<number>()
  // Keep quantities with their counters, pause punctuation with the speaker,
  // and familiar verb endings with the word that precedes them.
  if (cjk)
    for (const m of raw.matchAll(
      /(?:第?[〇一二三四五六七八九十百千万几两d]+[个把条只位本张场话章节秒分钟页册次种天年月日遍句倍击颗块段名口点声步岁剑])|(?:这|那|哪|每)[个把条只位本张场种股段样么些里时次天句话]|[怎这那]么办|一下[子去来]?|[上下起过回出进][去来]|[谁你我他她它自]们|自己|[的得地][人事话]|[小有到]时候/gu
    )) {
      for (let i = 1; i < m[0].length; i++) linked.add(m.index + i)
    }
  const names = new Set<number>()
  for (const match of raw.matchAll(/[「『《][^「『《」』》\s]{1,6}[」』》]/gu)) {
    for (let i = 1; i < match[0].length; i++) names.add(match.index + i)
  }
  const glyphs = split(raw)
  const items: Item[] = []
  let end = 0
  for (let i = 0; i < glyphs.length; i++) {
    let g = glyphs[i]
    if ((g === '…' || g === '—') && g === glyphs[i + 1]) g += glyphs[++i]
    end += g.length
    const after = glyphs[i + 1] || ''
    const pause = g === '……'
    const size = pause ? 1.42 : g === '——' ? 2 : advance(g, cjk, vertical)
    let penalty = 0
    if (open.test(g) || close.test(after) || /^\s$/.test(after)) penalty = 130
    else if (end === g.length && /^[…—]/u.test(g)) penalty = 90
    else if (names.has(end)) penalty = g === '·' ? 2.5 : 29
    else if (linked.has(end)) penalty = 22
    else if (after && /[了呢吗呀嘛吧哟哦啊]/.test(after) && (!glyphs[i + 2] || close.test(glyphs[i + 2])))
      penalty = 40
    else if (breakAfter.test(g)) penalty = -2.5
    else if (/\s/.test(g)) penalty = cjk ? -9 : -0.5
    else if (/[0-9A-Za-z]/.test(g) && /[0-9A-Za-z]/.test(after)) penalty = 40
    else if (!ends.has(end)) penalty = halves.has(end) ? 5 : raw.length <= 7 ? 36 : 17
    else if (singles.has(end - 1) && singles.has(end)) penalty = 5.5
    else if (/[与给和把跟从往对向被让才没但就不也]/.test(g)) penalty = 4.5
    else if (/[的地得着过们者了]/.test(after)) penalty = 7
    items.push({ text: g, size, penalty })
  }
  return items
}
const tail = (s: string) => (cjkStops.test(s) ? 0.39 : 0)
function measureLine(items: Item[], gap: number) {
  const sums = [0]
  for (const t of items) sums.push(sums.at(-1)! + t.size + gap)
  return (a: number, b: number) => {
    while (a < b && /^\s+$/.test(items[a].text)) a++
    while (b > a && /^\s+$/.test(items[b - 1].text)) b--
    return b === a ? 0 : sums[b] - sums[a] - gap - tail(items[b - 1].text)
  }
}

// Score entire reflows rather than breaking at each possible right edge.
// Kinsoku, phrase boundaries, and an even silhouette all affect the score.
function balance(
  items: Item[],
  length: number,
  depth: number,
  sizeCap: number,
  cjk: boolean,
  leading: number
) {
  const n = items.length
  const gap = cjk ? 0.012 : 0
  const measure = measureLine(items, gap)
  const full = measure(0, n)
  const chars = [0]
  for (const t of items) chars.push(chars.at(-1)! + (eastAsian.test(t.text) ? 1 : 0))
  const avoidSingle = cjk && chars[n] >= 3
  const onlyEastAsian = cjk && !items.some((i) => /[\p{Number}\p{Script=Latin}]/u.test(i.text))
  const result = { lines: [''], size: 0, score: -Infinity }
  // Long OCR paragraphs are rare. Bound the work for untrusted model output.
  if (n > 115) {
    const perRow = Math.max(1, Math.ceil(Math.sqrt(((n * length) / depth) * leading)))
    const lines: string[] = []
    let longest = 0
    for (let i = 0; i < n;) {
      let j = Math.min(n, i + perRow)
      if (j < n) while (j > i + Math.ceil(perRow * 0.65) && items[j - 1].penalty > 2) j--
      longest = Math.max(longest, measure(i, j))
      lines.push(
        items
          .slice(i, j)
          .map((t) => t.text)
          .join('')
          .trim()
      )
      i = j
    }
    return { lines, size: Math.min(sizeCap, length / longest, depth / (lines.length * leading)), score: 0 }
  }
  const ideal = Math.sqrt((full * depth) / (length * leading))
  const count = Math.min(n, Math.max(3, Math.ceil(ideal * 1.65 + 2)))
  for (let rows = 1; rows <= count; rows++) {
    const target = full / rows
    const heightLimit = depth / (rows * leading - 0.13)
    if (rows > 1 && Math.min(sizeCap, heightLimit) < result.size * 0.72) break
    const cap = Math.max(target * 1.75, target + 2.25)
    let prev = new Float64Array(n + 1).fill(Infinity)
    prev[0] = 0
    const path: number[][] = []
    for (let r = 1; r <= rows; r++) {
      const next = new Float64Array(n + 1).fill(Infinity)
      const trace: number[] = []
      // A short top/bottom and slightly wider centre fit an oval balloon.
      const aim =
        rows >= 3 ? target * (1 + 0.11 * Math.cos(((r - (rows + 1) / 2) * 2 * Math.PI) / rows)) : target
      for (let b = r === rows ? n : r; b <= n - rows + r; b++) {
        for (let a = b - 1; a >= r - 1; a--) {
          const w = measure(a, b)
          if (w > cap && a < b - 1) break
          if (!Number.isFinite(prev[a]) || w <= 0) continue
          const units = chars[b] - chars[a]
          const orphan =
            onlyEastAsian && !units
              ? 115
              : avoidSingle && units === 1
                ? b === n
                  ? 24
                  : 14
                : w < Math.min(target * 0.68, 2.45) && n >= 4 && b === n
                  ? 14
                  : 0
          const cost = prev[a] + (w - aim) ** 2 + orphan + (b === n ? 0 : items[b - 1].penalty)
          if (cost < next[b]) {
            next[b] = cost
            trace[b] = a
          }
        }
      }
      path.push(trace)
      prev = next
    }
    if (!Number.isFinite(prev[n])) continue
    const lines: string[] = []
    let longest = 0,
      b = n
    for (let r = rows - 1; r >= 0; r--) {
      const a = path[r][b]
      longest = Math.max(longest, measure(a, b))
      lines.unshift(
        items
          .slice(a, b)
          .map((i) => i.text)
          .join('')
          .trim()
      )
      b = a
    }
    const size = Math.min(sizeCap, heightLimit, length / longest)
    const score =
      Math.pow(size / sizeCap, 0.83) * 100 -
      Math.max(-2, prev[n] / rows) * 2.35 -
      Math.abs(rows - ideal) * 0.7 -
      rows * 1.18
    if (score > result.score) Object.assign(result, { lines, size, score })
  }
  return result
}

export function typeset(b: Block, target: string, box: Box, aspect: number) {
  const vertical = isVertical(b, target, aspect)
  const cjk = fitsCjk(target, b.zh)
  const w = box[2] - box[0],
    h = (box[3] - box[1]) * aspect
  const text = b.zh.trim()
  const shout = /[!！]{1,}|[⁉‼]/u.test(text) && text.length < 24
  const normal = (cjk ? (text.length < 5 ? 33 : text.length < 12 ? 29 : 26) : 23) * (shout ? 1.1 : 1)
  // Let a short cry fill a large burst. Normal dialogue keeps its regular size.
  const cap = cjk && shout && text.length <= 6 ? clamp(Math.min(w, h) * 0.245, normal, 62) : normal
  const leading = cjk ? 1.19 : 1.14
  const length = (vertical ? h : w) * 0.957,
    depth = (vertical ? w : h) * 0.966
  const paragraphs = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  if (!text) return { lines: [], size: 0, leading, cjk, vertical, shout }
  // Preserve manual line breaks. Extra wrapping of a single long line is
  // allowed, but no two user lines are merged.
  const parts = paragraphs.map((p) =>
    balance(tokens(p, cjk, vertical), length, depth / paragraphs.length, cap, cjk, leading)
  )
  const lines = parts.flatMap((p) => p.lines)
  const size = Math.min(...parts.map((p) => p.size), depth / (lines.length * leading - 0.13))
  return { lines, size, leading, cjk, vertical, shout }
}
