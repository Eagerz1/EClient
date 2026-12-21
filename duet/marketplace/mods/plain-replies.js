module.exports = {
  id: 'plain-replies', name: 'Plain replies',
  desc: 'No headings, tables, emoji or bold-heavy formatting, which add tokens without adding meaning.',
  beforeSend(ctx) {
    return { ...ctx, prompt: ctx.prompt + '\n\n(Reply in plain sentences and short lists. No headings, tables, emoji or decorative formatting.)' };
  },
};
