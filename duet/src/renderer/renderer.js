'use strict';
// Falls back to a mock bridge so index.html can be previewed in a plain browser.
const api = window.duet || {
  status: async () => ({ claude: { installed: true, version: 'mock' }, codex: { installed: true, signedIn: false }, cwd: '~/project' }),
  login: async () => {}, pickFolder: async () => '~/project', stop: async () => {},
  skills: async () => [{ id: 'claude:review', name: 'review', description: 'Careful code review', source: 'claude' }],
  send: async ({ agent }) => { setTimeout(() => handlers.forEach(h => h({ agent, text: 'Mock reply.' })), 300); setTimeout(() => handlers.forEach(h => h({ agent, done: true })), 400); return { ok: true }; },
  onEvent: fn => handlers.push(fn),
};
var handlers = [];

const OTHER = { claude: 'codex', codex: 'claude' };
const LABEL = { claude: 'Claude', codex: 'ChatGPT' };
const state = {
  claude: { sessionId: null, busy: false, last: '' },
  codex: { sessionId: null, busy: false, last: '' },
  skills: [], enabled: new Set(JSON.parse(localStorage.getItem('skills') || '[]')),
  relay: false, relayHops: 0,
};
const $ = s => document.querySelector(s);
const pane = a => document.querySelector(`.pane[data-agent="${a}"]`);
const el = (a, sel) => pane(a).querySelector(sel);

function add(agent, cls, text, meta) {
  const log = el(agent, '[data-log]');
  log.querySelector('.empty')?.remove();
  const div = document.createElement('div');
  div.className = 'msg ' + cls;
  if (meta) { const m = document.createElement('span'); m.className = 'meta'; m.textContent = meta; div.append(m); }
  div.append(document.createTextNode(text));
  log.append(div);
  log.scrollTop = log.scrollHeight;
  return div;
}

function setBusy(agent, busy) {
  state[agent].busy = busy;
  el(agent, '[data-stop]').classList.toggle('hidden', !busy);
  el(agent, 'button[type=submit]').disabled = busy;
  el(agent, '[data-status]').textContent = busy ? 'working…' : el(agent, '[data-status]').dataset.idle || '';
}

async function send(agent, prompt, handoff) {
  if (state[agent].busy) return;
  add(agent, handoff ? 'user handoff' : 'user', handoff ? `${handoff.work}${prompt ? '\n\n' + prompt : ''}` : prompt, handoff ? `From ${LABEL[handoff.from]}` : null);
  setBusy(agent, true);
  const r = await api.send({ agent, prompt, sessionId: state[agent].sessionId, skillIds: [...state.enabled], handoff });
  if (r && r.error) { add(agent, 'error', r.error); setBusy(agent, false); }
}

api.onEvent(ev => {
  const s = state[ev.agent];
  if (ev.sessionId) s.sessionId = ev.sessionId;
  if (ev.text) { s.last = ev.text; add(ev.agent, '', ev.text); }
  if (ev.done && s.busy) {
    if (ev.error) add(ev.agent, 'error', ev.error);
    setBusy(ev.agent, false);
    if (state.relay && !ev.error && s.last && state.relayHops < 6) {
      state.relayHops++;
      send(OTHER[ev.agent], '', { from: ev.agent, work: s.last });
    }
  }
});

for (const agent of ['claude', 'codex']) {
  el(agent, '[data-log]').innerHTML = `<div class="empty">Ask ${LABEL[agent]} something, or hand it work from the other side.</div>`;
  const input = el(agent, '[data-input]');
  el(agent, '[data-form]').addEventListener('submit', e => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    state.relayHops = 0;
    send(agent, text);
  });
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); el(agent, '[data-form]').requestSubmit(); } });
  el(agent, '[data-stop]').onclick = () => api.stop(agent);
  el(agent, '[data-login]').onclick = () => api.login(agent);
  el(agent, '[data-new]').onclick = () => { state[agent].sessionId = null; state[agent].last = ''; el(agent, '[data-log]').innerHTML = ''; };
  el(agent, '[data-handoff]').onclick = () => openHandoff(agent);
}

let handoffFrom = null;
function openHandoff(from) {
  handoffFrom = from;
  $('#handoffTitle').textContent = `Send ${LABEL[from]}'s work to ${LABEL[OTHER[from]]}`;
  $('#handoffWork').value = state[from].last;
  $('#handoffNote').value = '';
  $('#handoffDlg').showModal();
}
$('#cancelHandoff').onclick = () => $('#handoffDlg').close();
$('#doHandoff').onclick = () => {
  const work = $('#handoffWork').value.trim();
  if (!work) return;
  $('#handoffDlg').close();
  state.relayHops = 0;
  send(OTHER[handoffFrom], $('#handoffNote').value.trim(), { from: handoffFrom, work });
};

$('#linkBtn').onclick = () => {
  state.relay = !state.relay;
  $('#linkBtn').textContent = 'Auto relay: ' + (state.relay ? 'on' : 'off');
  $('#linkBtn').classList.toggle('on', state.relay);
};

$('#folder').onclick = async () => { $('#folder').textContent = await api.pickFolder(); };

function renderSkills() {
  const list = $('#skillList');
  list.innerHTML = '';
  if (!state.skills.length) list.innerHTML = '<div class="skill"><p>No skills found in ~/.claude/skills, ~/.codex/skills or ~/.codex/prompts.</p></div>';
  for (const s of state.skills) {
    const row = document.createElement('label');
    row.className = 'skill';
    const cb = document.createElement('input');
    cb.type = 'checkbox'; cb.checked = state.enabled.has(s.id); cb.style.width = 'auto';
    cb.onchange = () => { cb.checked ? state.enabled.add(s.id) : state.enabled.delete(s.id); localStorage.setItem('skills', JSON.stringify([...state.enabled])); updateCount(); };
    const body = document.createElement('div');
    const title = document.createElement('strong'); title.textContent = s.name;
    const src = document.createElement('span'); src.className = 'src'; src.textContent = LABEL[s.source];
    const p = document.createElement('p'); p.textContent = s.description;
    body.append(title, src, p);
    row.append(cb, body);
    list.append(row);
  }
}
function updateCount() { $('#skillCount').textContent = `${state.enabled.size}/${state.skills.length}`; }
async function loadSkills() { state.skills = await api.skills(); renderSkills(); updateCount(); }
$('#skillsBtn').onclick = () => $('#skillsDlg').showModal();
$('#closeSkills').onclick = () => $('#skillsDlg').close();
$('#reloadSkills').onclick = loadSkills;

async function refreshStatus() {
  const st = await api.status();
  $('#folder').textContent = st.cwd;
  const label = { claude: st.claude.installed ? 'ready' : 'Claude Code not installed', codex: !st.codex.installed ? 'Codex CLI not installed' : st.codex.signedIn ? 'signed in' : 'not signed in' };
  for (const a of ['claude', 'codex']) {
    const s = el(a, '[data-status]');
    s.dataset.idle = label[a];
    if (!state[a].busy) s.textContent = label[a];
  }
}
refreshStatus(); loadSkills();
window.addEventListener('focus', refreshStatus);
