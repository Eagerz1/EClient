'use strict';
// Microsoft account sign-in for Minecraft: Java Edition.
// Device-code flow → Xbox Live → XSTS → Minecraft services token → profile.
// Needs an Azure app (client) ID that Mojang has approved for the Minecraft API.

const MS = 'https://login.microsoftonline.com/consumers/oauth2/v2.0';
const SCOPE = 'XboxLive.signin offline_access';
const XBL = 'https://user.auth.xboxlive.com/user/authenticate';
const XSTS = 'https://xsts.auth.xboxlive.com/xsts/authorize';
const MC = 'https://api.minecraftservices.com';

const XERR = {
  2148916233: "This Microsoft account doesn't have an Xbox profile yet. Sign in once at xbox.com, then try again.",
  2148916235: "Xbox Live isn't available in this account's country or region.",
  2148916236: 'This account needs adult verification on xbox.com (South Korea).',
  2148916237: 'This account needs adult verification on xbox.com (South Korea).',
  2148916238: 'This is a child account. An adult needs to add it to a Microsoft family first.',
};

const sleepDefault = (ms, signal) => new Promise((resolve, reject) => {
  const t = setTimeout(resolve, ms);
  if (signal) signal.addEventListener('abort', () => { clearTimeout(t); reject(new Error('Sign-in cancelled.')); }, { once: true });
});

async function postForm(f, url, body) {
  const res = await f(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: new URLSearchParams(body).toString() });
  return { ok: res.ok, status: res.status, json: await res.json().catch(() => ({})) };
}
async function postJson(f, url, body, headers = {}) {
  const res = await f(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers }, body: JSON.stringify(body) });
  return { ok: res.ok, status: res.status, json: await res.json().catch(() => ({})) };
}

function requireClientId(clientId) {
  if (!clientId) throw new Error('Microsoft sign-in needs an Azure client ID. Add one under Settings → Accounts → Advanced.');
}

/** Step 1: ask Microsoft for a code the user types at microsoft.com/link. */
async function startDeviceCode(clientId, { fetch: f = fetch } = {}) {
  requireClientId(clientId);
  const r = await postForm(f, `${MS}/devicecode`, { client_id: clientId, scope: SCOPE });
  if (!r.ok) throw new Error(r.json.error_description || `Microsoft sign-in failed (HTTP ${r.status}).`);
  return { deviceCode: r.json.device_code, userCode: r.json.user_code, verificationUri: r.json.verification_uri,
    interval: r.json.interval || 5, expiresIn: r.json.expires_in || 900, message: r.json.message };
}

