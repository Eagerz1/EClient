'use strict';
const handlers = [];
// Mock bridge so index.html can be previewed in a plain browser.
const mockStore = { projects: [{ id: '1', name: 'my-site', type: 'cloud', path: '~/Documents/Duet/my-site' }, { id: '2', name: 'api-server', type: 'local', path: '~/code/api-server' }], current: '1' };
let mockCfg = { primary: 'codex', models: { codex: 'gpt-6-luna', claude: 'opus' }, background: true };
const fire = ev => setTimeout(() => handlers.forEach(h => h(ev)), 0);
const api = window.duet || {
  status: async () => ({ claude: { installed: true }, codex: { installed: true, signedIn: true } }),
  login: async () => {}, stop: async () => {}, reset: async () => {}, setSkills: async () => {}, setAuto: async () => {},
  skills: async () => [{ id: 'claude:review', name: 'review', description: 'Careful code review', source: 'claude' }],
  projects: async () => mockStore, selectProject: async id => (mockStore.current = id, mockStore),
  addLocal: async () => mockStore, addCloud: async () => mockStore, removeProject: async () => mockStore,
  importProjects: async () => ({ ...mockStore, added: 0, found: 2 }), sync: async () => ({ ok: true }),
  send: async ({ agent, prompt }) => { fire({ agent, prompt, busy: true }); setTimeout(() => { fire({ agent, text: 'Sure. I will build the page and have Claude write the tests.\n\n@claude: write tests for src/debounce.js' }); fire({ agent, done: true }); fire({ agent: 'claude', prompt: 'write tests for src/debounce.js', from: 'codex', label: 'delegated', busy: true }); }, 300); return { ok: true }; },
  task: async () => ({}),
  config: async patch => (mockCfg = { ...mockCfg, ...(patch || {}) }),
  onEvent: fn => handlers.push(fn),
};

const OTHER = { claude: 'codex', codex: 'claude' };
const LABEL = { claude: 'Claude', codex: 'ChatGPT' };
const state = {
  claude: { busy: false, last: '' }, codex: { busy: false, last: '' },
  skills: [], enabled: new Set(JSON.parse(localStorage.getItem('skills') || '[]')),
  projects: [], current: null, taskRunning: false,
  config: { primary: 'codex', models: { claude: '', codex: '' }, background: true },
};
const $ = s => document.querySelector(s);
const main = () => state.config.primary;
const bg = () => OTHER[state.config.primary];

function toast(text) { const t = $('#toast'); t.textContent = text; t.classList.remove('hidden'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), 3500); }

function add(logSel, cls, text, { meta, agent, from } = {}) {
  const log = $(logSel);
  log.querySelector('.empty')?.remove();
  const div = document.createElement('div');
  div.className = 'msg ' + cls;
  if (from) div.dataset.from = from;
  if (agent) div.dataset.agent = agent;
  if (meta || agent) {
    const m = document.createElement('span'); m.className = 'meta';
    if (agent) m.append(Object.assign(document.createElement('span'), { className: 'who', textContent: LABEL[agent] + (state.config.models[agent] ? ' · ' + state.config.models[agent] : '') }));
    if (meta) m.append(meta);
    div.append(m);
  }
  div.append(document.createTextNode(text));
  log.append(div);
  log.scrollTop = log.scrollHeight;
}
const logFor = agent => agent === main() ? '#log' : '#bgLog';

function clearLogs() {
  $('#log').innerHTML = `<div class="empty">Chat with ${LABEL[main()]}. ${LABEL[bg()]} runs in the background and picks up work ${LABEL[main()]} hands it.</div>`;
  $('#bgLog').innerHTML = `<div class="empty">Nothing running in the background yet.</div>`;
}

function renderBusy() {
  const m = state[main()].busy, b = state[bg()].busy;
  $('#sendBtn').disabled = m;
  $('#mainStatus').textContent = m ? `${LABEL[main()]} is working…` : '';
  $('#bgStatus').textContent = b ? 'working…' : 'idle';
  $('#bgState').textContent = b ? '· working' : '';
  $('#bgBtn').classList.toggle('working', b);
  $('#stopAll').classList.toggle('hidden', !(m || b || state.taskRunning));
}

function renderConfig() {
  const c = state.config;
  $('#modelChip').textContent = `${LABEL[c.primary]} · ${c.models[c.primary] || 'default model'}`;
  $('#bgName').textContent = $('#bgTitle').textContent = LABEL[bg()];
  $('#input').placeholder = `Message ${LABEL[c.primary]}…`;
  $('#sendBg').textContent = `Send to ${LABEL[bg()]}`;
  $('#taskLead').value = c.primary;
  $('#bgBtn').classList.toggle('hidden', !c.background);
}

