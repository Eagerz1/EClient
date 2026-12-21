module.exports = {
  id: 'no-plans', name: 'Skip the plan',
  desc: 'For small requests, the model just does the work instead of writing a plan or to-do list first.',
  beforeSend(ctx) {
    if ((ctx.rawPrompt || '').length > 400) return ctx;
    return { ...ctx, prompt: ctx.prompt + '\n\n(This is a small request: do it directly, without writing a plan or to-do list first.)' };
  },
};
