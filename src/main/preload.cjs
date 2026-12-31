const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('coordinator', {
  async call(method, args) {
    const r = await ipcRenderer.invoke('call', method, args);
    if (!r.ok) throw new Error(r.error);
    return r.value;
  },
  on(fn) { ipcRenderer.on('event', (_e, name, data) => fn(name, data)); },
});
