'use strict';
// Builds CLI commands and parses streamed output for the Claude Code and Codex CLIs.
// Both CLIs sign in with the user's own subscription (Claude Pro/Max, ChatGPT Plus/Pro).

const AGENTS = {
  claude: { label: 'Claude', bin: 'claude', loginArgs: [] },      // first run of `claude` walks through /login
  codex: { label: 'ChatGPT', bin: 'codex', loginArgs: ['login'] }, // opens the ChatGPT sign-in page
};

function buildArgs(agent, prompt, sessionId, model, extra = []) {
  model = (model || '').trim();
  if (agent === 'claude') {
    const a = ['-p', prompt, '--output-format', 'stream-json', '--verbose'];
    if (model) a.push('--model', model);
    if (sessionId) a.push('--resume', sessionId);
    return a;
  }
  if (agent === 'codex') {
    const m = [...(model ? ['-m', model] : []), ...extra];
    return sessionId
      ? ['exec', '--json', ...m, 'resume', sessionId, prompt]
      : ['exec', '--json', ...m, prompt];
  }
  throw new Error('unknown agent ' + agent);
}

// Parse one JSONL line. Returns { text?, sessionId?, done?, error? } or null.
function parseLine(agent, line) {
  let ev;
  try { ev = JSON.parse(line); } catch { return null; }
  if (agent === 'claude') {
    if (ev.type === 'system' && ev.session_id) return { sessionId: ev.session_id };
    if (ev.type === 'assistant' && ev.message && Array.isArray(ev.message.content)) {
      const text = ev.message.content.filter(c => c.type === 'text').map(c => c.text).join('');
      return text ? { text } : null;
    }
    if (ev.type === 'result') {
      const u = ev.usage || {};
      return { done: true, sessionId: ev.session_id, error: ev.is_error ? (ev.result || 'error') : undefined,
        usage: { input: (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0), cached: u.cache_read_input_tokens || 0, output: u.output_tokens || 0, cost: ev.total_cost_usd || 0 } };
    }
    return null;
  }
  if (agent === 'codex') {
    if (ev.type === 'thread.started') return { sessionId: ev.thread_id };
    if (ev.type === 'item.completed' && ev.item && ev.item.type === 'agent_message') return { text: ev.item.text };
    if (ev.type === 'turn.completed') {
      const u = ev.usage || {};
      return { done: true, usage: { input: (u.input_tokens || 0) - (u.cached_input_tokens || 0), cached: u.cached_input_tokens || 0, output: u.output_tokens || 0, cost: 0 } };
    }
    if (ev.type === 'turn.failed' || ev.type === 'error') return { done: true, error: (ev.error && ev.error.message) || ev.message || 'error' };
    return null;
  }
  return null;
}

// Wrap work that one agent passes to the other.
function handoffPrompt(from, to, work, note) {
  return [
    `${AGENTS[from].label} handed this work to you (${AGENTS[to].label}).`,
    note ? `Instructions: ${note}` : 'Review it, then improve or continue it.',
    '--- handed-off work ---',
    work,
    '--- end ---',
  ].join('\n');
}

module.exports = { AGENTS, buildArgs, parseLine, handoffPrompt };
