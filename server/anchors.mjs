import { paperIslands } from './panels.mjs'

const width = (b) => b[2] - b[0]
const height = (b) => b[3] - b[1]
const area = (b) => Math.max(0, width(b)) * Math.max(0, height(b))
const intersect = (a, b) => [
  Math.max(a[0], b[0]),
  Math.max(a[1], b[1]),
  Math.min(a[2], b[2]),
  Math.min(a[3], b[3]),
]
const bounds = (glyphs) => [0, 1, 2, 3].map((i) => (i < 2 ? Math.min : Math.max)(...glyphs.map((g) => g[i])))
const percentile = (values, q) => values.sort((a, b) => a - b)[Math.floor((values.length - 1) * q)]
const gap = (a, b, axis) => Math.abs(a[axis] + a[axis + 2] - b[axis] - b[axis + 2]) * 0.5

// Facing balloons sometimes share paper at a narrow neck. Split on an
// unusually wide gutter, taking the actual character pitch into account.
function clusters(glyphs, em) {
  if (glyphs.length < 4) return [glyphs]
  for (const axis of [1, 0]) {
    const ordered = glyphs.slice().sort((a, b) => a[axis] - b[axis])
    let right = ordered[0][axis + 2]
    for (let j = 1; j < ordered.length; j++) {
      const space = (ordered[j][axis] - right) / em
      // In Japanese a second, shorter lobe may start right below the first.
      // Require a sideways step as well as a break across every column.
      const step =
        axis === 1 &&
        space > 0.4 &&
        j >= 5 &&
        ordered.length - j >= 5 &&
        gap(bounds(ordered.slice(0, j)), bounds(ordered.slice(j)), 0) > em * 1.45
      if (step || space > (axis ? 1.85 : 1.39)) {
        return [ordered.slice(0, j), ordered.slice(j)].flatMap((row) => clusters(row, em))
      }
      right = Math.max(right, ordered[j][axis + 2])
    }
  }
  return [glyphs]
}

// A narrow gutter with a pronounced baseline step can separate two
// overlapping balloons. Flat spacing between regular columns is smaller.
function connectedColumns(group, em) {
  if (group.length < 8) return [group]
  const sorted = [...group].sort((a, b) => a[0] - b[0])
  let edge = sorted[0][2]
  for (let j = 1; j < sorted.length; j++) {
    const gapWidth = sorted[j][0] - edge
    edge = Math.max(edge, sorted[j][2])
    if (gapWidth < em * 0.94 || j < 4 || sorted.length - j < 4) continue
    const a = sorted.slice(0, j),
      b = sorted.slice(j)
    const first = bounds(a),
      last = bounds(b)
    if (
      Math.abs(first[1] - last[1]) > em * 0.8 &&
      Math.abs(first[3] - last[3]) > em * 0.8 &&
      Math.min(height(first), height(last)) > em * 2
    )
      return [a, b]
  }
  return [group]
}

// Punctuation can be the only thing inside a reaction balloon. The dot
// and stem must both exist and sit inside the same small paper component.
function reaction(parts, paper, fill, w) {
  if (fill < 0.52 || width(paper) > 0.17 * w || height(paper) > 0.18 * w || ![2, 4, 6].includes(parts.length))
    return
  const box = bounds(parts),
    h = height(box)
  if (
    h < w * 0.011 ||
    h > height(paper) * 0.84 ||
    width(box) > width(paper) * 0.84 ||
    gap(paper, box, 0) > width(paper) * 0.24 ||
    gap(paper, box, 1) > height(paper) * 0.22
  )
    return
  const dots = parts.filter(
    (g) =>
      g[1] > box[1] + h * 0.52 &&
      height(g) < h * 0.42 &&
      width(g) > 0.44 * height(g) &&
      width(g) < 1.7 * height(g) &&
      g[4] / area(g) > 0.16
  )
  const stems = parts.filter(
    (g) => height(g) > 0.46 * h && g[1] < box[1] + h * 0.19 && width(g) < h * 0.86 && g[4] > 0.08 * area(g)
  )
  if (dots.length === stems.length && dots.length === parts.length / 2)
    return { box, paper, count: dots.length }
}

