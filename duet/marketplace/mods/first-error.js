module.exports = {
  id: 'first-error', name: 'First error first',
  desc: 'When you paste an error log, the model fixes the first real error instead of analysing every line of the log.',
  beforeSend(ctx) {
    if (!/(error|exception|traceback|failed|panic)/i.test(ctx.rawPrompt || '')) return ctx;
    return { ...ctx, prompt: ctx.prompt + '\n\n(Focus on the first real error in the log; later errors are often caused by it. Do not walk through the whole log.)' };
  },
};