api.onEvent(ev => {
  if (ev.task === 'start') { state.taskRunning = true; $('#taskBar').innerHTML = ''; $('#taskBar').append(Object.assign(document.createElement('strong'), { textContent: 'Task: ' }), ev.text.slice(0, 140)); $('#taskBar').classList.remove('hidden'); renderBusy(); return; }
  if (ev.task === 'end') { state.taskRunning = false; $('#taskBar').classList.add('hidden'); renderBusy(); toast('Task finished: ' + ev.result); return; }
  const s = state[ev.agent];
  const where = logFor(ev.agent);
  if (ev.prompt !== undefined && ev.busy) {
    s.busy = true;
    if (ev.from) add(where, 'user relay', ev.prompt, { meta: `from ${LABEL[ev.from]}${ev.label ? ' · ' + ev.label : ''}`, from: ev.from });
    else if (ev.label) add(where, 'user', ev.prompt, { meta: ev.label });
    if (ev.agent === bg() && ev.from === main()) {
      add('#log', 'note', `Handed to ${LABEL[bg()]} in the background`, {});
      if (!localStorage.getItem('bgSeen')) { $('#bgPanel').classList.remove('hidden'); localStorage.setItem('bgSeen', '1'); }
    }
  }
  if (ev.text) { s.last = ev.text; add(where, '', ev.text, { agent: ev.agent }); }
  if (ev.done) { s.busy = false; if (ev.error) add(where, 'error', ev.error); }
  renderBusy();
});

async function send(agent, prompt, handoff) {
  if (state[agent].busy) return toast(`${LABEL[agent]} is still working`);
  if (!handoff) add(logFor(agent), 'user', prompt);
  const r = await api.send({ agent, prompt, handoff });
  if (r && r.error) add(logFor(agent), 'error', r.error);
}

clearLogs();
$('#composer').addEventListener('submit', e => {
  e.preventDefault();
  const text = $('#input').value.trim();
  if (!text) return;
  $('#input').value = '';
  send(main(), text);
});
$('#input').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#composer').requestSubmit(); } });

document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());

// Background panel
$('#bgBtn').onclick = () => $('#bgPanel').classList.toggle('hidden');
$('#bgClose').onclick = () => $('#bgPanel').classList.add('hidden');
$('#sendBg').onclick = () => {
  $('#handoffTitle').textContent = `Send to ${LABEL[bg()]} in the background`;
  $('#handoffWork').value = $('#input').value.trim() || state[main()].last;
  $('#handoffNote').value = '';
  $('#handoffDlg').showModal();
};
$('#doHandoff').onclick = () => {
  const work = $('#handoffWork').value.trim();
  if (!work) return;
  $('#handoffDlg').close();
  $('#input').value = '';
  $('#bgPanel').classList.remove('hidden');
  send(bg(), $('#handoffNote').value.trim(), { from: main(), work });
};

// Models
$('#modelChip').onclick = $('#settingsBtn').onclick = () => {
  const c = state.config;
  $('#primarySel').value = c.primary; $('#codexModel').value = c.models.codex; $('#claudeModel').value = c.models.claude;
  $('#bgEnabled').checked = c.background;
  $('#settingsDlg').showModal();
};
$('#saveSettings').onclick = async () => {
  const before = main();
  state.config = await api.config({ primary: $('#primarySel').value, background: $('#bgEnabled').checked,
    models: { codex: $('#codexModel').value.trim(), claude: $('#claudeModel').value.trim() } });
  localStorage.setItem('codexModels', JSON.stringify([...new Set([state.config.models.codex, ...JSON.parse(localStorage.getItem('codexModels') || '[]')].filter(Boolean))].slice(0, 8)));
  $('#settingsDlg').close();
  renderConfig(); renderCodexModels();
  if (before !== main()) clearLogs();
};
$('#loginCodex').onclick = () => api.login('codex');
$('#loginClaude').onclick = () => api.login('claude');
function renderCodexModels() {
  $('#codexModels').innerHTML = '';
  for (const m of JSON.parse(localStorage.getItem('codexModels') || '[]')) $('#codexModels').append(Object.assign(document.createElement('option'), { value: m }));
}

// Task together
$('#taskBtn').onclick = () => { if (!state.current) return toast('Pick or add a project first'); $('#taskDlg').showModal(); $('#taskText').focus(); };
$('#startTask').onclick = async () => {
  const text = $('#taskText').value.trim();
  if (!text) return;
  $('#taskDlg').close();
  $('#taskText').value = '';
  $('#bgPanel').classList.remove('hidden');
  const r = await api.task({ text, lead: $('#taskLead').value, rounds: +$('#taskRounds').value });
  if (r && r.error) toast(r.error);
};
$('#stopAll').onclick = () => api.stop();

