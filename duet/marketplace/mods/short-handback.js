module.exports = {
  id: 'short-handback', name: 'Short handbacks',
  desc: 'The background model reports back in 150 words or less, so the main model reads less.',
  beforeSend(ctx) {
    if (ctx.role !== 'background') return ctx;
    return { ...ctx, prompt: ctx.prompt + '\n\n(When done, report back in 150 words or less: what you changed and anything the main model must know.)' };
  },
};
