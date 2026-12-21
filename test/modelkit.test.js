'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const MK = require('../modelkit/core');

const run = (src) => { const m = MK.createModel(); const r = MK.run(m, src); return { m, r }; };

test('elements get non-overlapping box-UV blocks', () => {
  const { m, r } = run('density 2\nel a 0 0 0 4 8 2\nel b 0 0 0 16 2 16\nel c 0 0 0 1 1 1');
  assert.deepStrictEqual(r.errors, []);
  const rects = m.elements.flatMap((e) => Object.values(e.uv));
  for (const [x, y, w, h] of rects) assert.ok(x >= 0 && y >= 0 && x + w <= m.tex.w && y + h <= m.tex.h);
  const [a, b] = m.elements;
  assert.deepStrictEqual(a.uv.north.slice(2), [8, 16]);
  const overlap = (p, q) => p[0] < q[0] + q[2] && q[0] < p[0] + p[2] && p[1] < q[1] + q[3] && q[1] < p[1] + p[3];
  for (const p of Object.values(a.uv)) for (const q of Object.values(b.uv)) assert.ok(!overlap(p, q));
});

test('errors carry line numbers and do not stop the script', () => {
  const { m, r } = run('el a 0 0 0 1 1 1\nfill nope #fff\nbogus\nfill a #ff0000');
  assert.deepStrictEqual(r.errors.map((e) => e.line), [2, 3]);
  const px = MK.composite(m), u = m.elements[0].uv.north;
  assert.deepStrictEqual([...px.slice((u[1] * m.tex.w + u[0]) * 4, (u[1] * m.tex.w + u[0]) * 4 + 4)], [255, 0, 0, 255]);
});

test('auto shade moves each pixel along its own ramp', () => {
  const { m } = run('density 1\npalette g #100000 #200000 #300000\npalette b #000010 #000020 #000030\nel a 0 0 0 2 2 2\nel c 4 0 0 6 2 2\nfill a g.1\nfill c b.1\nshade a,c');
  const px = MK.composite(m), at = (e, f) => { const u = m.elements[e].uv[f]; const i = (u[1] * m.tex.w + u[0]) * 4; return [...px.slice(i, i + 3)]; };
  assert.deepStrictEqual(at(0, 'up'), [0x30, 0, 0]);
  assert.deepStrictEqual(at(1, 'up'), [0, 0, 0x30]);
  assert.deepStrictEqual(at(1, 'down'), [0, 0, 0x10]);
});

test('java export: uv scaled to 16, rotations kept, invalid angle warned', () => {
  const { m } = run('el a 0 0 0 16 16 16 r=z:22.5\nel b 0 0 0 1 1 1 r=y:30');
  const { json, warnings } = MK.javaModel(m);
  assert.deepStrictEqual(json.texture_size, [m.tex.w, m.tex.h]);
  assert.ok(json.elements[0].faces.north.uv.every((v) => v >= 0 && v <= 16));
  assert.deepStrictEqual(json.elements[0].rotation, { angle: 22.5, axis: 'z', origin: [8, 8, 8] });
  assert.strictEqual(warnings.length, 1);
});

test('mirror shares texture and flips position', () => {
  const { m } = run('el a 2 0 0 4 1 1\nmirror a b axis=x c=8');
  assert.deepStrictEqual(m.elements[1].from, [12, 0, 0]);
  assert.deepStrictEqual(m.elements[1].uv, m.elements[0].uv);
});

test('renders and exports a grouped bbmodel', () => {
  const { m, r } = run('density 2\npalette g #301000 #805010 #d0a020 #fff0a0\nel a 0 0 0 4 4 4 g=grp\nel p 0 4 2 4 8 2\nfill a,p g.2\nnoise a g\nshade a,p\nbevel a\nmeander a.sides g.1\ngem a.up g 1 1 6 6');
  assert.deepStrictEqual(r.errors, []);
  const img = MK.render(m, { w: 64, h: 64 });
  assert.ok(img.px.some((v, i) => i % 4 === 3 && v === 255));
  const bb = MK.bbmodel(m, 'data:image/png;base64,');
  assert.strictEqual(bb.elements.length, 2);
  assert.ok(bb.outliner.some((g) => g.name === 'grp'));
});

test('server: run, state, undo per agent', async () => {
  const { start } = require('../modelkit/server');
  const { server, url } = await start(0);
  try {
    const post = (p, b) => fetch(url + p, { method: 'POST', body: b }).then((r) => r.text());
    assert.strictEqual(await post('/run?agent=a', 'el x 0 0 0 1 1 1'), 'ok 1 ops');
    assert.match(await post('/run?agent=b', 'el y 0 0 0 1 1 1\nfill zz #fff'), /line 2: no element/);
    await post('/undo?agent=a');
    const state = await fetch(url + '/state').then((r) => r.text());
    assert.ok(!/^x /m.test(state) && /^y /m.test(state));
    assert.strictEqual((await fetch(url + '/sheet.png')).headers.get('content-type'), 'image/png');
  } finally { server.close(); }
});

test('taper narrows toward the tip and bends; arc follows the circle', () => {
  const { m, r } = run('taper t 0 0 0 4 10 2 n=5 end=0.2 bend=3\narc c 0 0 0 10 0 180 n=6 w=2 w2=1\nfill t #fff\nfill c #fff');
  assert.deepStrictEqual(r.errors, []);
  const t = m.elements.filter((e) => e.group === 't');
  assert.strictEqual(t.length, 5);
  const width = (e) => e.to[0] - e.from[0];
  assert.ok(width(t[0]) > width(t[4]) && Math.abs(width(t[4]) - 0.8) < 1e-9);
  assert.ok(t[4].from[0] > t[0].from[0] + 2); // bent to +x
  const c = m.elements.filter((e) => e.group === 'c');
  assert.strictEqual(c.length, 6);
  for (const e of c) { const mid = [(e.from[0] + e.to[0]) / 2, (e.from[1] + e.to[1]) / 2]; const d = Math.hypot(...mid); assert.ok(d > 9 && d < 10.01, 'segment centre near radius'); assert.ok(e.rot && e.rot.axis === 'z'); }
});