// A clipped syllable followed by a vertical ellipsis is often the only
// text on a separate balloon. Three evenly spaced dots are needed to tell
// its single large ink component apart from debris or the balloon's rim.
function hesitatingSyllable(parts, paper, fill, w) {
  if (
    fill < 0.56 ||
    parts.length < 4 ||
    parts.length > 7 ||
    width(paper) > w * 0.17 ||
    height(paper) > w * 0.2
  )
    return
  const sorted = [...parts].sort((a, b) => a[1] - b[1])
  const first = bounds(sorted.slice(0, -3)),
    dots = sorted.slice(-3)
  const em = height(first)
  if (em < w * 0.014 || em > w * 0.065 || width(first) < em * 0.45 || width(first) > em * 1.32) return
  const pitch = gap(dots[0], dots[2], 1) / 2
  const box = bounds(sorted)
  if (
    pitch < em * 0.2 ||
    pitch > em * 0.6 ||
    dots[0][1] < first[3] ||
    dots[0][1] - first[3] > pitch ||
    gap(box, paper, 0) > width(paper) * 0.16 ||
    gap(box, paper, 1) > height(paper) * 0.17
  )
    return
  if (
    dots.every(
      (d, i) =>
        width(d) < pitch * 0.92 &&
        height(d) < pitch * 0.92 &&
        width(d) > pitch * 0.24 &&
        height(d) > pitch * 0.24 &&
        gap(first, d, 0) < em * 0.21 &&
        gap(dots[0], d, 0) < pitch * 0.36 &&
        Math.abs(gap(dots[0], d, 1) - i * pitch) < pitch * 0.27
    )
  )
    return { box, paper, syllable: true }
}
const hesitation = /^[\p{L}](?:…|[.．・]{3})$/u
const intersects = (a, b) => area(intersect(a, b)) / Math.max(1, Math.min(area(a), area(b)))
const lockedLine = (b) => b.fixedBox || b.fixedFlow || b.solid || b.angle
function matchReactions(blocks, boxes, positions, marks, w) {
  const targets = blocks.flatMap((b, i) =>
    boxes[i] &&
    !lockedLine(b) &&
    b.kind === 'dialogue' &&
    (/^[?!！？]{1,3}$/.test(b.text) || (b.flow === 'vertical' && hesitation.test(b.text)))
      ? [i]
      : []
  )
  if (!targets.length) return
  const costs = targets.map((i) =>
    marks.map((m) => {
      if (
        m.syllable
          ? !hesitation.test(blocks[i].text)
          : hesitation.test(blocks[i].text) || m.count !== Array.from(blocks[i].text).length
      )
        return Infinity
      const dx = gap(boxes[i], m.box, 0),
        dy = gap(boxes[i], m.box, 1)
      if (dx > w * 0.145 || dy > w * 0.106) return Infinity
      if (!intersects(boxes[i], m.paper) && Math.min(dx, dy) > w * 0.043) return Infinity
      return Math.hypot(dx, dy) / w
    })
  )
  for (const [row, col] of assignRegions(costs, 0.15)) {
    const { box, paper } = marks[col]
    positions.set(
      targets[row],
      box.map((v, j) => Math.round((v + paper[j]) / 2))
    )
  }
}

