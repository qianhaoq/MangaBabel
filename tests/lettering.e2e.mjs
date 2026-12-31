import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { startWorkspace } from './server-helper.mjs'
import { mockProvider } from './fake-provider.mjs'

test('首页取本书原图，嵌字跟随缩放，选择性润色只更新已选草稿', async (t) => {
  const service = await startWorkspace({ empty: false })
  const backend = await mockProvider({
    polish: (rows) =>
      rows.map(([id, , draft]) => ({
        text: id,
        zh: id === '1' ? '没赶上末班船。' : id === '2' ? '这下怎么办？' : draft,
      })),
  })
  t.after(async () => {
    backend.close()
    await service.close()
  })
  const api = service.request
  await api('settings', 'PUT', {
    provider: 'custom',
    model: 'mock-writer',
    visionModel: 'mock-vision',
    endpoint: backend.url,
    target: 'zh-Hans',
  })
  const b = (await api('state')).books[0]
  const key = 'books/' + b.id + '/translations'
  const original = (await api(key)).pages[0].blocks
  const browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }
  )
  t.after(() => browser.close())
  const p = await browser.newPage({ viewport: { width: 1400, height: 920 } })
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  const button = (name) => p.getByRole('button', { name, exact: true }).first()
  p.setDefaultTimeout(7500)
  await p.goto(service.base)
  const art = p.locator('.issue-frame img'),
    jacket = p.locator('.issue-book img')
  await expect(art).toBeVisible()
  assert.equal(await art.evaluate((n) => n.src), await jacket.evaluate((n) => n.src))
  for (const [width, height] of [
    [375, 790],
    [966, 825],
    [1422, 900],
  ]) {
    await p.setViewportSize({ width, height })
    const box = await p.locator('.featured').boundingBox(),
      cover = await jacket.boundingBox()
    assert.ok(cover.x >= box.x && cover.x + cover.width <= box.x + box.width)
    assert.ok(cover.y >= box.y && cover.y + cover.height <= box.y + box.height)
    const action = await p.locator('.hero-actions .btn.dark').boundingBox()
    assert.ok(action.x + action.width < cover.x)
  }
  await button('阅读中文版').click()
  await expect(p.locator('.ink-zh')).toHaveCount(4)
  await p.evaluate(() => document.fonts.ready)
  assert.ok(await p.evaluate(() => document.fonts.check('500 20px "Manga Dialogue"')))
  const flow = () =>
    p
      .locator('.letter-stack')
      .evaluateAll((nodes) => nodes.map((n) => Array.from(n.children, (s) => s.textContent)))
  const first = await flow()
  await button('放大').click()
  await expect(p.getByTitle('还原缩放')).toHaveText('120%')
  assert.deepEqual(await flow(), first)
  await expect(p.locator('.ink-zh[data-kind=paper]')).toHaveCount(4)
  await button('校对译文').click()
  await button('润色本页').click()
  await p.keyboard.press('Escape')
  await expect(p.locator('dialog')).toHaveCount(0)
  assert.equal(backend.calls.length, 0)
  await button('润色本页').click()
  await button('生成建议').click()
  await expect(p.locator('.polish-review label')).toHaveCount(2)
  await p.getByRole('checkbox', { name: '第 1 条对白' }).uncheck()
  await button('采用 1 条').click()
  await expect(p.getByLabel('译文 1', { exact: true })).toHaveValue(original[0].zh)
  await expect(p.getByLabel('译文 2', { exact: true })).toHaveValue('这下怎么办？')
  assert.deepEqual((await api(key)).pages[0].blocks, original)
  await button('保存校对').click()
  await expect(p.locator('.tx-foot')).toContainText('已保存')
  assert.deepEqual(
    (await api(key)).pages[0].blocks,
    original.map((bl, i) => (i === 1 ? { ...bl, zh: '这下怎么办？' } : bl))
  )
  assert.deepEqual(errors, [])
})

