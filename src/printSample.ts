import type { Patch } from './retouch'

// Only inspect the strokes already isolated by the paper mask. Panel edges,
// print on the other side of a border and decoration outside the box do not
// contribute to the preferred type size. Sizes are relative to the page.
export type PrintSample = {
  lines: number
  em: number
  lead: number
  heading: number
  bold: boolean
  start?: number
  ink?: string
  face?: 'gothic' | 'mincho'
}
type Track = { start: number; end: number; ink: number; top: number; bottom: number }
const median = (v: number[]) => v.slice().sort((a, b) => a - b)[Math.floor((v.length - 1) / 2)]
const span = (t: Track) => t.end - t.start
const density = (t: Track) => t.ink / (span(t) * (t.bottom - t.top))

// Compare the thickness of sustained horizontal and vertical strokes.
// A stroke must continue beyond the sampled run, so a serif, an isolated
// dot or a halftone pixel does not dominate the result.
function printTraits(
  pixels: Uint8ClampedArray,
  patch: Patch,
  w: number,
  rect: [number, number, number, number],
  em: number
) {
  if (patch.kind !== 'paper' || em < 19) return
  const [l, t, r, d] = rect
  const ink = (p: number) => patch.data[4 * p + 3] > 48 && pixels[4 * p + 1] < 127
  const reach = Math.max(2, Math.round(em * 0.12))
  const channels = [0, 0, 0]
  let count = 0
  const runs = (vertical: boolean) => {
    const values: number[] = []
    const step = vertical ? w : 1,
      side = vertical ? 1 : w
    for (let i = vertical ? l : t; i < (vertical ? r : d); i++) {
      const end = vertical ? d : r
      for (let j = vertical ? t : l; j < end; j++) {
        const k = vertical ? j * w + i : i * w + j
        if (!ink(k)) continue
        let n = 1
        while (j + n < end && ink(k + n * step)) n++
        if (n < em * 0.32) {
          const continues = (p: number) =>
            ink(p) && !ink(p - step) && ink(p + (n - 1) * step) && !ink(p + n * step)
          if (continues(k + reach * side) || continues(k - reach * side)) {
            values.push(n)
            if (!vertical && n > 1) {
              const p = 4 * (k + Math.floor(n / 2))
              if (pixels[p + 1] < 75) {
                for (let c = 0; c < 3; c++) channels[c] += pixels[p + c]
                count++
              }
            }
          }
        }
        j += n - 1
      }
    }
    return values
  }
  const v = runs(false),
    h = runs(true)
  if (Math.min(v.length, h.length) < 42) return
  const thickness = (a: number[]) => a.sort((a, b) => a - b)[Math.floor((a.length - 1) * 0.55)] / em
  const x = thickness(v),
    y = thickness(h)
  const face =
    x >= 0.09 && y >= 0.067 && x / y <= 1.55
      ? 'gothic'
      : x >= 0.09 && y < 0.065 && x / y >= 1.7
        ? 'mincho'
        : undefined
  const inkColor =
    count < 48
      ? undefined
      : '#' +
        channels
          .map((c) =>
            Math.round(c / count)
              .toString(16)
              .padStart(2, '0')
          )
          .join('')
  return { face, ink: inkColor, bold: Math.min(x, y) > 0.125 && Math.max(x, y) > 0.14 } as const
}

export function samplePrint(
  pixels: Uint8ClampedArray,
  patch: Patch,
  w: number,
  rect: [number, number, number, number],
  pageWidth: number,
  vertical: boolean
): PrintSample | undefined {
  if (!['paper', 'reversed'].includes(patch.kind) || patch.coverage < 0.035) return
  const [l, t, r, b] = rect
  const extent = vertical ? r - l : b - t,
    length = vertical ? b - t : r - l
  const tracks: Track[] = []
  for (let j = 0; j < extent; j++) {
    let ink = 0,
      top = length,
      bottom = 0
    for (let k = 0; k < length; k++) {
      const x = l + (vertical ? j : k),
        y = t + (vertical ? k : j)
      const i = (y * w + x) * 4
      if (!patch.data[i + 3]) continue
      const delta =
        patch.kind === 'reversed' ? pixels[i + 1] - patch.data[i + 1] : patch.data[i + 1] - pixels[i + 1]
      if (delta < 96) continue
      ink++
      top = Math.min(top, k)
      bottom = k + 1
    }
    if (ink < Math.max(1, Math.round(length * 0.006))) continue
    const last = tracks.at(-1)
    if (last && j - last.end < Math.max(1, Math.round(pageWidth * 0.0018))) {
      last.end = j + 1
      last.ink += ink
      last.top = Math.min(top, last.top)
      last.bottom = Math.max(bottom, last.bottom)
    } else tracks.push({ start: j, end: j + 1, ink, top, bottom })
  }
  const candidates = tracks.filter(
    (s) => span(s) > pageWidth * 0.007 && span(s) < pageWidth * 0.13 && s.bottom - s.top >= span(s) * 0.6
  )
  if (!candidates.length || candidates.length > 32) return
  const widths = candidates.map(span).sort((a, b) => b - a)
  const typical = widths[Math.floor((widths.length - 1) * 0.38)]
  // Furigana and punctuation often look like additional, very narrow columns.
  const lines = candidates.filter((s) => span(s) >= typical * 0.57 && span(s) <= typical * 1.75)
  if (!lines.length || lines.length > 16) return
  const body = median(lines.map(span))
  const gap = lines.slice(1).map((c, i) => (c.start + c.end - lines[i].start - lines[i].end) / 2)
  const lead = gap.length ? median(gap) / body : 1.24
  const first = vertical ? lines.at(-1)! : lines[0]
  const others = lines.filter((t) => t !== first)
  const ratio = span(first) / body
  const heading =
    vertical &&
    others.length >= 2 &&
    ratio >= 1.12 &&
    density(first) > Math.max(0.29, median(others.map(density)) * 1.32)
      ? Math.min(1.42, ratio)
      : 1
  const tops = lines.map((c) => c.top)
  const aligned = lines.length > 1 && Math.max(...tops) - Math.min(...tops) < body * 0.61
  const traits = printTraits(pixels, patch, w, rect, body)
  return {
    lines: lines.length,
    em: (body * 1000) / pageWidth,
    lead,
    heading,
    face: traits?.face,
    ink: traits?.ink,
    bold: traits?.bold ?? median(lines.map(density)) > 0.37,
    ...(aligned ? { start: Math.max(0, (median(tops) - body * 0.06) / length) } : {}),
  }
}
