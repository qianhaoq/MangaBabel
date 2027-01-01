// Isolate native dependencies per target. Do not bundle a development Mac's
// sharp/libvips binaries in the Windows, Linux or Intel builds.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { root } from '../server/common.mjs'
const [platform, arch = 'x64', ...targets] = process.argv.slice(2)
const flag = { darwin: '--mac', win32: '--win', linux: '--linux' }[platform]
if (
  !flag ||
  !['arm64', 'x64'].includes(arch) ||
  targets.some((t) => !['zip', 'dmg', 'nsis', 'tar.gz', 'AppImage', 'dir'].includes(t))
)
  throw Error('Usage: npm run cross -- <darwin|linux|win32> <x64|arm64> [zip|dmg|nsis|tar.gz|AppImage|dir]')
const work = path.join(root, 'build', 'cross')
fs.mkdirSync(work, { recursive: true })
const stage = fs.mkdtempSync(path.join(work, platform + '-' + arch + '-'))
const env = { ...process.env }
if (platform !== 'darwin' || arch !== 'arm64') delete env.MANGABABEL_COLLECTION_RUNTIME
function run(args) {
  execFileSync(process.execPath, args, { cwd: stage, stdio: 'inherit', env })
}
try {
  for (const file of [
    'desktop',
    'collection',
    'server',
    'build/ui',
    'package.json',
    'package-lock.json',
    'LICENSE',
    'THIRD_PARTY_NOTICES.txt',
    'assets/icon.png',
    'resources/icon.ico',
    'resources/icon.icns',
  ]) {
    fs.cpSync(path.join(root, file), path.join(stage, file), { recursive: true })
  }
  run([
    process.env.npm_execpath,
    'ci',
    '--omit=dev',
    '--os=' + platform,
    '--cpu=' + arch,
    ...(platform === 'linux' ? ['--libc=glibc'] : []),
    '--ignore-scripts',
    '--no-fund',
    '--no-audit',
  ])
  const native = 'sharp-' + platform + '-' + arch
  if (!fs.existsSync(path.join(stage, 'node_modules', '@img', native))) throw Error('Missing ' + native)
  run([
    path.join(root, 'node_modules', 'electron-builder', 'cli.js'),
    '--config',
    'desktop/builder.cjs',
    flag,
    ...targets,
    '--' + arch,
    '--publish',
    'never',
  ])
  const output = path.join(stage, 'release')
  for (const name of fs.readdirSync(output)) {
    if (!/\.(zip|dmg|exe|tar\.gz|AppImage)$/.test(name)) continue
    fs.mkdirSync(path.join(root, 'release'), { recursive: true })
    fs.copyFileSync(path.join(output, name), path.join(root, 'release', name))
  }
  if (targets.includes('dir'))
    fs.cpSync(output, path.join(root, 'release', platform + '-' + arch + '-dir'), { recursive: true })
} finally {
  if (!process.env.KEEP_STAGE) fs.rmSync(stage, { recursive: true, force: true })
}
