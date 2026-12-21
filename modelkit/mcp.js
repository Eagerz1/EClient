#!/usr/bin/env node
'use strict';
// MCP (stdio, JSON-RPC 2.0) bridge to the ModelKit session server. Starts the server if none is running,
// so the live viewer (http://localhost:7788) shows every agent's cursor. Each MCP client = one agent;
// set MODELKIT_AGENT to name it (otherwise the client's name is used).
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = +process.env.MODELKIT_PORT || 7788;
let agent = process.env.MODELKIT_AGENT || '';

function call(method, p, body) {
  return new Promise((ok, no) => {
    const req = http.request({ host: '127.0.0.1', port: PORT, method, path: p, headers: { 'content-type': 'text/plain' } }, (res) => {
      const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => ok({ type: res.headers['content-type'] || '', buf: Buffer.concat(chunks) }));
    });
    req.on('error', no); req.end(body);
  });
}
async function ensureServer() {
  try { await call('GET', '/state'); } catch { await require('./server').start(PORT); process.stderr.write(`ModelKit viewer: http://localhost:${PORT}\n`); }
}

const GUIDE = fs.readFileSync(path.join(__dirname, 'AGENT_GUIDE.md'), 'utf8');
const TOOLS = [
  { name: 'modelkit_run', description: 'Run ModelKit script lines (geometry + texture ops) against the shared model. Read modelkit_guide once first. Returns "ok N ops" or per-line errors.',
    inputSchema: { type: 'object', properties: { script: { type: 'string' }, agent: { type: 'string', description: 'Your role name, e.g. "blockout" or "metal". Shown on your cursor.' } }, required: ['script'] } },
  { name: 'modelkit_state', description: 'Compact text summary: elements (bounds, group, rotation, face sizes in texels), ramps, layers.', inputSchema: { type: 'object', properties: {} } },
  { name: 'modelkit_view', description: 'Render the model as an image to check your work. Default: 4-angle contact sheet. Pass yaw/pitch for a single view, texture=true for the texture atlas.',
    inputSchema: { type: 'object', properties: { yaw: { type: 'number' }, pitch: { type: 'number' }, texture: { type: 'boolean' } } } },
  { name: 'modelkit_lint', description: 'Quality check: lists invisible or flat faces, floating parts and Java export problems, or "clean". Run before saving.', inputSchema: { type: 'object', properties: {} } },
  { name: 'modelkit_undo', description: 'Undo your last run batch.', inputSchema: { type: 'object', properties: { agent: { type: 'string' } } } },
  { name: 'modelkit_save', description: 'Write NAME.bbmodel, NAME.json (Java), NAME.png and a preview to a folder (default out/modelkit).', inputSchema: { type: 'object', properties: { dir: { type: 'string' } } } },
  { name: 'modelkit_guide', description: 'The ModelKit script language and the texture quality rules. Read once per session.', inputSchema: { type: 'object', properties: {} } },
];

async function tool(name, a) {
  const who = encodeURIComponent(a.agent || agent || 'agent');
  const text = (r) => ({ content: [{ type: 'text', text: r.buf.toString() }] });
  const image = (r) => ({ content: [{ type: 'image', data: r.buf.toString('base64'), mimeType: 'image/png' }] });
  switch (name) {
    case 'modelkit_guide': return { content: [{ type: 'text', text: GUIDE }] };
    case 'modelkit_run': return text(await call('POST', '/run?agent=' + who, a.script));
    case 'modelkit_state': return text(await call('GET', '/state'));
    case 'modelkit_lint': return text(await call('GET', '/lint'));
    case 'modelkit_view': return image(await call('GET', a.texture ? '/texture.png' : a.yaw != null || a.pitch != null ? `/preview.png?yaw=${+a.yaw || 0}&pitch=${+a.pitch || 0}` : '/sheet.png'));
    case 'modelkit_undo': return text(await call('POST', '/undo?agent=' + who));
    case 'modelkit_save': return text(await call('POST', '/save?dir=' + encodeURIComponent(a.dir || 'out/modelkit')));
  }
  throw new Error('unknown tool ' + name);
}

let buf = '';
const reply = (id, result, error) => process.stdout.write(JSON.stringify(error ? { jsonrpc: '2.0', id, error } : { jsonrpc: '2.0', id, result }) + '\n');
process.stdin.on('data', (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
    if (!line) continue;
    let msg; try { msg = JSON.parse(line); } catch { continue; }
    handle(msg).catch((e) => msg.id != null && reply(msg.id, null, { code: -32603, message: e.message }));
  }
});
async function handle(msg) {
  if (msg.method === 'initialize') {
    agent = agent || (msg.params && msg.params.clientInfo && msg.params.clientInfo.name) || 'agent';
    await ensureServer();
    return reply(msg.id, { protocolVersion: (msg.params && msg.params.protocolVersion) || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'modelkit', version: '0.1.0' } });
  }
  if (msg.method === 'tools/list') return reply(msg.id, { tools: TOOLS });
  if (msg.method === 'tools/call') {
    try { return reply(msg.id, await tool(msg.params.name, msg.params.arguments || {})); }
    catch (e) { return reply(msg.id, { content: [{ type: 'text', text: 'error: ' + e.message }], isError: true }); }
  }
  if (msg.method === 'ping') return reply(msg.id, {});
  if (msg.id != null && !msg.method.startsWith('notifications/')) reply(msg.id, null, { code: -32601, message: 'method not found' });
}
