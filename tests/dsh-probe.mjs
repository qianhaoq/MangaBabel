// Test-only Cordis layer. Query the real host registry after boot without
// requiring a paid DSH model or reading any user profiles.
import fs from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import { setTimeout as pause } from 'node:timers/promises'
export const name = 'mangababel-check'
export const inject = ['tools']
export function apply(ctx) {
  const file = path.join(process.env.DSH_HOME, 'test-result.json')
  async function verify() {
    const names = ctx.tools
      .getAll()
      .map((t) => t.name)
      .filter((n) => n.startsWith('manga_'))
    assert.equal(names.length, 10, names.join())
    const run = async (name, args = {}) =>
      JSON.parse(await ctx.tools.get('manga_' + name).execute(args, { signal: AbortSignal.timeout(120000) }))
    const options = await run('options')
    assert.ok(options.languages.fr)
    const initial = await run('status')
    assert.equal(initial.target, 'zh-Hans')
    const [book] = await run('library', { query: '夜邮' })
    const page = await run('page', { id: book.id })
    assert.equal(page.dialogue.length, 4)
    if (process.env.MANGABABEL_EXE) {
      assert.equal(initial.provider, 'custom')
      assert.equal(initial.model, 'qwen4:latest')
      assert.equal(initial.configured, true)
      const task = await run('translate', { id: book.id, page: 1, target: 'fr' })
      assert.equal(task.target, 'fr')
      let job
      for (let i = 0; i < 420; i++) {
        job = await run('job', { jobId: task.id })
        if (['completed', 'failed', 'cancelled'].includes(job.status)) break
        await pause(500)
      }
      assert.equal(job.status, 'completed', job.error)
      const french = await run('page', { id: book.id, page: 1, target: 'fr' })
      assert.equal(french.translated, true)
      assert.equal(french.dialogue.length, 4)
      assert.ok(french.dialogue.every((line) => line.translation.trim()))
      assert.deepEqual((await run('page', { id: book.id, page: 1 })).dialogue, page.dialogue)
      assert.equal((await run('status')).target, 'zh-Hans')
    }
    assert.equal(
      (await run('preferences', { target: 'zh-Hant', model: initial.model, confirm: true })).target,
      'zh-Hant'
    )
    const result = await run('translate_text', { text: 'Good morning!', lang: 'en', target: 'fr' })
    assert.equal(result.target, 'fr')
    assert.match(result.translation, /bonjour|salut/i)
    assert.equal((await run('status')).target, 'zh-Hant')
    return { names, translation: result.translation }
  }
  setTimeout(
    () =>
      verify().then(
        (result) => fs.writeFile(file, JSON.stringify(result)),
        (e) => fs.writeFile(file, JSON.stringify({ error: e.message }))
      ),
    1250
  )
}