// A framed name above a smaller, right-aligned age may be read as two
// separate labels. Only relocate an entire pair when their relative positions,
// shape and number of lines are corroborated by a unique printed plate.
function matchLabelPairs(labels, blocks, boxes, horizontal, positions, w) {
  const free = horizontal.filter((i) => !positions.has(i) && ['display', 'caption'].includes(blocks[i].kind))
  const viable = free.filter((i) => blocks[i].lines === 1)
  const combined = free.filter(
    (i) => blocks[i].lines === 2 && /^[\p{L}・.\s]{2,18}[0-9０-９]{1,3}\s*(歳|才)$/u.test(blocks[i].text)
  )
  const names = viable.filter(
    (i) =>
      width(boxes[i]) > 2 * height(boxes[i]) &&
      /[\p{L}]/u.test(blocks[i].text) &&
      !/[0-9０-９]/.test(blocks[i].text)
  )
  const ages = viable.filter((i) => /^[0-9０-９]{1,3}\s*(歳|才)$/.test(blocks[i].text))
  if (!combined.length && (!ages.length || !names.length)) return
  const options = []
  const pairs = combined.map((i) => [i, i]).concat(ages.flatMap((i) => names.map((j) => [i, j])))
  for (const [age, name] of pairs) {
    const a = boxes[age],
      b = boxes[name]
    if (
      age !== name &&
      (a[1] < b[3] - height(b) * 0.2 ||
        a[1] > b[3] + height(b) * 0.55 ||
        Math.abs(a[2] - b[2]) > width(b) * 0.32 ||
        width(a) > width(b) * 0.74)
    )
      continue
    for (const { box, paper, glyphs } of labels) {
      if (
        gap(box, b, 0) > w * 0.081 ||
        Math.abs(width(box) / width(b) - 1) > 0.36 ||
        (age === name && Math.abs(height(paper) / height(b) - 1) > 0.4) ||
        height(paper) > height(b) * 2.28
      )
        continue
      const cutoff = box[3] - height(box) * 0.37
      const bottom = glyphs.filter((g) => g[1] > cutoff)
      const top = glyphs.filter((g) => g[1] <= cutoff)
      if (bottom.length < 2 || top.length < 3) continue
      const first = bounds(top),
        last = bounds(bottom)
      if (
        first[3] >= last[1] ||
        width(last) > width(first) * 0.65 ||
        last[2] < first[2] - width(first) * 0.18 ||
        height(last) > height(first) * 0.81 ||
        height(last) < height(first) * 0.26
      )
        continue
      const mid = Math.round((first[3] + last[1]) / 2)
      const head = [paper[0] + 3, paper[1] + 2, paper[2] - 3, mid]
      const tail = [Math.round((last[0] + first[0]) / 2), mid, paper[2] - 3, paper[3] - 2]
      options.push({ age, name, head, tail, box, paper })
    }
  }
  if (options.length !== 1) return
  const { age, name, head, tail, box, paper } = options[0]
  if (age === name)
    positions.set(
      name,
      box.map((v, j) => Math.round((v * 2 + paper[j]) / 3))
    )
  else {
    positions.set(age, tail)
    positions.set(name, head)
  }
}

// Several horizontal paragraphs in a single framed article must share
// the paper without absorbing one another. Require every printed row to
// be accounted for, including short headings before the first paragraph.
function matchParagraphs({ paper, rows }, horizontal, boxes, blocks, positions) {
  const members = horizontal
    .filter((i) => !positions.has(i) && blocks[i].lines && intersects(paper, boxes[i]) > 0.78)
    .sort((a, b) => boxes[a][1] - boxes[b][1])
  if (members.length < 2 || members.reduce((n, i) => n + blocks[i].lines, 0) !== rows.length) return
  let start = 0
  const found = []
  for (const i of members) {
    const part = rows.slice(start, start + blocks[i].lines)
    const box = bounds(part)
    if (
      intersects(boxes[i], box) < 0.36 ||
      width(boxes[i]) < width(box) * 0.55 ||
      width(boxes[i]) > width(box) * 1.75
    )
      return
    const pad = Math.max(2, Math.round(height(part[0]) * 0.27))
    found.push([
      i,
      intersect(
        paper,
        box.map((v, j) => (j < 2 ? v - pad : v + pad))
      ),
    ])
    start += part.length
  }
  if (found.some(([, box], i) => i > 0 && box[1] <= found[i - 1][1][3])) return
  for (const [i, box] of found) positions.set(i, box)
}

