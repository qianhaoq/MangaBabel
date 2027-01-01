import { execFileSync, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { mockProvider } from './fake-provider.mjs'
import { startWorkspace } from './server-helper.mjs'
import { startDesktopProbe } from './dsh-desktop-helper.mjs'
import { pause, root } from '../server/common.mjs'
import { packPlugin } from '../scripts/package-plugin.mjs'

const compat = process.argv.includes('--compat')
const offline = compat || process.argv.includes('--offline')
const { DSH_BIN: dsh, DSH_VERSION, DSH_PACKAGE, DSH_COMPAT_RECEIPT } = process.env
assert.ok(dsh && path.isAbsolute(dsh), 'Set DSH_BIN to an absolute DSH CLI path.')
if (compat) assert.ok(DSH_PACKAGE && DSH_VERSION && DSH_COMPAT_RECEIPT, 'Missing DSH probe inputs')
const manifest = JSON.parse(await fs.readFile(path.join(root, 'plugin/package.json'), 'utf8'))
const archive = DSH_PACKAGE ? path.resolve(DSH_PACKAGE) : packPlugin()
await fs.access(archive)

const binary = process.env.MANGABABEL_EXE
assert.ok(!offline || !binary, 'Desktop acceptance needs a separate live run.')
const service = binary ? await startDesktopProbe(binary) : await startWorkspace({ empty: false })
const home = path.join(service.dir, 'dsh')
const env = { ...process.env, DSH_HOME: home, MANGABABEL_DSH_BRIDGE: path.join(service.dir, 'test-dsh.json') }
for (const k of Object.keys(env)) if (/API_KEY|TOKEN|ELECTRON_RUN_AS_NODE/.test(k)) delete env[k]
env.DSH_AGENTS_HOME = path.join(home, 'agents')
env.DSH_TELEMETRY_DISABLED = '1'
const cli = (...args) =>
  execFileSync(dsh, args, { env, cwd: home, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 })
let child, host, installed, backend
try {
  await fs.mkdir(home)
  host = cli('--version').trim()
  assert.equal(host, DSH_VERSION || manifest.devDependencies['@deepseek-ai/dsh-tools'], 'Unexpected DSH host')
  if (offline) {
    // An offline workspace still defaults to the local Ollama endpoint. Bind a
    // test provider explicitly so CI never depends on a machine's model.
    backend = await mockProvider()
    await service.request('settings', 'PUT', {
      provider: 'custom',
      endpoint: backend.url,
      apiKey: randomUUID(),
      target: 'zh-Hans',
      model: 'mock-writer',
      visionModel: 'mock-vision',
    })
  }
  if (!binary) await service.request('bridge', 'PUT', { enabled: true, translate: true, preferences: true })
  cli('plugin', '--profile', 'web', 'add', archive)
  installed = true
  assert.match(cli('--profile', 'web', '--dump-config'), /dsh-mangababel/)
  const patch = path.join(home, 'verify.yml')
  await fs.writeFile(
    patch,
    '- insert:\n    - id: mangababel-check\n      name: ' +
      JSON.stringify(path.join(root, 'tests', 'dsh-probe.mjs')) +
      '\n'
  )
  child = spawn(
    dsh,
    ['--profile', 'web', '--patch', patch, '--no-open', '--host', '127.0.0.1', '--port', '0'],
    { env, cwd: home, stdio: ['ignore', 'ignore', 'pipe'] }
  )
  let errors = ''
  child.stderr.on('data', (b) => {
    errors += b
  })
  let result
  for (let i = 0; i < (binary ? 750 : 360); i++) {
    await pause(400)
    if (child.exitCode !== null) break
    try {
      result = JSON.parse(await fs.readFile(path.join(home, 'test-result.json'), 'utf8'))
      break
    } catch {}
  }
  assert(
    result,
    errors.replace(/token=[^\s]+/g, 'token=<redacted>').slice(-900) || 'DSH host did not finish the probe.'
  )
  assert(!result.error, result.error)
  const state = binary ? await service.state() : await service.request('state')
  assert.equal(state.settings.target, 'zh-Hant')
  if (offline) {
    const chats = backend.calls.filter((call) => call.path === '/v1/chat/completions')
    assert.equal(chats.length, 1)
    assert.equal(chats[0].model, 'mock-writer')
    assert.match(chats[0].prompt, /Good morning!/i)
    assert.match(chats[0].prompt, /（fr）/)
  }
  console.log(
    'DSH 已注册 ' +
      result.names.length +
      ' 个工具，本机法语临时翻译 ' +
      result.translation +
      '，长期偏好仍为繁體中文。'
  )
  if (binary) {
    await service.verifyAfterRestart()
    console.log('桌面端通过 DSH 整页翻译，切换历史译稿后重启，偏好与法语译稿保留。')
  }
} finally {
  try {
    if (child && child.exitCode === null && child.signalCode === null) {
      const closed = once(child, 'exit')
      child.kill('SIGTERM')
      const timer = setTimeout(() => child.kill('SIGKILL'), 4000)
      try {
        await closed
      } finally {
        clearTimeout(timer)
      }
    }
    if (installed) {
      cli('plugin', '--profile', 'web', 'remove', manifest.name)
      assert.doesNotMatch(cli('--profile', 'web', '--dump-config'), /dsh-mangababel/)
    }
  } finally {
    backend?.close()
    await service.close()
  }
}
if (compat) {
  await fs.writeFile(
    DSH_COMPAT_RECEIPT,
    JSON.stringify({
      host,
      checks: ['tools', 'library', 'permissions', 'translation', 'preferences', 'remove'],
    }),
    { flag: 'wx' }
  )
}
