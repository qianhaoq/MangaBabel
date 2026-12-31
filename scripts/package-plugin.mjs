import { mkdirSync, copyFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
mkdirSync('release', { recursive: true })
copyFileSync('LICENSE', 'plugin/LICENSE')
execFileSync(
  process.execPath,
  [process.env.npm_execpath, 'pack', './plugin', '--pack-destination', 'release', '--ignore-scripts'],
  { stdio: 'inherit' }
)
