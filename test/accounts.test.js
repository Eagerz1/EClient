'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { AccountStore } = require('../src/core/accounts');

// Toy reversible cipher standing in for Electron safeStorage.
const cipher = { available: () => true, encrypt: (s) => Buffer.from(s).reverse(), decrypt: (b) => Buffer.from(b).reverse().toString() };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ecl-acc-'));

test('offline accounts, migration, active switching, removal', () => {
  const dir = tmp();
  try {
    const s = new AccountStore(dir, cipher, { legacyUsername: 'Steve_Builds' });
    assert.strictEqual(s.active().name, 'Steve_Builds');
    s.addOffline('Alex');
    assert.strictEqual(s.active().name, 'Alex');
    assert.throws(() => s.addOffline('no spaces'), /3–16/);
    s.setActive('offline:steve_builds');
    const again = new AccountStore(dir, cipher, { legacyUsername: 'Ignored' });
    assert.deepStrictEqual(again.list().map((a) => [a.name, a.active]), [['Steve_Builds', true], ['Alex', false]]);
    again.remove('offline:steve_builds');
    assert.strictEqual(again.active().name, 'Alex');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('microsoft secrets are encrypted on disk and removed with the account', () => {
  const dir = tmp();
  try {
    const s = new AccountStore(dir, cipher);
    const acc = { id: 'msa:abc', type: 'msa', name: 'Notch', uuid: 'x' };
    s.upsertMsa(acc, { refreshToken: 'SECRET-REFRESH', mcToken: 'SECRET-MC', mcExpiresAt: 1 });
    const pub = fs.readFileSync(path.join(dir, 'accounts.json'), 'utf8');
    const sec = fs.readFileSync(path.join(dir, 'accounts.secure'));
    assert.ok(!pub.includes('SECRET'));
    assert.ok(!sec.toString().includes('SECRET-REFRESH'));
    assert.strictEqual(new AccountStore(dir, cipher).getSecrets('msa:abc').mcToken, 'SECRET-MC');
    s.remove('msa:abc');
    assert.strictEqual(new AccountStore(dir, cipher).getSecrets('msa:abc'), null);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('without encryption, tokens never touch the disk', () => {
  const dir = tmp();
  try {
    const s = new AccountStore(dir, { available: () => false });
    s.upsertMsa({ id: 'msa:abc', type: 'msa', name: 'Notch', uuid: 'x' }, { refreshToken: 'R', mcToken: 'M' });
    assert.strictEqual(s.getSecrets('msa:abc').mcToken, 'M');
    assert.ok(!fs.existsSync(path.join(dir, 'accounts.secure')));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
