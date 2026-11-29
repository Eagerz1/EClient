'use strict';
// Fetches the Java runtime Mojang ships for each version
// (jre-legacy = Java 8, java-runtime-gamma = 17, -delta = 21, ...).
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { fetchJson, downloadAll } = require('./download');

const RUNTIME_INDEX =
  'https://piston-meta.mojang.com/v1/products/java-runtime/2ec0cc96c44e5a76b9c8b7c39df7210883d12871/all.json';

function platformKeys(component) {
  const { platform, arch } = process;
  if (platform === 'win32') return [arch === 'arm64' ? 'windows-arm64' : arch === 'ia32' ? 'windows-x86' : 'windows-x64', 'windows-x64'];
  if (platform === 'darwin') {
    // LWJGL 2 (1.7–1.12) only has x86_64 natives, so run Java 8 under Rosetta.
    if (arch === 'arm64' && component !== 'jre-legacy') return ['mac-os-arm64', 'mac-os'];
    return ['mac-os'];
  }
  return [arch === 'ia32' ? 'linux-i386' : 'linux'];
}

function javaBinary(runtimeDir) {
  if (process.platform === 'win32') return path.join(runtimeDir, 'bin', 'javaw.exe');
  if (process.platform === 'darwin') return path.join(runtimeDir, 'jre.bundle', 'Contents', 'Home', 'bin', 'java');
  return path.join(runtimeDir, 'bin', 'java');
}

async function ensureRuntime(paths, component, { onProgress, signal } = {}) {
  const dir = path.join(paths.runtimes, component);
  const bin = javaBinary(dir);
  const marker = path.join(dir, '.complete');
  if (fs.existsSync(marker) && fs.existsSync(bin)) return bin;

  const index = await fetchJson(RUNTIME_INDEX, { signal });
  let entry;
  for (const key of platformKeys(component)) {
    entry = index[key] && index[key][component] && index[key][component][0];
    if (entry) break;
  }
  if (!entry) throw new Error(`Mojang has no ${component} runtime for ${process.platform}/${process.arch}. Set a Java path in settings.`);

  const manifest = await fetchJson(entry.manifest.url, { signal });
  const tasks = [];
  const links = [];
  for (const [rel, f] of Object.entries(manifest.files)) {
    const target = path.join(dir, rel);
    if (f.type === 'directory') await fsp.mkdir(target, { recursive: true });
    else if (f.type === 'link') links.push([target, f.target]);
    else if (f.type === 'file') tasks.push({ url: f.downloads.raw.url, sha1: f.downloads.raw.sha1, size: f.downloads.raw.size, path: target, executable: f.executable, verify: false });
  }
  await downloadAll(tasks, { onProgress, signal });
  for (const [target, to] of links) {
    try { await fsp.mkdir(path.dirname(target), { recursive: true }); await fsp.symlink(to, target); } catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
  await fsp.writeFile(marker, entry.version.name || 'ok');
  return bin;
}

module.exports = { RUNTIME_INDEX, ensureRuntime, javaBinary, platformKeys };
