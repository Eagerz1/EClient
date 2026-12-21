'use strict';
const handlers = [];
// Mock bridge so index.html can be previewed in a plain browser.
const mockStore = { projects: [{ id: '1', name: 'my-site', type: 'cloud', path: '~/Documents/Duet/my-site' }, { id: '2', name: 'api-server', type: 'local', path: '~/code/api-server' }], current: '1' };
const fire = ev => setTimeout(() => handlers.forEach(h => h(ev)), 0);
const api = window.duet || {
  status: async () => ({ claude: { installed: true }, codex: { installed: true, signedIn: true } }),
  login: async () => {}, stop: async () => {}, reset: async () => {}, setSkills: async () => {}, setAuto: async () => {},
  skills: async () => [{ id: 'claude:review', name: 'review', description: 'Careful code review', source: 'claude' }],
  projects: async () => mockStore, selectProject: async id => (mockStore.current = id, mockStore),
  addLocal: async () => mockStore, addCloud: async () => mockStore, removeProject: async () => mockStore,
  importProjects: async () => ({ ...mockStore, added: 0, found: 2 }), sync: async () => ({ ok: true }),
  send: async ({ agent, prompt }) => { fire({ agent, prompt, busy: true }); setTimeout(() => { fire({ agent, text: 'Done. @chatgpt: can you add tests for this?' }); fire({ agent, done: true }); }, 300); return { ok: true }; },
  task: async () => ({}),
  onEvent: fn => handlers.push(fn),
};

const OTHER = { claude: 'codex', codex: 'claude' };
const LABEL = { claude: 'Claude', codex: 'ChatGPT' };
const state = {
  claude: { busy: false, last: '' }, codex: { busy: false, last: '' },
  skills: [], enabled: new Set(JSON.parse(localStorage.getItem('skills') || '[]')),
  auto: localStorage.getItem('auto') !== 'off', projects: [], current: null, taskRunning: false,
};
const $ = s => document.querySelector(s);
const pane = a => document.querySelector(`.pane[data-agent="${a}"]`);
const el = (a, sel) => pane(a).querySelector(sel);

function toast(text) { const t = $('#toast'); t.textContent = text; t.classList.remove('hidden'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), 3500); }

function add(agent, cls, text, meta, from) {
  const log = el(agent, '[data-log]');
  log.querySelector('.empty')?.remove();
  const div = document.createElement('div');
  div.className = 'msg ' + cls;
  if (from) div.dataset.from = from;
  if (meta) { const m = document.createElement('span'); m.className = 'meta'; m.textContent = meta; div.append(m); }
  div.append(document.createTextNode(text));
  log.append(div);
  log.scrollTop = log.scrollHeight;
}

function clearLog(agent) { el(agent, '[data-log]').innerHTML = `<div class="empty">Ask ${LABEL[agent]} something, send it work from ${LABEL[OTHER[agent]]}, or start a task together.</div>`; }

function setBusy(agent, busy) {
  state[agent].busy = busy;
  el(agent, 'button[type=submit]').disabled = busy;
  el(agent, '[data-status]').textContent = busy ? 'working…' : el(agent, '[data-status]').dataset.idle || '';
  $('#stopAll').classList.toggle('hidden', !(state.claude.busy || state.codex.busy || state.taskRunning));
}

api.onEvent(ev => {
  if (ev.task === 'start') { state.taskRunning = true; $('#taskBar').innerHTML = ''; $('#taskBar').append(Object.assign(document.createElement('strong'), { textContent: 'Task: ' }), ev.text.slice(0, 140)); $('#taskBar').classList.remove('hidden'); return; }
  if (ev.task === 'end') { state.taskRunning = false; $('#taskBar').classList.add('hidden'); setBusy('claude', state.claude.busy); toast('Task finished: ' + ev.result); return; }
  const s = state[ev.agent];
  if (ev.prompt !== undefined && ev.busy) {
    if (ev.from) add(ev.agent, 'user relay', ev.prompt, `From ${LABEL[ev.from]}${ev.label ? ' · ' + ev.label : ''}`, ev.from);
    else if (ev.label) add(ev.agent, 'user', ev.prompt, ev.label);
    setBusy(ev.agent, true);
  }
  if (ev.text) { s.last = ev.text; add(ev.agent, '', ev.text); }
  if (ev.done) { if (ev.error) add(ev.agent, 'error', ev.error); setBusy(ev.agent, false); }
});

async function send(agent, prompt, handoff) {
  if (state[agent].busy) return;
  if (!handoff) add(agent, 'user', prompt);
  const r = await api.send({ agent, prompt, handoff });
  if (r && r.error) add(agent, 'error', r.error);
}

for (const agent of ['claude', 'codex']) {
  clearLog(agent);
  const input = el(agent, '[data-input]');
  el(agent, '[data-form]').addEventListener('submit', e => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    send(agent, text);
  });
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); el(agent, '[data-form]').requestSubmit(); } });
  el(agent, '[data-login]').onclick = () => api.login(agent);
  el(agent, '[data-new]').onclick = () => { api.reset(agent); state[agent].last = ''; clearLog(agent); };
  el(agent, '[data-handoff]').onclick = () => openHandoff(agent);
}

document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());

// Send work / prompts across
let handoffFrom = null;
function openHandoff(from) {
  handoffFrom = from;
  $('#handoffTitle').textContent = `Send to ${LABEL[OTHER[from]]}`;
  $('#handoffWork').value = state[from].last || el(from, '[data-input]').value;
  $('#handoffWork').placeholder = `A prompt, or ${LABEL[from]}'s work`;
  $('#handoffNote').value = '';
  $('#handoffDlg').showModal();
}
$('#doHandoff').onclick = () => {
  const work = $('#handoffWork').value.trim();
  if (!work) return;
  $('#handoffDlg').close();
  send(OTHER[handoffFrom], $('#handoffNote').value.trim(), { from: handoffFrom, work });
};

// Task together
$('#taskBtn').onclick = () => { if (!state.current) return toast('Pick or add a project first'); $('#taskDlg').showModal(); $('#taskText').focus(); };
$('#startTask').onclick = async () => {
  const text = $('#taskText').value.trim();
  if (!text) return;
  $('#taskDlg').close();
  $('#taskText').value = '';
  const r = await api.task({ text, lead: $('#taskLead').value, rounds: +$('#taskRounds').value });
  if (r && r.error) toast(r.error);
};
$('#stopAll').onclick = () => api.stop();

function renderAuto() { $('#autoBtn').textContent = 'Agent messages: ' + (state.auto ? 'on' : 'off'); $('#autoBtn').classList.toggle('on', state.auto); api.setAuto(state.auto); }
$('#autoBtn').onclick = () => { state.auto = !state.auto; localStorage.setItem('auto', state.auto ? 'on' : 'off'); renderAuto(); };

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
    row.onclick = async () => { renderProjects(await api.selectProject(p.id)); ['claude', 'codex'].forEach(clearLog); loadSkills(); };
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
  const label = { claude: st.claude.installed ? 'ready' : 'Claude Code not installed', codex: !st.codex.installed ? 'Codex CLI not installed' : st.codex.signedIn ? 'signed in' : 'not signed in' };
  for (const a of ['claude', 'codex']) {
    const s = el(a, '[data-status]');
    s.dataset.idle = label[a];
    if (!state[a].busy) s.textContent = label[a];
  }
}

(async () => { renderProjects(await api.projects()); renderAuto(); refreshStatus(); loadSkills(); })();
window.addEventListener('focus', refreshStatus);
