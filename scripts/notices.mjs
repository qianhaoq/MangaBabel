import fs from 'node:fs'
import path from 'node:path'
const read = (file) => fs.readFileSync(file, 'utf8').trim()
const modules = [
  'react',
  'react-dom',
  'scheduler',
  'lucide-react',
  'fflate',
  'saxes',
  'xmlchars',
  'semver',
  'sharp',
  'detect-libc',
  '@img/colour',
]
const notices = [
  'MangaBabel · Third-party notices\n\nThe MIT license covers the original application code. Other works retain their own licenses. See the Electron and Chromium notices shipped next to this file.',
]
for (const name of modules) {
  const folder = path.join('node_modules', name)
  const pkg = JSON.parse(read(path.join(folder, 'package.json')))
  const file = fs.readdirSync(folder).find((n) => /^licen[cs]e(\.md)?$/i.test(n))
  notices.push(
    name +
      ' ' +
      pkg.version +
      ' · ' +
      pkg.license +
      '\n\n' +
      read(file ? path.join(folder, file) : path.join('resources', 'notices', name + '.txt'))
  )
}
const folder = path.join('node_modules', '@img')
const lib = fs
  .readdirSync(folder)
  .find((name) => name.startsWith('sharp-libvips-') || name.startsWith('sharp-win32-'))
if (!lib) throw Error('The sharp native image package is missing.')
const libDir = path.join(folder, lib)
notices.push(
  'libvips and supporting libraries · dynamically linked\nProject and build instructions https://github.com/lovell/sharp-libvips\nSource releases https://github.com/libvips/libvips/releases\nNative libraries are outside app.asar in app.asar.unpacked/node_modules/@img/. You may replace these libraries with compatible modified versions.\n\n' +
    read(path.join(libDir, 'README.md')).replace(/^# .*\n/, '') +
    '\n' +
    read(path.join(libDir, 'versions.json'))
)
notices.push(read('resources/notices/LGPL-3.0.txt'))
notices.push(
  'Ma Shan Zheng · https://github.com/google/fonts/tree/main/ofl/mashanzheng\nConverted to WOFF2 with FontTools.\n\n' +
    read('assets/fonts/OFL.txt')
)
notices.push(
  'LXGW WenKai Medium v1.530 · https://github.com/lxgw/LxgwWenKai/releases/tag/v1.530\nWeb font converted to WOFF2 using FontTools.\n\n' +
    read('assets/fonts/OFL-WenKai.txt')
)
fs.writeFileSync('THIRD_PARTY_NOTICES.txt', notices.join('\n\n' + '-'.repeat(67) + '\n\n') + '\n')
