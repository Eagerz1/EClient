module.exports = {
  id: 'word-cap', name: 'Word cap for questions',
  desc: 'Answers to plain questions (not coding tasks) stay under 120 words.',
  beforeSend(ctx) {
    const p = (ctx.rawPrompt || '').trim();
    if (!p.endsWith('?') || /\b(implement|build|write|fix|refactor|create)\b/i.test(p)) return ctx;
    return { ...ctx, prompt: ctx.prompt + '\n\n(Answer in under 120 words.)' };
  },
};
