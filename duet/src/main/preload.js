'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const call = (ch) => (...a) => ipcRenderer.invoke(ch, ...a);
contextBridge.exposeInMainWorld('duet', {
  status: call('status'), login: call('login'), skills: call('skills'), setSkills: call('set-skills'), setAuto: call('set-auto'),
  send: call('send'), config: call('config'), usage: call('usage'), plugins: call('plugins'), reloadMods: call('reload-mods'), marketList: call('market-list'), marketSource: call('market-source'), marketInstall: call('market-install'), marketUninstall: call('market-uninstall'), openMods: call('open-mods'), stop: call('stop'), reset: call('reset'), task: call('task'),
  projects: call('projects'), selectProject: call('select-project'), addLocal: call('add-local'), addCloud: call('add-cloud'),
  removeProject: call('remove-project'), importProjects: call('import-projects'), sync: call('sync'),
  onEvent: fn => ipcRenderer.on('agent-event', (_e, ev) => fn(ev)),
});
