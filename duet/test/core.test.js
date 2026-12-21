'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { buildArgs, parseLine, handoffPrompt } = require('../src/core/agents');
const { loadSkills, withSkills } = require('../src/core/skills');

test('builds resume args', () => {
  assert.deepStrictEqual(buildArgs('claude', 'hi', 's1').slice(-2), ['--resume', 's1']);
  assert.deepStrictEqual(buildArgs('codex', 'hi', 't1'), ['exec', '--json', 'resume', 't1', 'hi']);
});

test('parses claude stream-json', () => {
  assert.deepStrictEqual(parseLine('claude', JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'yo' }] } })), { text: 'yo' });
  assert.strictEqual(parseLine('claude', JSON.stringify({ type: 'result', session_id: 'abc' })).sessionId, 'abc');
  assert.strictEqual(parseLine('claude', 'not json'), null);
});

test('parses codex jsonl', () => {
  assert.deepStrictEqual(parseLine('codex', JSON.stringify({ type: 'thread.started', thread_id: 't' })), { sessionId: 't' });
  assert.deepStrictEqual(parseLine('codex', JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'ok' } })), { text: 'ok' });
});

test('handoff includes work and note', () => {
  const p = handoffPrompt('claude', 'codex', 'CODE', 'test it');
  assert.match(p, /Claude handed/); assert.match(p, /CODE/); assert.match(p, /test it/);
});

test('imports claude and codex skills', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'duet-'));
  fs.mkdirSync(path.join(home, '.claude/skills/review'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude/skills/review/SKILL.md'), '---\nname: review\ndescription: Review code\n---\nBe strict.');
  fs.mkdirSync(path.join(home, '.codex/prompts'), { recursive: true });
  fs.writeFileSync(path.join(home, '.codex/prompts/tests.md'), 'Write tests.');
  const s = loadSkills(home);
  assert.deepStrictEqual(s.map(x => x.id).sort(), ['claude:review', 'codex:tests']);
  assert.match(withSkills('do it', s), /Skill: review[\s\S]*Be strict[\s\S]*do it/);
});

test('passes chosen model', () => {
  assert.deepStrictEqual(buildArgs('claude', 'hi', null, 'opus').slice(-2), ['--model', 'opus']);
  assert.deepStrictEqual(buildArgs('codex', 'hi', 't', 'gpt-6-luna'), ['exec', '--json', '-m', 'gpt-6-luna', 'resume', 't', 'hi']);
  assert.deepStrictEqual(buildArgs('codex', 'hi', null, ''), ['exec', '--json', 'hi']);
});
