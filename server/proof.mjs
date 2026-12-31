import { runModel } from './translate.mjs'
const comparable = (s) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, '')
const digits = (s) =>
  (
    s
      .normalize('NFKC')
      .replace(/(?<=\d),(?=\d{3})/g, '')
      .match(/\d+(?:\.\d+)?/g) || []
  )
    .sort()
    .join(',')
const missing = (terms, b) => {
  const matched = terms.filter(
    (t) => t.source.length > 1 && comparable(b.text).includes(comparable(t.source))
  )
  return matched.filter(
    (t) =>
      !comparable(b.zh).includes(comparable(t.target)) &&
      !matched.some(
        (s) =>
          s.source.length > t.source.length &&
          comparable(s.source).includes(comparable(t.source)) &&
          comparable(b.zh).includes(comparable(s.target))
      )
  )
}
export function reasons(b, terms, target) {
  const result = []
  if (!b.zh || !b.text || b.kind === 'effect' || b.kind === 'display') return result
  if (digits(b.text) !== digits(b.zh) && (digits(b.text) || digits(b.zh))) result.push('数值')
  if (target.startsWith('zh') && /指折り|有数|屈指|少なくとも|までに|以下|以上|未満|に過ぎない/.test(b.text))
    result.push('程度')
  if (target.startsWith('zh') && /指折り|有数|屈指/.test(b.text) && /屈指可数|寥寥|很少/.test(b.zh))
    result.push('范围')
  if (target.startsWith('zh') && /[ぁ-んァ-ヶ]/.test(b.zh)) result.push('假名')
  if (missing(terms, b).length) result.push('术语')
  if (b.address && (!b.renderedAddress || !b.zh.includes(b.renderedAddress))) result.push('称呼')
  if (target.startsWith('zh') && /[?？]/.test(b.text) && !/[?？吗么呢嘛哪]/.test(b.zh)) result.push('疑问')
  if (
    /わけでは|なくは|ないと|わけじゃ|じゃない|しか.{1,10}ない|てはいけ|ないで|とは限ら|はずが|not (?:like|just|until)|unless\b/i.test(
      b.text
    )
  )
    result.push('否定')
  return result
}

// At most one text-only review per eligible chapter page. It cannot move
// a balloon or invalidate a good first pass when a provider is unavailable.
export async function verifyMeanings(blocks, story, { book, terms, settings, signal }, review = runModel) {
  const candidates = blocks
    .filter(
      (b) => reasons(b, terms, settings.target).length > 0 && b.text.length <= 400 && b.zh.length <= 400
    )
    .slice(0, 10)
  if (!candidates.length) return blocks
  const audit = (story.review = { checked: candidates.map((b) => b.id), changes: [], pending: [] })
  let result
  try {
    result = await review({
      book,
      settings,
      terms,
      content: candidates.map((b) => b.text),
      revisions: candidates.map((b) => b.zh),
      turns: blocks.slice(0, 28).map((b) => [b.speaker || '', b.listener || '', b.text.slice(0, 100)]),
      story: { hint: story.hint },
      signal,
    })
  } catch {
    signal?.throwIfAborted()
    audit.unavailable = true
    audit.pending = audit.checked
    return blocks
  }
  const updated = blocks.map((b) => {
    const i = candidates.indexOf(b)
    if (i < 0) return b
    const zh = result[i]?.zh
    if (!zh) {
      audit.pending.push(b.id)
      return b
    }
    if (zh === b.zh) return b
    const proposed = { ...b, zh }
    const before = reasons(b, terms, settings.target)
    const safe =
      zh.length <= Math.max(18, b.zh.length * 1.6) &&
      zh.length >= b.zh.length * 0.5 &&
      !(digits(zh) !== digits(b.zh) && digits(zh) !== digits(b.text)) &&
      (!b.heading || zh.startsWith(b.heading)) &&
      !reasons(proposed, terms, settings.target).some((r) => !before.includes(r)) &&
      !terms.some((t) => b.zh.includes(t.target) && !zh.includes(t.target)) &&
      !blocks.some((p) => p !== b && p.text !== b.text && zh === p.zh && zh.length >= 5)
    if (!safe) {
      audit.pending.push(b.id)
      return b
    }
    audit.changes.push(b.id)
    return proposed
  })
  for (const b of updated)
    if (
      audit.checked.includes(b.id) &&
      !audit.pending.includes(b.id) &&
      reasons(b, terms, settings.target).some((s) => ['数值', '术语', '假名', '范围', '称呼'].includes(s))
    )
      audit.pending.push(b.id)
  return updated
}
