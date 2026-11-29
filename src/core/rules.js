'use strict';
// Evaluates the "rules" blocks Mojang uses on libraries and arguments.
const os = require('os');

function currentContext(features = {}) {
  const p = process.platform;
  return {
    os: p === 'win32' ? 'windows' : p === 'darwin' ? 'osx' : 'linux',
    arch: process.arch === 'ia32' ? 'x86' : process.arch,
    is64: ['x64', 'arm64'].includes(process.arch),
    osVersion: os.release(),
    features,
  };
}

function ruleMatches(rule, ctx) {
  if (rule.os) {
    if (rule.os.name && rule.os.name !== ctx.os) return false;
    if (rule.os.arch && rule.os.arch !== ctx.arch) return false;
    if (rule.os.version) {
      try { if (!new RegExp(rule.os.version).test(ctx.osVersion)) return false; } catch { return false; }
    }
  }
  if (rule.features) {
    for (const [k, v] of Object.entries(rule.features)) {
      if (Boolean(ctx.features[k]) !== v) return false;
    }
  }
  return true;
}

/** No rules → allowed. Otherwise the last matching rule decides. */
function isAllowed(rules, ctx) {
  if (!rules || rules.length === 0) return true;
  let allowed = false;
  for (const rule of rules) if (ruleMatches(rule, ctx)) allowed = rule.action === 'allow';
  return allowed;
}

module.exports = { currentContext, ruleMatches, isAllowed };
