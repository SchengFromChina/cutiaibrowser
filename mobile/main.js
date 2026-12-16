import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';

/*
 * Mobile entry point.
 *
 * Android embedded builds (Capacitor + nodejs-mobile) copy the project into the
 * app's private files directory and call this file.  Termux runs it with the
 * system Node.js.  Both modes keep all state on the phone and only bind to
 * 127.0.0.1.
 */

const embedded = Boolean(process.versions && process.versions.mobile);
const termux = Boolean(process.env.TERMUX_VERSION)
  || /com\.termux/i.test(process.env.PREFIX || '')
  || /com\.termux/i.test(process.env.HOME || '');

let bridge = null;
if (embedded) {
  try {
    bridge = createRequire(import.meta.url)('bridge');
  } catch { /* Termux or a standalone Node build */ }
}

// Capacitor's Node.js plugin provides a writable app data directory.  The
// bundled nodejs/ assets themselves may be replaced on app update.
if (embedded && bridge?.app?.datadir && !process.env.CUTI_DATA_DIR) {
  const base = bridge.app.datadir();
  process.env.CUTI_DATA_DIR = path.join(base, 'data');
  process.env.CUTI_WORKSPACE_ROOT = path.join(base, 'workspaces');
}

function defaultDataDir() {
  if (process.env.CUTI_DATA_DIR) return path.resolve(process.env.CUTI_DATA_DIR);
  if (termux) return path.join(os.homedir(), '.cuti', 'data');
  const entry = process.argv[1] ? path.dirname(process.argv[1]) : process.cwd();
  return path.join(entry, 'data');
}

const dataDir = defaultDataDir();
const workspaceRoot = process.env.CUTI_WORKSPACE_ROOT
  ? path.resolve(process.env.CUTI_WORKSPACE_ROOT)
  : (termux
    ? path.join(os.homedir(), 'CutiAI', 'workspaces')
    : path.join(path.dirname(dataDir), 'workspaces'));

process.env.CUTI_DATA_DIR = dataDir;
process.env.CUTI_WORKSPACE_ROOT = workspaceRoot;
process.env.CUTI_NO_OPEN = '1';
process.env.CUTI_MOBILE = '1';
process.env.CUTI_MOBILE_ALLOW_NETWORK = process.env.CUTI_MOBILE_ALLOW_NETWORK || '1';
if (!process.env.CUTI_AUTH_TOKEN) {
  process.env.CUTI_AUTH_TOKEN = randomBytes(24).toString('hex');
}
// NOTE: V8 heap flags must be passed by the launcher before startup:
//   node --max-old-space-size=384 mobile/main.js
// or NODE_OPTIONS=--max-old-space-size=384 in .env.mobile for Termux.

for (const dir of [dataDir, workspaceRoot, path.join(workspaceRoot, '_studio'), path.join(dataDir, 'logs')]) {
  try { fs.mkdirSync(dir, { recursive: true }); } catch { /* ignore */ }
}

const logFile = path.join(dataDir, 'logs', 'mobile.log');
function log(...args) {
  const line = `[${new Date().toISOString()}] ${args.map(String).join(' ')}\n`;
  try { fs.appendFileSync(logFile, line); } catch { /* ignore */ }
  try { console.log(...args); } catch { /* ignore */ }
}

process.on('uncaughtException', (err) => {
  log('uncaughtException:', err?.stack || err?.message || err);
});
process.on('unhandledRejection', (err) => {
  log('unhandledRejection:', err?.stack || err?.message || err);
});

let stopping = false;
async function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  log(`shutdown (${signal})`);
  try {
    const { stopServer } = await import('../server.js');
    await stopServer();
  } catch (err) {
    log('shutdown failed:', err?.message || err);
  }
  // nodejs-mobile treats process.exit() as killing the whole app; the native
  // service owns the lifecycle there. Termux/desktop can exit normally.
  if (!embedded) process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

try {
  const { startServer } = await import('../server.js');
  const port = Number(process.env.PORT) || (termux ? 3210 : 0);
  const result = await startServer({ port, host: '127.0.0.1', openBrowser: false });
  const token = result.token || process.env.CUTI_AUTH_TOKEN;
  const url = `http://127.0.0.1:${result.port}/`;
  const openUrl = token ? `${url}?token=${encodeURIComponent(token)}` : url;
  const status = {
    pid: process.pid,
    port: result.port,
    token,
    url,
    openUrl,
    runtime: embedded ? 'embedded' : termux ? 'termux' : (process.platform === 'android' ? 'android' : 'desktop'),
    dataDir,
    workspaceRoot,
    startedAt: new Date().toISOString()
  };
  fs.writeFileSync(path.join(dataDir, 'mobile-server.json'), JSON.stringify(status, null, 2), 'utf8');
  try { fs.writeFileSync(path.join(dataDir, '.auth-token'), token, { encoding: 'utf8', mode: 0o600 }); } catch { /* ignore */ }
  log('Cuti mobile started');
  log(`open: ${openUrl}`);
  log(`data: ${dataDir}`);
  log(`workspace: ${workspaceRoot}`);

  // Capacitor WebView waits for this message, then navigates to the local
  // server.  Re-announce when the activity asks again after a reload.
  const announce = () => {
    try {
      bridge?.channel?.post('server-ready', { url: openUrl, port: result.port, token });
    } catch { /* bridge is optional */ }
  };
  announce();
  try { bridge?.channel?.on('app-ready', announce); } catch { /* ignore */ }

  // Never exit: the server keeps the event loop alive, but an empty timer makes
  // the intent explicit for runtimes that unref the HTTP server.
  setInterval(() => {}, 1 << 30);
} catch (err) {
  log('start failed:', err?.stack || err?.message || err);
  process.exitCode = 1;
}