function typeRegions(data, w, h, labels, marks = [], articles = []) {
  const candidates = []
  paperIslands(data, w, h, (islands, paper, fill) => {
    if (fill < 0.22 || islands.length < 2 || islands.length > 360) return
    const mark = reaction(islands, paper, fill, w) || hesitatingSyllable(islands, paper, fill, w)
    if (mark) marks.push(mark)
    const glyphs = islands.filter(
      (g) => g[4] > w * w * 0.000009 && width(g) < w * 0.115 && height(g) < w * 0.16 && g[4] > area(g) * 0.097
    )
    if (glyphs.length < 2) return
    if (fill > 0.68 && width(paper) > w * 0.48 && glyphs.length >= 30) {
      const rows = []
      for (const g of glyphs.slice().sort((a, b) => a[1] - b[1])) {
        const prev = rows.at(-1)
        if (!prev || g[1] > prev[3]) rows.push(g.slice(0, 4))
        else rows[rows.length - 1] = bounds([prev, g])
      }
      if (rows.length >= 3 && rows.every((r) => width(r) > height(r) * 3 && height(r) > w * 0.01))
        articles.push({ paper, rows })
    }
    if (
      fill > 0.64 &&
      width(paper) > height(paper) * 1.48 &&
      width(paper) < w * 0.6 &&
      height(paper) < h * 0.152 &&
      glyphs.length >= 3 &&
      glyphs.length < 52
    ) {
      const box = bounds(glyphs)
      if (
        width(box) > width(paper) * 0.51 &&
        height(box) > height(paper) * 0.23 &&
        glyphs.reduce((s, g) => s + g[4], 0) > area(box) * 0.093
      )
        labels.push({ box, paper, glyphs })
    }
    const scale = (items) =>
      percentile(
        items.map((g) => Math.max(width(g), height(g))),
        0.72
      )
    for (const group of clusters(glyphs, scale(glyphs)).flatMap((row) => connectedColumns(row, scale(row)))) {
      // Some balloons contain a small portrait beside the final column.
      // A single oversized square in the corner must remain outside the
      // text mask, including when another pass detects the entire paper.
      const size = scale(group)
      const portraits = group.filter(
        (g) => width(g) > size * 2.2 && height(g) > size * 2.2 && g[4] > area(g) * 0.28
      )
      const stamp = portraits.length === 1 && fill > 0.6 && group.length >= 8 ? portraits[0] : null
      const rest = stamp ? group.filter((g) => g[0] >= stamp[2]) : group
      const inset = stamp && rest.length >= group.length - 2 && stamp[1] - bounds(rest)[1] > size * 1.55
      const part = inset ? rest : group
      if (part.length < 2) continue
      const box = bounds(part),
        em = scale(part)
      const density = part.reduce((total, g) => total + g[4], 0) / area(box)
      if (
        density < 0.066 ||
        density > 0.62 ||
        em < w * 0.012 ||
        em > w * 0.095 ||
        width(box) < em * 0.51 ||
        width(box) > w * 0.48 ||
        height(box) < em * 1.1 ||
        height(box) > h * 0.45
      )
        continue
      const main = part.filter(
        (g) => Math.max(width(g), height(g)) >= em * 0.56 && Math.min(width(g), height(g)) >= em * 0.26
      )
      if (main.length < 2 || main.length < part.length * 0.28) continue
      // Include detached kana, ruby text and the last full stop. The same
      // blank margin should never be shared by two neighbouring text masks.
      const pad = em * 0.47
      const rect = intersect(
        paper,
        box.map((v, i) => Math.round(v + (i < 2 ? -pad : pad)))
      )
      if (inset) rect[0] = Math.max(rect[0], stamp[2])
      candidates.push({ box, rect, em, count: main.length, fill, glyphs: part, inset, paper })
    }
  })
  return candidates
}

// On screen tones each outlined column can be a separate thin island of
// white. Link only adjoining strokes of the same measured character pitch.
// Reject broadly spaced shapes, which are more likely to be separate panels.
function outlinedGroups(regions, w, h) {
  const thin = regions.filter((r) => r.fill < 0.49 && width(r.box) / r.em < 1.5 && height(r.box) > 1.8 * r.em)
  const groups = []
  for (const item of thin) {
    const touching = groups.filter((g) =>
      g.some((p) => {
        const m = Math.max(p.em, item.em)
        if (Math.min(p.em, item.em) / m < 0.69) return false
        const x = gap(item.box, p.box, 0),
          y = gap(item.box, p.box, 1)
        const sx = x - (width(item.box) + width(p.box)) / 2
        const sy = y - (height(item.box) + height(p.box)) / 2
        return (
          (x < 0.4 * m && sy >= -0.15 * m && sy < 0.45 * m) ||
          (sy < -1.26 * m && sx >= -0.05 * m && sx < 0.52 * m && Math.abs(item.box[1] - p.box[1]) < 1.54 * m)
        )
      })
    )
    const [head, ...rest] = touching
    if (!head) groups.push([item])
    else {
      head.push(item)
      for (const g of rest) {
        head.push(...g)
        groups.splice(groups.indexOf(g), 1)
      }
    }
  }
  const result = []
  for (const group of groups) {
    if (group.length < 2 || group.length > 15) continue
    const box = bounds(group.map((g) => g.box))
    const em = percentile(
      group.map((c) => c.em),
      0.65
    )
    if (width(box) > w * 0.42 || height(box) > h * 0.46 || width(box) < 1.75 * em) continue
    const rect = intersect(
      [0, 0, w, h],
      box.map((v, k) => Math.round(v + (k < 2 ? -1 : 1) * em * 0.24))
    )
    result.push({ box, em, count: group.reduce((s, p) => s + p.count, 0), rect, outline: true })
  }
  return result
}

