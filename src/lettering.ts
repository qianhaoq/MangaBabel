import type { PrintSample } from './printSample'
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
  if (b.box && CJK.test(target) && b.fixedBox && b.flow === 'vertical' && /^[…―—.。\s]+$/u.test(b.zh))
    return true
  if (!b.box || !fitsCjk(target, b.zh)) return false
  const [l, t, r, d] = b.box
  if (b.flow) return b.flow === 'vertical'
  if (b.vertical) return true
  if (/[ぁ-ヿ]/u.test(b.text || '') && !b.zh.includes('\n') && (d - t) * aspect > (r - l) * 1.02) return true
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
      /(?:第?[〇一二三四五六七八九十百千万几两\d]+[个把条只位本张场话章节秒分钟页册次种天年月日遍句倍击颗块段名口点声步岁剑])|(?:这|那|哪|每)[个把条只位本张场种股段样么些里时次天句话]|[怎这那]么办|一下[子去来]?|[上下起过回出进][去来]|[谁你我他她它自]们|自己|[的得地][人事话]|[小有到]时候|[\p{Script=Han}]{2}[率]/gu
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
    // In vertical print a short number or a pair of emphasis marks shares
    // one square. Keep both the line breaker and CSS on that same advance.
    const number =
      vertical &&
      /^[0-9]$/.test(g) &&
      !/[0-9]/.test(glyphs[i - 1] || '') &&
      (!/[0-9]/.test(glyphs[i + 1] || '') || !/[0-9]/.test(glyphs[i + 2] || ''))
    const emphasis = vertical && /^[!?！？]$/.test(g) && /^[!?！？]$/.test(glyphs[i + 1] || '')
    if (emphasis || (number && /[0-9]/.test(glyphs[i + 1] || ''))) g += glyphs[++i]
    end += g.length
    const after = glyphs[i + 1] || ''
    const pause = g === '……'
    const size = number || emphasis ? 1 : pause ? 1.42 : g === '——' ? 2 : advance(g, cjk, vertical)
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
  leading: number,
  expected = 0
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
  const count = Math.min(n, Math.max(3, expected, Math.ceil(ideal * 1.65 + 2)))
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
      (expected ? Math.min(2, Math.abs(rows - expected)) * 11 : 0) -
      rows * 1.18
    if (score > result.score) Object.assign(result, { lines, size, score })
  }
  return result
}

