'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const on = (ch) => (fn) => { const h = (_e, d) => fn(d); ipcRenderer.on(ch, h); return () => ipcRenderer.off(ch, h); };

contextBridge.exposeInMainWorld('eclient', {
  listVersions: () => ipcRenderer.invoke('versions:list'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  launch: (id) => ipcRenderer.invoke('game:launch', id),
  searchModpacks: (opts) => ipcRenderer.invoke('modpacks:search', opts),
  playModpack: (projectId) => ipcRenderer.invoke('modpacks:play', projectId),
  openFolder: (which) => ipcRenderer.invoke('folder:open', which),
  window: (action) => ipcRenderer.send('window', action),
  openExternal: (url) => ipcRenderer.invoke('link:open', url),
  accounts: {
    list: () => ipcRenderer.invoke('accounts:list'),
    addOffline: (name) => ipcRenderer.invoke('accounts:addOffline', name),
    remove: (id) => ipcRenderer.invoke('accounts:remove', id),
    setActive: (id) => ipcRenderer.invoke('accounts:setActive', id),
    startMicrosoft: () => ipcRenderer.invoke('msa:start'),
    cancelMicrosoft: () => ipcRenderer.invoke('msa:cancel'),
    openMicrosoftLink: (url) => ipcRenderer.invoke('msa:openLink', url),
    onMicrosoftDone: on('msa:done'),
    onMicrosoftError: on('msa:error'),
  },
  social: {
    get: () => ipcRenderer.invoke('social:get'),
    request: (t, data) => ipcRenderer.invoke('social:request', t, data),
    reconnect: () => ipcRenderer.invoke('social:reconnect'),
    onStatus: on('social:status'),
    onState: on('social:state'),
    onMessage: on('social:message'),
  },
  onProgress: on('game:progress'),
  onLog: on('game:log'),
  onStarted: on('game:started'),
  onExit: on('game:exit'),
});
