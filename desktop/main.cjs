const { app, ipcMain, BrowserWindow, Menu, dialog, shell, session, safeStorage } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const { randomBytes } = require('node:crypto')
const { openGuest, closeGuests } = require('./guest.cjs')

const isMac = process.platform === 'darwin'
const home = process.env.MANGABABEL_HOME
  ? path.resolve(process.env.MANGABABEL_HOME)
  : path.join(app.getPath('appData'), 'MangaBabel')
app.setName('MangaBabel')
app.setAppUserModelId('org.mangababel.desktop')
fs.mkdirSync(home, { recursive: true, mode: 0o700 })
app.setPath('userData', home)
process.env.MANGABABEL_DATA = path.join(home, 'library')
const token = randomBytes(32).toString('base64url')
let main,
  server,
  closing = false,
  confirmed = false
const command = (kind, args = {}) => {
  if (main && !main.isDestroyed()) main.webContents.send('mangababel:command', { kind, ...args })
}
function activate() {
  if (!main || main.isDestroyed()) return
  if (main.isMinimized()) main.restore()
  main.show()
  main.focus()
}
function external(href) {
  try {
    const u = new URL(href)
    if (['https:', 'http:'].includes(u.protocol) && !u.username && !u.password && u.origin !== server?.base)
      shell.openExternal(u.toString()).catch(() => {})
  } catch {}
}
function menu() {
  const preferences = { label: '翻译设置…', accelerator: 'CmdOrCtrl+,', click: () => command('settings') }
  const plugin = { label: 'DSH 插件…', click: () => command('dsh') }
  const quit = { role: 'quit', label: '退出漫画塔' }
  const about = { role: 'about', label: '关于 MangaBabel' }
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(isMac
        ? [
            {
              label: app.name,
              submenu: [
                about,
                { type: 'separator' },
                preferences,
                plugin,
                { type: 'separator' },
                { role: 'hide' },
                { role: 'hideOthers' },
                { role: 'unhide' },
                { type: 'separator' },
                quit,
              ],
            },
          ]
        : []),
      {
        label: '文件',
        submenu: [
          { label: '添加漫画…', accelerator: 'CmdOrCtrl+O', click: () => command('add') },
          { label: '我的收藏', accelerator: 'CmdOrCtrl+L', click: () => command('library') },
          ...(!isMac ? [preferences, plugin] : []),
          { type: 'separator' },
          isMac ? { role: 'close' } : quit,
        ],
      },
      { role: 'editMenu', label: '编辑' },
      {
        label: '显示',
        submenu: [
          { role: 'resetZoom' },
          { role: 'zoomIn' },
          { role: 'zoomOut' },
          { type: 'separator' },
          { role: 'togglefullscreen' },
        ],
      },
      { role: 'windowMenu', label: '窗口' },
      {
        label: '帮助',
        submenu: [
          { label: '使用指南', click: () => command('help') },
          { label: 'MangaBabel · GitHub', click: () => external('https://github.com/qianhaoq/MangaBabel') },
          ...(!isMac ? [about] : []),
        ],
      },
    ])
  )
}
function allowExit() {
  if (confirmed || !server?.pending()) return true
  const answer = dialog.showMessageBoxSync(main, {
    type: 'question',
    title: '漫画塔',
    message: '翻译仍在进行，确定退出吗？',
    detail: '已完成的译稿会保留，未完成的任务将停止。',
    buttons: ['继续翻译', '退出'],
    defaultId: 0,
    cancelId: 0,
  })
  if (answer === 1) confirmed = true
  return confirmed
}
async function start() {
  const { openVault } = await import('./vault.mjs')
  const vault = await openVault(safeStorage, path.join(home, 'credentials'))
  const { useGuest } = await import('../server/reader.mjs')
  useGuest(openGuest)
  const { startServer } = await import('../server/index.mjs')
  const { createPlate } = require('./plate.cjs')
  const { compatibleRuntime } = require('./runtime.cjs')
  const code = app.isPackaged
    ? path.join(process.resourcesPath, 'collection')
    : path.resolve(__dirname, '../collection')
  const runtime = app.isPackaged
    ? path.join(process.resourcesPath, 'collection-runtime')
    : process.env.MANGABABEL_COLLECTION_RUNTIME
  const collectionOptions = {
    plate: createPlate(token, () => server.base),
    code,
    runtime: compatibleRuntime(runtime, code),
  }
  server = await startServer({
    collectionOptions,
    desktopToken: token,
    vault,
    notify: () => command('refresh'),
    openBook: (id, page) => {
      activate()
      command('open', { id, page })
    },
  })
  const ui = session.fromPartition('mangababel-ui')
  ui.setPermissionRequestHandler((_, permission, cb) => cb(permission === 'clipboard-sanitized-write'))
  ui.setPermissionCheckHandler((_, permission) => permission === 'clipboard-sanitized-write')
  const icon = path.join(__dirname, '../build/ui/icon.png')
  main = new BrowserWindow({
    title: '漫画塔 · MangaBabel',
    width: 1420,
    height: 920,
    minWidth: 940,
    minHeight: 660,
    show: false,
    backgroundColor: '#fcfbf8',
    autoHideMenuBar: !isMac,
    ...(fs.existsSync(icon) ? { icon } : {}),
    webPreferences: {
      session: ui,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      devTools: !app.isPackaged,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  })
  if (isMac && !app.isPackaged && fs.existsSync(icon)) app.dock.setIcon(icon)
  const wc = main.webContents
  const { getPref, putPref } = await import('../server/store.mjs')
  const controls = {
    small: ['yes', 'no'],
    layout: ['grid', 'list'],
    thumbnails: ['yes', 'no'],
    mode: ['original', 'bilingual', 'chinese'],
  }
  const allowed = (event, key) =>
    event.sender === wc &&
    event.senderFrame === wc.mainFrame &&
    event.senderFrame?.url.startsWith(server.base + '/') &&
    Object.hasOwn(controls, key)
  ipcMain.on('mangababel:view:get', (event, key) => {
    event.returnValue = allowed(event, key) ? getPref('view.' + key, '') : ''
  })
  ipcMain.on('mangababel:view:set', (event, key, value) => {
    if (allowed(event, key) && controls[key].includes(value)) putPref('view.' + key, value)
  })
  wc.on('will-prevent-unload', (event) => {
    if (
      dialog.showMessageBoxSync(main, {
        type: 'question',
        buttons: ['继续校对', '放弃修改'],
        defaultId: 0,
        cancelId: 0,
        message: '还有未保存的校对，要放弃修改吗？',
      }) === 1
    )
      event.preventDefault()
  })
  // Only the private UI session, and only the random loopback origin. A guest
  // or an external browser cannot request the user's library or settings.
  ui.webRequest.onBeforeSendHeaders((details, next) => {
    if (
      details.url.startsWith(server.base + '/') &&
      (!details.webContentsId || details.webContentsId === wc.id)
    ) {
      details.requestHeaders['X-MangaBabel-Client'] = token
    }
    next({ requestHeaders: details.requestHeaders })
  })
  wc.setWindowOpenHandler(({ url }) => {
    external(url)
    return { action: 'deny' }
  })
  wc.on('will-navigate', (e, url) => {
    e.preventDefault()
    external(url)
  })
  wc.on('will-attach-webview', (e) => e.preventDefault())
  main.on('close', (e) => {
    if (!closing && !allowExit()) e.preventDefault()
  })
  main.on('closed', () => {
    main = null
    app.quit()
  })
  main.once('ready-to-show', activate)
  menu()
  await main.loadURL(server.base + '/')
}
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', activate)
  app.on('activate', activate)
  app.on('window-all-closed', () => app.quit())
  app.on('before-quit', (e) => {
    if (!server) return
    e.preventDefault()
    if (closing) return
    if (main) {
      if (allowExit()) main.close()
      return
    }
    closing = true
    closeGuests()
    void server
      .close()
      .catch(() => {})
      .finally(() => {
        server = undefined
        app.quit()
      })
  })
  app
    .whenReady()
    .then(start)
    .catch((e) => {
      console.error(e)
      dialog.showErrorBox('漫画塔启动失败', '无法启动本机工作台，请检查应用安装及用户目录的读写权限。')
      app.quit()
    })
}
