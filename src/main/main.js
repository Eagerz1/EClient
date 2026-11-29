'use strict';
const { app, BrowserWindow, ipcMain, shell } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { makePaths } = require('../core/paths');
const { MANIFEST_URL, groupManifest, requiredJava } = require('../core/versions');
const { fetchJson } = require('../core/download');
const { currentContext } = require('../core/rules');
const { installVersion, listInstalled } = require('../core/install');
const { ensureRuntime } = require('../core/java');
const { buildLaunchCommand, launch } = require('../core/launch');
const { offlineAccount, validUsername } = require('../core/auth');
const { searchModpacks, installModpack } = require('../core/modrinth');

const root = process.env.ECLIENT_HOME || path.join(app.getPath('appData'), 'EClient');
const paths = makePaths(root);
fs.mkdirSync(paths.cache, { recursive: true });

const DEFAULTS = { username: 'Player', memoryMb: 2048, lastVersion: null, javaPath: '', closeOnLaunch: false };
const loadSettings = () => { try { return { ...DEFAULTS, ...JSON.parse(fs.readFileSync(paths.settings, 'utf8')) }; } catch { return { ...DEFAULTS }; } };
const saveSettings = (s) => fs.writeFileSync(paths.settings, JSON.stringify(s, null, 2));

let win;
let manifest = null;
let running = null;

async function getManifest() {
  const cacheFile = path.join(paths.cache, 'version_manifest_v2.json');
  try {
    manifest = await fetchJson(MANIFEST_URL);
    fs.writeFileSync(cacheFile, JSON.stringify(manifest));
  } catch (err) {
    if (!fs.existsSync(cacheFile)) throw err;
    manifest = JSON.parse(fs.readFileSync(cacheFile, 'utf8')); // offline fallback
  }
  return manifest;
}

function createWindow() {
  win = new BrowserWindow({
    width: 1100, height: 680, minWidth: 860, minHeight: 560,
    frame: false, backgroundColor: '#0d0f14', show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.show());
}

const send = (ch, data) => win && !win.isDestroyed() && win.webContents.send(ch, data);

ipcMain.handle('versions:list', async () => {
  const m = await getManifest();
  return groupManifest(m, { installed: listInstalled(paths) });
});
ipcMain.handle('settings:get', () => ({ ...loadSettings(), totalMemMb: Math.floor(os.totalmem() / 1048576), dataDir: root }));
ipcMain.handle('settings:set', (_e, patch) => { const s = { ...loadSettings(), ...patch }; saveSettings(s); return s; });
ipcMain.handle('folder:open', (_e, which) => shell.openPath(which === 'instance' && loadSettings().lastVersion ? paths.instance(loadSettings().lastVersion) : root));
ipcMain.handle('link:open', (_e, url) => {
  // Only open real web links from content.js, never file:// or custom schemes.
  if (typeof url === 'string' && /^https:\/\//i.test(url)) return shell.openExternal(url);
  return false;
});
ipcMain.on('window', (_e, action) => { if (action === 'min') win.minimize(); else if (action === 'close') win.close(); });

async function launchVersion(versionId, { gameDir, label } = {}) {
  const settings = loadSettings();
  const ctx = currentContext();
  const progress = (p) => send('game:progress', p);
  const installed = await installVersion(paths, versionId, { manifest: manifest || (await getManifest()), ctx, onProgress: progress, gameDir });
  let java = settings.javaPath;
  if (!java) {
    const { component } = requiredJava(installed.version);
    java = await ensureRuntime(paths, component, { onProgress: (p) => progress({ stage: `Java (${component})`, ...p }) });
  }
  const cmd = buildLaunchCommand({ ...installed, paths, account: offlineAccount(settings.username), java, memoryMb: settings.memoryMb, ctx });
  progress({ stage: 'Launching', done: 1, total: 1 });
  running = launch(cmd, {
    onLine: (line) => send('game:log', line),
    onExit: (code) => { running = null; send('game:exit', code); if (settings.closeOnLaunch) win.show(); },
  });
  send('game:started', label || versionId);
  if (settings.closeOnLaunch) win.hide();
  return true;
}

function checkCanLaunch() {
  if (running) throw new Error('Minecraft is already running.');
  if (!validUsername(loadSettings().username)) throw new Error('Username must be 3–16 letters, numbers or _.');
}

ipcMain.handle('game:launch', async (_e, versionId) => {
  checkCanLaunch();
  saveSettings({ ...loadSettings(), lastVersion: versionId });
  return launchVersion(versionId);
});

ipcMain.handle('modpacks:search', (_e, opts) => searchModpacks(opts || {}));

ipcMain.handle('modpacks:play', async (_e, projectId) => {
  checkCanLaunch();
  const pack = await installModpack(paths, String(projectId), { onProgress: (p) => send('game:progress', p) });
  return launchVersion(pack.versionId, { gameDir: pack.gameDir, label: pack.name });
});

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
