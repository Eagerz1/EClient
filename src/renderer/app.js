'use strict';
(async function () {
  // In a plain browser (no Electron) use a mock so the UI can be previewed.
  const api = window.eclient || mockApi();
  const $ = (id) => document.getElementById(id);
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
  let versionFilter = 'all';
  let versionQuery = '';
  const groupOf = (id) => groups.find((g) => g.versions.some((v) => v.id === id));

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

  function renderVersionPage() {
    renderEraFilter();
    const box = $('version-sections'); box.innerHTML = '';
    const q = versionQuery.toLowerCase();
    let shown = 0;
    for (const g of groups) {
      if (versionFilter !== 'all' && g.id !== versionFilter) continue;
      const list = g.versions.filter((v) => !q || v.id.toLowerCase().includes(q));
      if (!list.length) continue;
      shown += list.length;
      const sec = document.createElement('section');
      sec.className = 'version-section';
      sec.dataset.era = g.id;
      sec.innerHTML = `<header><h3>${g.label}</h3><span>${g.range}</span><span class="count">${list.length}</span></header><div class="version-grid"></div>`;
      const grid = sec.querySelector('.version-grid');
      for (const v of list) {
        const t = document.createElement('button');
        t.className = 'version-tile';
        t.setAttribute('aria-pressed', String(v.id === selected));
        t.innerHTML = `<b>${v.id}</b><span>${v.installed ? '<i class="dot"></i>Installed' : 'Not installed'}</span>`;
        t.onclick = () => { selectVersion(v.id); showScreen('home'); };
        grid.appendChild(t);
      }
      box.appendChild(sec);
    }
    if (!shown) box.innerHTML = '<div class="empty-state"><span>No versions match that search.</span></div>';
  }
  $('version-search').addEventListener('input', (e) => { versionQuery = e.target.value.trim(); renderVersionPage(); });
  $('current-version').onclick = () => showScreen('versions');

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

  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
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
      listVersions: async () => [
        { id: 'next', label: '26.x', range: '1.26.x / 26.x', versions: mk(['26.1']) },
        { id: 'modern', label: 'Modern', range: '1.12 – 1.21.x', versions: mk(['1.21.10', '1.21.4', '1.20.6', '1.20.1', '1.19.4', '1.18.2', '1.16.5', '1.12.2']) },
        { id: 'legacy', label: 'Legacy', range: '1.7 – 1.8.9', versions: mk(['1.8.9', '1.8.8', '1.7.10', '1.7.2']) },
      ],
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
