# Duet

Claude and ChatGPT side by side in one desktop app, handing work to each other.

![screenshot](screenshot.png)
![model picker](screenshot-models.png)
![mods](screenshot-plugins.png)
![marketplace](screenshot-market.png)

## Setup
1. Install the official CLIs (they hold your subscription sign-in):
   - Claude Code: `npm i -g @anthropic-ai/claude-code`
   - Codex (ChatGPT): `npm i -g @openai/codex`
2. `npm install && npm start`
3. Click **Sign in** on each pane. A terminal opens with the CLI's own login. Pick your Claude Pro/Max
   account and "Sign in with ChatGPT" (Plus/Pro). Duet never sees your password or tokens.

## Features
- **Token-saving mods** (Mods button; usage meter in the top bar):
  Concise replies, Smart routing (simple messages go to a light model such as Haiku), Trim handoffs (caps text passed
  between models), Lean background (skills only go to the main model) and Fresh context (off by default; starts a new
  conversation after 15 turns), Compact pastes (cleans pasted logs), Skip junk files (keeps models out of node_modules,
  lockfiles and build output), Low effort for simple ChatGPT messages, and Daily budget (off by default).
  Token usage per model is tracked for today and the last 7 days.
- **Your own mods:** drop `.js` files in the mods folder (Mods → Open mods folder; start from `example-mod.js.txt`).
  A mod exports `{ id, name, desc, beforeSend(ctx) }` and returns a changed copy of the outgoing message.
- **One chat, background helper:** chat with your main model (ChatGPT or Claude, any model name, e.g. `gpt-6-luna` or
  `opus`, set under **Models**). The other runs in a background panel: the main model hands it work with `@claude:` /
  `@chatgpt:` and its reply comes back into the chat automatically. **Send to …** hands it work yourself.
- **Task together:** give a task, pick a lead. The lead does it, the other agent reviews; they go back and forth
  until the reviewer replies `APPROVED` or the rounds run out.
- **Projects:** local folders, or cloud projects (a git repo cloned to `Documents/Duet`; **Sync** pulls, commits and pushes).
- **Import projects** from T3 Code (`~/.t3/userdata/state.sqlite`), Claude Code (`~/.claude.json`, `~/.claude/projects`)
  and Codex (`~/.codex/sessions`).
- **Skills:** imports `~/.claude/skills`, `<project>/.claude/skills`, `~/.codex/skills` and `~/.codex/prompts`; checked
  skills go to both agents.
- Each agent keeps its conversation per project.

Open `src/renderer/index.html` in a browser to preview the UI with mock data. `npm test` runs the core tests.

## Mod marketplace
Mods → **Marketplace** lists mods from `marketplace/index.json` (served from this repo over HTTPS). Install, update,
remove, or **View code** first. Each file is checked against the sha256 in the index before it is saved, and only files
in the marketplace folder are downloaded. To publish a mod: add `marketplace/mods/<id>.js`, add an entry to
`index.json`, run `node marketplace/build-index.js` to fill in the checksum, and push.
