// Optional local smoke test. Creates two original speech balloons in memory.
// No cloud keys, browser profile, external manga site, or personal library.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { startWorkspace } from './server-helper.mjs'
import { pause } from '../server/common.mjs'

const server = await startWorkspace()
const api = server.request
let browser

async function waitForJob(id) {
  const end = Date.now() + 290000
  while (Date.now() < end) {
    const j = (await api('jobs')).jobs.find((j) => j.id === id)
    if (j && !['queued', 'running'].includes(j.status)) return j
    await pause(350)
  }
  throw new Error('等待 Qwen 4 响应超时。')
}
async function sample(page, text, lang) {
  const vertical = lang === 'ja'
  await page.setContent(
    '<!doctype html><html><style>body{background:#dfdfdf;margin:0;display:grid;place-items:center;height:100vh}span{display:grid;place-items:center;width:438px;height:508px;background:white;white-space:pre-line;border-radius:45%;border:4px solid black;font:600 39px/1.45 sans-serif;text-align:center}</style><span></span></html>'
  )
  await page.locator('span').evaluate(
    (e, args) => {
      e.innerText = args.text
      if (args.vertical) e.style.writingMode = 'vertical-rl'
    },
    { text, vertical }
  )
  return page.screenshot({ type: 'png' })
}
try {
  const cfg = (await api('state')).settings
  assert.equal(cfg.provider, 'local')
  assert.equal(cfg.model, 'qwen4')
  const state = await api('status')
  assert.ok(
    state.online && state.models.some((m) => /^qwen4(:latest)?$/.test(m.name)),
    '需要先启动 Ollama 并安装 qwen4'
  )
  const verified = await api('verify', 'POST', {})
  assert.match(verified.translation, /\p{Script=Han}/u)
  console.log('Qwen 4 文本', verified.translation)
  const polished = await api('text', 'POST', {
    expected: cfg,
    lang: 'en',
    content: ['Now what?', 'Good thing we have wings.'],
    revisions: ['现在应该怎么去做呢？', '我们拥有翅膀，这是一件好事。'],
  })
  assert.equal(polished.blocks.length, 2)
  assert.ok(polished.blocks.every((b) => /\p{Script=Han}/u.test(b.zh) && !b.box))
  console.log(
    'Qwen 4 多句润色',
    polished.blocks.map((b) => b.zh)
  )
  browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }
  )
  const page = await browser.newPage({ viewport: { width: 650, height: 820 } })
  const first = await sample(page, 'HURRY UP!\nTHE TRAIN IS\nLEAVING!', 'en')
  const second = await sample(page, '待って！\nまだ間に合うよ！', 'ja')
  const en = await api('books', 'POST', { title: '日出站台', lang: 'en' })
  const ja = await api('books', 'POST', { title: '次の駅', lang: 'ja' })
  const prefix = (b) => 'books/' + b.id
  await api(prefix(en) + '/images', 'POST', first)
  await api(prefix(en) + '/images', 'POST', first)
  await api(prefix(ja) + '/images', 'POST', second)
  await api(prefix(en) + '/pages/1', 'PUT', {
    blocks: [{ text: 'HURRY UP!', zh: '快点儿。', box: [240, 310, 720, 450] }],
    version: 1,
  })
  const whole = await api(prefix(en) + '/translate', 'POST', { mode: 'chapter' })
  const region = await api(prefix(ja) + '/translate', 'POST', { mode: 'region', box: [150, 185, 850, 815] })
  const complete = await waitForJob(whole.id)
  const cropped = await waitForJob(region.id)
  assert.equal(complete.status, 'completed', complete.error)
  assert.equal(cropped.status, 'completed', cropped.error)
  assert.equal(complete.done, 2)
  const enPages = (await api(prefix(en) + '/translations')).pages
  assert.equal(enPages.length, 2)
  assert.equal(enPages[0].blocks[0].zh, '快点儿。')
  assert.equal(enPages[0].engine, '手动校对')
  const jpPages = (await api(prefix(ja) + '/translations')).pages
  for (const result of [enPages[1], jpPages[0]]) {
    assert.equal(result.engine, 'qwen4')
    assert.ok(result.blocks.some((b) => b.box && /\p{Script=Han}/u.test(b.zh)))
    console.log(result.blocks.map((b) => b.text + ' → ' + b.zh).join(' '))
  }
  const next = await api(prefix(en) + '/translate', 'POST', { mode: 'chapter' })
  assert.equal((await waitForJob(next.id)).status, 'completed')
  const saved = (await api(prefix(en) + '/translations')).pages
  assert.deepEqual(
    saved.map((s) => s.version),
    enPages.map((s) => s.version)
  )
  console.log('本地整话、框选与续译验证通过，已校对页面保持不变。')
} finally {
  await browser?.close()
  await server.close()
}
