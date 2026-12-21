// Example Duet mod. Copy this file into your mods folder, change it, then press "Reload mods".
// A mod gets the outgoing message in ctx and returns a changed copy. Useful fields:
//   ctx.agent ('claude' | 'codex'), ctx.role ('main' | 'background'), ctx.prompt, ctx.rawPrompt (what you typed),
//   ctx.model, ctx.handoff (true when one model is messaging the other), ctx.turns, ctx.usageToday, ctx.extraArgs
module.exports = {
  id: 'no-tests-unless-asked',
  name: 'No tests unless asked',
  desc: 'Stops the models from writing or running tests you did not ask for.',
  default: true,
  beforeSend(ctx) {
    if (/\btest/i.test(ctx.rawPrompt || '')) return ctx;
    return { ...ctx, prompt: ctx.prompt + '\n\n(Do not write or run tests unless asked.)' };
  },
};