export function typeset(
  b: Block,
  target: string,
  box: Box,
  aspect: number,
  sample?: PrintSample,
  refine = false
) {
  const vertical = isVertical(b, target, aspect)
  const cjk = fitsCjk(target, b.zh)
  const w = box[2] - box[0],
    h = (box[3] - box[1]) * aspect
  const text = b.zh.trim()
  const shout = /[!！]{1,}|[⁉‼]/u.test(text) && text.length < 24
  const normal = (cjk ? (text.length < 5 ? 33 : text.length < 12 ? 29 : 26) : 23) * (shout ? 1.1 : 1)
  const verticalPrint = vertical && cjk
  const japanese = verticalPrint && (b.flow === 'vertical' || /[ぁ-ヿ]/u.test(b.text || ''))
  const matched = japanese || (cjk && (!!b.flow || (!!sample && sample.lines >= 2 && !b.fixedFlow)))
  const physical =
    matched &&
    sample &&
    (!b.lines || Math.abs(sample.lines - b.lines) <= 1) &&
    (!b.lines || sample.em <= ((vertical ? w : h) / b.lines) * 1.22)
      ? sample
      : undefined
  const desired = matched ? physical?.lines || b.lines || 0 : 0
  const graphic = b.kind === 'effect' || b.kind === 'display'
  const leading = matched ? clamp((physical?.lead || 1.34) * 0.95, 1.15, 1.43) : cjk ? 1.19 : 1.14
  const inset = matched && !graphic ? 0.921 : 0.957
  const length = (vertical ? h : w) * inset,
    depth = (vertical ? w : h) * (matched ? 0.93 : 0.966)
  const normalCap = cjk && shout && text.length <= 6 ? clamp(Math.min(w, h) * 0.245, normal, 62) : normal
  const estimate = desired
    ? depth / (desired * leading - 0.12)
    : Math.sqrt((w * h) / (Math.max(2, text.length) * 1.44))
  // The width of the printed ink is a little less than one ideograph's
  // advance. Fit the translation to that size, shrinking only when needed.
  const printed = physical ? physical.em * 1.08 : estimate
  let cap = matched
    ? clamp(
        printed,
        physical ? Math.min(18, normalCap) : Math.min(normalCap, estimate) * 0.85,
        graphic ? 52 : b.bold ? 116 : 86
      )
    : normalCap
  // Small readings mixed with regular ideographs bias the measured em
  // toward ruby. Use spare room in short, unpinned paper dialogue only.
  if (
    refine &&
    verticalPrint &&
    !b.fixedFlow &&
    !b.fixedBox &&
    !graphic &&
    physical &&
    desired >= 2 &&
    cap < 24 &&
    text.length <= 8
  ) {
    const fill = Math.min(length / Math.ceil(text.length / desired), depth / (desired * leading))
    cap = Math.max(cap, Math.min(fill * 0.84, cap * 1.4, 28))
  }
  // A spoken count is read in one breath. A tiny amount of downsizing
  // is preferable to putting a single numeral in the next column.
  const spokenCount =
    refine &&
    verticalPrint &&
    !b.fixedFlow &&
    !graphic &&
    /^(?:[一二三四五六七八九十〇\d][、·]){1,3}[一二三四五六七八九十〇\d][…！!。]*$/u.test(text) &&
    length >= text.length * 19
  const header =
    verticalPrint &&
    !b.fixedFlow &&
    !graphic &&
    (b.heading && text.startsWith(b.heading)
      ? b.heading + (text.slice(b.heading.length).match(/^[，。：；！？、]+/u)?.[0] || '')
      : !text.includes('\n') && physical && physical.heading > 1
        ? text.match(/^[^、。！？，：；…]{2,10}(?:[，。：；]|(?=\s))/u)?.[0] || ''
        : '')
  const emphasized = header && text.length > header.length + 2 ? header : ''
  const headerRatio = emphasized ? Math.max(1.15, physical?.heading || 1.2) : 1
  const headerDepth = emphasized ? cap * headerRatio * leading : 0
  const paragraphs = text
    .slice(emphasized.length)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  if (!text) return { lines: [], size: 0, leading, cjk, vertical, shout, headerRatio: 1, emphasized: '' }
  // Preserve manual line breaks. Extra wrapping of a single long line is
  // allowed, but no two user lines are merged.
  const parts = paragraphs.map((p) =>
    balance(
      tokens(p, cjk, vertical).map((t) => (spokenCount ? { ...t, penalty: 140 } : t)),
      length,
      (depth - Math.min(headerDepth, depth * 0.42)) / paragraphs.length,
      cap,
      cjk,
      leading,
      paragraphs.length === 1 ? Math.max(0, desired - Number(!!emphasized)) : 0
    )
  )
  const lines = parts.flatMap((p) => p.lines)
  const headingUnits =
    split(emphasized).reduce((n, g) => n + (/\s/u.test(g) ? 0.36 : 1), 0) - tail(emphasized)
  const headingLimit = emphasized ? length / (headingUnits * headerRatio) : Infinity
  const size = Math.min(
    headingLimit,
    ...parts.map((p) => p.size),
    depth / ((lines.length + (emphasized ? headerRatio : 0)) * leading - 0.13)
  )
  if (emphasized) lines.unshift(emphasized)
  return { lines, size, leading, cjk, vertical, shout, headerRatio, emphasized }
}

