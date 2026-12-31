import { groupedSeries } from './Updates'
import { useMemo, useState } from 'react'
import {
  BookOpen,
  Bookmark,
  Languages,
  Ellipsis,
  Check,
  ArrowUpRight,
  LayoutGrid,
  List,
  ChevronDown,
  PencilLine,
  Trash2,
  ArrowDownWideNarrow,
  Shuffle,
  Plus,
  History,
  Library,
  BookOpenCheck,
  ChevronRight,
  ChevronLeft,
  FileDown,
  Link2,
  X,
  FolderPen,
  RefreshCw,
} from 'lucide-react'
import {
  api,
  exportTranslation,
  langShort,
  langName,
  platformName,
  remember,
  safeRead,
  matches,
  timeText,
  pct,
  errorMessage,
  isUrl,
  type Actions,
  type Book,
  type State,
  type View,
  type Platform,
} from './model'
import { IconBtn, SourceLink, Empty, Cover, Menu, SourceMark } from './ui'

export function Featured({
  b,
  actions,
  onStep,
  target,
}: {
  b: Book
  actions: Actions
  target: string
  onStep?: (n: number) => void
}) {
  const demo = b.seriesKey === 'night-mail'
  const complete = b.translated > 0 && b.total === b.translated
  return (
    <section className={'featured ' + (demo ? 'night-mail' : 'neutral')} aria-label="当前漫画">
      {demo ? (
        <img className="feature-art" src="/art/sky.webp" alt="" fetchPriority="high" />
      ) : (
        <div className="alt-art">
          <div className="art-ink" />
          <div className="hero-cover">
            <Cover book={b} />
          </div>
        </div>
      )}
      <div className="feature-content">
        <div className="eyebrow">
          {b.lastRead ? <History size={15} /> : <Bookmark size={14} fill="currentColor" />}
          {b.lastRead ? '继续阅读' : demo ? '原创示例' : '最近收藏'}
        </div>
        <div className="feature-heading">
          <h2 title={b.title}>{b.title}</h2>
          {b.original && b.original !== b.title && <span>{b.original}</span>}
        </div>
        <div className="feature-details">
          <span>{b.chapter}</span>
          {b.subtitle && (
            <>
              <b>·</b>
              <span>{b.subtitle}</span>
            </>
          )}
        </div>
        <div className="feature-meta">
          <span>{demo ? 'MangaBabel' : platformName[b.platform]}</span>
          <i />
          {langName[b.lang]}
          {b.total > 0 && (
            <>
              <i />
              {b.lastRead ? '第 ' + b.position + ' / ' + b.total + ' 页' : '共 ' + b.total + ' 页'}
            </>
          )}
          {complete && (
            <>
              <i />
              <span className="check">
                <Check size={14} strokeWidth={2.4} />
                已翻译
              </span>
            </>
          )}
        </div>
        <div className="hero-actions">
          <button
            className="btn dark"
            onClick={() => actions.open(b, complete && !b.lastRead ? 'chinese' : undefined)}
          >
            <BookOpen size={17} />
            {b.lastRead
              ? '继续阅读'
              : complete
                ? target === 'zh-Hans'
                  ? '阅读中文版'
                  : '阅读译文'
                : '开始阅读'}
          </button>
          <button className="btn glass" onClick={() => actions.open(b, 'bilingual')}>
            <Languages size={17} />
            {b.translated ? '对照校译' : '翻译漫画'}
          </button>
        </div>
      </div>
      {onStep && (
        <div className="feature-arrows">
          <IconBtn label="上一部" onClick={() => onStep(-1)}>
            <ChevronLeft size={17} />
          </IconBtn>
          <IconBtn label="下一部" onClick={() => onStep(1)}>
            <ChevronRight size={17} />
          </IconBtn>
        </div>
      )}
    </section>
  )
}
function BookOptions({ b, a, view }: { b: Book; a: Actions; view: View }) {
  return (
    <Menu label={'管理 ' + b.title} className="more" trigger={<Ellipsis size={19} />}>
      <button onClick={() => a.show({ kind: 'book', book: b })}>
        <PencilLine />
        编辑收藏
      </button>
      <button onClick={() => a.show({ kind: 'chapters', book: b })}>
        <Library />
        章节目录
      </button>
      {b.url && (
        <SourceLink b={b} cls="item">
          <ArrowUpRight size={16} />
          打开原站
        </SourceLink>
      )}
      {!!b.translated && (
        <button onClick={() => exportTranslation(b).catch((e) => a.notice(errorMessage(e), 'error'))}>
          <FileDown />
          导出双语稿
        </button>
      )}
      {view === 'history' && (
        <button onClick={() => a.patch(b, { resetHistory: true })}>
          <History />
          移出历史
        </button>
      )}
      <button onClick={() => a.patch(b, { finished: !b.finished })}>
        <BookOpenCheck />
        {b.finished ? '标为在读' : '标为已读'}
      </button>
      <div className="line" />
      <button
        className="danger-text"
        onClick={() =>
          a.show({
            kind: 'confirm',
            title: '删除这话漫画？',
            message: '将永久删除《' + b.title + '》' + b.chapter + ' 的收藏、图片、译文和阅读记录。',
            danger: true,
            confirm: '确认删除',
            action: async () => {
              await api('books/' + b.id, 'DELETE')
              await a.refresh()
              a.notice('已删除此话')
            },
          })
        }
      >
        <Trash2 />
        删除此话
      </button>
    </Menu>
  )
}
function BookTile({
  b,
  actions: a,
  view,
  showSource = true,
}: {
  b: Book
  actions: Actions
  view: View
  showSource?: boolean
}) {
  const listInfo = ['history', 'library', 'local'].includes(view)
  const finished = b.total > 0 && b.translated === b.total
  return (
    <article className="book-tile">
      <button className="cover" onClick={() => a.open(b)} aria-label={'打开 ' + b.title + ' ' + b.chapter}>
        <Cover book={b} lazy />
        <span className="cover-hover">
          <BookOpen size={20} /> {b.lastRead ? '继续阅读' : '打开漫画'}
        </span>
        {listInfo && !!b.lastRead && !!b.total && (
          <div className="book-progress">
            <div style={{ width: pct(b.position, b.total) + '%' }} />
          </div>
        )}
      </button>
      <div className="book-info">
        <div className="book-main">
          <button className="tile-name" onClick={() => a.open(b)} title={b.title}>
            {b.title}
          </button>
          <span className="lang-chip" title={langName[b.lang]}>
            {langShort[b.lang]}
          </span>
          <div className="tile-actions">
            {listInfo ? (
              <BookOptions b={b} a={a} view={view} />
            ) : (
              <IconBtn
                className={'star' + (b.saved ? ' saved' : '')}
                label={(b.saved ? '取消收藏 ' : '收藏 ') + b.title}
                aria-pressed={!!b.saved}
                onClick={() => a.star(b)}
              >
                <Bookmark size={18} fill={b.saved ? 'currentColor' : 'none'} />
              </IconBtn>
            )}
          </div>
        </div>
        <div className="tile-caption">
          {listInfo ? (
            <>
              <span>{b.chapter}</span>
              <i />
              {view === 'history'
                ? timeText(b.lastRead)
                : b.finished
                  ? '已读完'
                  : b.lastRead
                    ? '读至 ' + b.position + ' 页'
                    : finished
                      ? '已翻译'
                      : b.translated
                        ? '已译 ' + b.translated + ' 页'
                        : '未读'}
            </>
          ) : (
            <>
              {showSource && (
                <>
                  <span>{platformName[b.platform]}</span>
                  <i />
                </>
              )}
              <span>{b.chapter}</span>
            </>
          )}
        </div>
        <div className="list-extra">
          {b.author || langName[b.lang]}
          {b.author && <> · {langName[b.lang]}</>}
        </div>
      </div>
      <div className="list-details">
        {showSource && (
          <>
            <SourceMark platform={b.platform} />
            <span>{platformName[b.platform]}</span>
          </>
        )}
        {b.translated > 0 && (
          <span className="sub-tag">{finished ? '已翻译' : '已翻译 ' + b.translated + ' 页'}</span>
        )}
      </div>
      <div className="list-actions">
        <button className="btn light small" onClick={() => a.open(b, 'bilingual')}>
          <Languages size={15} />
          对照翻译
        </button>
        {listInfo ? (
          <BookOptions a={a} b={b} view={view} />
        ) : (
          <IconBtn
            className={'star' + (b.saved ? ' saved' : '')}
            label={(b.saved ? '取消收藏 ' : '收藏 ') + b.title}
            onClick={() => a.star(b)}
          >
            <Bookmark size={18} fill={b.saved ? 'currentColor' : 'none'} />
          </IconBtn>
        )}
      </div>
    </article>
  )
}
export function Shelf({
  state: s,
  actions: a,
  view,
  folder,
  query,
  clear,
}: {
  state: State
  actions: Actions
  view: View
  folder: string
  query: string
  clear: () => void
}) {
  const [layout, setLayout] = useState(safeRead('layout', 'grid'))
  const [filter, filterTo] = useState('all')
  const [sort, sortTo] = useState('added')
  const [source, setSource] = useState('all')
  const [offset, setOffset] = useState(0)
  const [step, stepTo] = useState(0)
  const home = view === 'home'
  const allBooks = s.books
  const saved = allBooks.filter((b) => b.saved)
  const discover = useMemo(() => {
    const seen = new Set<string>()
    return [...allBooks, ...s.catalog].filter((b) => {
      if (seen.has(b.id)) return false
      seen.add(b.id)
      return true
    })
  }, [s.books, s.catalog])
  const arranged = [...s.catalog.map((b) => allBooks.find((c) => c.id === b.id) || b)]
  const recent = allBooks
    .filter((b) => b.lastRead || b.saved)
    .sort((a, b) => (b.lastRead || b.addedAt || 0) - (a.lastRead || a.addedAt || 0))
    .slice(0, 6)
  const feature = recent[step % Math.max(1, recent.length)]
  const q = query.trim()
  const searching = !!q
  const sourcePage = (['jump', 'plus'] as string[]).includes(view)
  const showLists = !searching && !sourcePage && !home
  let books = searching
    ? discover.filter((b) => matches(b, q))
    : view === 'library'
      ? saved.filter((b) => !folder || b.folder === folder)
      : view === 'history'
        ? allBooks.filter((b) => b.lastRead).sort((a, b) => (b.lastRead || 0) - (a.lastRead || 0))
        : view === 'local'
          ? allBooks.filter((b) => b.platform === 'local')
          : sourcePage
            ? discover.filter((b) => b.platform === view)
            : arranged
  if (home && !searching) {
    books = books.filter((b) => source === 'all' || b.platform === source)
    const start = offset % books.length
    books = [...books.slice(start), ...books.slice(0, start)]
  }
  const allCount = books.length
  if (showLists) {
    if (filter === 'unread') books = books.filter((b) => !b.finished && !b.lastRead)
    else if (filter === 'reading') books = books.filter((b) => b.lastRead && !b.finished)
    else if (filter === 'translated') books = books.filter((b) => b.translated)
    else if (filter === 'finished') books = books.filter((b) => b.finished)
    if (sort === 'title') books.sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'))
    else if (sort === 'recent') books.sort((a, b) => (b.lastRead || 0) - (a.lastRead || 0))
    else if (sort === 'translated') books.sort((a, b) => (b.translatedAt || 0) - (a.translatedAt || 0))
  }
  function switchLayout(next: string) {
    setLayout(next)
    remember('layout', next)
  }
  return (
    <>
      {home && !searching && feature && (
        <Featured
          b={feature}
          target={s.settings.target}
          actions={a}
          onStep={
            recent.length > 1 ? (n) => stepTo((s) => (s + n + recent.length) % recent.length) : undefined
          }
        />
      )}
      {home && !feature && !searching && (
        <section className="empty-hero">
          <div>
            <h2>收藏下一部漫画</h2>
            <p>粘贴一条漫画链接，或导入图片开始翻译。</p>
            <button className="btn dark" onClick={() => a.show({ kind: 'add' })}>
              <Plus size={17} />
              添加漫画
            </button>
          </div>
          <img src="/art/penguin.webp" alt="" />
        </section>
      )}
      {sourcePage && !searching && (
        <div className="source-rail">
          <span>
            <SourceMark platform={view as Platform} />
            {view === 'plus' ? '英文漫画' : '日文漫画'} · 已收藏{' '}
            {saved.filter((b) => b.platform === view).length} 话
          </span>
          <a
            href={view === 'plus' ? 'https://mangaplus.shueisha.co.jp/' : 'https://shonenjumpplus.com/'}
            target="_blank"
            rel="noreferrer"
          >
            访问原站
            <ArrowUpRight size={16} />
          </a>
        </div>
      )}
      {searching && isUrl(q) && (
        <button className="link-action" onClick={() => a.show({ kind: 'add', url: q })}>
          <Link2 size={18} />
          <span>收藏链接</span>
          <small>{q}</small>
          <ChevronRight size={18} />
        </button>
      )}
      <section className={'book-section ' + (home && !searching ? 'home-shelf' : '')}>
        <div className="shelf-bar">
          {searching ? (
            <div className="section-head">
              <h2>搜索结果</h2>
              <span className="tiny-count">{allCount}</span>
              <IconBtn label="退出搜索" onClick={clear}>
                <X size={16} />
              </IconBtn>
            </div>
          ) : home ? (
            <>
              <h2>发现漫画</h2>
              <div className="shelf-tabs" aria-label="漫画平台">
                {['all', 'plus', 'jump'].map((s, i) => (
                  <button
                    key={s}
                    aria-pressed={s === source}
                    className={s === source ? 'active' : ''}
                    onClick={() => {
                      setSource(s)
                      setOffset(0)
                    }}
                  >
                    {['全部', 'MANGA Plus', '少年 Jump+'][i]}
                  </button>
                ))}
              </div>
            </>
          ) : showLists ? (
            <div className="shelf-tabs collection-tabs">
              {(view === 'history'
                ? ['all', 'reading', 'finished']
                : ['all', 'unread', 'reading', 'translated', 'finished']
              ).map((f) => (
                <button key={f} className={filter === f ? 'active' : ''} onClick={() => filterTo(f)}>
                  {
                    (
                      {
                        all: '全部',
                        reading: '在读',
                        unread: '未读',
                        translated: '已翻译',
                        finished: '已读完',
                      } as Record<string, string>
                    )[f]
                  }
                  {f === 'all' ? <small>{allCount}</small> : null}
                </button>
              ))}
            </div>
          ) : (
            <h2>
              全部漫画 <span className="tiny-count">{allCount}</span>
            </h2>
          )}
          <div className="bar-actions">
            {home && !searching && books.length > 4 && (
              <button
                className="text-btn shuffle"
                onClick={() => setOffset((n) => n + Math.max(1, Math.ceil(books.length / 2) - 1))}
              >
                <Shuffle size={16} />
                换一批
              </button>
            )}
            {showLists && view === 'library' && groupedSeries(saved, folder).length > 0 && (
              <button
                className="text-btn check-new"
                aria-label="检查新话"
                title="检查新话"
                onClick={() => a.show({ kind: 'updates', folder })}
              >
                <RefreshCw size={15} />
                <span>检查新话</span>
              </button>
            )}
            {showLists && folder && (
              <IconBtn label="管理收藏夹" onClick={() => a.show({ kind: 'folder', name: folder })}>
                <FolderPen size={17} />
              </IconBtn>
            )}
            {showLists && view !== 'history' && (
              <Menu
                trigger={
                  <>
                    <ArrowDownWideNarrow size={16} />
                    <span>
                      {
                        (
                          {
                            added: '最近收藏',
                            recent: '最近阅读',
                            title: '名称排序',
                            translated: '最近翻译',
                          } as Record<string, string>
                        )[sort]
                      }
                    </span>
                    <ChevronDown size={14} />
                  </>
                }
                label="排序方式"
              >
                {Object.entries({
                  added: '最近收藏',
                  recent: '最近阅读',
                  translated: '最近翻译',
                  title: '名称排序',
                }).map(([v, l]) => (
                  <button key={v} onClick={() => sortTo(v)}>
                    {l}
                    {v === sort && <Check size={14} />}
                  </button>
                ))}
              </Menu>
            )}
            <div className="layout-switch">
              <IconBtn
                label="网格视图"
                className={layout === 'grid' ? 'active' : ''}
                onClick={() => switchLayout('grid')}
              >
                <LayoutGrid size={18} />
              </IconBtn>
              <IconBtn
                label="列表视图"
                className={layout === 'list' ? 'active' : ''}
                onClick={() => switchLayout('list')}
              >
                <List size={20} />
              </IconBtn>
            </div>
          </div>
        </div>
        {books.length ? (
          <div className={'books ' + layout}>
            {books.map((b) => (
              <BookTile
                key={b.id}
                b={b}
                actions={a}
                view={searching ? 'home' : view}
                showSource={!sourcePage || searching}
              />
            ))}
          </div>
        ) : (
          <Empty
            title={
              searching
                ? '没有找到相关漫画'
                : view === 'history'
                  ? '这里会记录你的阅读进度'
                  : filter === 'all'
                    ? '还没有收藏漫画'
                    : '没有符合条件的漫画'
            }
            action={
              <button
                className="btn dark"
                onClick={() =>
                  searching
                    ? clear()
                    : view === 'history'
                      ? a.go('home')
                      : a.show({ kind: 'add', folder, start: view === 'local' ? 'upload' : 'link' })
                }
              >
                {searching ? '清空搜索' : view === 'history' ? '去发现漫画' : '添加漫画'}
              </button>
            }
          >
            {searching
              ? '换个关键词，或直接粘贴漫画链接。'
              : view === 'history'
                ? '打开一部漫画，下次就能从原页继续。'
                : '支持 MANGA Plus、少年 Jump+ 和本地图片。'}
          </Empty>
        )}
      </section>
    </>
  )
}
