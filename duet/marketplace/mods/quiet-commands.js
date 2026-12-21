module.exports = {
  id: 'quiet-commands', name: 'Quiet commands',
  desc: 'Models use quiet flags and only look at the end of long command output, so logs do not flood the context.',
  beforeSend(ctx) {
    return { ...ctx, prompt: ctx.prompt + '\n\n(When running commands, prefer quiet/silent flags and limit long output to the last ~40 lines, e.g. with tail.)' };
  },
};