// A text detector sometimes assigns a single paper balloon to both halves
// of an exchange. Reserve disjoint space for the two deliveries without
// changing the stored OCR, order or any manually positioned region.
export function separateDeliveries(blocks: Block[]) {
  const result = blocks.slice()
  const adjustable = (b: Block) =>
    b.box &&
    b.zh.trim() &&
    !b.angle &&
    !b.fixedBox &&
    !b.solid &&
    b.kind !== 'display' &&
    b.kind !== 'effect' &&
    b.kind !== 'logo' &&
    b.text?.trim() !== b.zh.trim()
  for (let i = 0; i < result.length; i++) {
    if (!adjustable(result[i])) continue
    for (let j = i + 1; j < result.length; j++) {
      if (!adjustable(result[j])) continue
      const a = result[i].box!,
        b = result[j].box!
      const dx = Math.min(a[2], b[2]) - Math.max(a[0], b[0])
      const dy = Math.min(a[3], b[3]) - Math.max(a[1], b[1])
      if (
        dx < 2 ||
        dy < 2 ||
        dx * dy < 0.1 * Math.min((a[2] - a[0]) * (a[3] - a[1]), (b[2] - b[0]) * (b[3] - b[1]))
      )
        continue
      // Split along the axis that retains the most of the two regions.
      const x = dx / (a[2] - a[0] + b[2] - b[0])
      const y = dy / (a[3] - a[1] + b[3] - b[1])
      const vertical = result[i].flow === 'vertical' && result[j].flow === 'vertical'
      const axis = x <= y * (vertical ? 1.15 : 0.9) ? 0 : 1
      const u = axis + 2
      const reverse =
        a[axis] + a[u] > b[axis] + b[u] || (a[axis] + a[u] === b[axis] + b[u] && vertical && axis === 0)
      const left = reverse ? j : i,
        right = reverse ? i : j
      const first: Box = [...result[left].box!],
        second: Box = [...result[right].box!]
      const lenA = first[u] - first[axis],
        lenB = second[u] - second[axis]
      const cut = first[axis] + ((second[u] - first[axis]) * lenA) / (lenA + lenB)
      if (cut < first[axis] + lenA * 0.42 || cut > second[u] - lenB * 0.42) continue
      first[u] = Math.min(first[u], cut)
      second[axis] = Math.max(second[axis], cut)
      result[left] = { ...result[left], box: first }
      result[right] = { ...result[right], box: second }
    }
  }
  return result
}

// A model can call a piece of hand lettering "dialogue". On detailed art,
// an inaccurate rectangle would erase part of the drawing, then leave half
// the original word behind. Check the actual backing before erasing.
export function hasArtBackdrop(pixels: Uint8ClampedArray, block?: Block, aspect = 1) {
  let paper = 0,
    dark = 0,
    colour = 0
  const n = pixels.length / 4
  if (n < 24) return false
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i],
      g = pixels[i + 1],
      b = pixels[i + 2],
      sum = r + g + b
    if (sum > 705) paper++
    if (sum < 84) dark++
    if (Math.max(r, g, b) - Math.min(r, g, b) > 28) colour++
  }
  // Very broad one-column marks are often a misread piece of a figure
  // behind lettering. Check the estimated square advances, too.
  let uncertain = false
  if (block?.box && block.face === 'hand' && block.flow === 'vertical' && block.lines === 1) {
    const [l, t, r, d] = block.box
    const glyphs = block.text.match(/[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}]/gu)?.length || 0
    uncertain = glyphs * (r - l) > (d - t) * aspect * 3.2
  }
  return paper < n * (uncertain ? 0.67 : 0.5) && (dark < n * 0.8 || colour > n * 0.08)
}

// A moved box may contain no ink. Preserve decorative pauses in fixed boxes
// only when the scan shows the corresponding dash and dots in reading order.
export function equivalentPause(b: Block, scan?: Pick<ImageData, 'data' | 'width' | 'height'>) {
  if (b.keepBase || b.fixedFlow || b.solid || !b.text || !b.zh) return false
  const norm = (s: string) =>
    s
      .normalize('NFKC')
      .replace(/\s/g, '')
      .replace(/[―—]+/g, '—')
      .replace(/\.{2,}/g, '…')
  const a = norm(b.text)
  if (!/^(?:—…?|…—?)$/u.test(a) || a !== norm(b.zh)) return false
  if (!b.fixedBox) return true
  if (!scan || !b.box || b.angle || !b.flow) return false
  const { width, height, data } = scan
  const [l, t, r, d] = b.box.map((v, i) => Math.round((v * (i % 2 ? height : width)) / 1000))
  const vertical = b.flow === 'vertical'
  const length = vertical ? d - t : r - l
  const across = vertical ? r - l : d - t
  if (across < 5 || length < 2 * across) return false
  const sample = (u: number, v: number) =>
    data[4 * ((t + (vertical ? u : v)) * width + l + (vertical ? v : u)) + 1]
  const runs: number[] = []
  let run = 0
  for (let u = 0; u < length; u++) {
    const border = (sample(u, 0) + sample(u, across - 1)) / 2
    let contrast = 0
    for (let v = Math.floor(across * 0.2); v < Math.ceil(across * 0.8); v++)
      if (Math.abs(sample(u, v) - border) > 95) contrast++
    if (contrast >= Math.max(1, across * 0.08)) run++
    else if (run) {
      runs.push(run)
      run = 0
    }
  }
  if (run) runs.push(run)
  if (a.includes('—')) {
    const dash = a.startsWith('—') ? runs.shift() : runs.pop()
    if (!dash || dash < Math.max(across * 1.4, length * 0.36)) return false
  }
  if (!a.includes('…')) return runs.length === 0
  return (
    runs.length >= 2 &&
    runs.length <= 6 &&
    runs.every((n) => n <= across * 1.1) &&
    Math.max(...runs) <= Math.min(...runs) * 2
  )
}

