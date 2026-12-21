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
- **Task together:** give a task, pick a lead. The lead does it, the other agent reviews; they go back and forth
  until the reviewer replies `APPROVED` or the rounds run out.
- **Agents message each other:** either agent can write `@chatgpt: …` or `@claude: …` in a reply and Duet delivers it
  to the other one, whose answer can reply back (up to 8 hops per message you send). Toggle with "Agent messages".
- **Send to …:** pass a prompt or the last reply to the other agent, with an optional instruction.
- **Projects:** local folders, or cloud projects (a git repo cloned to `Documents/Duet`; **Sync** pulls, commits and pushes).
- **Import projects** from T3 Code (`~/.t3/userdata/state.sqlite`), Claude Code (`~/.claude.json`, `~/.claude/projects`)
  and Codex (`~/.codex/sessions`).
- **Skills:** imports `~/.claude/skills`, `<project>/.claude/skills`, `~/.codex/skills` and `~/.codex/prompts`; checked
  skills go to both agents.
- Each agent keeps its conversation per project.

Open `src/renderer/index.html` in a browser to preview the UI with mock data. `npm test` runs the core tests.
