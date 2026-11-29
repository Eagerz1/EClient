'use strict';
// Installs Forge or NeoForge from their official installer jars.
//  - Legacy installers (≤1.12.2): install_profile.json has `install` + `versionInfo`;
//    we extract the universal jar and write the version json.
//  - Modern installers (1.13+ Forge, all NeoForge): we write version.json, unpack the
//    bundled maven/ libraries, download the rest, then run the client "processors"
//    (Java programs that deobfuscate and patch the vanilla jar).
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const AdmZip = require('adm-zip');
const { downloadFile, downloadAll, sha1File } = require('./download');
const { mavenPath } = require('./paths');

/** Candidate installer URLs (Forge used a "-<mc>" suffix on some old builds). */
function installerCandidates(loader, mc, version) {
  if (loader === 'forge') {
    const full = version.startsWith(`${mc}-`) ? version : `${mc}-${version}`;
    const base = 'https://maven.minecraftforge.net/net/minecraftforge/forge';
    return [`${full}`, `${full}-${mc}`].map((v) => `${base}/${v}/forge-${v}-installer.jar`);
  }
  if (loader === 'neoforge') {
    if (mc === '1.20.1') { // NeoForge's first release kept Forge's artifact name
      const full = version.startsWith('1.20.1-') ? version : `1.20.1-${version}`;
      return [`https://maven.neoforged.net/releases/net/neoforged/forge/${full}/forge-${full}-installer.jar`];
    }
    return [`https://maven.neoforged.net/releases/net/neoforged/neoforge/${version}/neoforge-${version}-installer.jar`];
  }
  throw new Error(`Unknown loader ${loader}`);
}

const libPath = (paths, coords) => path.join(paths.libraries, mavenPath(coords));

/** Replace `[maven:coords]` and `{VARS}` in a processor argument. */
function substitute(arg, vars, paths) {
  const m = /^\[(.+)\]$/.exec(arg);
  if (m) return libPath(paths, m[1]);
  return arg.replace(/\{([A-Z0-9_]+)\}/g, (all, k) => (k in vars ? vars[k] : all));
}

/** Resolve install_profile `data` for the client side. */
function resolveData(data, { zip, paths, tmpDir }) {
  const out = {};
  for (const [key, entry] of Object.entries(data || {})) {
    const v = entry && entry.client;
    if (v == null) continue;
    if (/^\[.+\]$/.test(v)) out[key] = libPath(paths, v.slice(1, -1));
    else if (/^'.*'$/.test(v)) out[key] = v.slice(1, -1);
    else if (v.startsWith('/')) {
      const e = zip.getEntry(v.slice(1));
      if (!e) throw new Error(`Installer is missing ${v}`);
      const dest = path.join(tmpDir, v.slice(1));
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, e.getData());
      out[key] = dest;
    } else out[key] = v;
  }
  return out;
}

function mainClassOf(jarFile) {
  const entry = new AdmZip(jarFile).getEntry('META-INF/MANIFEST.MF');
  const m = entry && /^Main-Class:\s*(.+)$/m.exec(entry.getData().toString('utf8'));
  if (!m) throw new Error(`No Main-Class in ${path.basename(jarFile)}`);
  return m[1].trim();
}

async function outputsOk(outputs, vars, paths) {
  if (!outputs) return false;
  for (const [file, hash] of Object.entries(outputs)) {
    const f = substitute(file, vars, paths);
    const want = substitute(hash, vars, paths).replace(/^'|'$/g, '');
    try { if ((await sha1File(f)) !== want) return false; } catch { return false; }
  }
  return true;
}

/** Default processor runner: spawn Java, reject with the last lines of output on failure. */
function runJava(java, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(java, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let tail = '';
    const keep = (d) => { tail = (tail + d.toString()).slice(-4000); };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`Forge installer step failed (exit ${code}):\n${tail.trim().split('\n').slice(-8).join('\n')}`))));
  });
}

async function runProcessors(profile, vars, paths, { java, runner, onProgress }) {
  const sep = process.platform === 'win32' ? ';' : ':';
  const list = (profile.processors || []).filter((p) => !p.sides || p.sides.includes('client'));
  let done = 0;
  for (const p of list) {
    onProgress({ stage: 'Patching game', done, total: list.length });
    if (!(await outputsOk(p.outputs, vars, paths))) {
      const jar = libPath(paths, p.jar);
      const cp = [jar, ...(p.classpath || []).map((c) => libPath(paths, c))];
      const args = (p.args || []).map((a) => substitute(a, vars, paths));
      await runner(java, ['-cp', cp.join(sep), mainClassOf(jar), ...args]);
      if (p.outputs && !(await outputsOk(p.outputs, vars, paths))) throw new Error(`Forge installer step ${p.jar} produced unexpected output.`);
    }
    done++;
  }
  onProgress({ stage: 'Patching game', done, total: list.length });
}

