'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createSocialServer } = require('../server/social-server');
const { SocialClient } = require('../src/core/social');

// Fake Mojang: names in `verified` pass hasJoined with a fixed uuid.
const verified = { Alice: '11111111111111111111111111111111', Bob: '22222222222222222222222222222222', Cara: '33333333333333333333333333333333' };
const hasJoined = async (name) => (verified[name] ? { uuid: verified[name].replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, '$1-$2-$3-$4-$5'), name } : null);

const once = (em, ev, pred = () => true) => new Promise((resolve) => {
  const h = (x) => { if (pred(x)) { em.off(ev, h); resolve(x); } };
  em.on(ev, h);
});
async function client(port, name, mode = 'msa') {
  const c = new SocialClient({ url: `ws://127.0.0.1:${port}`, identify: async () => ({ mode, name }), reconnect: false });
  const ready = Promise.race([once(c, 'state'), once(c, 'status', (s) => s.status === 'error').then((s) => { throw new Error(s.error); })]);
  c.connect();
  await ready;
  return c;
}
const waitState = (c, pred) => (pred(c.state) ? Promise.resolve(c.state) : once(c, 'state', pred));

async function withServer(opts, fn) {
  const srv = createSocialServer({ hasJoined, ...opts });
  const port = await srv.listen(0, '127.0.0.1');
  const clients = [];
  try { await fn(port, async (...a) => { const c = await client(port, ...a); clients.push(c); return c; }, srv); }
  finally { clients.forEach((c) => c.close()); await srv.close(); }
}

test('friends: request, accept, presence, remove', () => withServer({}, async (port, connect) => {
  const alice = await connect('Alice');
  const bob = await connect('Bob');
  await assert.rejects(alice.request('friend.add', { name: 'Nobody' }), /No EClient user/);
  await assert.rejects(alice.request('friend.add', { name: 'Alice' }), /yourself/);

  await alice.request('friend.add', { name: 'bob' }); // case-insensitive
  const b = await waitState(bob, (s) => s.incoming.length === 1);
  assert.strictEqual(b.incoming[0].name, 'Alice');
  await assert.rejects(alice.request('friend.add', { name: 'Bob' }), /already sent/);

  await bob.request('friend.accept', { uuid: b.incoming[0].uuid });
  const a = await waitState(alice, (s) => s.friends.length === 1);
  assert.deepStrictEqual([a.friends[0].name, a.friends[0].online, a.friends[0].status], ['Bob', true, 'Online']);

  await bob.request('presence', { status: 'Playing 1.21.4' });
  await waitState(alice, (s) => s.friends[0].status === 'Playing 1.21.4');

  bob.close();
  await waitState(alice, (s) => s.friends[0].online === false);

  await alice.request('friend.remove', { uuid: a.friends[0].uuid });
  await waitState(alice, (s) => s.friends.length === 0);
}));

test('mutual requests become a friendship; decline and cancel', () => withServer({}, async (port, connect) => {
  const alice = await connect('Alice');
  const bob = await connect('Bob');
  const cara = await connect('Cara');
  await alice.request('friend.add', { name: 'Bob' });
  await waitState(bob, (s) => s.incoming.length === 1);
  await bob.request('friend.add', { name: 'Alice' }); // Bob asks back → accepted
  await waitState(alice, (s) => s.friends.length === 1 && s.outgoing.length === 0);

  await cara.request('friend.add', { name: 'Alice' });
  const s = await waitState(alice, (x) => x.incoming.length === 1);
  await alice.request('friend.decline', { uuid: s.incoming[0].uuid });
  await waitState(cara, (x) => x.outgoing.length === 0);

  await cara.request('friend.add', { name: 'Bob' });
  const c = await waitState(cara, (x) => x.outgoing.length === 1);
  await cara.request('friend.cancel', { uuid: c.outgoing[0].uuid });
  await waitState(bob, (x) => x.incoming.length === 0);
}));

async function befriend(a, b, bName) {
  await a.request('friend.add', { name: bName });
  const s = await waitState(b, (x) => x.incoming.length > 0);
  await b.request('friend.accept', { uuid: s.incoming[0].uuid });
  await waitState(a, (x) => x.friends.some((f) => f.name === bName));
}