// Separating axes of an upright note and a rotated caption. Angles refer
// to CSS pixels, so vertical page units must be adjusted by the aspect ratio.
export function noteOverlaps(note: number[], fixed: number[], angle: number, aspect: number) {
  const a = (angle * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a)
  const x = (note[0] + note[2] - fixed[0] - fixed[2]) / 2
  const y = ((note[1] + note[3] - fixed[1] - fixed[3]) * aspect) / 2
  const w = (note[2] - note[0]) / 2,
    h = ((note[3] - note[1]) * aspect) / 2
  const u = (fixed[2] - fixed[0]) / 2,
    v = ((fixed[3] - fixed[1]) * aspect) / 2
  const cos = Math.abs(c),
    sin = Math.abs(s)
  const epsilon = 0.01
  return (
    Math.abs(x) < w + u * cos + v * sin - epsilon &&
    Math.abs(y) < h + v * cos + u * sin - epsilon &&
    Math.abs(x * c + y * s) < u + w * cos + h * sin - epsilon &&
    Math.abs(y * c - x * s) < v + h * cos + w * sin - epsilon
  )
}

// Keep brush lettering in the art and place a translation along its edge.
export function graphicNotes(
  blocks: Block[],
  target: string,
  aspect: number,
  placement?: (source: Box, candidate: Box) => number,
  refine = false,
  baseNotes?: ReadonlyMap<string, Box>
) {
  const result = Object.assign(new Map<string, Box>(), { unplaced: new Set<string>() })
  const attached = (b: Block) => !b.fixedBox && !b.solid && (b.kind === 'effect' || b.kind === 'display')
  const occupied = blocks.flatMap((b) => (b.box && !attached(b) ? [b.box] : []))
  const reserved = blocks.flatMap((b) =>
    b.box && !attached(b) && (b.keepBase || b.fixedBox || b.fixedFill)
      ? [{ box: b.box, angle: b.angle || 0 }]
      : []
  )
  const drawings = blocks.flatMap((b) => (b.box && attached(b) ? [b.box] : []))
  if (baseNotes)
    for (const b of blocks) {
      const fixed = b.keepBase && baseNotes.get(b.id)
      if (fixed) {
        result.set(b.id, fixed)
        occupied.push(fixed)
        reserved.push({ box: fixed, angle: 0 })
      }
    }
  const blocked = (note: Box) => reserved.some(({ box, angle }) => noteOverlaps(note, box, angle, aspect))
  const overlap = (a: Box, b: Box) =>
    Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) *
    Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]))
  for (const b of blocks) {
    if (!b.box || !attached(b) || !b.zh.trim() || result.has(b.id)) continue
    const [l, t, r, d] = b.box
    const norm = (s: string) => s.normalize('NFKC').replace(/\s/g, '')
    if (norm(b.zh) === norm(b.text)) continue
    const vertical = isVertical(b, target, aspect)
    const count = split(b.zh).length
    const fine = refine && !b.keepBase
    const em = fine
      ? clamp(0.27 * Math.min(r - l, (d - t) * aspect), 24, 31)
      : clamp(0.29 * Math.min(r - l, (d - t) * aspect), 26, 39)
    const lineLength = vertical ? (d - t) * aspect : r - l
    const lines = clamp(Math.ceil((count * em) / Math.max(lineLength, 175)), 1, 3)
    const along = clamp(
      Math.ceil(count / lines) * em * 1.1,
      em * 1.3,
      Math.max(200, Math.min(410, lineLength))
    )
    const depth = em * 1.3 * lines
    const w = Math.min(984, vertical ? depth : along),
      h = Math.min(988, (vertical ? along : depth) / aspect)
    const x = (l + r - w) / 2,
      y = (t + d - h) / 2
    const sides = [
        [l - w - 6, y],
        [r + 6, y],
      ],
      ends = [
        [x, d + 4],
        [x, t - h - 4],
      ]
    // Try sliding along the drawing too. The centre of each side may be
    // occupied while its corners still have space for a short translation.
    const offsets = vertical ? [...sides, ...ends] : [...ends, ...sides]
    offsets.push(
      ...sides.flatMap(([u]) => [
        [u, t],
        [u, d - h],
      ]),
      ...ends.flatMap(([, v]) => [
        [l, v],
        [r - w, v],
      ])
    )
    if (fine) {
      // Scan along the perimeter instead of always annotating at mid-height.
      // Several nearby options can be in the same panel but on different
      // sides of a figure. Include a second track behind a narrow silhouette.
      for (const step of [0, em * 0.82]) {
        for (let f = 0; f <= 1; f += 0.125) {
          const sy = t + (d - h - t) * f,
            sx = l + (r - w - l) * f
          offsets.push(
            [l - w - 5 - step, sy],
            [r + 5 + step, sy],
            [sx, t - h - 4 - step / aspect],
            [sx, d + 4 + step / aspect]
          )
        }
      }
    }
    const exterior = offsets.length
    if (fine && r - l > w * 1.3 && d - t > h * 0.91) {
      for (let col = 0; col <= 7; col++)
        for (let row = 0; row <= 5; row++)
          offsets.push([l - w * 0.48 + ((r - l - w * 0.04) * col) / 7, t + ((d - t - h) * row) / 5])
    }
    let best: Box = b.box,
      lowest = Infinity
    for (const [i, [u, v]] of offsets.entries()) {
      const a = clamp(u, 8, 992 - w),
        p = clamp(v, 6, 994 - h)
      const option: Box = [a, p, a + w, p + h]
      // A panel boundary can cost more than any soft collision penalty.
      // Author-locked text must never be traded for a lower panel score.
      if (fine && blocked(option)) continue
      const penalty = (set: Box[]) =>
        set.reduce((x, k) => x + overlap(k, option) / Math.min(w * h, (k[2] - k[0]) * (k[3] - k[1])), 0)
      const risk = placement?.(b.box, option) || 0
      const internal = i >= exterior
      if (internal && risk > 28) continue
      const cost =
        penalty(occupied) * 400 +
        penalty(internal ? drawings.filter((q) => q !== b.box) : drawings) * 45 +
        (internal ? 6 : 0) +
        Math.hypot(a - u, (p - v) * aspect) * 0.15 +
        (fine
          ? Math.hypot(a - x, (p - y) * aspect) * 0.024 + (i >= 12 ? 1 : 0) + (i >= 48 ? 1.2 : 0)
          : i * 2) +
        risk
      if (cost < lowest) {
        lowest = cost
        best = option
      }
    }
    // A very large sound may contain usable white space between strokes.
    // When the border is busy, look inside and slightly beyond the drawing
    // at a glyph-dependent resolution. A compact version is a last resort.
    // Bound the grid on full-page sounds and reject anything on detailed art.
    if (fine && placement && lowest > 34 && count >= 2) {
      const other = drawings.filter((q) => q !== b.box)
      const cols = clamp(Math.ceil(((r - l) / em) * 1.55), 12, 22)
      const rows = clamp(Math.ceil((((d - t) * aspect) / em) * 1.55), 20, 24)
      for (const scale of count > 2 ? [1, 0.82] : [1]) {
        const mw = w * scale,
          mh = h * scale
        for (let col = 0; col <= cols; col++)
          for (let row = 0; row <= rows; row++) {
            const a = clamp(l - mw / 2 + ((r - l) * col) / cols, 8, 992 - mw)
            const p = clamp(t - mh / 2 + ((d - t) * row) / rows, 6, 994 - mh)
            const option: Box = [a, p, a + mw, p + mh]
            if (
              blocked(option) ||
              occupied.some((q) => overlap(q, option) > 0) ||
              other.some((q) => overlap(q, option) > 0)
            )
              continue
            const risk = placement(b.box, option)
            if (risk > 35) continue
            const cost =
              6 +
              (1 - scale) * 36 +
              Math.hypot(a + mw / 2 - (l + r) / 2, (p + mh / 2 - (d + t) / 2) * aspect) * 0.024 +
              risk
            if (cost < lowest) {
              best = option
              lowest = cost
            }
          }
      }
    }
    if (lowest === Infinity) {
      const basic = baseNotes?.get(b.id)
      if (basic && !blocked(basic)) best = basic
      else {
        result.unplaced.add(b.id)
        continue
      }
    }
    occupied.push(best)
    result.set(b.id, best)
  }
  return result
}

