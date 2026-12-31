import { readFile, lstat } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'

// Read a fresh grant for every operation. No remote URL, token or file path can
// be provided by tool arguments. Never forward credentials across redirects.
async function grant() {
  const file = process.env.MANGABABEL_DSH_BRIDGE || path.join(os.homedir(), '.mangababel', 'dsh.json')
  try {
    const stat = await lstat(file)
    if (
      !stat.isFile() ||
      stat.size > 2048 ||
      (process.platform !== 'win32' && ((stat.mode & 0o077) !== 0 || stat.uid !== process.getuid()))
    )
      throw Error()
    const { version, target, token } = JSON.parse(await readFile(file, 'utf8'))
    if (
      version !== 1 ||
      typeof token !== 'string' ||
      !/^[-_a-zA-Z0-9]{43}$/.test(token) ||
      typeof target !== 'string' ||
      !/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}\/dsh\/v1$/.test(target)
    )
      throw Error()
    return { target: new URL(target), token }
  } catch {
    throw Error('未连接到漫画塔。请在同一台电脑上打开 MangaBabel，在「DSH 插件」中启用连接。')
  }
}
export async function callDesktop(op, args = {}, signal) {
  const { target, token } = await grant()
  const timeout = AbortSignal.timeout(op === 'text' ? 235000 : 65000)
  let response, result
  try {
    response = await fetch(target, {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ ...args, op }),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    })
    result = await response.json()
  } catch {
    if (signal?.aborted) throw Error('已取消请求。')
    throw Error('漫画塔未响应，请检查本机客户端和 DSH 连接状态。')
  }
  if (!response.ok) throw Error(typeof result?.error === 'string' ? result.error : '漫画塔拒绝了本次操作。')
  return result
}
