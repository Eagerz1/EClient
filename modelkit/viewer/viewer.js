/* Live viewer: replays agent scripts op by op and moves each agent's cursor to what it touched. */
(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const view = $('#view'), tex = $('#tex'), hl = $('#hl'), logEl = $('#log');
  let model = ModelKit.createModel(), agents = {}, queue = [], cam = { yaw: 35, pitch: 22, zoom: 1 }, dirty = true, texScale = 4;
  const vctx = view.getContext('2d'), tctx = tex.getContext('2d');

  // ---- rendering (only when something changed) ----
  function frame() {
    if (dirty) {
      dirty = false;
      const r = view.getBoundingClientRect(), W = Math.max(64, r.width | 0), H = Math.max(64, r.height | 0);
      if (view.width !== W || view.height !== H) { view.width = W; view.height = H; }
      const comp = ModelKit.composite(model);
      const out = ModelKit.render(model, { w: W, h: H, ...cam, tex: comp, bg: [22, 24, 28], pick: true });
      outlineSelection(out, W, H);
      vctx.putImageData(new ImageData(out.px, W, H), 0, 0);
      view.pick = out.pick;
      dispatchEvent(new Event('mk-changed'));
      view.project = out.project;
      const wrap = $('#texwrap').getBoundingClientRect();
      texScale = Math.max(1, Math.floor(Math.min((wrap.width - 4) / model.tex.w, (wrap.height - 4) / model.tex.h)));
      tex.width = model.tex.w; tex.height = model.tex.h;
      tex.style.width = model.tex.w * texScale + 'px'; tex.style.height = model.tex.h * texScale + 'px';
      tctx.putImageData(new ImageData(comp, model.tex.w, model.tex.h), 0, 0);
      lintAt = performance.now() + 400;
      $('#texinfo').textContent = `Texture ${model.tex.w}×${model.tex.h} · ${model.elements.length} elements · ${model.layers.length} layers`;
    }
    pump();
    if (lintAt && performance.now() > lintAt && !queue.length) { lintAt = 0; runLint(); }
    requestAnimationFrame(frame);
  }

  // white outline around the selected part(s) in the 3D view
  function outlineSelection(out, W, H) {
    const sel = API.selected; if (!sel || !sel.size) return;
    const hit = (x, y) => { const p = out.pick(x, y); return p && (sel.has(p.el) || (p.group && sel.has(p.group))); };
    const mark = [];
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) if (hit(x, y) && (!hit(x - 1, y) || !hit(x + 1, y) || !hit(x, y - 1) || !hit(x, y + 1))) mark.push((y * W + x) * 4);
    for (const i of mark) { out.px[i] = 255; out.px[i + 1] = 255; out.px[i + 2] = 255; }
  }
  const API = (window.MKView = { model: () => model, texScale: () => texScale, selected: null, redraw: () => (dirty = true) });

  // ---- lint (debounced, only when idle) ----
  let lintAt = 0;
  function runLint() {
    const issues = model.elements.length ? ModelKit.lint(model) : [];
    const b = $('#lintbtn'); b.textContent = 'Lint: ' + (issues.length || 'clean'); b.style.borderColor = issues.length ? '#f5a623' : '';
    const box = $('#lint'); box.innerHTML = '';
    for (const t of issues.length ? issues : ['clean']) { const d = document.createElement('div'); d.textContent = t; if (!issues.length) d.className = 'ok'; box.append(d); }
  }
  $('#lintbtn').onclick = () => { $('#lint').hidden = !$('#lint').hidden; };

  // ---- op queue: global order (deterministic), per-agent cursors ----
  let busyUntil = 0;
  function pump() {
    const now = performance.now();
    if (now < busyUntil || !queue.length) return;
    const speed = +$('#speed').value;
    // apply in chunks when far behind so the viewer never lags the agents
    const chunk = speed >= 999 ? queue.length : Math.max(1, Math.floor(queue.length / 60));
    let last;
    for (let i = 0; i < chunk && queue.length; i++) last = applyOne(queue.shift());
    dirty = true;
    const step = Math.max(8, 260 / speed);
    busyUntil = now + step;
    if (last) moveCursor(last, step);
  }
  function applyOne(job) {
    const res = ModelKit.run(model, job.line, { lineBase: job.n - 1 });
    const op = res.ops[0];
    if (res.errors.length) log(job.agent, `${job.line}  ← ${res.errors[0].msg}`, true);
    else log(job.agent, job.line);
    const a = agents[job.agent]; if (a) a.last.textContent = job.line;
    return op && op.focus ? { agent: job.agent, focus: op.focus } : null;
  }
  function enqueue(agent, src) {
    src.split(/\r?\n/).forEach((line, i) => { const t = line.trim(); if (t && !t.startsWith('//') && t[0] !== ';') queue.push({ agent, line: t, n: i + 1 }); });
  }

  // ---- cursors ----
  function ensureAgent(a) {
    if (agents[a.name]) return agents[a.name];
    const chip = document.createElement('div'); chip.className = 'agent';
    chip.innerHTML = `<i style="background:${a.color}"></i><b></b><span></span>`;
    chip.querySelector('b').textContent = a.name; $('#agents').append(chip);
    const cur = document.createElement('div'); cur.className = 'cursor';
    cur.innerHTML = `<svg width="18" height="22" viewBox="0 0 18 22"><path d="M1 1 L1 17 L5.5 13 L8.5 20.5 L11.5 19.2 L8.6 12 L14.5 12 Z" fill="${a.color}" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/></svg><em style="background:${a.color}"></em>`;
    cur.querySelector('em').textContent = a.name;
    cur.style.transform = `translate(${innerWidth / 2}px, ${innerHeight / 2}px)`;
    document.body.append(cur);
    return (agents[a.name] = { ...a, cur, last: chip.querySelector('span') });
  }
  function moveCursor({ agent, focus }, ms) {
    const a = agents[agent]; if (!a) return;
    let x, y;
    if (focus.kind === '3d' && view.project) {
      const p = view.project(focus.p), r = view.getBoundingClientRect(); x = r.left + p[0]; y = r.top + p[1];
      hl.style.display = 'none';
    } else if (focus.kind === 'uv') {
      const r = tex.getBoundingClientRect(); x = r.left + focus.x * texScale; y = r.top + focus.y * texScale;
      const [rx, ry, rw, rh] = focus.rect; Object.assign(hl.style, { display: 'block', left: tex.offsetLeft + rx * texScale + 'px', top: tex.offsetTop + ry * texScale + 'px', width: rw * texScale + 'px', height: rh * texScale + 'px', borderColor: a.color });
    } else return;
    a.cur.style.setProperty('--t', Math.min(ms, 220) + 'ms');
    a.cur.style.transform = `translate(${x}px, ${y}px)`;
    setTimeout(() => { const c = document.createElement('div'); c.className = 'click'; c.style.cssText = `left:${x}px;top:${y}px;border-color:${a.color}`; document.body.append(c); setTimeout(() => c.remove(), 400); }, Math.min(ms, 220));
  }

  // ---- log ----
  function log(agent, text, err) {
    const d = document.createElement('div'); if (err) d.className = 'err';
    d.textContent = `[${agent}] ${text}`; logEl.append(d);
    while (logEl.childNodes.length > 300) logEl.firstChild.remove();
    logEl.scrollTop = logEl.scrollHeight;
  }

  // ---- server events ----
  function connect() {
    const es = new EventSource('events');
    es.onmessage = (e) => {
      const ev = JSON.parse(e.data);
      if (ev.type === 'agent') ensureAgent(ev.agent);
      else if (ev.type === 'batch') enqueue(ev.agent, ev.src);
      else if (ev.type === 'reset') {
        // rebuild instantly (no animation) on connect/undo/reset
        model = ModelKit.createModel(); queue = [];
        for (const a of Object.values(agents)) { a.cur.remove(); } agents = {}; $('#agents').innerHTML = '';
        for (const a of ev.agents) ensureAgent(a);
        for (const b of ev.batches) ModelKit.run(model, b.src);
        dirty = true;
      }
    };
  }

  // ---- input ----
  let drag = null;
  view.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, ...cam }; view.setPointerCapture(e.pointerId); });
  view.addEventListener('pointermove', (e) => { if (!drag) return; cam.yaw = drag.yaw - (e.clientX - drag.x) * 0.5; cam.pitch = Math.max(-89, Math.min(89, drag.pitch + (e.clientY - drag.y) * 0.4)); dirty = true; });
  view.addEventListener('pointerup', (e) => {
    if (drag && Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) < 4 && view.pick) {
      const r = view.getBoundingClientRect(); dispatchEvent(new CustomEvent('mk-pick', { detail: view.pick(e.clientX - r.left, e.clientY - r.top) }));
    }
    drag = null;
  });
  view.addEventListener('wheel', (e) => { e.preventDefault(); cam.zoom = Math.max(0.2, Math.min(8, cam.zoom * (e.deltaY < 0 ? 1.12 : 0.89))); dirty = true; }, { passive: false });
  addEventListener('resize', () => (dirty = true));
  $('#cur').onclick = () => { const off = document.body.classList.toggle('off'); $('#cur').textContent = 'Cursors: ' + (off ? 'off' : 'on'); };
  document.querySelectorAll('[data-dl]').forEach((b) => (b.onclick = () => { const a = document.createElement('a'); a.href = b.dataset.dl; a.download = model.name + b.dataset.dl.replace('export', ''); a.click(); }));

  connect();
  requestAnimationFrame(frame);
})();
