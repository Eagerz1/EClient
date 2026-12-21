// Run after editing a mod: node marketplace/build-index.js  (updates the sha256 values in index.json)
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const file = path.join(__dirname, 'index.json');
const idx = JSON.parse(fs.readFileSync(file, 'utf8'));
for (const m of idx.mods) m.sha256 = crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname, m.file))).digest('hex');
fs.writeFileSync(file, JSON.stringify(idx, null, 2) + '\n');
