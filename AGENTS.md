# Notes for agents (Claude Code / Codex)

Both Claude Code and Codex work on this repo. Keep changes small and focused, and run `npm test` before committing.

## Layout
- `src/core/`: pure Node with no Electron imports, unit-tested in `test/`
  - `versions.js`: supported ranges (`ERAS`). Change version support here and nowhere else.
  - `rules.js`: Mojang `rules` evaluation (os/arch/features)
  - `install.js`: version json → libraries, natives, assets, `inheritsFrom` merge
  - `java.js`: Mojang Java runtime download
  - `launch.js`: builds the java command line (legacy `minecraftArguments` and modern `arguments`)
  - `forge.js`: Forge/NeoForge installer (legacy `versionInfo` format and modern processors). Processors run with the version's Java.
  - `modrinth.js`: Modrinth search and `.mrpack` install (only downloads from the spec's allowed hosts, refuses paths outside the instance folder)
  - `auth.js`: offline account helpers.
  - `msa.js`: Microsoft sign-in (device code → Xbox Live → XSTS → Minecraft token, refresh). Launch accounts share the shape `{ name, uuid, accessToken, userType, xuid }`.
  - `accounts.js`: account list; tokens are encrypted with the cipher passed in (Electron `safeStorage`), or kept in memory only. Never write tokens in plain text.
  - `social.js`: client for the friends/chat server (challenge → Mojang join → auth, reconnect, request/reply).
- `server/`: friends & chat server (`social-server.js`, run with `npm run server`). Verifies Microsoft accounts via Mojang
  hasJoined; offline accounts only with `--allow-offline`. Friends-only DMs/groups, size and rate limits. Tests in `test/social.test.js`.
- `modelkit/`: standalone AI-driven model editor (Blockbench-compatible output). `core.js` runs in Node and the browser; `server.js` (`npm run modelkit`) is the shared session with a live viewer showing each agent's cursor; `mcp.js` is the MCP bridge; `AGENT_GUIDE.md` is the script language. Tests in `test/modelkit.test.js`.
- `src/main/`: Electron main process and IPC (`preload.js` is the only bridge to the renderer)
- `src/renderer/`: UI. `content.js` holds the Modpacks/Affiliates/Store cards, `images/screens/` holds the screen backgrounds. Open `index.html` in a browser to preview the UI with mock data.
- Design direction: flat and utilitarian. Solid surfaces, 1px borders, 4–6px radii, one flat accent colour per version family (`--accent`).
  Avoid: gradients (including gradient text), pill/capsule shapes, glows and coloured shadows, backdrop blur/glassmorphism, decorative dots,
  slogan-style headings, em-dash flourishes and blocky Minecraft-style art.
- Appearance settings (Settings → Appearance) switch `body[data-layout]` (topbar|sidebar), `body[data-font]` (regular|pixel) and `--accent`.
  The pixel font is Pixelify Sans (OFL); never bundle Mojang's own font. Keep the regular font as the default.

## Rules
- Don't bundle Mojang assets (textures, logos, sounds). Users supply their own screen images.
- Keep `src/core` free of Electron so it stays testable.
- Add a fixture-based test to `test/` for any launch or install change.

## Open tasks
- **Codex:** research brief `docs/research/client-layouts-brief.md` (client layout options; research only, no app code changes)
- Microsoft sign-in needs an Azure client ID approved by Mojang (set in Settings → Accounts → Advanced or `ECLIENT_MSA_CLIENT_ID`)
- Forge/NeoForge install is implemented but only fixture-tested; verify against real installers (1.12.2, 1.16.5, 1.20.1, 1.21.x NeoForge)
- Packaging (electron-builder)
