import { useState, useEffect, type FormEvent, type ReactNode } from 'react'
import { FileDown, ImagePlus, Plus } from 'lucide-react'
import {
  api,
  errorMessage,
  platformName,
  saveFile,
  type ModalType,
  type Actions,
  type State,
  type Term,
  type Book,
  type LocalStatus,
  type Chapter,
} from './model'
import { SettingsModal } from './Settings'
import { Updates } from './Updates'
import { PrintDialog } from './PrintDialog'
import { Dialog, Spinner, Combo, Toggle, SourceLink, Cover } from './ui'
import { Add, LanguageChoice, FolderField } from './Add'
type Props = { dialog: ModalType; actions: Actions; state: State; status?: LocalStatus }
function ActionForm({
  title,
  label,
  children,
  onSave,
  actions: a,
  danger = false,
  extra,
  wide = false,
}: {
  title: string
  label: string
  children: ReactNode
  onSave: () => Promise<void> | void
  actions: Actions
  danger?: boolean
  extra?: ReactNode
  wide?: boolean
}) {
  const [busy, work] = useState(false),
    [err, report] = useState('')
  const close = () => a.show(null)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    work(true)
    report('')
    try {
      await onSave()
      close()
    } catch (e) {
      report(errorMessage(e))
    } finally {
      work(false)
    }
  }
  return (
    <Dialog title={title} onClose={close} locked={busy} wide={wide}>
      <form className="form" onSubmit={submit}>
        {children}
        {err && (
          <p className="form-error" role="alert">
            {err}
          </p>
        )}
        <div className="dialog-foot">
          {extra}
          <span />
          <button type="button" className="btn light" onClick={close} disabled={busy}>
            取消
          </button>
          <button type="submit" className={'btn ' + (danger ? 'danger' : 'primary')} disabled={busy}>
            {busy && <Spinner size={16} />}
            {label}
          </button>
        </div>
      </form>
    </Dialog>
  )
}

