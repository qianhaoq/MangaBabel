import { useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Bookmark,
  History,
  Settings,
  Languages,
  Search,
  Plus,
  LayoutDashboard,
  Folder,
  FolderPlus,
  Menu as MenuIcon,
  X,
  CircleHelp,
  TriangleAlert,
  CheckCircle2,
  PanelLeft,
  Cloud,
  Cpu,
  BookA,
  Plug,
} from 'lucide-react'
import {
  api,
  jobLive,
  engineName,
  errorMessage,
  pageTitle,
  platformName,
  remember,
  safeRead,
  type Actions,
  type Book,
  type Job,
  type LocalStatus,
  type ModalType,
  type Mode,
  type State,
  type View,
} from './model'
import { IconBtn, SourceMark, Spinner } from './ui'
import { Shelf } from './Shelf'
import { Dialogs } from './Dialogs'
import { Tasks, Glossary } from './Tools'
import { Reader } from './Reader'
import './style.css'
import './reader.css'
import { TargetPicker } from './Settings'
import './preferences.css'
import './ink.css'
import './feature.css'

type Route = { view: View; folder: string; id: string; mode?: Mode; page?: number; key: string }
function routeFromUrl(): Route {
  const [p, qs] = location.hash.slice(1).replace(/^\//, '').split('?')
  const [tab, id] = p.split('/')
  const q = new URLSearchParams(qs)
  return {
    view: (Object.hasOwn(pageTitle, tab) ? tab : 'home') as View,
    folder: q.get('folder') || '',
    id: tab === 'read' && /^[a-f0-9]{24}$/.test(id) ? id : '',
    mode: (q.get('mode') || undefined) as Mode | undefined,
    page: Math.floor(Number(q.get('p'))) || undefined,
    key: crypto.randomUUID(),
  }
}
const panels = [
  { id: 'home', icon: LayoutDashboard },
  { id: 'library', icon: Bookmark },
  { id: 'history', icon: History },
  { id: 'tasks', icon: Languages },
  { id: 'glossary', icon: BookA },
] as const
function App() {
  const [state, set] = useState<State | null>(null)
  const [status, setStatus] = useState<LocalStatus>()
  const [route, setRoute] = useState(routeFromUrl)
  const [error, setError] = useState('')
  const [sidebar, setSidebar] = useState(false)
  const [small, collapse] = useState(safeRead('small') === 'yes')
  const [modal, showDialog] = useState<ModalType | null>(null)
  const [query, search] = useState('')
  const [opening, markOpening] = useState(false)
  const [toast, notify] = useState<{ kind: 'info' | 'error'; msg: string } | null>(null)
  const [searchMobile, setSearchMobile] = useState(false)
  const timer = useRef<number>(0),
    searchInput = useRef<HTMLInputElement>(null),
    prevRoute = useRef(''),
    lastRequest = useRef(0)
  const notice = useCallback<Actions['notice']>((msg, kind = 'info') => {
    clearTimeout(timer.current)
    notify({ msg, kind })
    timer.current = window.setTimeout(() => notify(null), kind === 'error' ? 6500 : 2900)
  }, [])
  const refresh = useCallback(async () => {
    const n = ++lastRequest.current
    const r = await api<State>('state')
    if (lastRequest.current === n) {
      setError('')
      set(r)
    }
  }, [])
  const checkStatus = useCallback(
    () =>
      api<LocalStatus>('status')
        .then(setStatus)
        .catch(() => {}),
    []
  )
  useEffect(() => {
    refresh().catch((e) => setError(errorMessage(e)))
    checkStatus()
    const handle = () => {
      setRoute(routeFromUrl())
      showDialog(null)
      setSidebar(false)
      search('')
      setSearchMobile(false)
      window.scrollTo(0, 0)
    }
    const focus = () => {
      refresh().catch(() => {})
      checkStatus()
    }
    window.addEventListener('hashchange', handle)
    window.addEventListener('focus', focus)
    return () => {
      window.removeEventListener('hashchange', handle)
      window.removeEventListener('focus', focus)
    }
  }, [refresh, checkStatus])
  useEffect(
    () =>
      window.mangaBabel?.onCommand(async (message) => {
        try {
          if (message.kind === 'refresh') {
            await refresh()
            return
          }
          if (message.kind === 'open' && message.id) {
            await refresh()
            const hash = '#/read/' + message.id + '?p=' + message.page
            if (location.hash === hash) setRoute(routeFromUrl())
            else location.hash = hash
          } else if (message.kind === 'library') location.hash = '#/library'
          else if (message.kind === 'dsh') showDialog({ kind: 'settings', tab: 'dsh' })
          else if (message.kind === 'add' || message.kind === 'settings' || message.kind === 'help')
            showDialog({ kind: message.kind })
        } catch (e) {
          notice(errorMessage(e), 'error')
        }
      }),
    [refresh, notice]
  )
  const activeJobs = state?.jobs.filter(jobLive).length || 0
  useEffect(() => {
    if (!activeJobs) return
    let stopped = false
    let t = 0
    const update = async () => {
      try {
        const patch = await api<Pick<State, 'books' | 'jobs'>>('jobs')
        if (!stopped) set((s) => (s ? { ...s, ...patch } : s))
      } catch {}
      if (!stopped) t = window.setTimeout(update, 950)
    }
    t = window.setTimeout(update, 700)
    return () => {
      stopped = true
      clearTimeout(t)
    }
  }, [activeJobs, state?.settings.target])
  const go = useCallback<Actions['go']>((view, folder = '') => {
    const target = '#/' + view + (folder ? '?folder=' + encodeURIComponent(folder) : '')
    setSidebar(false)
    showDialog(null)
    search('')
    setSearchMobile(false)
    if (location.hash === target) {
      setRoute(routeFromUrl())
      window.scrollTo(0, 0)
    } else location.hash = target
  }, [])
  const show = useCallback<Actions['show']>(
    (m) => {
      showDialog(m)
      setSidebar(false)
      if (m?.kind === 'settings') checkStatus()
    },
    [checkStatus]
  )
  const patch = useCallback<Actions['patch']>(async (b, updates) => {
    const edited = await api<Book>('books/' + b.id, 'PATCH', updates)
    set((s) => (s ? { ...s, books: s.books.map((row) => (row.id === b.id ? edited : row)) } : s))
    return edited
  }, [])
  const star: Actions['star'] = async (b) => {
    try {
      if (b.addedAt) await patch(b, { saved: !b.saved })
      else {
        await api('books', 'POST', { ...b, saved: true })
        await refresh()
      }
      notice((b.saved ? '已取消收藏《' : '已收藏《') + b.title + '》')
    } catch (e) {
      notice(errorMessage(e), 'error')
    }
  }
  const open: Actions['open'] = async (b, mode, page) => {
    if (opening) return
    markOpening(true)
    try {
      let doc = b
      if (!b.addedAt) doc = await api<Book>('books', 'POST', { ...b, saved: false })
      await patch(doc, { opened: true })
      await refresh()
      if (!route.id) prevRoute.current = location.hash || '#/home'
      const q = new URLSearchParams()
      if (mode) q.set('mode', mode)
      if (page) q.set('p', String(page))
      const target = '#/read/' + doc.id + (q.size ? '?' + q : '')
      showDialog(null)
      setSidebar(false)
      if (location.hash === target) setRoute(routeFromUrl())
      else location.hash = target
    } catch (e) {
      notice(errorMessage(e), 'error')
    } finally {
      markOpening(false)
    }
  }
  const translate: Actions['translate'] = async (b, mode, page = 1, box, replace = false) => {
    if (!state) return
    const start = async () => {
      const j = await api<Job>('books/' + b.id + '/translate', 'POST', {
        mode,
        page,
        box,
        proof:
          mode === 'chapter' &&
          (state.settings.provider === 'deepseek' ||
            (state.settings.provider === 'custom' && /^deepseek[-/]/i.test(state.settings.model))) &&
          !state.settings.visionModel,
      })
      set((s) => (s ? { ...s, jobs: [j, ...s.jobs] } : s))
      return j
    }
    if (
      mode !== 'edition' &&
      state.settings.provider !== 'local' &&
      !state.providers.find((p) => p.id === state.settings.provider)?.ready
    ) {
      show({ kind: 'settings' })
      notice('请先配置云端密钥。', 'error')
      return
    }
    if (mode === 'chapter' || replace) {
      const cloud = state.settings.provider !== 'local'
      show({
        kind: 'confirm',
        title: mode === 'chapter' ? '翻译整话？' : '重新翻译这一页？',
        message:
          (mode === 'chapter'
            ? '将按顺序翻译《' + b.title + '》' + b.chapter + ' 中尚未翻译的页面，保留已有译文。'
            : '将用新译文替换本页现有的译文和位置调整。') +
          '将用 ' +
          engineName(state.settings) +
          ' 译为' +
          state.languages[state.settings.target] +
          '。' +
          (cloud
            ? state.settings.visionModel && state.settings.visionModel !== state.settings.model
              ? '页面将先发送至 ' +
                state.settings.visionModel +
                ' 识别，再由翻译模型处理文本。两次调用都可能产生费用。'
              : '页面会发送至所选服务，可能产生费用。'
            : '在本机处理。') +
          (cloud ? '会带上同一服务中本作已读场景、人物和称呼摘要。' : '') +
          (cloud && mode === 'chapter' ? '连续翻译时附上本次任务前一页末尾的最多三条对白。' : '') +
          (mode === 'chapter' &&
          (state.settings.provider === 'deepseek' ||
            (state.settings.provider === 'custom' && /^deepseek[-/]/i.test(state.settings.model))) &&
          !state.settings.visionModel
            ? '有疑问的页面最多追加一次文本校对，按服务商计费。'
            : ''),
        confirm: mode === 'chapter' ? '开始翻译' : '重新翻译',
        action: async () => {
          await start()
          notice('已加入翻译队列')
        },
      })
      return
    }
    try {
      return await start()
    } catch (e) {
      notice(errorMessage(e), 'error')
    }
  }
  const actions: Actions = { go, show, notice, refresh, open, star, patch, translate }
  const focusSearch = () => {
    setSearchMobile(true)
    window.setTimeout(() => searchInput.current?.focus(), 40)
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (modal || route.id) return
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        focusSearch()
      }
      if (e.key === 'Escape') {
        search('')
        setSearchMobile(false)
        setSidebar(false)
        searchInput.current?.blur()
      }
      if (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName || '')) {
        e.preventDefault()
        focusSearch()
      }
    }
    const paste = (e: ClipboardEvent) => {
      if (modal || route.id || ['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName || '')) return
      const img = Array.from(e.clipboardData?.files || []).filter((f) => f.type.startsWith('image/'))
      if (img.length) {
        e.preventDefault()
        show({ kind: 'add', start: 'upload', files: img })
      } else {
        const text = e.clipboardData?.getData('text')?.trim()
        if (text && /^https?:\/\/\S+$/i.test(text)) {
          e.preventDefault()
          show({ kind: 'add', url: text })
        }
      }
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('paste', paste)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('paste', paste)
    }
  }, [modal, route.id, show])
  const { view, folder } = route
  const current = state?.books.find((b) => b.id === route.id)
  useEffect(() => {
    document.title =
      (current ? current.title + ' · ' + current.chapter : folder || pageTitle[view]) + ' · 漫画塔 MangaBabel'
  }, [view, folder, current])
  if (!state)
    return (
      <div className="start">
        <img src="/icon.png" alt="" />
        {error ? (
          <>
            <p>{error}</p>
            <button className="btn dark" onClick={() => location.reload()}>
              重新加载
            </button>
          </>
        ) : (
          <Spinner />
        )}
      </div>
    )
  const local = state.settings.provider === 'local'
  const ready = local
    ? status?.models.some(
        (m) => m.name === state.settings.model || m.name === state.settings.model + ':latest'
      )
    : state.providers.find((p) => p.id === state.settings.provider)?.ready
  const saved = state.books.filter((b) => b.saved)
  const also = !!query.trim()
  const launchFiles = (files: File[]) => {
    if (files.length) show({ kind: 'add', files, start: 'upload', folder })
  }
  const closeReader = () => {
    location.hash = prevRoute.current || '#/home'
    refresh().catch(() => {})
  }
  const heads = state.folders
  return (
    <>
      {current ? (
        <Reader
          key={route.key + state.settings.target}
          book={current}
          initialMode={route.mode}
          initialPage={routeFromUrl().page || route.page}
          state={state}
          actions={actions}
          onClose={closeReader}
          modal={!!modal}
        />
      ) : (
        <div
          className={'app-shell ' + (sidebar ? 'mobile-open ' : '') + (small ? 'collapsed ' : '')}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes('Files')) e.preventDefault()
          }}
          onDrop={(e) => {
            if (!modal && e.dataTransfer.files.length) {
              e.preventDefault()
              launchFiles(Array.from(e.dataTransfer.files))
            }
          }}
        >
          <button className="sidebar-shade" aria-label="关闭侧栏" onClick={() => setSidebar(false)} />
          <aside className="side">
            <div className="brand-row">
              <button className="brand" onClick={() => go('home')} aria-label="漫画塔工作台">
                <img src="/icon.png" alt="" />
                <b>
                  漫画塔<small>MangaBabel</small>
                </b>
              </button>
              <IconBtn
                className="collapse"
                label={small ? '展开侧栏' : '收起侧栏'}
                onClick={() => {
                  collapse(!small)
                  remember('small', small ? 'no' : 'yes')
                }}
              >
                <PanelLeft size={17} />
              </IconBtn>
              <IconBtn className="close-nav" label="收起导航" onClick={() => setSidebar(false)}>
                <X size={18} />
              </IconBtn>
            </div>
            <div className="side-scroll">
              <nav className="group primary">
                {panels.map(({ id, icon: Icon }) => (
                  <button
                    key={id}
                    title={pageTitle[id]}
                    className={'nav-item ' + (view === id && !folder ? 'active' : '')}
                    onClick={() => go(id)}
                  >
                    <Icon size={19} />
                    <span>{pageTitle[id]}</span>
                    {id === 'library' && saved.length > 0 && <small>{saved.length}</small>}
                    {id === 'tasks' && activeJobs > 0 && <small className="job-badge">{activeJobs}</small>}
                  </button>
                ))}
                <button
                  className="nav-item dsh-nav"
                  title="DSH 插件"
                  onClick={() => show({ kind: 'settings', tab: 'dsh' })}
                >
                  <Plug size={19} />
                  <span>DSH 插件</span>
                  {state.bridge.enabled && <i className="dsh-live" />}
                </button>
              </nav>
              <div className="group">
                <div className="section-label">
                  <span>漫画来源</span>
                </div>
                {(['plus', 'jump', 'local'] as const).map((p) => (
                  <button
                    className={'nav-item src-nav ' + (view === p ? 'active' : '')}
                    title={platformName[p]}
                    key={p}
                    onClick={() => go(p)}
                  >
                    <SourceMark platform={p} />
                    <span>{platformName[p]}</span>
                  </button>
                ))}
              </div>
              <div className="group folders">
                <div className="section-label">
                  <span>收藏夹</span>
                  <IconBtn label="新建收藏夹" onClick={() => show({ kind: 'folder' })}>
                    <Plus size={16} />
                  </IconBtn>
                </div>
                {heads.map((f, i) => (
                  <button
                    key={f}
                    title={f}
                    className={'nav-item ' + (folder === f ? 'active' : '')}
                    onClick={() => go('library', f)}
                  >
                    <Folder
                      size={18}
                      style={{ color: ['#e76e48', '#c29744', '#659875', '#688cbe'][i % 4] }}
                      fill="currentColor"
                      fillOpacity=".15"
                    />
                    <span>{f}</span>
                    <small>{saved.filter((b) => b.folder === f).length || ''}</small>
                  </button>
                ))}
                {!heads.length && (
                  <button
                    className="nav-item new-folder"
                    onClick={() => show({ kind: 'folder' })}
                    title="新建收藏夹"
                  >
                    <FolderPlus size={18} />
                    <span>新建收藏夹</span>
                  </button>
                )}
              </div>
            </div>
            <div className="side-bottom">
              <div className="side-mascot">
                <img src="/art/penguin.webp" draggable="false" alt="" />
              </div>
              <button className="engine-btn" onClick={() => show({ kind: 'settings' })} title="翻译设置">
                <div className={'model-icon ' + (ready ? 'ok' : '')}>
                  {local ? <Cpu size={18} /> : <Cloud size={18} />}
                  <i />
                </div>
                <div>
                  <strong>{!ready && !local ? '配置翻译模型' : engineName(state.settings)}</strong>
                  <small>
                    {ready === undefined
                      ? '检测中'
                      : ready
                        ? local
                          ? '本地翻译'
                          : '云端翻译'
                        : local
                          ? '未就绪'
                          : '添加 API Key'}
                  </small>
                </div>
                <Settings size={17} />
              </button>
            </div>
          </aside>
          <main className="workspace">
            <div className="content-wrap">
              <header className={'topbar ' + (searchMobile ? 'mobile-search' : '')}>
                <IconBtn className="show-nav" label="打开导航" onClick={() => setSidebar(true)}>
                  <MenuIcon size={23} />
                </IconBtn>
                {small && (
                  <IconBtn
                    className="show-panel"
                    label="展开侧栏"
                    onClick={() => {
                      collapse(false)
                      remember('small', 'no')
                    }}
                  >
                    <PanelLeft size={19} />
                  </IconBtn>
                )}
                <h1>
                  {folder || pageTitle[view]}
                  {view === 'home' && !folder && (
                    <span className="title-seal" aria-hidden="true">
                      译
                    </span>
                  )}
                </h1>
                <div className="header-actions">
                  <TargetPicker state={state} actions={actions} compact />
                  <label className="search">
                    <Search size={18} />
                    <input
                      ref={searchInput}
                      aria-label="搜索漫画或粘贴链接"
                      placeholder="搜索漫画或粘贴链接"
                      value={query}
                      onChange={(e) => search(e.target.value)}
                      onKeyDown={(e) => {
                        if (
                          e.key === 'Enter' &&
                          !e.nativeEvent.isComposing &&
                          /^https?:\/\//i.test(query.trim())
                        ) {
                          e.preventDefault()
                          show({ kind: 'add', url: query.trim(), folder })
                        }
                      }}
                    />
                    {query ? (
                      <IconBtn label="清空搜索" onClick={() => search('')}>
                        <X size={15} />
                      </IconBtn>
                    ) : (
                      <kbd>{window.mangaBabel?.platform === 'darwin' ? '⌘' : 'Ctrl'} K</kbd>
                    )}
                  </label>
                  <IconBtn className="open-search" label="搜索" onClick={focusSearch}>
                    <Search size={20} />
                  </IconBtn>
                  <IconBtn
                    className="close-search"
                    label="退出搜索"
                    onClick={() => {
                      setSearchMobile(false)
                      search('')
                    }}
                  >
                    <X size={19} />
                  </IconBtn>
                  <button
                    className="btn primary add-primary"
                    onClick={() =>
                      show({
                        kind: 'add',
                        url: /^https?:/.test(query) ? query : '',
                        folder,
                        start: view === 'local' ? 'upload' : 'link',
                      })
                    }
                  >
                    <Plus size={19} strokeWidth={2.2} />
                    <span>添加漫画</span>
                  </button>
                </div>
              </header>
              {view === 'tasks' && !also ? (
                <Tasks state={state} actions={actions} />
              ) : view === 'glossary' && !also ? (
                <Glossary state={state} actions={actions} />
              ) : (
                <Shelf
                  key={view + folder}
                  state={state}
                  actions={actions}
                  folder={folder}
                  view={view}
                  query={query}
                  clear={() => search('')}
                />
              )}
              <footer>
                <span>漫画塔 · MangaBabel</span>
                <button onClick={() => show({ kind: 'help' })}>
                  <CircleHelp size={14} />
                  使用帮助
                </button>
              </footer>
            </div>
          </main>
        </div>
      )}
      {modal && (
        <Dialogs
          key={modal.kind + (modal.kind === 'settings' ? modal.tab || '' : '')}
          dialog={modal}
          actions={actions}
          state={state}
          status={status}
        />
      )}
      {toast && (
        <div
          className={'toast ' + toast.kind}
          role={toast.kind === 'error' ? 'alert' : 'status'}
          onClick={() => notify(null)}
        >
          {toast.kind === 'error' ? <TriangleAlert size={17} /> : <CheckCircle2 size={17} />}
          <span>{toast.msg}</span>
        </div>
      )}
      {opening && <div className="loading-line" />}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
