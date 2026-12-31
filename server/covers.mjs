import { catalog } from './catalog.mjs'
import * as store from './store.mjs'
import { check, AppError } from './common.mjs'

// Stable series art, explicitly labelled as Japanese volume 1. A project
// checkout and every installer contain only the identifiers, never the covers.
const ids = new Set(catalog.map((item) => item.seriesKey))
const inflight = new Map()
export function coverSource(key) {
  const id = key === 'onepiece100' ? 'onepiece001' : key
  check(ids.has(id), '没有此作品的原站封面。', 404)
  return 'https://www.shonenjump.com/j/comics/_comicimage/' + id + '.jpg'
}
export async function publisherCover(key) {
  const url = coverSource(key)
  const pref = 'publisher-cover-v1:' + url
  const saved = store.getPref(pref, '')
  if (saved) {
    try {
      return store.getCover(saved)
    } catch {}
  }
  check(process.env.MANGABABEL_OFFLINE !== '1', '封面尚未缓存。', 404)
  if (!inflight.has(url)) {
    const task = (async () => {
      try {
        const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(14000) })
        check(
          response.ok &&
            response.headers.get('content-type')?.startsWith('image/') &&
            Number(response.headers.get('content-length') || 0) < 8e6,
          '封面暂不可用。'
        )
        const bytes = Buffer.from(await response.arrayBuffer())
        check(bytes.length > 1000 && bytes.length < 8e6, '无效的封面。')
        const id = (await store.storeCover(bytes)).split('/').pop()
        store.putPref(pref, id)
        return store.getCover(id)
      } catch {
        throw new AppError('出版社封面暂不可用。', 404)
      }
    })().finally(() => inflight.delete(url))
    inflight.set(url, task)
  }
  return inflight.get(url)
}
