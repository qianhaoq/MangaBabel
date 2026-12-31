import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import http from 'node:http'
import { chromium, expect } from '@playwright/test'
import sharp from 'sharp'
import { startWorkspace } from './server-helper.mjs'

const scene = '朝仓向星野打招呼。'
const relation = ['朝倉', '星野', '先輩', '前辈']
const line = (text, zh, box) => ({ text, zh, box, flow: 'vertical', kind: 'dialogue', lines: 1 })

// Only the actual dialogue evidence sent with the second request can change its translation.
async function storyProvider(t) {
  const hints = []
  const server = http.createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    if (req.url.endsWith('/models')) return res.end(JSON.stringify({ data: [{ id: 'story-vision' }] }))
    let body = ''
    for await (const chunk of req) body += chunk
    const content = JSON.parse(body).messages[0].content
    const prompt = content.find((c) => c.type === 'text').text
    const hint = prompt.match(/\{"最近场景":.*?\}/u)
    const prior = hint ? JSON.parse(hint[0]) : {}
    hints.push(prior)
    const honorific =
      prior.称呼?.find(
        ([from, to, source]) => from === relation[0] && to === relation[1] && source === relation[2]
      )?.[3] || '学长'
    const reply =
      hints.length === 1
        ? {
            scene,
            names: [
              ['星野', '星野'],
              ['朝倉', '朝仓'],
            ],
            blocks: [
              {
                ...line('星野先輩、おはよう！', '星野学长，早！', [630, 150, 750, 450]),
                speaker: '朝倉',
                listener: '星野',
                address: '先輩',
                renderedAddress: '学长',
                voice: '敬语',
              },
              {
                ...line('朝倉、おはよう。', '朝仓，早。', [250, 520, 380, 835]),
                speaker: '星野',
                listener: '朝倉',
                voice: '平语',
              },
            ],
          }
        : {
            scene: '两人道别。',
            blocks: [line('先輩、またね！', honorific + '，再见！', [630, 150, 750, 450])],
          }
    res.end(
      JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) }, finish_reason: 'stop' }] })
    )
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  return { hints, endpoint: 'http://127.0.0.1:' + server.address().port + '/v1' }
}

async function reader(t) {
  const server = await startWorkspace()
  t.after(() => server.close())
  const { request } = server
  const { endpoint, hints } = await storyProvider(t)
  await request('settings', 'PUT', {
    provider: 'custom',
    model: 'story-vision',
    endpoint,
    apiKey: 'test-only-value',
    target: 'zh-Hans',
  })
  const book = await request('books', 'POST', { title: '冬日校园', lang: 'ja' })
  const path = 'books/' + book.id
  const browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }
  )
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1220, height: 832 }, locale: 'zh-CN' })
  page.setDefaultTimeout(9000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const button = (name, area = page) => area.getByRole('button', { name, exact: true }).first()
  const option = async (name) => {
    await button('阅读器选项').click()
    await button(name).click()
  }
  const open = () => page.goto(server.base + '/#/read/' + book.id + '?p=1')
  return { request, path, page, button, option, open, errors, hints }
}

