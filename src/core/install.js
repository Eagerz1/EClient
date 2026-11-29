'use strict';
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const AdmZip = require('adm-zip');
const { fetchJson, downloadFile, downloadAll } = require('./download');
const { isAllowed } = require('./rules');
const { mavenPath } = require('./paths');

/** Merge a child profile (Fabric/Forge style) onto the vanilla json it inherits from. */
function mergeInherited(child, parent) {
  const merged = { ...parent, ...child };
  merged.libraries = [...(child.libraries || []), ...(parent.libraries || [])];
  if (parent.arguments || child.arguments) {
    merged.arguments = {
      game: [...((parent.arguments || {}).game || []), ...((child.arguments || {}).game || [])],
      jvm: [...((parent.arguments || {}).jvm || []), ...((child.arguments || {}).jvm || [])],
    };
  }
  merged.jar = child.jar || parent.jar || parent.id;
  merged.assetIndex = child.assetIndex || parent.assetIndex;
  merged.downloads = child.downloads || parent.downloads;
  delete merged.inheritsFrom;
  return merged;
}

async function readJson(file) { return JSON.parse(await fsp.readFile(file, 'utf8')); }

/** Load (downloading if needed) a version json and resolve inheritsFrom. */
async function loadVersion(paths, id, manifest, { signal } = {}) {
  const file = paths.versionJson(id);
  let json;
  if (fs.existsSync(file)) json = await readJson(file);
  else {
    const entry = manifest && manifest.versions.find((v) => v.id === id);
    if (!entry) throw new Error(`Unknown version ${id}`);
    await downloadFile({ url: entry.url, sha1: entry.sha1, path: file }, { signal });
    json = await readJson(file);
  }
  if (json.inheritsFrom) json = mergeInherited(json, await loadVersion(paths, json.inheritsFrom, manifest, { signal }));
  return json;
}

