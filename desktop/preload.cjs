const { contextBridge, ipcRenderer } = require('electron')
// A one-way channel. Renderer code has no filesystem, keychain or shell access.
contextBridge.exposeInMainWorld('mangaBabel', {
  platform: process.platform,
  getView: (key) => ipcRenderer.sendSync('mangababel:view:get', key),
  setView: (key, value) => ipcRenderer.send('mangababel:view:set', key, value),
  onCommand(fn) {
    const listen = (_, message) => fn(message)
    ipcRenderer.on('mangababel:command', listen)
    return () => ipcRenderer.removeListener('mangababel:command', listen)
  },
})
