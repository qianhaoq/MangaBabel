import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { promises as fs, existsSync } from 'node:fs'
import path from 'node:path'
import { AppError, check, dataDir } from './common.mjs'
import * as store from './store.mjs'

// Bump with any change to the layout surface, segmentation, fonts or compositing.
export const collectionRevision = 'a-1.4.0-09'
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
const sizeLimit = 8_500_000
const msg = '本地精修暂不可用，原图和已保存的译文不受影响。'
const incomplete = () => new AppError(msg, 503)
const current = '这页的译文已更改，请重新打开。'
const root = path.join(dataDir, 'editions')
const live = path.join(root, collectionRevision)
const spool = path.join(live, '.work')
const fresh = () => new AppError(current, 409)

function createProcess(runtime, code) {
  let child, pending, idle
  const stop = () => {
    clearTimeout(idle)
    const prev = child
    child = undefined
    if (prev && !prev.killed) prev.kill()
    pending?.reject(incomplete())
  }
  function start() {
    const env = {
      PATH: '/usr/bin:/bin',
      HOME: process.env.HOME,
      LANG: 'en_US.UTF-8',
      OMP_NUM_THREADS: '4',
      OPENBLAS_NUM_THREADS: '1',
    }
    const proc = spawn(
      path.join(runtime, 'python/bin/python3.12'),
      ['-IB', path.join(code, 'worker.py'), path.join(runtime, 'weights')],
      {
        shell: false,
        env,
        cwd: spool,
        stdio: ['pipe', 'pipe', 'ignore'],
        windowsHide: true,
      }
    )
    child = proc
    const lost = () => {
      if (child === proc) stop()
    }
    proc.once('error', lost)
    proc.once('exit', lost)
    proc.stdin.on('error', lost)
    createInterface({ input: proc.stdout }).on('line', (line) => {
      if (proc !== child) return
      try {
        const event = JSON.parse(line)
        if (!pending || pending.id !== event.id) return lost()
        if (event.ok === true) pending.resolve()
        else {
          // The Python side transmits only exception class, stage and source line.
          if (/^\w+$/.test(event.stage)) console.warn('A rendering failed', event.stage, event.line)
          pending.reject(incomplete())
        }
      } catch {
        lost()
      }
    })
  }
  function run(id) {
    clearTimeout(idle)
    if (!child) start()
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(stop, 100_000)
      function settle(fn) {
        return (value) => {
          clearTimeout(timeout)
          pending = null
          if (child) idle = setTimeout(stop, 90_000)
          fn(value)
        }
      }
      pending = { id, resolve: settle(resolve), reject: settle(reject) }
      child.stdin.write(id + '\n')
    })
  }
  return { run, stop }
}