// Prefer a quiet patch in the same panel. Look for a long dark rule with
// a light edge between a drawing and a proposed label. A face or text can
// have sharp edges too, but usually not along a continuous straight line.
export function notePlacement(
  { width, height, data }: Pick<ImageData, 'width' | 'height' | 'data'>,
  refine = false,
  dialogues: Block[] = []
) {
  const lum = new Uint8Array(width * height)
  for (let i = 0; i < lum.length; i++) lum[i] = data[i * 4 + 1]
  // Wide black gutters often blend into dark hair or night skies and
  // have no bright edge at the point where a short local probe crosses.
  const horizontal = new Uint32Array(height),
    vertical = new Uint32Array(width),
    whiteRows = new Uint32Array(height),
    whiteCols = new Uint32Array(width)
  if (refine)
    for (let i = 0; i < lum.length; i++)
      if (lum[i] < 52) {
        horizontal[Math.floor(i / width)]++
        vertical[i % width]++
      } else if (lum[i] > 231) {
        whiteRows[Math.floor(i / width)]++
        whiteCols[i % width]++
      }
  // If OCR puts the anchor inside a white gutter, both neighbouring
  // panels are separated from it by a black rule. Forbid the gutter
  // itself and still rank the actual paper on either side.
  function gutters(white: Uint32Array, black: Uint32Array, span: number) {
    const gap = new Uint8Array(white.length)
    if (refine)
      for (let i = 1; i < white.length; i++) {
        if (white[i] < span * 0.95) continue
        const start = i
        while (i < white.length && white[i] >= span * 0.95) i++
        if (i - start < 3 || i - start > white.length * 0.085) continue
        let a = start - 1,
          b = i
        while (a > 0 && start - a <= 3 && black[a] < span * 0.84) a--
        while (b < black.length - 1 && b - i < 3 && black[b] < span * 0.84) b++
        if (black[a] >= span * 0.84 && black[b] >= span * 0.84) gap.fill(1, a, b + 1)
      }
    return gap
  }
  const rows = gutters(whiteRows, horizontal, width),
    columns = gutters(whiteCols, vertical, height)
  const px = (b: Box) => b.map((v, i) => Math.round((v * (i % 2 ? height : width)) / 1000))
  const neighbours = refine ? dialogues.flatMap((b) => (b.box && b.kind === 'effect' ? [px(b.box)] : [])) : []
  const reserved = new Uint8Array(refine ? lum.length : 0)
  if (refine && dialogues.length) {
    // Reserve the enclosing paper, not just the printed part of a speech
    // bubble. Otherwise its empty tail is an attractive place for a sound.
    const queue = new Int32Array(lum.length)
    const seen = new Uint8Array(lum.length)
    for (const b of dialogues) {
      if (!b.box || b.kind === 'effect' || b.kind === 'display' || b.kind === 'logo') continue
      const [l, t, r, d] = px(b.box)
      for (let y = t + 2; y < d; y += 6)
        for (let x = l + 2; x < r; x += 6) {
          const seed = y * width + x
          if (lum[seed] < 220 || seen[seed]) continue
          let end = 1,
            hits = 0
          queue[0] = seed
          seen[seed] = 1
          const push = (at: number) => {
            if (!(seen[at] || lum[at] < 213)) {
              queue[end++] = at
              seen[at] = 1
            }
          }
          for (let i = 0; i < end; i++) {
            const k = queue[i],
              col = k % width,
              row = Math.floor(k / width)
            if (col >= l && col < r && row >= t && row < d) hits++
            if (col) push(k - 1)
            if (col + 1 < width) push(k + 1)
            if (row) push(k - width)
            if (row + 1 < height) push(k + width)
          }
          if (hits > 0.22 * (d - t) * (r - l) && end < Math.min(lum.length * 0.19, (d - t) * (r - l) * 5.6)) {
            for (let j = 0; j < end; j++) reserved[queue[j]] = 1
          }
        }
    }
  }
  // At a corner a symmetric probe can miss a rule that starts or
  // ends at the label. Follow it in either direction into the panel.
  const margin = (x: number, y: number) => {
    if (lum[y * width + x] > 68) return false
    const left = x < width * 0.19
    if (!left && x < width * 0.81) return false
    for (const dir of [-1, 1]) {
      let hits = 0
      for (let j = 0; j < 48; j += 3) {
        const r = (y + j * dir) * width + x
        if (lum[r] < 80 && lum[r + (left ? -5 : 5)] > 235) hits++
      }
      if (hits >= 14) return true
    }
    return false
  }
  const tones = new Map<Box, number>()
  const rule = (p: number, step: number, across: number) => {
    if (lum[p] > 66) return false
    for (const sign of [-1, 1]) {
      let hits = 0
      for (let j = -24; j <= 24; j += 3) {
        const i = p + j * across
        if (lum[i] <= 80 && lum[i + sign * step * 4] > 235) hits++
      }
      if (hits >= 15) return true
    }
    return false
  }
  return (source: Box, candidate: Box) => {
    const [l, t, r, b] = px(candidate)
    const [x, y, u, v] = px(source)
    const cx = Math.round((l + r) / 2),
      cy = Math.round((t + b) / 2)
    const mx = Math.round((x + u) / 2),
      my = Math.round((y + v) / 2)
    let crossing = false,
      separation = 0
    if (refine) {
      for (let j = t; j <= b; j++) if (rows[j] || horizontal[j] > 0.84 * width) return 1400
      for (let i = l; i <= r; i++) if (columns[i] || vertical[i] > 0.89 * height) return 1400
      // A group of nearby, aligned sounds is a better clue than the
      // texture of the paper when the detected centre lies on the gutter.
      if (rows[my] || columns[mx])
        for (const [left, top, right, bottom] of neighbours) {
          const a = (left + right) / 2,
            z = (top + bottom) / 2
          if (Math.hypot(mx - a, my - z) > width * 0.37) continue
          if (
            (rows[my] &&
              !rows[Math.round(z)] &&
              Math.abs(z - my) < height * 0.135 &&
              (z - my) * (cy - my) < 0) ||
            (columns[mx] &&
              !columns[Math.round(a)] &&
              Math.abs(a - mx) < width * 0.135 &&
              (a - mx) * (cx - mx) < 0)
          )
            separation += 12
        }
      if (!rows[my])
        for (let j = Math.min(my, t); j <= Math.max(my, b); j++) if (horizontal[j] > 0.84 * width) return 750
      if (!columns[mx])
        for (let i = Math.min(mx, l); i <= Math.max(mx, r); i++) if (vertical[i] > 0.89 * height) return 750
    }
    if (!rows[my])
      for (let j = Math.max(4, Math.min(t, my)); j <= Math.min(height - 5, Math.max(b, my)); j++)
        if (cx > 24 && cx < width - 24 && rule(j * width + cx, width, 1)) {
          crossing = true
          break
        }
    if (!columns[mx])
      for (let i = Math.max(4, Math.min(l, mx)); i <= Math.min(width - 5, Math.max(r, mx)); i++)
        if ((cy > 24 && cy < height - 24 && rule(cy * width + i, 1, width)) || (refine && margin(i, cy))) {
          crossing = true
          break
        }
    if (refine) {
      // A small region containing a face can have a low average edge
      // density. Score both the whole patch and its busiest subregion.
      const cells = new Float32Array(9)
      const counts = new Float32Array(9)
      let sum = 0,
        total = 0,
        lo = 255,
        hi = 0,
        onText = 0
      for (let j = Math.max(2, t); j < Math.min(b, height - 2); j += 2) {
        for (let i = Math.max(2, l); i < Math.min(r, width - 2); i += 2) {
          const k = j * width + i,
            v = lum[k]
          onText += reserved[k]
          const peak = Math.max(v, lum[k - 2], lum[k + 2], lum[k - 2 * width], lum[k + 2 * width])
          const base = Math.min(v, lum[k - 2], lum[k + 2], lum[k - 2 * width], lum[k + 2 * width])
          const score = Math.min(1, (peak - base) / 100) + (v < 72 ? 0.25 : 0)
          const cell = Math.floor((3 * (j - t)) / (b - t)) * 3 + Math.floor((3 * (i - l)) / (r - l))
          cells[cell] += score
          counts[cell]++
          lo = Math.min(lo, v)
          hi = Math.max(hi, v)
          total++
          sum += score
        }
      }
      // A bright, isolated patch against a dark drawing can be the
      // highlight of a face. Prefer a quiet area of similar tone.
      if (!tones.has(source)) {
        let ink = 0,
          n = 0
        for (let j = y; j < v; j += Math.max(1, Math.floor((v - y) / 12)))
          for (let i = x; i < u; i += Math.max(1, Math.floor((u - x) / 12))) {
            ink += lum[j * width + i]
            n++
          }
        tones.set(source, ink / Math.max(n, 1))
      }
      // Saturate near white so the label cannot improve its score
      // merely by touching a black contour on the same sheet.
      const jump = hi > 225 ? Math.max(0, 122 - tones.get(source)!) : 0
      const worst = Math.max(...cells.map((v, i) => v / Math.max(1, counts[i])))
      return (
        Math.min(separation, 36) +
        jump +
        (onText > total * 0.18 ? 520 : 0) +
        (crossing ? 160 : 0) +
        (sum / Math.max(total, 1)) * 85 +
        worst * 23 +
        Math.min(7, (hi - lo) / 34)
      )
    }
    let detail = 0,
      n = 0
    for (let j = t; j < b; j += 3)
      for (let i = l; i < r; i += 3) {
        const k = j * width + i
        if (Math.abs(lum[k] - lum[k + 1]) + Math.abs(lum[k] - lum[k + width]) > 66) detail++
        n++
      }
    return (crossing ? 70 : 0) + (detail / Math.max(n, 1)) * 35
  }
}

