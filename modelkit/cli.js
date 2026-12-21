#!/usr/bin/env node
'use strict';
// Usage: node modelkit/cli.js model.mk [more.mk ...] [-o outdir]
// Runs scripts in order and writes NAME.png, NAME.json (Java), NAME.bbmodel and NAME.preview.png.
const fs = require('fs');
const MK = require('./core');
const { writeAll } = require('./export');
const args = process.argv.slice(2);
const oi = args.indexOf('-o'); const out = oi >= 0 ? args.splice(oi, 2)[1] : 'out';
if (!args.length) { console.error('usage: modelkit/cli.js script.mk [...] [-o outdir]'); process.exit(2); }
const m = MK.createModel();
let bad = 0;
for (const f of args) for (const e of MK.run(m, fs.readFileSync(f, 'utf8')).errors) { bad++; console.error(`${f}:${e.line}: ${e.msg}`); }
for (const l of MK.lint(m)) console.error('lint: ' + l);
const r = writeAll(m, out);
for (const w of r.warnings) console.error('warn: ' + w);
console.log(r.files.join('\n'));
process.exit(bad ? 1 : 0);
