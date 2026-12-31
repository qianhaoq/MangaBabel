import { useEffect, useId, useRef, useState, type ReactNode, type ButtonHTMLAttributes } from 'react'
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  FileImage,
  Globe,
  LoaderCircle,
  X,
  Search,
  ChevronRight,
} from 'lucide-react'
import { platformName, type Book, type Platform } from './model'

export function Spinner({ size = 18 }: { size?: number }) {
  return <LoaderCircle className="spin" size={size} />
}
export function IconBtn({
  label,
  children,
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button type="button" className={'icon-btn ' + className} aria-label={label} title={label} {...props}>
      {children}
    </button>
  )
}
export function SourceMark({ platform }: { platform: Platform }) {
  if (platform === 'local') return <FileImage size={19} />
  if (platform === 'web') return <Globe size={18} />
  return (
    <span className={'source-mark ' + platform} aria-hidden="true">
      {platform === 'plus' ? (
        <span>
          M<span>+</span>
        </span>
      ) : (
        <span>
          J<span>+</span>
        </span>
      )}
    </span>
  )
}
export function Source({ platform }: { platform: Platform }) {
  return (
    <span className="source">
      <SourceMark platform={platform} />
      {platformName[platform]}
    </span>
  )
}
export function Cover({
  book,
  lazy = false,
  onReady,
}: {
  book: Book
  lazy?: boolean
  onReady?: (image: HTMLImageElement) => void
}) {
  const [bad, setBad] = useState(false)
  const [retry, setRetry] = useState(0)
  const publisher = book.cover?.startsWith('/covers/')
  const source = publisher
    ? '/api/publisher-cover/' + encodeURIComponent(book.seriesKey) + '?r=' + retry
    : book.cover
  useEffect(() => setBad(false), [source])
  useEffect(() => {
    if (!publisher || !bad) return
    const reload = () => setRetry((n) => n + 1)
    window.addEventListener('online', reload)
    return () => window.removeEventListener('online', reload)
  }, [publisher, bad])
  const label = publisher
    ? '集英社 · 日文版第 1 卷封面'
    : book.coverSource === 'user'
      ? '自选封面'
      : book.platform === 'local'
        ? '导入文件首页'
        : '原站封面'
  return source && !bad ? (
    <img
      loading={lazy ? 'lazy' : 'eager'}
      draggable={false}
      src={source}
      alt={book.title + '封面'}
      title={label}
      onLoad={onReady ? (e) => onReady(e.currentTarget) : undefined}
      onError={() => setBad(true)}
    />
  ) : (
    <div className="fallback-cover">
      <strong>{book.title}</strong>
      <span>{bad ? '封面加载失败' : '暂无封面'}</span>
    </div>
  )
}
export function Empty({
  title,
  children,
  action,
  mascot = true,
}: {
  title: string
  children?: ReactNode
  action?: ReactNode
  mascot?: boolean
}) {
  return (
    <div className="empty">
      {mascot ? <img alt="" src="/art/penguin.webp" /> : <Search size={30} />}
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  )
}
export function SourceLink({
  b,
  children,
  cls = 'btn light',
}: {
  b: Book
  children?: ReactNode
  cls?: string
}) {
  if (!b.url) return null
  return (
    <a
      className={cls}
      title="打开原站"
      aria-label="打开原站"
      href={b.url}
      target="_blank"
      rel="noreferrer noopener"
    >
      {children || (
        <>
          打开原站
          <ArrowUpRight size={16} />
        </>
      )}
    </a>
  )
}

export function Dialog({
  title,
  desc,
  children,
  onClose,
  wide = false,
  locked = false,
  className = '',
}: {
  title: string
  desc?: string
  children: ReactNode
  onClose: () => void
  wide?: boolean
  locked?: boolean
  className?: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const d = ref.current
    d?.showModal()
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      d?.close()
      document.body.style.overflow = prev
    }
  }, [])
  return (
    <dialog
      className={'dialog ' + (wide ? 'wide ' : '') + className}
      ref={ref}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault()
        if (!locked) onClose()
      }}
      onClick={(e) => {
        if (e.target === ref.current && !locked) onClose()
      }}
    >
      <div className="dialog-inner">
        <div className="dialog-heading">
          <div>
            <h2 id={id}>{title}</h2>
            {desc && <p>{desc}</p>}
          </div>
          <IconBtn label="关闭" disabled={locked} onClick={onClose}>
            <X size={20} />
          </IconBtn>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function Combo({
  value,
  onChange,
  items,
  label,
  className = '',
}: {
  value: string
  onChange: (v: string) => void
  items: { value: string; label: string }[]
  label: string
  className?: string
}) {
  return (
    <div className={'select-wrap ' + className}>
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        {items.map((i) => (
          <option key={i.value} value={i.value}>
            {i.label}
          </option>
        ))}
      </select>
      <ChevronDown size={15} />
    </div>
  )
}
export function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string
  checked: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <button
      className={'toggle' + (checked ? ' on' : '')}
      type="button"
      aria-label={label}
      aria-checked={checked}
      role="switch"
      onClick={() => onChange(!checked)}
    >
      <span>{checked && <Check size={12} />}</span>
    </button>
  )
}
export function SeeMore({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className="text-btn" onClick={onClick}>
      {children}
      <ChevronRight size={16} />
    </button>
  )
}
export function Menu({
  trigger,
  children,
  label,
  align = 'right',
  className = '',
}: {
  trigger: ReactNode
  children: ReactNode
  label: string
  align?: 'left' | 'right'
  className?: string
}) {
  const [open, set] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const click = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) set(false)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && ref.current?.querySelector('.menu')) {
        e.preventDefault()
        e.stopPropagation()
        set(false)
        ref.current.querySelector<HTMLButtonElement>('.trigger')?.focus()
      }
    }
    document.addEventListener('pointerdown', click)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', click)
      document.removeEventListener('keydown', key)
    }
  }, [])
  return (
    <div className={'drop ' + className} ref={ref}>
      <button
        type="button"
        title={label}
        aria-label={label}
        aria-expanded={open}
        className="trigger"
        onClick={() => set(!open)}
      >
        {trigger}
      </button>
      {open && (
        <div className={'menu ' + align} onClick={() => set(false)}>
          {children}
        </div>
      )}
    </div>
  )
}
