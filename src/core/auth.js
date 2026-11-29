'use strict';
const crypto = require('crypto');

/** Same as Java's UUID.nameUUIDFromBytes("OfflinePlayer:" + name). */
function offlineUuid(name) {
  const md5 = crypto.createHash('md5').update(`OfflinePlayer:${name}`, 'utf8').digest();
  md5[6] = (md5[6] & 0x0f) | 0x30; // version 3
  md5[8] = (md5[8] & 0x3f) | 0x80; // IETF variant
  const h = md5.toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function validUsername(name) { return /^[A-Za-z0-9_]{3,16}$/.test(name); }

/** Offline account. Microsoft sign-in plugs in here later (same shape). */
function offlineAccount(name) {
  return { type: 'offline', name, uuid: offlineUuid(name), accessToken: '0', userType: 'legacy', xuid: '0' };
}

module.exports = { offlineUuid, validUsername, offlineAccount };
