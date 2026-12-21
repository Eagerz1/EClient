'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('duet', {
  status: () => ipcRenderer.invoke('status'),
  login: agent => ipcRenderer.invoke('login', agent),
  pickFolder: () => ipcRenderer.invoke('pick-folder'),
  skills: () => ipcRenderer.invoke('skills'),
  send: req => ipcRenderer.invoke('send', req),
  stop: agent => ipcRenderer.invoke('stop', agent),
  onEvent: fn => ipcRenderer.on('agent-event', (_e, ev) => fn(ev)),
});
