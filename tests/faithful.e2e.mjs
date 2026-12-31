import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { startWorkspace } from './server-helper.mjs'
import { mockProvider } from './fake-provider.mjs'

test('读者直接看嵌字，空格暂看原图，切换语言和再次打开保留各自的校对与模型', async (t) => {
  const server = await startWorkspace({ empty: false })
  const provider = await mockProvider({
    models: [
      { id: 'mock-vision', input_modalities: ['image', 'text'] },
      { id: 'mock-writer', input_modalities: ['text'] },
      { id: 'mock-vision-2', input_modalities: ['image', 'text'] },
    ],
  })
  t.after(async () => {
    provider.close()
    await server.close()
  })
  const request = server.request
  await request('settings', 'PUT', {
    provider: 'custom',
    model: 'mock-vision',
    endpoint: provider.url,
    apiKey: 'test-only-value',
    target: 'zh-Hans',
  })
  const browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }
  )
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1140, height: 785 }, locale: 'zh-CN' })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const btn = (name) => page.getByRole('button', { name, exact: true }).first()
  const overlays = page.locator('.ink-zh')
  const picker = page.getByLabel('阅读器目标语言')
  const menu = page.locator('.page-action .menu')
  page.setDefaultTimeout(8600)
  await page.goto(server.base)
  await btn('阅读中文版').click()
  await expect(overlays).toHaveCount(4)
  await expect(page.locator('.mode-switch,.translations')).toHaveCount(0)
  const chinese = await overlays.allTextContents()
  await page.evaluate(() => document.activeElement.blur())
  await page.keyboard.down('Space')
  await expect(overlays).toHaveCount(0)
  await page.keyboard.up('Space')
  await expect(overlays).toHaveCount(4)
  await btn('更多翻译选项').click()
  await expect(menu).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await expect(overlays).toHaveCount(4)
  await btn('更多翻译选项').click()
  await btn('翻译设置').click()
  const combo = page.getByLabel('选择翻译模型')
  await expect(combo).toHaveValue('mock-vision')
  await expect(combo.locator('option[value="mock-writer"]')).toContainText('仅文本')
  await expect(page.locator('dialog input[type=password], #translation-model')).toHaveCount(0)
  await expect(page.locator('dialog')).not.toContainText('test-only-value')
  await expect(page.locator('details.advanced')).not.toHaveAttribute('open')
  await expect(page.locator('details.advanced summary')).toContainText('忠实原文')
  await combo.selectOption({ label: '手动输入模型 ID…' })
  await page.getByLabel('翻译模型 ID').fill('test-one-off')
  await combo.selectOption('mock-vision-2')
  await expect(page.locator('#translation-model')).toHaveCount(0)
  await btn('保存偏好').click()
  await expect(page.locator('dialog')).toHaveCount(0)
  assert.equal((await request('state')).settings.model, 'mock-vision-2')
  assert.equal(provider.calls.filter((c) => c.image).length, 0)
  await picker.selectOption('fr')
  await expect(btn('翻译本页')).toBeEnabled()
  await expect(overlays).toHaveCount(0)
  await btn('翻译本页').click()
  await expect(overlays).toHaveCount(1, { timeout: 9000 })
  await expect(overlays).toHaveAttribute('lang', 'fr')
  assert.equal((await overlays.textContent()).replace(/\s+/g, ''), 'Bonjour!')
  assert.equal(provider.calls.filter((c) => c.image).length, 1)
  assert.equal(provider.calls.filter((c) => c.image)[0].model, 'mock-vision-2')
  await btn('校对译文').click()
  await page.getByLabel('译文 1', { exact: true }).fill('Salut !')
  await btn('完成校对').click()
  await expect(overlays).toContainText('Salut')
  await picker.selectOption('zh-Hans')
  await expect(overlays).toHaveCount(4)
  assert.deepEqual(await overlays.allTextContents(), chinese)
  for (const width of [360, 768, 1180]) {
    await page.setViewportSize({ width, height: 788 })
    await btn('更多翻译选项').click()
    await expect(menu).toBeVisible()
    const rect = await menu.boundingBox()
    assert.ok(rect.x >= 0 && rect.x + rect.width <= width + 1, JSON.stringify({ rect, width }))
    await page.keyboard.press('Escape')
  }
  await picker.selectOption('fr')
  await expect(overlays).toHaveCount(1)
  await expect(overlays).toContainText('Salut')
  await page.reload()
  if (!(await page.locator('.reader').count())) {
    const open = page.locator('.hero-actions .btn.dark')
    await Promise.race([open.waitFor(), page.locator('.reader').waitFor()])
    if (await open.isVisible()) await open.click()
  }
  await expect(picker).toHaveValue('fr')
  await expect(overlays).toContainText('Salut')
  assert.equal(provider.calls.filter((c) => c.image).length, 1)
  assert.deepEqual(errors, [])
})
