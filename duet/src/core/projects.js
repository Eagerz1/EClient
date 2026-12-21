'use strict';
// Project list (local folders or "cloud" git repos) and importers from T3 Code, Claude Code and Codex.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const id = () => crypto.randomBytes(6).toString('hex');

function loadStore(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return { projects: [], current: null }; }
}
function saveStore(file, store) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(store, null, 2));
}

function addProject(store, p) {
  const norm = x => path.resolve(x).toLowerCase();
  const existing = store.projects.find(q => p.path && norm(q.path) === norm(p.path));
  if (existing) return existing;
  const proj = { id: id(), name: p.name || path.basename(p.path), type: p.type || 'local', path: p.path, remote: p.remote || null, source: p.source || 'manual' };
  store.projects.push(proj);
  return proj;
}

// "https://github.com/me/app.git" or "git@github.com:me/app.git" -> "app"
function repoName(url) {
  const m = /([^/:]+?)(\.git)?\/?$/.exec(url.trim());
  if (!m || !/^(https:\/\/|git@|ssh:\/\/)/.test(url.trim())) throw new Error('Enter a git URL (https://… or git@…)');
  return m[1];
}

const exists = p => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const firstLine = file => { const fd = fs.openSync(file, 'r'); const buf = Buffer.alloc(65536); const n = fs.readSync(fd, buf, 0, buf.length, 0); fs.closeSync(fd); return buf.toString('utf8', 0, n).split('\n')[0]; };

function importClaude(home) {
  const found = new Set();
  try { Object.keys(JSON.parse(fs.readFileSync(path.join(home, '.claude.json'), 'utf8')).projects || {}).forEach(p => found.add(p)); } catch {}
  const dir = path.join(home, '.claude', 'projects');
  if (exists(dir)) for (const d of fs.readdirSync(dir)) {
    const sub = path.join(dir, d);
    if (!exists(sub)) continue;
    for (const f of fs.readdirSync(sub).filter(f => f.endsWith('.jsonl')).slice(0, 3)) {
      for (const line of fs.readFileSync(path.join(sub, f), 'utf8').split('\n').slice(0, 20)) {
        try { const ev = JSON.parse(line); if (ev.cwd) { found.add(ev.cwd); break; } } catch {}
      }
    }
  }
  return [...found].filter(exists).map(p => ({ path: p, source: 'Claude' }));
}

function importCodex(home) {
  const found = new Set();
  const walk = (dir, depth) => {
    if (!exists(dir)) return;
    for (const f of fs.readdirSync(dir)) {
      const full = path.join(dir, f);
      if (depth < 3 && exists(full)) walk(full, depth + 1);
      else if (f.endsWith('.jsonl')) {
        try { const ev = JSON.parse(firstLine(full)); const cwd = (ev.payload && ev.payload.cwd) || ev.cwd; if (cwd) found.add(cwd); } catch {}
      }
    }
  };
  walk(path.join(home, '.codex', 'sessions'), 0);
  return [...found].filter(exists).map(p => ({ path: p, source: 'ChatGPT' }));
}

// openDb(file) -> { all(sql) } ; injected so this stays testable and Electron-free.
function importT3(home, openDb) {
  const out = [];
  for (const sub of ['userdata', 'dev', '']) {
    const file = path.join(home, '.t3', sub, 'state.sqlite');
    if (!fs.existsSync(file)) continue;
    try {
      const db = openDb(file);
      for (const r of db.all('SELECT title, workspace_root FROM projection_projects WHERE deleted_at IS NULL')) {
        if (exists(r.workspace_root)) out.push({ name: r.title, path: r.workspace_root, source: 'T3 Code' });
      }
    } catch {}
  }
  return out;
}

module.exports = { loadStore, saveStore, addProject, repoName, importClaude, importCodex, importT3 };