// The actual font may differ from the planned one. These rectangles come from
// the rendered lines, measured relative to the centre of the unscaled stack.
// Try preserving type size and moving the stack in free paper before shrinking.
// A poor mask must not drive the text down to unreadable sizes.
export function fitPaper(
  contour: import('./balloon').PaperContour,
  lines: Box[],
  width: number,
  height: number,
  stackWidth: number,
  stackHeight: number,
  scale: number,
  baseline: number
) {
  const { cols, rows, blocked } = contour
  const stride = cols + 1
  const px = cols / width,
    py = rows / height
  const assess = (factor: number, x: number, y: number) => {
    let total = 0,
      outside = 0
    for (const line of lines) {
      const l = clamp(Math.floor((width / 2 + x + line[0] * factor) * px), 0, cols)
      const t = clamp(Math.floor((height / 2 + y + line[1] * factor) * py), 0, rows)
      const r = clamp(Math.ceil((width / 2 + x + line[2] * factor) * px), l, cols)
      const b = clamp(Math.ceil((height / 2 + y + line[3] * factor) * py), t, rows)
      total += (r - l) * (b - t)
      outside +=
        blocked[b * stride + r] - blocked[b * stride + l] - blocked[t * stride + r] + blocked[t * stride + l]
    }
    return outside / Math.max(1, total)
  }
  const initial = assess(scale, 0, baseline)
  let best = { scale, x: 0, y: baseline, blocked: initial }
  if (!initial || lines.length > 24) return best
  let cost = initial * 40
  for (const factor of [1, 0.97, 0.94, 0.9, 0.86, 0.82]) {
    const shrink = 1 - factor
    if (shrink > cost) break
    const s = scale * factor
    const roomX = Math.min(width * 0.14, Math.max(0, (width - stackWidth * s) * 0.5))
    const roomY = Math.min(height * 0.14, Math.max(0, (height - stackHeight * s) * 0.5))
    for (const x of [0, -roomX / 2, roomX / 2, -roomX, roomX]) {
      for (const y of [baseline, 0, -roomY / 2, roomY / 2, -roomY, roomY]) {
        const motion = 0.32 * (Math.abs(x / width) + Math.abs((y - baseline) / height))
        if (shrink + motion >= cost) continue
        const ratio = assess(s, x, y)
        const score = ratio * 40 + shrink + motion
        if (score < cost) {
          best = { scale: s, x, y, blocked: ratio }
          cost = score
        }
      }
    }
  }
  return best
}