/** Normalise a maven repo URL (https, Forge's moved host, trailing slash). */
function mavenBase(url) {
  return url.replace(/^http:\/\//, 'https://')
    .replace(/^https:\/\/files\.minecraftforge\.net\/maven\/?/, 'https://maven.minecraftforge.net/')
    .replace(/\/?$/, '/');
}

function nativeClassifier(lib, ctx) {
  if (!lib.natives || !lib.natives[ctx.os]) return null;
  return lib.natives[ctx.os].replace('${arch}', ctx.is64 ? '64' : '32');
}

/** Split libraries into classpath jars and native jars for this machine. */
function resolveLibraries(version, paths, ctx) {
  const classpath = [];
  const natives = [];
  const tasks = [];
  const seen = new Set();
  for (const lib of version.libraries || []) {
    if (!isAllowed(lib.rules, ctx)) continue;
    const dl = lib.downloads || {};
    const classifier = nativeClassifier(lib, ctx);
    if (classifier) {
      const art = dl.classifiers && dl.classifiers[classifier];
      const rel = art ? art.path : mavenPath(lib.name, classifier);
      const file = path.join(paths.libraries, rel);
      natives.push({ file, exclude: (lib.extract && lib.extract.exclude) || ['META-INF/'] });
      if (art) tasks.push({ url: art.url, sha1: art.sha1, size: art.size, path: file });
      if (!dl.artifact) continue; // pure natives jar
    }
    // De-dupe by group:artifact(:classifier) so child profiles override parents.
    const parts = lib.name.split(':');
    const key = [parts[0], parts[1], parts[3] || ''].join(':');
    if (seen.has(key)) continue;
    seen.add(key);
    const rel = dl.artifact ? dl.artifact.path : mavenPath(lib.name);
    const file = path.join(paths.libraries, rel);
    classpath.push(file);
    if (dl.artifact && dl.artifact.url) tasks.push({ url: dl.artifact.url, sha1: dl.artifact.sha1, size: dl.artifact.size, path: file });
    else if (lib.url) tasks.push({ url: mavenBase(lib.url) + mavenPath(lib.name), path: file, sha1: lib.sha1, size: lib.size });
    else if (!dl.artifact) tasks.push({ url: `https://libraries.minecraft.net/${mavenPath(lib.name)}`, path: file }); // old-style entry (e.g. legacy Forge)
  }
  return { classpath, natives, tasks };
}

async function extractNatives(natives, dir) {
  await fsp.rm(dir, { recursive: true, force: true });
  await fsp.mkdir(dir, { recursive: true });
  for (const { file, exclude } of natives) {
    const zip = new AdmZip(file);
    for (const entry of zip.getEntries()) {
      if (entry.isDirectory || exclude.some((ex) => entry.entryName.startsWith(ex))) continue;
      zip.extractEntryTo(entry, dir, false, true);
    }
  }
}

/** Asset index + object tasks. Legacy (virtual) indexes are copied into readable names. */
async function prepareAssets(version, paths, { signal } = {}) {
  const ai = version.assetIndex;
  const indexFile = path.join(paths.assets, 'indexes', `${ai.id}.json`);
  await downloadFile({ url: ai.url, sha1: ai.sha1, path: indexFile }, { signal });
  const index = await readJson(indexFile);
  const tasks = Object.values(index.objects).map(({ hash, size }) => ({
    url: `https://resources.download.minecraft.net/${hash.slice(0, 2)}/${hash}`,
    path: path.join(paths.assets, 'objects', hash.slice(0, 2), hash),
    sha1: hash,
    size,
    verify: false, // size check is enough for thousands of small files
  }));
  return { index, tasks };
}

async function linkLegacyAssets(index, version, paths, gameDir) {
  const targets = [];
  if (index.virtual) targets.push(path.join(paths.assets, 'virtual', version.assetIndex.id));
  if (index.map_to_resources) targets.push(path.join(gameDir, 'resources'));
  for (const base of targets) {
    for (const [name, { hash }] of Object.entries(index.objects)) {
      const dest = path.join(base, name);
      if (fs.existsSync(dest)) continue;
      await fsp.mkdir(path.dirname(dest), { recursive: true });
      await fsp.copyFile(path.join(paths.assets, 'objects', hash.slice(0, 2), hash), dest);
    }
  }
}

/**
 * Make sure everything needed to launch `id` is on disk.
 * Returns the resolved version json plus classpath info for launch.js.
 */
async function installVersion(paths, id, { manifest, ctx, onProgress = () => {}, signal, gameDir: customGameDir } = {}) {
  onProgress({ stage: 'Reading version', done: 0, total: 1 });
  const version = await loadVersion(paths, id, manifest, { signal });
  const jarId = version.jar || version.id;
  const gameDir = customGameDir || paths.instance(id);
  await fsp.mkdir(gameDir, { recursive: true });

  const libs = resolveLibraries(version, paths, ctx);
  const tasks = [...libs.tasks];
  const client = version.downloads && version.downloads.client;
  if (client) tasks.push({ url: client.url, sha1: client.sha1, size: client.size, path: paths.versionJar(jarId) });

  let logConfig = null;
  const logging = version.logging && version.logging.client;
  if (logging && logging.file) {
    logConfig = path.join(paths.assets, 'log_configs', logging.file.id);
    tasks.push({ url: logging.file.url, sha1: logging.file.sha1, size: logging.file.size, path: logConfig });
  }

  onProgress({ stage: 'Libraries', done: 0, total: tasks.length });
  await downloadAll(tasks, { signal, onProgress: (p) => onProgress({ stage: 'Libraries', ...p }) });

  const assets = await prepareAssets(version, paths, { signal });
  await downloadAll(assets.tasks, { signal, onProgress: (p) => onProgress({ stage: 'Assets', ...p }) });
  await linkLegacyAssets(assets.index, version, paths, gameDir);

  onProgress({ stage: 'Natives', done: 0, total: 1 });
  await extractNatives(libs.natives, paths.natives(id));

  await fsp.writeFile(path.join(paths.versionDir(id), '.installed'), new Date().toISOString());
  return { version, classpath: [...libs.classpath, paths.versionJar(jarId)], gameDir, logConfig, assetsVirtual: !!assets.index.virtual };
}

function listInstalled(paths) {
  try {
    return new Set(fs.readdirSync(paths.versions).filter((id) => fs.existsSync(path.join(paths.versionDir(id), '.installed'))));
  } catch { return new Set(); }
}

module.exports = { mergeInherited, loadVersion, resolveLibraries, extractNatives, prepareAssets, installVersion, listInstalled };
