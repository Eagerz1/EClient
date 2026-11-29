'use strict';
// Modrinth modpacks: search, pick a compatible version, install a .mrpack.
// API docs: https://docs.modrinth.com/api/  ·  Format: https://support.modrinth.com/en/articles/8802351
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const AdmZip = require('adm-zip');
const { isSupported, compareIds } = require('./versions');
const { downloadFile, downloadAll } = require('./download');

const API = 'https://api.modrinth.com/v2';
const HEADERS = { 'User-Agent': 'EClient/0.1.0 (minecraft launcher)' };

// Fabric/Quilt publish a vanilla-style profile json; Forge/NeoForge go through forge.js.
const LOADER_PROFILES = {
  'fabric-loader': (mc, v) => `https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(mc)}/${encodeURIComponent(v)}/profile/json`,
  'quilt-loader': (mc, v) => `https://meta.quiltmc.org/v3/versions/loader/${encodeURIComponent(mc)}/${encodeURIComponent(v)}/profile/json`,
};
const INSTALLABLE = new Set(['fabric', 'quilt', 'forge', 'neoforge']);
// Hosts the .mrpack spec allows for file downloads.
const ALLOWED_HOSTS = new Set(['cdn.modrinth.com', 'github.com', 'raw.githubusercontent.com', 'gitlab.com']);

async function getJson(url, { signal } = {}) {
  const res = await fetch(url, { headers: HEADERS, signal });
  if (!res.ok) throw new Error(`Modrinth request failed (HTTP ${res.status})`);
  return res.json();
}

function newestSupported(versions) {
  return (versions || []).filter(isSupported).sort(compareIds)[0] || null;
}

/** Turn a search hit into what the UI needs, or null if no supported version. */
function mapHit(hit) {
  const supported = (hit.versions || []).filter(isSupported);
  if (!supported.length) return null;
  const loaders = (hit.categories || []).filter((c) => ['fabric', 'quilt', 'forge', 'neoforge'].includes(c));
  return {
    id: hit.project_id,
    slug: hit.slug,
    name: hit.title,
    author: hit.author,
    description: hit.description,
    downloads: hit.downloads,
    icon: hit.icon_url || null,
    image: hit.featured_gallery || (hit.gallery && hit.gallery[0]) || null,
    gameVersion: newestSupported(supported),
    loaders,
    installable: loaders.some((l) => INSTALLABLE.has(l)),
    url: `https://modrinth.com/modpack/${hit.slug}`,
  };
}

async function searchModpacks({ query = '', offset = 0, limit = 24, sort = 'downloads', signal } = {}) {
  const params = new URLSearchParams({
    query,
    offset: String(offset),
    limit: String(limit),
    index: sort,
    facets: JSON.stringify([['project_type:modpack'], ['categories:fabric', 'categories:quilt', 'categories:forge', 'categories:neoforge']]),
  });
  const data = await getJson(`${API}/search?${params}`, { signal });
  return { total: data.total_hits, offset: data.offset, items: data.hits.map(mapHit).filter(Boolean) };
}

/** Newest pack version that targets a supported game version with an installable loader. */
function pickVersion(versions) {
  const ok = versions.filter((v) =>
    v.game_versions.some(isSupported) && v.loaders.some((l) => INSTALLABLE.has(l)) && v.files.some((f) => f.filename.endsWith('.mrpack')));
  ok.sort((a, b) => new Date(b.date_published) - new Date(a.date_published));
  return ok[0] || null;
}

/** Resolve `rel` inside `root`, refusing anything that escapes it. */
function safeJoin(root, rel) {
  const target = path.resolve(root, rel);
  if (target !== root && !target.startsWith(root + path.sep)) throw new Error(`Unsafe path in modpack: ${rel}`);
  return target;
}

function readIndex(zip) {
  const entry = zip.getEntry('modrinth.index.json');
  if (!entry) throw new Error('Not a Modrinth pack (modrinth.index.json missing)');
  const index = JSON.parse(zip.readAsText(entry));
  if (index.game !== 'minecraft') throw new Error('Pack is not for Minecraft');
  return index;
}

