'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { eraOf, groupManifest, requiredJava } = require('../src/core/versions');
const { isAllowed } = require('../src/core/rules');
const { mavenPath, makePaths } = require('../src/core/paths');
const { resolveLibraries, mergeInherited } = require('../src/core/install');
const { buildLaunchCommand } = require('../src/core/launch');
const { offlineUuid, offlineAccount } = require('../src/core/auth');

const linux = { os: 'linux', arch: 'x64', is64: true, osVersion: '6', features: {} };
const win = { ...linux, os: 'windows' };
const paths = makePaths('/data');

test('supported version ranges', () => {
  const yes = { '1.7.2': 'legacy', '1.7.10': 'legacy', '1.8': 'legacy', '1.8.9': 'legacy',
    '1.12': 'modern', '1.12.2': 'modern', '1.16.5': 'modern', '1.21': 'modern', '1.21.11': 'modern',
    '1.26': 'next', '1.26.1': 'next', '26.1': 'next', '26.2.1': 'next' };
  for (const [id, era] of Object.entries(yes)) assert.strictEqual(eraOf(id), era, id);
  for (const id of ['1.6.4', '1.9', '1.10.2', '1.11.2', '1.22', '25w14a', '1.21.5-pre1', 'b1.7.3']) assert.strictEqual(eraOf(id), null, id);
});

test('groupManifest keeps releases only, newest first', () => {
  const m = { versions: ['1.8.9', '1.7.10', '1.21.4', '1.12.2', '1.21.10', '26.1', '1.9', '24w01a'].map((id) => ({ id, type: id.includes('w') ? 'snapshot' : 'release', url: 'u' })) };
  const g = groupManifest(m, { installed: new Set(['1.8.9']) });
  assert.deepStrictEqual(g.map((x) => x.id), ['next', 'modern', 'legacy']);
  assert.deepStrictEqual(g[1].versions.map((v) => v.id), ['1.21.10', '1.21.4', '1.12.2']);
  assert.strictEqual(g[2].versions[0].installed, true);
  assert.ok('releaseTime' in g[2].versions[0]);
});

test('java requirement defaults to 8', () => {
  assert.deepStrictEqual(requiredJava({}), { major: 8, component: 'jre-legacy' });
  assert.strictEqual(requiredJava(require('./fixtures/modern-1.21.json')).major, 21);
});

test('rules: last match wins', () => {
  const r = [{ action: 'allow' }, { action: 'disallow', os: { name: 'osx' } }];
  assert.ok(isAllowed(r, linux));
  assert.ok(!isAllowed(r, { ...linux, os: 'osx' }));
  assert.ok(!isAllowed([{ action: 'allow', os: { name: 'windows' } }], linux));
});

test('mavenPath', () => {
  assert.strictEqual(mavenPath('net.fabricmc:fabric-loader:0.16.9'), 'net/fabricmc/fabric-loader/0.16.9/fabric-loader-0.16.9.jar');
  assert.strictEqual(mavenPath('org.lwjgl:lwjgl:3.3.3:natives-linux'), 'org/lwjgl/lwjgl/3.3.3/lwjgl-3.3.3-natives-linux.jar');
});

test('legacy libraries: natives split out, os rules applied', () => {
  const v = require('./fixtures/legacy-1.8.9.json');
  const l = resolveLibraries(v, paths, linux);
  assert.strictEqual(l.classpath.length, 1); // twitch disallowed on linux
  assert.match(l.natives[0].file, /natives-linux\.jar$/);
  const w = resolveLibraries(v, paths, win);
  assert.strictEqual(w.classpath.length, 2);
  assert.match(w.natives[0].file, /natives-windows-64\.jar$/);
});

test('modern libraries: classifier natives stay on classpath for this os only', () => {
  const l = resolveLibraries(require('./fixtures/modern-1.21.json'), paths, linux);
  assert.strictEqual(l.classpath.length, 2);
  assert.ok(l.classpath.some((p) => p.endsWith('natives-linux.jar')));
  assert.ok(!l.classpath.some((p) => p.endsWith('natives-windows.jar')));
});

