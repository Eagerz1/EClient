'use strict';
// EClient friends & chat server.
// Identity: Microsoft accounts prove who they are with Mojang's session server
// (the same join/hasJoined handshake Minecraft servers use). Offline accounts
// can't be verified and are only accepted when `allowOffline` is on (LAN/testing).
const http = require('http');
const fs = require('fs');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const NAME_RE = /^[A-Za-z0-9_]{3,16}$/;
const LIMITS = { text: 1000, chatName: 40, status: 64, chatMembers: 20, history: 500, page: 50, rate: 10, rateWindowMs: 5000, authTimeoutMs: 15000 };

const dash = (h) => (h.includes('-') ? h : `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`);
function offlineUuid(name) {
  const md5 = crypto.createHash('md5').update(`OfflinePlayer:${name}`, 'utf8').digest();
  md5[6] = (md5[6] & 0x0f) | 0x30; md5[8] = (md5[8] & 0x3f) | 0x80;
  return dash(md5.toString('hex'));
}

async function mojangHasJoined(name, serverId) {
  const url = `https://sessionserver.mojang.com/session/minecraft/hasJoined?username=${encodeURIComponent(name)}&serverId=${encodeURIComponent(serverId)}`;
  const res = await fetch(url);
  if (res.status !== 200) return null;
  const p = await res.json();
  return { uuid: dash(p.id), name: p.name };
}

class Store {
  constructor(file) {
    this.file = file;
    this.data = { users: {}, chats: {} };
    if (file) { try { this.data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* new store */ } }
    this.timer = null;
  }
  save() {
    if (!this.file || this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.data));
      fs.renameSync(tmp, this.file);
    }, 500);
  }
  flush() { if (this.timer) { clearTimeout(this.timer); this.timer = null; if (this.file) fs.writeFileSync(this.file, JSON.stringify(this.data)); } }
  user(uuid) { return this.data.users[uuid]; }
  byName(name) { const n = name.toLowerCase(); return Object.entries(this.data.users).find(([, u]) => u.name.toLowerCase() === n); }
  ensureUser(uuid, name, offline) {
    let u = this.data.users[uuid];
    if (!u) u = this.data.users[uuid] = { name, offline: Boolean(offline), friends: [], incoming: [], outgoing: [] };
    u.name = name; // names can change on Mojang's side
    this.save();
    return u;
  }
}