test('direct messages and group chats', () => withServer({}, async (port, connect) => {
  const alice = await connect('Alice');
  const bob = await connect('Bob');
  const cara = await connect('Cara');
  await befriend(alice, bob, 'Bob');
  const bobId = alice.state.friends[0].uuid;
  const caraId = (await waitState(cara, () => true)).me.uuid;

  // DM: same chat returned twice
  const { chatId } = await alice.request('chat.dm', { uuid: bobId });
  assert.strictEqual((await alice.request('chat.dm', { uuid: bobId })).chatId, chatId);
  await assert.rejects(alice.request('chat.dm', { uuid: caraId }), /only message friends/);

  const got = once(bob, 'message');
  await alice.request('chat.send', { chatId, text: '  hi bob  ' });
  const m = await got;
  assert.deepStrictEqual([m.chatId, m.msg.text, m.msg.name], [chatId, 'hi bob', 'Alice']);
  await assert.rejects(alice.request('chat.send', { chatId, text: 'x'.repeat(1001) }), /Invalid message/);
  await assert.rejects(cara.request('chat.send', { chatId, text: 'sneaky' }), /Chat not found/);

  // Group: only friends can be added
  await assert.rejects(alice.request('chat.create', { name: 'Builders', members: [bobId, caraId] }), /only add friends/);
  await befriend(alice, cara, 'Cara');
  const g = await alice.request('chat.create', { name: 'Builders', members: [bobId, caraId] });
  const cs = await waitState(cara, (s) => s.chats.some((c) => c.id === g.chatId));
  assert.deepStrictEqual(cs.chats.find((c) => c.id === g.chatId).members.map((x) => x.name).sort(), ['Alice', 'Bob', 'Cara']);

  const toBob = once(bob, 'message', (x) => x.chatId === g.chatId);
  const toCara = once(cara, 'message', (x) => x.chatId === g.chatId);
  await cara.request('chat.send', { chatId: g.chatId, text: 'hello group' });
  await Promise.all([toBob, toCara]);
  const hist = await bob.request('chat.history', { chatId: g.chatId });
  assert.deepStrictEqual(hist.messages.map((x) => x.text), ['hello group']);

  await bob.request('chat.leave', { chatId: g.chatId });
  await waitState(bob, (s) => !s.chats.some((c) => c.id === g.chatId));
  await assert.rejects(bob.request('chat.send', { chatId: g.chatId, text: 'back?' }), /Chat not found/);
}));

test('identity: unverified names rejected, offline only when allowed, no impersonation', async () => {
  await withServer({}, async (port) => {
    await assert.rejects(client(port, 'Mallory'), /verify/);
    await assert.rejects(client(port, 'Alice', 'offline'), /only accepts Microsoft/);
  });
  await withServer({ allowOffline: true }, async (port, connect) => {
    await connect('Alice'); // verified Alice registers the name
    await assert.rejects(client(port, 'Alice', 'offline'), /belongs to a verified account/);
    const dave = await connect('Dave_1', 'offline');
    assert.strictEqual(dave.state.me.offline, true);
  });
});

test('rate limit and unknown requests', () => withServer({}, async (port, connect) => {
  const alice = await connect('Alice');
  const results = await Promise.allSettled(Array.from({ length: 14 }, () => alice.request('presence', { status: 'x' })));
  assert.ok(results.some((r) => r.status === 'rejected' && /Slow down/.test(r.reason.message)));
  await assert.rejects(alice.request('admin.deleteEverything'), /Unknown request/);
}));

test('data survives a restart', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecl-social-'));
  const dataFile = path.join(dir, 'social.json');
  try {
    await withServer({ dataFile }, async (port, connect) => {
      const alice = await connect('Alice');
      const bob = await connect('Bob');
      await befriend(alice, bob, 'Bob');
      const { chatId } = await alice.request('chat.dm', { uuid: alice.state.friends[0].uuid });
      await alice.request('chat.send', { chatId, text: 'remember me' });
    });
    await withServer({ dataFile }, async (port, connect) => {
      const bob = await connect('Bob');
      assert.strictEqual(bob.state.friends[0].name, 'Alice');
      assert.strictEqual(bob.state.chats[0].last.text, 'remember me');
    });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
