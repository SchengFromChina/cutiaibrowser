'use strict';

/**
 * 为 start.bat 探测一个可用的 HTTP 代理。
 *
 * 优先级：
 *   1. 已存在的 HTTPS_PROXY / HTTP_PROXY 环境变量（用户显式指定，不覆盖）
 *   2. Windows 系统代理（注册表 ProxyEnable / ProxyServer）
 *   3. 本机常见代理端口（Clash / Mihomo / v2ray 等）
 *
 * 注意：Node 的 --use-env-proxy 不读取 ALL_PROXY，因此这里也不使用它。
 *
 * 成功时向 stdout 输出一行代理 URL（如 http://127.0.0.1:7890），失败时不输出并返回 1。
 * 只使用 Node 内置模块，不产生额外依赖。
 */

const net = require('node:net');
const { execFileSync } = require('node:child_process');

const LOCAL_PORTS = [7890, 7891, 7897, 10809, 10808, 1080, 8888];
const PROBE_HOST = '127.0.0.1';
const PROBE_TARGET = 'www.example.com:443';
const PROBE_TIMEOUT_MS = 1200;

function toUrl(value) {
  const raw = String(value || '').trim().replace(/^"|"$/g, '');
  if (!raw) return '';
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) return raw;
  return `http://${raw}`;
}

function pickFromRegistry(server) {
  const raw = String(server || '').trim();
  if (!raw) return '';
  if (!raw.includes('=')) return toUrl(raw);
  // 形如 "http=127.0.0.1:7890;https=127.0.0.1:7890"，socks 之类 Node 不支持
  const map = new Map();
  for (const part of raw.split(';')) {
    const [key, value] = part.split('=');
    if (key && value) map.set(key.trim().toLowerCase(), value.trim());
  }
  return toUrl(map.get('https') || map.get('http') || '');
}

function systemProxy() {
  if (process.platform !== 'win32') return '';
  const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';
  try {
    const out = execFileSync('reg', ['query', key], { encoding: 'utf8', windowsHide: true, timeout: 3000 });
    const enabled = /ProxyEnable\s+REG_DWORD\s+0x([0-9a-f]+)/i.exec(out);
    const server = /ProxyServer\s+REG_SZ\s+(.+)/i.exec(out);
    if (!enabled || parseInt(enabled[1], 16) !== 1 || !server) return '';
    return pickFromRegistry(server[1]);
  } catch {
    return '';
  }
}

/**
 * 用一个 CONNECT 请求确认端口确实是 HTTP 代理（而不是恰好占用的普通服务）。
 * 只要返回 2xx 即认为可用，不校验上游能否连通，避免网络波动误判。
 */
function handshake(host, port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    let settled = false;
    const done = (ok) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(PROBE_TIMEOUT_MS, () => done(false));
    socket.once('connect', () => {
      socket.write(
        `CONNECT ${PROBE_TARGET} HTTP/1.1\r\nHost: ${PROBE_TARGET}\r\nConnection: close\r\n\r\n`
      );
    });
    let buffer = '';
    socket.on('data', (chunk) => {
      buffer += chunk.toString('latin1');
      if (/^HTTP\/1\.[01]\s+2\d\d/.test(buffer)) done(true);
      else if (/^HTTP\/1\.[01]\s+\d{3}/.test(buffer)) done(false);
    });
    socket.once('error', () => done(false));
    socket.once('close', () => done(false));
  });
}

async function isUsable(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (!/^https?:$/.test(parsed.protocol)) return false;
  // https:// 代理少见，直接信任注册表配置
  if (parsed.protocol === 'https:') return true;
  const port = Number(parsed.port) || 80;
  return handshake(parsed.hostname, port);
}

(async () => {
  const fromEnv = toUrl(
    process.env.HTTPS_PROXY || process.env.https_proxy ||
    process.env.HTTP_PROXY || process.env.http_proxy || ''
  );
  if (fromEnv) {
    process.stdout.write(`${fromEnv}\n`);
    return;
  }

  const detected = systemProxy();
  if (detected && await isUsable(detected)) {
    process.stdout.write(`${detected}\n`);
    return;
  }

  for (const port of LOCAL_PORTS) {
    if (await handshake(PROBE_HOST, port)) {
      process.stdout.write(`http://${PROBE_HOST}:${port}\n`);
      return;
    }
  }

  process.exitCode = 1;
})();
