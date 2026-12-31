const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('pv', {
  call: (op, data = {}) => ipcRenderer.invoke('call', op, data),
  watch: (fn) => {
    const handler = (_, e) => fn(e)
    ipcRenderer.on('update', handler)
    return () => ipcRenderer.off('update', handler)
  },
  lang: process.env.PV_LANG || '',
})
