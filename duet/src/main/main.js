'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');
const { AGENTS, buildArgs, parseLine, handoffPrompt } = require('../core/agents');
const { loadSkills, withSkills } = require('../core/skills');
const collab = require('../core/collab');
const P = require('../core/projects');
const plugins = require('../core/plugins');
const market = require('../core/marketplace');

const isWin = process.platform === 'win32';
const HOME = os.homedir();
let win;
let storeFile, store;
const running = {};                 // agent -> child
const sessions = {};                // `${projectId}:${agent}` -> session id
let skillIds = [];
let autoMessages = true;            // forward "@other:" messages automatically
let hops = 0;
const MAX_HOPS = 8;
let task = null;                    // { stop: bool }
let config = { primary: 'codex', models: { claude: '', codex: '' }, background: true, plugins: {}, lightModels: { claude: 'haiku', codex: '' } };
const turns = {};                   // session key -> turns
const lastReply = {};

const project = () => store.projects.find(p => p.id === store.current) || null;
const cwd = () => (project() && project().path) || HOME;
const emit = msg => win && !win.isDestroyed() && win.webContents.send('agent-event', msg);
const save = () => P.saveStore(storeFile, store);

function create() {
  storeFile = path.join(app.getPath('userData'), 'projects.json');
  store = P.loadStore(storeFile);
  if (store.config) config = { ...config, ...store.config, models: { ...config.models, ...(store.config.models || {}) }, lightModels: { ...config.lightModels, ...(store.config.lightModels || {}) } };
  store.usage = store.usage || {};
  loadMods();
  win = new BrowserWindow({
    width: 1320, height: 840, minWidth: 960, minHeight: 600, backgroundColor: '#0e0e10',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  win.removeMenu();
  win.loadFile(path.join(__dirname, '../renderer/index.html'));
}

function run(bin, args, opts = {}) {
  return new Promise(res => execFile(bin, args, { shell: isWin, timeout: opts.timeout || 10000, cwd: opts.cwd }, (err, out, errOut) =>
    res({ ok: !err, out: String(out || '').trim(), err: String(errOut || (err && err.message) || '').trim() })));
}

// Run one turn of an agent. Resolves with its final text.
function runAgent(agent, prompt, { from, label } = {}) {
  return new Promise(resolve => {
    if (running[agent]) return resolve({ error: `${AGENTS[agent].label} is busy` });
    const key = `${store.current}:${agent}`;
    const role = agent === config.primary ? 'main' : 'background';
    const ctx = plugins.applyPlugins({
      agent, role, prompt, model: config.models[agent], handoff: !!from, sessionId: sessions[key],
      turns: turns[key] || 0, lastReply: lastReply[key], settings: config, usageToday: store.usage[today()] || {},
      skills: loadSkills(HOME, cwd()).filter(s => skillIds.includes(s.id)),
    });
    if (ctx.resetSession) { delete sessions[key]; turns[key] = 0; }
    const full = withSkills(`${collab.preamble(agent, role)}\n\n${ctx.prompt}`, ctx.skills);
    emit({ agent, role, prompt, from, label, busy: true, model: ctx.model, routed: ctx.routed, fresh: ctx.resetSession, overBudget: ctx.overBudget, modErrors: ctx.modErrors });
    let child;
    try { child = spawn(AGENTS[agent].bin, buildArgs(agent, full, ctx.sessionId, ctx.model, ctx.extraArgs), { cwd: cwd(), shell: isWin, env: process.env }); }
    catch (e) { emit({ agent, done: true, error: e.message }); return resolve({ error: e.message }); }
    running[agent] = child;
    let last = '', errText = '', failed = null;
    readline.createInterface({ input: child.stdout }).on('line', line => {
      const ev = parseLine(agent, line);
      if (!ev) return;
      if (ev.sessionId) sessions[key] = ev.sessionId;
      if (ev.text) { last = ev.text; emit({ agent, text: ev.text }); }
      if (ev.error) failed = ev.error;
      if (ev.usage) recordUsage(agent, ev.usage, ctx.routed);
    });
    child.stderr.on('data', d => { errText += d; });
    child.on('error', e => { failed = e.code === 'ENOENT' ? `${AGENTS[agent].bin} is not installed` : e.message; });
    child.on('close', code => {
      delete running[agent];
      turns[key] = (turns[key] || 0) + 1;
      if (last) lastReply[key] = last;
      const error = failed || (code ? errText.trim().split('\n').slice(-3).join('\n') || `exited ${code}` : null);
      emit({ agent, done: true, error });
      resolve(error ? { error, text: last } : { text: last });
      if (!error && last && !task) forward(agent, last);
    });
  });
}

const today = () => new Date().toISOString().slice(0, 10);
function recordUsage(agent, u, routed) {
  const d = (store.usage[today()] = store.usage[today()] || {});
  const a = (d[agent] = d[agent] || { input: 0, cached: 0, output: 0, cost: 0, turns: 0, routed: 0 });
  a.input += u.input; a.cached += u.cached; a.output += u.output; a.cost += u.cost; a.turns++; if (routed) a.routed++;
  const days = Object.keys(store.usage).sort();
  while (days.length > 30) delete store.usage[days.shift()];
  save();
  emit({ usage: usageSummary() });
}
function usageSummary() {
  const sum = { today: store.usage[today()] || {}, week: {} };
  const since = new Date(Date.now() - 6 * 864e5).toISOString().slice(0, 10);
  for (const [day, d] of Object.entries(store.usage)) if (day >= since) for (const [agent, a] of Object.entries(d)) {
    const w = (sum.week[agent] = sum.week[agent] || { input: 0, cached: 0, output: 0, cost: 0, turns: 0, routed: 0 });
    for (const k in w) w[k] += a[k] || 0;
  }
  return sum;
}
// User mods: every .js file in <userData>/mods. They run inside Duet, so only install mods you trust.
const modsDir = () => path.join(app.getPath('userData'), 'mods');
let modLoadErrors = [];
function loadMods() {
  const dir = modsDir();
  fs.mkdirSync(dir, { recursive: true });
  const example = path.join(dir, 'example-mod.js.txt');
  if (!fs.existsSync(example)) fs.copyFileSync(path.join(__dirname, '../core/example-mod.js'), example);
  const list = []; modLoadErrors = [];
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.js'))) {
    const file = path.join(dir, f);
    try { delete require.cache[require.resolve(file)]; list.push(require(file)); }
    catch (e) { modLoadErrors.push(`${f}: ${e.message}`); }
  }
  plugins.setUserMods(list);
}
ipcMain.handle('reload-mods', () => { loadMods(); return { mods: plugins.describe(config), errors: modLoadErrors }; });
const marketUrl = () => config.marketUrl || market.DEFAULT_INDEX;
let marketCache = [];
const wrap = fn => async (...a) => { try { return await fn(...a); } catch (e) { return { error: e.message }; } };
ipcMain.handle('market-list', wrap(async () => ({ mods: (marketCache = await market.list(fetch, marketUrl(), modsDir())) })));
const findMod = id => { const m = marketCache.find(x => x.id === id); if (!m) throw new Error('Unknown mod, refresh the marketplace'); return m; };
ipcMain.handle('market-source', wrap(async (_e, id) => ({ code: await market.source(fetch, marketUrl(), findMod(id)) })));
ipcMain.handle('market-install', wrap(async (_e, id) => { await market.install(fetch, marketUrl(), modsDir(), findMod(id)); loadMods(); return { ok: true }; }));
ipcMain.handle('market-uninstall', wrap(async (_e, id) => { market.uninstall(modsDir(), id); loadMods(); return { ok: true }; }));
ipcMain.handle('open-mods', () => shell.openPath(modsDir()));
ipcMain.handle('usage', () => usageSummary());
ipcMain.handle('plugins', () => plugins.describe(config));

// Main agent delegates with "@other: …"; the background agent's reply always goes back to the main agent.
async function forward(fromAgent, text) {
  if (!autoMessages || hops >= MAX_HOPS) return;
  const to = collab.OTHER[fromAgent];
  hops++;
  if (fromAgent === config.primary) {
    if (!config.background) return;
    const msgs = collab.extractMessages(text, to);
    if (msgs.length) await runAgent(to, msgs.join('\n\n'), { from: fromAgent, label: 'delegated' });
  } else {
    await runAgent(to, `${collab.LABEL[fromAgent]} (background) finished:\n${text}\n\nContinue helping the user with this.`, { from: fromAgent, label: 'background result' });
  }
}

ipcMain.handle('config', (_e, patch) => {
  if (patch) {
    config = { ...config, ...patch, models: { ...config.models, ...(patch.models || {}) }, plugins: { ...config.plugins, ...(patch.plugins || {}) }, lightModels: { ...config.lightModels, ...(patch.lightModels || {}) } };
    store.config = config; save();
  }
  return config;
});

ipcMain.handle('status', async () => {
  const [claude, codex] = await Promise.all([run('claude', ['--version']), run('codex', ['--version'])]);
  const codexAuth = codex.ok ? await run('codex', ['login', 'status']) : { ok: false, out: '' };
  return {
    claude: { installed: claude.ok, version: claude.out },
    codex: { installed: codex.ok, version: codex.out, signedIn: codexAuth.ok && !/not logged in/i.test(codexAuth.out + codexAuth.err) },
  };
});

ipcMain.handle('login', (_e, agent) => {
  const { bin, loginArgs } = AGENTS[agent];
  const cmd = [bin, ...loginArgs].join(' ');
  if (isWin) spawn('cmd', ['/c', 'start', 'cmd', '/k', cmd], { detached: true, cwd: cwd() });
  else if (process.platform === 'darwin') spawn('osascript', ['-e', `tell application "Terminal" to do script "${cmd}"`, '-e', 'tell application "Terminal" to activate']);
  else spawn('x-terminal-emulator', ['-e', `bash -lc '${cmd}; exec bash'`], { detached: true, cwd: cwd() });
  return true;
});

ipcMain.handle('skills', () => loadSkills(HOME, cwd()));
ipcMain.handle('set-skills', (_e, ids) => { skillIds = ids; });
ipcMain.handle('set-auto', (_e, on) => { autoMessages = on; });

ipcMain.handle('send', (_e, { agent, prompt, handoff }) => {
  if (!AGENTS[agent]) return { error: 'unknown agent' };
  hops = 0;
  if (handoff) prompt = handoffPrompt(handoff.from, agent, handoff.work, prompt);
  runAgent(agent, prompt, handoff ? { from: handoff.from, label: 'handoff' } : {});
  return { ok: true };
});

ipcMain.handle('stop', () => { if (task) task.stop = true; Object.values(running).forEach(c => c.kill()); });
ipcMain.handle('reset', (_e, agent) => { const k = `${store.current}:${agent}`; delete sessions[k]; delete turns[k]; });

// Task together: lead works, reviewer checks, repeat until APPROVED or out of rounds.
ipcMain.handle('task', async (_e, { text, lead, rounds = 3 }) => {
  if (task) return { error: 'A task is already running' };
  const reviewer = collab.OTHER[lead];
  task = { stop: false };
  emit({ task: 'start', text, lead });
  let feedback = '', result = 'stopped';
  try {
    for (let r = 0; r < rounds && !task.stop; r++) {
      const work = await runAgent(lead, collab.leadPrompt(text, r, feedback), { from: r ? reviewer : null, label: r ? 'review feedback' : 'task' });
      if (work.error || task.stop) { result = work.error || 'stopped'; break; }
      const review = await runAgent(reviewer, collab.reviewPrompt(text, work.text), { from: lead, label: 'review request' });
      if (review.error || task.stop) { result = review.error || 'stopped'; break; }
      if (collab.approved(review.text)) { result = 'approved'; break; }
      feedback = review.text;
      result = 'out of rounds';
    }
  } finally { task = null; emit({ task: 'end', result }); }
  return { result };
});

// ---- projects ----
const listProjects = () => ({ projects: store.projects, current: store.current });
ipcMain.handle('projects', listProjects);
ipcMain.handle('select-project', (_e, id) => { store.current = id; save(); return listProjects(); });
ipcMain.handle('add-local', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled || !r.filePaths[0]) return listProjects();
  store.current = P.addProject(store, { path: r.filePaths[0] }).id; save();
  return listProjects();
});
ipcMain.handle('remove-project', (_e, id) => {
  store.projects = store.projects.filter(p => p.id !== id);
  if (store.current === id) store.current = null;
  save(); return listProjects();
});

