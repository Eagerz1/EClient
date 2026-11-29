'use strict';
const path = require('path');
const { spawn } = require('child_process');
const { isAllowed } = require('./rules');

function fill(str, vars) {
  return str.replace(/\$\{([^}]+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

/** Flatten a modern `arguments.game|jvm` array, honouring rules. */
function flattenArgs(list, ctx) {
  const out = [];
  for (const a of list || []) {
    if (typeof a === 'string') out.push(a);
    else if (isAllowed(a.rules, ctx)) out.push(...[].concat(a.value));
  }
  return out;
}

/**
 * Pure: build the java command line. Handles both the legacy
 * `minecraftArguments` string (≤1.12.2) and the modern `arguments` object.
 */
function buildLaunchCommand({ version, classpath, gameDir, paths, account, java, memoryMb = 2048, logConfig, ctx, width, height }) {
  const sep = ctx.os === 'windows' ? ';' : ':';
  const assetId = version.assetIndex.id;
  const legacyAssets = assetId === 'legacy' || assetId === 'pre-1.6';
  const vars = {
    auth_player_name: account.name,
    auth_uuid: account.uuid.replace(/-/g, ''),
    auth_access_token: account.accessToken,
    auth_session: account.accessToken,
    auth_xuid: account.xuid || '0',
    clientid: '0',
    user_type: account.userType,
    user_properties: '{}',
    version_name: version.id,
    version_type: 'EClient',
    game_directory: gameDir,
    assets_root: paths.assets,
    game_assets: legacyAssets ? path.join(paths.assets, 'virtual', assetId) : paths.assets,
    assets_index_name: assetId,
    natives_directory: paths.natives(version.id),
    library_directory: paths.libraries,
    classpath: classpath.join(sep),
    classpath_separator: sep,
    launcher_name: 'EClient',
    launcher_version: '0.1.0',
    resolution_width: width || 854,
    resolution_height: height || 480,
  };
  const features = { has_custom_resolution: Boolean(width && height) };
  const actx = { ...ctx, features };

  const jvm = [`-Xmx${memoryMb}M`, `-Xms${Math.min(512, memoryMb)}M`];
  let game;
  if (version.arguments) {
    jvm.push(...flattenArgs(version.arguments.jvm, actx).map((a) => fill(a, vars)));
    game = flattenArgs(version.arguments.game, actx).map((a) => fill(a, vars));
  } else {
    if (ctx.os === 'osx') jvm.push('-XstartOnFirstThread');
    if (ctx.os === 'windows') jvm.push('-XX:HeapDumpPath=MojangTricksIntelDriversForPerformance_javaw.exe_minecraft.exe.heapdump');
    jvm.push(`-Djava.library.path=${vars.natives_directory}`, '-cp', vars.classpath);
    game = version.minecraftArguments.split(' ').filter(Boolean).map((a) => fill(a, vars));
    if (features.has_custom_resolution) game.push('--width', String(width), '--height', String(height));
  }
  const logging = version.logging && version.logging.client;
  if (logConfig && logging && logging.argument) jvm.push(fill(logging.argument, { path: logConfig }));

  return { command: java, args: [...jvm, version.mainClass, ...game], cwd: gameDir };
}

function launch(cmd, { onLine = () => {}, onExit = () => {} } = {}) {
  const child = spawn(cmd.command, cmd.args, { cwd: cmd.cwd, stdio: ['ignore', 'pipe', 'pipe'] });
  const pipe = (stream) => {
    let buf = '';
    stream.on('data', (d) => {
      buf += d.toString();
      const lines = buf.split(/\r?\n/);
      buf = lines.pop();
      lines.forEach(onLine);
    });
  };
  pipe(child.stdout);
  pipe(child.stderr);
  child.on('error', (e) => { onLine(`[EClient] ${e.message}`); onExit(-1); });
  child.on('exit', (code) => onExit(code));
  return child;
}

module.exports = { fill, flattenArgs, buildLaunchCommand, launch };