function Edit({ b, actions: a, state: s }: { b: Book; actions: Actions; state: State }) {
  const [data, set] = useState(b)
  const [file, selectFile] = useState<File>()
  const [preview, showCover] = useState('')
  useEffect(() => {
    if (!file) {
      showCover('')
      return
    }
    const url = URL.createObjectURL(file)
    showCover(url)
    return () => URL.revokeObjectURL(url)
  }, [file])
  return (
    <ActionForm
      title="编辑收藏"
      label="保存修改"
      actions={a}
      onSave={async () => {
        const change = file ? await api<{ cover: string }>('cover', 'POST', file) : {}
        await a.patch(b, {
          ...change,
          title: data.title.trim(),
          chapter: data.chapter.trim(),
          lang: data.lang,
          folder: data.folder,
          subtitle: data.subtitle,
          note: data.note,
          saved: data.saved,
          author: data.author,
        })
        a.notice('修改已保存')
      }}
    >
      <div className="identified">
        <div>{preview ? <img src={preview} alt="所选封面预览" /> : <Cover book={b} />}</div>
        <div>
          <b>{b.original || b.title}</b>
          <span>{platformName[b.platform]}</span>
          <SourceLink b={b} cls="text-btn" />
        </div>
        <label className="choose-cover">
          <ImagePlus size={16} />
          {file ? '重新选择' : '选择封面'}
          <input
            hidden
            type="file"
            accept="image/jpeg,image/png,image/webp,image/avif"
            onChange={(e) => selectFile(e.target.files?.[0])}
          />
        </label>
      </div>
      <div className="two">
        <label>
          漫画名称
          <input
            value={data.title}
            maxLength={110}
            onChange={(e) => set({ ...data, title: e.target.value })}
            required
          />
        </label>
        <label>
          作者
          <input value={data.author || ''} onChange={(e) => set({ ...data, author: e.target.value })} />
        </label>
      </div>
      <div className="two">
        <label>
          章节
          <input
            value={data.chapter}
            maxLength={65}
            onChange={(e) => set({ ...data, chapter: e.target.value })}
            required
          />
        </label>
        <label>
          章节标题
          <input value={data.subtitle || ''} onChange={(e) => set({ ...data, subtitle: e.target.value })} />
        </label>
      </div>
      <div className="two">
        <div className="field">
          原文语言
          <LanguageChoice lang={data.lang} set={(lang) => set({ ...data, lang })} />
        </div>
        <FolderField
          folders={s.folders}
          folder={data.folder || ''}
          setFolder={(folder) => set({ ...data, folder, saved: folder ? true : data.saved })}
        />
      </div>
      <label>
        读书笔记
        <textarea
          placeholder="写下感想或待校对的细节…"
          value={data.note || ''}
          maxLength={2000}
          onChange={(e) => set({ ...data, note: e.target.value })}
        />
      </label>
      <div className="field-row">
        <b>加入我的收藏</b>
        <Toggle label="加入我的收藏" checked={!!data.saved} onChange={(saved) => set({ ...data, saved })} />
      </div>
    </ActionForm>
  )
}
function EditTerm({
  term = {},
  actions: a,
  state: s,
}: {
  term?: Partial<Term>
  actions: Actions
  state: State
}) {
  const [data, set] = useState({
    id: term.id,
    language: term.language || s.settings.target,
    source: term.source || '',
    target: term.target || '',
    note: term.note || '',
    scope: term.scope || '',
  })
  const titles = Array.from(new Map([...s.catalog, ...s.books].map((b) => [b.seriesKey, b.title])).entries())
  return (
    <ActionForm
      title={term.id ? '编辑术语' : '添加术语'}
      actions={a}
      label="保存术语"
      onSave={async () => {
        await api('terms', 'POST', data)
        await a.refresh()
        a.notice('术语已保存，下次翻译时生效')
      }}
    >
      <div className="two">
        <label>
          原文
          <input
            autoFocus
            value={data.source}
            onChange={(e) => set({ ...data, source: e.target.value })}
            maxLength={100}
            placeholder="人名、招式或地名"
            required
          />
        </label>
        <label>
          {s.languages[data.language]}译名
          <input
            value={data.target}
            onChange={(e) => set({ ...data, target: e.target.value })}
            maxLength={100}
            placeholder="固定译法"
            required
          />
        </label>
      </div>
      <label>
        适用范围
        <Combo
          label="适用范围"
          value={data.scope}
          items={[{ value: '', label: '所有作品' }, ...titles.map(([value, label]) => ({ value, label }))]}
          onChange={(scope) => set({ ...data, scope })}
        />
        <small>当前作品的术语优先于全局术语。已翻译页面保留原稿。</small>
      </label>
      <label>
        备注
        <input
          value={data.note}
          placeholder="可选"
          maxLength={140}
          onChange={(e) => set({ ...data, note: e.target.value })}
        />
      </label>
    </ActionForm>
  )
}
function Chapters({ book: b, actions: a, state: s }: { book: Book; actions: Actions; state: State }) {
  const [filter, search] = useState('')
  const [chapters, set] = useState<Chapter[]>([]),
    [busy, work] = useState(true),
    [error, report] = useState('')
  const owned = s.books.filter((r) => r.seriesKey === b.seriesKey)
  useEffect(() => {
    const ctrl = new AbortController()
    api<Chapter[]>('books/' + b.id + '/chapters', 'GET', undefined, ctrl.signal)
      .then(set)
      .catch((e) => {
        if (!ctrl.signal.aborted) report(errorMessage(e))
      })
      .finally(() => work(false))
    return () => ctrl.abort()
  }, [b.id])
  const online = chapters.filter((c) => !owned.some((b) => b.url === c.url))
  const visible = online.filter((c) =>
    (c.chapter + (c.subtitle || '') + (c.date || '')).toLowerCase().includes(filter.trim().toLowerCase())
  )
  return (
    <Dialog title={b.title + ' · 章节'} onClose={() => a.show(null)}>
      <div className="form">
        <div className="chapter-links">
          {owned.map((c) => (
            <button key={c.id} disabled={c.id === b.id} onClick={() => a.open(c)}>
              <b>{c.chapter}</b>
              <span>{c.subtitle}</span>
              <small>
                {c.id === b.id ? '当前章节' : c.translated ? '已译 ' + c.translated + ' 页' : '已添加'}
              </small>
            </button>
          ))}
        </div>
        {busy && (
          <div className="inline-loading">
            <Spinner />
            读取原站目录…
          </div>
        )}
        {online.length > 0 && (
          <>
            <div className="field">原站章节 · {online.length}</div>
            {online.length > 8 && (
              <input
                aria-label="筛选章节"
                type="search"
                value={filter}
                placeholder="搜索话数或标题"
                onChange={(e) => search(e.target.value)}
              />
            )}
            <div className="chapter-links">
              {visible.map((c) => (
                <button key={c.url} onClick={() => a.show({ kind: 'add', url: c.url })}>
                  <b>{c.chapter}</b>
                  <span>{c.subtitle || c.date}</span>
                  <Plus size={16} />
                </button>
              ))}
              {!visible.length && <p className="muted">没有找到匹配的章节</p>}
            </div>
          </>
        )}
        {error && <p className="form-error">{error}</p>}
        <p className="muted">仅列出已添加和原站可见的章节。实际阅读范围以原站为准。</p>
        <div className="dialog-foot">
          <SourceLink b={b} />
          <span />
          <button className="btn primary" onClick={() => a.show({ kind: 'add' })}>
            <Plus size={17} />
            添加章节
          </button>
        </div>
      </div>
    </Dialog>
  )
}
function FolderDialog({ name, actions: a, state: s }: { name?: string; actions: Actions; state: State }) {
  const [folder, set] = useState(name || '')
  const save = async (value: string) => {
    const v = value.trim()
    if (v !== name && s.folders.includes(v)) throw new Error('这个收藏夹已经存在。')
    const folders = name ? s.folders.map((x) => (x === name ? v : x)).filter(Boolean) : [...s.folders, v]
    await api('folders', 'PUT', { folders, from: name, to: v })
    await a.refresh()
    if (name && location.hash.includes('folder=')) a.go('library', v)
    a.notice(v ? (name ? '已重命名' : '已创建收藏夹') : '收藏夹已删除，漫画保留在全部收藏中')
  }
  return (
    <ActionForm
      actions={a}
      title={name ? '管理收藏夹' : '新建收藏夹'}
      label={name ? '保存' : '新建'}
      onSave={() => save(folder)}
      extra={
        name && (
          <button
            type="button"
            className="text-btn danger-text"
            onClick={() =>
              a.show({
                kind: 'confirm',
                title: '删除收藏夹？',
                message: '文件夹内的漫画仍会保留在全部收藏中。',
                confirm: '删除',
                danger: true,
                action: () => save(''),
              })
            }
          >
            删除收藏夹
          </button>
        )
      }
    >
      <label>
        收藏夹名称
        <input
          autoFocus
          value={folder}
          onChange={(e) => set(e.target.value)}
          maxLength={36}
          required
          placeholder="例如，周末补番"
        />
      </label>
    </ActionForm>
  )
}
export function Dialogs(props: Props) {
  const { dialog: d, actions: a, state: s } = props
  switch (d.kind) {
    case 'add':
      return <Add dialog={d} actions={a} state={s} />
    case 'updates':
      return <Updates books={s.books} folder={d.folder} actions={a} />
    case 'print':
      return <PrintDialog book={d.book} actions={a} state={s} />
    case 'book':
      return <Edit b={d.book} actions={a} state={s} />
    case 'chapters':
      return <Chapters book={d.book} actions={a} state={s} />
    case 'settings':
      return <SettingsModal {...props} tab={d.tab} />
    case 'term':
      return <EditTerm term={d.term} actions={a} state={s} />
    case 'folder':
      return <FolderDialog name={d.name} actions={a} state={s} />
    case 'confirm':
      return (
        <ActionForm title={d.title} label={d.confirm} danger={d.danger} actions={a} onSave={d.action}>
          <p className="dialog-desc">{d.message}</p>
        </ActionForm>
      )
    case 'help':
      return (
        <Dialog title="使用漫画塔" onClose={() => a.show(null)}>
          <div className="form help">
            <div>
              <b>收藏漫画</b>
              <p>
                按 {window.mangaBabel?.platform === 'darwin' ? '⌘' : 'Ctrl'} K 搜索书名或粘贴原站链接。MANGA
                Plus 支持作品页与章节，少年 Jump+ 支持章节和作品的 RSS 链接。其他网站可以保存书签后导入图片。
              </p>
              <p>
                预置作品采用集英社日版第 1
                卷封面，首次联网加载后缓存在本机。本地漫画取导入的首页。可以在「编辑收藏」里选择自己的封面。
              </p>
            </div>
            <div>
              <b>翻译与校对</b>
              <p>
                选择目标语言，点“翻译本页”即可在画面上读译文。点右侧箭头可翻译整话或框选补译。点气泡看原文，点“校对译文”修改用词和位置。阅读器菜单中的“作品记忆”可核对角色译名和称呼。“校准本页位置”只在本机调整位置，保留手动框。
              </p>
              <p>
                嵌字自动适配气泡。用每条对白上方的“横 /
                竖”切换字向，点色块切换黑底、白底或自动修底。在译文里手动换行可指定停顿。
              </p>
            </div>
            <div>
              <b>阅读快捷键</b>
              <p>← / → 翻页，按住空格临时查看原图，F 专注阅读，Esc 退出。可随时拖入图片或粘贴截图。</p>
            </div>
            <div>
              <b>存储与隐私</b>
              <p>
                模型、目标语言、书架和译稿保存在本机。云端翻译会将所选图文、相关术语和同一作品的场景、角色译名及称呼线索发送给你配置的服务商。整话翻译只处理可读页，连续翻译时会附上同一任务上一页末尾的最多三条对白。需登录的内容请到原站查看。仅导入你有权处理的内容，译文供个人学习使用。
              </p>
            </div>
            <div>
              <b>备份数据</b>
              <p>完整备份含原图、译文、收藏、笔记和设置，不含密钥。只需要文本时，可单独导出 JSON。</p>
            </div>
            <div className="dialog-foot help-actions">
              <a className="btn light small" href="/api/snapshot" download>
                <FileDown size={16} />
                完整备份
              </a>
              <button
                className="btn light small"
                onClick={async () => {
                  try {
                    const data = await api('backup')
                    saveFile('漫画塔收藏与译稿.json', JSON.stringify(data, null, 2), 'application/json')
                  } catch (e) {
                    a.show(null)
                    a.notice(errorMessage(e), 'error')
                  }
                }}
              >
                <FileDown size={16} />
                导出 JSON
              </button>
              <span />
              <button className="btn dark small" onClick={() => a.show(null)}>
                知道了
              </button>
            </div>
          </div>
        </Dialog>
      )
  }
}
