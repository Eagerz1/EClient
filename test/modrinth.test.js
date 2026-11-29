'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const AdmZip = require('adm-zip');
const { makePaths } = require('../src/core/paths');
const { mapHit, pickVersion, packFileTasks, extractOverrides, installModpack, safeJoin } = require('../src/core/modrinth');

const sha1 = (b) => crypto.createHash('sha1').update(b).digest('hex');

test('mapHit keeps supported versions and flags installable loaders', () => {
  const hit = { project_id: 'abc', slug: 'pack', title: 'Pack', author: 'me', description: 'd', downloads: 5,
    categories: ['fabric', 'technology'], versions: ['1.9.4', '1.20.1', '1.21.1', '24w10a'], icon_url: 'https://cdn.modrinth.com/i.png', gallery: [] };
  const m = mapHit(hit);
  assert.strictEqual(m.gameVersion, '1.21.1');
  assert.deepStrictEqual(m.loaders, ['fabric']);
  assert.strictEqual(m.installable, true);
  assert.strictEqual(m.url, 'https://modrinth.com/modpack/pack');
  assert.strictEqual(mapHit({ ...hit, versions: ['1.10.2'] }), null);
  assert.strictEqual(mapHit({ ...hit, categories: ['forge'] }).installable, true);
  assert.strictEqual(mapHit({ ...hit, categories: ['technology'] }).installable, false);
});

test('pickVersion: newest release on a supported version with a known loader', () => {
  const v = (id, gv, loaders, date) => ({ id, game_versions: gv, loaders, date_published: date, files: [{ filename: `${id}.mrpack` }] });
  const picked = pickVersion([
    v('old', ['1.20.1'], ['fabric'], '2024-01-01'),
    v('forge', ['1.20.1'], ['forge'], '2025-04-01'),
    v('other', ['1.20.1'], ['liteloader'], '2025-08-01'),
    v('unsupported', ['1.10.2'], ['fabric'], '2025-07-01'),
    v('new', ['1.21.1'], ['quilt'], '2025-05-01'),
  ]);
  assert.strictEqual(picked.id, 'new');
  assert.strictEqual(pickVersion([v('f', ['1.20.1'], ['liteloader'], '2025-01-01')]), null);
});

test('packFileTasks: skips server-only files, rejects bad hosts and path traversal', () => {
  const root = path.resolve('/game');
  const f = (p, url, env) => ({ path: p, downloads: [url], hashes: { sha1: 'x' }, fileSize: 1, env });
  const tasks = packFileTasks({ files: [
    f('mods/a.jar', 'https://cdn.modrinth.com/a.jar'),
    f('mods/server.jar', 'https://cdn.modrinth.com/s.jar', { client: 'unsupported', server: 'required' }),
  ] }, root);
  assert.deepStrictEqual(tasks.map((t) => t.path), [path.join(root, 'mods', 'a.jar')]);
  assert.throws(() => packFileTasks({ files: [f('mods/b.jar', 'https://evil.example/b.jar')] }, root), /No allowed download/);
  assert.throws(() => packFileTasks({ files: [f('../escape.jar', 'https://cdn.modrinth.com/e.jar')] }, root), /Unsafe path/);
  assert.throws(() => safeJoin(root, '/etc/passwd'), /Unsafe path/);
});

test('extractOverrides: client-overrides win, traversal refused', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecl-ovr-'));
  try {
    const zip = new AdmZip();
    zip.addFile('overrides/config/a.txt', Buffer.from('base'));
    zip.addFile('client-overrides/config/a.txt', Buffer.from('client'));
    zip.addFile('overrides/options.txt', Buffer.from('opts'));
    extractOverrides(zip, dir);
    assert.strictEqual(fs.readFileSync(path.join(dir, 'config/a.txt'), 'utf8'), 'client');
    assert.strictEqual(fs.readFileSync(path.join(dir, 'options.txt'), 'utf8'), 'opts');
    const bad = new AdmZip();
    bad.addFile('overrides/x', Buffer.from('x'));
    bad.getEntries()[0].entryName = 'overrides/../../evil.txt';
    assert.throws(() => extractOverrides(bad, dir), /Unsafe path/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('installModpack end to end (Modrinth + Fabric meta faked)', async () => {
  const mod = Buffer.from('mod-jar');
  const pack = new AdmZip();
  pack.addFile('modrinth.index.json', Buffer.from(JSON.stringify({
    formatVersion: 1, game: 'minecraft', versionId: '1.0', name: 'Test Pack',
    files: [{ path: 'mods/cool.jar', hashes: { sha1: sha1(mod) }, downloads: ['https://cdn.modrinth.com/data/x/cool.jar'], fileSize: mod.length }],
    dependencies: { minecraft: '1.21.1', 'fabric-loader': '0.16.9' },
  })));
  pack.addFile('overrides/config/pack.cfg', Buffer.from('cfg'));
  const mrpack = pack.toBuffer();
  const profile = { id: 'fabric-loader-0.16.9-1.21.1', inheritsFrom: '1.21.1', mainClass: 'net.fabricmc.loader.impl.launch.knot.KnotClient', libraries: [] };

  const routes = {
    'https://api.modrinth.com/v2/project/P1': { title: 'Test Pack', slug: 'test-pack', icon_url: null },
    'https://api.modrinth.com/v2/project/P1/version': [{ id: 'V1', game_versions: ['1.21.1'], loaders: ['fabric'], date_published: '2025-01-01',
      files: [{ primary: true, filename: 'test.mrpack', url: 'https://cdn.modrinth.com/data/P1/test.mrpack', hashes: { sha1: sha1(mrpack) }, size: mrpack.length }] }],
    'https://meta.fabricmc.net/v2/versions/loader/1.21.1/0.16.9/profile/json': profile,
    'https://cdn.modrinth.com/data/P1/test.mrpack': mrpack,
    'https://cdn.modrinth.com/data/x/cool.jar': mod,
  };
  const realFetch = global.fetch;
  const seen = [];
  global.fetch = async (url) => {
    seen.push(String(url));
    const body = routes[String(url)];
    if (!body) return new Response('nope', { status: 404 });
    return new Response(Buffer.isBuffer(body) ? body : JSON.stringify(body), { status: 200 });
  };
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ecl-pack-'));
  try {
    const paths = makePaths(root);
    const out = await installModpack(paths, 'P1');
    assert.strictEqual(out.versionId, profile.id);
    assert.strictEqual(out.gameDir, paths.instance('modpack-test-pack'));
    assert.strictEqual(fs.readFileSync(path.join(out.gameDir, 'mods/cool.jar'), 'utf8'), 'mod-jar');
    assert.strictEqual(fs.readFileSync(path.join(out.gameDir, 'config/pack.cfg'), 'utf8'), 'cfg');
    assert.strictEqual(JSON.parse(fs.readFileSync(paths.versionJson(profile.id))).inheritsFrom, '1.21.1');
    // Second run with the same pack version is a no-op (no new downloads).
    const before = seen.length;
    await installModpack(paths, 'P1');
    assert.strictEqual(seen.length - before, 2); // only the two metadata lookups
  } finally {
    global.fetch = realFetch;
    fs.rmSync(root, { recursive: true, force: true });
  }
});