/** Files from the index that the client needs, as download tasks. */
function packFileTasks(index, gameDir) {
  const tasks = [];
  for (const f of index.files || []) {
    if (f.env && f.env.client === 'unsupported') continue;
    const url = (f.downloads || []).find((u) => { try { return ALLOWED_HOSTS.has(new URL(u).hostname); } catch { return false; } });
    if (!url) throw new Error(`No allowed download for ${f.path}`);
    tasks.push({ url, path: safeJoin(gameDir, f.path), sha1: f.hashes && f.hashes.sha1, size: f.fileSize });
  }
  return tasks;
}

function extractOverrides(zip, gameDir) {
  for (const prefix of ['overrides/', 'client-overrides/']) { // client-overrides wins
    for (const e of zip.getEntries()) {
      if (e.isDirectory || !e.entryName.startsWith(prefix)) continue;
      const dest = safeJoin(gameDir, e.entryName.slice(prefix.length));
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, e.getData());
    }
  }
}

/** Write the loader's profile json so installVersion() can resolve it. Returns the version id to launch. */
async function prepareLoader(paths, deps, { signal, installForgeLike } = {}) {
  const mc = deps.minecraft;
  if (!mc || !isSupported(mc)) throw new Error(`This pack targets Minecraft ${mc || '?'}, which EClient doesn't support.`);
  const loader = Object.keys(LOADER_PROFILES).find((k) => deps[k]);
  if (!loader) {
    const other = ['forge', 'neoforge'].find((k) => deps[k]);
    if (other) {
      if (!installForgeLike) throw new Error(`${other === 'forge' ? 'Forge' : 'NeoForge'} install isn't available here.`);
      return installForgeLike({ loader: other, mc, version: deps[other] });
    }
    return mc; // vanilla pack
  }
  const profile = await getJson(LOADER_PROFILES[loader](mc, deps[loader]), { signal });
  await fsp.mkdir(paths.versionDir(profile.id), { recursive: true });
  await fsp.writeFile(paths.versionJson(profile.id), JSON.stringify(profile, null, 2));
  return profile.id;
}

/**
 * Download and unpack a Modrinth modpack into its own instance folder.
 * Returns { versionId, gameDir, name } for the launcher to install & start.
 */
async function installModpack(paths, projectId, { onProgress = () => {}, signal, installForgeLike } = {}) {
  onProgress({ stage: 'Finding pack version', done: 0, total: 1 });
  const project = await getJson(`${API}/project/${encodeURIComponent(projectId)}`, { signal });
  const version = pickVersion(await getJson(`${API}/project/${encodeURIComponent(projectId)}/version`, { signal }));
  if (!version) throw new Error(`${project.title} has no release for a supported Minecraft version.`);
  const file = version.files.find((f) => f.primary && f.filename.endsWith('.mrpack')) || version.files.find((f) => f.filename.endsWith('.mrpack'));

  const gameDir = paths.instance(`modpack-${project.slug}`);
  const metaFile = path.join(gameDir, 'eclient-pack.json');
  let meta = null;
  try { meta = JSON.parse(await fsp.readFile(metaFile, 'utf8')); } catch { /* fresh install */ }
  if (meta && meta.packVersionId === version.id) return { versionId: meta.versionId, gameDir, name: project.title };

  const mrpack = path.join(paths.cache, 'modpacks', `${project.slug}-${version.id}.mrpack`);
  onProgress({ stage: 'Downloading pack', done: 0, total: 1 });
  await downloadFile({ url: file.url, sha1: file.hashes.sha1, size: file.size, path: mrpack }, { signal });

  const zip = new AdmZip(mrpack);
  const index = readIndex(zip);
  await fsp.mkdir(gameDir, { recursive: true });
  const tasks = packFileTasks(index, gameDir);
  await downloadAll(tasks, { signal, onProgress: (p) => onProgress({ stage: 'Mods', ...p }) });
  extractOverrides(zip, gameDir);

  const versionId = await prepareLoader(paths, index.dependencies || {}, { signal, installForgeLike });
  await fsp.writeFile(metaFile, JSON.stringify({ projectId, slug: project.slug, name: project.title, packVersionId: version.id, versionId, icon: project.icon_url }, null, 2));
  return { versionId, gameDir, name: project.title };
}

module.exports = { API, searchModpacks, mapHit, pickVersion, readIndex, packFileTasks, extractOverrides, prepareLoader, installModpack, safeJoin, ALLOWED_HOSTS };
