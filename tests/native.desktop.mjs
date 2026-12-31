import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { randomUUID } from 'node:crypto'
import { _electron as electron } from 'playwright-core'
import { expect as playwrightExpect } from '@playwright/test'
import { mockProvider } from './fake-provider.mjs'
import { callDesktop } from '../plugin/bridge.mjs'
import { root } from '../server/common.mjs'

// A cold start of an Intel bundle under Rosetta can take tens of seconds.
// Keep the normal native test responsive and allow a longer budget when needed.
const slow = process.env.MANGABABEL_SLOW_TEST === '1'
const actionTimeout = slow ? 60000 : 15000
const expect = playwrightExpect.configure({ timeout: actionTimeout })
const options = { timeout: slow ? 360000 : 90000 }
test('桌面端首次启动、模型选择、桥接、退出与重启，采用隔离资料目录', options, async (t) => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'mangababel-electron-'))
  const bridge = path.join(home, 'bridge.json')
  const provider = await mockProvider()
  const fakeKey = randomUUID()
  const env = {
    ...process.env,
    MANGABABEL_HOME: home,
    MANGABABEL_DSH_BRIDGE: bridge,
    MANGABABEL_LOCAL: '0',
    MANGABABEL_OFFLINE: '1',
    MANGABABEL_EMPTY: '0',
  }
  for (const k of Object.keys(env)) if (/API_KEY|ELECTRON_RUN_AS_NODE/.test(k)) delete env[k]
  const orig = process.env.MANGABABEL_DSH_BRIDGE
  process.env.MANGABABEL_DSH_BRIDGE = bridge
  let app, win
  const errors = []
  const boot = async () => {
    const binary = process.env.MANGABABEL_EXE
    app = await electron.launch({
      cwd: root,
      timeout: slow ? 90000 : 30000,
      env,
      ...(binary ? { executablePath: binary, args: [] } : { args: ['.'] }),
    })
    win = await app.firstWindow({ timeout: actionTimeout })
    win.on('pageerror', (err) => errors.push(err.message))
    win.setDefaultTimeout(actionTimeout)
    await win.locator('.brand').waitFor()
    await win.evaluate(() => document.fonts.ready)
  }
  const quit = async () => {
    if (app) {
      await app.close()
      app = null
    }
  }
  t.after(async () => {
    await quit()
    if (orig === undefined) delete process.env.MANGABABEL_DSH_BRIDGE
    else process.env.MANGABABEL_DSH_BRIDGE = orig
    provider.close()
    await fs.rm(home, { recursive: true, force: true })
  })
  const state = () => win.evaluate(() => fetch('/api/state').then((r) => r.json()))
  const button = (name) => win.getByRole('button', { name, exact: true })
  const select = (name, value) => win.getByRole('combobox', { name, exact: true }).selectOption(value)
  const toggle = (name) => win.getByRole('switch', { name, exact: true }).click()
  await boot()
  const initial = await state()
  assert(initial.desktop)
  assert.equal(initial.settings.provider, 'deepseek')
  assert.equal(initial.books.length, 1)
  assert.equal(initial.books[0].title, '夜邮')
  assert.equal(initial.bridge.enabled, false)
  assert.equal((await fetch(new URL('/api/state', win.url()))).status, 403)
  assert.equal(await win.evaluate(() => typeof window.require), 'undefined')
  assert.equal(await win.evaluate(() => typeof window.process), 'undefined')
  assert.equal(await win.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  await win.locator('.engine-btn').click()
  await select('服务商', 'custom')
  await win.locator('input[type=url]').fill(provider.url)
  await win.locator('#provider-key').fill(fakeKey)
  await button('读取模型').click()
  await expect(win.locator('.model-notice')).toContainText('已读取 2 个模型')
  await select('选择翻译模型', 'mock-writer')
  await select('目标语言', 'fr')
  await button('测试连接').click()
  await expect(win.locator('.model-notice')).toContainText('Bonjour')
  assert.equal((await state()).settings.provider, 'deepseek')
  // Persistent-encryption integration is opt-in since some OS keychains
  // require a native consent dialog. Normal tests use a session-only key.
  if (process.env.MANGABABEL_TEST_VAULT === '1') await win.locator('.remember-key input').check()
  await button('保存偏好').click()
  await expect(win.locator('dialog')).toHaveCount(0)
  const after = await state()
  assert(!JSON.stringify(after).includes(fakeKey))
  assert.equal(after.settings.model, 'mock-writer')
  assert.equal(after.lastCloudProvider, 'custom')
  await win.locator('.engine-btn').click()
  await button('本地翻译').click()
  await button('云端翻译').click()
  await expect(win.locator('input[type=url]')).toHaveValue(provider.url)
  await win.keyboard.press('Escape')
  await expect(win.locator('dialog')).toHaveCount(0)
  assert.equal(after.settings.target, 'fr')
  assert.equal(after.books[0].translated, 0)
  assert.equal(provider.calls.at(-1).authorization, 'Bearer ' + fakeKey)
  await button('DSH 插件').click()
  await toggle('启用 DSH')
  await expect(win.getByRole('switch', { name: '启用 DSH', exact: true })).toHaveAttribute(
    'aria-checked',
    'true'
  )
  await expect(win.getByRole('switch', { name: '允许修改翻译偏好' })).toBeVisible()
  await toggle('允许修改翻译偏好')
  await expect(win.getByRole('switch', { name: '允许修改翻译偏好' })).toHaveAttribute('aria-checked', 'true')
  await button('完成').click()
  const status = await callDesktop('status')
  assert.equal(status.target, 'fr')
  await callDesktop('preferences', { target: 'zh-Hans', confirm: true })
  await expect(win.locator('.target-picker.compact')).toContainText('简体中文')
  const [book] = await callDesktop('library')
  await callDesktop('open', { id: book.id, page: 1 })
  await expect(win.locator('.ink-zh')).toHaveCount(4)
  await expect(win.locator('.ink-zh').nth(1)).toContainText('那怎么办')
  await button('校对译文').click()
  await expect(win.locator('.tx-blocks')).toBeVisible()
  await quit()
  await assert.rejects(fs.access(bridge))
  await boot()
  const restored = await state()
  assert.equal(restored.settings.target, 'zh-Hans')
  assert.equal(restored.settings.model, 'mock-writer')
  assert.equal(restored.settings.endpoint, provider.url + '/chat/completions')
  const choice = restored.providers.find((p) => p.id === 'custom')
  assert.equal(choice.temporary, false)
  assert.equal(choice.remembered, process.env.MANGABABEL_TEST_VAULT === '1')
  assert.equal(restored.bridge.enabled, false)
  // Resuming a book always starts in the selected reading language. An
  // editing session must not reopen its sidebar on the next launch.
  await win
    .getByRole('button', { name: /^(继续阅读|阅读中文版)$/ })
    .first()
    .click()
  await expect(win.locator('.ink-zh')).toHaveCount(4)
  await expect(win.locator('.ink-zh').nth(1)).toContainText('那怎么办')
  await expect(win.locator('.tx-blocks')).toHaveCount(0)
  assert(!(await fs.readFile(path.join(home, 'library', 'library.sqlite'))).includes(Buffer.from(fakeKey)))
  assert.deepEqual(errors, [])
})
