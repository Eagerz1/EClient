# EClient

A minimal Minecraft: Java Edition launcher built with Electron.

![EClient](docs/screenshot-modern.png)

**Supported versions** (release builds only):

| Era    | Versions          | Java (auto-downloaded) |
|--------|-------------------|------------------------|
| Legacy | 1.7 – 1.8.9       | 8                      |
| Modern | 1.12 – 1.21.x     | 8 / 17 / 21            |
| 26.x   | 1.26.x and 26.x   | whatever Mojang specifies |

## Features
- Version list from Mojang's manifest (cached for offline use), grouped by era
- Installs the client jar, libraries, natives, assets (including legacy virtual assets) and the log4j config
- Downloads the matching Java runtime from Mojang automatically, or uses a Java path you set
- Separate game folder per version (`instances/<version>`), so 1.8.9 and 1.21 options and mods don't collide
- Handles `inheritsFrom` profiles, so Fabric/Forge version jsons dropped into `versions/` work
- **Modpacks from Modrinth**: browse, search and sort live. Fabric and Quilt packs install and launch in one click, each in its own folder (`instances/modpack-<slug>`). Forge/NeoForge packs open on Modrinth for now.
- Modern glass UI with an animated gradient background tinted per version family
- Offline accounts (Microsoft sign-in is still to do)

## Run
```bash
npm install
npm start        # launch the app
npm test         # core tests (no network needed)
```
Data lives in your OS app-data folder under `EClient/` (override with `ECLIENT_HOME`).

## Screens and images
The top bar has **Home**, **Modpacks**, **Affiliates** and **Store**.

- **Screen backgrounds:** drop an image at `src/renderer/images/screens/<home|modpacks|affiliates|store>.jpg` (png/webp also work). If a screen has no image, it shows the animated gradient background instead.
- **Card content:** the Affiliates and Store cards come from `src/renderer/content.js` (name, description, image, link). Links must be `https://`. Modpacks load from Modrinth automatically.
- No Mojang artwork is bundled in the repo. Only use images you have the rights to.

## Notes
- Apple Silicon: 1.7–1.12 use LWJGL 2, which only ships x86_64 natives, so EClient picks the Intel Java 8 runtime (runs under Rosetta).
- Offline accounts can only join servers in offline mode. Online servers need Microsoft sign-in.
