module.exports = {
  id: 'diff-only', name: 'Diffs only',
  desc: 'When code changes, the reply shows a unified diff instead of whole files.',
  beforeSend(ctx) {
    return { ...ctx, prompt: ctx.prompt + '\n\n(When you change code, show only a unified diff of the change, never whole files.)' };
  },
};