// Projects
function renderProjects(data) {
  state.projects = data.projects; state.current = data.current;
  const list = $('#projectList');
  list.innerHTML = '';
  if (!state.projects.length) list.innerHTML = '<div class="side-empty">No projects yet. Add a folder, clone a repo, or import the ones you already use.</div>';
  for (const p of state.projects) {
    const row = document.createElement('div');
    row.className = 'project' + (p.id === state.current ? ' active' : '');
    row.title = p.path;
    const name = Object.assign(document.createElement('span'), { className: 'pname', textContent: p.name });
    const tag = Object.assign(document.createElement('span'), { className: 'tag', textContent: p.type === 'cloud' ? 'cloud' : 'local' });
    const x = Object.assign(document.createElement('button'), { className: 'x', textContent: '×', title: 'Remove from list (files are kept)' });
    x.onclick = async e => { e.stopPropagation(); renderProjects(await api.removeProject(p.id)); };
    row.onclick = async () => { renderProjects(await api.selectProject(p.id)); clearLogs(); loadSkills(); };
    row.append(name, tag, x);
    list.append(row);
  }
  const cur = state.projects.find(p => p.id === state.current);
  $('#projName').textContent = cur ? cur.name : 'No project (home folder)';
  $('#projType').textContent = cur ? cur.type : '';
  $('#projType').classList.toggle('hidden', !cur);
  $('#syncBtn').classList.toggle('hidden', !cur || cur.type !== 'cloud');
}
$('#addLocal').onclick = async () => renderProjects(await api.addLocal());
$('#addCloud').onclick = () => { $('#cloudErr').textContent = ''; $('#cloudDlg').showModal(); };
$('#doCloud').onclick = async () => {
  $('#doCloud').disabled = true; $('#cloudErr').textContent = 'Cloning…';
  const r = await api.addCloud($('#cloudUrl').value);
  $('#doCloud').disabled = false;
  if (r.error) { $('#cloudErr').textContent = r.error; return; }
  $('#cloudDlg').close(); renderProjects(r);
};
$('#importProjects').onclick = async () => {
  const r = await api.importProjects();
  renderProjects(r);
  toast(r.found ? `Found ${r.found} project folders, added ${r.added} new` : 'No T3 Code, Claude or ChatGPT projects found');
};
$('#syncBtn').onclick = async () => {
  $('#syncBtn').disabled = true; $('#syncBtn').textContent = 'Syncing…';
  const r = await api.sync();
  $('#syncBtn').disabled = false; $('#syncBtn').textContent = 'Sync';
  toast(r.error || (r.committed ? 'Committed and pushed' : 'Up to date'));
};

// Skills
function renderSkills() {
  const list = $('#skillList');
  list.innerHTML = '';
  if (!state.skills.length) list.innerHTML = '<div class="skill"><p>No skills found in ~/.claude/skills, ~/.codex/skills or ~/.codex/prompts.</p></div>';
  for (const s of state.skills) {
    const row = document.createElement('label');
    row.className = 'skill';
    const cb = Object.assign(document.createElement('input'), { type: 'checkbox', checked: state.enabled.has(s.id) });
    cb.style.width = 'auto';
    cb.onchange = () => { cb.checked ? state.enabled.add(s.id) : state.enabled.delete(s.id); syncSkills(); };
    const body = document.createElement('div');
    body.append(Object.assign(document.createElement('strong'), { textContent: s.name }),
      Object.assign(document.createElement('span'), { className: 'src', textContent: LABEL[s.source] }),
      Object.assign(document.createElement('p'), { textContent: s.description }));
    row.append(cb, body);
    list.append(row);
  }
}
function syncSkills() {
  localStorage.setItem('skills', JSON.stringify([...state.enabled]));
  api.setSkills([...state.enabled]);
  $('#skillCount').textContent = `${state.enabled.size}/${state.skills.length}`;
}
async function loadSkills() { state.skills = await api.skills(); renderSkills(); syncSkills(); }
$('#skillsBtn').onclick = () => $('#skillsDlg').showModal();
$('#reloadSkills').onclick = loadSkills;

async function refreshStatus() {
  const st = await api.status();
  const warn = [];
  if (!st.claude.installed) warn.push('Claude Code is not installed');
  if (!st.codex.installed) warn.push('Codex CLI is not installed');
  else if (!st.codex.signedIn) warn.push('ChatGPT is not signed in');
  if (warn.length && !refreshStatus.shown) { refreshStatus.shown = true; toast(warn.join(' · ') + '. See Models → sign in.'); }
}

(async () => { state.config = await api.config(); renderConfig(); renderCodexModels(); clearLogs(); renderBusy(); renderProjects(await api.projects()); refreshStatus(); loadSkills(); })();
window.addEventListener('focus', refreshStatus);
