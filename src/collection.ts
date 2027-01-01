import { useEffect, useState } from 'react'
import { api, errorMessage, type Page, type State, type Box } from './model'

type SavedPage = Pick<Page, 'idx' | 'version' | 'translatedAt' | 'blocks' | 'target' | 'width' | 'height'>
export type Edition = {
  src: string
  background: string
  version: number
  target: string
  count: number
  review: number[]
  unboxed: Box[]
  hotspots: { index: number; box: Box; angle: number }[]
}

export const enabledFor = (s: State) =>
  s.collection?.available &&
  s.settings.collection !== false &&
  ['zh-Hans', 'zh-Hant', 'yue-Hant'].includes(s.settings.target)
export const hasText = (p: SavedPage) => !!p.translatedAt && p.blocks.some((b) => b.box && b.zh.trim())

export async function fetchEdition(id: string, p: SavedPage, signal: AbortSignal) {
  const { idx, target, version } = p
  const record = await api<Edition>('books/' + id + '/edition/' + idx, 'POST', { target, version }, signal)
  if (record.version !== version || record.target !== target) throw Error('此页已更新，请重新打开。')
  return record
}

// Associate the decoded raster with this exact saved page. A late page, stale
// response, changed language or unsaved edit must never cover the new draft.
export function useEdition(id: string, page: Page | null, enabled: boolean) {
  const [entry, set] = useState<{ page: Page; id: string; edition?: Edition; error?: string }>()
  const current = enabled && page && hasText(page) ? page : null
  useEffect(() => {
    if (!current) {
      set(undefined)
      return
    }
    const ctrl = new AbortController()
    const load = async () => {
      const edition = await fetchEdition(id, current, ctrl.signal)
      if (ctrl.signal.aborted) return
      const img = new Image()
      img.src = edition.src
      await img.decode()
      if (img.naturalWidth !== current.width || img.naturalHeight !== current.height)
        throw Error('页面尺寸发生变化。')
      if (!ctrl.signal.aborted) set({ page: current, id, edition })
    }
    load().catch((e) => {
      if (!ctrl.signal.aborted) set({ page: current, id, error: errorMessage(e) })
    })
    return () => ctrl.abort()
  }, [current, id])
  const active = entry?.page === current && entry?.id === id ? entry : undefined
  // The browser may load the full image a second time. The clean plate is
  // lazy. Either request can see a newer save and return a conflict.
  const onFailure = () =>
    set((previous) =>
      active && previous === active
        ? { page: active.page, id, error: '成稿或底图读取失败，已恢复基础排字。' }
        : previous
    )
  return { pending: !!current && !active, ...active, onFailure }
}
