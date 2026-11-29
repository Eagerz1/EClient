'use strict';
// Account list (offline + Microsoft). Public info goes to accounts.json; Microsoft
// tokens go to accounts.secure, encrypted with the `cipher` passed in
// (Electron safeStorage in the app). Without a working cipher, tokens are kept
// in memory only and never written to disk in plain text.
const fs = require('fs');
const path = require('path');
const { offlineUuid, validUsername } = require('./auth');

class AccountStore {
  constructor(root, cipher, { legacyUsername } = {}) {
    this.file = path.join(root, 'accounts.json');
    this.secureFile = path.join(root, 'accounts.secure');
    this.cipher = cipher;
    this.mem = {};
    this.data = this.read();
    if (!this.data.accounts.length && legacyUsername && validUsername(legacyUsername)) {
      this.addOffline(legacyUsername); // migrate the old single-username setting
    }
  }

  read() {
    try {
      const d = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      return { accounts: Array.isArray(d.accounts) ? d.accounts : [], activeId: d.activeId || null };
    } catch { return { accounts: [], activeId: null }; }
  }
  write() { fs.mkdirSync(path.dirname(this.file), { recursive: true }); fs.writeFileSync(this.file, JSON.stringify(this.data, null, 2)); }

  get persistentSecrets() { return Boolean(this.cipher && this.cipher.available()); }
  readSecrets() {
    if (!this.persistentSecrets) return this.mem;
    try { return JSON.parse(this.cipher.decrypt(fs.readFileSync(this.secureFile))); } catch { return {}; }
  }
  writeSecrets(all) {
    if (!this.persistentSecrets) { this.mem = all; return; }
    fs.writeFileSync(this.secureFile, this.cipher.encrypt(JSON.stringify(all)), { mode: 0o600 });
  }

  list() { return this.data.accounts.map((a) => ({ ...a, active: a.id === this.data.activeId })); }
  active() { return this.data.accounts.find((a) => a.id === this.data.activeId) || this.data.accounts[0] || null; }

  addOffline(name) {
    if (!validUsername(name)) throw new Error('Username must be 3–16 letters, numbers or _.');
    const id = `offline:${name.toLowerCase()}`;
    if (!this.data.accounts.some((a) => a.id === id)) this.data.accounts.push({ id, type: 'offline', name, uuid: offlineUuid(name) });
    this.data.activeId = id;
    this.write();
    return id;
  }

  upsertMsa(account, secrets) {
    const i = this.data.accounts.findIndex((a) => a.id === account.id);
    if (i >= 0) this.data.accounts[i] = account; else this.data.accounts.push(account);
    this.data.activeId = account.id;
    this.write();
    this.setSecrets(account.id, secrets);
  }

  getSecrets(id) { return this.readSecrets()[id] || null; }
  setSecrets(id, secrets) { const all = this.readSecrets(); all[id] = secrets; this.writeSecrets(all); }

  remove(id) {
    this.data.accounts = this.data.accounts.filter((a) => a.id !== id);
    if (this.data.activeId === id) this.data.activeId = this.data.accounts[0] ? this.data.accounts[0].id : null;
    this.write();
    const all = this.readSecrets();
    if (all[id]) { delete all[id]; this.writeSecrets(all); }
  }

  setActive(id) {
    if (!this.data.accounts.some((a) => a.id === id)) throw new Error('Unknown account.');
    this.data.activeId = id;
    this.write();
  }
}

module.exports = { AccountStore };
