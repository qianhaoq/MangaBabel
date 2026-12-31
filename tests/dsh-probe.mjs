// Test-only Cordis layer. Query the real host registry after boot without
// requiring a paid DSH model or reading any user profiles.
import fs from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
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
    assert.equal((await run('status')).target, 'zh-Hans')
    const [book] = await run('library', { query: '夜邮' })
    const page = await run('page', { id: book.id })
    assert.equal(page.dialogue.length, 4)
    assert.equal(
      (await run('preferences', { target: 'zh-Hant', model: 'qwen4', confirm: true })).target,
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
