'use strict';
// Node-side export helpers shared by the CLI, HTTP server and MCP server.
const fs = require('fs');
const path = require('path');
const MK = require('./core');
const { encodePNG } = require('./png');

const texturePNG = (m) => encodePNG(MK.composite(m), m.tex.w, m.tex.h);
function previewPNG(m, o = {}) {
  const r = MK.render(m, { w: o.size || 384, h: o.size || 384, yaw: o.yaw, pitch: o.pitch, bg: [38, 40, 46] });
  return encodePNG(r.px, r.w, r.h);
}
// Contact sheet: 4 angles side by side, so a vision model can judge the whole model from one image.
function sheetPNG(m, size = 256) {
  const angles = [[35, 25], [215, 25], [90, 0], [0, 70]];
  const W = size * angles.length, px = new Uint8ClampedArray(W * size * 4);
  angles.forEach(([yaw, pitch], k) => {
    const r = MK.render(m, { w: size, h: size, yaw, pitch, bg: [38 + k * 3, 40 + k * 3, 46 + k * 3] });
    for (let y = 0; y < size; y++) px.set(r.px.subarray(y * size * 4, (y + 1) * size * 4), (y * W + k * size) * 4);
  });
  return encodePNG(px, W, size);
}
function writeAll(m, dir) {
  fs.mkdirSync(dir, { recursive: true });
  const png = texturePNG(m), base = path.join(dir, m.name);
  const java = MK.javaModel(m);
  fs.writeFileSync(base + '.png', png);
  fs.writeFileSync(base + '.json', JSON.stringify(java.json, null, 1));
  fs.writeFileSync(base + '.bbmodel', JSON.stringify(MK.bbmodel(m, 'data:image/png;base64,' + png.toString('base64'))));
  fs.writeFileSync(base + '.preview.png', sheetPNG(m));
  return { files: ['.png', '.json', '.bbmodel', '.preview.png'].map((x) => base + x), warnings: java.warnings };
}
module.exports = { texturePNG, previewPNG, sheetPNG, writeAll };
