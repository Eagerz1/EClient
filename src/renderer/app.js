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
  function renderEras() {
    const nav = $('eras'); nav.innerHTML = '';
    for (const g of groups) {
      const b = document.createElement('button');
      b.role = 'tab'; b.setAttribute('aria-selected', String(g.id === era));
      b.innerHTML = `<b>${g.label}</b><span>${g.range}</span>`;
      b.onclick = () => selectEra(g.id);
      nav.appendChild(b);
    }
  }

  function renderVersions() {
    const ul = $('versions'); ul.innerHTML = '';
    const g = groups.find((x) => x.id === era);
    if (!g || !g.versions.length) { ul.innerHTML = '<li class="empty">No releases yet</li>'; return; }
    for (const v of g.versions) {
      const li = document.createElement('li');
      li.tabIndex = 0; li.role = 'option';
      li.setAttribute('aria-selected', String(v.id === selected));
      li.innerHTML = `<span>${v.id}</span>${v.installed ? '<span class="tag">Installed</span>' : ''}`;
      li.onclick = () => selectVersion(v.id);
      li.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectVersion(v.id); } };
      ul.appendChild(li);
    }
  }

  function selectEra(id, keepVersion) {
    era = id;
    document.body.dataset.era = id;
    ambient.setEra(id);
    const g = groups.find((x) => x.id === id);
    $('era-range').textContent = g.range;
    if (!keepVersion) selected = g.versions[0] && g.versions[0].id;
    renderEras(); renderVersions(); renderSelected();
  }

  function selectVersion(id) {
    selected = id;
    api.setSettings({ lastVersion: id });
    renderVersions(); renderSelected();
  }

  function renderSelected() {
    const g = groups.find((x) => x.id === era);
    const v = g && g.versions.find((x) => x.id === selected);
    $('selected-version').textContent = selected || '—';
    $('selected-meta').textContent = v ? `${ERA_BLURB[era]} ${v.installed ? 'Installed.' : 'Downloads on first launch.'}` : '';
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
    catch (e) { setBusy(false); toast(e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); }
  };

  api.onProgress((p) => {
    $('progress-stage').textContent = p.stage;
    $('progress-count').textContent = p.total > 1 ? `${p.done} / ${p.total}` : '';
    $('progress-fill').style.width = `${p.total ? (p.done / p.total) * 100 : 0}%`;
  });
  api.onStarted(() => {
    setBusy(true, 'Running'); $('progress').hidden = true;
    for (const g of groups) for (const v of g.versions) if (v.id === selected) v.installed = true;
    renderVersions();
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
    return tryExt(['jpg', 'png', 'webp', 'jpeg']).then((src) => (backdropCache[screen] = src));
  }

  async function showScreen(screen) {
    document.querySelectorAll('#tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.view === screen)));
    moveIndicator();
    document.querySelectorAll('.view').forEach((v) => { v.hidden = v.dataset.view !== screen; });
    if (screen !== 'home') $('console').hidden = true;
    const src = await findBackdrop(screen);
    const bd = $('backdrop');
    bd.classList.remove('on');
    if (src) { bd.style.backgroundImage = `url("${src}")`; requestAnimationFrame(() => bd.classList.add('on')); }
    document.body.classList.toggle('has-backdrop', Boolean(src));
  }
  function moveIndicator() {
    const btn = document.querySelector('#tabs button[aria-selected="true"]');
    const ind = $('tab-indicator');
    if (!btn) return;
    ind.style.width = `${btn.offsetWidth}px`;
    ind.style.transform = `translateX(${btn.offsetLeft}px)`;
  }
  addEventListener('resize', moveIndicator);
  if (document.fonts) document.fonts.ready.then(moveIndicator);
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
      if (btn) btn.onclick = () => {
        if (id === 'modpacks' && it.version && !it.url) { // vanilla-version pack → jump to Home with it selected
          const g = groups.find((x) => x.versions.some((v) => v.id === it.version));
          if (g) { selected = it.version; selectEra(g.id, true); showScreen('home'); }
        } else if (it.url) api.openExternal(it.url);
      };
      box.appendChild(card);
    }
  }
  const C = window.ECONTENT || {};
  renderCards('modpacks', C.modpacks || [], { meta: (p) => [p.loader, p.version].filter(Boolean).join(' · '), action: (p) => (p.url ? 'View pack' : 'Play') });
  renderCards('affiliates', C.affiliates || [], { meta: (a) => a.tag || 'Affiliate', action: () => 'Visit' });
  renderCards('store', C.store || [], { meta: (i) => i.price || '', action: () => 'Get it' });
  showScreen('home');

  // ---- misc ----
  $('toggle-log').onclick = () => { $('console').hidden = !$('console').hidden; };
  $('open-folder').onclick = () => api.openFolder('instance');
  document.querySelectorAll('[data-win]').forEach((b) => { b.onclick = () => api.window(b.dataset.win); });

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
      openFolder: async () => {}, window: () => {}, openExternal: (u) => window.open(u, '_blank'),
      onProgress: noop, onLog: noop, onStarted: noop, onExit: noop,
    };
  }
})();
