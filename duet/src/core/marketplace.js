'use strict';
// Mod marketplace: a JSON index plus mod files, served over HTTPS. Every file is checked against the
// sha256 in the index before it is saved, and only files from the index's own folder are downloaded.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const DEFAULT_INDEX = 'https://raw.githubusercontent.com/Eagerz1/EClient/claude/peaceful-feynman-xkbeb9/duet/marketplace/index.json';
const ID = /^[a-z0-9][a-z0-9-]{1,40}$/;
const sha256 = text => crypto.createHash('sha256').update(text).digest('hex');

function parseIndex(json) {
  const data = typeof json === 'string' ? JSON.parse(json) : json;
  if (!data || !Array.isArray(data.mods)) throw new Error('Not a mod index');
  return data.mods.filter(m => m && ID.test(m.id) && typeof m.file === 'string' && /^mods\/[a-z0-9-]+\.js$/.test(m.file) && /^[0-9a-f]{64}$/.test(m.sha256))
    .map(m => ({ id: m.id, name: String(m.name || m.id), desc: String(m.desc || ''), author: String(m.author || 'unknown'),
      version: String(m.version || '1.0.0'), saves: String(m.saves || ''), tags: Array.isArray(m.tags) ? m.tags.map(String) : [], file: m.file, sha256: m.sha256 }));
}

function fileUrl(indexUrl, file) {
  const u = new URL(file, indexUrl);
  if (u.protocol !== 'https:' || u.origin !== new URL(indexUrl).origin) throw new Error('Mod file is outside the marketplace');
  return u.href;
}

const installedFile = dir => path.join(dir, '.marketplace.json');
function installed(dir) { try { return JSON.parse(fs.readFileSync(installedFile(dir), 'utf8')); } catch { return {}; } }

async function fetchText(fetchFn, url) {
  const r = await fetchFn(url);
  if (!r.ok) throw new Error(`Download failed (${r.status})`);
  return r.text();
}

async function list(fetchFn, indexUrl, dir) {
  const mods = parseIndex(await fetchText(fetchFn, indexUrl));
  const have = installed(dir);
  return mods.map(m => ({ ...m, installed: have[m.id] ? have[m.id].version : null, update: !!have[m.id] && have[m.id].sha256 !== m.sha256 }));
}

async function source(fetchFn, indexUrl, mod) {
  const code = await fetchText(fetchFn, fileUrl(indexUrl, mod.file));
  if (sha256(code) !== mod.sha256) throw new Error('Checksum mismatch: the file does not match the marketplace listing');
  return code;
}

async function install(fetchFn, indexUrl, dir, mod) {
  const code = await source(fetchFn, indexUrl, mod);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `market-${mod.id}.js`), code);
  const have = installed(dir);
  have[mod.id] = { version: mod.version, sha256: mod.sha256 };
  fs.writeFileSync(installedFile(dir), JSON.stringify(have, null, 2));
}

function uninstall(dir, id) {
  if (!ID.test(id)) throw new Error('bad id');
  fs.rmSync(path.join(dir, `market-${id}.js`), { force: true });
  const have = installed(dir);
  delete have[id];
  fs.writeFileSync(installedFile(dir), JSON.stringify(have, null, 2));
}

module.exports = { DEFAULT_INDEX, parseIndex, fileUrl, sha256, list, source, install, uninstall, installed };
