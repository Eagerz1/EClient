'use strict';
(async function () {
  // In a plain browser (no Electron) use a mock so the UI can be previewed.
  const api = window.eclient || mockApi();
  const $ = (id) => document.getElementById(id);
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ambient = new EAmbient.Ambient($('ambient'));

  let groups = [];
  let settings = await api.getSettings();
  let era = null;
  let selected = null;
  let busy = false;

  const ERA_BLURB = {
    legacy: 'The classic PvP versions. Runs on Java 8.',
    modern: 'The long-supported modern line, 1.12 through 1.21.',
    next: 'The newest year-numbered releases.',
  };

  // ---- profile ----
  const nameInput = $('username');
  nameInput.value = settings.username;
  const refreshName = () => {
    const ok = /^[A-Za-z0-9_]{3,16}$/.test(nameInput.value);
    $('username-hint').textContent = ok ? 'Offline account' : '3–16 letters, numbers or _';
    $('username-hint').classList.toggle('bad', !ok);
    $('avatar').textContent = (nameInput.value || 'P').slice(0, 2).toUpperCase();
    return ok;
  };
  refreshName();
  nameInput.addEventListener('input', refreshName);
  nameInput.addEventListener('change', () => refreshName() && api.setSettings({ username: nameInput.value }));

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
        <span class="line-glow" aria-hidden="true"></span>
        <span class="line-top">${yr ? `<span>${yr}</span>` : '<span></span>'}${l.key === selLine ? '<span class="pill-current">Current</span>' : ''}</span>
        <span class="line-num">${esc(l.key)}</span>
        <span class="line-name">${esc(l.name || `${l.family} release`)}</span>
        <span class="line-foot">
          <span>${l.versions.length} release${l.versions.length > 1 ? 's' : ''} · latest ${esc(l.versions[0].id)}</span>
          ${l.installed ? `<span class="inst"><i class="dot"></i>${l.installed}</span>` : ''}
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
        <span class="chip">${esc(l.family)} · ${esc(l.range)}</span>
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
        <div class="sub-id"><b>${esc(v.id)}</b>${i === 0 ? '<span class="tag-latest">Latest</span>' : ''}</div>
        <div class="sub-date">${fmtDate(v.releaseTime)}</div>
        <div class="sub-status">${v.installed ? '<span class="status ok"><i class="dot"></i>Installed</span>' : '<span class="status">Not installed</span>'}</div>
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
    ambient.setEra(id);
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
    if (!refreshName()) { nameInput.focus(); return; }
    await api.setSettings({ username: nameInput.value, memoryMb: +mem.value });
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
    if (!refreshName()) { showScreen('home'); nameInput.focus(); return; }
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

  showScreen('home');

  // ---- misc ----
  $('toggle-log').onclick = () => { $('console').hidden = !$('console').hidden; };
  $('open-folder').onclick = () => api.openFolder('instance');
  document.querySelectorAll('[data-win]').forEach((b) => { b.onclick = () => api.window(b.dataset.win); });

  function cleanErr(e) { return String(e && e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''); }
  let toastTimer;
  function toast(msg) {
    const t = $('toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 6000);
  }

  function mockApi() {
    const mk = (ids) => ids.map((id, i) => ({ id, installed: i === 0 }));
    let s = { username: 'Steve_Builds', memoryMb: 4096, totalMemMb: 16384, lastVersion: null };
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
          installable: i % 3 !== 2, url: 'https://modrinth.com/modpacks',
        })),
      }),
      openFolder: async () => {}, window: () => {}, openExternal: (u) => window.open(u, '_blank'),
      onProgress: noop, onLog: noop, onStarted: noop, onExit: noop,
    };
  }
})();
