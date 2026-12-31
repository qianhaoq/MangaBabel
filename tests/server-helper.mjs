import { spawn } from 'node:child_process'
import { once } from 'node:events'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { root } from '../server/common.mjs'

export async function startWorkspace({ empty = true, dir } = {}) {
  const data = dir || (await fs.mkdtemp(path.join(os.tmpdir(), 'mangababel-test-')))
  const env = {
    ...process.env,
    MANGABABEL_LOCAL: '1',
    MANGABABEL_OFFLINE: '1',
    MANGABABEL_DSH_BRIDGE: path.join(data, 'test-dsh.json'),
    PORT: '0',
    MANGABABEL_DATA: data,
    MANGABABEL_EMPTY: empty ? '1' : '0',
  }
  for (const k of [
    'DEEPSEEK_API_KEY',
    'OPENAI_API_KEY',
    'DASHSCOPE_API_KEY',
    'DASHSCOPE_INTL_API_KEY',
    'OPENROUTER_API_KEY',
  ])
    delete env[k]
  const server = spawn(process.execPath, ['server/index.mjs'], {
    env,
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let errors = ''
  server.stderr.on('data', (chunk) => {
    errors += chunk
  })
  async function close(clean = true) {
    if (server.exitCode === null && server.signalCode === null) {
      const finished = once(server, 'exit')
      server.kill('SIGTERM')
      const hard = setTimeout(() => server.kill('SIGKILL'), 5000)
      try {
        await finished
      } finally {
        clearTimeout(hard)
      }
    }
    if (clean) await fs.rm(data, { recursive: true, force: true })
  }
  let base
  try {
    base = await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(Error('Server did not start. ' + errors)), 12000)
      server.once('error', (err) => {
        clearTimeout(t)
        reject(err)
      })
      server.once('exit', () => {
        clearTimeout(t)
        reject(Error('Server closed early. ' + errors))
      })
      server.stdout.on('data', (chunk) => {
        const url = String(chunk).match(/http:\/\/127\.0\.0\.1:\d+/)
        if (url) {
          clearTimeout(t)
          resolve(url[0])
        }
      })
    })
  } catch (err) {
    await close()
    throw err
  }
  const request = async (name, method = 'GET', input, extra = {}) => {
    const bytes = Buffer.isBuffer(input)
    const r = await fetch(base + '/api/' + name, {
      method,
      headers: { 'X-MangaBabel': '1', 'Content-Type': bytes ? 'image/png' : 'application/json', ...extra },
      body: bytes ? input : JSON.stringify(input),
    })
    const json = r.headers.get('content-type')?.includes('application/json')
    const item = json ? await r.json() : Buffer.from(await r.arrayBuffer())
    if (!r.ok) throw Object.assign(Error(item.error || 'request failed'), { status: r.status })
    return item
  }
  return { base, request, dir: data, close, errors: () => errors }
}
