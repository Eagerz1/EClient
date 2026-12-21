'use strict';
const handlers = [];
// Mock bridge so index.html can be previewed in a plain browser.
const mockStore = { projects: [{ id: '1', name: 'my-site', type: 'cloud', path: '~/Documents/Duet/my-site' }, { id: '2', name: 'api-server', type: 'local', path: '~/code/api-server' }], current: '1' };
const mockPlugins = [['concise','Concise replies','Asks both models to answer briefly.',true],['route','Smart routing','Sends short, simple messages to a lighter model.',true],['trim','Trim handoffs','Caps what the models pass to each other.',true],['lean-bg','Lean background','Skills only go to the main model.',true],['fresh','Fresh context','Starts a new conversation after 15 turns.',false],['compact-paste','Compact pastes','Cleans pasted logs before sending.',true],['skip-junk','Skip junk files','Tells models not to read node_modules, lockfiles, builds.',true],['low-effort','Low effort for simple messages','Low reasoning effort for simple ChatGPT messages.',true],['budget','Daily budget','Switches to light models after a daily token budget.',false],['user:no-tests','No tests unless asked','Example user mod.',true]].map(([id,name,desc,on])=>({id,name,desc,on,user:id.startsWith('user:')}));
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
  usage: async () => ({ today: { codex: { turns: 6, input: 18400, cached: 52000, output: 3900, routed: 2 }, claude: { turns: 3, input: 9100, cached: 30500, output: 2200, routed: 0 } }, week: {} }),
  plugins: async () => mockPlugins.map(p => ({ ...p, on: (mockCfg.plugins || {})[p.id] ?? p.on })),
  reloadMods: async () => ({ errors: [] }),
  marketList: async () => ({ mods: [
    { id: 'diff-only', name: 'Diffs only', desc: 'When code changes, replies show a unified diff instead of whole files.', author: 'Duet', version: '1.0.0', saves: 'Output tokens', tags: ['coding', 'output'], installed: '1.0.0' },
    { id: 'grep-first', name: 'Search before reading', desc: 'Models search for what they need and read only those lines, not whole large files.', author: 'Duet', version: '1.0.0', saves: 'Input tokens', tags: ['reading'] },
    { id: 'short-handback', name: 'Short handbacks', desc: 'The background model reports back in 150 words or less.', author: 'Duet', version: '1.0.0', saves: 'Main-model input', tags: ['background'] },
    { id: 'word-cap', name: 'Word cap for questions', desc: 'Answers to plain questions stay under 120 words.', author: 'Duet', version: '1.0.0', saves: 'Output tokens', tags: ['questions'] }] }),
  marketSource: async () => ({ code: "module.exports = {\n  id: 'diff-only', name: 'Diffs only',\n  beforeSend(ctx) { return { ...ctx, prompt: ctx.prompt + '...' }; },\n};" }),
  marketInstall: async () => ({ ok: true }), marketUninstall: async () => ({ ok: true }), openMods: async () => {},
  config: async patch => (mockCfg = { ...mockCfg, ...(patch || {}), plugins: { ...(mockCfg.plugins || {}), ...((patch || {}).plugins || {}) } }),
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
  $('#modelChip').innerHTML = `<span class="dot ${c.primary}"></span>`;
  $('#modelChip').append(`${LABEL[c.primary]} ${modelName(c.primary)}`);
  $('#bgName').textContent = $('#bgTitle').textContent = LABEL[bg()];
  $('#input').placeholder = `Message ${LABEL[c.primary]}…`;
  $('#sendBg').textContent = `Send to ${LABEL[bg()]}`;
  $('#taskLead').value = c.primary;
  $('#bgBtn').classList.toggle('hidden', !c.background);
}

