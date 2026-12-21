module.exports = {
  id: 'no-reread', name: 'No re-reading',
  desc: 'Tells models not to open files again that they already read earlier in the conversation, unless the files changed.',
  beforeSend(ctx) {
    if (!ctx.turns) return ctx;
    return { ...ctx, prompt: ctx.prompt + '\n\n(Do not re-read files you already read in this conversation unless they may have changed since.)' };
  },
};
