# Research brief: client layouts (for Codex)

**Owner:** Codex · **Output:** `docs/research/client-layouts.md` (+ optional static mockups in `docs/research/mockups/`)
**Do not change app code for this task.** It's research to inform the next layout decision.

## Why
EClient currently offers two navigation layouts (Settings → Appearance): a top bar and a left sidebar.
Before adding more, we want an evidence-based shortlist of layouts that suit a launcher with these sections:
Home (account, selected version, Play), Versions (main versions → sub-versions), Modpacks (Modrinth browse/install),
Affiliates, Store, Settings, and a Friends panel with group chats.

## Questions to answer
1. **Patterns.** What navigation/layout patterns do desktop game launchers and similar apps use
   (top tabs, icon rail, full sidebar, split view, command palette, dock)? For each: where Play lives, where the
   account lives, how deep navigation works (e.g. Versions → sub-version page), and how a social panel fits.
2. **Fit.** Which 3–4 patterns fit EClient's sections best at 860×560 (our minimum window) and at 1440×900?
3. **Social.** Best placement for friends + chat: right-hand drawer, docked column, separate tab, or floating window.
   How does each behave when the game is running and the launcher is hidden?
4. **Accessibility.** Keyboard navigation order, focus handling for drawers, contrast with user-chosen accent colours.
5. **Customisation.** Which layout choices are worth exposing as settings vs. picking one good default?

## Constraints (from AGENTS.md)
- Flat, utilitarian style: solid surfaces, 1px borders, 4–6px radii, one accent colour. No gradients, pills, glows, blur.
- Don't copy another product's layout, artwork or branding wholesale. Describe patterns in your own words and
  sketch original wireframes. Screenshots of other products must not be committed.
- Must work with the existing `body[data-layout]` switch so new layouts slot in as extra values.

## Deliverable format (`docs/research/client-layouts.md`)
- One section per candidate layout: ASCII or simple SVG wireframe, how each section maps onto it, pros/cons,
  effort estimate against the current code (`src/renderer/index.html`, `style.css`, `app.js`).
- A comparison table (rows: layouts; columns: discoverability, density, small-window fit, social fit, effort).
- A recommendation: default layout + which alternatives to keep in Appearance settings.
- Sources: link any articles/guidelines you relied on (platform HIGs, accessibility guidance).
