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

test('highlight passes brighten rims and ridge, darken ao edge', () => {
  const { m, r } = run('density 1\npalette g #000010 #000020 #000030 #000040 #000050\nel a 0 0 0 5 5 1\nfill a.north g.2\nedgelight a.north g k=2\nao a.north g sides=b w=1\nridge a.south g\nglint a.south #ffffff n=1');
  assert.deepStrictEqual(r.errors, []);
  const px = MK.composite(m), u = m.elements[0].uv.north, at = (x, y) => px[((u[1] + y) * m.tex.w + u[0] + x) * 4 + 2];
  assert.strictEqual(at(1, 0), 0x50); // top rim lit
  assert.strictEqual(at(2, 4), 0x20); // bottom darkened
});

test('lint flags invisible, flat and floating parts; arc snap keeps Java angles', () => {
  const { m } = run('density 2\nel a 0 0 0 4 4 4\nel b 20 20 20 22 22 22\nfill a #808080\narc c 0 0 0 8 0 180 n=6 snap=1\nfill c #fff\nnoise c');
  const l = MK.lint(m).join('\n');
  assert.match(l, /invisible: b/);
  assert.match(l, /flat: a\.sides/);
  assert.match(l, /floating: b/);
  assert.ok(!/java:.*c_/.test(l));
  for (const e of m.elements.filter((x) => x.group === 'c')) assert.ok([-45, -22.5, 0, 22.5, 45].includes(e.rot.angle));
});

test('scatter makes grouped fragments within the radius', () => {
  const { m, r } = run('scatter sparks 8 8 8 4 10 size=0.5 seed=3');
  assert.deepStrictEqual(r.errors, []);
  const f = m.elements.filter((e) => e.group === 'sparks');
  assert.strictEqual(f.length, 10);
  for (const e of f) assert.ok(Math.hypot((e.from[0] + e.to[0]) / 2 - 8, (e.from[1] + e.to[1]) / 2 - 8) <= 4.01);
});

test('presets, one-line macros and cut', () => {
  const { m, r } = run('density 1\npreset gold ruby\ndef stud = el s_%1 %1 0 0 %2 1 1 | fill s_%1 gold.3\nuse stud 0 1\nuse stud 2.5 3\nfill s_2.5.up #fff\nuse missing\nel p 0 0 8 8 8 8\nfill p ruby.3\ncut p.north shape=point');
  assert.deepStrictEqual(r.errors.map((e) => e.line), [7]);
  assert.deepStrictEqual(m.elements.map((e) => e.name), ['s_0', 's_2.5', 'p']);
  assert.strictEqual(m.ramps.gold.length, 7);
  const px = MK.composite(m), u = m.elements[2].uv.north, a = (x, y) => px[((u[1] + y) * m.tex.w + u[0] + x) * 4 + 3];
  assert.strictEqual(a(0, 0), 0);   // tip corner removed
  assert.strictEqual(a(3, 0), 255); // tip centre kept
  assert.strictEqual(a(0, 7), 255); // base kept
});
