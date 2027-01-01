// A private, fixed-resolution print surface, independent of reader zoom and DPI.
// Only the static plate and its built-in styles/fonts may leave this session.
const { BrowserWindow, session } = require('electron')
const sharp = require('sharp')
const { randomUUID } = require('node:crypto')

function createPlate(token, getOrigin) {
  const ui = session.fromPartition('plate-' + randomUUID(), { cache: false })
  let win, scale, idle
  const local = ({ url, method, webContentsId }) => {
    const origin = getOrigin()
    if (method !== 'GET' || !url.startsWith(origin + '/') || !win || win.isDestroyed()) return false
    if (webContentsId && webContentsId !== win.webContents.id) return false
    return /^\/(?:plate\.html|assets\/[\w.-]+\.(?:js|css)|fonts\/[\w.-]+\.woff2|art\/paper\.svg)$/.test(
      new URL(url).pathname
    )
  }
  ui.setPermissionRequestHandler((_wc, _name, done) => done(false))
  ui.setPermissionCheckHandler(() => false)
  ui.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'file://*/*'] }, (r, done) =>
    done({ cancel: !local(r) })
  )
  ui.webRequest.onBeforeSendHeaders((r, done) => {
    if (local(r)) r.requestHeaders['X-MangaBabel-Client'] = token
    done({ requestHeaders: r.requestHeaders })
  })
  const release = () => {
    clearTimeout(idle)
    const old = win
    win = null
    if (old && !old.isDestroyed()) old.destroy()
  }
  async function open(width, height) {
    if (!win || win.isDestroyed()) {
      win = new BrowserWindow({
        width: 800,
        height: 900,
        frame: false,
        show: false,
        focusable: false,
        skipTaskbar: true,
        useContentSize: true,
        transparent: true,
        backgroundColor: '#00000000',
        enableLargerThanScreen: true,
        webPreferences: {
          session: ui,
          offscreen: true,
          backgroundThrottling: false,
          spellcheck: false,
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          webSecurity: true,
          devTools: false,
        },
      })
      const c = win.webContents
      c.setWindowOpenHandler(() => ({ action: 'deny' }))
      c.on('will-navigate', (e) => e.preventDefault())
      c.on('will-attach-webview', (e) => e.preventDefault())
      await win.loadURL(getOrigin() + '/plate.html')
      c.setZoomFactor(1)
      scale = await c.executeJavaScript('window.devicePixelRatio')
      if (!(scale > 0)) throw Error('Print scale is unavailable')
      c.setZoomFactor(1 / scale)
    }
    win.setContentSize(Math.ceil(width / scale), Math.ceil(height / scale))
    return win.webContents
  }
  async function capture(page, jpeg, classic = false) {
    clearTimeout(idle)
    const { width, height, blocks, target } = page
    const wc = await open(width, height)
    if (new Set(blocks.map((b) => b.id)).size !== blocks.length) throw Error('Ambiguous ink identifiers')
    const command = JSON.stringify({
      width,
      height,
      target,
      blocks,
      classic,
      src: 'data:image/jpeg;base64,' + Buffer.from(jpeg).toString('base64'),
    })
    const items = await wc.executeJavaScript('window.press.paint(' + command + ')')
    const snap = async () => {
      const native = await wc.capturePage(undefined, { stayHidden: true })
      const png = native.toPNG({ scaleFactor: scale })
      const w = png.readUInt32BE(16),
        h = png.readUInt32BE(20)
      if (w === width && h === height) return png
      if (w < width || h < height || w - width >= Math.ceil(scale) || h - height >= Math.ceil(scale))
        throw Error('Plate resolution ' + w + 'x' + h + ' from ' + scale + 'x')
      return sharp(png).extract({ left: 0, top: 0, width, height }).png().toBuffer()
    }
    const layers = {}
    for (const [name, css] of [
      ['A', ''],
      ['text', 'text'],
      ['paper', 'paper-only'],
      ['src', 'src'],
    ]) {
      await wc.executeJavaScript('window.press.layer(' + JSON.stringify(css) + ')')
      const frame = await snap()
      if (name === 'A') {
        // Layout and compositing have independent clocks. Require a second,
        // identical frame once fonts have settled and CSS transitions are off.
        await wc.executeJavaScript('window.press.layer("")')
        if (!frame.equals(await snap())) throw Error('Unstable page')
      }
      layers[name] = frame
    }
    await wc.executeJavaScript('window.press.reset()')
    idle = setTimeout(release, 45000)
    return { blocks: items, layers }
  }
  return {
    async capture(...args) {
      let timer
      try {
        return await Promise.race([
          capture(...args),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(Error('Plate timed out')), 30000)
          }),
        ])
      } catch (e) {
        release()
        throw e
      } finally {
        clearTimeout(timer)
      }
    },
    close: release,
  }
}

module.exports = { createPlate }