api.onEvent(ev => {
  if (ev.usage) { usage = ev.usage; renderUsage(); return; }
  if (ev.task === 'start') { state.taskRunning = true; $('#taskBar').innerHTML = ''; $('#taskBar').append(Object.assign(document.createElement('strong'), { textContent: 'Task: ' }), ev.text.slice(0, 140)); $('#taskBar').classList.remove('hidden'); renderBusy(); return; }
  if (ev.task === 'end') { state.taskRunning = false; $('#taskBar').classList.add('hidden'); renderBusy(); toast('Task finished: ' + ev.result); return; }
  const s = state[ev.agent];
  const where = logFor(ev.agent);
  if (ev.prompt !== undefined && ev.busy) {
    s.busy = true;
    const notes = [ev.overBudget ? `Daily budget reached, using ${ev.routed || 'short replies'}` : ev.routed && `Simple message, sent to ${ev.routed} to save usage`, ev.fresh && 'Started a fresh context to save usage', ...(ev.modErrors || []).map(e => 'Mod error: ' + e)].filter(Boolean);
    if (notes.length) add(where, 'note', notes.join(' · '));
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

// Model picker
const PRESETS = {
  claude: [
    { id: '', name: 'Default', desc: 'Whatever Claude Code is set to' },
    { id: 'opus', name: 'Opus', desc: 'Most capable, for hard problems' },
    { id: 'sonnet', name: 'Sonnet', desc: 'Fast and strong for everyday coding' },
    { id: 'haiku', name: 'Haiku', desc: 'Quickest, for small tasks' },
  ],
  codex: [{ id: '', name: 'Default', desc: 'Whatever Codex is set to' }],
};
const recent = p => JSON.parse(localStorage.getItem('recent:' + p) || (p === 'codex' ? localStorage.getItem('codexModels') : null) || '[]');
const setRecent = (p, list) => localStorage.setItem('recent:' + p, JSON.stringify(list.slice(0, 8)));
const modelsFor = p => {
  const list = [...PRESETS[p]];
  for (const m of recent(p)) if (!list.some(x => x.id === m)) list.push({ id: m, name: m, desc: 'Custom', custom: true });
  const cur = state.config.models[p];
  if (cur && !list.some(x => x.id === cur)) list.push({ id: cur, name: cur, desc: 'Custom', custom: true });
  return list;
};
const modelName = p => { const m = state.config.models[p]; return (PRESETS[p].find(x => x.id === m) || { name: m || 'Default' }).name; };
let pickerProvider = null;
let lastStatus = null;

async function saveConfig(patch) {
  const before = main();
  state.config = await api.config(patch);
  renderConfig();
  if (before !== main()) clearLogs();
}

function renderPicker() {
  const p = pickerProvider;
  document.querySelectorAll('.seg button').forEach(b => { b.classList.toggle('on', b.dataset.provider === p); b.setAttribute('aria-selected', b.dataset.provider === p); });
  const list = $('#modelList');
  list.innerHTML = '';
  const active = p === main() ? state.config.models[p] : null;
  for (const m of modelsFor(p)) {
    const row = Object.assign(document.createElement('button'), { className: 'model' + (m.id === active ? ' on' : ''), type: 'button' });
    row.setAttribute('role', 'option');
    row.innerHTML = '<span class="check">✓</span><span class="mtext"><span class="mname"></span><span class="mdesc"></span></span>';
    row.querySelector('.mname').textContent = m.name;
    row.querySelector('.mdesc').textContent = m.desc;
    if (m.custom) {
      const rm = Object.assign(document.createElement('span'), { className: 'rm', textContent: '×', title: 'Remove' });
      rm.onclick = e => { e.stopPropagation(); setRecent(p, recent(p).filter(x => x !== m.id)); renderPicker(); };
      row.append(rm);
    }
    row.onclick = async () => { await saveConfig({ primary: p, models: { [p]: m.id } }); closePicker(); };
    list.append(row);
  }
  const other = OTHER[p];
  const bgRow = $('#bgRow');
  bgRow.innerHTML = '';
  bgRow.classList.toggle('off', !state.config.background);
  bgRow.append(Object.assign(document.createElement('span'), { className: 'dot ' + other }), Object.assign(document.createElement('span'), { textContent: LABEL[other] }));
  const sel = document.createElement('select');
  for (const m of modelsFor(other)) sel.append(Object.assign(document.createElement('option'), { value: m.id, textContent: m.name, selected: m.id === state.config.models[other] }));
  sel.onchange = () => saveConfig({ models: { [other]: sel.value } });
  bgRow.append(sel);
  $('#bgEnabled').checked = state.config.background;
  $('#customModel').placeholder = `Other ${LABEL[p]} model, e.g. ${p === 'codex' ? 'gpt-6-luna' : 'claude-opus-5-5'}`;
  const st = lastStatus && lastStatus[p];
  $('#acctState').textContent = !st ? '' : !st.installed ? `${p === 'codex' ? 'Codex CLI' : 'Claude Code'} not installed` : p === 'codex' ? (st.signedIn ? 'Signed in to ChatGPT' : 'Not signed in') : 'Claude Code ready';
  $('#loginMain').textContent = `Sign in to ${LABEL[p]}`;
}

function openPicker(anchor) {
  pickerProvider = main();
  renderPicker();
  const pk = $('#picker');
  pk.classList.remove('hidden');
  const r = anchor.getBoundingClientRect();
  const top = r.top > pk.offsetHeight + 12 ? r.top - pk.offsetHeight - 8 : r.bottom + 8;
  pk.style.top = top + 'px';
  pk.style.left = Math.min(r.left, innerWidth - pk.offsetWidth - 12) + 'px';
  (pk.querySelector('.model.on') || pk.querySelector('.model')).focus();
}
function closePicker() { $('#picker').classList.add('hidden'); }
$('#modelChip').onclick = e => { e.stopPropagation(); $('#picker').classList.contains('hidden') ? openPicker($('#modelChip')) : closePicker(); };
document.addEventListener('mousedown', e => { if (!$('#picker').contains(e.target) && e.target !== $('#modelChip')) closePicker(); });
document.addEventListener('keydown', e => {
  if ($('#picker').classList.contains('hidden')) return;
  if (e.key === 'Escape') return closePicker();
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    const rows = [...document.querySelectorAll('#modelList .model')];
    const i = rows.indexOf(document.activeElement);
    rows[(i + (e.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length]?.focus();
    e.preventDefault();
  }
});
document.querySelectorAll('.seg button').forEach(b => b.onclick = () => { pickerProvider = b.dataset.provider; renderPicker(); });
$('#customForm').onsubmit = async e => {
  e.preventDefault();
  const id = $('#customModel').value.trim();
  if (!id) return;
  const p = pickerProvider;
  setRecent(p, [id, ...recent(p).filter(x => x !== id)]);
  $('#customModel').value = '';
  await saveConfig({ primary: p, models: { [p]: id } });
  closePicker();
};
$('#bgEnabled').onchange = async () => { await saveConfig({ background: $('#bgEnabled').checked }); renderPicker(); };
$('#loginMain').onclick = () => api.login(pickerProvider);

// Plugins & usage
const fmt = n => n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'k' : String(Math.round(n));
let usage = { today: {}, week: {} };
function renderUsage() {
  const t = usage.today, total = ['claude', 'codex'].reduce((n, a) => n + (t[a] ? t[a].input + t[a].output : 0), 0);
  $('#usageBtn').textContent = `${fmt(total)} tokens today`;
  const tbl = $('#usageTable');
  tbl.innerHTML = '<div class="u-head"><span></span><span>Turns</span><span>New in</span><span>Cached</span><span>Out</span><span>Routed</span></div>';
  for (const [label, d] of [['Today', usage.today], ['7 days', usage.week]]) for (const a of ['codex', 'claude']) {
    const u = d[a] || { turns: 0, input: 0, cached: 0, output: 0, routed: 0, cost: 0 };
    const row = document.createElement('div'); row.className = 'u-row';
    const name = document.createElement('span'); name.innerHTML = `<span class="dot ${a}"></span> `; name.append(`${LABEL[a]} · ${label}`);
    row.append(name, ...[u.turns, fmt(u.input), fmt(u.cached), fmt(u.output), u.routed].map(v => Object.assign(document.createElement('span'), { textContent: v })));
    tbl.append(row);
  }
}
async function renderPlugins() {
  const ps = await api.plugins();
  $('#pluginList').innerHTML = ''; $('#userModList').innerHTML = '';
  if (!ps.some(p => p.user)) $('#userModList').innerHTML = '<div class="plugin"><div><p>No mods installed yet.</p></div></div>';
  $('#pluginCount').textContent = `${ps.filter(p => p.on).length}/${ps.length}`;
  for (const p of ps) {
    const row = document.createElement('div'); row.className = 'plugin';
    const text = document.createElement('div');
    text.append(Object.assign(document.createElement('strong'), { textContent: p.name }), Object.assign(document.createElement('p'), { textContent: p.desc }));
    const sw = document.createElement('label'); sw.className = 'switch';
    const cb = Object.assign(document.createElement('input'), { type: 'checkbox', checked: p.on });
    cb.onchange = async () => { state.config = await api.config({ plugins: { [p.id]: cb.checked } }); renderPlugins(); };
    sw.append(cb, document.createElement('span'));
    row.append(text, sw);
    $(p.user ? '#userModList' : '#pluginList').append(row);
  }
}
$('#openMods').onclick = () => api.openMods();
$('#reloadMods').onclick = async () => { const r = await api.reloadMods(); $('#modErrors').textContent = r.errors.length ? 'Could not load: ' + r.errors.join(' · ') : ''; renderPlugins(); toast('Mods reloaded'); };
$('#pluginsBtn').onclick = $('#usageBtn').onclick = async () => {
  $('#lightClaude').value = (state.config.lightModels || {}).claude || '';
  $('#lightCodex').value = (state.config.lightModels || {}).codex || '';
  usage = await api.usage(); renderUsage(); await renderPlugins();
  $('#pluginsDlg').showModal();
};
for (const [id, a] of [['#lightClaude', 'claude'], ['#lightCodex', 'codex']]) $(id).onchange = async () => { state.config = await api.config({ lightModels: { [a]: $(id).value.trim() } }); };

// Marketplace
let marketMods = [];
document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => {
  document.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('on', x === b));
  $('#tabInstalled').classList.toggle('hidden', b.dataset.tab !== 'installed');
  $('#tabMarket').classList.toggle('hidden', b.dataset.tab !== 'market');
  if (b.dataset.tab === 'market') loadMarket(); else renderPlugins();
});
async function loadMarket() {
  $('#marketList').innerHTML = '<div class="plugin"><div><p>Loading…</p></div></div>';
  const r = await api.marketList();
  if (r.error) { $('#marketList').innerHTML = ''; $('#marketList').append(Object.assign(document.createElement('div'), { className: 'plugin err', textContent: 'Could not load the marketplace: ' + r.error })); return; }
  marketMods = r.mods; renderMarket();
}
function renderMarket() {
  const q = $('#marketSearch').value.trim().toLowerCase();
  const list = $('#marketList'); list.innerHTML = '';
  const shown = marketMods.filter(m => !q || (m.name + m.desc + m.tags.join(' ')).toLowerCase().includes(q));
  if (!shown.length) list.innerHTML = '<div class="plugin"><div><p>No mods match.</p></div></div>';
  for (const m of shown) {
    const card = document.createElement('div'); card.className = 'mcard';
    const head = document.createElement('div'); head.className = 'mhead';
    head.append(Object.assign(document.createElement('strong'), { textContent: m.name }), Object.assign(document.createElement('span'), { className: 'muted', textContent: `v${m.version} · ${m.author}` }));
    const desc = Object.assign(document.createElement('p'), { textContent: m.desc });
    const meta = document.createElement('div'); meta.className = 'mmeta';
    if (m.saves) meta.append(Object.assign(document.createElement('span'), { className: 'tag save', textContent: 'Saves ' + m.saves.toLowerCase() }));
    for (const t of m.tags) meta.append(Object.assign(document.createElement('span'), { className: 'tag', textContent: t }));
    const actions = document.createElement('div'); actions.className = 'mactions';
    const view = Object.assign(document.createElement('button'), { className: 'ghost small', textContent: 'View code' });
    view.onclick = () => showCode(m);
    const main = Object.assign(document.createElement('button'), { className: m.installed && !m.update ? 'ghost small' : 'primary small',
      textContent: m.update ? 'Update' : m.installed ? 'Remove' : 'Install' });
    main.onclick = async () => {
      main.disabled = true;
      const r = m.installed && !m.update ? await api.marketUninstall(m.id) : await api.marketInstall(m.id);
      if (r.error) toast(r.error); else toast(`${m.name} ${m.installed && !m.update ? 'removed' : 'installed'}`);
      await loadMarket(); renderPlugins();
    };
    actions.append(view, main);
    card.append(head, desc, meta, actions);
    list.append(card);
  }
}
$('#marketSearch').oninput = renderMarket;
let codeMod = null;
async function showCode(m) {
  codeMod = m;
  $('#codeTitle').textContent = m.name;
  $('#codeView').textContent = 'Loading…';
  $('#codeInstall').classList.toggle('hidden', !!m.installed && !m.update);
  $('#codeDlg').showModal();
  const r = await api.marketSource(m.id);
  $('#codeView').textContent = r.error || r.code;
}
$('#codeInstall').onclick = async () => {
  const r = await api.marketInstall(codeMod.id);
  toast(r.error || `${codeMod.name} installed`);
  $('#codeDlg').close(); loadMarket(); renderPlugins();
};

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
  lastStatus = st;
  const warn = [];
  if (!st.claude.installed) warn.push('Claude Code is not installed');
  if (!st.codex.installed) warn.push('Codex CLI is not installed');
  else if (!st.codex.signedIn) warn.push('ChatGPT is not signed in');
  if (warn.length && !refreshStatus.shown) { refreshStatus.shown = true; toast(warn.join(' · ') + '. Open the model picker to sign in.'); }
}

(async () => { state.config = await api.config(); renderConfig(); clearLogs(); renderBusy(); renderProjects(await api.projects()); refreshStatus(); loadSkills(); usage = await api.usage(); renderUsage(); renderPlugins(); })();
window.addEventListener('focus', refreshStatus);
