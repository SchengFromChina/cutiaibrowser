import fs from 'node:fs';
import { RUNTIME, runtimeLabel } from './runtime.js';
import { runMobileCommand, mobileCommandHelp } from './mobile-commands.js';
import { getSettings } from './store.js';

let spawnRef = null;
async function getSpawn() {
  if (RUNTIME.embedded) throw new Error('Android 内置模式没有 child_process');
  if (!spawnRef) {
    try {
      const mod = await import('node:child_process');
      spawnRef = mod.spawn;
    } catch {
      throw new Error('当前运行时没有 child_process，无法启动外部命令');
    }
  }
  return spawnRef;
}

export async function spawnDetached(file, args, options = {}) {
  try {
    const spawn = await getSpawn();
    const child = spawn(file, args, { detached: true, stdio: 'ignore', ...options });
    child.unref?.();
    return true;
  } catch {
    return false;
  }
}

const DEFAULT_TIMEOUT = 60;
const MAX_STDOUT = 60000;
const MAX_STDERR = 30000;

export function shellSpec(command, requested = 'auto') {
  const choice = ['auto', 'powershell', 'pwsh', 'cmd', 'bash', 'sh', 'mobile', 'js']
    .includes(String(requested || '').toLowerCase())
    ? String(requested || '').toLowerCase()
    : 'auto';

  if (RUNTIME.embedded || choice === 'mobile' || choice === 'js') {
    return {
      label: 'mobile',
      mobile: true,
      mode: choice === 'js' ? 'js' : 'auto',
      file: '',
      args: []
    };
  }

  if (RUNTIME.termux) {
    const bash = RUNTIME.bash || `${process.env.PREFIX || ''}/bin/bash`;
    if (choice === 'sh') {
      const sh = fs.existsSync('/system/bin/sh') ? '/system/bin/sh' : '/bin/sh';
      return { label: 'sh', file: sh, args: ['-lc', command], env: termuxEnv() };
    }
    return { label: 'bash', file: bash || '/system/bin/sh', args: ['-lc', command], env: termuxEnv() };
  }

  const win = process.platform === 'win32';
  if (win) {
    if (choice === 'cmd') {
      return {
        label: 'cmd',
        file: process.env.ComSpec || 'cmd.exe',
        args: ['/d', '/s', '/c', `chcp 65001>nul & ${command}`]
      };
    }
    if (choice === 'bash' || choice === 'sh') {
      return { label: choice, file: choice === 'bash' ? 'bash.exe' : 'sh.exe', args: ['-lc', command] };
    }
    const exe = choice === 'pwsh' ? 'pwsh.exe' : 'powershell.exe';
    const script = `try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch {}; $OutputEncoding = [Text.Encoding]::UTF8; $ProgressPreference = 'SilentlyContinue'; ${command}`;
    return {
      label: choice === 'pwsh' ? 'pwsh' : 'powershell',
      file: exe,
      args: [
        '-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
        '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')
      ]
    };
  }

  if (choice === 'powershell' || choice === 'pwsh') {
    const script = `[Console]::OutputEncoding = [Text.Encoding]::UTF8; $OutputEncoding = [Text.Encoding]::UTF8; $ProgressPreference = 'SilentlyContinue'; ${command}`;
    return {
      label: 'pwsh',
      file: 'pwsh',
      args: ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')]
    };
  }
  if (choice === 'cmd') {
    return { label: 'cmd', file: 'cmd.exe', args: ['/d', '/s', '/c', command] };
  }
  const bash = RUNTIME.bash || (fs.existsSync('/bin/bash') ? '/bin/bash' : '/bin/sh');
  return {
    label: bash.endsWith('bash') ? 'bash' : 'sh',
    file: bash,
    args: ['-lc', command],
    env: { ...(process.env.LANG ? {} : { LANG: 'C.UTF-8' }), PYTHONIOENCODING: 'utf-8', NO_COLOR: '1' }
  };
}

function termuxEnv() {
  return {
    ...(process.env.LANG ? {} : { LANG: 'C.UTF-8' }),
    PYTHONIOENCODING: 'utf-8',
    NO_COLOR: '1',
    TERM: 'dumb'
  };
}

function truncate(text, limit) {
  const value = String(text || '');
  if (value.length <= limit) return value;
  return `${value.slice(0, limit)}\n…（已截断 ${value.length - limit} 字符）`;
}

