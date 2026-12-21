/* Click-to-model tool panel. Every button sends the same script line an API agent would, so clicks
 * appear in the log, get a cursor and can be undone. Name the clicking agent with ?agent=NAME. */
(() => {
  'use strict';
  const $ = (s) => document.querySelector(s), $$ = (s) => document.querySelectorAll(s);
  const agent = new URLSearchParams(location.search).get('agent') || 'you';
  const st = { part: null, face: 'all', color: null, ramp: null, pencil: false };
  const M = () => MKView.model();

  // ---- send ----
  const status = (t, err) => { const s = $('#status'); s.textContent = t; s.className = err ? 'err' : ''; };
  async function send(lines) {
    const body = [].concat(lines).join('\n');
    const r = await fetch('run?agent=' + encodeURIComponent(agent), { method: 'POST', body }).then((x) => x.text()).catch((e) => 'error: ' + e.message);
    status(r, /fail|error/.test(r));
    return r;
  }
  const need = (what) => { status('Select ' + what + ' first', true); return null; };
  const target = () => (st.part ? (st.face === 'all' ? st.part : st.part + '.' + st.face) : need('a part'));
  const colorTok = () => st.color || need('a colour');
  const rampTok = () => st.ramp || need('a colour (its palette is used)');
  const val = (id) => $('#' + id).value.trim();
  const num = (id) => +val(id) || 0;
  const unique = (base) => {
    const names = new Set(M().elements.flatMap((e) => [e.name, e.group]));
    let n = base, i = 2; while (names.has(n)) n = base + '_' + i++; return n;
  };
  const el = (tag, props) => Object.assign(document.createElement(tag), props);

  // ---- parts list (a generated shape's segments show once, by group) and swatches ----
  let sig = '';
  function refresh() {
    const m = M(), items = [...new Set(m.elements.map((e) => e.group || e.name))], ramps = Object.entries(m.ramps);
    const s2 = items.join() + '|' + ramps.map(([k, r]) => k + r.length).join() + '|' + st.part + '|' + st.color;
    if (s2 === sig) return; sig = s2;
    const box = $('#parts'); box.replaceChildren();
    for (const n of items) {
      const d = el('div', { textContent: n, className: n === st.part ? 'on' : '', onclick: () => select(n) });
      d.setAttribute('role', 'option'); d.dataset.part = n; box.append(d);
    }
    if (!items.length) box.append(el('div', { textContent: 'No parts yet: use + Box', style: 'color:var(--dim);cursor:default' }));
    const sw = $('#swatches'); sw.replaceChildren();
    for (const [k, r] of ramps) {
      const row = el('div', { className: 'ramp' }); row.append(el('span', { textContent: k, title: k }));
      r.forEach((c, i) => {
        const tok = `${k}.${i}`, chip = el('i', { title: tok, className: st.color === tok ? 'on' : '', onclick: () => { st.color = tok; st.ramp = k; sig = ''; refresh(); } });
        chip.style.background = ModelKit.toHex(c); chip.setAttribute('aria-label', 'colour ' + tok); row.append(chip);
      });
      sw.append(row);
    }
    if (!ramps.length) sw.append(el('div', { textContent: 'Load a palette above', style: 'color:var(--dim);font-size:12px' }));
  }
  function select(name) {
    st.part = name || null; sig = '';
    MKView.selected = new Set(name ? [name] : []); MKView.redraw();
    const e = name && M().elements.find((x) => x.name === name || x.group === name);
    if (e) {
      $('#p-name').value = name;
      ['x1', 'y1', 'z1'].forEach((k, i) => ($('#p-' + k).value = +e.from[i].toFixed(2)));
      ['x2', 'y2', 'z2'].forEach((k, i) => ($('#p-' + k).value = +e.to[i].toFixed(2)));
    }
    refresh();
  }
  addEventListener('mk-changed', refresh);
  addEventListener('mk-pick', (e) => {
    if (!e.detail) return select(null);
    select(e.detail.group || e.detail.el);
    const f = e.detail.face; setFace(f === 'north' || f === 'south' ? 'north+south' : f === 'up' || f === 'down' ? 'ends' : 'sides');
  });

  // ---- faces ----
  function setFace(f) { st.face = f; $$('#faces button').forEach((b) => b.classList.toggle('on', b.dataset.face === f)); }
  $$('#faces button').forEach((b) => (b.onclick = () => setFace(b.dataset.face)));

  // ---- add / edit parts ----
  $$('[data-part]').forEach((b) => (b.onclick = async () => {
    const k = b.dataset.part, name = unique(val('p-name').replace(/[^\w-]/g, '_') || k);
    const f = [num('p-x1'), num('p-y1'), num('p-z1')], t = [num('p-x2'), num('p-y2'), num('p-z2')];
    const zc = (f[2] + t[2]) / 2, r = Math.max(1, Math.abs(t[0] - f[0]));
    const line = {
      box: `el ${name} ${f.join(' ')} ${t.join(' ')}`,
      plane: `plane ${name} ${f[0]} ${f[1]} ${zc} ${t[0]} ${t[1]} ${zc}`,
      taper: `taper ${name} ${f.join(' ')} ${t.join(' ')} n=8 end=0.2`,
      arc: `arc ${name} ${f.join(' ')} ${r} 20 160 n=8 w=1.5 w2=0.5 t=${Math.max(0.25, Math.abs(t[2] - f[2]))} snap=1`,
      scatter: `scatter ${name} ${f.join(' ')} ${r} 10 size=0.5`,
    }[k];
    const pre = M().elements.length ? [] : [`density ${$('#density').value}`]; // detail is fixed once parts exist
    const res = await send(pre.concat(line)); if (!/fail|error/.test(res)) setTimeout(() => select(name), 60);
  }));
  $$('[data-move]').forEach((b) => (b.onclick = () => (st.part ? send(`move ${st.part} ${b.dataset.move.replace(/,/g, ' ')}`) : need('a part'))));
  $$('[data-rot]').forEach((b) => (b.onclick = () => {
    if (!st.part) return need('a part');
    const e = M().elements.find((x) => x.name === st.part); if (!e) return status('Rotate works on single parts, not generated shapes', true);
    const cur = e.rot && e.rot.axis === 'z' ? e.rot.angle : 0, a = Math.max(-45, Math.min(45, cur + +b.dataset.rot));
    send(`rot ${st.part} z:${a}`);
  }));
  $('#dup').onclick = () => { if (!st.part) return need('a part'); const n = unique(st.part + '_copy'); send(`copy ${st.part} ${n} 1 0 0`).then(() => setTimeout(() => select(n), 60)); };
  $('#mir').onclick = () => (st.part ? send(`mirror ${st.part} ${unique(st.part + '_m')} axis=x c=8`) : need('a part'));
  $('#del').onclick = () => { if (!st.part) return need('a part'); send(`del ${st.part}`).then(() => select(null)); };

  // ---- colour ----
  $('#density').onchange = () => { if (M().elements.length) status('Detail is fixed once parts exist (start a new model to change it)', true); };
  for (const p of ModelKit.PRESETS) $('#preset').append(el('option', { textContent: p }));
  $('#loadpreset').onclick = () => send('preset ' + $('#preset').value);

  // ---- paint ----
  const PAINT = {
    fill: (T) => colorTok() && `fill ${T} ${st.color}`,
    steps: (T) => rampTok() && `steps ${T} ${st.ramp} dir=up from=1 to=${M().ramps[st.ramp].length - 2}`,
    noise: (T) => `noise ${T} amt=0.25`, shade: (T) => `shade ${T}`, edgelight: (T) => `edgelight ${T} k=2`,
    ridge: (T) => `ridge ${T} k=2`, ao: (T) => `ao ${T} sides=b w=2`, bevel: (T) => `bevel ${T}`,
    outline: (T) => colorTok() && `outline ${T} ${st.color}`, stripes: (T) => colorTok() && `stripes ${T} ${st.color} w=2 gap=4`,
    veins: (T) => colorTok() && `veins ${T} ${st.color} n=3 len=10`, meander: (T) => colorTok() && `meander ${T} ${st.color}`,
    scales: (T) => colorTok() && `scales ${T} ${st.color}`, gem: (T) => rampTok() && `gem ${T} ${st.ramp}`,
    glint: (T) => `glint ${T} #ffffff n=2`,
    'cut-point': (T) => `cut ${T} shape=point`, 'cut-taper': (T) => `cut ${T} shape=taper top=0.35`, 'cut-round': (T) => `cut ${T} shape=round`,
  };
  $$('[data-paint]').forEach((b) => (b.onclick = () => { const T = target(); if (!T) return; const line = PAINT[b.dataset.paint](T); if (line) send(line); }));

  // ---- pencil: click or drag on the texture; sent as one batch on release ----
  const tex = $('#tex'); let stroke = null;
  $('#pencil').onclick = () => { st.pencil = !st.pencil; $('#pencil').classList.toggle('on', st.pencil); tex.classList.toggle('pencil', st.pencil); };
  const texPx = (e) => { const r = tex.getBoundingClientRect(), s = MKView.texScale(); return [Math.floor((e.clientX - r.left) / s), Math.floor((e.clientY - r.top) / s)]; };
  tex.addEventListener('pointerdown', (e) => { if (!st.pencil || !colorTok()) return; stroke = new Set([texPx(e).join(',')]); tex.setPointerCapture(e.pointerId); });
  tex.addEventListener('pointermove', (e) => { if (stroke) stroke.add(texPx(e).join(',')); });
  tex.addEventListener('pointerup', () => { if (!stroke) return; const c = st.color; send([...stroke].map((p) => `fill #${p},1,1 ${c}`)); stroke = null; });

  // ---- session ----
  $('#undo').onclick = () => fetch('undo?agent=' + encodeURIComponent(agent), { method: 'POST' }).then((r) => r.text()).then((t) => status(t));
  $('#save').onclick = () => fetch('save', { method: 'POST' }).then((r) => r.text()).then((t) => status('Saved:\n' + t));

  refresh();
})();