function createSocialServer({ allowOffline = false, dataFile = null, hasJoined = mojangHasJoined, log = () => {} } = {}) {
  const store = new Store(dataFile);
  const online = new Map(); // uuid -> Set<ws>
  const presence = new Map(); // uuid -> status text

  const httpServer = http.createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end('EClient social server\n'); });
  const wss = new WebSocketServer({ server: httpServer, maxPayload: 16 * 1024 });

  const send = (ws, msg) => { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); };
  const sendTo = (uuid, msg) => { for (const ws of online.get(uuid) || []) send(ws, msg); };
  const nameOf = (uuid) => (store.user(uuid) || {}).name || 'Unknown';
  const isOnline = (uuid) => online.has(uuid);

  function stateFor(uuid) {
    const u = store.user(uuid);
    const person = (id) => ({ uuid: id, name: nameOf(id) });
    const chats = Object.entries(store.data.chats)
      .filter(([, c]) => c.members.includes(uuid))
      .map(([id, c]) => ({ id, name: c.name, direct: !c.name, members: c.members.map(person), last: c.messages[c.messages.length - 1] || null }))
      .sort((a, b) => ((b.last && b.last.at) || 0) - ((a.last && a.last.at) || 0));
    return {
      me: { uuid, name: u.name, offline: u.offline },
      friends: u.friends.map((id) => ({ ...person(id), online: isOnline(id), status: isOnline(id) ? presence.get(id) || 'Online' : null }))
        .sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name)),
      incoming: u.incoming.map(person),
      outgoing: u.outgoing.map(person),
      chats,
    };
  }
  const pushState = (uuid) => { if (isOnline(uuid)) sendTo(uuid, { t: 'state', state: stateFor(uuid) }); };
  const pushFriendsOf = (uuid) => { for (const f of (store.user(uuid) || { friends: [] }).friends) pushState(f); };

  const without = (arr, x) => arr.filter((y) => y !== x);
  class Fail extends Error {}
  const fail = (m) => { throw new Fail(m); };
  const str = (v, max, what) => { if (typeof v !== 'string' || !v.trim() || v.length > max) fail(`Invalid ${what}.`); return v.trim(); };
  const chatFor = (me, id) => { const c = typeof id === 'string' && store.data.chats[id]; if (!c || !c.members.includes(me)) fail('Chat not found.'); return c; };

  const handlers = {
    'friend.add'(me, { name }) {
      if (typeof name !== 'string' || !NAME_RE.test(name)) fail('Enter a valid Minecraft username.');
      const found = store.byName(name);
      if (!found) fail(`No EClient user called ${name}. They need to sign in to EClient once first.`);
      const [them, other] = found;
      const u = store.user(me);
      if (them === me) fail("You can't add yourself.");
      if (u.friends.includes(them)) fail(`${other.name} is already your friend.`);
      if (u.outgoing.includes(them)) fail(`Request already sent to ${other.name}.`);
      if (u.incoming.includes(them)) return handlers['friend.accept'](me, { uuid: them }); // they asked first
      u.outgoing.push(them); other.incoming.push(me);
      store.save(); pushState(me); pushState(them);
    },
    'friend.accept'(me, { uuid }) {
      const u = store.user(me); const o = store.user(uuid);
      if (!o || !u.incoming.includes(uuid)) fail('No such request.');
      u.incoming = without(u.incoming, uuid); o.outgoing = without(o.outgoing, me);
      u.friends.push(uuid); o.friends.push(me);
      store.save(); pushState(me); pushState(uuid);
    },
    'friend.decline'(me, { uuid }) {
      const u = store.user(me); const o = store.user(uuid);
      if (!o || !u.incoming.includes(uuid)) fail('No such request.');
      u.incoming = without(u.incoming, uuid); o.outgoing = without(o.outgoing, me);
      store.save(); pushState(me); pushState(uuid);
    },
    'friend.cancel'(me, { uuid }) {
      const u = store.user(me); const o = store.user(uuid);
      if (!o || !u.outgoing.includes(uuid)) fail('No such request.');
      u.outgoing = without(u.outgoing, uuid); o.incoming = without(o.incoming, me);
      store.save(); pushState(me); pushState(uuid);
    },
    'friend.remove'(me, { uuid }) {
      const u = store.user(me); const o = store.user(uuid);
      if (!o || !u.friends.includes(uuid)) fail('Not your friend.');
      u.friends = without(u.friends, uuid); o.friends = without(o.friends, me);
      store.save(); pushState(me); pushState(uuid);
    },
    presence(me, { status }) {
      presence.set(me, typeof status === 'string' ? status.slice(0, LIMITS.status) : 'Online');
      pushFriendsOf(me);
    },
    'chat.dm'(me, { uuid }) {
      if (!store.user(me).friends.includes(uuid)) fail('You can only message friends.');
      const existing = Object.entries(store.data.chats).find(([, c]) => !c.name && c.members.length === 2 && c.members.includes(me) && c.members.includes(uuid));
      if (existing) return { chatId: existing[0] };
      const id = crypto.randomUUID();
      store.data.chats[id] = { name: null, owner: me, members: [me, uuid], messages: [] };
      store.save(); pushState(me); pushState(uuid);
      return { chatId: id };
    },
    'chat.create'(me, { name, members }) {
      const title = str(name, LIMITS.chatName, 'group name');
      const u = store.user(me);
      if (!Array.isArray(members) || !members.length) fail('Pick at least one friend.');
      const list = [...new Set(members)];
      if (list.some((m) => !u.friends.includes(m))) fail('You can only add friends to a group.');
      if (list.length + 1 > LIMITS.chatMembers) fail(`Groups can have up to ${LIMITS.chatMembers} people.`);
      const id = crypto.randomUUID();
      store.data.chats[id] = { name: title, owner: me, members: [me, ...list], messages: [] };
      store.save();
      for (const m of store.data.chats[id].members) pushState(m);
      return { chatId: id };
    },
    'chat.add'(me, { chatId, uuid }) {
      const c = chatFor(me, chatId);
      if (!c.name) fail("Direct messages can't have more people. Create a group instead.");
      if (!store.user(me).friends.includes(uuid)) fail('You can only add friends.');
      if (c.members.includes(uuid)) fail('Already in this group.');
      if (c.members.length >= LIMITS.chatMembers) fail('This group is full.');
      c.members.push(uuid);
      store.save();
      for (const m of c.members) pushState(m);
    },
    'chat.rename'(me, { chatId, name }) {
      const c = chatFor(me, chatId);
      if (!c.name) fail("Direct messages don't have a name.");
      c.name = str(name, LIMITS.chatName, 'group name');
      store.save();
      for (const m of c.members) pushState(m);
    },
    'chat.leave'(me, { chatId }) {
      const c = chatFor(me, chatId);
      c.members = without(c.members, me);
      if (!c.members.length) delete store.data.chats[chatId];
      store.save(); pushState(me);
      for (const m of c.members) pushState(m);
    },
    'chat.send'(me, { chatId, text }) {
      const c = chatFor(me, chatId);
      const body = str(text, LIMITS.text, 'message');
      if (!c.name && !store.user(me).friends.includes(c.members.find((m) => m !== me))) fail('You can only message friends.');
      const msg = { id: crypto.randomUUID(), from: me, name: nameOf(me), text: body, at: Date.now() };
      c.messages.push(msg);
      if (c.messages.length > LIMITS.history) c.messages.splice(0, c.messages.length - LIMITS.history);
      store.save();
      for (const m of c.members) sendTo(m, { t: 'message', chatId, msg });
      return { id: msg.id };
    },
    'chat.history'(me, { chatId, before }) {
      const c = chatFor(me, chatId);
      let msgs = c.messages;
      if (typeof before === 'number') msgs = msgs.filter((m) => m.at < before);
      return { messages: msgs.slice(-LIMITS.page) };
    },
  };

  wss.on('connection', (ws) => {
    const serverId = crypto.randomBytes(10).toString('hex');
    let me = null;
    let hits = [];
    const authTimer = setTimeout(() => { if (!me) ws.close(4001, 'auth timeout'); }, LIMITS.authTimeoutMs);
    send(ws, { t: 'challenge', serverId });

    ws.on('message', async (raw) => {
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch { return ws.close(4000, 'bad json'); }
      if (!msg || typeof msg.t !== 'string') return;
      const reply = (extra) => msg.reqId != null && send(ws, { t: 'reply', reqId: msg.reqId, ...extra });

      if (!me) {
        if (msg.t !== 'auth') return ws.close(4001, 'auth first');
        try {
          let ident;
          if (msg.mode === 'msa') {
            if (typeof msg.name !== 'string' || !NAME_RE.test(msg.name)) fail('Bad name.');
            ident = await hasJoined(msg.name, serverId);
            if (!ident) fail("Couldn't verify your Minecraft account with Mojang.");
          } else if (msg.mode === 'offline') {
            if (!allowOffline) fail('This server only accepts Microsoft accounts.');
            if (typeof msg.name !== 'string' || !NAME_RE.test(msg.name)) fail('Bad name.');
            ident = { uuid: offlineUuid(msg.name), name: msg.name, offline: true };
            const taken = store.byName(msg.name);
            if (taken && taken[0] !== ident.uuid) fail('That name belongs to a verified account.');
          } else fail('Unknown sign-in mode.');
          clearTimeout(authTimer);
          me = ident.uuid;
          store.ensureUser(me, ident.name, ident.offline);
          if (!online.has(me)) online.set(me, new Set());
          online.get(me).add(ws);
          send(ws, { t: 'ready', state: stateFor(me) });
          pushFriendsOf(me);
          log(`signed in: ${ident.name}`);
        } catch (e) {
          send(ws, { t: 'auth-failed', message: e instanceof Fail ? e.message : 'Sign-in failed.' });
          ws.close(4003, 'auth failed');
        }
        return;
      }

      const now = Date.now();
      hits = hits.filter((h) => now - h < LIMITS.rateWindowMs);
      if (hits.length >= LIMITS.rate) return reply({ ok: false, error: 'Slow down a little.' });
      hits.push(now);

      const h = Object.prototype.hasOwnProperty.call(handlers, msg.t) && handlers[msg.t];
      if (!h) return reply({ ok: false, error: 'Unknown request.' });
      try {
        const result = await h(me, msg.data || {});
        reply({ ok: true, result: result || null });
      } catch (e) {
        reply({ ok: false, error: e instanceof Fail ? e.message : 'Something went wrong.' });
        if (!(e instanceof Fail)) log(e);
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimer);
      if (!me) return;
      const set = online.get(me);
      if (set) { set.delete(ws); if (!set.size) { online.delete(me); presence.delete(me); pushFriendsOf(me); } }
    });
  });

  return {
    listen: (port = 8787, host = '0.0.0.0') => new Promise((r) => httpServer.listen(port, host, () => r(httpServer.address().port))),
    close: () => new Promise((r) => { store.flush(); for (const c of wss.clients) c.terminate(); wss.close(); httpServer.close(() => r()); }),
    store,
  };
}

module.exports = { createSocialServer, offlineUuid, LIMITS };