async function downloadInstaller(paths, candidates, { signal }) {
  let lastErr;
  for (const url of candidates) {
    const file = path.join(paths.cache, 'loaders', path.basename(url));
    try { await downloadFile({ url, path: file }, { signal, retries: 1 }); return file; } catch (e) { lastErr = e; }
  }
  throw new Error(`Couldn't download the installer (${lastErr && lastErr.message}).`);
}

/**
 * Install Forge/NeoForge. The vanilla version `mc` must already be installed
 * (processors read its client jar). Returns the version id to launch.
 */
async function installForge(paths, { loader, mc, version }, { java, runner = runJava, onProgress = () => {}, signal } = {}) {
  onProgress({ stage: `Downloading ${loader === 'forge' ? 'Forge' : 'NeoForge'}`, done: 0, total: 1 });
  const installer = await downloadInstaller(paths, installerCandidates(loader, mc, version), { signal });
  const zip = new AdmZip(installer);
  const profileEntry = zip.getEntry('install_profile.json');
  if (!profileEntry) throw new Error('Not a Forge installer (install_profile.json missing).');
  const profile = JSON.parse(zip.readAsText(profileEntry));

  // ---- Legacy format ----
  if (profile.install && profile.versionInfo) {
    const info = profile.versionInfo;
    const target = libPath(paths, profile.install.path);
    const uni = zip.getEntry(profile.install.filePath);
    if (!uni) throw new Error('Installer is missing the Forge universal jar.');
    await fsp.mkdir(path.dirname(target), { recursive: true });
    await fsp.writeFile(target, uni.getData());
    await fsp.mkdir(paths.versionDir(info.id), { recursive: true });
    await fsp.writeFile(paths.versionJson(info.id), JSON.stringify(info, null, 2));
    return info.id;
  }

  // ---- Modern format ----
  const vEntry = zip.getEntry((profile.json || '/version.json').replace(/^\//, ''));
  if (!vEntry) throw new Error('Installer is missing version.json.');
  const versionJson = JSON.parse(zip.readAsText(vEntry));
  const id = versionJson.id;
  const marker = path.join(paths.versionDir(id), '.loader-installed');
  if (fs.existsSync(marker) && fs.existsSync(paths.versionJson(id))) return id;

  // Libraries bundled inside the installer.
  for (const e of zip.getEntries()) {
    if (e.isDirectory || !e.entryName.startsWith('maven/')) continue;
    const dest = path.join(paths.libraries, e.entryName.slice('maven/'.length));
    if (!dest.startsWith(paths.libraries + path.sep)) continue;
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    await fsp.writeFile(dest, e.getData());
  }
  // Libraries the processors need that must be downloaded.
  const tasks = [];
  for (const lib of profile.libraries || []) {
    const art = lib.downloads && lib.downloads.artifact;
    if (art && art.url) tasks.push({ url: art.url, sha1: art.sha1, size: art.size, path: path.join(paths.libraries, art.path || mavenPath(lib.name)) });
  }
  await downloadAll(tasks, { signal, onProgress: (p) => onProgress({ stage: 'Loader libraries', ...p }) });

  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'eclient-forge-'));
  try {
    const vars = {
      SIDE: 'client', MINECRAFT_VERSION: mc, ROOT: paths.root, INSTALLER: installer, LIBRARY_DIR: paths.libraries,
      MINECRAFT_JAR: paths.versionJar(mc),
      ...resolveData(profile.data, { zip, paths, tmpDir }),
    };
    await runProcessors(profile, vars, paths, { java, runner, onProgress });
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true });
  }

  await fsp.mkdir(paths.versionDir(id), { recursive: true });
  await fsp.writeFile(paths.versionJson(id), JSON.stringify(versionJson, null, 2));
  await fsp.writeFile(marker, crypto.randomUUID());
  return id;
}

module.exports = { installerCandidates, substitute, resolveData, mainClassOf, installForge, runJava };