function matchCost(line, rect, region, w, collision = false) {
  const { box, em, count } = region
  const dx = gap(box, rect, 0) / w,
    dy = gap(box, rect, 1) / w
  if (dx > (collision ? 0.215 : 0.19) || dy > 0.24) return Infinity
  if (region.outline && line.lines === 1) return Infinity
  const source = Array.from(line.text.replace(/\s/g, '')).length
  if (region.outline && height(box) < height(rect) * 0.58 && count < source * 0.76) return Infinity
  const columns = 1 + (width(box) / em - 1) / 1.29
  const ratio = (count + 1) / (source + 1)
  const cols = (columns + 0.7) / (line.lines + 0.7)
  const long =
    source >= 22 && dx < 0.055 && Math.abs(Math.log(ratio)) < 0.27 && Math.abs(Math.log(cols)) < 0.36
  // A long dialogue may have been assigned too few columns by the
  // transcriber. Require full-length columns and corroborating ink count.
  const dense =
    source >= 16 &&
    dx < 0.15 &&
    dy < 0.05 &&
    cols < 2.45 &&
    ratio > 0.84 &&
    ratio < 1.42 &&
    region.fill > 0.38 &&
    (columns * height(box)) / em < source * 1.65
  if (dy > 0.195 && !long) return Infinity
  if (ratio < 0.41 || ratio > 2.45 || cols < 0.5 || (cols > 1.95 && !dense)) return Infinity
  const proximity = area(intersect(rect, box)) / Math.min(area(rect), area(box))
  const travel = Math.hypot(dx, dy)
  const short =
    (source === 3 &&
      count === 3 &&
      line.lines === 1 &&
      dx < 0.139 &&
      dy < 0.051 &&
      Math.abs(columns - 1) < 0.21 &&
      Math.abs(height(box) / em - 3) < 0.56 &&
      /[!！?？]$/.test(line.text)) ||
    (source === count &&
      count === 2 &&
      line.lines === 1 &&
      region.fill > 0.67 &&
      dx < 0.083 &&
      dy < 0.04 &&
      Math.abs(columns - 1) < 0.25)
  const extraColumn =
    line.lines === 1 &&
    columns > 1.7 &&
    columns < 2.3 &&
    Math.min(dx, dy) < 0.027 &&
    Math.abs(Math.log(ratio)) < 0.4 &&
    width(rect) / width(box) > 0.72 &&
    width(rect) / width(box) < 1.45 &&
    height(rect) / height(box) > 0.75 &&
    height(rect) / height(box) < 1.75
  if (
    !short &&
    !dense &&
    proximity < 0.08 &&
    (source < 4 || count < 4 || (!extraColumn && Math.abs(Math.log(cols)) > 0.43))
  )
    return Infinity
  // A longer string cannot fit on a single short physical line, even when
  // that line happens to sit at the centre of a poor model rectangle.
  const capacity = (columns * height(box)) / em
  if (capacity < source * 0.59 || capacity > source * 3.2) return Infinity
  return (
    travel *
      (long ||
      dense ||
      extraColumn ||
      (collision && dy < 0.07 && Math.abs(ratio - 1) < 0.25 && Math.abs(cols - 1) < 0.25)
        ? 5.1
        : 6.2) +
    (1 - proximity) * 0.39 +
    Math.abs(Math.log(cols)) * 0.56 +
    Math.abs(Math.log(ratio)) * 0.38 +
    0.18 * Math.abs(Math.log(area(rect) / area(region.rect)))
  )
}

function inkColumns(glyphs, em) {
  const lanes = []
  for (const g of glyphs.slice().sort((a, b) => a[0] - b[0])) {
    const prev = lanes.at(-1)
    if (!prev || g[0] - prev[2] > em * 0.15) lanes.push(g.slice(0, 4))
    else lanes[lanes.length - 1] = bounds([prev, g])
  }
  return lanes
}
const cells = (text) => Array.from(text.replace(/\s/g, '').replace(/[?!！？]{2}/g, '!')).length

