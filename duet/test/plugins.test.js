'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { applyPlugins, clip, isSimple } = require('../src/core/plugins');
const { parseLine } = require('../src/core/agents');
const base = { agent: 'claude', role: 'main', prompt: 'hi there', model: 'opus', turns: 0, settings: { lightModels: { claude: 'haiku' } } };

test('routes simple prompts to the light model only', () => {
  assert.strictEqual(applyPlugins(base).model, 'haiku');
  assert.strictEqual(applyPlugins({ ...base, prompt: 'refactor the auth module' }).model, 'opus');
  assert.strictEqual(applyPlugins({ ...base, role: 'background' }).model, 'opus');
  assert.strictEqual(applyPlugins({ ...base, settings: { ...base.settings, plugins: { route: false } } }).model, 'opus');
  assert.ok(isSimple('what does this repo do?'));
});

test('concise instruction and lean background', () => {
  assert.match(applyPlugins(base).prompt, /Be concise/);
  assert.deepStrictEqual(applyPlugins({ ...base, role: 'background', skills: [1] }).skills, []);
});

test('trims long handoffs keeping start and end', () => {
  const long = 'A'.repeat(5000) + 'B'.repeat(5000);
  const out = applyPlugins({ ...base, prompt: long, handoff: true, settings: { plugins: { concise: false } } }).prompt;
  assert.ok(out.length < 6200 && out.startsWith('A') && out.endsWith('B') && /trimmed/.test(out));
  assert.strictEqual(clip('short', 10), 'short');
});

test('fresh context resets long sessions', () => {
  const out = applyPlugins({ ...base, prompt: 'next', sessionId: 's', turns: 20, lastReply: 'prev', settings: { plugins: { fresh: true } } });
  assert.strictEqual(out.sessionId, null);
  assert.ok(out.resetSession && /prev/.test(out.prompt));
});

test('parses usage', () => {
  assert.deepStrictEqual(parseLine('claude', JSON.stringify({ type: 'result', usage: { input_tokens: 10, cache_read_input_tokens: 90, output_tokens: 5 }, total_cost_usd: 0.01 })).usage, { input: 10, cached: 90, output: 5, cost: 0.01 });
  assert.deepStrictEqual(parseLine('codex', JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 100, cached_input_tokens: 40, output_tokens: 7 } })).usage, { input: 60, cached: 40, output: 7, cost: 0 });
});
