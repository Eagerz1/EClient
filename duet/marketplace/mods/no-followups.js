module.exports = {
  id: 'no-followups', name: 'No follow-up offers',
  desc: 'Removes the "Want me to also…?" offers and suggestion lists at the end of replies.',
  beforeSend(ctx) {
    return { ...ctx, prompt: ctx.prompt + '\n\n(End when the answer is done. No offers of further help or lists of next steps unless asked.)' };
  },
};
