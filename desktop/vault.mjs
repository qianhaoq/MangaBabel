import path from 'node:path'
import fs from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { AppError } from '../server/common.mjs'

// Each file is bound to one provider + canonical endpoint. No key is ever
// written to the SQLite library, renderer storage, backups or plaintext logs.
export async function openVault(safeStorage, dir, platform = process.platform) {
  const keys = new Map()
  const file = (id) => path.join(dir, id + '.bin')
  let warning = ''
  async function requireOS() {
    if (
      !(await safeStorage.isAsyncEncryptionAvailable()) ||
      (platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')
    ) {
      throw new AppError('系统密钥存储暂不可用。请取消“记住密钥”后仅本次使用。')
    }
  }
  const vault = {
    available: true,
    get warning() {
      return warning
    },
    get: (id) => keys.get(id),
    async set(id, key) {
      const temp = file(id) + '.' + randomUUID() + '.tmp'
      try {
        await requireOS()
        const bytes = await safeStorage.encryptStringAsync(JSON.stringify({ id, key }))
        await fs.mkdir(dir, { recursive: true, mode: 0o700 })
        await fs.writeFile(temp, bytes, { mode: 0o600, flag: 'wx' })
        await fs.rename(temp, file(id))
        keys.set(id, key)
      } catch {
        await fs.rm(temp, { force: true }).catch(() => {})
        throw new AppError('系统未能安全保存这把密钥。可取消“记住密钥”后仅本次使用。')
      }
    },
    async remove(id) {
      await fs.rm(file(id), { force: true })
      keys.delete(id)
    },
  }
  const files = await fs.readdir(dir).catch(() => [])
  for (const name of files.filter((n) => /^[a-f0-9]{24}\.bin$/.test(n))) {
    try {
      await requireOS()
      const id = name.slice(0, 24)
      const encrypted = await fs.readFile(file(id))
      const res = await safeStorage.decryptStringAsync(encrypted)
      const data = JSON.parse(res.result)
      if (data.id !== id || typeof data.key !== 'string') throw Error()
      keys.set(id, data.key)
      if (res.shouldReEncrypt) await vault.set(id, data.key)
    } catch {
      warning = '有已保存的密钥未能解锁。检查系统钥匙串，或重新输入该密钥。'
    }
  }
  return vault
}
