const fs = require('node:fs')
const path = require('node:path')

// Compare the staged manifest with the worker shipped alongside it. Reject
// incompatible runtimes without launching an interpreter or blocking reading.
function compatibleRuntime(directory, code, os = process.platform, arch = process.arch) {
  if (!directory || os !== 'darwin' || arch !== 'arm64') return
  try {
    const dir = path.resolve(directory)
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'runtime.json'), 'utf8'))
    if (manifest.os !== os || manifest.arch !== arch || !/^3\.12\.\d+$/.test(manifest.python)) return
    const requirements = fs.readFileSync(path.join(code, 'requirements.txt'), 'utf8').trim().split(/\r?\n/)
    if (Object.keys(manifest.packages).length !== requirements.length) return
    for (const line of requirements) {
      const [name, version] = line.split('==')
      if (!version || manifest.packages[name] !== version) return
    }
    const python = path.join(dir, 'python/bin/python3.12')
    if (!fs.statSync(python).isFile()) return
    fs.accessSync(python, fs.constants.X_OK)
    return dir
  } catch {
    return undefined
  }
}

module.exports = { compatibleRuntime }
