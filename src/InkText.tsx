import type { Block, Box } from './model'

export const rectStyle = ([l, t, r, b]: Box) => ({
  left: l / 10 + '%',
  top: t / 10 + '%',
  width: (r - l) / 10 + '%',
  height: (b - t) / 10 + '%',
})
function textSize(zh: string, w: number, h: number, width: number) {
  const weight = Array.from(zh).reduce((a, c) => a + (/[ -~]/.test(c) ? 0.57 : 1), 0)
  const maxSize = Math.max(13, width * 0.031)
  for (let fs = maxSize; fs >= Math.max(5, width * 0.009); fs -= 0.3) {
    const cols = Math.max(1, Math.floor((w - 2) / fs))
    if (Math.ceil((weight + 0.12) / cols) * fs * 1.23 <= h - 1) return fs
  }
  return Math.max(5, Math.min(width * 0.012, Math.sqrt((w * h) / Math.max(1, weight) / 1.38)))
}

export function InkText({
  line: b,
  target,
  width,
  height,
  open,
  expand,
}: {
  line: Block
  target: string
  width: number
  height: number
  open?: boolean
  expand?: () => void
}) {
  if (!b.box || !b.zh) return null
  const [x, y, r, d] = b.box
  const w = ((r - x) * width) / 1000,
    h = ((d - y) * height) / 1000
  const fontSize = b.vertical ? textSize(b.zh, h, w, width) : textSize(b.zh, w, h, width)
  const bg = b.bg || '#fff'
  const props = {
    className: 'ink-zh' + (b.vertical ? ' vertical' : ''),
    style: {
      ...rectStyle(b.box),
      fontSize,
      background: bg,
      boxShadow: '0 0 1.5px 1px ' + bg,
      color: bg === '#101010' ? '#fff' : undefined,
    },
    lang: target,
    dir: 'auto' as const,
  }
  if (!expand)
    return (
      <div {...props}>
        <span>{b.zh}</span>
      </div>
    )
  return (
    <button
      {...props}
      onClick={expand}
      aria-expanded={!!open}
      aria-label={'放大对白 · ' + b.zh}
      title="点击放大并对照原文"
    >
      <span>{b.zh}</span>
    </button>
  )
}