test('offline uuid matches Java UUID.nameUUIDFromBytes', () => {
  assert.strictEqual(offlineUuid('Notch'), 'b50ad385-829d-3141-a216-7e7d7539ba7f');
  assert.strictEqual(offlineUuid('Steve_Builds'), 'd314e668-a486-38d0-a846-96dcdff7a88f');
});

const base = { paths, account: offlineAccount('Notch'), java: 'java', memoryMb: 3072, gameDir: '/data/instances/x' };

test('legacy launch command', () => {
  const version = require('./fixtures/legacy-1.8.9.json');
  const cmd = buildLaunchCommand({ ...base, version, classpath: ['/a.jar', '/b.jar'], ctx: linux });
  const a = cmd.args;
  assert.deepStrictEqual(a.slice(0, 2), ['-Xmx3072M', '-Xms512M']);
  assert.ok(a.includes(`-Djava.library.path=${path.join('/data', 'versions', '1.8.9', 'natives')}`));
  assert.strictEqual(a[a.indexOf('-cp') + 1], '/a.jar:/b.jar');
  assert.strictEqual(a[a.indexOf('--username') + 1], 'Notch');
  assert.strictEqual(a[a.indexOf('--uuid') + 1], 'b50ad385829d3141a2167e7d7539ba7f');
  assert.ok(!a.join(' ').includes('${'), 'all placeholders filled');
});

test('modern launch command honours rules and logging', () => {
  const version = require('./fixtures/modern-1.21.json');
  const cmd = buildLaunchCommand({ ...base, version, classpath: ['/a.jar', '/b.jar'], ctx: win, logConfig: '/data/log.xml' });
  const a = cmd.args;
  assert.ok(!a.includes('-XstartOnFirstThread'));
  assert.ok(!a.includes('--demo'));
  assert.ok(!a.includes('--width'));
  assert.strictEqual(a[a.indexOf('-cp') + 1], '/a.jar;/b.jar');
  assert.ok(a.includes('-Dlog4j.configurationFile=/data/log.xml'));
  assert.ok(a.indexOf('net.minecraft.client.main.Main') > a.indexOf('-cp'));
  assert.ok(!a.join(' ').includes('${'));
  const mac = buildLaunchCommand({ ...base, version, classpath: [], ctx: { ...linux, os: 'osx' }, width: 1280, height: 720 });
  assert.ok(mac.args.includes('-XstartOnFirstThread'));
  assert.strictEqual(mac.args[mac.args.indexOf('--width') + 1], '1280');
});

test('inheritsFrom merge (Fabric-style profile)', () => {
  const parent = require('./fixtures/modern-1.21.json');
  const child = { id: 'fabric-1.21.4', inheritsFrom: '1.21.4', mainClass: 'net.fabricmc.loader.impl.launch.knot.KnotClient',
    arguments: { game: [], jvm: ['-DFabricMcEmu=net.minecraft.client.main.Main'] },
    libraries: [{ name: 'net.fabricmc:fabric-loader:0.16.9', url: 'https://maven.fabricmc.net/' }] };
  const m = mergeInherited(child, parent);
  assert.strictEqual(m.mainClass, child.mainClass);
  assert.strictEqual(m.jar, '1.21.4');
  assert.strictEqual(m.libraries[0].name, 'net.fabricmc:fabric-loader:0.16.9');
  assert.ok(m.arguments.jvm.includes('-DFabricMcEmu=net.minecraft.client.main.Main'));
  const l = resolveLibraries(m, paths, linux);
  assert.ok(l.tasks.some((t) => t.url === 'https://maven.fabricmc.net/net/fabricmc/fabric-loader/0.16.9/fabric-loader-0.16.9.jar'));
});
