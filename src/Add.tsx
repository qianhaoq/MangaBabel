import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronRight,
  ImagePlus,
  Link2,
  UploadCloud,
  Images,
} from 'lucide-react'
import {
  api,
  errorMessage,
  langName,
  isUrl,
  platformName,
  type Book,
  type Actions,
  type Chapter,
  type ModalType,
  type State,
  type Lang,
  type PageData,
} from './model'
import { Combo, Cover, Dialog, Source, Spinner } from './ui'

const accepted = '.jpg,.jpeg,.png,.webp,.avif,.gif,.tif,.tiff,.cbz,.zip,image/*'
const imagePattern = /\.(?:png|jpg|jpeg|webp|gif|avif|tiff?)$/i
type Entry = Book & { chapters?: Chapter[] }
type AddModal = Extract<ModalType, { kind: 'add' }>
export async function expandFiles(input: File[]) {
  const files: File[] = []
  const { unzip } = await import('fflate')
  for (const f of input) {
    if (/\.(zip|cbz)$/i.test(f.name)) {
      if (f.size > 256 * 1024 ** 2) throw new Error('压缩包大于 256 MB，请分批导入。')
      const bytes = new Uint8Array(await f.arrayBuffer())
      const results = await new Promise<Record<string, Uint8Array>>((resolve, reject) => {
        let total = 0,
          count = 0,
          tooLarge = false
        unzip(
          bytes,
          {
            filter: (a) => {
              if (!imagePattern.test(a.name) || /(^|\/)(\.|__MACOSX)/.test(a.name)) return false
              total += a.originalSize
              if (++count > 300 || a.originalSize > 28 * 1024 ** 2 || total > 350 * 1024 ** 2) {
                tooLarge = true
                return false
              }
              return true
            },
          },
          (e, data) =>
            e
              ? reject(new Error('压缩包无法读取。请选用未加密的 CBZ 或 ZIP。'))
              : tooLarge
                ? reject(new Error('压缩包内图片过多或过大，请分批导入。'))
                : resolve(data)
        )
      })
      for (const [name, b] of Object.entries(results)) {
        files.push(
          new File([new Uint8Array(b)], name, { type: 'image/' + name.split('.').at(-1)?.toLowerCase() })
        )
      }
    } else if (imagePattern.test(f.name) || f.type.startsWith('image/')) files.push(f)
  }
  if (!files.length) throw new Error('没有找到可导入的图片。请使用 JPG、PNG、WebP 或 CBZ 文件。')
  if (files.length > 300 || files.some((f) => f.size > 28 * 1024 ** 2))
    throw new Error('最多一次导入 300 页，单页不超过 28 MB。')
  return files.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN', { numeric: true }))
}
export function LanguageChoice({ lang, set }: { lang: Lang; set: (l: Lang) => void }) {
  return (
    <div className="language-choice">
      {(['en', 'ja'] as const).map((l) => (
        <button
          type="button"
          className={l === lang ? 'selected' : ''}
          aria-pressed={l === lang}
          key={l}
          onClick={() => set(l)}
        >
          {langName[l]}
        </button>
      ))}
    </div>
  )
}
export function FolderField({
  folders,
  folder,
  setFolder,
}: {
  folders: string[]
  folder: string
  setFolder: (v: string) => void
}) {
  return (
    <label>
      收藏夹
      <Combo
        label="收藏夹"
        items={[{ label: '全部收藏', value: '' }, ...folders.map((f) => ({ value: f, label: f }))]}
        value={folder}
        onChange={setFolder}
      />
    </label>
  )
}

