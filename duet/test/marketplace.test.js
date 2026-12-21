'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const os = require('os'); const path = require('path');
const M = require('../src/core/marketplace');
const index = JSON.parse(fs.readFileSync(path.join(__dirname, '../marketplace/index.json'), 'utf8'));
const BASE = 'https://example.test/duet/marketplace/index.json';
const fakeFetch = files => async url => {
  const rel = url.replace('https://example.test/duet/marketplace/', '');
  return rel in files ? { ok: true, text: async () => files[rel] } : { ok: false, status: 404 };
};
const real = Object.fromEntries([['index.json', JSON.stringify(index)], ...index.mods.map(m => [m.file, fs.readFileSync(path.join(__dirname, '../marketplace', m.file), 'utf8')])]);

test('bundled index is valid, hashes match, mods load', () => {
  const mods = M.parseIndex(index);
  assert.strictEqual(mods.length, index.mods.length);
  for (const m of mods) {
    assert.strictEqual(M.sha256(real[m.file]), m.sha256, m.id);
    const mod = require(path.join(__dirname, '../marketplace', m.file));
    assert.strictEqual(mod.id, m.id);
    assert.ok(mod.beforeSend({ prompt: 'x', rawPrompt: 'x', role: 'main' }).prompt.startsWith('x'));
  }
});

test('install, list, update flag, uninstall', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mods-'));
  const f = fakeFetch(real);
  const [first] = await M.list(f, BASE, dir);
  await M.install(f, BASE, dir, first);
  assert.ok(fs.existsSync(path.join(dir, `market-${first.id}.js`)));
  assert.strictEqual((await M.list(f, BASE, dir))[0].installed, '1.0.0');
  M.uninstall(dir, first.id);
  assert.ok(!fs.existsSync(path.join(dir, `market-${first.id}.js`)));
});

test('rejects tampered files and outside urls', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mods-'));
  const mod = M.parseIndex(index)[0];
  await assert.rejects(M.install(fakeFetch({ ...real, [mod.file]: 'evil()' }), BASE, dir, mod), /Checksum/);
  assert.throws(() => M.fileUrl(BASE, 'https://evil.test/x.js'), /outside/);
  assert.strictEqual(M.parseIndex({ mods: [{ id: 'x1', file: '../../etc.js', sha256: 'a'.repeat(64) }] }).length, 0);
});
