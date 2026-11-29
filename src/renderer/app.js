'use strict';
(async function () {
  // In a plain browser (no Electron) use a mock so the UI can be previewed.
  const api = window.eclient || mockApi();
  const $ = (id) => document.getElementById(id);
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let groups = [];
  let settings = await api.getSettings();
  let era = null;
  let selected = null;
  let busy = false;

  const ERA_BLURB = {
    legacy: 'Runs on Java 8.',
    modern: 'Java 8, 17 or 21 depending on the version.',
    next: 'Uses the Java version Mojang specifies.',
  };

  // ---- accounts (Home profile box) ----
  const accApi = api.accounts;
  let accState = { list: [], activeId: null, tokensSaved: true };
  const initials = (n) => (n || '?').slice(0, 2).toUpperCase();
  const activeAccount = () => accState.list.find((a) => a.id === accState.activeId) || null;
  function renderProfile() {
    const a = activeAccount();
    $('avatar').textContent = a ? initials(a.name) : '?';
    $('profile-name').textContent = a ? a.name : 'No account';
    $('profile-type').textContent = a ? (a.type === 'msa' ? 'Microsoft account' : 'Offline account') : 'Add one in Settings';
  }
  async function refreshAccounts(state) {
    accState = state || (await accApi.list());
    renderProfile();
    if (typeof renderAccountList === 'function') renderAccountList();
  }
  await refreshAccounts();
  $('profile').onclick = () => { showScreen('settings'); location.hash = '#set-accounts'; };
  const requireAccount = () => {
    if (activeAccount()) return true;
    toast('Add an account first.');
    showScreen('settings');
    return false;
  };

  // ---- memory ----
  const mem = $('memory');
  mem.max = Math.max(2048, Math.floor((settings.totalMemMb || 8192) * 0.75 / 512) * 512);
  mem.value = settings.memoryMb;
  const showMem = () => {
    $('memory-value').textContent = `${(mem.value / 1024).toFixed(1)} GB`;
    mem.style.setProperty('--fill', `${((mem.value - mem.min) / (mem.max - mem.min)) * 100}%`);
  };
  showMem();
  mem.addEventListener('input', showMem);
  mem.addEventListener('change', () => api.setSettings({ memoryMb: +mem.value }));

  // ---- versions ----
  // Update names for each version line (shown as the card title).
  const LINE_NAMES = {
    '1.7': 'The Update that Changed the World', '1.8': 'The Bountiful Update', '1.12': 'World of Color',
    '1.13': 'Update Aquatic', '1.14': 'Village & Pillage', '1.15': 'Buzzy Bees', '1.16': 'Nether Update',
    '1.17': 'Caves & Cliffs: Part I', '1.18': 'Caves & Cliffs: Part II', '1.19': 'The Wild Update',
    '1.20': 'Trails & Tales', '1.21': 'Tricky Trials',
  };
  let versionFilter = 'all';
  let versionQuery = '';
  let openLine = null;
  const groupOf = (id) => groups.find((g) => g.versions.some((v) => v.id === id));
  const lineKey = (id) => id.split('.').slice(0, 2).join('.');
  const year = (t) => (t ? new Date(t).getFullYear() : null);
  const fmtDate = (t) => (t ? new Date(t).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '');

  /** Group every family's versions into lines (1.20 → 1.20, 1.20.1 … 1.20.6). */
  function buildLines() {
    const lines = [];
    for (const g of groups) {
      const byKey = new Map();
      for (const v of g.versions) {
        const k = lineKey(v.id);
        if (!byKey.has(k)) byKey.set(k, { key: k, era: g.id, family: g.label, range: g.range, name: LINE_NAMES[k] || null, versions: [] });
        byKey.get(k).versions.push(v);
      }
      lines.push(...byKey.values());
    }
    for (const l of lines) {
      const years = l.versions.map((v) => year(v.releaseTime)).filter(Boolean);
      l.years = years.length ? [Math.min(...years), Math.max(...years)] : null;
      l.installed = l.versions.filter((v) => v.installed).length;
    }
    return lines;
  }

  function renderEraFilter() {
    const box = $('era-filter'); box.innerHTML = '';
    for (const f of [{ id: 'all', label: 'All' }, ...groups]) {
      const b = document.createElement('button');
      b.role = 'tab';
      b.setAttribute('aria-selected', String(f.id === versionFilter));
      b.innerHTML = f.id === 'all' ? 'All' : `${f.label}<span>${f.range}</span>`;
      b.onclick = () => { versionFilter = f.id; renderVersionPage(); };
      box.appendChild(b);
    }
  }

  function renderOverview() {
    renderEraFilter();
    const box = $('version-lines'); box.innerHTML = '';
    const q = versionQuery.toLowerCase();
    const selLine = selected && lineKey(selected);
    let lastEra = null;
    let grid = null;
    const lines = buildLines().filter((l) => (versionFilter === 'all' || l.era === versionFilter)
      && (!q || l.key.includes(q) || (l.name || '').toLowerCase().includes(q) || l.versions.some((v) => v.id.includes(q))));
    for (const l of lines) {
      if (l.era !== lastEra) {
        lastEra = l.era;
        const head = document.createElement('div');
        head.className = 'family-head';
        head.dataset.era = l.era;
        head.innerHTML = `<h3>${esc(l.family)}</h3><span>${esc(l.range)}</span>`;
        box.appendChild(head);
        grid = document.createElement('div');
        grid.className = 'line-grid';
        box.appendChild(grid);
      }
      const card = document.createElement('button');
      card.className = 'line-card';
      card.dataset.era = l.era;
      if (l.key === selLine) card.classList.add('current');
      const yr = l.years ? (l.years[0] === l.years[1] ? l.years[0] : `${l.years[0]}–${String(l.years[1]).slice(-2)}`) : '';
      card.innerHTML = `
        <span class="line-top">${yr ? `<span>${yr}</span>` : '<span></span>'}${l.key === selLine ? '<span class="mark-current">Current</span>' : ''}</span>
        <span class="line-num">${esc(l.key)}</span>
        <span class="line-name">${esc(l.name || `${l.family} release`)}</span>
        <span class="line-foot">
          <span>${l.versions.length} release${l.versions.length > 1 ? 's' : ''} · latest ${esc(l.versions[0].id)}</span>
          ${l.installed ? `<span class="inst">${l.installed} installed</span>` : ''}
        </span>`;
      card.onclick = () => openVersionLine(l.key);
      grid.appendChild(card);
    }
    if (!lines.length) box.innerHTML = '<div class="empty-state"><span>No versions match that search.</span></div>';
  }

  function renderDetail() {
    const l = buildLines().find((x) => x.key === openLine);
    if (!l) { openLine = null; return renderVersionPage(); }
    const hero = $('line-hero');
    hero.dataset.era = l.era;
    const yr = l.years ? (l.years[0] === l.years[1] ? l.years[0] : `${l.years[0]} – ${l.years[1]}`) : '';
    hero.innerHTML = `
      <div class="line-hero-num">${esc(l.key)}</div>
      <div class="line-hero-text">
        <p class="label">${esc(l.family)} · ${esc(l.range)}</p>
        <h2>${esc(l.name || `Minecraft ${l.key}`)}</h2>
        <p>${l.versions.length} release${l.versions.length > 1 ? 's' : ''}${yr ? ` · ${yr}` : ''}${l.installed ? ` · ${l.installed} installed` : ''}</p>
      </div>`;
    const list = $('sub-list'); list.innerHTML = '';
    list.dataset.era = l.era;
    l.versions.forEach((v, i) => {
      const row = document.createElement('div');
      row.className = 'sub-row';
      row.role = 'listitem';
      const isSel = v.id === selected;
      if (isSel) row.classList.add('selected');
      row.innerHTML = `
        <div class="sub-id"><b>${esc(v.id)}</b>${i === 0 ? '<span class="mark-latest">Latest</span>' : ''}</div>
        <div class="sub-date">${fmtDate(v.releaseTime)}</div>
        <div class="sub-status">${v.installed ? '<span class="status ok">Installed</span>' : '<span class="status">Not installed</span>'}</div>
        <div class="sub-actions">
          <button class="btn-ghost" data-act="select" ${isSel ? 'disabled' : ''}>${isSel ? 'Selected' : 'Select'}</button>
          <button class="btn" data-act="play">
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 2.8v10.4a.6.6 0 00.9.5l8.2-5.2a.6.6 0 000-1L5.4 2.3a.6.6 0 00-.9.5z" fill="currentColor"/></svg>
            Play</button>
        </div>`;
      row.querySelector('[data-act=select]').onclick = () => { selectVersion(v.id); renderDetail(); };
      row.querySelector('[data-act=play]').onclick = () => { selectVersion(v.id); showScreen('home'); if (!busy) $('play').click(); };
      list.appendChild(row);
    });
  }

  function renderVersionPage() {
    $('versions-overview').hidden = Boolean(openLine);
    $('versions-detail').hidden = !openLine;
    if (openLine) renderDetail(); else renderOverview();
  }

  function openVersionLine(key) {
    openLine = key;
    renderVersionPage();
    const page = $('view-versions');
    page.scrollTop = 0;
    $('versions-detail').classList.remove('enter'); void $('versions-detail').offsetWidth; $('versions-detail').classList.add('enter');
  }

  $('versions-back').onclick = () => { openLine = null; renderVersionPage(); };
  $('version-search').addEventListener('input', (e) => { versionQuery = e.target.value.trim(); renderVersionPage(); });
  $('current-version').onclick = () => { showScreen('versions'); if (selected) openVersionLine(lineKey(selected)); };

  function selectEra(id, keepVersion) {
    era = id;
    document.body.dataset.era = id;
    const g = groups.find((x) => x.id === id);
    $('era-range').textContent = g.range;
    if (!keepVersion) selected = g.versions[0] && g.versions[0].id;
    renderVersionPage(); renderSelected();
  }

  function selectVersion(id) {
    selected = id;
    api.setSettings({ lastVersion: id });
    const g = groupOf(id);
    if (g && g.id !== era) selectEra(g.id, true);
    else { renderVersionPage(); renderSelected(); }
  }

  function renderSelected() {
    const g = groups.find((x) => x.id === era);
    const v = g && g.versions.find((x) => x.id === selected);
    $('selected-version').textContent = selected || '—';
    $('selected-meta').textContent = v ? `${ERA_BLURB[era]} ${v.installed ? 'Installed.' : 'Downloads on first launch.'}` : '';
    $('cv-id').textContent = selected || '—';
    $('cv-family').textContent = g ? g.label : '';
    $('play').disabled = !v || busy;
  }

  try {
    groups = await api.listVersions();
  } catch (e) {
    toast(`Couldn't load versions: ${e.message}`);
    groups = [];
  }
  const last = settings.lastVersion && groups.find((g) => g.versions.some((v) => v.id === settings.lastVersion));
  if (last) { selected = settings.lastVersion; selectEra(last.id, true); }
  else if (groups.length) selectEra(groups.find((g) => g.id === 'modern') ? 'modern' : groups[0].id);

  // ---- launch ----
  const play = $('play');
  const setBusy = (b, label) => { busy = b; play.disabled = b; $('play-label').textContent = label || 'Play'; $('progress').hidden = !b; };

  play.onclick = async () => {
    if (!requireAccount()) return;
    await api.setSettings({ memoryMb: +mem.value });
    setBusy(true, 'Preparing…');
    try { await api.launch(selected); }
    catch (e) { setBusy(false); toast(cleanErr(e)); }
  };

  api.onProgress((p) => {
    $('progress-stage').textContent = p.stage;
    $('progress-count').textContent = p.total > 1 ? `${p.done} / ${p.total}` : '';
    $('progress-fill').style.width = `${p.total ? (p.done / p.total) * 100 : 0}%`;
  });
  api.onStarted(() => {
    setBusy(true, 'Running'); $('progress').hidden = true;
    for (const g of groups) for (const v of g.versions) if (v.id === selected) v.installed = true;
    renderVersionPage(); renderSelected();
  });
  api.onExit((code) => { setBusy(false); renderSelected(); if (code) toast(`Minecraft exited with code ${code}. Open Console for details.`); });

  const log = $('log');
  api.onLog((line) => {
    log.textContent += line + '\n';
    if (log.textContent.length > 200000) log.textContent = log.textContent.slice(-150000);
    log.scrollTop = log.scrollHeight;
  });

  // ---- top bar screens ----
  const SCREENS = ['home', 'modpacks', 'affiliates', 'store'];
  const backdropCache = {};
  function findBackdrop(screen) {
    if (screen in backdropCache) return Promise.resolve(backdropCache[screen]);
    const tryExt = (exts) => new Promise((resolve) => {
      if (!exts.length) return resolve(null);
      const src = `images/screens/${screen}.${exts[0]}`;
      const img = new Image();
      img.onload = () => resolve(src);
      img.onerror = () => tryExt(exts.slice(1)).then(resolve);
      img.src = src;
    });
    return tryExt(['jpg', 'png', 'webp', 'jpeg']).then(async (src) => {
      // Screens without their own image reuse the Home image.
      if (!src && screen !== 'home') src = await findBackdrop('home');
      return (backdropCache[screen] = src);
    });
  }

  async function showScreen(screen) {
    document.querySelectorAll('#tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.view === screen)));
    document.querySelectorAll('.view').forEach((v) => { v.hidden = v.dataset.view !== screen; });
    if (screen !== 'home') $('console').hidden = true;
    if (screen === 'modpacks' && !packState.loaded) loadPacks(true);
    const src = await findBackdrop(screen);
    const bd = $('backdrop');
    bd.classList.remove('on');
    if (src) { bd.style.backgroundImage = `url("${src}")`; requestAnimationFrame(() => bd.classList.add('on')); }
    document.body.classList.toggle('has-backdrop', Boolean(src));
  }
  document.querySelectorAll('#tabs button').forEach((b) => { b.onclick = () => showScreen(b.dataset.view); });

  function renderCards(id, items, { meta, action }) {
    const box = $(id); box.innerHTML = '';
    if (!items.length) {
      box.innerHTML = `<div class="empty-state"><span>Nothing here yet. Add entries to <code>${id}</code> in <code>src/renderer/content.js</code>.</span></div>`;
      return;
    }
    for (const it of items) {
      const card = document.createElement('article');
      card.className = 'card';
      card.innerHTML = `<div class="card-img"${it.image ? ` style="background-image:url('${esc(it.image)}')"` : ''}></div>
        <div class="card-body"><span class="card-meta">${esc(meta(it))}</span><h3>${esc(it.name)}</h3><p>${esc(it.description)}</p>
        ${it.url || it.version ? `<button class="btn">${esc(action(it))}</button>` : ''}</div>`;
      const btn = card.querySelector('.btn');
      if (btn) btn.onclick = () => { if (it.url) api.openExternal(it.url); };
      box.appendChild(card);
    }
  }
  const C = window.ECONTENT || {};
  renderCards('affiliates', C.affiliates || [], { meta: (a) => a.tag || 'Affiliate', action: () => 'Visit' });
  renderCards('store', C.store || [], { meta: (i) => i.price || '', action: () => 'Get it' });
  // ---- Modrinth modpacks ----
  const packState = { query: '', sort: 'downloads', offset: 0, total: 0, loading: false, loaded: false };
  const fmtNum = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n));
  const LOADER_NAMES = { fabric: 'Fabric', quilt: 'Quilt', forge: 'Forge', neoforge: 'NeoForge' };

  function packCard(p) {
    const card = document.createElement('article');
    card.className = 'card pack';
    const loaders = p.loaders.map((l) => `<span class="badge">${LOADER_NAMES[l] || esc(l)}</span>`).join('');
    card.innerHTML = `<div class="card-img"${p.image ? ` style="background-image:url('${esc(p.image)}')"` : ''}>
        ${p.icon ? `<img class="pack-icon" src="${esc(p.icon)}" alt="" loading="lazy">` : ''}</div>
      <div class="card-body">
        <h3>${esc(p.name)}</h3>
        <span class="card-meta">by ${esc(p.author)} · ${fmtNum(p.downloads)} downloads</span>
        <p>${esc(p.description)}</p>
        <div class="badges"><span class="badge">${esc(p.gameVersion)}</span>${loaders}</div>
        <div class="card-actions">
          ${p.installable ? '<button class="btn" data-act="play">Install &amp; play</button>' : ''}
          <button class="btn-ghost" data-act="view">${p.installable ? 'Details' : 'View on Modrinth'}</button>
        </div>
      </div>`;
    card.querySelector('[data-act=view]').onclick = () => api.openExternal(p.url);
    const playBtn = card.querySelector('[data-act=play]');
    if (playBtn) playBtn.onclick = () => playPack(p);
    return card;
  }

  async function loadPacks(reset) {
    if (packState.loading) return;
    packState.loading = true;
    const box = $('modpacks');
    if (reset) { packState.offset = 0; box.innerHTML = '<div class="empty-state"><span>Loading modpacks from Modrinth…</span></div>'; }
    try {
      const res = await api.searchModpacks({ query: packState.query, sort: packState.sort, offset: packState.offset, limit: 24 });
      if (reset) box.innerHTML = '';
      packState.total = res.total;
      packState.offset += 24;
      res.items.forEach((p) => box.appendChild(packCard(p)));
      if (reset && !box.children.length) box.innerHTML = '<div class="empty-state"><span>No packs for supported versions match that search.</span></div>';
      $('pack-more').hidden = packState.offset >= packState.total;
      packState.loaded = true;
    } catch (e) {
      if (reset) box.innerHTML = `<div class="empty-state"><span>Couldn't reach Modrinth: ${esc(cleanErr(e))}</span></div>`;
      else toast(`Couldn't load more: ${cleanErr(e)}`);
    } finally { packState.loading = false; }
  }

  async function playPack(p) {
    if (busy) return;
    if (!requireAccount()) return;
    showScreen('home');
    $('selected-version').textContent = p.name;
    $('selected-meta').textContent = `Modpack · Minecraft ${p.gameVersion} · ${p.loaders.map((l) => LOADER_NAMES[l] || l).join(', ')}`;
    setBusy(true, 'Preparing…');
    try { await api.playModpack(p.id); }
    catch (e) { setBusy(false); renderSelected(); toast(cleanErr(e)); }
  }

  let searchTimer;
  $('pack-search').addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { packState.query = e.target.value.trim(); loadPacks(true); }, 300);
  });
  $('pack-sort').addEventListener('change', (e) => { packState.sort = e.target.value; loadPacks(true); });
  $('pack-more').onclick = () => loadPacks(false);

  // ---- settings: accounts ----
  function renderAccountList() {
    const box = $('account-list'); box.innerHTML = '';
    if (!accState.list.length) box.innerHTML = '<div class="empty-row">No accounts yet.</div>';
    for (const a of accState.list) {
      const row = document.createElement('div');
      row.className = 'account-row' + (a.id === accState.activeId ? ' active' : '');
      row.innerHTML = `<div class="avatar small">${esc(initials(a.name))}</div>
        <div class="acc-info"><b>${esc(a.name)}</b><small>${a.type === 'msa' ? 'Microsoft account' : 'Offline account'}</small></div>
        ${a.id === accState.activeId ? '<span class="acc-active">In use</span>' : '<button class="btn-ghost" data-act="use">Use</button>'}
        <button class="btn-ghost danger" data-act="remove">Remove</button>`;
      const use = row.querySelector('[data-act=use]');
      if (use) use.onclick = async () => refreshAccounts(await accApi.setActive(a.id));
      row.querySelector('[data-act=remove]').onclick = async () => {
        if (!confirm(`Remove ${a.name} from this launcher?`)) return;
        refreshAccounts(await accApi.remove(a.id));
      };
      box.appendChild(row);
    }
    $('tokens-note').hidden = accState.tokensSaved !== false;
  }
  renderAccountList();

  $('add-offline-toggle').onclick = () => { $('add-offline-form').hidden = false; $('offline-name').focus(); };
  $('add-offline-cancel').onclick = () => { $('add-offline-form').hidden = true; };
  $('add-offline-form').onsubmit = async (e) => {
    e.preventDefault();
    const name = $('offline-name').value.trim();
    if (!/^[A-Za-z0-9_]{3,16}$/.test(name)) { $('offline-hint').classList.add('bad'); return; }
    try {
      await refreshAccounts(await accApi.addOffline(name));
      $('offline-name').value = ''; $('add-offline-form').hidden = true; $('offline-hint').classList.remove('bad');
    } catch (err) { toast(cleanErr(err)); }
  };

  let msaLink = null;
  const closeMsa = () => { $('msa-modal').hidden = true; };
  $('add-microsoft').onclick = async () => {
    $('msa-code').textContent = '········';
    $('msa-status').textContent = 'Requesting a code…';
    $('msa-modal').hidden = false;
    try {
      const r = await accApi.startMicrosoft();
      msaLink = r.verificationUri;
      $('msa-code').textContent = r.userCode;
      $('msa-status').textContent = 'Waiting for you to sign in…';
    } catch (err) { closeMsa(); toast(cleanErr(err)); }
  };
  $('msa-open').onclick = () => msaLink && accApi.openMicrosoftLink(msaLink);
  $('msa-copy').onclick = () => navigator.clipboard && navigator.clipboard.writeText($('msa-code').textContent);
  $('msa-cancel').onclick = () => { accApi.cancelMicrosoft(); closeMsa(); };
  accApi.onMicrosoftDone(({ state, account }) => { closeMsa(); refreshAccounts(state); toast(`Signed in as ${account.name}.`, 'ok'); });
  accApi.onMicrosoftError((msg) => { closeMsa(); toast(msg); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('msa-modal').hidden) $('msa-cancel').click(); });

  const clientIdInput = $('msa-client-id');
  clientIdInput.value = settings.msaClientId || '';
  clientIdInput.addEventListener('change', () => api.setSettings({ msaClientId: clientIdInput.value.trim() }));

  // ---- settings: game ----
  $('java-path').value = settings.javaPath || '';
  $('java-path').addEventListener('change', (e) => api.setSettings({ javaPath: e.target.value.trim() }));
  $('res-w').value = settings.width || '';
  $('res-h').value = settings.height || '';
  const saveRes = () => api.setSettings({ width: +$('res-w').value || null, height: +$('res-h').value || null });
  $('res-w').addEventListener('change', saveRes);
  $('res-h').addEventListener('change', saveRes);
  $('close-on-launch').checked = Boolean(settings.closeOnLaunch);
  $('close-on-launch').addEventListener('change', (e) => api.setSettings({ closeOnLaunch: e.target.checked }));

  // ---- settings: appearance ----
  const ACCENTS = [
    { id: 'auto', label: 'Version family' },
    { id: '#23845b', label: 'Green' }, { id: '#2f6fd6', label: 'Blue' }, { id: '#b5641d', label: 'Orange' },
    { id: '#c23b3b', label: 'Red' }, { id: '#7656c9', label: 'Purple' }, { id: '#5d6573', label: 'Grey' },
  ];
  let appearance = { layout: 'topbar', font: 'regular', accent: 'auto', ...(settings.appearance || {}) };
  const onAccent = (hex) => { // pick black or white text for contrast
    const n = parseInt(hex.slice(1), 16), lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
    return lum > 0.6 ? '#111111' : '#ffffff';
  };
  function applyAppearance() {
    document.body.dataset.layout = appearance.layout;
    document.body.dataset.font = appearance.font;
    const custom = appearance.accent && appearance.accent !== 'auto';
    document.body.style.setProperty('--accent', custom ? appearance.accent : '');
    document.body.style.setProperty('--on-accent', custom ? onAccent(appearance.accent) : '');
    if (!custom) { document.body.style.removeProperty('--accent'); document.body.style.removeProperty('--on-accent'); }
    for (const [id, key] of [['opt-layout', 'layout'], ['opt-font', 'font']]) {
      $(id).querySelectorAll('[role=radio]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.value === appearance[key])));
    }
    $('opt-accent').querySelectorAll('[role=radio]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.value === appearance.accent
      || (b.dataset.value === 'custom' && custom && !ACCENTS.some((a) => a.id === appearance.accent)))));
  }
  function setAppearance(patch) {
    appearance = { ...appearance, ...patch };
    applyAppearance();
    api.setSettings({ appearance: patch });
  }
  for (const [id, key] of [['opt-layout', 'layout'], ['opt-font', 'font']]) {
    $(id).querySelectorAll('[role=radio]').forEach((b) => { b.onclick = () => setAppearance({ [key]: b.dataset.value }); });
  }
  const sw = $('opt-accent');
  for (const a of ACCENTS) {
    const b = document.createElement('button');
    b.setAttribute('role', 'radio');
    b.dataset.value = a.id;
    b.className = 'swatch' + (a.id === 'auto' ? ' auto' : '');
    b.title = a.label;
    b.setAttribute('aria-label', a.label);
    if (a.id === 'auto') b.textContent = 'Version family'; else b.style.setProperty('--sw', a.id);
    b.onclick = () => setAppearance({ accent: a.id });
    sw.appendChild(b);
  }
  const customLabel = document.createElement('label');
  customLabel.className = 'swatch custom';
  customLabel.setAttribute('role', 'radio');
  customLabel.dataset.value = 'custom';
  customLabel.title = 'Custom colour';
  customLabel.innerHTML = '<input type="color" aria-label="Custom colour"><span>Custom</span>';
  customLabel.querySelector('input').addEventListener('change', (e) => setAppearance({ accent: e.target.value }));
  sw.appendChild(customLabel);
  applyAppearance();

  // ---- friends & chat panel ----
  const soc = api.social;
  let sState = null;
  let sStatus = { status: 'idle', error: null };
  let fpTab = 'friends';
  let openChat = null;
  const unread = {};
  const messages = {}; // chatId -> loaded messages
  const fmtTime = (t) => new Date(t).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  const chatTitle = (c) => c.name || (c.members.find((m) => sState && m.uuid !== sState.me.uuid) || {}).name || 'Chat';

  function setPanel(open) {
    $('friends-panel').hidden = !open;
    $('friends-btn').setAttribute('aria-expanded', String(open));
    document.body.classList.toggle('panel-open', open);
    if (open && openChat) { unread[openChat] = 0; renderCounts(); }
  }
  $('friends-btn').onclick = () => setPanel($('friends-panel').hidden);
  $('fp-close').onclick = () => setPanel(false);
  document.querySelectorAll('[data-fp]').forEach((b) => { b.onclick = () => { fpTab = b.dataset.fp; renderPanel(); }; });

  async function sreq(t, data) {
    try { return await soc.request(t, data); } catch (e) { toast(cleanErr(e)); throw e; }
  }

  function renderCounts() {
    const incoming = sState ? sState.incoming.length : 0;
    const chatUnread = Object.values(unread).reduce((a, b) => a + b, 0);
    const total = incoming + chatUnread;
    $('friends-count').hidden = !total; $('friends-count').textContent = total;
    $('chats-count').hidden = !chatUnread; $('chats-count').textContent = chatUnread;
  }

  function renderStatus() {
    const el = $('fp-status');
    const map = { online: '', connecting: 'Connecting to the friends server…', offline: sStatus.error || 'Offline. Retrying…', error: sStatus.error || 'Friends unavailable.', idle: 'Not connected.' };
    el.textContent = map[sStatus.status] || '';
    el.hidden = !el.textContent;
    el.classList.toggle('bad', sStatus.status === 'error');
    if (sStatus.status === 'error' || sStatus.status === 'offline') {
      const retry = document.createElement('button');
      retry.className = 'link'; retry.textContent = 'Retry';
      retry.onclick = () => soc.reconnect();
      el.append(' ', retry);
    }
  }

  function personRow(p, actions) {
    const row = document.createElement('div');
    row.className = 'fp-row';
    const sub = p.online === undefined ? '' : (p.online ? esc(p.status || 'Online') : 'Offline');
    row.innerHTML = `<div class="avatar small${p.online === false ? ' dim' : ''}">${esc(initials(p.name))}</div>
      <div class="fp-who"><b>${esc(p.name)}</b>${sub ? `<small class="${p.online ? 'on' : ''}">${sub}</small>` : ''}</div>
      <div class="fp-acts"></div>`;
    const acts = row.querySelector('.fp-acts');
    for (const [label, fn, cls] of actions) {
      const b = document.createElement('button');
      b.className = `btn-ghost small ${cls || ''}`; b.textContent = label; b.onclick = fn;
      acts.appendChild(b);
    }
    return row;
  }

  function renderFriends() {
    const req = $('fp-requests'); req.innerHTML = '';
    const list = $('fp-friend-list'); list.innerHTML = '';
    if (!sState) { list.innerHTML = '<p class="fp-empty">Connect to see your friends.</p>'; return; }
    if (sState.incoming.length) {
      req.insertAdjacentHTML('beforeend', '<h4 class="fp-label">Requests</h4>');
      for (const p of sState.incoming) req.appendChild(personRow(p, [['Accept', () => sreq('friend.accept', { uuid: p.uuid })], ['Decline', () => sreq('friend.decline', { uuid: p.uuid })]]));
    }
    if (sState.outgoing.length) {
      req.insertAdjacentHTML('beforeend', '<h4 class="fp-label">Sent</h4>');
      for (const p of sState.outgoing) req.appendChild(personRow({ ...p }, [['Cancel', () => sreq('friend.cancel', { uuid: p.uuid })]]));
    }
    if (!sState.friends.length) list.innerHTML = '<p class="fp-empty">No friends yet. Add someone by their Minecraft username.</p>';
    for (const f of sState.friends) {
      list.appendChild(personRow(f, [
        ['Message', async () => { const r = await sreq('chat.dm', { uuid: f.uuid }); fpTab = 'chats'; showChat(r.chatId); }],
        ['Remove', () => { if (confirm(`Remove ${f.name} from your friends?`)) sreq('friend.remove', { uuid: f.uuid }); }, 'danger'],
      ]));
    }
  }

  function friendPicker(box, exclude = []) {
    box.innerHTML = '';
    const friends = (sState ? sState.friends : []).filter((f) => !exclude.includes(f.uuid));
    if (!friends.length) { box.innerHTML = '<p class="fp-empty">No friends to add.</p>'; return; }
    for (const f of friends) {
      const l = document.createElement('label');
      l.className = 'fp-check';
      l.innerHTML = `<input type="checkbox" class="check" value="${esc(f.uuid)}"><span>${esc(f.name)}</span>`;
      box.appendChild(l);
    }
  }
  const picked = (box) => [...box.querySelectorAll('input:checked')].map((i) => i.value);

  function renderChatList() {
    const list = $('fp-chat-list'); list.innerHTML = '';
    if (!sState || !sState.chats.length) { list.innerHTML = '<p class="fp-empty">No chats yet. Message a friend or start a group.</p>'; return; }
    for (const c of sState.chats) {
      const b = document.createElement('button');
      b.className = 'fp-chat-item';
      const n = unread[c.id] || 0;
      b.innerHTML = `<div class="avatar small">${c.direct ? esc(initials(chatTitle(c))) : `${c.members.length}`}</div>
        <div class="fp-who"><b>${esc(chatTitle(c))}</b><small>${c.last ? `${esc(c.last.name)}: ${esc(c.last.text)}` : (c.direct ? 'Direct message' : `${c.members.length} people`)}</small></div>
        ${n ? `<b class="count">${n}</b>` : ''}`;
      b.onclick = () => showChat(c.id);
      list.appendChild(b);
    }
  }

  function renderMessages() {
    const box = $('fp-messages');
    const list = messages[openChat] || [];
    const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
    box.innerHTML = '';
    if (!list.length) box.innerHTML = '<p class="fp-empty">No messages yet.</p>';
    let prev = null;
    for (const m of list) {
      const mine = sState && m.from === sState.me.uuid;
      const el = document.createElement('div');
      el.className = 'fp-msg' + (mine ? ' mine' : '');
      const showName = !prev || prev.from !== m.from || m.at - prev.at > 5 * 60e3;
      el.innerHTML = `${showName ? `<div class="fp-msg-meta"><b>${esc(mine ? 'You' : m.name)}</b><span>${fmtTime(m.at)}</span></div>` : ''}<div class="fp-msg-text">${esc(m.text)}</div>`;
      box.appendChild(el);
      prev = m;
    }
    if (atBottom || !box.dataset.loaded) box.scrollTop = box.scrollHeight;
    box.dataset.loaded = '1';
  }

  async function showChat(id) {
    openChat = id; unread[id] = 0;
    $('fp-messages').dataset.loaded = '';
    renderPanel();
    if (!messages[id]) {
      try { messages[id] = (await soc.request('chat.history', { chatId: id })).messages; } catch { messages[id] = []; }
    }
    if (openChat === id) renderMessages();
    $('fp-text').focus();
  }

  function renderChat() {
    const c = sState && sState.chats.find((x) => x.id === openChat);
    if (!c) { openChat = null; return; }
    $('fp-chat-name').textContent = chatTitle(c);
    $('fp-chat-members').textContent = c.direct ? 'Direct message' : c.members.map((m) => m.name).join(', ');
    $('fp-chat-add').hidden = c.direct;
    renderMessages();
  }

  function renderPanel() {
    document.querySelectorAll('[data-fp]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.fp === fpTab)));
    $('fp-friends').hidden = fpTab !== 'friends';
    $('fp-chats').hidden = fpTab !== 'chats';
    $('fp-chat').hidden = !openChat;
    $('fp-chat-index').hidden = Boolean(openChat);
    renderStatus(); renderFriends(); renderChatList();
    if (openChat) renderChat();
    renderCounts();
  }

  $('fp-add').onsubmit = async (e) => {
    e.preventDefault();
    const name = $('fp-add-name').value.trim();
    if (!name) return;
    try { await sreq('friend.add', { name }); $('fp-add-name').value = ''; toast(`Friend request sent to ${name}.`, 'ok'); } catch { /* toasted */ }
  };
  $('fp-new-group').onclick = () => { $('fp-group-form').hidden = false; friendPicker($('fp-group-pick')); $('fp-group-name').focus(); };
  $('fp-group-cancel').onclick = () => { $('fp-group-form').hidden = true; };
  $('fp-group-form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const r = await sreq('chat.create', { name: $('fp-group-name').value, members: picked($('fp-group-pick')) });
      $('fp-group-form').hidden = true; $('fp-group-name').value = '';
      showChat(r.chatId);
    } catch { /* toasted */ }
  };
  $('fp-chat-back').onclick = () => { openChat = null; $('fp-chat-add-pick').hidden = true; renderPanel(); };
  $('fp-chat-leave').onclick = async () => {
    const c = sState.chats.find((x) => x.id === openChat);
    if (!c || !confirm(`Leave ${chatTitle(c)}?`)) return;
    await sreq('chat.leave', { chatId: c.id });
    openChat = null; renderPanel();
  };
  $('fp-chat-add').onclick = () => {
    const box = $('fp-chat-add-pick');
    if (!box.hidden) {
      const ids = picked(box);
      box.hidden = true; $('fp-chat-add').textContent = 'Add';
      ids.reduce((p, uuid) => p.then(() => sreq('chat.add', { chatId: openChat, uuid })), Promise.resolve()).catch(() => {});
      return;
    }
    const c = sState.chats.find((x) => x.id === openChat);
    friendPicker(box, c.members.map((m) => m.uuid));
    box.hidden = false; $('fp-chat-add').textContent = 'Done';
  };
  $('fp-compose').onsubmit = async (e) => {
    e.preventDefault();
    const text = $('fp-text').value.trim();
    if (!text || !openChat) return;
    $('fp-text').value = '';
    try { await sreq('chat.send', { chatId: openChat, text }); } catch { $('fp-text').value = text; }
  };

  soc.onStatus((st) => { sStatus = st; renderPanel(); });
  soc.onState((st) => { sState = st; renderPanel(); });
  soc.onMessage(({ chatId, msg }) => {
    if (messages[chatId]) messages[chatId].push(msg);
    const viewing = chatId === openChat && !$('friends-panel').hidden && fpTab === 'chats';
    if (!viewing && sState && msg.from !== sState.me.uuid) unread[chatId] = (unread[chatId] || 0) + 1;
    if (sState) { const c = sState.chats.find((x) => x.id === chatId); if (c) c.last = msg; }
    renderPanel();
  });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('friends-panel').hidden && $('msa-modal').hidden) setPanel(false); });
  { const g = await soc.get(); sStatus = { status: g.status, error: g.error }; sState = g.state; renderPanel(); }

  const socialInput = $('social-server');
  socialInput.value = settings.socialServer || '';
  socialInput.addEventListener('change', () => api.setSettings({ socialServer: socialInput.value.trim() }));

  showScreen('home');

  // ---- misc ----
  $('toggle-log').onclick = () => { $('console').hidden = !$('console').hidden; };
  $('open-folder').onclick = () => api.openFolder('instance');
  document.querySelectorAll('[data-win]').forEach((b) => { b.onclick = () => api.window(b.dataset.win); });

  function cleanErr(e) { return String(e && e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''); }
  let toastTimer;
  function toast(msg, kind) {
    const t = $('toast'); t.textContent = msg; t.hidden = false;
    t.classList.toggle('ok', kind === 'ok');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 6000);
  }

  function previewSocial() {
    // Preview-only sample data; the real app talks to the friends server.
    const me = { uuid: 'me', name: 'Steve_Builds', offline: true };
    const f = (uuid, name, online, status) => ({ uuid, name, online, status: online ? status : null });
    const state = {
      me,
      friends: [f('a', 'Preview_Alex', true, 'Playing 1.21.4'), f('b', 'Preview_Sam', true, 'Online'), f('c', 'Preview_Kai', false)],
      incoming: [{ uuid: 'd', name: 'Preview_Jo' }], outgoing: [],
      chats: [
        { id: 'g1', name: 'Build team', direct: false, members: [me, { uuid: 'a', name: 'Preview_Alex' }, { uuid: 'b', name: 'Preview_Sam' }],
          last: { from: 'a', name: 'Preview_Alex', text: 'Server is back up', at: Date.now() - 6e4 } },
        { id: 'd1', name: null, direct: true, members: [me, { uuid: 'b', name: 'Preview_Sam' }], last: null },
      ],
    };
    const hist = { g1: [
      { id: 1, from: 'b', name: 'Preview_Sam', text: 'Anyone on tonight?', at: Date.now() - 36e5 },
      { id: 2, from: 'me', name: 'Steve_Builds', text: 'Yes, after 8', at: Date.now() - 35e5 },
      { id: 3, from: 'a', name: 'Preview_Alex', text: 'Server is back up', at: Date.now() - 6e4 }] };
    return {
      get: async () => ({ status: 'online', error: null, state }),
      request: async (t, d) => {
        if (t === 'chat.history') return { messages: hist[d.chatId] || [] };
        if (t === 'chat.dm') return { chatId: 'd1' };
        throw new Error('Preview mode: start the app with "npm start" and a friends server to use this.');
      },
      reconnect: async () => {}, onStatus: () => () => {}, onState: () => () => {}, onMessage: () => () => {},
    };
  }

  function mockApi() {
    const mk = (ids) => ids.map((id, i) => ({ id, installed: i === 0 }));
    let s = { memoryMb: 4096, totalMemMb: 16384, lastVersion: null, appearance: { layout: 'topbar', font: 'regular', accent: 'auto' } };
    let acc = { list: [{ id: 'offline:steve_builds', type: 'offline', name: 'Steve_Builds' }], activeId: 'offline:steve_builds', tokensSaved: true };
    const accounts = {
      list: async () => acc,
      addOffline: async (name) => { const id = `offline:${name.toLowerCase()}`; acc = { ...acc, list: [...acc.list, { id, type: 'offline', name }], activeId: id }; return acc; },
      remove: async (id) => { const list = acc.list.filter((a) => a.id !== id); acc = { ...acc, list, activeId: acc.activeId === id ? (list[0] || {}).id || null : acc.activeId }; return acc; },
      setActive: async (id) => { acc = { ...acc, activeId: id }; return acc; },
      startMicrosoft: async () => ({ userCode: 'PREVIEW1', verificationUri: 'https://www.microsoft.com/link' }),
      cancelMicrosoft: async () => {}, openMicrosoftLink: async () => {},
      onMicrosoftDone: () => () => {}, onMicrosoftError: () => () => {},
    };
    const noop = () => () => {};
    return {
      listVersions: async () => {
        // Preview-only sample data (the real app reads Mojang's manifest).
        const v = (id, d, inst) => ({ id, releaseTime: d, installed: !!inst });
        return [
          { id: 'next', label: '26.x', range: '1.26.x / 26.x', versions: [v('26.1', '2026-03-24', 1)] },
          { id: 'modern', label: 'Modern', range: '1.12 – 1.21.x', versions: [
            v('1.21.10', '2025-10-07', 1), v('1.21.9', '2025-09-30'), v('1.21.8', '2025-07-17'), v('1.21.5', '2025-03-25'), v('1.21.4', '2024-12-03'), v('1.21.1', '2024-08-08'), v('1.21', '2024-06-13'),
            v('1.20.6', '2024-04-29'), v('1.20.4', '2023-12-07'), v('1.20.1', '2023-06-12', 1), v('1.20', '2023-06-07'),
            v('1.19.4', '2023-03-14'), v('1.19.2', '2022-08-05'), v('1.19', '2022-06-07'),
            v('1.18.2', '2022-02-28'), v('1.18', '2021-11-30'), v('1.17.1', '2021-07-06'), v('1.17', '2021-06-08'),
            v('1.16.5', '2021-01-15'), v('1.16.1', '2020-06-24'), v('1.15.2', '2020-01-17'), v('1.14.4', '2019-07-19'),
            v('1.13.2', '2018-10-22'), v('1.12.2', '2017-09-18'), v('1.12', '2017-06-07')] },
          { id: 'legacy', label: 'Legacy', range: '1.7 – 1.8.9', versions: [
            v('1.8.9', '2015-12-09', 1), v('1.8.8', '2015-07-28'), v('1.8', '2014-09-02'), v('1.7.10', '2014-06-26'), v('1.7.2', '2013-10-25')] },
        ];
      },
      accounts,
      social: previewSocial(),
      getSettings: async () => s,
      setSettings: async (p) => (s = { ...s, ...p }),
      launch: async () => { throw new Error('Preview mode: run the app with "npm start" to launch.'); },
      playModpack: async () => { throw new Error('Preview mode: run the app with "npm start" to install packs.'); },
      searchModpacks: async ({ offset = 0 }) => ({
        total: 30,
        items: Array.from({ length: offset ? 6 : 9 }, (_, i) => ({
          id: `p${offset + i}`, slug: `sample-${offset + i}`, name: `Sample Pack ${offset + i + 1}`, author: 'preview',
          description: 'Placeholder shown only in browser preview. The real app lists live packs from Modrinth.',
          downloads: 1200000 - (offset + i) * 97000, icon: null, image: null,
          gameVersion: ['1.21.1', '1.20.1', '1.12.2'][i % 3], loaders: [['fabric'], ['quilt'], ['forge']][i % 3],
          installable: true, url: 'https://modrinth.com/modpacks',
        })),
      }),
      openFolder: async () => {}, window: () => {}, openExternal: (u) => window.open(u, '_blank'),
      onProgress: noop, onLog: noop, onStarted: noop, onExit: noop,
    };
  }
})();