test('对白框重叠时能逐个定位，拖开后自动解除提示并保持译文', async (t) => {
  const service = await startWorkspace({ empty: false })
  t.after(() => service.close())
  const api = service.request
  const book = (await api('state')).books[0]
  const endpoint = 'books/' + book.id + '/pages/1'
  const { page } = await api(endpoint)
  const blocks = page.blocks
  blocks[0].box = [420, 320, 600, 435]
  blocks[1].box = [437, 335, 590, 427]
  await api(endpoint, 'PUT', { version: page.version, blocks })
  const browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }
  )
  t.after(() => browser.close())
  const p = await browser.newPage({ viewport: { width: 1366, height: 860 } })
  const button = (name) => p.getByRole('button', { name, exact: true }).first()
  p.setDefaultTimeout(6500)
  await p.goto(service.base)
  await button('阅读中文版').click()
  await button('校对译文').click()
  const notice = p.locator('.overlap-notice')
  await expect(notice).toContainText('第 1、2 条对白重叠')
  await button('定位第 1 条').click()
  await expect(p.locator('.region.active .pin')).toHaveText('1')
  await button('定位第 2 条').click()
  await expect(p.locator('.block.selected .block-num')).toHaveText('2')
  await expect(button('保存校对')).toBeDisabled()
  const rect = await p.locator('.move-zone').boundingBox()
  const x = rect.x + rect.width / 2,
    y = rect.y + rect.height / 2
  await p.mouse.move(x, y)
  await p.mouse.down()
  await p.mouse.move(x, y + rect.height * 2, { steps: 8 })
  await p.mouse.up()
  await expect(notice).toHaveCount(0)
  await button('保存校对').click()
  await expect(p.locator('.tx-foot')).toContainText('已保存')
  const after = (await api(endpoint)).page.blocks
  assert.deepEqual(
    after.map((b) => b.zh),
    blocks.map((b) => b.zh)
  )
  assert.deepEqual(after[0].box, blocks[0].box)
  assert.ok(after[1].box[1] > after[0].box[3] && after[1].fixedBox)
})

test('按原字形排印，竖列标题、行内数字和注译在缩放后保持稳定，不覆盖原始图像', async (t) => {
  const service = await startWorkspace()
  t.after(() => service.close())
  const api = service.request
  const { default: sharp } = await import('sharp')
  const book = await api('books', 'POST', { title: '雾中的列车', language: 'ja' })
  const path = 'books/' + book.id
  const strokes = Array.from({ length: 3 }, (_, i) =>
    Array.from(
      { length: 5 },
      (_, j) => '<path d="M' + (245 + i * 42) + ' ' + (122 + j * 42) + ' h31v4h-26v8h21v4h-21v9h26v5h-31z"/>'
    ).join('')
  ).join('')
  const bytes = await sharp(
    Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="650" height="900"><rect width="650" height="900" fill="#888"/><rect x="180" y="75" width="247" height="300" stroke="#101010" stroke-width="4" fill="#fff"/>' +
        strokes +
        '</svg>'
    )
  )
    .png()
    .toBuffer()
  await api(path + '/images', 'POST', bytes)
  const original = await api(path + '/images/1')
  const caption = {
    text: '霧の街 第12号列車出発',
    zh: '雾之城\n第12号列车\n即将开动！',
    heading: '雾之城',
    flow: 'vertical',
    kind: 'caption',
    face: 'gothic',
    box: [314, 95, 623, 400],
    lines: 3,
  }
  const effect = { kind: 'effect', text: 'ピッ', zh: '嘀', box: [670, 568, 833, 700], flow: 'vertical' }
  await api(path + '/pages/1', 'PUT', { version: 1, blocks: [caption, effect] })
  const browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }
  )
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1230, height: 840 } })
  page.setDefaultTimeout(6000)
  await page.goto(service.base + '/#/read/' + book.id + '?mode=chinese')
  const block = page.locator('.ink-zh[data-lettering="caption"]')
  await expect(block).toHaveAttribute('data-source-em', /[0-9]+/)
  await expect(block).toHaveAttribute('data-source-align', 'start')
  await expect(block.locator('.letter-heading')).toHaveText('雾之城')
  await expect(block.locator('.tate-chu-yoko')).toHaveText('12')
  await expect(page.locator('.graphic-note')).toHaveText('嘀')
  await expect(page.locator('.retouched')).toHaveCount(1)
  const get = () =>
    block.evaluate((el) => {
      const heading = el.querySelector('.letter-heading')
      const area = el.getBoundingClientRect()
      const ink = el.querySelector('.letter-stack').getBoundingClientRect()
      return {
        lines: Array.from(el.querySelectorAll('.letter-line'), (l) => l.textContent),
        source: el.dataset.sourceEm,
        scale: Number(el.dataset.fitScale),
        protected: Number(el.dataset.protectedOverlap),
        direction: getComputedStyle(el).writingMode,
        ratio: parseFloat(getComputedStyle(heading).fontSize) / parseFloat(getComputedStyle(el).fontSize),
        overflow: Math.max(
          area.left - ink.left,
          area.top - ink.top,
          ink.right - area.right,
          ink.bottom - area.bottom
        ),
      }
    })
  for (const step of [0, 1]) {
    if (step) await page.getByRole('button', { name: '放大', exact: true }).first().click()
    await page.evaluate(() => document.fonts.ready)
    const metric = await get()
    assert.deepEqual(metric.lines, caption.zh.split('\n'))
    assert.equal(metric.direction, 'vertical-rl')
    assert.ok(metric.ratio >= 1.13)
    assert.ok(metric.scale > 0.9)
    assert.equal(metric.protected, 0)
    assert.ok(metric.overflow < 1.5)
  }
  await block.click()
  await expect(page.getByRole('region', { name: '放大对白' })).toContainText(caption.text)
  assert.deepEqual(await api(path + '/images/1'), original)
})
