// Electron-builder includes the production dependency tree. App sources and
// first-party assets use an allowlist to keep user libraries out of releases.
const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { compatibleRuntime } = require('./runtime.cjs')
const pins = require('../collection/assets.lock.json')
const directory = process.env.MANGABABEL_COLLECTION_RUNTIME

async function checkRuntime({ electronPlatformName, arch }) {
  if (!directory) return
  if (electronPlatformName !== 'darwin' || arch !== require('electron-builder').Arch.arm64)
    throw Error(
      'The collection runtime requires a macOS arm64 target. Unset MANGABABEL_COLLECTION_RUNTIME for a basic build.'
    )
  const runtime = compatibleRuntime(directory, path.resolve(__dirname, '../collection'))
  if (!runtime)
    throw Error(
      'Incompatible collection runtime. Rebuild it with scripts/stage-collection.py on Apple Silicon.'
    )
  for (const [name, expected] of Object.entries(pins)) {
    const file = path.join(runtime, 'weights', name)
    const hash = createHash('sha256')
    for await (const chunk of fs.createReadStream(file)) hash.update(chunk)
    if (hash.digest('hex') !== expected) throw Error('Collection asset mismatch: ' + name)
  }
}

module.exports = {
  appId: 'org.mangababel.desktop',
  productName: 'MangaBabel',
  copyright: 'Copyright © 2026 MangaBabel contributors',
  electronVersion: require('../package.json').devDependencies.electron,
  directories: { output: 'release', buildResources: 'resources' },
  asar: true,
  asarUnpack: ['node_modules/@img/**/*', 'node_modules/sharp/**/*'],
  npmRebuild: false,
  beforePack: checkRuntime,
  extraResources: [
    'THIRD_PARTY_NOTICES.txt',
    { from: 'collection', to: 'collection', filter: ['*.py', '*.json', '*.txt', 'licenses/*.txt'] },
  ],
  files: [
    'package.json',
    'desktop/{main,preload,guest,plate,runtime}.cjs',
    'desktop/vault.mjs',
    'server/*.mjs',
    'build/ui/**/*',
    'LICENSE',
  ],
  artifactName: 'MangaBabel-${version}-${os}-${arch}.${ext}',
  mac: {
    extraResources: directory
      ? [
          {
            from: path.resolve(directory),
            to: 'collection-runtime',
            filter: [
              'python/**/*',
              ...Object.keys(pins).map((name) => 'weights/' + name),
              'runtime.json',
              '!**/__pycache__/**',
              '!**/*.pyc',
            ],
          },
        ]
      : [],
    category: 'public.app-category.books',
    icon: 'resources/icon.icns',
    target: ['dmg', 'zip'],
    identity: '-',
    hardenedRuntime: false,
  },
  dmg: {
    title: 'MangaBabel ${version}',
    contents: [
      { x: 135, y: 175, type: 'file' },
      { x: 405, y: 175, type: 'link', path: '/Applications' },
    ],
  },
  win: { target: ['zip', 'nsis'], icon: 'resources/icon.ico', signExecutable: false },
  nsis: {
    oneClick: false,
    perMachine: false,
    allowToChangeInstallationDirectory: true,
    artifactName: 'MangaBabel-${version}-win-${arch}-setup.${ext}',
  },
  linux: { target: ['tar.gz'], category: 'Education', icon: 'assets/icon.png', executableName: 'mangababel' },
}
