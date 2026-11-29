'use strict';
const test = require('node:test');
const assert = require('node:assert');
const msa = require('../src/core/msa');

/** Fake fetch: routes by URL; each route is a fn(body) → [status, json] or an array consumed in order. */
function fakeFetch(routes) {
  const calls = [];
  const f = async (url, init = {}) => {
    calls.push({ url, body: init.body });
    let r = routes[url];
    if (Array.isArray(r) && Array.isArray(r[0])) r = r.shift(); // queue of responses
    if (!r) return new Response('{}', { status: 404 });
    const [status, json] = typeof r === 'function' ? r(init.body) : r;
    return new Response(status === 204 ? null : JSON.stringify(json), { status });
  };
  f.calls = calls;
  return f;
}
const MS = 'https://login.microsoftonline.com/consumers/oauth2/v2.0';
const chain = (overrides = {}) => ({
  'https://user.auth.xboxlive.com/user/authenticate': [200, { Token: 'xbl', DisplayClaims: { xui: [{ uhs: 'UHS' }] } }],
  'https://xsts.auth.xboxlive.com/xsts/authorize': [200, { Token: 'xsts', DisplayClaims: { xui: [{ uhs: 'UHS', xid: '2535' }] } }],
  'https://api.minecraftservices.com/authentication/login_with_xbox': (body) => {
    assert.strictEqual(JSON.parse(body).identityToken, 'XBL3.0 x=UHS;xsts');
    return [200, { access_token: 'MC', expires_in: 86400 }];
  },
  'https://api.minecraftservices.com/minecraft/profile': [200, { id: '069a79f444e94726a5befca90e38aaf5', name: 'Notch' }],
  ...overrides,
});
const noSleep = async () => {};

test('device code → full login', async () => {
  const f = fakeFetch({
    [`${MS}/devicecode`]: [200, { device_code: 'DC', user_code: 'ABCD-1234', verification_uri: 'https://www.microsoft.com/link', interval: 5, expires_in: 900 }],
    [`${MS}/token`]: [[400, { error: 'authorization_pending' }], [400, { error: 'slow_down' }], [200, { access_token: 'MS', refresh_token: 'R1' }]],
    ...chain(),
  });
  const dc = await msa.startDeviceCode('client', { fetch: f });
  assert.strictEqual(dc.userCode, 'ABCD-1234');
  const ms = await msa.pollDeviceCode('client', dc, { fetch: f, sleep: noSleep });
  const { account, secrets } = await msa.completeLogin(ms, { fetch: f });
  assert.deepStrictEqual(account, { id: 'msa:069a79f444e94726a5befca90e38aaf5', type: 'msa', name: 'Notch', uuid: '069a79f4-44e9-4726-a5be-fca90e38aaf5' });
  assert.strictEqual(secrets.refreshToken, 'R1');
  assert.strictEqual(secrets.xuid, '2535');
  const la = msa.launchAccount(account, secrets);
  assert.strictEqual(la.accessToken, 'MC');
  assert.strictEqual(la.userType, 'msa');
  assert.ok(f.calls[0].body.includes('scope=XboxLive.signin+offline_access'));
});

test('missing client id is explained', async () => {
  await assert.rejects(msa.startDeviceCode('', { fetch: fakeFetch({}) }), /Azure client ID/);
});

test('declined and expired codes', async () => {
  const dc = { deviceCode: 'DC', interval: 1, expiresIn: 60 };
  await assert.rejects(msa.pollDeviceCode('c', dc, { fetch: fakeFetch({ [`${MS}/token`]: [400, { error: 'authorization_declined' }] }), sleep: noSleep }), /declined/);
  await assert.rejects(msa.pollDeviceCode('c', dc, { fetch: fakeFetch({ [`${MS}/token`]: [400, { error: 'expired_token' }] }), sleep: noSleep }), /expired/);
});

test('XSTS errors map to readable messages', async () => {
  const f = fakeFetch(chain({ 'https://xsts.auth.xboxlive.com/xsts/authorize': [401, { XErr: 2148916233 }] }));
  await assert.rejects(msa.minecraftToken('MS', { fetch: f }), /doesn't have an Xbox profile/);
});

test('account without the game', async () => {
  const f = fakeFetch(chain({ 'https://api.minecraftservices.com/minecraft/profile': [404, {}] }));
  await assert.rejects(msa.completeLogin({ accessToken: 'MS', refreshToken: 'R' }, { fetch: f }), /doesn't own Minecraft/);
});

test('unapproved client id gives a clear error', async () => {
  const f = fakeFetch(chain({ 'https://api.minecraftservices.com/authentication/login_with_xbox': [403, {}] }));
  await assert.rejects(msa.minecraftToken('MS', { fetch: f }), /approved by Mojang/);
});

test('ensureFresh keeps a valid token and refreshes an old one', async () => {
  const account = { id: 'msa:069a79f444e94726a5befca90e38aaf5', type: 'msa', name: 'Notch', uuid: '069a79f4-44e9-4726-a5be-fca90e38aaf5' };
  const fresh = { refreshToken: 'R1', mcToken: 'OLD', mcExpiresAt: Date.now() + 3600e3, xuid: '1' };
  const f0 = fakeFetch({});
  const same = await msa.ensureFresh('c', account, fresh, { fetch: f0 });
  assert.strictEqual(same.refreshed, false);
  assert.strictEqual(f0.calls.length, 0);

  const f = fakeFetch({ [`${MS}/token`]: (body) => { assert.ok(body.includes('grant_type=refresh_token')); return [200, { access_token: 'MS2', refresh_token: 'R2' }]; }, ...chain() });
  const out = await msa.ensureFresh('c', account, { ...fresh, mcExpiresAt: Date.now() - 1 }, { fetch: f });
  assert.strictEqual(out.refreshed, true);
  assert.strictEqual(out.secrets.mcToken, 'MC');
  assert.strictEqual(out.secrets.refreshToken, 'R2');
});

test('joinServer posts to Mojang session server with undashed uuid', async () => {
  const f = fakeFetch({ 'https://sessionserver.mojang.com/session/minecraft/join': (body) => {
    assert.deepStrictEqual(JSON.parse(body), { accessToken: 'MC', selectedProfile: '069a79f444e94726a5befca90e38aaf5', serverId: 'abc' });
    return [204, {}];
  } });
  await msa.joinServer('MC', '069a79f4-44e9-4726-a5be-fca90e38aaf5', 'abc', { fetch: f });
});
