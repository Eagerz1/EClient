/* ModelKit core: a small Blockbench-style modeller driven by a line-based script.
 * Runs unchanged in Node and in the browser (window.ModelKit). No dependencies. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ModelKit = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const FACES = ['north', 'south', 'east', 'west', 'up', 'down'];
  const SIDES = ['north', 'south', 'east', 'west'];
  const NORMAL = { north: [0, 0, -1], south: [0, 0, 1], east: [1, 0, 0], west: [-1, 0, 0], up: [0, 1, 0], down: [0, -1, 0] };
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);

  // ---------- colour helpers ----------
  function hex(c) {
    let s = c.replace('#', '');
    if (s.length === 3 || s.length === 4) s = s.split('').map((x) => x + x).join('');
    if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(s)) throw new Error('bad colour ' + c);
    const n = parseInt(s.slice(0, 6), 16);
    return [n >> 16, (n >> 8) & 255, n & 255, s.length === 8 ? parseInt(s.slice(6), 16) : 255];
  }
  const toHex = (c) => '#' + c.slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join('');
  function hsl2rgb(h, s, l) {
    h = ((h % 360) + 360) % 360 / 360;
    const f = (n) => { const k = (n + h * 12) % 12; return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
    return [f(0), f(8), f(4), 255];
  }
  function rgb2hsl([r, g, b]) {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
    if (!d) return [0, 0, l];
    const s = d / (1 - Math.abs(2 * l - 1));
    const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h * 60, s, l];
  }
  // Hue-shifted ramp: shadows drift toward red/violet, highlights toward yellow; saturation peaks mid-ramp.
  function autoRamp(base, n, shift) {
    const [h, s] = rgb2hsl(hex(base));
    const out = [];
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 0.5 : i / (n - 1);
      const toward = (target, amt) => { let d = ((target - h + 540) % 360) - 180; return h + Math.sign(d) * Math.min(Math.abs(d), amt); };
      const hh = t < 0.5 ? toward(280, (0.5 - t) * 2 * shift) : toward(60, (t - 0.5) * 2 * shift);
      const ss = Math.min(1, s * (0.75 + 0.45 * Math.sin(Math.PI * t)));
      out.push(hsl2rgb(hh, ss, 0.08 + 0.84 * Math.pow(t, 0.9)));
    }
    return out;
  }
  // Quantise to whole ramp steps; only a thin seam between steps is dithered (clean pixel-art bands, no checkerboard wash).
  function band(f, u, v) {
    const fl = Math.floor(f), t = f - fl;
    if (t < 0.38) return fl; if (t > 0.62) return fl + 1;
    return fl + ((t - 0.38) / 0.24 > BAYER[(v & 3) * 4 + (u & 3)] ? 1 : 0);
  }
  function rng(seed) { // mulberry32
    let a = seed >>> 0;
    return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }

  // Curated hue-shifted palettes, dark -> light. `preset gold steel ruby` (or `preset gold as=trim`).
  const PRESETS = {
    gold: '#2a0f06 #5c2208 #9a4a0c #d1820f #f2b524 #ffe27a #fff6c8',
    steel: '#0e1220 #1f2638 #39435c #5c6a86 #8b9bb6 #c4d0e2 #f2f6ff',
    silver: '#1a1c26 #3a3e52 #6a7088 #a0a8bc #d2d8e6 #f6f9ff',
    iron: '#100f14 #24222c #3c3946 #5a5666 #827d8e #b0abba',
    bronze: '#1c0a06 #3e1a0c #6e3412 #a35a1c #d18c2e #f0c060 #fff0b8',
    copper: '#200806 #4a1608 #84300e #bc5418 #e88a3a #ffc080',
    jade: '#04221c #0b4436 #127056 #22a079 #5cd3a3 #b9f5d6',
    emerald: '#021a0e #06401e #0e7032 #1ea84a #5ee07a #c4ffc8',
    ruby: '#22020a #55061a #921230 #d0304a #ff7a7a #ffe0e0',
    sapphire: '#040a2a #0a1c5e #1438a0 #2a66d8 #6aa4ff #d0e6ff',
    amethyst: '#1a0624 #3a0e4e #64208a #9a40c4 #d07af0 #f6d0ff',
    ice: '#06303c #0f6f86 #2fb8d0 #8ff0f5 #e8ffff',
    flame: '#3a0602 #7a1404 #c43208 #f26a10 #ffae2a #ffe680 #fffbe0',
    void: '#05030c #120a24 #24123e #3e1e62 #6a34a0 #a466e0',
    obsidian: '#040308 #0e0a18 #1c1430 #2e2248 #483a6a',
    bone: '#2a2014 #54442c #8a7656 #bca88a #e4d8c0 #fff8ea',
    leather: '#1a0508 #360a10 #5c1418 #85241f #ab3f2c #d06a48',
    wood: '#140a06 #2e170c #4e2a16 #74421f #9c6230 #c48a4c',
    cloth_red: '#2a0206 #5a0610 #941420 #cc2a2e #f05a4a',
    shadow: '#020204 #0a0a12 #161624 #262638',
  };

  // ---------- model ----------
  function createModel() {
    return { tex: { w: 64, h: 64 }, density: 2, layers: [], layer: null, ramps: {}, elements: [], groups: {},
      pack: { x: 0, y: 0, row: 0 }, name: 'model', vars: {}, warnings: [] };
  }
  function newLayer(m, name, blend = 'normal', opacity = 1) {
    let L = m.layers.find((l) => l.name === name);
    if (!L) { L = { name, blend, opacity, px: new Uint8ClampedArray(m.tex.w * m.tex.h * 4) }; m.layers.push(L); }
    else { L.blend = blend; L.opacity = opacity; }
    m.layer = L;
    return L;
  }
  function resize(m, w, h) {
    if (w === m.tex.w && h === m.tex.h) return;
    for (const L of m.layers) {
      const px = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < Math.min(h, m.tex.h); y++) px.set(L.px.subarray(y * m.tex.w * 4, y * m.tex.w * 4 + Math.min(w, m.tex.w) * 4), y * w * 4);
      L.px = px;
    }
    m.tex.w = w; m.tex.h = h;
  }
  // Shelf packer: each element gets a contiguous box-UV block so seams line up.
  function boxLayout(w, h, d) {
    return { W: 2 * (d + w), H: d + h, f: {
      up: [d, 0, w, d], down: [d + w, 0, w, d],
      east: [0, d, d, h], north: [d, d, w, h], west: [d + w, d, d, h], south: [2 * d + w, d, w, h] } };
  }
  function allocate(m, W, H) {
    const p = m.pack;
    if (W > m.tex.w) resize(m, 1 << Math.ceil(Math.log2(W)), m.tex.h);
    if (p.x + W > m.tex.w) { p.x = 0; p.y += p.row; p.row = 0; }
    while (p.y + H > m.tex.h) resize(m, m.tex.w, m.tex.h * 2);
    const at = [p.x, p.y];
    p.x += W; p.row = Math.max(p.row, H);
    return at;
  }
  function layoutElement(m, e) {
    const s = (a) => Math.max(0, Math.round(a * m.density));
    const w = s(e.to[0] - e.from[0]), h = s(e.to[1] - e.from[1]), d = s(e.to[2] - e.from[2]);
    const L = boxLayout(Math.max(w, e.flat === 'x' ? 0 : 1), Math.max(h, 1), Math.max(d, e.flat === 'z' ? 0 : 1));
    const [ox, oy] = allocate(m, L.W, L.H);
    e.uv = {};
    for (const f of FACES) { const r = L.f[f]; if (r[2] > 0 && r[3] > 0) e.uv[f] = [ox + r[0], oy + r[1], r[2], r[3]]; }
  }

  // ---------- regions ----------
  function globRe(p) { return new RegExp('^' + p.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$'); }
  function findElements(m, pat) {
    const re = globRe(pat);
    const hit = m.elements.filter((e) => re.test(e.name) || (e.group && re.test(e.group)));
    if (!hit.length) throw new Error('no element matches "' + pat + '"');
    return hit;
  }
  // "#x,y,w,h" | "name[.faces]" with faces = all|sides|ends|north+east...  -> [{rect, face, el}]
  function regions(m, spec) {
    const out = [];
    for (const part of spec.split(',').length > 1 && spec[0] !== '#' ? spec.split(',') : [spec]) {
      if (part[0] === '#') {
        const [x, y, w, h] = part.slice(1).split(',').map(Number);
        out.push({ rect: [x, y, w, h], face: 'north', el: null });
        continue;
      }
      const dot = part.lastIndexOf('.');
      // "name.face" only when the suffix is made of face words; names may contain dots (stud_4.5)
      const isFace = dot > 0 && part.slice(dot + 1).split('+').every((f) => f === 'all' || f === 'sides' || f === 'ends' || FACES.includes(f));
      const name = isFace ? part.slice(0, dot) : part;
      const fs = isFace ? part.slice(dot + 1) : 'all';
      const faces = [...new Set(fs.split('+').flatMap((f) => (f === 'all' ? FACES : f === 'sides' ? SIDES : f === 'ends' ? ['up', 'down'] : [f])))];
      for (const f of faces) if (!FACES.includes(f)) throw new Error('unknown face ' + f);
      for (const e of findElements(m, name)) for (const f of faces) if (e.uv[f]) out.push({ rect: e.uv[f], face: f, el: e });
    }
    return out;
  }

  // ---------- pixel access ----------
  function ctx(m, a) {
    const L = m.layer || newLayer(m, 'base'), W = m.tex.w, px = L.px, alpha = a == null ? 1 : a;
    const get = (x, y) => { const i = (y * W + x) * 4; return [px[i], px[i + 1], px[i + 2], px[i + 3]]; };
    const set = (x, y, c, k = alpha) => {
      if (x < 0 || y < 0 || x >= W || y >= m.tex.h || !c) return;
      const i = (y * W + x) * 4, ca = (c[3] / 255) * k;
      if (ca >= 1 || px[i + 3] === 0) { px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = Math.round(ca * 255); return; }
      for (let j = 0; j < 3; j++) px[i + j] = px[i + j] + (c[j] - px[i + j]) * ca;
      px[i + 3] = Math.max(px[i + 3], ca * 255);
    };
    return { get, set, L };
  }
  function nearest(ramp, c) {
    let best = 0, bd = 1e9;
    ramp.forEach((r, i) => { const d = (r[0] - c[0]) ** 2 * 0.3 + (r[1] - c[1]) ** 2 * 0.59 + (r[2] - c[2]) ** 2 * 0.11; if (d < bd) { bd = d; best = i; } });
    return best;
  }

  function color(m, tok) {
    if (tok == null) throw new Error('missing colour');
    if (tok === 'clear' || tok === 'none') return [0, 0, 0, 0];
    if (tok[0] === '#') return hex(tok);
    const mm = /^([a-z_][\w-]*)\.(-?\d+)$/i.exec(tok);
    if (mm && m.ramps[mm[1]]) { const r = m.ramps[mm[1]]; return r[Math.max(0, Math.min(r.length - 1, +mm[2]))]; }
    throw new Error('unknown colour "' + tok + '" (use #hex or ramp.N)');
  }
  function ramp(m, tok) { const r = m.ramps[tok]; if (!r) throw new Error('unknown ramp "' + tok + '"'); return r; }

  // Patterns are drawn in face-local coords (u right, v down).
  const MEANDER = ['11111110', '00000010', '01111010', '01001010', '01011010', '01000010', '01111110', '00000000'];
  const SCALES = ['0111', '1000', '1000', '1101', '0010', '0010']; // offset rows of arcs

  // Each op: (m, regionList, args, kv, rnd) -> paints. Shared loop helper:
  function eachPx(r, fn) { const [x0, y0, w, h] = r.rect; for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) fn(x0 + u, y0 + v, u, v, w, h); }
  // R = one ramp, or null = auto: each pixel moves along whichever palette it already belongs to.
  function shiftRamp(R, c, k, m) {
    if (!c[3]) return null;
    let ramp = R;
    if (!R) { let bd = 1e9; for (const r of Object.values(m.ramps)) { const i = nearest(r, c), d = dist(r[i], c); if (d < bd) { bd = d; ramp = r; } } if (!ramp) return null; }
    const i = nearest(ramp, c), j = Math.max(0, Math.min(ramp.length - 1, i + k));
    return j === i ? null : ramp[j];
  }
  const dist = (a, b) => (a[0] - b[0]) ** 2 * 0.3 + (a[1] - b[1]) ** 2 * 0.59 + (a[2] - b[2]) ** 2 * 0.11;
  const optRamp = (m, a) => (a[0] && m.ramps[a[0]]) || null;

  const PAINT = {
    fill(m, rs, a, kv, P) { const c = color(m, a[0]); for (const r of rs) eachPx(r, (x, y) => P.set(x, y, c)); },
    clear(m, rs) { const L = m.layer; for (const r of rs) eachPx(r, (x, y) => { const i = (y * m.tex.w + x) * 4; L.px[i + 3] = 0; }); },
    // vertical (or horizontal) stepped gradient across a ramp range, bayer-dithered: no smooth airbrush
    steps(m, rs, a, kv, P) {
      const R = ramp(m, a[0]), lo = +(kv.from ?? 0), hi = +(kv.to ?? R.length - 1), dir = kv.dir || 'down';
      for (const r of rs) eachPx(r, (x, y, u, v, w, h) => {
        let t = dir === 'down' ? v / Math.max(1, h - 1) : dir === 'up' ? 1 - v / Math.max(1, h - 1) : dir === 'right' ? u / Math.max(1, w - 1) : 1 - u / Math.max(1, w - 1);
        const i = band(hi + (lo - hi) * t, u, v);
        P.set(x, y, R[Math.max(0, Math.min(R.length - 1, i))]);
      });
    },
    // jitter existing pixels ±1 step along a ramp: breaks up flat fills
    noise(m, rs, a, kv, P, rnd) {
      const R = optRamp(m, a), amt = +(kv.amt ?? 0.35), step = +(kv.step ?? 1);
      for (const r of rs) eachPx(r, (x, y) => { if (rnd() < amt) { const n = shiftRamp(R, P.get(x, y), rnd() < 0.5 ? -step : step, m); if (n) P.set(x, y, n); } });
    },
    // fake lighting from above-left, by face direction + height, ordered-dithered
    shade(m, rs, a, kv, P) {
      const R = optRamp(m, a), k = +(kv.k ?? 1);
      const base = { up: 1, north: 0, west: 0, east: -1, south: -1, down: -2 };
      for (const r of rs) eachPx(r, (x, y, u, v, w, h) => {
        let s = base[r.face] * k;
        if (r.face !== 'up' && r.face !== 'down' && h > 3) s += (0.5 - v / (h - 1)) * 1.6 * k;
        const n = band(s, u, v);
        if (n) { const c = shiftRamp(R, P.get(x, y), n, m); if (c) P.set(x, y, c); }
      });
    },
    outline(m, rs, a, kv, P) {
      const c = color(m, a[0]), sides = (kv.edges || 'all');
      for (const r of rs) eachPx(r, (x, y, u, v, w, h) => {
        if ((sides.includes('t') || sides === 'all') && v === 0 || (sides.includes('b') || sides === 'all') && v === h - 1 ||
            (sides.includes('l') || sides === 'all') && u === 0 || (sides.includes('r') || sides === 'all') && u === w - 1) P.set(x, y, c);
      });
    },
    // light top/left rim, dark bottom/right rim along a ramp
    bevel(m, rs, a, kv, P) {
      const R = optRamp(m, a), d = +(kv.w ?? 1);
      for (const r of rs) eachPx(r, (x, y, u, v, w, h) => {
        const hi = u < d || v < d, lo = u >= w - d || v >= h - d;
        if (hi === lo) return;
        const c = shiftRamp(R, P.get(x, y), hi ? 1 : -1, m); if (c) P.set(x, y, c);
      });
    },
    // diagonal/straight wraps; uses atlas coords so bands continue across adjacent box-UV side faces
    stripes(m, rs, a, kv, P) {
      const c = color(m, a[0]), w = +(kv.w ?? 2), gap = +(kv.gap ?? 3), dir = kv.dir || 'diag', off = +(kv.off ?? 0);
      for (const r of rs) eachPx(r, (x, y, u, v) => {
        const t = dir === 'h' ? v : dir === 'v' ? x : dir === 'anti' ? x - y : x + y;
        if ((((t + off) % (w + gap)) + (w + gap)) % (w + gap) < w) P.set(x, y, c);
      });
    },
    speckle(m, rs, a, kv, P, rnd) {
      const c = color(m, a[0]), dens = +(kv.d ?? 0.06);
      for (const r of rs) eachPx(r, (x, y) => { if (P.get(x, y)[3] && rnd() < dens) P.set(x, y, c); });
    },
    // pixel-art cracks / veins (jade, stone, bark): short random walks
    veins(m, rs, a, kv, P, rnd) {
      const c = color(m, a[0]), n = +(kv.n ?? 3), len = +(kv.len ?? 8);
      for (const r of rs) { const [x0, y0, w, h] = r.rect; for (let k = 0; k < n; k++) {
        let u = Math.floor(rnd() * w), v = Math.floor(rnd() * h), du = rnd() < 0.5 ? 1 : -1;
        for (let s = 0; s < len; s++) { P.set(x0 + u, y0 + v, c); if (rnd() < 0.55) v++; else u += du; if (u < 0 || u >= w || v >= h) break; }
      } }
    },
    meander(m, rs, a, kv, P) { tile(m, rs, MEANDER, color(m, a[0]), kv, P); },
    scales(m, rs, a, kv, P) { tile(m, rs, SCALES, color(m, a[0]), kv, P); },
    // cabochon gem: dark rim, ramp body lit from top-left, 1px specular
    gem(m, rs, a, kv, P) { // gem RAMP [x y w h] (sub-rect inside each face; default = whole face)
      const R = ramp(m, a[0]), sub = a.length >= 5 ? a.slice(1, 5).map(Number) : null;
      for (const r0 of rs) {
        const r = sub ? { ...r0, rect: [r0.rect[0] + sub[0], r0.rect[1] + sub[1], sub[2], sub[3]] } : r0;
        eachPx(r, (x, y, u, v, w, h) => {
          const nx = (u + 0.5) / w * 2 - 1, ny = (v + 0.5) / h * 2 - 1, d = nx * nx + ny * ny;
          if (d > 1.15) return;
          const lit = (-nx - ny) * 0.5 + (1 - d) * 0.6;
          const i = d > 0.8 ? 0 : Math.round(1 + (R.length - 3) * Math.max(0, Math.min(1, lit * 0.8 + 0.3)));
          P.set(x, y, R[Math.min(R.length - 2, i)]);
        });
        const [x0, y0, w, h] = r.rect; if (w > 2 && h > 2) P.set(x0 + Math.floor(w * 0.3), y0 + Math.floor(h * 0.3), R[R.length - 1]);
      }
    },
    rect(m, rs, a, kv, P) { const [x, y, w, h] = a.slice(0, 4).map(Number), c = color(m, a[4]); for (const r of rs) for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) if (x + u < r.rect[2] && y + v < r.rect[3]) P.set(r.rect[0] + x + u, r.rect[1] + y + v, c); },
    px(m, rs, a, kv, P) {
      const c = color(m, a[a.length - 1]);
      for (const r of rs) for (const p of a.slice(0, -1)) { const [u, v] = p.split(',').map(Number); P.set(r.rect[0] + (u < 0 ? r.rect[2] + u : u), r.rect[1] + (v < 0 ? r.rect[3] + v : v), c); }
    },
    // cut T shape=point|taper|round|corners [dir=up|down|left|right] [top=0.2] [r=2]
    // Clears pixels (all layers) outside the shape: smooth pixel silhouettes on planes. Run it last on that face.
    cut(m, rs, a, kv) {
      const shape = kv.shape || a[0] || 'point', dir = kv.dir || 'up', top = +(kv.top ?? 0.2), rad = +(kv.r ?? 2);
      for (const r of rs) eachPx(r, (x, y, u, v, W, H) => {
        // along: 0 at the narrow end -> 1 at the base; across: distance from the centre line in [0,1]
        const vert = dir === 'up' || dir === 'down', L = vert ? H : W, C = vert ? W : H;
        const p = vert ? v : u, q = vert ? u : v;
        const along = (dir === 'up' || dir === 'left' ? p + 0.5 : L - p - 0.5) / L;
        const across = Math.abs(q + 0.5 - C / 2) / (C / 2);
        let keep = true;
        if (shape === 'point') keep = across <= along + 0.5 / C;
        else if (shape === 'taper') keep = across <= top + (1 - top) * along + 0.5 / C;
        else if (shape === 'round') { const nx = (u + 0.5) / W * 2 - 1, ny = (v + 0.5) / H * 2 - 1; keep = nx * nx + ny * ny <= 1.02; }
        else if (shape === 'corners') { const cx = Math.min(u, W - 1 - u), cy = Math.min(v, H - 1 - v); keep = !(cx < rad && cy < rad && (rad - cx - 0.5) ** 2 + (rad - cy - 0.5) ** 2 > rad * rad); }
        else throw new Error('cut shape must be point, taper, round or corners');
        if (!keep) for (const Ly of m.layers) Ly.px[(y * m.tex.w + x) * 4 + 3] = 0;
      });
    },
    line(m, rs, a, kv, P) {
      let [x0, y0, x1, y1] = a.slice(0, 4).map(Number); const c = color(m, a[4]);
      for (const r of rs) { let x = x0, y = y0; const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1; let err = dx + dy;
        for (;;) { P.set(r.rect[0] + x, r.rect[1] + y, c); if (x === x1 && y === y1) break; const e2 = 2 * err; if (e2 >= dy) { err += dy; x += sx; } if (e2 <= dx) { err += dx; y += sy; } } }
    },
    // ---- highlight / shadow passes (shift along each pixel's own ramp; ramp arg optional) ----
    // edgelight: bright rim on the lit edges. sides = any of t,b,l,r (default tl). k = ramp steps.
    edgelight(m, rs, a, kv, P) {
      const R = optRamp(m, a), w = +(kv.w ?? 1), k = +(kv.k ?? 2), sd = kv.sides || 'tl';
      for (const r of rs) eachPx(r, (x, y, u, v, W, H) => {
        if ((sd.includes('t') && v < w) || (sd.includes('b') && v >= H - w) || (sd.includes('l') && u < w) || (sd.includes('r') && u >= W - w)) {
          const c = shiftRamp(R, P.get(x, y), k, m); if (c) P.set(x, y, c);
        }
      });
    },
    // ridge: bright centre line with darker flanks, the classic blade bevel. dir=v (along height) or h.
    ridge(m, rs, a, kv, P) {
      const R = optRamp(m, a), k = +(kv.k ?? 2), dir = kv.dir || 'v', w = +(kv.w ?? 1);
      for (const r of rs) eachPx(r, (x, y, u, v, W, H) => {
        const pos = dir === 'v' ? u : v, len = dir === 'v' ? W : H, c0 = (len - 1) / 2, d = Math.abs(pos - c0);
        const step = d < w / 2 + 0.01 ? k : d < w / 2 + 1.01 ? Math.ceil(k / 2) : pos > c0 ? -1 : 0;
        if (step) { const c = shiftRamp(R, P.get(x, y), step, m); if (c) P.set(x, y, c); }
      });
    },
    // ao: darken toward one or more edges (where parts meet: under guards, around gems). sides default b.
    ao(m, rs, a, kv, P) {
      const R = optRamp(m, a), w = +(kv.w ?? 2), k = +(kv.k ?? 1), sd = kv.sides || 'b';
      for (const r of rs) eachPx(r, (x, y, u, v, W, H) => {
        const d = Math.min(sd.includes('t') ? v : 1e9, sd.includes('b') ? H - 1 - v : 1e9, sd.includes('l') ? u : 1e9, sd.includes('r') ? W - 1 - u : 1e9);
        if (d < w) { const n = -Math.max(1, Math.round(k * (1 - d / w))); const c = shiftRamp(R, P.get(x, y), n, m); if (c) P.set(x, y, c); }
      });
    },
    // glint: n small 4-point sparkles (bright centre, dimmer arms) on painted pixels.
    glint(m, rs, a, kv, P, rnd) {
      const c = color(m, a[0]), arm = a[1] ? color(m, a[1]) : c, n = +(kv.n ?? 2);
      for (const r of rs) { const [x0, y0, W, H] = r.rect; if (W < 3 || H < 3) continue;
        for (let i = 0; i < n; i++) {
          const x = x0 + 1 + Math.floor(rnd() * (W - 2)), y = y0 + 1 + Math.floor(rnd() * (H - 2));
          if (!P.get(x, y)[3]) continue;
          P.set(x, y, c); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) P.set(x + dx, y + dy, arm, 0.7);
        } }
    },
  };
  function tile(m, rs, T, c, kv, P) {
    const s = +(kv.s ?? 1), th = T.length, tw = T[0].length;
    for (const r of rs) eachPx(r, (x, y, u, v) => { if (T[Math.floor(v / s) % th][Math.floor(u / s) % tw] === '1') P.set(x, y, c); });
  }

  // ---------- script ----------
  function tokenize(line) {
    const out = []; const re = /"([^"]*)"|(\S+)/g; let t;
    while ((t = re.exec(line))) out.push(t[1] != null ? t[1] : t[2]);
    return out;
  }
  function splitArgs(toks) {
    const a = [], kv = {};
    for (const t of toks) { const i = t.indexOf('='); if (i > 0 && !t.startsWith('#')) kv[t.slice(0, i)] = t.slice(i + 1); else a.push(t); }
    return { a, kv };
  }
  const num = (s, what) => { const n = Number(s); if (!Number.isFinite(n)) throw new Error('expected number for ' + what + ', got "' + s + '"'); return n; };
  const center = (e) => e.from.map((v, i) => (v + e.to[i]) / 2);

  function addElement(m, name, from, to, kv) {
    if (m.elements.some((e) => e.name === name)) throw new Error('element "' + name + '" exists (use del or a new name)');
    for (let i = 0; i < 3; i++) if (to[i] < from[i]) [from[i], to[i]] = [to[i], from[i]];
    const e = { name, from, to, group: kv.g || null, rot: null };
    if (kv.r) {
      const [axis, ang] = kv.r.split(':'); if (!'xyz'.includes(axis) || axis.length !== 1) throw new Error('r=axis:angle, e.g. r=z:45');
      e.rot = { axis, angle: num(ang, 'angle'), origin: kv.o ? kv.o.split(',').map(Number) : center(e) };
    }
    if (kv.g && !m.groups[kv.g]) m.groups[kv.g] = { name: kv.g, origin: center(e) };
    layoutElement(m, e);
    m.elements.push(e);
    return e;
  }

  // Runs a script against a model. Returns {ops:[{line, cmd, focus}], errors:[{line,msg}]}.
  function run(m, src, opts = {}) {
    const ops = [], errors = [];
    const lines = String(src).split(/\r?\n/);
    for (let li = 0; li < lines.length; li++) {
      let raw = lines[li].replace(/(^|\s)\/\/.*$/, '').trim();
      if (!raw || raw[0] === ';') continue;
      const lineNo0 = (opts.lineBase || 0) + li + 1;
      const dm = /^def\s+([\w-]+)\s*=\s*(.+)$/i.exec(raw);
      if (dm) { (m.macros || (m.macros = {}))[dm[1]] = dm[2].split('|').map((x) => x.trim()).filter(Boolean); ops.push({ line: lineNo0, cmd: 'def', focus: null }); continue; }
      const um = /^use\s+([\w-]+)(.*)$/i.exec(raw);
      if (um) {
        const body = m.macros && m.macros[um[1]];
        if (!body) { errors.push({ line: lineNo0, msg: 'unknown macro "' + um[1] + '" (define with: def NAME = line | line)' }); continue; }
        if ((opts.depth || 0) > 8) { errors.push({ line: lineNo0, msg: 'macro nesting too deep' }); continue; }
        const args = tokenize(um[2]);
        const sub = run(m, body.map((l) => l.replace(/%(\d)/g, (_, i) => args[+i - 1] ?? '')).join('\n'), { depth: (opts.depth || 0) + 1 });
        for (const e of sub.errors) errors.push({ line: lineNo0, msg: `in ${um[1]}: ${e.msg}` });
        ops.push({ line: lineNo0, cmd: 'use', focus: sub.ops.length ? sub.ops[sub.ops.length - 1].focus : null });
        continue;
      }
      raw = raw.replace(/\$(\w+)/g, (_, k) => (k in m.vars ? m.vars[k] : '$' + k));
      const [cmd, ...rest] = tokenize(raw);
      const { a, kv } = splitArgs(rest);
      const lineNo = (opts.lineBase || 0) + li + 1;
      try {
        ops.push({ line: lineNo, cmd, focus: exec(m, cmd.toLowerCase(), a, kv) || null });
      } catch (err) {
        errors.push({ line: lineNo, msg: err.message });
        if (opts.stopOnError) break;
      }
    }
    return { ops, errors };
  }

  function exec(m, cmd, a, kv) {
    switch (cmd) {
      case 'name': m.name = a[0].replace(/[^\w-]/g, '_'); return;
      case 'set': m.vars[a[0]] = a[1]; return;
      case 'canvas': if (m.elements.length) throw new Error('canvas must come before elements'); resize(m, num(a[0], 'w'), num(a[1] ?? a[0], 'h')); return;
      case 'density': if (m.elements.length) throw new Error('density must come before elements'); m.density = num(a[0], 'density'); return;
      case 'palette': case 'pal': m.ramps[a[0]] = a.slice(1).map(hex); if (m.ramps[a[0]].length < 2) throw new Error('palette needs >=2 colours'); return;
      case 'preset': {
        if (!a.length) throw new Error('preset NAME [NAME...] (' + Object.keys(PRESETS).join(' ') + ')');
        for (const n of a) { if (!PRESETS[n]) throw new Error('unknown preset "' + n + '"; have: ' + Object.keys(PRESETS).join(' ')); m.ramps[a.length === 1 && kv.as ? kv.as : n] = PRESETS[n].split(' ').map(hex); }
        return;
      }
      case 'ramp': m.ramps[a[0]] = autoRamp(a[1], +(kv.n ?? a[2] ?? 6), +(kv.shift ?? 22)); return;
      case 'layer': newLayer(m, a[0], kv.blend || 'normal', +(kv.a ?? 1)); return;
      case 'el': case 'box': case 'plane': {
        const v = a.slice(1, 7).map((s, i) => num(s, 'coord ' + (i + 1)));
        if (v.length < 6) throw new Error(cmd + ' NAME x1 y1 z1 x2 y2 z2');
        const e = addElement(m, a[0], v.slice(0, 3), v.slice(3, 6), kv);
        return { kind: '3d', p: center(e), el: e.name };
      }
      // taper NAME x1 y1 z1 x2 y2 z2 [axis=y] [n=4] [start=1] [end=0.25] [bend=0] [bendaxis=x] [scale=width|both] [flip=1]
      // Stepped narrowing along `axis`; segments NAME_1..n in group NAME. bend shifts the tip sideways (curves with ^2).
      case 'taper': {
        const v = a.slice(1, 7).map((s, i) => num(s, 'coord ' + (i + 1)));
        if (v.length < 6) throw new Error('taper NAME x1 y1 z1 x2 y2 z2 [axis=y n=4 end=0.25 bend=0]');
        const lo = v.slice(0, 3).map((x, i) => Math.min(x, v[i + 3])), hi = v.slice(0, 3).map((x, i) => Math.max(x, v[i + 3]));
        const size = hi.map((x, i) => x - lo[i]);
        const ax = kv.axis ? 'xyz'.indexOf(kv.axis) : size.indexOf(Math.max(...size));
        if (ax < 0) throw new Error('axis must be x, y or z');
        const n = Math.max(1, Math.round(+(kv.n ?? 4))), s0 = +(kv.start ?? 1), s1 = +(kv.end ?? 0.25);
        const bend = +(kv.bend ?? 0), bx = 'xyz'.indexOf(kv.bendaxis || (ax === 0 ? 'y' : 'x'));
        const g = kv.g || a[0], cross = [0, 1, 2].filter((i) => i !== ax), mid = lo.map((x, i) => x + size[i] / 2);
        // default: narrow only the wider cross axis (blades keep their thickness); scale=both narrows both (spikes, horns)
        const thin = size[cross[0]] <= size[cross[1]] ? cross[0] : cross[1];
        let last;
        for (let k = 0; k < n; k++) {
          const t0 = n === 1 ? 0 : k / (n - 1), t = kv.flip ? 1 - t0 : t0, sc = s0 + (s1 - s0) * t, off = bend * t * t;
          const f = [0, 0, 0], to = [0, 0, 0];
          f[ax] = lo[ax] + (size[ax] * k) / n; to[ax] = lo[ax] + (size[ax] * (k + 1)) / n;
          for (const c of cross) { const h = (size[c] * (c === thin && kv.scale !== 'both' ? 1 : sc)) / 2; f[c] = mid[c] - h; to[c] = mid[c] + h; }
          if (bx !== ax) { f[bx] += off; to[bx] += off; }
          last = addElement(m, `${a[0]}_${k + 1}`, f, to, { g });
        }
        return { kind: '3d', p: center(last), el: last.name };
      }
      // arc NAME cx cy cz radius a0 a1 [n=6] [w=1] [w2=w] [t=0.5]
      // Segments along a circle in the XY plane (angles in degrees, 0 = +x, 90 = +y). w = radial width, t = depth (z).
      case 'arc': {
        const v = a.slice(1, 7).map((s, i) => num(s, 'arg ' + (i + 1)));
        if (v.length < 6) throw new Error('arc NAME cx cy cz radius a0 a1 [n=6 w=1 w2= t=0.5]');
        const [cx, cy, cz, r, a0, a1] = v, n = Math.max(1, Math.round(+(kv.n ?? 6)));
        const w0 = +(kv.w ?? 1), w1 = +(kv.w2 ?? w0), t = +(kv.t ?? 0.5), g = kv.g || a[0];
        const da = ((a1 - a0) / n) * Math.PI / 180;
        let last;
        for (let k = 0; k < n; k++) {
          const am = (a0 * Math.PI) / 180 + da * (k + 0.5), w = w0 + (w1 - w0) * (n === 1 ? 0 : k / (n - 1));
          const L = 2 * r * Math.abs(Math.sin(da / 2)) * 1.12 + w * 0.15; // slight overlap hides seams
          const px = cx + r * Math.cos(da / 2) * Math.cos(am), py = cy + r * Math.cos(da / 2) * Math.sin(am);
          let ang = ((am * 180) / Math.PI) + 90; ang = ((ang + 90) % 180 + 180) % 180 - 90; // box is symmetric: keep -90..90
          if (kv.snap) ang = Math.max(-45, Math.min(45, Math.round(ang / 22.5) * 22.5)); // Java-legal angles
          last = addElement(m, `${a[0]}_${k + 1}`, [px - L / 2, py - w / 2, cz - t / 2], [px + L / 2, py + w / 2, cz + t / 2],
            { g, r: 'z:' + +ang.toFixed(2), o: [px, py, cz].join(',') });
        }
        return { kind: '3d', p: center(last), el: last.name };
      }
      // scatter NAME cx cy cz radius count [size=0.5] [seed=1] [spread=xy|xyz]: floating fragments (embers, shards, petals).
      case 'scatter': {
        const v = a.slice(1, 6).map((s, i) => num(s, 'arg ' + (i + 1)));
        if (v.length < 5) throw new Error('scatter NAME cx cy cz radius count [size=0.5 seed=1]');
        const [cx, cy, cz, rad, cnt] = v, sz = +(kv.size ?? 0.5), R = rng(+(kv.seed ?? 1)), g = kv.g || a[0], flat = (kv.spread || 'xy') === 'xy';
        let last;
        for (let k = 0; k < cnt; k++) {
          const ang = R() * Math.PI * 2, d = rad * Math.sqrt(R()), s = sz * (0.5 + R());
          const p = [cx + Math.cos(ang) * d, cy + Math.sin(ang) * d, flat ? cz : cz + (R() - 0.5) * rad];
          last = addElement(m, `${a[0]}_${k + 1}`, p.map((x) => x - s / 2), p.map((x) => x + s / 2), { g });
        }
        return last && { kind: '3d', p: center(last), el: last.name };
      }
      case 'copy': case 'mirror': {
        const [src, dst] = a; const e0 = findElements(m, src)[0];
        if (m.elements.some((e) => e.name === dst)) throw new Error('element "' + dst + '" exists');
        const e = JSON.parse(JSON.stringify(e0)); e.name = dst;
        if (cmd === 'copy') { const d = a.slice(2, 5).map(Number); for (let i = 0; i < 3; i++) { e.from[i] += d[i] || 0; e.to[i] += d[i] || 0; if (e.rot) e.rot.origin[i] += d[i] || 0; } }
        else { const ax = 'xyz'.indexOf(kv.axis || 'x'), c = +(kv.c ?? 8); [e.from[ax], e.to[ax]] = [2 * c - e0.to[ax], 2 * c - e0.from[ax]]; if (e.rot) { e.rot.origin[ax] = 2 * c - e.rot.origin[ax]; if (e.rot.axis !== 'xyz'[ax]) e.rot.angle = -e.rot.angle; } }
        if (kv.g) e.group = kv.g;
        if (kv.uv === 'new') layoutElement(m, e); // otherwise shares texture with source
        m.elements.push(e); return { kind: '3d', p: center(e), el: e.name };
      }
      case 'move': { const d = a.slice(1, 4).map(Number); for (const e of findElements(m, a[0])) for (let i = 0; i < 3; i++) { e.from[i] += d[i]; e.to[i] += d[i]; if (e.rot) e.rot.origin[i] += d[i]; } return; }
      case 'rot': { const [axis, ang] = a[1].split(':'); for (const e of findElements(m, a[0])) e.rot = { axis, angle: num(ang, 'angle'), origin: kv.o ? kv.o.split(',').map(Number) : center(e) }; return; }
      case 'del': { const hit = new Set(findElements(m, a[0])); m.elements = m.elements.filter((e) => !hit.has(e)); return; }
      case 'hide': for (const r of regions(m, a[0])) r.el.hidden = Object.assign(r.el.hidden || {}, { [r.face]: true }); return;
      default: {
        const op = PAINT[cmd];
        if (!op) throw new Error('unknown command "' + cmd + '"');
        if (!a.length) throw new Error(cmd + ' needs a target (element name, name.face or #x,y,w,h)');
        const rs = regions(m, a[0]);
        const P = ctx(m, kv.a != null ? +kv.a : 1);
        op(m, rs, a.slice(1), kv, P, rng(+(kv.seed ?? hashStr(a[0] + cmd))));
        const r = rs[0];
        return r && { kind: 'uv', x: r.rect[0] + r.rect[2] / 2, y: r.rect[1] + r.rect[3] / 2, rect: r.rect, el: r.el && r.el.name, face: r.face };
      }
    }
  }
  function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; }

  // ---------- compositing ----------
  function composite(m) {
    const out = new Uint8ClampedArray(m.tex.w * m.tex.h * 4);
    for (const L of m.layers) {
      const p = L.px;
      for (let i = 0; i < out.length; i += 4) {
        const a = (p[i + 3] / 255) * L.opacity; if (!a) continue;
        for (let j = 0; j < 3; j++) {
          const s = p[i + j], d = out[i + j];
          const b = L.blend === 'multiply' ? (s * d) / 255 : L.blend === 'add' ? Math.min(255, s + d) : L.blend === 'screen' ? 255 - ((255 - s) * (255 - d)) / 255 : s;
          out[i + j] = out[i + 3] ? d + (b - d) * a : s;
        }
        out[i + 3] = L.blend === 'normal' ? Math.max(out[i + 3], a * 255) : out[i + 3];
      }
    }
    return out;
  }

  // ---------- geometry for render ----------
  function rotPoint(p, rot) {
    if (!rot || !rot.angle) return p;
    const t = (rot.angle * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t), o = rot.origin;
    const [x, y, z] = [p[0] - o[0], p[1] - o[1], p[2] - o[2]];
    const r = rot.axis === 'x' ? [x, y * c - z * s, y * s + z * c] : rot.axis === 'y' ? [x * c + z * s, y, -x * s + z * c] : [x * c - y * s, x * s + y * c, z];
    return [r[0] + o[0], r[1] + o[1], r[2] + o[2]];
  }
  // corners in texture order: top-left, top-right, bottom-right, bottom-left (Minecraft face orientation)
  function faceCorners(e, f) {
    const [x0, y0, z0] = e.from, [x1, y1, z1] = e.to;
    const q = {
      north: [[x1, y1, z0], [x0, y1, z0], [x0, y0, z0], [x1, y0, z0]],
      south: [[x0, y1, z1], [x1, y1, z1], [x1, y0, z1], [x0, y0, z1]],
      east: [[x1, y1, z1], [x1, y1, z0], [x1, y0, z0], [x1, y0, z1]],
      west: [[x0, y1, z0], [x0, y1, z1], [x0, y0, z1], [x0, y0, z0]],
      up: [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]],
      down: [[x0, y0, z1], [x1, y0, z1], [x1, y0, z0], [x0, y0, z0]],
    }[f];
    return q.map((p) => rotPoint(p, e.rot));
  }
  function bounds(m) {
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (const e of m.elements) for (const f of FACES) for (const p of faceCorners(e, f)) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p[i]); hi[i] = Math.max(hi[i], p[i]); }
    if (!m.elements.length) return { lo: [0, 0, 0], hi: [16, 16, 16] };
    return { lo, hi };
  }

  // Software z-buffered renderer. Returns {px, w, h, project(p)->[sx,sy]}.
  function render(m, o = {}) {
    const W = o.w || 512, H = o.h || 512, yaw = ((o.yaw ?? 35) * Math.PI) / 180, pitch = ((o.pitch ?? 25) * Math.PI) / 180;
    const tex = o.tex || composite(m), TW = m.tex.w;
    const px = new Uint8ClampedArray(W * H * 4), zb = new Float32Array(W * H).fill(-1e9), ids = o.pick ? new Int32Array(W * H).fill(-1) : null;
    if (o.bg) for (let i = 0; i < px.length; i += 4) { px[i] = o.bg[0]; px[i + 1] = o.bg[1]; px[i + 2] = o.bg[2]; px[i + 3] = 255; }
    const { lo, hi } = bounds(m), c = lo.map((v, i) => (v + hi[i]) / 2);
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const cam = (p) => { const x = p[0] - c[0], y = p[1] - c[1], z = p[2] - c[2]; const x1 = x * cy - z * sy, z1 = x * sy + z * cy; return [x1, y * cp - z1 * sp, y * sp + z1 * cp]; };
    // fit the projected bounding box of this view, not the 3D diagonal: tall thin weapons fill the frame
    let ext = [1e-3, 1e-3];
    for (const e of m.elements) for (const f of FACES) for (const p of faceCorners(e, f)) { const q = cam(p); ext = [Math.max(ext[0], Math.abs(q[0])), Math.max(ext[1], Math.abs(q[1]))]; }
    if (!m.elements.length) ext = [8, 8];
    const sc = Math.min((W * 0.45) / ext[0], (H * 0.45) / ext[1]) * (o.zoom || 1);
    const project = (p) => { const q = cam(p); return [W / 2 + q[0] * sc + (o.panX || 0), H / 2 - q[1] * sc + (o.panY || 0), q[2]]; };
    const light = [-0.45, 0.8, -0.4];
    m.elements.forEach((e, ei) => FACES.forEach((f, fi) => {
      const uv = e.uv[f]; if (!uv || (e.hidden && e.hidden[f])) return;
      const P = faceCorners(e, f).map(project);
      const n = rotPoint(NORMAL[f], e.rot && { ...e.rot, origin: [0, 0, 0] });
      const shade = 0.72 + 0.28 * Math.max(0, n[0] * light[0] + n[1] * light[1] + n[2] * light[2]);
      const T = [[uv[0], uv[1]], [uv[0] + uv[2], uv[1]], [uv[0] + uv[2], uv[1] + uv[3]], [uv[0], uv[1] + uv[3]]];
      tri(P[0], P[1], P[2], T[0], T[1], T[2]); tri(P[0], P[2], P[3], T[0], T[2], T[3]);
      function tri(a, b, d, ta, tb, td) {
        const area = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]);
        if (area < 1e-6) return; // back-face cull; a plane's two faces point opposite ways, so each side shows exactly one
        const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], d[0]))), x1 = Math.min(W - 1, Math.ceil(Math.max(a[0], b[0], d[0])));
        const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], d[1]))), y1 = Math.min(H - 1, Math.ceil(Math.max(a[1], b[1], d[1])));
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
          const X = x + 0.5, Y = y + 0.5;
          const w0 = ((b[0] - X) * (d[1] - Y) - (b[1] - Y) * (d[0] - X)) / area, w1 = ((d[0] - X) * (a[1] - Y) - (d[1] - Y) * (a[0] - X)) / area, w2 = 1 - w0 - w1;
          if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) continue;
          const z = w0 * a[2] + w1 * b[2] + w2 * d[2], zi = y * W + x;
          if (z <= zb[zi]) continue; // larger z = closer to the viewer
          const u = Math.min(uv[0] + uv[2] - 1, Math.floor(w0 * ta[0] + w1 * tb[0] + w2 * td[0])), v = Math.min(uv[1] + uv[3] - 1, Math.floor(w0 * ta[1] + w1 * tb[1] + w2 * td[1]));
          const ti = (v * TW + u) * 4; if (tex[ti + 3] < 128) continue;
          zb[zi] = z;
          const pi = zi * 4; px[pi] = tex[ti] * shade; px[pi + 1] = tex[ti + 1] * shade; px[pi + 2] = tex[ti + 2] * shade; px[pi + 3] = 255;
          if (ids) ids[zi] = ei * 6 + fi;
        }
      }
    }));
    // pick(x, y) -> {el, face} under a screen pixel (needs o.pick)
    const pick = (x, y) => { if (!ids) return null; const v = ids[(y | 0) * W + (x | 0)]; return v < 0 ? null : { el: m.elements[Math.floor(v / 6)].name, group: m.elements[Math.floor(v / 6)].group, face: FACES[v % 6] }; };
    return { px, w: W, h: H, project, pick };
  }

  // ---------- export ----------
  const DISPLAY = {
    handheld: { thirdperson_righthand: { rotation: [0, -90, 55], translation: [0, 4, 0.5], scale: [0.85, 0.85, 0.85] },
      thirdperson_lefthand: { rotation: [0, 90, -55], translation: [0, 4, 0.5], scale: [0.85, 0.85, 0.85] },
      firstperson_righthand: { rotation: [0, -90, 25], translation: [1.13, 3.2, 1.13], scale: [0.68, 0.68, 0.68] },
      firstperson_lefthand: { rotation: [0, 90, -25], translation: [1.13, 3.2, 1.13], scale: [0.68, 0.68, 0.68] },
      gui: { rotation: [0, 0, -45], scale: [0.5, 0.5, 0.5] }, ground: { translation: [0, 2, 0], scale: [0.5, 0.5, 0.5] } },
  };
  function javaModel(m, o = {}) {
    const W = m.tex.w, H = m.tex.h, ns = o.texture || 'modelkit:item/' + m.name;
    const warn = [];
    const elements = m.elements.map((e) => {
      const el = { name: e.name, from: e.from, to: e.to, faces: {} };
      if (e.rot && e.rot.angle) {
        if (![-45, -22.5, 0, 22.5, 45].includes(e.rot.angle)) warn.push(e.name + ': Java only allows ±22.5/45° (Blockbench export keeps it)');
        el.rotation = { angle: e.rot.angle, axis: e.rot.axis, origin: e.rot.origin };
      }
      for (const f of FACES) { const u = e.uv[f]; if (!u || (e.hidden && e.hidden[f])) continue;
        el.faces[f] = { uv: [u[0] * 16 / W, u[1] * 16 / H, (u[0] + u[2]) * 16 / W, (u[1] + u[3]) * 16 / H].map((v) => +v.toFixed(4)), texture: '#0' }; }
      if ([...e.from, ...e.to].some((v) => v < -16 || v > 32)) warn.push(e.name + ': outside Java’s -16..32 range');
      return el;
    });
    return { json: { credits: 'Made with ModelKit', texture_size: [W, H], textures: { 0: ns, particle: ns }, elements, display: DISPLAY[o.display || 'handheld'] }, warnings: warn };
  }
  function uuid(seed) { const r = rng(hashStr(seed)); return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => { const v = Math.floor(r() * 16); return (ch === 'x' ? v : (v & 3) | 8).toString(16); }); }
  function bbmodel(m, pngDataUrl) {
    const elements = m.elements.map((e) => {
      const rotation = [0, 0, 0]; if (e.rot) rotation['xyz'.indexOf(e.rot.axis)] = e.rot.angle;
      const faces = {};
      for (const f of FACES) { const u = e.uv[f]; faces[f] = u && !(e.hidden && e.hidden[f]) ? { uv: [u[0], u[1], u[0] + u[2], u[1] + u[3]], texture: 0 } : { uv: [0, 0, 0, 0], texture: null }; }
      return { name: e.name, type: 'cube', box_uv: false, rescale: false, from: e.from, to: e.to, origin: e.rot ? e.rot.origin : e.from, rotation, faces, uuid: uuid(m.name + e.name) };
    });
    const outliner = []; const groups = {};
    m.elements.forEach((e, i) => {
      if (!e.group) return outliner.push(elements[i].uuid);
      if (!groups[e.group]) { groups[e.group] = { name: e.group, origin: m.groups[e.group].origin, uuid: uuid(m.name + '/g/' + e.group), export: true, isOpen: true, children: [] }; outliner.push(groups[e.group]); }
      groups[e.group].children.push(elements[i].uuid);
    });
    return { meta: { format_version: '4.5', model_format: 'java_block', box_uv: false }, name: m.name, resolution: { width: m.tex.w, height: m.tex.h },
      elements, outliner, textures: [{ name: m.name + '.png', id: '0', width: m.tex.w, height: m.tex.h, uv_width: m.tex.w, uv_height: m.tex.h, source: pngDataUrl, uuid: uuid(m.name + '/tex') }],
      display: DISPLAY.handheld };
  }

  // Quality check: catches invisible parts, flat faces, floating parts and Java export problems.
  function lint(m) {
    const out = [], tex = composite(m), W = m.tex.w;
    for (const e of m.elements) {
      let painted = 0, faces = 0;
      for (const [f, u] of Object.entries(e.uv)) {
        if (e.hidden && e.hidden[f]) continue; faces++;
        const cols = new Set(); let any = false;
        for (let y = u[1]; y < u[1] + u[3]; y++) for (let x = u[0]; x < u[0] + u[2]; x++) { const i = (y * W + x) * 4; if (tex[i + 3]) { any = true; cols.add((tex[i] << 16) | (tex[i + 1] << 8) | tex[i + 2]); } }
        if (any) painted++;
        const area = u[2] * u[3];
        if (any && area >= 16 && cols.size < (area >= 100 ? 3 : 2)) out.push(`flat: ${e.name}.${f}`);
      }
      if (!painted) out.push(`invisible: ${e.name} has no painted faces`);
      else if (painted < faces) out.push(`holes: ${e.name} has ${faces - painted} unpainted face(s)`);
    }
    const box = (e) => { const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const f of FACES) for (const p of faceCorners(e, f)) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p[i]); hi[i] = Math.max(hi[i], p[i]); } return [lo, hi]; };
    const B = m.elements.map(box), touch = (a, b) => [0, 1, 2].every((i) => a[0][i] <= b[1][i] + 0.05 && b[0][i] <= a[1][i] + 0.05);
    m.elements.forEach((e, i) => {
      if (m.elements.length < 2 || /_\d+$/.test(e.name) && m.elements.some((o, j) => j !== i && o.group === e.group && o.group)) return; // generated fragments/segments are fine
      if (!m.elements.some((o, j) => j !== i && touch(B[i], B[j]))) out.push(`floating: ${e.name} touches no other part`);
    });
    for (const w of javaModel(m).warnings) out.push('java: ' + w.replace(/:.*/, '') + (w.includes('range') ? ' outside -16..32' : ' angle not ±22.5/45 (use snap=1)'));
    // collapse generated segments: "flat: frost_3.up" x13 -> "flat: frost_* (13)"; keeps the reply short
    const seen = new Map();
    for (const l of out) { const k = l.replace(/_\d+(\.\w+)?/, '_*').replace(/\.(up|down)$/, '.ends').replace(/\.(north|south|east|west)$/, '.sides'); seen.set(k, (seen.get(k) || 0) + 1); }
    return [...seen].map(([k, n]) => (n > 1 ? `${k} (${n})` : k));
  }

  // Compact text summary for agents (cheap to read).
  function summary(m) {
    const f = (v) => v.map((n) => +n.toFixed(2)).join(' ');
    const lines = [`model ${m.name} tex ${m.tex.w}x${m.tex.h} density ${m.density} layers ${m.layers.map((l) => l.name + (l === m.layer ? '*' : '')).join(',') || '-'}`,
      'ramps ' + (Object.entries(m.ramps).map(([k, r]) => k + '[' + r.length + ']').join(' ') || '-')];
    for (const e of m.elements) lines.push(`${e.name}${e.group ? ' g=' + e.group : ''} ${f(e.from)} -> ${f(e.to)}${e.rot ? ` r=${e.rot.axis}:${e.rot.angle}` : ''} faces ${Object.entries(e.uv).map(([k, u]) => k[0] + ':' + u[2] + 'x' + u[3]).join(' ')}`);
    return lines.join('\n');
  }

  return { createModel, run, composite, render, javaModel, bbmodel, summary, lint, PRESETS: Object.keys(PRESETS), autoRamp, toHex, FACES, PAINT_OPS: Object.keys(PAINT) };
});
