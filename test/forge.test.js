'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const AdmZip = require('adm-zip');
const { makePaths, mavenPath } = require('../src/core/paths');
const { installerCandidates, substitute, installForge } = require('../src/core/forge');
const { resolveLibraries } = require('../src/core/install');
const { prepareLoader } = require('../src/core/modrinth');

const sha1 = (b) => crypto.createHash('sha1').update(b).digest('hex');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ecl-forge-'));
function withFetch(routes, fn) {
  const real = global.fetch;
  global.fetch = async (url) => (routes[String(url)] ? new Response(routes[String(url)]) : new Response('no', { status: 404 }));
  return fn().finally(() => { global.fetch = real; });
}

test('installer URLs for Forge and NeoForge', () => {
  assert.deepStrictEqual(installerCandidates('forge', '1.20.1', '47.2.0'), [
    'https://maven.minecraftforge.net/net/minecraftforge/forge/1.20.1-47.2.0/forge-1.20.1-47.2.0-installer.jar',
    'https://maven.minecraftforge.net/net/minecraftforge/forge/1.20.1-47.2.0-1.20.1/forge-1.20.1-47.2.0-1.20.1-installer.jar',
  ]);
  assert.strictEqual(installerCandidates('forge', '1.12.2', '1.12.2-14.23.5.2860')[0],
    'https://maven.minecraftforge.net/net/minecraftforge/forge/1.12.2-14.23.5.2860/forge-1.12.2-14.23.5.2860-installer.jar');
  assert.deepStrictEqual(installerCandidates('neoforge', '1.21.1', '21.1.77'),
    ['https://maven.neoforged.net/releases/net/neoforged/neoforge/21.1.77/neoforge-21.1.77-installer.jar']);
  assert.match(installerCandidates('neoforge', '1.20.1', '47.1.106')[0], /net\/neoforged\/forge\/1\.20\.1-47\.1\.106\//);
});

test('substitute handles maven coords and vars', () => {
  const paths = makePaths('/r');
  assert.strictEqual(substitute('[a.b:c:1.0:client]', {}, paths), path.join('/r/libraries', 'a/b/c/1.0/c-1.0-client.jar'));
  assert.strictEqual(substitute('{SIDE}-{NOPE}', { SIDE: 'client' }, paths), 'client-{NOPE}');
});

test('modern installer: libraries, data, processors, version json', async () => {
  const root = tmp();
  try {
    const paths = makePaths(root);
    // vanilla jar the processor reads
    fs.mkdirSync(paths.versionDir('1.20.1'), { recursive: true });
    fs.writeFileSync(paths.versionJar('1.20.1'), 'vanilla');

    const toolJar = new AdmZip(); toolJar.addFile('META-INF/MANIFEST.MF', Buffer.from('Manifest-Version: 1.0\nMain-Class: net.minecraftforge.Tool\n'));
    const jopt = Buffer.from('jopt');
    const patched = Buffer.from('patched-client');
    const versionJson = { id: '1.20.1-forge-47.2.0', inheritsFrom: '1.20.1', mainClass: 'cpw.mods.bootstraplauncher.BootstrapLauncher',
      arguments: { game: ['--launchTarget', 'forgeclient'], jvm: ['-DlibraryDirectory=${library_directory}'] },
      libraries: [{ name: 'net.minecraftforge:forge:1.20.1-47.2.0:client', downloads: { artifact: { path: 'net/minecraftforge/forge/1.20.1-47.2.0/forge-1.20.1-47.2.0-client.jar', url: '', sha1: sha1(patched), size: patched.length } } }] };
    const profile = {
      spec: 1, json: '/version.json', minecraft: '1.20.1',
      data: { MAPPINGS: { client: '[de.oceanlabs.mcp:mcp_config:1.20.1:mappings@txt]', server: 'x' },
        BINPATCH: { client: '/data/client.lzma', server: '/data/server.lzma' }, PATCHED_SHA: { client: `'${sha1(patched)}'`, server: "''" } },
      processors: [
        { sides: ['server'], jar: 'net.minecraftforge:installertools:1.0', args: ['server-only'] },
        { jar: 'net.minecraftforge:installertools:1.0', classpath: ['net.sf.jopt-simple:jopt-simple:5.0.4'],
          args: ['--input', '{MINECRAFT_JAR}', '--map', '{MAPPINGS}', '--patch', '{BINPATCH}', '--output', '[net.minecraftforge:forge:1.20.1-47.2.0:client]'],
          outputs: { '[net.minecraftforge:forge:1.20.1-47.2.0:client]': '{PATCHED_SHA}' } },
      ],
      libraries: [
        { name: 'net.minecraftforge:installertools:1.0', downloads: { artifact: { path: mavenPath('net.minecraftforge:installertools:1.0'), url: '' } } },
        { name: 'net.sf.jopt-simple:jopt-simple:5.0.4', downloads: { artifact: { path: mavenPath('net.sf.jopt-simple:jopt-simple:5.0.4'), url: 'https://maven.minecraftforge.net/jopt.jar', sha1: sha1(jopt), size: jopt.length } } },
      ],
    };
    const inst = new AdmZip();
    inst.addFile('install_profile.json', Buffer.from(JSON.stringify(profile)));
    inst.addFile('version.json', Buffer.from(JSON.stringify(versionJson)));
    inst.addFile('data/client.lzma', Buffer.from('binpatch'));
    inst.addFile(`maven/${mavenPath('net.minecraftforge:installertools:1.0')}`, toolJar.toBuffer());
    const url = installerCandidates('forge', '1.20.1', '47.2.0')[0];

    const calls = [];
    const runner = async (java, args) => {
      calls.push({ java, args });
      const out = args[args.indexOf('--output') + 1];
      assert.strictEqual(fs.readFileSync(args[args.indexOf('--patch') + 1], 'utf8'), 'binpatch');
      assert.strictEqual(args[args.indexOf('--input') + 1], paths.versionJar('1.20.1'));
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, patched);
    };
    const id = await withFetch({ [url]: inst.toBuffer(), 'https://maven.minecraftforge.net/jopt.jar': jopt },
      () => installForge(paths, { loader: 'forge', mc: '1.20.1', version: '47.2.0' }, { java: '/java', runner }));
    assert.strictEqual(id, '1.20.1-forge-47.2.0');
    assert.strictEqual(calls.length, 1, 'server-only processor skipped');
    assert.strictEqual(calls[0].java, '/java');
    assert.strictEqual(calls[0].args[2], 'net.minecraftforge.Tool');
    assert.ok(calls[0].args[1].includes('jopt-simple-5.0.4.jar'));
    assert.strictEqual(calls[0].args[calls[0].args.indexOf('--map') + 1], path.join(paths.libraries, 'de/oceanlabs/mcp/mcp_config/1.20.1/mcp_config-1.20.1-mappings.txt'));
    assert.strictEqual(JSON.parse(fs.readFileSync(paths.versionJson(id))).inheritsFrom, '1.20.1');
    // The patched client jar is on the classpath and needs no download.
    const libs = resolveLibraries(JSON.parse(fs.readFileSync(paths.versionJson(id))), paths, { os: 'linux', arch: 'x64', is64: true, features: {} });
    assert.strictEqual(libs.tasks.length, 0);
    // Second install is a no-op.
    await withFetch({ [url]: inst.toBuffer() }, () => installForge(paths, { loader: 'forge', mc: '1.20.1', version: '47.2.0' }, { java: '/java', runner }));
    assert.strictEqual(calls.length, 1);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('legacy installer (1.12.2): universal jar + versionInfo', async () => {
  const root = tmp();
  try {
    const paths = makePaths(root);
    const info = { id: '1.12.2-forge-14.23.5.2860', inheritsFrom: '1.12.2', mainClass: 'net.minecraft.launchwrapper.Launch',
      minecraftArguments: '--username ${auth_player_name} --tweakClass net.minecraftforge.fml.common.launcher.FMLTweaker',
      libraries: [
        { name: 'net.minecraftforge:forge:1.12.2-14.23.5.2860', url: 'http://files.minecraftforge.net/maven/' },
        { name: 'net.minecraft:launchwrapper:1.12' },
        { name: 'org.ow2.asm:asm-all:5.2', url: 'http://files.minecraftforge.net/maven/' },
      ] };
    const inst = new AdmZip();
    inst.addFile('install_profile.json', Buffer.from(JSON.stringify({ install: { path: 'net.minecraftforge:forge:1.12.2-14.23.5.2860', filePath: 'forge-universal.jar' }, versionInfo: info })));
    inst.addFile('forge-universal.jar', Buffer.from('universal'));
    const url = installerCandidates('forge', '1.12.2', '14.23.5.2860')[0];
    const id = await withFetch({ [url]: inst.toBuffer() }, () => installForge(paths, { loader: 'forge', mc: '1.12.2', version: '14.23.5.2860' }, {}));
    assert.strictEqual(id, '1.12.2-forge-14.23.5.2860');
    assert.strictEqual(fs.readFileSync(path.join(paths.libraries, mavenPath('net.minecraftforge:forge:1.12.2-14.23.5.2860')), 'utf8'), 'universal');
    const libs = resolveLibraries(info, paths, { os: 'linux', arch: 'x64', is64: true, features: {} });
    const urls = libs.tasks.map((t) => t.url);
    assert.ok(urls.includes('https://libraries.minecraft.net/net/minecraft/launchwrapper/1.12/launchwrapper-1.12.jar'));
    assert.ok(urls.includes('https://maven.minecraftforge.net/org/ow2/asm/asm-all/5.2/asm-all-5.2.jar'));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('modrinth hands Forge/NeoForge packs to the installer hook', async () => {
  const seen = [];
  const id = await prepareLoader(makePaths('/r'), { minecraft: '1.21.1', neoforge: '21.1.77' },
    { installForgeLike: async (o) => { seen.push(o); return 'neoforge-21.1.77'; } });
  assert.strictEqual(id, 'neoforge-21.1.77');
  assert.deepStrictEqual(seen, [{ loader: 'neoforge', mc: '1.21.1', version: '21.1.77' }]);
});
