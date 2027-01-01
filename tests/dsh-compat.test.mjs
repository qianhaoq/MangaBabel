import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import semver from 'semver'

const read = async (file) => JSON.parse(await readFile(new URL(file, import.meta.url), 'utf8'))
const plugin = await read('../plugin/package.json')
const policy = await read('../.github/dsh-compat.json')

test('the SDK and probe baseline agree with the shipped DSH and Node ranges', () => {
  assert.equal(plugin.devDependencies['@deepseek-ai/dsh-tools'], policy.baseline)
  assert.equal(plugin.peerDependencies['@deepseek-ai/dsh-tools'], plugin.engines.dsh)
  assert.ok(semver.satisfies(policy.baseline, plugin.engines.dsh))
  for (const version of ['24.22.3', '24.24.0', '26.13.1'])
    assert.ok(semver.satisfies(version, plugin.engines.node))
  for (const version of ['22.12.0', '24.22.1', '26.13.0'])
    assert.ok(!semver.satisfies(version, plugin.engines.node))
})

test('DSH includes prereleases, so the next minor RC must also be excluded', () => {
  const accepts = (version) => semver.satisfies(version, plugin.engines.dsh, { includePrerelease: true })
  for (const version of ['0.4.0-rc.2', '0.4.0', '0.4.1']) assert.ok(accepts(version), version)
  for (const version of ['0.3.0-rc.1', '0.4.0-rc.1', '0.5.0-alpha.1', '0.5.0-rc.1', '0.5.0']) {
    assert.ok(!accepts(version), version)
  }
})