export function Add({
  dialog: d,
  actions: a,
  state: s,
}: {
  dialog: AddModal
  actions: Actions
  state: State
}) {
  const [tab, select] = useState<'link' | 'upload'>(d.forBook ? 'upload' : d.start || 'link')
  const [url, setUrl] = useState(d.url || '')
  const [info, setInfo] = useState<Entry>()
  const [title, setTitle] = useState(''),
    [chapter, setChapter] = useState('第 1 话'),
    [lang, setLang] = useState<Lang>('en')
  const [folder, setFolder] = useState(d.folder || '')
  const [files, setFiles] = useState<File[]>([])
  const [drag, hover] = useState(false),
    [error, report] = useState(''),
    [busy, work] = useState(''),
    [warning, warn] = useState('')
  const [manual, setManual] = useState(false)
  const [first, setFirst] = useState(d.forBook?.kind === 'chapter' ? String(d.forBook.position) : '')
  const ref = useRef<HTMLInputElement>(null),
    init = useRef(false)
  const controller = useRef<AbortController | undefined>(undefined)
  const close = () => {
    controller.current?.abort()
    a.show(null)
  }
  const addFiles = useCallback(
    async (list: File[]) => {
      try {
        report('')
        work('整理图片中…')
        const items = await expandFiles(list)
        setFiles((prev) => [...prev, ...items])
        if (!d.forBook)
          setTitle(
            (t) =>
              t ||
              list[0].name
                .replace(/\.[a-z0-9]+$/i, '')
                .replace(/[ _-]?(p(age)?)?\d+$/i, '')
                .trim() ||
              '未命名漫画'
          )
      } catch (e) {
        report(errorMessage(e))
      } finally {
        work('')
      }
    },
    [d.forBook]
  )
  const inspect = useCallback(
    async (u: string) => {
      if (!isUrl(u)) {
        report('请粘贴以 https:// 开头的漫画链接。')
        return
      }
      const ctrl = new AbortController()
      controller.current = ctrl
      work('正在读取原站信息…')
      report('')
      warn('')
      try {
        const data = await api<Entry>('inspect', 'POST', { url: u.trim() }, ctrl.signal)
        const existing = s.books.find((b) => b.id === data.id)
        const fill = existing || data
        setInfo(data)
        setTitle(fill.title)
        setChapter(fill.chapter || '第 1 话')
        setLang(fill.lang)
        if (existing?.folder) setFolder(existing.folder)
        if (data.kind === 'link') warn('这个网站可以收藏原链接。请手动填写作品信息，之后可导入截图翻译。')
      } catch (e) {
        if (!ctrl.signal.aborted) {
          report(errorMessage(e))
          setManual(true)
        }
      } finally {
        work('')
      }
    },
    [s.books]
  )
  useEffect(() => {
    if (init.current) return
    init.current = true
    if (d.files?.length) addFiles(d.files)
    else if (d.url) inspect(d.url)
  }, [d.files, d.url, addFiles, inspect])
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      const images = Array.from(e.clipboardData?.files || []).filter((f) => f.type.startsWith('image/'))
      if (images.length && !busy) {
        e.preventDefault()
        select('upload')
        addFiles(images)
      }
    }
    window.addEventListener('paste', paste)
    return () => window.removeEventListener('paste', paste)
  }, [busy, addFiles])
  const resetLink = () => {
    setInfo(undefined)
    setTitle('')
    setChapter('第 1 话')
    setManual(false)
    report('')
    warn('')
  }
  const swap = (next: 'link' | 'upload') => {
    select(next)
    resetLink()
    if (next === 'upload' && files[0]) setTitle(files[0].name.split('.')[0])
  }
  const upload = tab === 'upload'
  const preview = info || upload
  const existing = !upload && info ? s.books.find((b) => b.url === info.url) : undefined
  const save = async (open: boolean) => {
    if (busy) return
    if (!preview) return inspect(url)
    if (!d.forBook && (!title.trim() || !chapter.trim())) {
      report('请填写漫画名称和章节名。')
      return
    }
    if (upload && !files.length) {
      report('请先选择图片或压缩包。')
      return
    }
    let saved: Book | undefined = d.forBook
    let imported = 0
    try {
      report('')
      work('正在保存…')
      if (!saved) {
        const form = upload
          ? { title, lang, chapter, folder }
          : {
              ...info,
              chapters: undefined,
              url: info?.url || url,
              title: title.trim(),
              lang,
              chapter,
              folder,
            }
        saved = await api<Book>('books', 'POST', { ...form, saved: true })
        if (existing && folder !== existing.folder) saved = await a.patch(saved, { folder })
      }
      if (upload) {
        for (const f of files) {
          work('导入 ' + (imported + 1) + ' / ' + files.length)
          const path = 'books/' + saved!.id + '/images' + (first ? '/' + (Number(first) + imported) : '')
          const result: PageData = await api(path, 'POST', f)
          saved = result.book
          imported++
        }
      }
      await a.refresh()
      a.show(null)
      a.notice(
        upload
          ? '已导入 ' + imported + ' 页'
          : existing?.saved
            ? '此话已在收藏中，保留了原有进度。'
            : '已加入我的收藏'
      )
      if (saved && (open || d.forBook))
        await a.open(
          saved,
          upload ? 'bilingual' : undefined,
          upload ? Number(first) || saved.total - imported + 1 : undefined
        )
    } catch (e) {
      if (upload && saved && !d.forBook && imported === 0)
        await api('books/' + saved.id, 'DELETE').catch(() => {})
      if (imported) {
        await a.refresh()
        a.show(null)
        a.notice('已导入 ' + imported + ' 页。' + errorMessage(e), 'error')
        if (saved) await a.open(saved, 'bilingual')
      } else report(errorMessage(e))
    } finally {
      work('')
    }
  }
  const form = (e: FormEvent) => {
    e.preventDefault()
    save(true)
  }
  return (
    <Dialog
      title={d.forBook ? '导入漫画页' : '添加漫画'}
      onClose={close}
      locked={!!busy && !busy.startsWith('正在读取')}
    >
      <form onSubmit={form} className="form">
        {!d.forBook && (
          <div className="segmented">
            <button
              type="button"
              disabled={!!busy}
              className={!upload ? 'selected' : ''}
              onClick={() => swap('link')}
            >
              <Link2 size={16} />
              链接收藏
            </button>
            <button
              type="button"
              disabled={!!busy}
              className={upload ? 'selected' : ''}
              onClick={() => swap('upload')}
            >
              <ImagePlus size={16} />
              导入文件
            </button>
          </div>
        )}
        {!upload ? (
          <>
            <label>
              漫画链接
              <div className="input-with-icon">
                <Link2 size={16} />
                <input
                  autoFocus
                  type="url"
                  value={url}
                  onChange={(e) => {
                    resetLink()
                    setUrl(e.target.value)
                  }}
                  placeholder="粘贴作品或章节链接"
                  disabled={!!busy}
                  required
                />
              </div>
            </label>
            {!info && !manual && (
              <div className="hint-sources">
                <Source platform="plus" />
                <Source platform="jump" />
                <span>也可收藏其他漫画网址</span>
              </div>
            )}
            {info?.cover && (
              <div className="identified">
                <div>
                  <Cover book={info} />
                </div>
                <div>
                  <b>{info.original || info.title}</b>
                  <span>{info.author}</span>
                  <small>
                    {platformName[info.platform]} · {info.chapter}
                  </small>
                </div>
                <Check size={18} />
              </div>
            )}
            {info?.chapters && info.chapters.length > 0 && (
              <label>
                原站章节
                <Combo
                  label="原站章节"
                  items={info.chapters.map((c) => ({
                    label: c.chapter + (c.subtitle ? ' · ' + c.subtitle : ''),
                    value: c.url,
                  }))}
                  value={info.url}
                  onChange={(v) => {
                    const c = info.chapters?.find((c) => c.url === v)
                    if (!c) return
                    const added = s.books.find((b) => b.url === c.url)
                    setInfo({ ...info, ...c, nextUrl: '', total: 0 })
                    setChapter(added?.chapter || c.chapter)
                    setTitle(added?.title || info.title)
                    setLang(added?.lang || info.lang)
                    setFolder(added?.folder || d.folder || '')
                  }}
                />
              </label>
            )}
            {manual && !info && !busy && (
              <button
                type="button"
                className="text-btn accent"
                onClick={() => {
                  try {
                    const u = new URL(url)
                    if (!/^https?:$/.test(u.protocol)) throw Error()
                    const l = u.hostname.endsWith('shonenjumpplus.com') ? 'ja' : 'en'
                    setInfo({ url, kind: 'link', lang: l } as Entry)
                    setLang(l)
                    report('')
                    warn('可以先手动填写信息并收藏，之后从阅读器导入图片。')
                  } catch {
                    report('请填写有效的 http 或 https 链接。')
                  }
                }}
              >
                手动填写作品资料 <ChevronRight size={15} />
              </button>
            )}
            {existing?.saved && (
              <div className="note-box positive">这一话已收藏，将保留原来的名称和进度。</div>
            )}
          </>
        ) : (
          <>
            <input
              type="file"
              ref={ref}
              hidden
              accept={accepted}
              multiple
              onChange={(e) => {
                if (e.target.files?.length) addFiles(Array.from(e.target.files))
                e.target.value = ''
              }}
            />
            <button
              type="button"
              disabled={!!busy}
              className={'upload-zone ' + (drag ? 'drag' : '')}
              onClick={() => ref.current?.click()}
              onDragOver={(e) => {
                e.preventDefault()
                hover(true)
              }}
              onDragLeave={() => hover(false)}
              onDrop={(e) => {
                e.preventDefault()
                hover(false)
                addFiles(Array.from(e.dataTransfer.files))
              }}
            >
              <UploadCloud size={27} />
              <strong>点击选择文件，或拖放到这里</strong>
              <span>支持 JPG、PNG、WebP、CBZ、ZIP，或直接粘贴截图</span>
            </button>
            {files.length > 0 && (
              <div className="file-summary">
                <Images size={17} />
                <span>
                  已选择 {files.length} 页 · {files[0].name}
                </span>
                <button type="button" onClick={() => setFiles([])} disabled={!!busy}>
                  清空
                </button>
              </div>
            )}
            {d.forBook && (
              <div className="note-box">
                {d.forBook.title} · {d.forBook.chapter}，图片将按文件名自然排序导入。
              </div>
            )}
            {d.forBook?.kind === 'chapter' && (
              <label>
                从第几页开始导入
                <input
                  type="number"
                  min={1}
                  max={d.forBook.total || 2500}
                  value={first}
                  required
                  onChange={(e) => setFirst(e.target.value)}
                />
                <small>请从尚未载入的页码开始，已载入页不会被覆盖。</small>
              </label>
            )}
          </>
        )}
        {warning && <div className="note-box">{warning}</div>}
        {preview && !d.forBook && (
          <>
            <label>
              漫画名称
              <input
                value={title}
                maxLength={100}
                required
                placeholder="填写作品名"
                disabled={!!existing || !!busy}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            <div className="two">
              <label>
                章节
                <input
                  value={chapter}
                  required
                  maxLength={65}
                  disabled={!!existing || !!busy}
                  onChange={(e) => setChapter(e.target.value)}
                />
              </label>
              <div className="field">
                原文语言
                <LanguageChoice set={setLang} lang={lang} />
              </div>
            </div>
            {!!s.folders.length && <FolderField folders={s.folders} folder={folder} setFolder={setFolder} />}
          </>
        )}
        {!!error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <div className="dialog-foot">
          <button
            type="button"
            disabled={!!busy && !busy.startsWith('正在读取')}
            className="btn light"
            onClick={close}
          >
            取消
          </button>
          <span />
          {preview && !d.forBook && !existing?.saved && (
            <button type="button" disabled={!!busy} className="btn light" onClick={() => save(false)}>
              仅收藏
            </button>
          )}
          <button
            className="btn primary"
            disabled={!!busy || (!upload && !url.trim()) || (upload && !files.length)}
            type="submit"
          >
            {busy ? (
              <>
                <Spinner size={16} />
                {busy}
              </>
            ) : !preview ? (
              <>
                识别链接
                <ArrowRight size={16} />
              </>
            ) : (
              <>
                <BookOpen size={16} />
                {d.forBook ? '导入并打开' : existing?.saved ? '打开阅读器' : '收藏并打开'}
              </>
            )}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
