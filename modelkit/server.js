#!/usr/bin/env node
'use strict';
// ModelKit session server. Any AI (or several, up to 5 shown with their own cursor) posts script text;
// the viewer at http://localhost:7788 replays it live. No dependencies.
//
//   POST /run?agent=NAME   body = script text        -> "ok 12 ops" or "line 4: error..."
//   GET  /state                                       -> compact text summary of the model
//   GET  /lint                                        -> quality problems (invisible/flat/floating parts), or "clean"
//   GET  /sheet.png  /preview.png?yaw=&pitch=  /texture.png
//   POST /undo?agent=NAME   POST /reset   POST /save?dir=out
//   GET  /script  GET /export.bbmodel  GET /export.json  GET /events (SSE for the viewer)
const http = require('http');
const fs = require('fs');
const path = require('path');
const MK = require('./core');
const X = require('./export');

const COLORS = ['#e5484d', '#3e9bff', '#30a46c', '#f5a623', '#a974ff'];
const MAX_BODY = 256 * 1024;

function createSession() {
  const s = { batches: [], model: MK.createModel(), clients: new Set(), agents: [] };
  s.agent = (name) => {
    name = String(name || 'agent').replace(/[^\w .-]/g, '').slice(0, 24) || 'agent';
    let a = s.agents.find((x) => x.name === name);
    if (!a) { a = { name, color: COLORS[s.agents.length % COLORS.length] }; s.agents.push(a); s.emit({ type: 'agent', agent: a }); }
    return a;
  };
  s.emit = (ev) => { const data = 'data: ' + JSON.stringify(ev) + '\n\n'; for (const c of s.clients) c.write(data); };
  s.rebuild = () => { s.model = MK.createModel(); for (const b of s.batches) MK.run(s.model, b.src); };
  s.run = (agentName, src) => {
    const a = s.agent(agentName);
    const res = MK.run(s.model, src);
    if (res.ops.length) { s.batches.push({ agent: a.name, src }); s.emit({ type: 'batch', agent: a.name, src }); }
    return res;
  };
  s.undo = (agentName) => {
    for (let i = s.batches.length - 1; i >= 0; i--) if (!agentName || s.batches[i].agent === agentName) { s.batches.splice(i, 1); break; }
    s.rebuild(); s.emit({ type: 'reset', batches: s.batches, agents: s.agents });
  };
  s.reset = () => { s.batches = []; s.agents = []; s.rebuild(); s.emit({ type: 'reset', batches: [], agents: [] }); };
  return s;
}

const fmt = (res) => res.errors.length
  ? `${res.ops.length} ok, ${res.errors.length} failed:\n` + res.errors.map((e) => `line ${e.line}: ${e.msg}`).join('\n')
  : `ok ${res.ops.length} ops`;

function handler(s) {
  const viewerDir = path.join(__dirname, 'viewer');
  const STATIC = { '/': [path.join(viewerDir, 'index.html'), 'text/html'], '/viewer.js': [path.join(viewerDir, 'viewer.js'), 'text/javascript'], '/tools.js': [path.join(viewerDir, 'tools.js'), 'text/javascript'],
    '/core.js': [path.join(__dirname, 'core.js'), 'text/javascript'], '/guide': [path.join(__dirname, 'AGENT_GUIDE.md'), 'text/plain; charset=utf-8'] };
  return (req, res) => {
    const u = new URL(req.url, 'http://x'), q = Object.fromEntries(u.searchParams);
    const send = (code, body, type = 'text/plain; charset=utf-8') => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); res.end(body); };
    const body = () => new Promise((ok, no) => { let b = ''; req.on('data', (c) => { b += c; if (b.length > MAX_BODY) { no(new Error('script too large')); req.destroy(); } }); req.on('end', () => ok(b)); });
    (async () => {
      if (req.method === 'GET' && STATIC[u.pathname]) return send(200, fs.readFileSync(STATIC[u.pathname][0]), STATIC[u.pathname][1]);
      switch (`${req.method} ${u.pathname}`) {
        case 'POST /run': {
          let src = await body(), agent = q.agent || req.headers['x-agent'];
          if (/^\s*\{/.test(src)) { const j = JSON.parse(src); src = j.script; agent = j.agent || agent; }
          return send(200, fmt(s.run(agent, src || '')));
        }
        case 'GET /state': return send(200, MK.summary(s.model));
        case 'GET /lint': { const l = MK.lint(s.model); return send(200, l.length ? l.join('\n') : 'clean'); }
        case 'GET /script': return send(200, s.batches.map((b) => `; -- ${b.agent}\n${b.src}`).join('\n'));
        case 'GET /sheet.png': return send(200, X.sheetPNG(s.model, +q.size || 256), 'image/png');
        case 'GET /preview.png': return send(200, X.previewPNG(s.model, { yaw: +(q.yaw ?? 35), pitch: +(q.pitch ?? 25), size: +q.size || 384 }), 'image/png');
        case 'GET /texture.png': return send(200, X.texturePNG(s.model), 'image/png');
        case 'GET /export.json': return send(200, JSON.stringify(MK.javaModel(s.model).json, null, 1), 'application/json');
        case 'GET /export.bbmodel': return send(200, JSON.stringify(MK.bbmodel(s.model, 'data:image/png;base64,' + X.texturePNG(s.model).toString('base64'))), 'application/json');
        case 'POST /undo': s.undo(q.agent); return send(200, 'ok, ' + s.batches.length + ' batches left');
        case 'POST /reset': s.reset(); return send(200, 'ok');
        case 'POST /save': { const r = X.writeAll(s.model, path.resolve(q.dir || 'out/modelkit')); return send(200, r.files.concat(r.warnings.map((w) => 'warn: ' + w)).join('\n')); }
        case 'GET /events': {
          res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
          res.write('data: ' + JSON.stringify({ type: 'reset', batches: s.batches, agents: s.agents }) + '\n\n');
          s.clients.add(res); req.on('close', () => s.clients.delete(res));
          return;
        }
      }
      send(404, 'unknown endpoint; see GET /guide');
    })().catch((e) => send(400, 'error: ' + e.message));
  };
}

function start(port = +process.env.MODELKIT_PORT || 7788, host = '127.0.0.1') {
  const s = createSession();
  const server = http.createServer(handler(s));
  return new Promise((ok, no) => { server.once('error', no); server.listen(port, host, () => ok({ server, session: s, url: `http://${host === '0.0.0.0' ? 'localhost' : host}:${server.address().port}` })); });
}

module.exports = { start, createSession };
if (require.main === module) {
  start().then(({ url }) => console.log(`ModelKit viewer: ${url}\nAgents: POST ${url}/run?agent=NAME (script in body). Guide: ${url}/guide`));
}
