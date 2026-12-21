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
    id: 'trim', name: 'Trim handoffs', default: true,
    desc: 'Caps what the models pass to each other at about 6,000 characters (keeps the start and end), so long outputs are not paid for twice.',
    beforeSend: ctx => ctx.handoff ? { ...ctx, prompt: clip(ctx.prompt, ctx.settings.trimChars || 6000) } : ctx,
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
];

function enabledIds(settings) {
  const on = settings.plugins || {};
  return PLUGINS.filter(p => (p.id in on ? on[p.id] : p.default)).map(p => p.id);
}

function applyPlugins(ctx) {
  const ids = enabledIds(ctx.settings || {});
  let out = { ...ctx, rawPrompt: ctx.prompt };
  for (const p of PLUGINS) if (ids.includes(p.id)) out = p.beforeSend(out);
  return out;
}

const describe = settings => PLUGINS.map(p => ({ id: p.id, name: p.name, desc: p.desc, on: enabledIds(settings).includes(p.id) }));

module.exports = { PLUGINS, applyPlugins, describe, clip, isSimple };
