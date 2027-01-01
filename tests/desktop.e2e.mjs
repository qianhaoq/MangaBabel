import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import sharp from 'sharp'
import { zipSync } from 'fflate'
import fs from 'node:fs/promises'
import { startWorkspace } from './server-helper.mjs'

const scene = (width) =>
  sharp({ create: { width, height: 600, channels: 3, background: '#fbf7f0' } })
    .png()
    .toBuffer()
const first = await scene(380),
  second = await scene(400)
async function launch(t, opts = {}) {
  const backend = await startWorkspace()
  const demo = (await backend.request('state')).catalog.find((b) => b.seriesKey === 'kagurabachi001')
  await backend.request('books', 'POST', demo)
  t.after(() => backend.close())
  const browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }
  )
  t.after(() => browser.close())
  const p = await browser.newPage({
    viewport: { width: 1366, height: 900 },
    locale: 'zh-CN',
    acceptDownloads: true,
    ...opts,
  })
  const faults = []
  p.on('pageerror', (e) => faults.push(e.message))
  p.on('response', (r) => {
    if (r.status() >= 500) faults.push(r.status() + ' ' + r.url())
  })
  t.after(() => assert.deepEqual(faults, []))
  p.setDefaultTimeout(6000)
  await p.goto(backend.base)
  const button = (name) => p.getByRole('button', { name, exact: true }).first()
  const nav = (name) => p.locator('.nav-item[title="' + name + '"]').first()
  await p.locator('.featured').waitFor()
  return { ...backend, p, button, nav }
}
test('桌面书架、收藏夹、搜索、链接去重、术语与备份', async (t) => {
  const { p, button, nav, request } = await launch(t)
  await button('收藏 间谍过家家').click()
  await expect(button('取消收藏 间谍过家家')).toBeVisible()
  await nav('我的收藏').click()
  await expect(p.locator('.book-tile')).toHaveCount(2)
  await button('新建收藏夹').click()
  await p.getByPlaceholder('例如，周末补番').fill('周六')
  await button('新建').click()
  await button('管理 间谍过家家').click()
  await button('编辑收藏').click()
  await p.locator('dialog select').selectOption('周六')
  await p.locator('dialog textarea').fill('周末读日语版')
  await button('保存修改').click()
  await p.locator('.nav-item[title="周六"]').click()
  await expect(p.locator('.book-tile')).toHaveCount(1)
  await expect(p.locator('h1')).toHaveText('周六')
  const search = p.getByLabel('搜索漫画或粘贴链接')
  await search.fill('日语版')
  await expect(p.locator('.tile-name')).toHaveText('间谍过家家')
  await search.fill('https://mangaplus.shueisha.co.jp/viewer/1031311?source=reader')
  await search.press('Enter')
  await expect(p.locator('.positive')).toContainText('已收藏')
  await button('取消').click()
  await button('清空搜索').click()
  await nav('术语库').click()
  await button('添加术语').click()
  await p.locator('dialog input').nth(0).fill('新月')
  await p.locator('dialog input').nth(1).fill('月牙')
  await button('保存术语').click()
  await expect(p.getByText('月牙', { exact: true }).first()).toBeVisible()
  const state = await request('state')
  assert.equal(state.folders[0], '周六')
  assert.equal(state.terms[0].source, '新月')
  assert.equal(state.books.length, 2)
  await nav('工作台').click()
  await button('使用帮助').click()
  const [download] = await Promise.all([
    p.waitForEvent('download'),
    p.getByText('完整备份', { exact: true }).click(),
  ])
  assert.match(download.suggestedFilename(), /\.sqlite$/)
  assert.equal((await fs.readFile(await download.path())).toString('utf8', 0, 15), 'SQLite format 3')
  await button('知道了').click()
  await p.locator('.engine-btn').click()
  await button('云端翻译').click()
  await expect(p.locator('input[type=password]')).toBeVisible()
  await button('取消').click()
  assert.equal((await request('state')).settings.provider, 'local')
})
test('CBZ 自然排序、手动嵌字、同话追加、对照与草稿恢复', async (t) => {
  const { p, button, request, nav } = await launch(t)
  await button('添加漫画').click()
  await button('导入文件').click()
  const buffer = Buffer.from(
    zipSync({ 'p10.png': second, 'p2.png': first, '__MACOSX/._01.png': first, 'about.txt': new Uint8Array() })
  )
  await p.locator('input[type=file]').setInputFiles({ name: '灯塔.cbz', mimeType: 'application/zip', buffer })
  await expect(p.locator('.file-summary')).toContainText('已选择 2 页 · p2.png')
  await button('日语').click()
  await button('收藏并打开').click()
  const img = p.locator('.page-img')
  await expect(img).toHaveAttribute('alt', '漫画原图 第 1 页')
  await img.evaluate((e) => e.decode())
  assert.equal(await img.evaluate((e) => e.naturalWidth), 380)
  await expect(p.locator('.mode-switch,.translations')).toHaveCount(0)
  await expect(button('翻译本页')).toBeVisible()
  await button('更多翻译选项').click()
  await expect(button('翻译整话')).toBeVisible()
  await button('校对译文').click()
  await button('添加对白').click()
  await p.getByLabel('原文 1', { exact: true }).fill('おかえり')
  await p.getByLabel('译文 1', { exact: true }).fill('欢迎回来。')
  await button('框定嵌字位置').click()
  const rect = await img.boundingBox()
  await p.mouse.move(rect.x + 40, rect.y + 40)
  await p.mouse.down()
  await p.mouse.move(rect.x + 170, rect.y + 145, { steps: 6 })
  await p.mouse.up()
  await expect(p.locator('.region')).toHaveCount(1)
  await button('保存校对').click()
  await expect(p.locator('.tx-foot')).toContainText('已保存')
  await button('完成校对').click()
  await p.locator('.ink-zh').click()
  await expect(p.locator('.line-content p')).toHaveText('欢迎回来。')
  await expect(p.locator('.line-content small')).toHaveText('おかえり')
  await p.keyboard.press('Escape')
  await expect(p.locator('.line-card')).toHaveCount(0)
  await button('校对译文').click()
  await p.getByLabel('译文 1', { exact: true }).fill('你回来啦。')
  await p.goBack()
  await p.locator('.featured').waitFor()
  await p.goForward()
  await expect(p.getByLabel('译文 1', { exact: true })).toHaveValue('你回来啦。')
  await button('下一页').click()
  await expect(img).toHaveAttribute('alt', '漫画原图 第 2 页')
  const b = (await request('state')).books.find((b) => b.title === '灯塔')
  assert.ok(b.seriesKey)
  assert.equal(b.lang, 'ja')
  assert.equal(b.total, 2)
  assert.equal((await request('books/' + b.id + '/translations')).pages[0].blocks[0].zh, '你回来啦。')
  await button('阅读器选项').click()
  await button('导入漫画页').click()
  await p.locator('input[type=file]').setInputFiles({ name: 'p11.png', mimeType: 'image/png', buffer: first })
  await button('导入并打开').click()
  await expect(img).toHaveAttribute('alt', '漫画原图 第 3 页')
  await button('阅读器选项').click()
  const [download] = await Promise.all([p.waitForEvent('download'), button('导出双语稿').click()])
  const md = await fs.readFile(await download.path(), 'utf8')
  assert.match(md, /おかえり/)
  assert.match(md, /你回来啦/)
  await p.evaluate(() => {
    window.print = () => (window.previewReady = true)
    const decode = HTMLImageElement.prototype.decode
    HTMLImageElement.prototype.decode = async function () {
      if (this.closest('.print-sheet')) {
        HTMLImageElement.prototype.decode = decode
        await new Promise((resolve) => (window.finishDecode = resolve))
      }
      return decode.call(this)
    }
  })
  await button('阅读器选项').click()
  await button('打印中文版 / 存为 PDF').click()
  await expect(p.locator('dialog .note-box')).toContainText('将打印 1 页')
  await button('打开打印窗口').click()
  await p.waitForFunction(() => !!window.finishDecode)
  const endpoint = 'books/' + b.id + '/pages/1'
  const { page } = await request(endpoint)
  await request(endpoint, 'PUT', {
    version: page.version,
    target: page.target,
    blocks: [{ ...page.blocks[0], zh: '你回来了。' }],
  })
  await p.evaluate(() => window.finishDecode())
  await expect(p.locator('dialog .form-error')).toContainText('译稿有更新')
  assert.equal(await p.evaluate(() => !!window.previewReady), false)
  await button('打开打印窗口').click()
  await p.waitForFunction(() => window.previewReady)
  await p.emulateMedia({ media: 'print' })
  await expect(p.locator('.print-sheet .ink-zh')).toHaveText('你回来了。')
  const pdf = await p.pdf({ preferCSSPageSize: true, printBackground: false })
  assert.equal(pdf.toString('binary').match(/\/Type\s*\/Page\b/g)?.length, 1)
  await p.emulateMedia({ media: 'screen' })
  await p.evaluate(() => window.dispatchEvent(new Event('afterprint')))
  await button('取消').click()
  await button('返回工作台').click()
  await nav('阅读历史').click()
  await expect(p.locator('.tile-caption').first()).toContainText('第 1 话')
  await p.reload()
  await button('打开 灯塔 第 1 话').click()
  await expect(img).toHaveAttribute('alt', '漫画原图 第 3 页')
})
test('窄屏触控、原中对照、关闭放大和小屏导航', async (t) => {
  const { p, button, request, base } = await launch(t, {
    viewport: { width: 360, height: 770 },
    isMobile: true,
    hasTouch: true,
  })
  await button('打开导航').tap()
  await p.locator('.nav-item[title="我的收藏"]').tap()
  await expect(p.locator('h1')).toHaveText('我的收藏')
  await button('搜索').tap()
  await p.getByLabel('搜索漫画或粘贴链接').fill('神乐钵')
  await expect(p.locator('.tile-name')).toHaveText('神乐钵')
  await button('退出搜索').tap()
  const book = await request('books', 'POST', { title: '星光' })
  const api = 'books/' + book.id
  await request(api + '/images', 'POST', first)
  await request(api + '/pages/1', 'PUT', {
    blocks: [
      { text: 'Shall we?', zh: '一起走吧？', box: [40, 145, 340, 270] },
      { text: 'Yes!', zh: '好！', box: [440, 662, 630, 820] },
    ],
    version: 1,
  })
  await p.goto(base + '/#/read/' + book.id + '?mode=chinese')
  await p.reload()
  await p.locator('.ink-zh').first().tap()
  await button('下一句').tap()
  await expect(p.locator('.line-content p')).toHaveText('好！')
  await button('关闭放大对白').tap()
  await button('校对译文').tap()
  await button('展开译文').tap()
  await expect(p.locator('.target-txt').first()).toBeVisible()
  assert.equal(await p.evaluate(() => document.body.scrollWidth), 360)
  await button('收起译文').tap()
  await button('返回工作台').tap()
  await p.locator('.featured').waitFor()
  assert.equal(await p.evaluate(() => document.body.scrollWidth), 360)
})