export function printable(page) {
  return (
    !!page?.translatedAt &&
    ['zh-Hans', 'zh-Hant', 'yue-Hant'].includes(page.target) &&
    page.blocks.some((b) => b.box && b.zh.trim())
  )
}
function snapshot(id, idx, target, version, background = false) {
  check(/^[a-f0-9]{24}$/.test(id) && Number.isSafeInteger(idx) && idx > 0, '无效页码')
  // A bridge translation may use a temporary target without changing the
  // active reader. Interactive consumers still require the active locale.
  const cfg = store.settings()
  check((background || cfg.target === target) && cfg.collection !== false, current, 409)
  const p = store.pageInfo(id, idx, target)
  check(p && p.version === version, current, 409)
  check(printable(p), '只对已保存、有字框的中文译稿进行精修。', 422)
  check(
    p.width > 0 && p.height > 0 && p.width * p.height <= sizeLimit && Math.max(p.width, p.height) <= 5200,
    '原页超出本机精修范围，保留基础排字。',
    422
  )
  const bytes = store.imageBytes(id, idx)
  const key = sha(
    JSON.stringify([
      collectionRevision,
      id,
      idx,
      p.target,
      p.version,
      p.width,
      p.height,
      sha(bytes),
      p.blocks,
    ])
  )
  const folder = path.join(live, id, idx + '-' + target)
  return { id, idx, target, version, bytes, page: p, key, folder, background, dir: path.join(folder, key) }
}
const still = (s) => {
  const check = snapshot(s.id, s.idx, s.target, s.version, s.background)
  if (check.key !== s.key) throw fresh()
}
async function existing(s) {
  try {
    const meta = JSON.parse(await fs.readFile(path.join(s.dir, 'ready.json'), 'utf8'))
    if (meta.key !== s.key || meta.revision !== collectionRevision) return
    for (const k of ['result', 'paper']) {
      if ((await fs.stat(path.join(s.dir, k + '.png'))).size !== meta[k].length) return
    }
    return meta
  } catch {
    return undefined
  }
}
async function trim(dir, limit) {
  try {
    const files = []
    let bytes = 0
    for (const ent of await fs.readdir(dir, { withFileTypes: true })) {
      if (!ent.isFile()) continue
      const file = path.join(dir, ent.name),
        st = await fs.stat(file)
      files.push({ file, st })
      bytes += st.size
    }
    for (const row of files.sort((a, b) => a.st.mtimeMs - b.st.mtimeMs)) {
      if (bytes <= limit) break
      await fs.rm(row.file, { force: true })
      bytes -= row.st.size
    }
  } catch {
    /* The next render may already have evicted these files. */
  }
}
function describe(s, meta, blocks) {
  const entries = Object.entries(meta.layout || {})
  const byMode = {}
  const review = []
  const zones = []
  for (const [id, v] of entries) {
    const n = Number(id),
      block = meta.blocks[id]
    check(Number.isSafeInteger(n) && s.page.blocks[n - 1] && block, '字块索引不匹配。', 422)
    check(
      v.script.replace(/\s/g, '') === s.page.blocks[n - 1].zh.replace(/\s/g, ''),
      '排字与定稿不一致。',
      422
    )
    byMode[block.mode] = (byMode[block.mode] || 0) + 1
    if (block.mode === 'art' || block.uncovered > 0.08 || v.softPressure > 0.05) review.push(n)
    zones.push({ index: n, box: v.box, mode: block.mode })
  }
  for (const [id, guard] of Object.entries(meta.guards || {})) {
    const index = Number(id)
    check(
      Number.isInteger(index) && s.page.blocks[index - 1] && !meta.layout?.[id],
      '不一致的修底记录。',
      422
    )
    const [x, y, w, h] = guard.box
    zones.push({ index, box: [x, y, x + w, y + h], mode: guard.mode })
    byMode[guard.mode] = (byMode[guard.mode] || 0) + 1
    if (guard.mode !== 'paper-rule') review.push(index)
  }
  for (const b of blocks) if (b.inferred && !review.includes(Number(b.key))) review.push(Number(b.key))
  for (const [id, cell] of Object.entries(meta.blocks || {})) {
    if (cell.uncertain && !review.includes(Number(id))) review.push(Number(id))
  }
  return {
    revision: collectionRevision,
    key: s.key,
    target: s.target,
    version: s.version,
    count: zones.length,
    unboxed: meta.unboxed || [],
    methods: byMode,
    review,
    zones,
    hotspots: blocks.map((b) => {
      const index = Number(b.key),
        precise = meta.layout?.[b.key]?.box || meta.guards?.[b.key]?.hotspot
      const box = precise ? precise.map((v, i) => (1000 * v) / (i % 2 ? s.page.height : s.page.width)) : b.box
      return { index, box, angle: precise ? 0 : b.angle }
    }),
  }
}
function response(s, record, hit) {
  const { result, paper, ...attrs } = record
  const url =
    '/api/books/' + s.id + '/edition/' + s.idx + '?target=' + s.target + '&v=' + s.version + '&key=' + s.key
  return { ...attrs, cached: hit, src: url, background: url + '&layer=paper' }
}

