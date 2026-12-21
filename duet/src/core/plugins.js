'use strict';
// Built-in plugins that cut token usage on both models. Each may change the outgoing request in beforeSend.
// ctx: { agent, role, prompt, model, turns, handoff, settings }  → returns ctx (possibly changed)

function clip(text, max) {
  text = String(text || '');
  if (text.length <= max) return text;
  const head = Math.floor(max * 0.7), tail = max - head;
  return `${text.slice(0, head)}\n\n[… ${text.length - max} characters trimmed by Duet …]\n\n${text.slice(-tail)}`;
}

// Short, conversational messages don't need the biggest model.
function isSimple(prompt) {
  const p = prompt.trim();
  if (p.length > 280 || p.includes('\n')) return false;
  return !/```|\b(implement|refactor|debug|fix|build|write|create|migrate|design|architect|test|review|optimi[sz]e)\b/i.test(p);
}

const PLUGINS = [
  {
    id: 'trim', name: 'Trim handoffs', default: true,
    desc: 'Caps what the models pass to each other at about 6,000 characters (keeps the start and end), so long outputs are not paid for twice.',
    beforeSend: ctx => ctx.handoff ? { ...ctx, prompt: clip(ctx.prompt, ctx.settings.trimChars || 6000) } : ctx,
  },
  {
    id: 'concise', name: 'Concise replies', default: true,
    desc: 'Asks both models to answer briefly, show only changed code and skip recaps. Cuts output tokens.',
    beforeSend: ctx => ({ ...ctx, prompt: ctx.prompt + '\n\n(Be concise: no preamble or recap, show only changed code or diffs, do not repeat files back.)' }),
  },
  {
    id: 'route', name: 'Smart routing', default: true,
    desc: 'Sends short, simple messages to a lighter model (Claude: Haiku; ChatGPT: the light model you set). Coding requests keep your chosen model.',
    beforeSend: ctx => {
      const light = (ctx.settings.lightModels || {})[ctx.agent];
      if (!light || ctx.role !== 'main' || ctx.handoff || !isSimple(ctx.rawPrompt || ctx.prompt)) return ctx;
      return { ...ctx, model: light, routed: light };
    },
  },
  {
    id: 'lean-bg', name: 'Lean background', default: true,
    desc: 'Sends your skills only to the main model, not the background one, and keeps background instructions short.',
    beforeSend: ctx => ctx.role === 'background' ? { ...ctx, skills: [] } : ctx,
  },
  {
    id: 'fresh', name: 'Fresh context', default: false,
    desc: 'After 15 turns in one conversation, starts a new one carrying over only the last reply, so old history stops being re-read every turn.',
    beforeSend: ctx => {
      const max = ctx.settings.freshTurns || 15;
      if (!ctx.sessionId || ctx.turns < max) return ctx;
      return { ...ctx, sessionId: null, resetSession: true,
        prompt: `(Continuing an earlier conversation. Your last reply was:)\n${clip(ctx.lastReply, 3000)}\n\n${ctx.prompt}` };
    },
  },
  {
    id: 'compact-paste', name: 'Compact pastes', default: true,
    desc: 'Cleans what you paste before it is sent: strips terminal colour codes, squeezes blank lines and spaces, drops base64 blobs, and keeps only the first 40 and last 120 lines of very long logs.',
    beforeSend: ctx => ctx.handoff ? ctx : { ...ctx, prompt: compactPaste(ctx.prompt) },
  },
  {
    id: 'skip-junk', name: 'Skip junk files', default: true,
    desc: 'Tells both models not to open node_modules, build output, lockfiles, minified or binary files unless asked, so they stop spending tokens reading them.',
    beforeSend: ctx => ({ ...ctx, prompt: ctx.prompt + '\n\n(Do not read node_modules, .git, dist/build/out folders, lockfiles, minified, generated or binary files unless the task needs them. Search before opening whole files.)' }),
  },
  {
    id: 'low-effort', name: 'Low effort for simple messages', default: true,
    desc: 'For short, simple ChatGPT messages, sets Codex reasoning effort to low so it spends fewer reasoning tokens. Coding requests keep normal effort.',
    beforeSend: ctx => ctx.agent === 'codex' && !ctx.handoff && isSimple(ctx.rawPrompt || ctx.prompt)
      ? { ...ctx, extraArgs: [...(ctx.extraArgs || []), '-c', 'model_reasoning_effort="low"'] } : ctx,
  },
  {
    id: 'budget', name: 'Daily budget', default: false,
    desc: 'Once a model has used its daily budget of new tokens (default 2M each), every message goes to its light model and replies are kept short until tomorrow.',
    beforeSend: ctx => {
      const used = (ctx.usageToday || {})[ctx.agent];
      const limit = (ctx.settings.budget || {})[ctx.agent] || 2e6;
      if (!used || used.input + used.output < limit) return ctx;
      const light = (ctx.settings.lightModels || {})[ctx.agent];
      return { ...ctx, model: light || ctx.model, routed: light || ctx.routed, overBudget: true,
        prompt: ctx.prompt + '\n\n(Daily budget reached: answer in as few words as possible.)' };
    },
  },
];

function compactPaste(text) {
  let t = String(text)
    .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')                       // ANSI colours
    .replace(/[A-Za-z0-9+/=]{400,}/g, m => `[${m.length} chars of base64 removed]`)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n');
  const lines = t.split('\n');
  if (lines.length > 220) t = [...lines.slice(0, 40), `[… ${lines.length - 160} lines removed by Duet …]`, ...lines.slice(-120)].join('\n');
  return t;
}

// User mods: objects with the same shape (id, name, desc, default, beforeSend). Loaded by the app from its mods folder.
let userMods = [];
function setUserMods(list) {
  userMods = list.filter(m => m && typeof m.id === 'string' && typeof m.beforeSend === 'function')
    .map(m => ({ ...m, id: 'user:' + m.id, name: m.name || m.id, desc: m.desc || '', default: m.default !== false, user: true }));
}
const all = () => [...PLUGINS, ...userMods];

function enabledIds(settings) {
  const on = settings.plugins || {};
  return all().filter(p => (p.id in on ? on[p.id] : p.default)).map(p => p.id);
}

function applyPlugins(ctx) {
  const ids = enabledIds(ctx.settings || {});
  let out = { ...ctx, rawPrompt: ctx.prompt };
  for (const p of all()) {
    if (!ids.includes(p.id)) continue;
    try { out = p.beforeSend(out) || out; } catch (e) { out.modErrors = [...(out.modErrors || []), `${p.name}: ${e.message}`]; }
  }
  return out;
}

const describe = settings => all().map(p => ({ id: p.id, name: p.name, desc: p.desc, user: !!p.user, on: enabledIds(settings).includes(p.id) }));

module.exports = { PLUGINS, applyPlugins, describe, clip, isSimple, compactPaste, setUserMods };