// Some OCR replies place each vertical column below the previous one.
// Reassemble only when every reported line has its own printed column,
// agreeing in reading order, glyph count, baseline and enclosing paper.
function alignStacked(region, eligible, blocks, boxes, positions, tight) {
  const { box, rect, paper, glyphs, em, fill } = region
  if (!glyphs || fill < 0.55 || width(box) < 3 * em || height(box) < 3 * em) return
  const lanes = inkColumns(glyphs, em).reverse()
  if (
    lanes.length < 3 ||
    lanes.length > 12 ||
    lanes.some((b) => width(b) < em * 0.54 || width(b) > em * 1.4 || b[1] - box[1] > 0.55 * em)
  )
    return
  const members = eligible.filter((i) => {
    const b = boxes[i],
      y = (b[1] + b[3]) / 2
    return (
      !positions.has(i) &&
      blocks[i].kind === 'dialogue' &&
      blocks[i].lines === 1 &&
      b[0] >= paper[0] - em &&
      b[2] <= paper[2] + em &&
      y >= paper[1] - em &&
      y < paper[3] + em * 1.45
    )
  })
  if (members.length !== lanes.length) return
  const stacked = members.some((i, k) => k && gap(boxes[i], boxes[members[k - 1]], 1) > 1.8 * em)
  members.sort((i, j) => (stacked ? boxes[i][1] - boxes[j][1] : boxes[j][0] - boxes[i][0]))
  if (lanes.some((b, k) => Math.abs(height(b) / (em * 1.08) - cells(blocks[members[k]].text)) > 1.2)) return
  const cuts = lanes.slice(1).map((b, k) => Math.round((b[2] + lanes[k][0]) / 2))
  for (const [k, i] of members.entries()) {
    positions.set(i, [
      k < cuts.length ? cuts[k] + 1 : rect[0],
      rect[1],
      k ? cuts[k - 1] - 1 : rect[2],
      Math.min(rect[3], Math.round(lanes[k][3] + em * 0.42)),
    ])
    tight.add(i)
  }
}

// A single uninterrupted balloon can contain two distinct speech runs. A
// split is safe only at a continuous white gutter in the printed columns,
// when the number of glyphs on each side agrees with BOTH transcripts.
function divideSpeech(region, owner, eligible, blocks, boxes, positions) {
  const { box, rect, em, glyphs } = region
  if (!glyphs || width(box) < 1.8 * em || height(box) < 3 * em || blocks[owner].kind !== 'dialogue') return
  const other = eligible.filter(
    (i) =>
      i !== owner &&
      !positions.has(i) &&
      blocks[i].kind === 'dialogue' &&
      intersects(rect, boxes[i]) > 0.22 &&
      gap(box, boxes[i], 1) < height(box) * 0.6
  )
  if (other.length !== 1 || intersects(box, boxes[owner]) < 0.15) return
  const [left, right] = [owner, other[0]].sort(
    (i, j) => boxes[i][0] + boxes[i][2] - boxes[j][0] - boxes[j][2]
  )
  // Adjacent punctuation is typeset together in a single upright cell.
  const lengths = [left, right].map((i) => cells(blocks[i].text))
  const lanes = inkColumns(glyphs, em)
  if (lanes.length < 2 || lanes.some((b) => width(b) < em * 0.45 || width(b) > em * 1.45)) return
  const pitch = em * 1.09
  // A detached interjection can occupy an entire short first column.
  // Its own height and the remaining column must both fit exactly.
  if (lanes.length === 2 && Math.min(...lengths) === 1 && Math.max(...lengths) >= 4) {
    const first = lanes.findIndex((b) => Math.abs(height(b) / pitch - 1) < 0.22)
    if (first < 0 || Math.abs(height(lanes[1 - first]) / pitch - Math.max(...lengths)) > 0.78) return
    const short = lengths[0] === 1 ? left : right
    if (gap(boxes[short], lanes[first], 1) > em || gap(boxes[short], lanes[first], 0) > em * 1.3) return
    const x = Math.round((lanes[0][2] + lanes[1][0]) / 2)
    for (const [k, b] of lanes.entries()) {
      const target = k === first ? short : short === left ? right : left
      positions.set(target, [
        k ? x + 1 : rect[0],
        rect[1],
        k ? rect[2] : x - 1,
        Math.min(rect[3], Math.round(b[3] + em * 0.45)),
      ])
    }
    return
  }
  if (
    Math.min(...lengths) < 3 ||
    gap(boxes[owner], boxes[other[0]], 0) < em * 0.32 ||
    lanes.some((b) => height(b) < em * 1.45)
  )
    return
  let occupied = 0
  const total = lanes.reduce((n, b) => n + height(b) / pitch, 0)
  if (Math.abs(total - lengths[0] - lengths[1]) >= Math.abs(total - Math.max(...lengths))) return
  const candidates = []
  for (let k = 1; k < lanes.length; k++) {
    occupied += height(lanes[k - 1]) / pitch
    const mismatch =
      Math.abs(occupied - lengths[0]) / lengths[0] + Math.abs(total - occupied - lengths[1]) / lengths[1]
    if (mismatch > 0.45) continue
    const cut = Math.round((lanes[k - 1][2] + lanes[k][0]) * 0.5)
    if (cut < boxes[left][0] - em * 2.2 || cut > boxes[right][2] + em * 2.2) continue
    candidates.push(cut)
  }
  if (candidates.length !== 1) return
  const x = candidates[0]
  positions.set(left, [rect[0], rect[1], x - 1, rect[3]])
  positions.set(right, [x + 1, rect[1], rect[2], rect[3]])
}