/** Step 2: wait for the user to finish signing in. Resolves with Microsoft tokens. */
async function pollDeviceCode(clientId, dc, { fetch: f = fetch, signal, sleep = sleepDefault } = {}) {
  let interval = dc.interval;
  const deadline = Date.now() + dc.expiresIn * 1000;
  while (Date.now() < deadline) {
    await sleep(interval * 1000, signal);
    const r = await postForm(f, `${MS}/token`, { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', client_id: clientId, device_code: dc.deviceCode });
    if (r.ok) return { accessToken: r.json.access_token, refreshToken: r.json.refresh_token };
    const err = r.json.error;
    if (err === 'authorization_pending') continue;
    if (err === 'slow_down') { interval += 5; continue; }
    if (err === 'authorization_declined') throw new Error('Sign-in was declined.');
    if (err === 'expired_token') break;
    throw new Error(r.json.error_description || `Microsoft sign-in failed (${err || r.status}).`);
  }
  throw new Error('The sign-in code expired. Start again.');
}

async function refreshMicrosoft(clientId, refreshToken, { fetch: f = fetch } = {}) {
  requireClientId(clientId);
  const r = await postForm(f, `${MS}/token`, { grant_type: 'refresh_token', client_id: clientId, refresh_token: refreshToken, scope: SCOPE });
  if (!r.ok) throw new Error('Your Microsoft session expired. Sign in again under Settings → Accounts.');
  return { accessToken: r.json.access_token, refreshToken: r.json.refresh_token || refreshToken };
}

/** Steps 3–5: Microsoft token → Xbox Live → XSTS → Minecraft token. */
async function minecraftToken(msAccessToken, { fetch: f = fetch } = {}) {
  const xbl = await postJson(f, XBL, { Properties: { AuthMethod: 'RPS', SiteName: 'user.auth.xboxlive.com', RpsTicket: `d=${msAccessToken}` },
    RelyingParty: 'http://auth.xboxlive.com', TokenType: 'JWT' });
  if (!xbl.ok) throw new Error(`Xbox Live sign-in failed (HTTP ${xbl.status}).`);

  const xsts = await postJson(f, XSTS, { Properties: { SandboxId: 'RETAIL', UserTokens: [xbl.json.Token] },
    RelyingParty: 'rp://api.minecraftservices.com/', TokenType: 'JWT' });
  if (!xsts.ok) throw new Error(XERR[xsts.json.XErr] || `Xbox Live authorisation failed (HTTP ${xsts.status}).`);
  const claims = (xsts.json.DisplayClaims && xsts.json.DisplayClaims.xui && xsts.json.DisplayClaims.xui[0]) || {};

  const mc = await postJson(f, `${MC}/authentication/login_with_xbox`, { identityToken: `XBL3.0 x=${claims.uhs};${xsts.json.Token}` });
  if (!mc.ok) {
    if (mc.status === 403) throw new Error('This app is not approved for Minecraft sign-in yet. The Azure client ID must be approved by Mojang.');
    throw new Error(`Minecraft sign-in failed (HTTP ${mc.status}).`);
  }
  return { token: mc.json.access_token, expiresAt: Date.now() + (mc.json.expires_in || 86400) * 1000, xuid: claims.xid || '0' };
}

const dashUuid = (h) => `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;

async function minecraftProfile(mcToken, { fetch: f = fetch } = {}) {
  const res = await f(`${MC}/minecraft/profile`, { headers: { Authorization: `Bearer ${mcToken}`, Accept: 'application/json' } });
  if (res.status === 404) throw new Error("This Microsoft account doesn't own Minecraft: Java Edition.");
  if (!res.ok) throw new Error(`Couldn't load the Minecraft profile (HTTP ${res.status}).`);
  const p = await res.json();
  return { id: p.id, name: p.name };
}

/**
 * Turn Microsoft tokens into a stored account.
 * `account` is safe to show in the UI; `secrets` must be stored encrypted.
 */
async function completeLogin(ms, opts = {}) {
  const mc = await minecraftToken(ms.accessToken, opts);
  const profile = await minecraftProfile(mc.token, opts);
  return {
    account: { id: `msa:${profile.id}`, type: 'msa', name: profile.name, uuid: dashUuid(profile.id) },
    secrets: { refreshToken: ms.refreshToken, mcToken: mc.token, mcExpiresAt: mc.expiresAt, xuid: mc.xuid },
  };
}

/** Make sure the Minecraft token is valid for a while; refreshes through the whole chain if not. */
async function ensureFresh(clientId, account, secrets, opts = {}) {
  if (secrets.mcToken && secrets.mcExpiresAt - Date.now() > 10 * 60 * 1000) return { account, secrets, refreshed: false };
  const ms = await refreshMicrosoft(clientId, secrets.refreshToken, opts);
  const next = await completeLogin(ms, opts);
  if (next.account.id !== account.id) throw new Error('Signed in as a different Minecraft profile. Remove and re-add the account.');
  return { ...next, refreshed: true };
}

/**
 * Tell Mojang we're joining a server with this id (same as a Minecraft server login),
 * so that server can verify us with hasJoined.
 */
async function joinServer(mcToken, uuid, serverId, { fetch: f = fetch } = {}) {
  const r = await postJson(f, 'https://sessionserver.mojang.com/session/minecraft/join',
    { accessToken: mcToken, selectedProfile: uuid.replace(/-/g, ''), serverId });
  if (!r.ok) throw new Error(`Mojang session check failed (HTTP ${r.status}).`);
}

/** Shape launch.js expects. */
function launchAccount(account, secrets) {
  return { type: 'msa', name: account.name, uuid: account.uuid, accessToken: secrets.mcToken, userType: 'msa', xuid: secrets.xuid || '0' };
}

module.exports = { joinServer, startDeviceCode, pollDeviceCode, refreshMicrosoft, minecraftToken, minecraftProfile, completeLogin, ensureFresh, launchAccount, dashUuid, XERR };
