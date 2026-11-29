'use strict';
// End-to-end install against a local fake "Mojang" server.
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const AdmZip = require('adm-zip');
const { makePaths } = require('../src/core/paths');
const { installVersion, listInstalled } = require('../src/core/install');

const sha1 = (b) => crypto.createHash('sha1').update(b).digest('hex');

test('installs a legacy version: jar, natives, virtual assets', async () => {
  const zip = new AdmZip();
  zip.addFile('liblwjgl64.so', Buffer.from('native'));
  zip.addFile('META-INF/MANIFEST.MF', Buffer.from('x'));
  const nativesJar = zip.toBuffer();
  const clientJar = Buffer.from('client-jar');
  const sound = Buffer.from('ogg-data');
  const files = { '/natives.jar': nativesJar, '/client.jar': clientJar };
  files[`/${sha1(sound).slice(0, 2)}/${sha1(sound)}`] = sound;

  const server = http.createServer((req, res) => {
    const body = files[req.url];
    if (!body) { res.statusCode = 404; return res.end(); }
    res.end(body);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;

  const index = Buffer.from(JSON.stringify({ virtual: true, objects: { 'sounds/step.ogg': { hash: sha1(sound), size: sound.length } } }));
  files['/index.json'] = index;
  const version = Buffer.from(JSON.stringify({
    id: '1.7.10', mainClass: 'net.minecraft.client.main.Main', minecraftArguments: '--username ${auth_player_name}',
    assetIndex: { id: 'legacy', url: `${base}/index.json`, sha1: sha1(index) },
    downloads: { client: { url: `${base}/client.jar`, sha1: sha1(clientJar), size: clientJar.length } },
    libraries: [{ name: 'org.lwjgl.lwjgl:lwjgl-platform:2.9.1', natives: { linux: 'natives-linux' }, extract: { exclude: ['META-INF/'] },
      downloads: { classifiers: { 'natives-linux': { path: 'lwjgl-natives.jar', url: `${base}/natives.jar`, sha1: sha1(nativesJar), size: nativesJar.length } } } }],
  }));
  files['/1.7.10.json'] = version;

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'eclient-'));
  const paths = makePaths(root);
  const manifest = { versions: [{ id: '1.7.10', url: `${base}/1.7.10.json`, sha1: sha1(version) }] };
  const ctx = { os: 'linux', arch: 'x64', is64: true, osVersion: '', features: {} };

  // Point asset downloads at the local server.
  const realFetch = global.fetch;
  global.fetch = (url, o) => realFetch(String(url).replace('https://resources.download.minecraft.net', base), o);
  try {
    const out = await installVersion(paths, '1.7.10', { manifest, ctx });
    assert.ok(fs.existsSync(path.join(paths.natives('1.7.10'), 'liblwjgl64.so')));
    assert.ok(!fs.existsSync(path.join(paths.natives('1.7.10'), 'META-INF')));
    assert.strictEqual(fs.readFileSync(paths.versionJar('1.7.10'), 'utf8'), 'client-jar');
    assert.strictEqual(fs.readFileSync(path.join(paths.assets, 'virtual', 'legacy', 'sounds', 'step.ogg'), 'utf8'), 'ogg-data');
    assert.deepStrictEqual(out.classpath, [paths.versionJar('1.7.10')]);
    assert.ok(listInstalled(paths).has('1.7.10'));
  } finally {
    global.fetch = realFetch;
    server.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