// All coordinates stay in the source raster. Only automatic, vertical
// Japanese runs with explicit layout metadata can move. A paper region is
// reserved by at most one run, prioritising strong local matches.
export function anchorColumns(data, w, h, blocks, boxes, upright = new Set(), tight = new Set()) {
  const positions = new Map()
  const eligible = blocks.flatMap((b, i) =>
    boxes[i] &&
    b.text &&
    b.lines &&
    !lockedLine(b) &&
    b.flow === 'vertical' &&
    (b.kind === 'caption' || b.kind === 'dialogue') &&
    /[\p{L}\p{N}]/u.test(b.text)
      ? [i]
      : []
  )
  const horizontal = blocks.flatMap((b, i) =>
    boxes[i] &&
    !lockedLine(b) &&
    b.flow === 'horizontal' &&
    b.kind !== 'effect' &&
    b.text &&
    (width(boxes[i]) > height(boxes[i]) || (b.kind === 'dialogue' && b.text.length === 2))
      ? [i]
      : []
  )
  if (!eligible.length && !horizontal.length && !blocks.some((b) => /^[?!！？]{1,3}$/.test(b.text)))
    return positions
  const labels = [],
    articles = [],
    marks = []
  const regions = typeRegions(data, w, h, labels, marks, articles)
  // Two stacked kana are occasionally reported as a horizontal word.
  // A single nearby, well-centred pair of square glyphs overrides this,
  // without changing any manual choice of writing direction.
  for (const i of horizontal) {
    const b = blocks[i]
    if (
      b.kind !== 'dialogue' ||
      b.lines !== 1 ||
      !/^[\p{Script=Hiragana}\p{Script=Katakana}]{2}$/u.test(b.text)
    )
      continue
    const local = regions.filter(
      (r) =>
        r.count === 2 &&
        r.fill > 0.69 &&
        width(r.box) < r.em * 1.15 &&
        height(r.box) > r.em * 1.8 &&
        height(r.box) < r.em * 2.45 &&
        gap(r.box, boxes[i], 0) < r.em &&
        gap(r.box, boxes[i], 1) < r.em * 2.5
    )
    if (local.length === 1) {
      positions.set(i, local[0].rect)
      upright.add(i)
    }
  }
  matchReactions(blocks, boxes, positions, marks, w)
  for (const article of articles) matchParagraphs(article, horizontal, boxes, blocks, positions)
  // Recognise nameplates without absorbing side-by-side labels or a whole
  // paragraph which is split into multiple entries on purpose.
  for (const { paper, box } of labels) {
    const hits = horizontal.filter(
      (i) =>
        area(intersect(boxes[i], paper)) > area(boxes[i]) * 0.24 &&
        width(boxes[i]) > width(box) * 0.64 &&
        gap(paper, boxes[i], 0) < width(paper) * 0.3 &&
        gap(paper, boxes[i], 1) < height(paper) * 0.64
    )
    if (hits.length !== 1 || positions.has(hits[0])) continue
    const i = hits[0]
    positions.set(
      i,
      box.map((v, j) => Math.round((v * 2 + paper[j]) / 3))
    )
  }
  matchLabelPairs(labels, blocks, boxes, horizontal, positions, w)
  // A manually placed block owns its part of the paper. Horizontal plates
  // and vertical columns must never claim the same ink.
  const locked = boxes.filter((box, i) => box && lockedLine(blocks[i]))
  const reserved = locked.concat([...positions.values()])
  const groups = outlinedGroups(regions, w, h)
  // An outline group must be supported by the number of printed columns.
  const joined = groups.filter((g) =>
    eligible.some((i) => blocks[i].lines >= 2 && matchCost(blocks[i], boxes[i], g, w) < 1.68)
  )
  const pool = regions.filter((r) => !joined.some((g) => intersects(r.box, g.box) > 0.85)).concat(joined)
  const choices = pool.filter(
    (region) =>
      !reserved.some(
        (rect) => area(intersect(rect, region.box)) > 0.2 * Math.min(area(rect), area(region.box))
      )
  )
  const taken = new Set()
  for (const r of choices) {
    const before = positions.size
    alignStacked(r, eligible, blocks, boxes, positions, tight)
    if (positions.size > before) taken.add(r)
  }
  const costs = eligible.map((i) => {
    const collision = eligible.some((j) => j !== i && intersects(boxes[i], boxes[j]) > 0.6)
    return choices.map((region) =>
      positions.has(i) || taken.has(region) ? Infinity : matchCost(blocks[i], boxes[i], region, w, collision)
    )
  })
  const assigned = assignRegions(costs, 1.95)
  const planned = new Map(assigned.map(([row, col]) => [eligible[row], choices[col].rect]))
  for (const [row, col] of assigned) {
    const i = eligible[row]
    const candidate = choices[col].rect
    // A second pass may not move a cry onto another balloon when the
    // original locations were disjoint, even if the nearest ink is busy.
    if (
      eligible.some(
        (k) =>
          k !== i &&
          intersects(boxes[i], boxes[k]) < 0.04 &&
          intersects(candidate, boxes[k]) > 0.12 &&
          (!planned.has(k) || intersects(candidate, planned.get(k)) > 0.12) &&
          costs[row][col] > 0.95
      )
    )
      continue
    positions.set(i, candidate)
    if (choices[col].inset) tight.add(i)
  }
  for (const i of eligible) {
    const region = choices.find((r) => r.rect === positions.get(i))
    if (region) divideSpeech(region, i, eligible, blocks, boxes, positions)
  }
  // A large balloon split into two short runs can fail the single-run
  // size check on both. Only accept the pair with an unambiguous gutter.
  for (const r of choices) {
    if (
      !(r.fill > 0.52) ||
      width(r.box) < 3.2 * r.em ||
      [...positions.values()].some((b) => intersects(r.box, b) > 0.18)
    )
      continue
    const pair = eligible.filter((i) => !positions.has(i) && intersects(r.rect, boxes[i]) > 0.22)
    if (pair.length === 2) divideSpeech(r, pair[0], pair, blocks, boxes, positions)
  }
  return positions
}

