'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { extractMessages, approved } = require('../src/core/collab');
const P = require('../src/core/projects');

test('extracts messages to the other agent', () => {
  const t = 'Done.\n@chatgpt: please write tests\nfor utils.js\n\n@claude: ignore\n@ChatGPT: and lint';
  assert.deepStrictEqual(extractMessages(t, 'codex'), ['please write tests\nfor utils.js', 'and lint']);
  assert.deepStrictEqual(extractMessages(t, 'claude'), ['ignore']);
  assert.deepStrictEqual(extractMessages('no messages', 'codex'), []);
});

test('detects approval', () => {
  assert.ok(approved('APPROVED\nlooks good'));
  assert.ok(approved('**Approved**'));
  assert.ok(!approved('Not approved yet'));
});

test('repo name from git url', () => {
  assert.strictEqual(P.repoName('https://github.com/me/app.git'), 'app');
  assert.strictEqual(P.repoName('git@github.com:me/site'), 'site');
  assert.throws(() => P.repoName('hello'));
});

test('imports projects from Claude, Codex and T3', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'duet-'));
  const a = path.join(home, 'a'), b = path.join(home, 'b'), c = path.join(home, 'c');
  [a, b, c].forEach(d => fs.mkdirSync(d));
  fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ projects: { [a]: {}, '/gone': {} } }));
  fs.mkdirSync(path.join(home, '.codex/sessions/2026/12/01'), { recursive: true });
  fs.writeFileSync(path.join(home, '.codex/sessions/2026/12/01/rollout-1.jsonl'), JSON.stringify({ type: 'session_meta', payload: { cwd: b } }) + '\n');
  fs.mkdirSync(path.join(home, '.t3/userdata'), { recursive: true });
  fs.writeFileSync(path.join(home, '.t3/userdata/state.sqlite'), '');
  assert.deepStrictEqual(P.importClaude(home).map(x => x.path), [a]);
  assert.deepStrictEqual(P.importCodex(home).map(x => x.path), [b]);
  const t3 = P.importT3(home, () => ({ all: () => [{ title: 'C', workspace_root: c }] }));
  assert.deepStrictEqual(t3, [{ name: 'C', path: c, source: 'T3 Code' }]);
  const store = { projects: [] };
  P.addProject(store, { path: a }); P.addProject(store, { path: a });
  assert.strictEqual(store.projects.length, 1);
});