// Cloud project = a git repo (GitHub, GitLab, …) cloned into Duet's folder and synced with pull/push.
ipcMain.handle('add-cloud', async (_e, url) => {
  let name;
  try { name = P.repoName(url); } catch (e) { return { error: e.message }; }
  const dir = path.join(app.getPath('documents'), 'Duet', name);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    const r = await run('git', ['clone', url.trim(), dir], { timeout: 300000 });
    if (!r.ok) return { error: 'git clone failed: ' + r.err.split('\n').slice(-2).join(' ') };
  }
  const p = P.addProject(store, { name, path: dir, type: 'cloud', remote: url.trim() });
  p.type = 'cloud'; p.remote = url.trim();
  store.current = p.id; save();
  return listProjects();
});
ipcMain.handle('sync', async () => {
  const p = project();
  if (!p || p.type !== 'cloud') return { error: 'Not a cloud project' };
  const o = { cwd: p.path, timeout: 120000 };
  const pull = await run('git', ['pull', '--rebase', '--autostash'], o);
  if (!pull.ok) return { error: 'pull failed: ' + pull.err };
  await run('git', ['add', '-A'], o);
  const status = await run('git', ['status', '--porcelain'], o);
  if (status.out) await run('git', ['commit', '-m', 'Duet: work from Claude and ChatGPT'], o);
  const push = await run('git', ['push'], o);
  if (!push.ok) return { error: 'push failed: ' + push.err };
  return { ok: true, committed: !!status.out };
});

ipcMain.handle('import-projects', () => {
  let sqlite = null;
  try { sqlite = require('node:sqlite'); } catch {}
  const openDb = file => {
    if (!sqlite) throw new Error('no sqlite');
    const db = new sqlite.DatabaseSync(file, { readOnly: true });
    return { all: sql => { try { return db.prepare(sql).all(); } finally { db.close(); } } };
  };
  const found = [...P.importT3(HOME, openDb), ...P.importClaude(HOME), ...P.importCodex(HOME)];
  const before = store.projects.length;
  for (const f of found) { const p = P.addProject(store, f); if (f.name) p.name = p.name || f.name; }
  save();
  return { ...listProjects(), added: store.projects.length - before, found: found.length };
});

app.whenReady().then(create);
app.on('window-all-closed', () => app.quit());