const DANGEROUS_PATTERNS = [
  /\brm\s+(-[a-z]*r[a-z]*f?|-[a-z]*f[a-z]*r)\s+\/(?:\s|$)/i,
  /\brm\s+(-[a-z]*r[a-z]*f?|-[a-z]*f[a-z]*r)\s+~(?:\/|\s|$)/i,
  /\bmkfs(\.|\s)/i,
  /\bdd\s+if=/i,
  /\bcurl\b[^\n|]*\|\s*(sh|bash|zsh)\b/i,
  /\bwget\b[^\n|]*\|\s*(sh|bash|zsh)\b/i,
  /\bchmod\s+(-R\s+)?777\s+\/(?:\s|$)/i,
  /:\s*\(\s*\)\s*\{/,
  /\b(shutdown|reboot|poweroff)\b/i
];

export function blockedCommand(command) {
  if (!RUNTIME.embedded) return '';
  let settings;
  try { settings = getSettings(); } catch { settings = null; }
  if (settings?.mobile?.commandConfirm === false) return '';
  const line = String(command || '');
  return DANGEROUS_PATTERNS.some((pattern) => pattern.test(line))
    ? '移动端命令保护已拦截高风险命令（删除系统/主目录、管道执行远程脚本、格式化磁盘等）。如果确实需要，请在设置 → 移动端关闭“移动端命令保护”，或使用 Termux 模式。'
    : '';
}

export async function runShellCommand({ command, cwd, timeoutSec = DEFAULT_TIMEOUT, shell = 'auto', maxOutput = 20000 }) {
  const line = String(command || '').trim();
  if (!line) return '命令为空。';
  if (line.length > 100000) return '命令过长。';

  const spec = shellSpec(line, shell);
  if (spec.mobile) {
    const blocked = blockedCommand(line);
    if (blocked) return blocked;
    let allowNetwork = true;
    try { allowNetwork = getSettings()?.mobile?.allowNetwork !== false; } catch { /* default allow */ }
    return runMobileCommand({
      command: line,
      cwd,
      timeoutSec,
      shell: spec.mode,
      maxOutput,
      allowNetwork
    });
  }

  const timeout = Math.min(300, Math.max(3, Number(timeoutSec) || DEFAULT_TIMEOUT)) * 1000;
  const env = { ...process.env, ...(spec.env || {}) };
  let spawn;
  try {
    spawn = await getSpawn();
  } catch (err) {
    return [`命令：${line}`, `Shell：${spec.label}`, `无法启动命令：${err.message}`].join('\n');
  }
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    let proc;
    try {
      proc = spawn(spec.file, spec.args, { cwd, windowsHide: true, env });
    } catch (err) {
      resolve([
        `命令：${line}`,
        `Shell：${spec.label}`,
        `无法启动命令：${err.message}`
      ].join('\n'));
      return;
    }
    const finish = (text) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(text);
    };
    const timer = setTimeout(() => {
      try {
        if (process.platform === 'win32') {
          const killer = spawn('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
          killer.on('error', () => {});
        } else {
          proc.kill('SIGKILL');
        }
      } catch { /* ignore */ }
      finish([
        `命令超时（${timeout / 1000}s），进程已终止。`,
        `命令：${line}`,
        `Shell：${spec.label}`,
        '',
        '--- 已捕获输出 ---',
        truncate(stdout, 4000),
        truncate(stderr, 4000)
      ].join('\n'));
    }, timeout);

    proc.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
      if (stdout.length > MAX_STDOUT) stdout = stdout.slice(0, MAX_STDOUT);
    });
    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
      if (stderr.length > MAX_STDERR) stderr = stderr.slice(0, MAX_STDERR);
    });
    proc.on('error', (err) => {
      const hint = err.code === 'ENOENT'
        ? `未找到命令解释器「${spec.file}」。请确认它已安装并加入 PATH，或改用其他 shell。`
        : err.message;
      finish(`无法启动命令：${hint}`);
    });
    proc.on('close', (code) => {
      const parts = [`命令：${line}`, `Shell：${spec.label}`, `退出码：${code}`];
      if (stdout.trim()) parts.push('', '--- stdout ---', truncate(stdout.trim(), maxOutput));
      if (stderr.trim()) parts.push('', '--- stderr ---', truncate(stderr.trim(), Math.min(maxOutput, 12000)));
      if (!stdout.trim() && !stderr.trim()) parts.push('(无输出)');
      finish(parts.join('\n'));
    });
  });
}

export function commandHelp() {
  if (RUNTIME.embedded) return mobileCommandHelp();
  return [
    `运行时：${runtimeLabel()}`,
    `Shell：${RUNTIME.shell}`,
    RUNTIME.python ? `Python：${RUNTIME.python}` : 'Python：未检测到'
  ].join('\n');
}
