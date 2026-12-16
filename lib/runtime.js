import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/*
 * Runtime capability detection for desktop, Termux and embedded Node builds
 * (nodejs-mobile / Capacitor).  Everything that differs between those runtimes
 * should be derived from here instead of sprinkling process.platform checks
 * through the codebase.
 */

function envValue(name) {
  return String(process.env[name] || '');
}

function detectTermux() {
  const prefix = envValue('PREFIX');
  const home = envValue('HOME');
  return Boolean(envValue('TERMUX_VERSION'))
    || /(^|[/\\])com\.termux([/\\]|$)/i.test(prefix)
    || /(^|[/\\])com\.termux([/\\]|$)/i.test(home)
    || /termux/i.test(envValue('TERMUX_APP_PACKAGE'));
}

function detectEmbedded() {
  return Boolean(process.versions && process.versions.mobile);
}

function detectAndroid() {
  return process.platform === 'android' || detectTermux() || detectEmbedded();
}

function detectShell() {
  if (detectEmbedded()) return 'mobile';
  if (detectTermux()) return 'termux';
  if (process.platform === 'win32') return 'powershell';
  return 'posix';
}

function detectBash() {
  if (process.platform === 'win32') return '';
  const candidates = [
    envValue('PREFIX') ? path.join(envValue('PREFIX'), 'bin', 'bash') : '',
    '/data/data/com.termux/files/usr/bin/bash',
    '/bin/bash',
    '/usr/bin/bash',
    '/bin/sh',
    '/system/bin/sh'
  ].filter(Boolean);
  return candidates.find((candidate) => {
    try { return fs.existsSync(candidate); } catch { return false; }
  }) || '';
}

function detectPython() {
  if (detectEmbedded()) return '';
  if (process.platform === 'win32') return 'python';
  const prefix = envValue('PREFIX');
  const candidates = [
    prefix ? path.join(prefix, 'bin', 'python') : '',
    prefix ? path.join(prefix, 'bin', 'python3') : '',
    '/usr/bin/python3',
    '/usr/bin/python',
    '/opt/homebrew/bin/python3'
  ].filter(Boolean);
  return candidates.find((candidate) => {
    try { return fs.existsSync(candidate); } catch { return false; }
  }) || 'python3';
}

const embedded = detectEmbedded();
const termux = !embedded && detectTermux();
const android = detectAndroid();
const shell = detectShell();
const totalMem = (() => {
  try { return Number(os.totalmem()) || 0; } catch { return 0; }
})();
const heapMB = android
  ? (totalMem > 0 && totalMem <= 4 * 1024 * 1024 * 1024 ? 256 : 384)
  : 0;

export const RUNTIME = Object.freeze({
  kind: embedded ? 'embedded' : termux ? 'termux' : android ? 'android' : 'desktop',
  platform: process.platform,
  android,
  termux,
  embedded,
  shell,
  bash: detectBash(),
  python: detectPython(),
  childProcess: !embedded,
  stdioMcp: !embedded,
  officeTools: !embedded && !android,
  nativeShell: !embedded,
  workspaceMode: embedded ? 'private' : android ? 'shared' : 'desktop',
  heapMB,
  maxUploadMB: android ? 8 : 20,
  contextDefault: android ? 128000 : 1000000,
  maxHistoryDefault: android ? 30 : 40,
  maxToolRounds: android
    ? { fast: 8, standard: 24, deep: 48 }
    : { fast: 12, standard: 40, deep: 80 },
  maxModeToolRounds: android
    ? { ppt: 48, docs: 40, research: 48 }
    : { ppt: 80, docs: 60, research: 80 }
});

export function isMobileRuntime() {
  return RUNTIME.android;
}

export function isTermux() {
  return RUNTIME.termux;
}

export function isEmbedded() {
  return RUNTIME.embedded;
}

export function hasChildProcess() {
  return RUNTIME.childProcess;
}

export function runtimeLabel() {
  if (RUNTIME.embedded) return 'Android 内置 Node';
  if (RUNTIME.termux) return 'Android / Termux';
  if (RUNTIME.android) return 'Android';
  if (process.platform === 'win32') return 'Windows';
  if (process.platform === 'darwin') return 'macOS';
  return 'Linux';
}