test('在原图阅读器核对、忽略和撤销作品记忆，只有生效的线索进入后续翻译', async (t) => {
  const { request, path, page, button, option, open, errors, hints } = await reader(t)
  for (const background of ['#fff', '#fafafa']) {
    const image = await sharp({ create: { width: 800, height: 1120, channels: 3, background } })
      .png()
      .toBuffer()
    await request(path + '/images', 'POST', image)
  }
  await open()
  const overlays = page.locator('.ink-zh')
  await button('翻译本页').click()
  await expect(overlays).toHaveCount(2, { timeout: 15000 })
  await option('查看原图')
  await expect(overlays).toHaveCount(0)
  await option('作品记忆')
  const story = page.locator('dialog.story-dialog')
  await expect(story.locator('.scene-summary p')).toHaveText(scene)
  await expect(story.locator('.scene-summary small')).toContainText('本页参考了 0 页')
  const address = story.locator('.memory-item').filter({ hasText: '先輩' })
  const ignored = story.locator('.memory-item').filter({ has: page.locator('strong', { hasText: '朝倉' }) })
  await expect(address.locator('.story-who')).toHaveText('朝倉 对 星野')
  await button('核对', ignored).click()
  await button('忽略', ignored).click()
  await expect(ignored).toContainText('已忽略')
  await button('撤销', ignored).click()
  await expect(ignored).toContainText('推断')
  await button('核对', ignored).click()
  await button('忽略', ignored).click()
  await expect(ignored).toContainText('已忽略')
  await button('核对', address).click()
  const input = address.getByLabel('确认译法')
  await expect(input).toHaveValue('学长')
  await button('调换双方', address).click()
  await expect(address.locator('.story-who')).toHaveText('星野 对 朝倉')
  await button('调换双方', address).click()
  await input.fill('前辈')
  await button('确认', address).click()
  await expect(address).toContainText('已确认')
  await button('完成', story).click()
  await option('作品记忆')
  await expect(address.locator('strong')).toContainText('前辈')
  await expect(ignored).toContainText('已忽略')
  await button('完成', story).click()
  await button('下一页').click()
  await expect(page.getByAltText('漫画原图 第 2 页')).toBeVisible()
  await button('翻译本页').click()
  await expect(overlays).toHaveCount(1, { timeout: 15000 })
  assert.equal(hints.length, 2)
  assert.deepEqual(hints[0].称呼, [])
  assert.deepEqual(hints[1].称呼, [relation])
  assert.deepEqual(hints[1].已确认, [relation])
  assert.deepEqual(hints[1].姓名, [['星野', '星野']])
  // The ignored translation also occurs inside the free-form scene note.
  // Do not reintroduce it through a second field.
  assert.deepEqual(hints[1].最近场景, [])
  assert.ok(!JSON.stringify(hints[1]).includes('朝仓'))
  await expect(overlays).toContainText('前辈')
  await option('作品记忆')
  await expect(story.locator('.scene-summary small')).toContainText('本页参考了 1 页')
  await button('完成', story).click()
  await button('上一页').click()
  await expect(overlays).toHaveCount(2)
  assert.ok((await overlays.allTextContents()).join('').includes('星野学长'))
  await option('作品记忆')
  await expect(story.locator('.scene-summary p')).toHaveText(scene)
  await button('撤销', address).click()
  await expect(address.locator('strong')).toContainText('学长')
  await expect(address).toContainText('推断')
  assert.equal(hints.length, 2)
  assert.deepEqual(errors, [])
})

test('校准本页位置只移动有依据的自动框，保存后不改手工框、文字或原图', async (t) => {
  const { request, path, page, button, option, open, errors, hints } = await reader(t)
  const column = (x, y) =>
    Array.from(
      { length: 6 },
      (_, i) => '<path d="M' + x + ' ' + (y + i * 29) + 'h24v4h-19v6h18v4h-18v6h19v4h-24z"/>'
    ).join('')
  const source = await sharp(
    Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000"><rect width="1000" height="1000" fill="#444"/><rect x="95" y="83" width="225" height="291" fill="white"/>' +
        column(126, 162) +
        column(229, 119) +
        '</svg>'
    )
  )
    .png()
    .toBuffer()
  const { page: initial } = await request(path + '/images', 'POST', source)
  const original = await request(path + '/images/1')
  const url = path + '/pages/1'
  const { page: before } = await request(url, 'PUT', {
    version: initial.version,
    target: 'zh-Hans',
    blocks: [
      { ...line('雪の降る朝です', '下雪的早晨。', [122, 214, 160, 371]), fixedBox: true },
      line('白い街ですね', '街道好白啊。', [221, 143, 255, 332]),
    ],
  })
  assert.equal(before.blocks[0].fixedBox, true)
  await open()
  await expect(page.locator('.ink-zh')).toHaveCount(2)
  await option('校准本页位置')
  await expect(button('保存校对')).toBeEnabled()
  assert.deepEqual((await request(url)).page.blocks, before.blocks)
  const saved = page.waitForResponse((r) => r.url().endsWith('/api/' + url) && r.request().method() === 'PUT')
  await button('保存校对').click()
  assert.ok((await saved).ok())
  const after = (await request(url)).page.blocks
  assert.deepEqual(after[0], before.blocks[0])
  assert.ok(after[1].box[1] < 119)
  assert.deepEqual({ ...after[1], box: before.blocks[1].box }, before.blocks[1])
  assert.deepEqual(await request(path + '/images/1'), original)
  assert.deepEqual(hints, [])
  assert.deepEqual(errors, [])
})
