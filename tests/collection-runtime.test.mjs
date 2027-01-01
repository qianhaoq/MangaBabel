import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { compatibleRuntime } from '../desktop/runtime.cjs'
import { root } from '../server/common.mjs'

const require = createRequire(import.meta.url)
const code = path.join(root, 'collection')

test('缺少组件、平台不匹配或依赖版本不一致时保持基础排字', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'edition-runtime-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const current = () => compatibleRuntime(dir, code, 'darwin', 'arm64')
  assert.equal(current(), undefined)
  const lines = (await fs.readFile(path.join(code, 'requirements.txt'), 'utf8')).trim().split(/\r?\n/)
  const manifest = {
    os: 'darwin',
    arch: 'arm64',
    python: '3.12.16',
    packages: Object.fromEntries(lines.map((line) => line.split('=='))),
  }
  const write = () => fs.writeFile(path.join(dir, 'runtime.json'), JSON.stringify(manifest))
  await write()
  assert.equal(current(), undefined)
  await fs.mkdir(path.join(dir, 'python/bin'), { recursive: true })
  await fs.writeFile(path.join(dir, 'python/bin/python3.12'), '', { mode: 0o700 })
  assert.equal(current(), dir)
  assert.equal(compatibleRuntime(dir, code, 'linux', 'arm64'), undefined)
  assert.equal(compatibleRuntime(dir, code, 'darwin', 'x64'), undefined)
  manifest.arch = 'x64'
  await write()
  assert.equal(current(), undefined)
  manifest.arch = 'arm64'
  manifest.packages.torch = '0.0.0'
  await write()
  assert.equal(current(), undefined)
})

test('直接打包禁止将本机 Python 带到错误平台，基础包不包含任何权重', async () => {
  const config = require.resolve('../desktop/builder.cjs')
  const old = process.env.MANGABABEL_COLLECTION_RUNTIME
  try {
    delete process.env.MANGABABEL_COLLECTION_RUNTIME
    const basic = require(config)
    assert.deepEqual(basic.mac.extraResources, [])
    await basic.beforePack({ electronPlatformName: 'linux', arch: 1 })
    delete require.cache[config]
    process.env.MANGABABEL_COLLECTION_RUNTIME = path.join(root, 'build/absent-test-runtime')
    const pack = require(config)
    const { Arch } = require('electron-builder')
    for (const [electronPlatformName, arch] of [
      ['linux', Arch.arm64],
      ['win32', Arch.x64],
      ['darwin', Arch.x64],
      ['darwin', Arch.universal],
    ])
      await assert.rejects(pack.beforePack({ electronPlatformName, arch }), /macOS arm64/)
    await assert.rejects(
      pack.beforePack({ electronPlatformName: 'darwin', arch: Arch.arm64 }),
      /Incompatible/
    )
    assert.ok(!pack.extraResources.some((r) => r.to === 'collection-runtime'))
    assert.ok(!pack.mac.extraResources[0].filter.includes('weights/*'))
  } finally {
    delete require.cache[config]
    if (old === undefined) delete process.env.MANGABABEL_COLLECTION_RUNTIME
    else process.env.MANGABABEL_COLLECTION_RUNTIME = old
  }
})