// Single-flight native compositor. Every page is a transaction. A failed job
// never replaces either a reader's live draft or an older valid raster.
export function createCollection(options) {
  const { plate, code, runtime, inspect } = options || {}
  const available =
    !!plate &&
    !!code &&
    !!runtime &&
    [
      path.join(code, 'worker.py'),
      path.join(runtime, 'python/bin/python3.12'),
      ...[
        'ctd.onnx',
        'anime-manga-big-lama.pt',
        'NotoSansSC-VF.ttf',
        'NotoSerifSC-VF.ttf',
        'LXGWWenKai-Medium.woff2',
      ].map((k) => path.join(runtime, 'weights', k)),
    ].every((k) => existsSync(k))
  const worker = available ? createProcess(runtime, code) : null
  const inflight = new Map(),
    deleting = new Set()
  let chain = Promise.resolve(),
    closed = false
  const start = available
    ? fs
        .mkdir(spool, { recursive: true, mode: 0o700 })
        .then(async () => {
          for (const item of await fs.readdir(spool)) {
            if (/^page-[a-zA-Z0-9_-]{6,64}$/.test(item))
              await fs.rm(path.join(spool, item), { force: true, recursive: true })
          }
          return true
        })
        .catch(() => false)
    : false
  async function compose(id, idx, target, version, key) {
    if (closed || !(await start)) throw incomplete()
    const s = snapshot(id, idx, target, version, true)
    if (s.key !== key) throw fresh()
    const work = await fs.mkdtemp(path.join(spool, 'page-'))
    try {
      const { blocks, layers } = await plate.capture(s.page, s.bytes)
      if (closed) throw incomplete()
      const input = {
        width: s.page.width,
        height: s.page.height,
        book: id,
        blocks,
        sha: {},
        audit: !!inspect,
      }
      for (const k of ['A', 'paper', 'src', 'text']) {
        input.sha[k] = sha(layers[k])
        await fs.writeFile(path.join(work, k + '.png'), layers[k], { mode: 0o600 })
      }
      await fs.writeFile(path.join(work, 'request.json'), JSON.stringify(input), { mode: 0o600 })
      if (closed) throw incomplete()
      await worker.run(path.basename(work))
      const meta = JSON.parse(await fs.readFile(path.join(work, 'meta.json'), 'utf8'))
      const record = describe(s, meta, blocks)
      const staging = path.join(work, 'ready')
      await fs.mkdir(staging, { mode: 0o700 })
      for (const name of ['result', 'paper']) {
        const source = path.join(work, 'out-' + name + '.png')
        const bytes = await fs.readFile(source)
        check(
          bytes.readUInt32BE(16) === input.width && bytes.readUInt32BE(20) === input.height,
          '成稿尺寸不符。',
          422
        )
        record[name] = { length: bytes.length, sha: sha(bytes) }
        await fs.rename(source, path.join(staging, name + '.png'))
      }
      await fs.writeFile(path.join(staging, 'ready.json'), JSON.stringify(record), { mode: 0o600 })
      if (inspect) await inspect({ work, staging, record, meta, input, page: s.page, bytes: s.bytes })
      if (closed) throw incomplete()
      still(s)
      await fs.mkdir(s.folder, { recursive: true, mode: 0o700 })
      if (!(await existing(s))) {
        await fs.rm(s.dir, { recursive: true, force: true })
        await fs.rename(staging, s.dir)
      }
      for (const prev of await fs.readdir(s.folder)) {
        if (prev !== key && /^[0-9a-f]{64}$/.test(prev))
          await fs.rm(path.join(s.folder, prev), { force: true, recursive: true })
      }
      await trim(path.join(spool, 'features', s.id), 256 * 1024 ** 2)
      still(s)
      return response(s, record, false)
    } finally {
      await fs.rm(work, { force: true, recursive: true }).catch(() => {})
    }
  }
  async function render(id, idx, target, version, signal, background = false) {
    signal?.throwIfAborted()
    if (closed || !available || deleting.has(id)) throw incomplete()
    const s = snapshot(id, idx, target, version, background)
    const hit = await existing(s)
    signal?.throwIfAborted()
    if (closed || deleting.has(id)) throw incomplete()
    if (hit) {
      still(s)
      return response(s, hit, true)
    }
    const key = s.key
    if (!inflight.has(key)) {
      check(inflight.size < 16, '精修队列已满，请稍后再试。', 429)
      const op = { id, started: false, users: 0, removed: false }
      const next = chain
        .then(() => {
          if (!op.users || op.removed || deleting.has(id)) throw incomplete()
          op.started = true
          return compose(id, idx, target, version, key)
        })
        .catch((e) => {
          if (e instanceof AppError) throw e
          console.warn('A rendering unavailable', e.code || e.name)
          throw incomplete()
        })
        .finally(() => {
          if (inflight.get(key) === op) inflight.delete(key)
        })
      op.promise = next
      inflight.set(key, op)
      chain = next.then(
        () => {},
        () => {}
      )
    }
    // Independent consumers may share a page. Dropping one reader must
    // not cancel a second reader, print or chapter request for that page.
    const op = inflight.get(key)
    op.users++
    let abort
    try {
      const cancelled =
        signal &&
        new Promise((_, reject) => {
          abort = () => reject(new AppError('已停止精修。', 499))
          signal.addEventListener('abort', abort, { once: true })
        })
      const result = await (cancelled ? Promise.race([op.promise, cancelled]) : op.promise)
      still(s)
      return result
    } finally {
      if (abort) signal.removeEventListener('abort', abort)
      op.users--
      if (!op.users && !op.started && inflight.get(key) === op) inflight.delete(key)
    }
  }
  async function image(id, idx, target, version, key, layer) {
    check(available && !closed, '收藏级引擎未启用。', 503)
    const s = snapshot(id, idx, target, version)
    if (s.key !== key) throw fresh()
    check(['paper', 'result'].includes(layer), '无效图层')
    const meta = await existing(s)
    check(meta, '精修图层已过期。', 409)
    const data = await fs.readFile(path.join(s.dir, layer + '.png'))
    if (sha(data) !== meta[layer].sha) {
      await fs.rm(s.dir, { recursive: true, force: true })
      throw fresh()
    }
    still(s)
    return data
  }
  async function purge(id) {
    if (!/^[a-f0-9]{24}$/.test(id)) return
    deleting.add(id)
    try {
      const wait = []
      for (const op of inflight.values())
        if (op.id === id) {
          op.removed = true
          if (op.started) wait.push(op.promise)
        }
      await Promise.allSettled(wait)
      for (const tag of await fs.readdir(root).catch(() => [])) {
        if (!/^a-[a-zA-Z0-9.-]+$/.test(tag)) continue
        for (const dir of [path.join(root, tag, id), path.join(root, tag, '.work', 'features', id)])
          await fs.rm(dir, { recursive: true, force: true })
      }
    } finally {
      deleting.delete(id)
    }
  }
  async function close() {
    closed = true
    plate?.close()
    worker?.stop()
    await chain
  }
  return { status: { available, revision: collectionRevision }, render, image, purge, close }
}
