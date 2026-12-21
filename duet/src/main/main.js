'use strict';
const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const { spawn, execFile } = require('child_process');
const os = require('os');
const path = require('path');
const readline = require('readline');
const { AGENTS, buildArgs, parseLine, handoffPrompt } = require('../core/agents');
const { loadSkills, withSkills } = require('../core/skills');

let win;
let cwd = os.homedir();
const running = {}; // agent -> child process
const isWin = process.platform === 'win32';

function create() {
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 900, minHeight: 600,
    backgroundColor: '#0e0e10', titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  win.removeMenu();
  win.loadFile(path.join(__dirname, '../renderer/index.html'));
}

function check(bin, args) {
  return new Promise(res => execFile(bin, args, { shell: isWin, timeout: 8000 }, (err, out, errOut) =>
    res({ ok: !err, out: String(out || errOut || '').trim() })));
}

ipcMain.handle('status', async () => {
  const claude = await check('claude', ['--version']);
  const codex = await check('codex', ['--version']);
  const codexAuth = codex.ok ? await check('codex', ['login', 'status']) : { ok: false };
  return {
    claude: { installed: claude.ok, version: claude.out },
    codex: { installed: codex.ok, version: codex.out, signedIn: codexAuth.ok && !/not logged in/i.test(codexAuth.out) },
    cwd,
  };
});

// Opens a real terminal running the CLI's own sign-in, so credentials never pass through this app.
ipcMain.handle('login', (_e, agent) => {
  const { bin, loginArgs } = AGENTS[agent];
  const cmd = [bin, ...loginArgs].join(' ');
  if (isWin) spawn('cmd', ['/c', 'start', 'cmd', '/k', cmd], { detached: true, cwd });
  else if (process.platform === 'darwin') spawn('osascript', ['-e', `tell application "Terminal" to do script "${cmd}"`, '-e', 'tell application "Terminal" to activate']);
  else spawn('x-terminal-emulator', ['-e', `bash -lc '${cmd}; exec bash'`], { detached: true, cwd });
  return true;
});

ipcMain.handle('pick-folder', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
  if (!r.canceled && r.filePaths[0]) cwd = r.filePaths[0];
  return cwd;
});

ipcMain.handle('skills', () => loadSkills(os.homedir(), cwd));

ipcMain.handle('send', (_e, { agent, prompt, sessionId, skillIds = [], handoff }) => {
  if (!AGENTS[agent]) return { error: 'unknown agent' };
  if (running[agent]) return { error: 'busy' };
  if (handoff) prompt = handoffPrompt(handoff.from, agent, handoff.work, prompt);
  const chosen = loadSkills(os.homedir(), cwd).filter(s => skillIds.includes(s.id));
  prompt = withSkills(prompt, chosen);
  const child = spawn(AGENTS[agent].bin, buildArgs(agent, prompt, sessionId), { cwd, shell: isWin, env: process.env });
  running[agent] = child;
  const emit = msg => win && win.webContents.send('agent-event', { agent, ...msg });
  readline.createInterface({ input: child.stdout }).on('line', line => {
    const ev = parseLine(agent, line);
    if (ev) emit(ev);
  });
  let errText = '';
  child.stderr.on('data', d => { errText += d; });
  child.on('error', err => { emit({ done: true, error: err.code === 'ENOENT' ? `${AGENTS[agent].bin} is not installed` : err.message }); });
  child.on('close', code => {
    delete running[agent];
    emit({ done: true, exit: code, error: code ? errText.trim().split('\n').slice(-3).join('\n') || `exited ${code}` : undefined });
  });
  return { ok: true };
});

ipcMain.handle('stop', (_e, agent) => { if (running[agent]) running[agent].kill(); return true; });

app.whenReady().then(create);
app.on('window-all-closed', () => app.quit());
