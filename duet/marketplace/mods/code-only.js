module.exports = {
  id: 'code-only', name: 'Code only',
  desc: 'Coding requests get the code with at most two lines of explanation, unless you ask "why" or "explain".',
  beforeSend(ctx) {
    const p = ctx.rawPrompt || '';
    if (!/\b(implement|write|add|fix|create|refactor|change|update)\b/i.test(p) || /\b(why|explain|how does)\b/i.test(p)) return ctx;
    return { ...ctx, prompt: ctx.prompt + '\n\n(Give the code change with at most two lines of explanation.)' };
  },
};
