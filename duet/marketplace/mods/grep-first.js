module.exports = {
  id: 'grep-first', name: 'Search before reading',
  desc: 'Models search for the lines they need and read only those parts, instead of opening whole large files.',
  beforeSend(ctx) {
    return { ...ctx, prompt: ctx.prompt + '\n\n(Find code with search tools first, then read only the relevant line ranges. Do not open files over ~400 lines whole.)' };
  },
};
