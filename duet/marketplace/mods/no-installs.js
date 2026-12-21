module.exports = {
  id: 'no-installs', name: 'No surprise installs or builds',
  desc: 'Stops models installing packages or running full builds you did not ask for. Install and build output is long and costly to read.',
  beforeSend(ctx) {
    if (/\b(install|build|compile|deploy)\b/i.test(ctx.rawPrompt || '')) return ctx;
    return { ...ctx, prompt: ctx.prompt + '\n\n(Do not install dependencies or run full builds unless asked; run only the smallest check needed.)' };
  },
};
