#!/usr/bin/env node
'use strict';
// Run: node server/index.js [--port 8787] [--data ./social-data.json] [--allow-offline]
const path = require('path');
const { createSocialServer } = require('./social-server');

const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback; };
const port = Number(opt('--port', process.env.PORT || 8787));
const dataFile = path.resolve(opt('--data', process.env.ECLIENT_SOCIAL_DATA || 'social-data.json'));
const allowOffline = args.includes('--allow-offline') || process.env.ECLIENT_ALLOW_OFFLINE === '1';

const server = createSocialServer({ allowOffline, dataFile, log: (m) => console.log(new Date().toISOString(), m) });
server.listen(port).then((p) => {
  console.log(`EClient social server on port ${p} (data: ${dataFile}${allowOffline ? ', offline accounts allowed' : ''})`);
});
const stop = () => server.close().then(() => process.exit(0));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
