# Duet

Claude and ChatGPT side by side in one desktop app, handing work to each other.

![screenshot](screenshot.png)

## Setup
1. Install the official CLIs (they hold your subscription sign-in):
   - Claude Code: `npm i -g @anthropic-ai/claude-code`
   - Codex (ChatGPT): `npm i -g @openai/codex`
2. `npm install && npm start`
3. Click **Sign in** on each pane. A terminal opens with the CLI's own login. Pick your Claude Pro/Max
   account and "Sign in with ChatGPT" (Plus/Pro). Duet never sees your password or tokens.

## Features
- **Send work across:** "Send last reply to …" opens an editable handoff with an optional instruction.
- **Auto relay:** every reply goes straight to the other agent (stops after 6 hops).
- **Skills:** imports `~/.claude/skills/*/SKILL.md`, `<folder>/.claude/skills`, `~/.codex/skills/*/SKILL.md`
  and `~/.codex/prompts/*.md`. Checked skills are sent with each message to **both** agents.
- **Working folder:** both agents run in the folder you pick, so they can edit the same project.
- Conversations continue across messages (`--resume` / `codex exec resume`).

Open `src/renderer/index.html` in a browser to preview the UI with mock data. `npm test` runs the core tests.
