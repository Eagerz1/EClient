'use strict';
const { app, BrowserWindow, ipcMain, shell, safeStorage } = require('electron');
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
const { offlineAccount } = require('../core/auth');
const { AccountStore } = require('../core/accounts');
const msa = require('../core/msa');
const { searchModpacks, installModpack } = require('../core/modrinth');
const { installForge } = require('../core/forge');
const { SocialClient } = require('../core/social');

const root = process.env.ECLIENT_HOME || path.join(app.getPath('appData'), 'EClient');
const paths = makePaths(root);
fs.mkdirSync(paths.cache, { recursive: true });

const DEFAULTS = {
  memoryMb: 2048, lastVersion: null, javaPath: '', closeOnLaunch: false, width: null, height: null,
  msaClientId: '',
  socialServer: process.env.ECLIENT_SOCIAL_SERVER || 'ws://localhost:8787',
  appearance: { layout: 'topbar', font: 'regular', accent: 'auto' },
};
const loadSettings = () => { try { return { ...DEFAULTS, ...JSON.parse(fs.readFileSync(paths.settings, 'utf8')) }; } catch { return { ...DEFAULTS }; } };
const saveSettings = (s) => fs.writeFileSync(paths.settings, JSON.stringify(s, null, 2));

const cipher = {
  available: () => { try { return safeStorage.isEncryptionAvailable(); } catch { return false; } },
  encrypt: (str) => safeStorage.encryptString(str),
  decrypt: (buf) => safeStorage.decryptString(buf),
};
let accounts; // created once the app is ready (safeStorage needs it)
const clientId = () => process.env.ECLIENT_MSA_CLIENT_ID || loadSettings().msaClientId;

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
ipcMain.handle('settings:set', (_e, patch) => {
  const cur = loadSettings();
  const s = { ...cur, ...patch };
  if (patch && patch.appearance) s.appearance = { ...cur.appearance, ...patch.appearance };
  saveSettings(s);
  if (patch && 'socialServer' in patch && patch.socialServer !== cur.socialServer) startSocial();
  return s;
});

// ---- accounts ----
const accountState = () => ({ list: accounts.list(), activeId: (accounts.active() || {}).id || null, tokensSaved: accounts.persistentSecrets });
ipcMain.handle('accounts:list', () => accountState());
ipcMain.handle('accounts:addOffline', (_e, name) => { accounts.addOffline(String(name || '')); startSocial(); return accountState(); });
ipcMain.handle('accounts:remove', (_e, id) => { accounts.remove(String(id)); startSocial(); return accountState(); });
ipcMain.handle('accounts:setActive', (_e, id) => { accounts.setActive(String(id)); startSocial(); return accountState(); });

