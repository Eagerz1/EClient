module.exports = {
  id: 'no-tests-unless-asked', name: 'No tests unless asked',
  desc: 'Stops the models from writing or running tests you did not ask for.',
  beforeSend(ctx) {
    if (/\btest/i.test(ctx.rawPrompt || '')) return ctx;
    return { ...ctx, prompt: ctx.prompt + '\n\n(Do not write or run tests unless asked.)' };
  },
};
