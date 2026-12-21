module.exports = {
  id: 'assume-dont-ask', name: 'Assume, don\'t ask',
  desc: 'For small requests, the model makes a sensible assumption and states it, instead of spending a round trip on a clarifying question.',
  beforeSend(ctx) {
    if ((ctx.rawPrompt || '').length > 500) return ctx;
    return { ...ctx, prompt: ctx.prompt + '\n\n(If something is unclear but low-risk, pick a sensible default, state it in one line, and proceed instead of asking.)' };
  },
};
