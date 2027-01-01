import assert from 'node:assert/strict'
import { mkdirSync, copyFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import path from 'node:path'

// npm is the source of truth for the filename, including version changes.
export function packPlugin() {
  const destination = path.resolve(process.env.DSH_PACK_DIR || 'release')
  mkdirSync(destination, { recursive: true })
  copyFileSync('LICENSE', 'plugin/LICENSE')
  const packed = JSON.parse(
    execFileSync(
      process.execPath,
      [
        process.env.npm_execpath,
        'pack',
        './plugin',
        '--pack-destination',
        destination,
        '--ignore-scripts',
        '--json',
      ],
      { encoding: 'utf8' }
    )
  )
  assert.equal(packed.length, 1)
  return path.join(destination, packed[0].filename)
}

if (import.meta.main) console.log(packPlugin())
