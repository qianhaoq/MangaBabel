// Electron-builder includes the production dependency tree. App sources and
// first-party assets use an allowlist to keep user libraries out of releases.
module.exports = {
  appId: 'org.mangababel.desktop',
  productName: 'MangaBabel',
  copyright: 'Copyright © 2026 MangaBabel contributors',
  electronVersion: require('../package.json').devDependencies.electron,
  directories: { output: 'release', buildResources: 'resources' },
  asar: true,
  asarUnpack: ['node_modules/@img/**/*', 'node_modules/sharp/**/*'],
  npmRebuild: false,
  extraResources: [
    'THIRD_PARTY_NOTICES.txt',
    { from: 'collection', to: 'collection', filter: ['*.py', '*.json', '*.txt', 'licenses/*.txt'] },
    ...(process.env.MANGABABEL_COLLECTION_RUNTIME
      ? [
          {
            from: process.env.MANGABABEL_COLLECTION_RUNTIME,
            to: 'collection-runtime',
            filter: ['python/**/*', 'weights/*', 'runtime.json', '!**/__pycache__/**', '!**/*.pyc'],
          },
        ]
      : []),
  ],
  files: [
    'package.json',
    'desktop/{main,preload,guest,plate}.cjs',
    'desktop/vault.mjs',
    'server/*.mjs',
    'build/ui/**/*',
    'LICENSE',
  ],
  artifactName: 'MangaBabel-${version}-${os}-${arch}.${ext}',
  mac: {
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
