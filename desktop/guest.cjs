// A disposable, sandboxed Chromium viewport for the two public readers.
// It has no preload, profile, persistent cookies or access to the library.
const { BrowserWindow, session } = require('electron')
const { randomUUID } = require('node:crypto')
const { setTimeout: delay } = require('node:timers/promises')
const guests = new Set()
exports.closeGuests = () => {
  for (const guest of guests) if (!guest.isDestroyed()) guest.destroy()
}

async function until(run, timeout = 14500) {
  const deadline = Date.now() + timeout
  do {
    if (await run()) return
    await delay(95)
  } while (Date.now() < deadline)
  throw new Error('Viewer timeout')
}
function shown(el) {
  return !!(
    el &&
    el.getClientRects().length &&
    el.getBoundingClientRect().width &&
    el.getBoundingClientRect().height &&
    getComputedStyle(el).visibility !== 'hidden'
  )
}
exports.openGuest = async function openGuest(info) {
  const remote = new URL(info.url)
  if (
    remote.protocol !== 'https:' ||
    !['mangaplus.shueisha.co.jp', 'shonenjumpplus.com'].includes(remote.host)
  )
    throw new Error('Unsupported reader')
  const guest = session.fromPartition('reader-' + randomUUID(), { cache: false })
  guest.setPermissionCheckHandler(() => false)
  guest.setPermissionRequestHandler((_, __, cb) => cb(false))
  guest.on('will-download', (event) => event.preventDefault())
  guest.webRequest.onBeforeRequest((request, next) => {
    try {
      const url = new URL(request.url)
      const main = request.resourceType === 'mainFrame'
      const permitted = main
        ? url.origin === remote.origin
        : ['https:', 'data:', 'blob:', 'about:'].includes(url.protocol)
      next({ cancel: !permitted })
    } catch {
      next({ cancel: true })
    }
  })
  const jump = info.platform === 'jump'
  const win = new BrowserWindow({
    width: jump ? 736 : 1440,
    height: jump ? 1200 : 1600,
    useContentSize: true,
    show: false,
    frame: false,
    enableLargerThanScreen: true,
    skipTaskbar: true,
    webPreferences: {
      session: guest,
      sandbox: true,
      contextIsolation: true,
      backgroundThrottling: false,
      nodeIntegration: false,
      webSecurity: true,
      devTools: false,
      disableDialogs: true,
      webgl: false,
      spellcheck: false,
    },
  })
  guests.add(win)
  win.on('closed', () => guests.delete(win))
  const wc = win.webContents
  wc.audioMuted = true
  wc.setWindowOpenHandler(() => ({ action: 'deny' }))
  wc.on('will-attach-webview', (e) => e.preventDefault())
  wc.on('will-navigate', (e, url) => {
    if (new URL(url).origin !== remote.origin) e.preventDefault()
  })
  // Only fixed expressions from the bundled reader are evaluated, in an
  // isolated world. Selectors and primitive arguments are always serialized.
  const evaluate = (code) => wc.executeJavaScriptInIsolatedWorld(1001, [{ code }])
  const invoke = (fn, arg = 'undefined') => '(' + fn.toString() + ')(' + arg + ')'
  class Locator {
    constructor(selector, root = 'document', index = 0) {
      this.all = 'Array.from((' + root + ')?.querySelectorAll(' + JSON.stringify(selector) + ')??[])'
      this.node = this.all + '[' + index + ']'
      this.selector = selector
      this.root = root
    }
    first() {
      return this.nth(0)
    }
    nth(i) {
      return new Locator(this.selector, this.root, i)
    }
    locator(selector) {
      return new Locator(selector, this.node)
    }
    count() {
      return evaluate(this.all + '.length')
    }
    elementHandle() {
      return this
    }
    isVisible() {
      return evaluate(invoke(shown, this.node))
    }
    waitFor({ state, timeout } = {}) {
      return until(() => (state === 'attached' ? evaluate('!!' + this.node) : this.isVisible()), timeout)
    }
    async evaluate(fn, _, options = {}) {
      await this.waitFor({ state: 'attached', timeout: options.timeout })
      return evaluate(invoke(fn, this.node))
    }
    evaluateAll(fn) {
      return evaluate(invoke(fn, this.all))
    }
    innerText(options) {
      return this.evaluate((el) => el.innerText, null, options)
    }
    scrollIntoViewIfNeeded(options) {
      return this.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }), null, options)
    }
    boundingBox(options) {
      return this.evaluate(
        (el) => {
          const { x, y, width, height } = el.getBoundingClientRect()
          return { x, y, width, height }
        },
        null,
        options
      )
    }
    async screenshot(options) {
      const r = await this.boundingBox(options)
      const [width, height] = win.getContentSize()
      const x = Math.max(0, Math.round(r.x)),
        y = Math.max(0, Math.round(r.y))
      const rect = {
        x,
        y,
        width: Math.min(width - x, Math.round(r.x + r.width) - x),
        height: Math.min(height - y, Math.round(r.y + r.height) - y),
      }
      if (rect.width < 18 || rect.height < 18) throw new Error('Page outside viewport')
      const shot = await wc.capturePage(rect, { stayHidden: true })
      if (shot.isEmpty()) throw new Error('Page unavailable')
      return options.type === 'jpeg' ? shot.toJPEG(options.quality) : shot.toPNG()
    }
  }
  const close = async () => {
    if (!win.isDestroyed()) win.destroy()
  }
  try {
    let timer
    try {
      await Promise.race([
        new Promise((resolve, reject) => {
          wc.once('dom-ready', resolve)
          wc.loadURL(info.url).catch(reject)
        }),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(Error('Timeout')), 26000)
        }),
      ])
    } finally {
      clearTimeout(timer)
    }
    return {
      locator: (selector) => new Locator(selector),
      title: () => evaluate('document.title'),
      close,
      evaluate: (fn) => evaluate(invoke(fn)),
      waitForFunction: (fn, arg, options = {}) =>
        until(
          () => evaluate('!!' + invoke(fn, arg instanceof Locator ? arg.node : JSON.stringify(arg))),
          options.timeout
        ),
      mouse: {
        click(x, y) {
          for (const type of ['mouseDown', 'mouseUp'])
            wc.sendInputEvent({ type, x, y, button: 'left', clickCount: 1 })
        },
      },
      keyboard: {
        press(key) {
          for (const type of ['keyDown', 'keyUp'])
            wc.sendInputEvent({ type, keyCode: key.replace('Arrow', '') })
        },
      },
    }
  } catch (e) {
    await close()
    throw e
  }
}