export function runtimeInfo() {
  return {
    kind: RUNTIME.kind,
    label: runtimeLabel(),
    platform: RUNTIME.platform,
    android: RUNTIME.android,
    termux: RUNTIME.termux,
    embedded: RUNTIME.embedded,
    shell: RUNTIME.shell,
    capabilities: {
      childProcess: RUNTIME.childProcess,
      nativeShell: RUNTIME.nativeShell,
      python: Boolean(RUNTIME.python && !RUNTIME.embedded),
      stdioMcp: RUNTIME.stdioMcp,
      officeTools: RUNTIME.officeTools,
      workspaceMode: RUNTIME.workspaceMode,
      commandRuntime: RUNTIME.embedded ? 'js+builtin' : 'shell',
      mobilePython: RUNTIME.embedded ? 'pyodide-optional' : 'native'
    },
    limits: {
      heapMB: RUNTIME.heapMB,
      maxUploadMB: RUNTIME.maxUploadMB,
      contextDefault: RUNTIME.contextDefault
    }
  };
}

/**
 * Settings defaults that should differ on phones.  store.js deep-merges these
 * into existing settings files, so upgrading a desktop data directory keeps
 * the desktop values.
 */
export function mobileSettingsDefaults() {
  if (!RUNTIME.android) {
    return {
      mobile: {
        lowMemoryMode: false,
        maxUploadMB: 20,
        commandConfirm: false,
        allowNetwork: true,
        background: true,
        retention: {
          conversationDays: 0,
          workspaceDays: 0,
          studioDays: 0,
          maxTotalMB: 0,
          autoClean: false
        }
      }
    };
  }
  return {
    mobile: {
      lowMemoryMode: true,
      maxUploadMB: RUNTIME.maxUploadMB,
      commandConfirm: true,
      allowNetwork: true,
      background: true,
      retention: {
        conversationDays: 0,
        workspaceDays: 0,
        studioDays: 60,
        maxTotalMB: 2048,
        autoClean: true
      }
    }
  };
}

export function normalizeMobileSettings(source) {
  const input = source && typeof source === 'object' ? source : {};
  const retention = input.retention && typeof input.retention === 'object' ? input.retention : {};
  const int = (value, min, max, fallback) => {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.round(n)));
  };
  return {
    lowMemoryMode: input.lowMemoryMode !== false,
    maxUploadMB: int(input.maxUploadMB, 1, 100, RUNTIME.maxUploadMB),
    commandConfirm: input.commandConfirm !== false,
    allowNetwork: input.allowNetwork !== false,
    background: input.background !== false,
    retention: {
      conversationDays: int(retention.conversationDays, 0, 3650, 0),
      workspaceDays: int(retention.workspaceDays, 0, 3650, 0),
      studioDays: int(retention.studioDays, 0, 3650, 60),
      maxTotalMB: int(retention.maxTotalMB, 0, 1024 * 1024, 2048),
      autoClean: retention.autoClean !== false
    }
  };
}

export function maxUploadBytes(settings) {
  const configured = Number(settings?.mobile?.maxUploadMB);
  const mb = Number.isFinite(configured) && configured > 0
    ? Math.min(100, Math.max(1, configured))
    : RUNTIME.maxUploadMB;
  return mb * 1024 * 1024;
}

/**
 * Lines injected into the system prompt so the model knows which commands are
 * actually available on this device.
 */
export function runtimePromptLines() {
  const lines = [];
  if (RUNTIME.embedded) {
    lines.push('- 你运行在 Android 手机上，Node.js 内嵌在 App 里；没有桌面 PowerShell、cmd、bash 或系统 Python。');
    lines.push('- run_command 使用移动命令运行时：优先 `js`（执行工作区内的 .js 文件或 `js -e` 短脚本），也可以使用内置 sh 子集（ls/cat/head/tail/grep/find/cp/mv/rm/mkdir/wc/sha256sum/base64/curl 等）。');
    lines.push('- 不要调用 pip、apt、npm install、git、PowerShell、cmd、OfficeCLI、PPT Master 或 stdio MCP；它们在这台设备上不可用。');
    lines.push('- 需要计算、数据处理或验证时，优先写 JavaScript 文件再用 `node file.js` 执行；需要 Python 时先说明需要启用移动 Python 运行时。');
    lines.push('- 单个命令控制在 30 秒内，避免启动常驻进程、交互式命令和超大输出；文件读写限制在当前工作区。');
  } else if (RUNTIME.termux) {
    lines.push('- 你运行在 Android 的 Termux 环境里，使用 bash 和系统 Node.js；Python 可用。');
    lines.push('- run_command 默认通过 bash 执行，工作目录是当前工作区；不要使用 PowerShell 或 cmd。');
    lines.push('- 共享存储目录通常位于 /storage/emulated/0；写入用户目录前确认路径存在且有权限。');
    lines.push('- 不要运行需要人工交互输入的命令；单次命令尽量在超时前结束。');
  }
  return lines;
}