let msaAbort = null;
ipcMain.handle('msa:start', async () => {
  if (msaAbort) msaAbort.abort();
  const id = clientId();
  const dc = await msa.startDeviceCode(id);
  const ctrl = new AbortController();
  msaAbort = ctrl;
  (async () => {
    try {
      const ms = await msa.pollDeviceCode(id, dc, { signal: ctrl.signal });
      const { account, secrets } = await msa.completeLogin(ms);
      accounts.upsertMsa(account, secrets);
      send('msa:done', { account, state: accountState() });
      startSocial();
    } catch (e) {
      if (!ctrl.signal.aborted) send('msa:error', e.message);
    } finally { if (msaAbort === ctrl) msaAbort = null; }
  })();
  return { userCode: dc.userCode, verificationUri: dc.verificationUri, expiresIn: dc.expiresIn };
});
ipcMain.handle('msa:cancel', () => { if (msaAbort) msaAbort.abort(); msaAbort = null; });
ipcMain.handle('msa:openLink', (_e, url) => {
  if (typeof url === 'string' && /^https:\/\/(www\.)?microsoft\.com\//i.test(url)) return shell.openExternal(url);
  return false;
});

/** The account to launch with, refreshing Microsoft tokens if needed. */
async function launchAccountFor(active) {
  if (active.type === 'offline') return offlineAccount(active.name);
  const secrets = accounts.getSecrets(active.id);
  if (!secrets) throw new Error(`Sign in again to use ${active.name} (Settings → Accounts).`);
  const fresh = await msa.ensureFresh(clientId(), active, secrets);
  if (fresh.refreshed) accounts.setSecrets(active.id, fresh.secrets);
  return msa.launchAccount(active, fresh.secrets);
}
ipcMain.handle('folder:open', (_e, which) => shell.openPath(which === 'instance' && loadSettings().lastVersion ? paths.instance(loadSettings().lastVersion) : root));
ipcMain.handle('link:open', (_e, url) => {
  // Only open real web links from content.js, never file:// or custom schemes.
  if (typeof url === 'string' && /^https:\/\//i.test(url)) return shell.openExternal(url);
  return false;
});
ipcMain.on('window', (_e, action) => { if (action === 'min') win.minimize(); else if (action === 'close') win.close(); });

async function javaFor(versionJson, progress) {
  const custom = loadSettings().javaPath;
  if (custom) return custom;
  const { component } = requiredJava(versionJson);
  return ensureRuntime(paths, component, { onProgress: (p) => progress({ stage: `Java (${component})`, ...p }) });
}

/** Forge/NeoForge: install vanilla first (processors patch its jar), then run the installer. */
async function installForgeLike({ loader, mc, version }) {
  const progress = (p) => send('game:progress', p);
  const vanilla = await installVersion(paths, mc, { manifest: manifest || (await getManifest()), ctx: currentContext(), onProgress: progress });
  const java = await javaFor(vanilla.version, progress);
  return installForge(paths, { loader, mc, version }, { java, onProgress: progress });
}

async function launchVersion(versionId, { gameDir, label } = {}) {
  const settings = loadSettings();
  const ctx = currentContext();
  const progress = (p) => send('game:progress', p);
  const installed = await installVersion(paths, versionId, { manifest: manifest || (await getManifest()), ctx, onProgress: progress, gameDir });
  const java = await javaFor(installed.version, progress);
  const account = await launchAccountFor(accounts.active());
  const cmd = buildLaunchCommand({ ...installed, paths, account, java, memoryMb: settings.memoryMb, ctx,
    width: settings.width || undefined, height: settings.height || undefined });
  progress({ stage: 'Launching', done: 1, total: 1 });
  running = launch(cmd, {
    onLine: (line) => send('game:log', line),
    onExit: (code) => { running = null; setPresence('Online'); send('game:exit', code); if (settings.closeOnLaunch) win.show(); },
  });
  setPresence(`Playing ${label || versionId}`);
  send('game:started', label || versionId);
  if (settings.closeOnLaunch) win.hide();
  return true;
}

// ---- friends & chat ----
let social = null;
let socialPresence = 'Online';
function startSocial() {
  if (social) { social.removeAllListeners(); social.close(); }
  const active = accounts && accounts.active();
  if (!active) { social = null; send('social:status', { status: 'error', error: 'Add an account to use friends.' }); return; }
  social = new SocialClient({
    url: loadSettings().socialServer,
    identify: async (serverId) => {
      const acc = accounts.active();
      if (acc.type === 'offline') return { mode: 'offline', name: acc.name };
      const la = await launchAccountFor(acc);
      await msa.joinServer(la.accessToken, la.uuid, serverId);
      return { mode: 'msa', name: acc.name };
    },
  });
  social.on('status', (st) => send('social:status', st));
  social.on('state', (st) => {
    send('social:state', st);
    if (socialPresence !== 'Online') social.request('presence', { status: socialPresence }).catch(() => {});
  });
  social.on('message', (m) => send('social:message', m));
  social.connect();
}
const setPresence = (status) => { socialPresence = status; if (social && social.status === 'online') social.request('presence', { status }).catch(() => {}); };
ipcMain.handle('social:get', () => ({ status: social ? social.status : 'idle', error: social ? social.lastError : null, state: social ? social.state : null }));
ipcMain.handle('social:request', (_e, t, data) => {
  if (!social) throw new Error('Not connected to the friends server.');
  if (t === 'presence') throw new Error('Not allowed.');
  return social.request(String(t), data && typeof data === 'object' ? data : {});
});
ipcMain.handle('social:reconnect', () => startSocial());

function checkCanLaunch() {
  if (running) throw new Error('Minecraft is already running.');
  if (!accounts.active()) throw new Error('Add an account first (Settings → Accounts).');
}

ipcMain.handle('game:launch', async (_e, versionId) => {
  checkCanLaunch();
  saveSettings({ ...loadSettings(), lastVersion: versionId });
  return launchVersion(versionId);
});

ipcMain.handle('modpacks:search', (_e, opts) => searchModpacks(opts || {}));

ipcMain.handle('modpacks:play', async (_e, projectId) => {
  checkCanLaunch();
  const pack = await installModpack(paths, String(projectId), { onProgress: (p) => send('game:progress', p), installForgeLike });
  return launchVersion(pack.versionId, { gameDir: pack.gameDir, label: pack.name });
});

app.whenReady().then(() => {
  accounts = new AccountStore(root, cipher, { legacyUsername: loadSettings().username });
  createWindow();
  win.webContents.once('did-finish-load', startSocial);
});
app.on('window-all-closed', () => app.quit());
