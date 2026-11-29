'use strict';
// Which Minecraft versions EClient supports, grouped into "eras".
// Mojang moved to year-based ids after 1.21.x (26.1, 26.2 ...); we accept
// both "26.x" and "1.26.x" spellings for that line.

const MANIFEST_URL = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';

const ERAS = [
  {
    id: 'next',
    label: '26.x',
    range: '1.26.x / 26.x',
    match: (v) => v.major === 26 || (v.major === 1 && v.minor === 26),
  },
  {
    id: 'modern',
    label: 'Modern',
    range: '1.12 – 1.21.x',
    match: (v) => v.major === 1 && v.minor >= 12 && v.minor <= 21,
  },
  {
    id: 'legacy',
    label: 'Legacy',
    range: '1.7 – 1.8.9',
    match: (v) => v.major === 1 && (v.minor === 7 || (v.minor === 8 && v.patch <= 9)),
  },
];

function parseVersionId(id) {
  const m = /^(\d+)\.(\d+)(?:\.(\d+))?$/.exec(String(id));
  if (!m) return null;
  return { major: +m[1], minor: +m[2], patch: m[3] ? +m[3] : 0 };
}

function eraOf(id) {
  const v = parseVersionId(id);
  if (!v) return null;
  const era = ERAS.find((e) => e.match(v));
  return era ? era.id : null;
}

function isSupported(id) {
  return eraOf(id) !== null;
}

function compareIds(a, b) {
  const x = parseVersionId(a);
  const y = parseVersionId(b);
  // Year-based ids (26.x) sort above 1.x.
  return (y.major - x.major) || (y.minor - x.minor) || (y.patch - x.patch);
}

/** Group a Mojang version manifest into supported eras, newest first. */
function groupManifest(manifest, { installed = new Set() } = {}) {
  const releases = (manifest.versions || []).filter(
    (v) => v.type === 'release' && isSupported(v.id),
  );
  return ERAS.map((era) => ({
    id: era.id,
    label: era.label,
    range: era.range,
    versions: releases
      .filter((v) => eraOf(v.id) === era.id)
      .sort((a, b) => compareIds(a.id, b.id))
      .map((v) => ({ id: v.id, url: v.url, sha1: v.sha1, releaseTime: v.releaseTime || null, installed: installed.has(v.id) })),
  })).filter((g) => g.versions.length > 0);
}

/** Java major version a version json asks for (old jsons omit it → Java 8). */
function requiredJava(versionJson) {
  return {
    major: (versionJson.javaVersion && versionJson.javaVersion.majorVersion) || 8,
    component: (versionJson.javaVersion && versionJson.javaVersion.component) || 'jre-legacy',
  };
}

module.exports = { MANIFEST_URL, ERAS, parseVersionId, eraOf, isSupported, compareIds, groupManifest, requiredJava };
