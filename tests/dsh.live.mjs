import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { startWorkspace } from './server-helper.mjs'
import { pause, root } from '../server/common.mjs'

const service = await startWorkspace({ empty: false })
const home = path.join(service.dir, 'dsh')
const env = { ...process.env, DSH_HOME: home, MANGABABEL_DSH_BRIDGE: path.join(service.dir, 'test-dsh.json') }
for (const k of Object.keys(env)) if (/API_KEY|ACCESS_TOKEN|DSH_TOKEN/.test(k)) delete env[k]
const dsh = process.env.DSH_BIN || 'dsh'
let child
try {
  await service.request('bridge', 'PUT', { enabled: true, translate: true, preferences: true })
  await fs.mkdir(home)
  execFileSync(
    dsh,
    [
      'plugin',
      '--profile',
      'web',
      'add',
      process.env.DSH_PACKAGE || path.resolve(root, 'release', 'dsh-mangababel-1.0.0.tgz'),
    ],
    { env, cwd: home, stdio: 'pipe' }
  )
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
  for (let i = 0; i < 360; i++) {
    await pause(400)
    if (child.exitCode !== null) break
    try {
      result = JSON.parse(await fs.readFile(path.join(home, 'test-result.json'), 'utf8'))
      break
    } catch {}
  }
  assert(result, errors.slice(-900) || 'DSH host did not finish the probe.')
  assert(!result.error, result.error)
  assert.equal((await service.request('state')).settings.target, 'zh-Hant')
  console.log(
    'DSH 已注册 ' +
      result.names.length +
      ' 个工具，本机法语临时翻译 ' +
      result.translation +
      '，长期偏好仍为繁體中文。'
  )
} finally {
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
  await service.close()
}