// Match all lines at once. A locally cheapest pair can steal the only
// plausible balloon from the next line. A private fallback column per row
// lets a line stay at its reported location instead of forcing a bad match.
// Primal-dual minimum cost assignment, with bounded, rectangular input.
export function assignRegions(costs, fallback) {
  if (!Number.isFinite(fallback)) throw new TypeError('Expected a finite fallback cost')
  const rows = costs.length
  const real = costs[0]?.length ?? 0
  if (!rows || !real) return []
  const columns = real + rows
  const prices = new Float64Array(columns + 1)
  const credit = new Float64Array(rows + 1)
  const owner = new Int32Array(columns + 1)
  const back = new Int32Array(columns + 1)
  for (let r = 1; r <= rows; r++) {
    owner[0] = r
    let col = 0
    const seen = new Uint8Array(columns + 1)
    const slack = new Float64Array(columns + 1).fill(Infinity)
    do {
      seen[col] = 1
      const row = owner[col]
      let delta = Infinity,
        best = 0
      for (let k = 1; k <= columns; k++) {
        if (seen[k]) continue
        const value = k <= real ? costs[row - 1][k - 1] : fallback
        const gap = value - credit[row] - prices[k]
        if (gap < slack[k]) {
          slack[k] = gap
          back[k] = col
        }
        if (slack[k] < delta) {
          delta = slack[k]
          best = k
        }
      }
      for (let k = 0; k <= columns; k++) {
        if (seen[k]) {
          credit[owner[k]] += delta
          prices[k] -= delta
        } else slack[k] -= delta
      }
      col = best
    } while (owner[col])
    while (col) {
      const prev = back[col]
      owner[col] = owner[prev]
      col = prev
    }
  }
  const pairs = []
  for (let k = 1; k <= real; k++) {
    const row = owner[k] - 1
    if (row >= 0 && costs[row][k - 1] < fallback) pairs.push([row, k - 1])
  }
  return pairs
}
