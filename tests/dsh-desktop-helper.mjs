import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { _electron } from 'playwright-core'
import { expect } from '@playwright/test'

// Use a temporary profile, real controls and the local OpenAI-compatible
// endpoint. All inputs are the bundled, original Night Mail page.
export async function startDesktopProbe(executablePath) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mangababel-dsh-'))
  const env = {
    ...process.env,
    MANGABABEL_HOME: path.join(dir, 'desktop'),
    MANGABABEL_DSH_BRIDGE: path.join(dir, 'test-dsh.json'),
    MANGABABEL_OFFLINE: '1',
    MANGABABEL_EMPTY: '0',
    MANGABABEL_LOCAL: '0',
  }
  for (const key of Object.keys(env)) if (/API_KEY|TOKEN|ELECTRON_RUN_AS_NODE/.test(key)) delete env[key]
  let app, win
  const slow = process.env.MANGABABEL_SLOW_TEST === '1'
  const timeout = slow ? 60000 : 15000
  const boot = async () => {
    app = await _electron.launch({ executablePath, env, args: [], timeout: slow ? 90000 : 30000 })
    win = await app.firstWindow({ timeout })
    win.setDefaultTimeout(timeout)
    await win.locator('.brand').waitFor()
  }
  async function close() {
    try {
      if (app) await app.close()
    } finally {
      await fs.rm(dir, { force: true, recursive: true })
    }
  }
  const state = () => win.evaluate(() => fetch('/api/state').then((r) => r.json()))
  const button = (name) => win.getByRole('button', { name, exact: true })
  const select = (name, value) => win.getByRole('combobox', { name, exact: true }).selectOption(value)
  const toggle = async (name) => {
    const control = win.getByRole('switch', { name, exact: true })
    await control.click()
    await expect(control).toHaveAttribute('aria-checked', 'true', { timeout })
  }
  try {
    await boot()
    await win.locator('.engine-btn').click()
    await select('服务商', 'custom')
    await win.locator('input[type=url]').fill('http://127.0.0.1:11434/v1')
    await button('读取模型').click()
    await select('选择翻译模型', 'qwen4:latest')
    await button('保存偏好').click()
    await expect(win.locator('dialog')).toHaveCount(0, { timeout })
    assert.equal((await state()).settings.model, 'qwen4:latest')
    await button('DSH 插件').click()
    for (const name of ['启用 DSH', '允许调用翻译', '允许修改翻译偏好']) await toggle(name)
    await button('完成').click()
    return {
      dir,
      close,
      state,
      verifyAfterRestart: async () => {
        await win.getByText('翻译中心', { exact: true }).first().click()
        await win.locator('.job-btns button').filter({ hasText: '切到法语' }).click()
        await expect(win.locator('.ink-zh').first()).toBeVisible({ timeout })
        await expect(win.locator('.translations')).toHaveCount(0, { timeout })
        assert.equal((await state()).settings.target, 'fr')
        await app.close()
        app = null
        await boot()
        const restored = await state()
        assert.equal(restored.settings.target, 'fr')
        assert.equal(restored.settings.provider, 'custom')
        assert.equal(restored.settings.model, 'qwen4:latest')
        assert.equal(restored.books[0].translated, 1)
        assert.equal(restored.bridge.enabled, false)
      },
    }
  } catch (error) {
    await close()
    throw error
  }
}
