/**
 * 可选办公工具运行时。
 *
 * 这里管理两个来自 GitHub 的开源工具：
 * - OfficeCLI：单文件 AI 原生 Office CLI，可读写 docx / xlsx / pptx；
 * - ppt-master：Python 工作流，把文档或主题转换成可编辑的原生 PPTX。
 *
 * 两者都按需安装到 data/tools/ 下，不会污染系统 PATH：
 * 第一次调用 run 时自动下载 / 解压 / 安装依赖，之后的调用直接复用。
 */

import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { DATA_DIR } from './paths.js';
import { getSettings } from './store.js';
import { resolveWithin, truncate } from './util.js';
import { RUNTIME } from './runtime.js';

let spawnRef = null;
async function getSpawn() {
  if (RUNTIME.embedded) throw new Error('Android 内置模式没有 child_process，OfficeCLI / PPT Master 不可用。');
  if (!spawnRef) {
    try {
      const mod = await import('node:child_process');
      spawnRef = mod.spawn;
    } catch {
      throw new Error('当前运行时没有 child_process，OfficeCLI / PPT Master 不可用。');
    }
  }
  return spawnRef;
}

export const TOOLS_DIR = path.join(DATA_DIR, 'tools');
export const OFFICECLI_DIR = path.join(TOOLS_DIR, 'officecli');
export const OFFICECLI_BIN = path.join(
  OFFICECLI_DIR,
  process.platform === 'win32' ? 'officecli.exe' : 'officecli'
);
export const PPT_MASTER_DIR = path.join(TOOLS_DIR, 'ppt-master');
export const PPT_MASTER_SKILL_DIR = path.join(PPT_MASTER_DIR, 'skills', 'ppt-master');
export const PPT_MASTER_MARKER = path.join(PPT_MASTER_DIR, '.cuti-install.json');

const UA = 'CutiAIBrowser/1.1.3 (local workspace; OfficeCLI + ppt-master runtime)';
const OFFICECLI_REPO = 'iOfficeAI/OfficeCLI';
const PPT_MASTER_REPO = 'hugohe3/ppt-master';
const OFFICECLI_PINNED = 'v1.0.163';

fs.mkdirSync(TOOLS_DIR, { recursive: true });

let officeInstallPromise = null;
let pptFilesPromise = null;
let pptDepsPromise = null;
// 记录每个对话是否已经通过 guide 载入过 SKILL.md；首次 action=run 时自动补载。
const pptGuidedConversations = new Set();

/* ------------------------------- processes ------------------------------- */

function venvPython() {
  return process.platform === 'win32'
    ? path.join(PPT_MASTER_DIR, '.venv', 'Scripts', 'python.exe')
    : path.join(PPT_MASTER_DIR, '.venv', 'bin', 'python');
}

function systemPython() {
  try {
    const value = String(getSettings()?.pythonPath || 'python').trim();
    return value || 'python';
  } catch {
    return 'python';
  }
}

function killTree(proc) {
  try {
    if (process.platform === 'win32' && spawnRef) {
      spawnRef('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    } else {
      proc.kill('SIGKILL');
    }
  } catch { /* best effort */ }
}

async function runProcess(file, args, { cwd = TOOLS_DIR, timeoutMs = 120000, env = {} } = {}) {
  const spawn = await getSpawn();
  return new Promise((resolve) => {
    const started = Date.now();
    let stdout = '';
    let stderr = '';
    let settled = false;
    let timedOut = false;
    const child = spawn(file, args, {
      cwd,
      windowsHide: true,
      env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0', ...env }
    });
    const finish = (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        code: typeof code === 'number' ? code : -1,
        stdout,
        stderr,
        timedOut,
        ms: Date.now() - started,
        file,
        args
      });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child);
    }, Math.max(5000, timeoutMs));
    child.stdout?.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
      if (stdout.length > 200000) stdout = stdout.slice(0, 200000);
    });
    child.stderr?.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
      if (stderr.length > 100000) stderr = stderr.slice(0, 100000);
    });
    child.on('error', (err) => {
      stderr += `${err.code === 'ENOENT' ? `未找到可执行文件：${file}` : err.message}\n`;
      finish(-1);
    });
    child.on('close', (code) => finish(code));
  });
}

function splitArgs(input) {
  const text = String(input || '');
  const out = [];
  let cur = '';
  let quote = '';
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (escaped) {
      cur += ch;
      escaped = false;
      continue;
    }
    if (ch === '\\' && quote) {
      const next = text[i + 1];
      // 只转义引号与反斜杠，保留 Windows 路径中的 \U、\w 等。
      if (next === quote || next === '\\') {
        escaped = true;
        continue;
      }
      cur += ch;
      continue;
    }
    if (quote) {
      if (ch === quote) quote = '';
      else cur += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (cur) { out.push(cur); cur = ''; }
      continue;
    }
    cur += ch;
  }
  if (escaped) cur += '\\';
  if (cur) out.push(cur);
  return out;
}

function argList(args = {}) {
  if (Array.isArray(args.args)) return args.args.map((value) => String(value));
  if (typeof args.args === 'string') {
    const text = args.args.trim();
    if (text.startsWith('[')) {
      try {
        const parsed = JSON.parse(text);
        if (Array.isArray(parsed)) return parsed.map((value) => String(value));
      } catch { /* treat as plain arguments */ }
    }
    return splitArgs(args.args);
  }
  if (Array.isArray(args.command)) return args.command.map((value) => String(value));
  if (args.command) return splitArgs(args.command);
  return [];
}

function yes(value, def = false) {
  if (value === undefined || value === null || value === '') return def;
  const text = String(value).trim().toLowerCase();
  return !['0', 'false', 'no', 'off', '否', '不'].includes(text);
}

function timeoutOf(value, def = 180, max = 1800) {
  const n = Number(value);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(5, Math.round(n)));
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

function fileSize(file) {
  try { return fs.statSync(file).size; } catch { return 0; }
}

function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function resultText(label, result, note = '') {
  const parts = [label];
  if (result.timedOut) parts.push(`状态：超时（${Math.round(result.ms / 1000)}s），进程已终止`);
  else parts.push(`退出码：${result.code}（${Math.round(result.ms / 1000)}s）`);
  if (result.stdout.trim()) parts.push('', '--- stdout ---', truncate(result.stdout.trim(), 24000));
  if (result.stderr.trim()) parts.push('', '--- stderr ---', truncate(result.stderr.trim(), 12000));
  if (!result.stdout.trim() && !result.stderr.trim()) parts.push('(无输出)');
  if (note) parts.push('', note);
  return parts.join('\n');
}

/* ------------------------------- downloads ------------------------------- */

async function githubJson(url) {
  try {
    const res = await fetch(url, {
      headers: {
        'user-agent': UA,
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28'
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(45000)
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`GitHub API HTTP ${res.status}${body ? `：${truncate(body, 300)}` : ''}`);
    }
    return res.json();
  } catch (first) {
    // Windows 上 Node fetch 不读取系统代理 / 证书时，用 curl 再试一次。
    const args = [];
    if (process.platform === 'win32') args.push('--ssl-no-revoke');
    args.push('-f', '-L', '-sS', '--retry', '2', '--retry-delay', '1',
      '-H', `user-agent: ${UA}`,
      '-H', 'accept: application/vnd.github+json',
      '-H', 'x-github-api-version: 2022-11-28',
      url);
    const result = await runProcess(process.platform === 'win32' ? 'curl.exe' : 'curl', args, {
      cwd: TOOLS_DIR,
      timeoutMs: 60000
    });
    if (result.code !== 0 || !result.stdout.trim()) throw first;
    try {
      return JSON.parse(result.stdout);
    } catch {
      throw first;
    }
  }
}

async function latestRelease(repo) {
  return githubJson(`https://api.github.com/repos/${repo}/releases/latest`);
}

async function fetchDownload(url, dest, timeoutMs = 900000) {
  const res = await fetch(url, {
    headers: { 'user-agent': UA, accept: 'application/octet-stream' },
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!res.ok || !res.body) throw new Error(`下载失败 HTTP ${res.status}：${url}`);
  const tmp = `${dest}.part`;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  await new Promise((resolve, reject) => {
    const out = fs.createWriteStream(tmp);
    Readable.fromWeb(res.body).pipe(out);
    out.on('finish', resolve);
    out.on('error', reject);
    out.on('close', () => { if (!out.writableFinished) reject(new Error('写入下载文件失败')); });
  });
  fs.renameSync(tmp, dest);
  return fileSize(dest);
}

async function downloadFile(url, dest, timeoutMs = 900000) {
  try {
    return await fetchDownload(url, dest, timeoutMs);
  } catch (first) {
    if (process.platform !== 'win32') throw first;
    // 部分 Windows 环境的 Node fetch 不读取系统证书 / 代理，用 curl 兜底。
    const partial = `${dest}.part`;
    try { fs.rmSync(partial, { force: true }); } catch { /* ignore */ }
    const result = await runProcess('curl.exe', [
      '--ssl-no-revoke', '-f', '-L', '--retry', '3', '--retry-delay', '2',
      '-o', partial, url
    ], { timeoutMs, cwd: TOOLS_DIR });
    if (result.code === 0 && fs.existsSync(partial) && fileSize(partial) > 0) {
      fs.renameSync(partial, dest);
      return fileSize(dest);
    }
    try { fs.rmSync(partial, { force: true }); } catch { /* ignore */ }
    throw new Error(`${first.message}；curl 兜底也失败：${truncate(result.stderr || result.stdout, 300)}`);
  }
}

/* ------------------------------- OfficeCLI ------------------------------- */

function officeAssetName() {
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
  if (process.platform === 'win32') return `officecli-win-${arch}.exe`;
  if (process.platform === 'darwin') return `officecli-mac-${arch}`;
  if (process.platform === 'linux') {
    const alpine = fs.existsSync('/etc/alpine-release');
    return alpine ? `officecli-linux-alpine-${arch}` : `officecli-linux-${arch}`;
  }
  return '';
}

export function officeCliStatus() {
  const installed = fs.existsSync(OFFICECLI_BIN) && fileSize(OFFICECLI_BIN) > 0;
  const marker = readJson(path.join(OFFICECLI_DIR, 'version.json')) || {};
  return {
    installed,
    bin: OFFICECLI_BIN,
    size: installed ? fileSize(OFFICECLI_BIN) : 0,
    version: marker.version || '',
    installedAt: marker.installedAt || ''
  };
}

async function installOfficeCli() {
  fs.mkdirSync(OFFICECLI_DIR, { recursive: true });
  let version = '';
  let asset = String(process.env.CUTI_OFFICECLI_URL || '').trim();
  const localBin = String(process.env.CUTI_OFFICECLI_BIN || '').trim();
  if (!localBin && !asset) {
    try {
      const release = await latestRelease(OFFICECLI_REPO);
      version = release.tag_name || '';
      const wanted = officeAssetName();
      const found = (release.assets || []).find((entry) => entry.name === wanted);
      asset = found?.browser_download_url || '';
    } catch { /* fall through to pinned release */ }
    if (!asset) {
      const wanted = officeAssetName();
      if (!wanted) throw new Error(`当前平台 ${process.platform}/${process.arch} 没有可用的 OfficeCLI 预编译版本。`);
      version = version || OFFICECLI_PINNED;
      asset = `https://github.com/${OFFICECLI_REPO}/releases/download/${version}/${wanted}`;
    }
  }
  if (localBin) {
    if (!fs.existsSync(localBin)) throw new Error(`CUTI_OFFICECLI_BIN 指向的文件不存在：${localBin}`);
    if (path.resolve(localBin) !== path.resolve(OFFICECLI_BIN)) fs.copyFileSync(localBin, OFFICECLI_BIN);
    version = version || 'custom';
  } else {
    if (!asset) throw new Error('没有可用的 OfficeCLI 下载地址。');
    const tmp = path.join(OFFICECLI_DIR, 'download.tmp');
    await downloadFile(asset, tmp);
    if (process.platform !== 'win32') fs.chmodSync(tmp, 0o755);
    fs.rmSync(OFFICECLI_BIN, { force: true });
    fs.renameSync(tmp, OFFICECLI_BIN);
  }
  if (process.platform !== 'win32') fs.chmodSync(OFFICECLI_BIN, 0o755);
  const probe = await runProcess(OFFICECLI_BIN, ['--version'], { cwd: OFFICECLI_DIR, timeoutMs: 60000, env: { OFFICECLI_SKIP_UPDATE: '1' } });
  if (probe.code !== 0) {
    throw new Error(`OfficeCLI 安装后无法运行：${truncate(probe.stderr || probe.stdout || '未知错误', 500)}`);
  }
  const detected = (probe.stdout.match(/\d+\.\d+\.\d+(?:[-+][\w.]+)?/) || [])[0] || version;
  fs.writeFileSync(path.join(OFFICECLI_DIR, 'version.json'), JSON.stringify({
    version: version || detected,
    detected,
    asset,
    installedAt: new Date().toISOString()
  }, null, 2), 'utf8');
  return officeCliStatus();
}

export async function ensureOfficeCli({ force = false } = {}) {
  if (RUNTIME.embedded) throw new Error('Android 内置模式没有 child_process，OfficeCLI 不可用。');
  const status = officeCliStatus();
  if (!force && status.installed) return status;
  if (!officeInstallPromise) {
    officeInstallPromise = installOfficeCli().finally(() => { officeInstallPromise = null; });
  }
  return officeInstallPromise;
}

export async function runOfficeCliTool(args = {}, ctx = {}) {
  if (RUNTIME.embedded) return 'Android 内置模式没有 child_process，OfficeCLI 不可用。请改用 HTML/Markdown 交付，或使用 Termux 模式。';
  const inferredRun = Boolean(args.command) || (Array.isArray(args.args) ? args.args.length : Boolean(args.args));
  const action = String(args.action || (inferredRun ? 'run' : 'status')).toLowerCase();
  if (action === 'status') {
    const status = officeCliStatus();
    return [
      `OfficeCLI：${status.installed ? '已安装' : '未安装'}`,
      status.installed ? `版本：${status.version || '未知'}` : '',
      `位置：${status.bin}`,
      status.installed ? `大小：${formatBytes(status.size)}` : '',
      status.installed
        ? '可以直接用 action=run 执行 create / add / set / view / validate 等命令。'
        : '首次执行 run 时会从 GitHub Releases 自动下载官方二进制（约 34 MB），无需安装 Office。',
      `项目：https://github.com/${OFFICECLI_REPO}`
    ].filter(Boolean).join('\n');
  }
  if (action === 'install' || action === 'update') {
    const status = await ensureOfficeCli({ force: action === 'update' });
    return [
      `OfficeCLI ${status.version || ''} 已${action === 'update' ? '更新' : '安装'}。`,
      `位置：${status.bin}`,
      '现在可以直接用 action=run 执行 create / add / set / view / validate 等命令。'
    ].join('\n');
  }
  if (action !== 'run') {
    return `未知操作「${action}」。可用操作：status、install、update、run。`;
  }
  const argv = argList(args);
  if (!argv.length) {
    return '缺少命令参数。示例：{"action":"run","args":["create","deck.pptx"]} 或 {"action":"run","command":"add deck.pptx / --type slide --prop title=\\"Q4\\""}。';
  }
  await ensureOfficeCli();
  const timeoutMs = timeoutOf(args.timeout_sec, 180, 1200) * 1000;
  const result = await runProcess(OFFICECLI_BIN, argv, {
    cwd: ctx.workspaceDir || process.cwd(),
    timeoutMs,
    env: {
      OFFICECLI_SKIP_UPDATE: '1',
      // 每次修改后立即落盘，避免随后 send_file / 其他程序读到旧文件。
      OFFICECLI_RESIDENT_FLUSH: 'each'
    }
  });
  const note = [
    '提示：工作目录就是当前对话工作区；生成的 .pptx / .docx / .xlsx 可以直接用文件工具 send_file 交付。',
    '查看结构：run args=["view","文件名","outline"]；检查质量：run args=["validate","文件名"]；最后可用 run args=["close","文件名"] 释放文件。'
  ].join('\n');
  return resultText(`OfficeCLI ${argv.join(' ')}`, result, note);
}

/* ------------------------------- ppt-master ------------------------------- */

function pptMarker() {
  return readJson(PPT_MASTER_MARKER) || {};
}

function pptSkillInstalled() {
  return fs.existsSync(path.join(PPT_MASTER_SKILL_DIR, 'SKILL.md'))
    && fs.existsSync(path.join(PPT_MASTER_SKILL_DIR, 'scripts', 'attribution_guard.py'));
}

function pptDepsInstalled() {
  return fs.existsSync(venvPython()) && Boolean(pptMarker().depsInstalledAt);
}

function pptVersion() {
  const marker = pptMarker();
  if (marker.version && marker.version !== 'custom') return marker.version;
  try {
    const text = fs.readFileSync(path.join(PPT_MASTER_SKILL_DIR, 'SKILL.md'), 'utf8').slice(0, 1200);
    return (text.match(/version:\s*["']?([\d.]+)/) || [])[1] || '';
  } catch {
    return '';
  }
}

export function pptMasterStatus() {
  const files = pptSkillInstalled();
  const deps = pptDepsInstalled();
  return {
    installed: files,
    depsInstalled: deps,
    version: pptVersion(),
    dir: PPT_MASTER_DIR,
    skillDir: PPT_MASTER_SKILL_DIR,
    python: deps ? venvPython() : '',
    installedAt: pptMarker().installedAt || ''
  };
}

async function extractZip(zipPath, destDir, timeoutMs = 300000) {
  fs.mkdirSync(destDir, { recursive: true });
  const py = systemPython();
  const result = await runProcess(py, ['-c', [
    'import sys, zipfile',
    'with zipfile.ZipFile(sys.argv[1]) as z:',
    '    z.extractall(sys.argv[2])'
  ].join('\n'), zipPath, destDir], { cwd: TOOLS_DIR, timeoutMs });
  if (result.code !== 0) {
    const fallback = process.platform === 'win32'
      ? await runProcess('powershell.exe', [
        '-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
        '-Command', `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${destDir.replace(/'/g, "''")}' -Force`
      ], { cwd: TOOLS_DIR, timeoutMs })
      : await runProcess('unzip', ['-o', '-q', zipPath, '-d', destDir], { cwd: TOOLS_DIR, timeoutMs });
    if (fallback.code !== 0) {
      throw new Error(`解压失败：${truncate(result.stderr || result.stdout, 400)}`);
    }
  }
}

function findSkillDir(root) {
  const queue = [{ dir: root, depth: 0 }];
  while (queue.length) {
    const { dir, depth } = queue.shift();
    if (depth > 4) continue;
    if (fs.existsSync(path.join(dir, 'SKILL.md')) && fs.existsSync(path.join(dir, 'scripts', 'attribution_guard.py'))) {
      return dir;
    }
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (['.git', 'node_modules', '__pycache__', 'projects', 'exports'].includes(entry.name)) continue;
      queue.push({ dir: path.join(dir, entry.name), depth: depth + 1 });
    }
  }
  return '';
}

async function installPptMasterFiles() {
  fs.mkdirSync(PPT_MASTER_DIR, { recursive: true });
  const localZip = String(process.env.CUTI_PPT_MASTER_ZIP || '').trim();
  let version = 'custom';
  let assetUrl = localZip || '';
  if (!localZip) {
    let release;
    try {
      release = await latestRelease(PPT_MASTER_REPO);
    } catch (err) {
      throw new Error(`无法读取 ppt-master 最新版本：${err.message}。请检查网络或代理后重试。`);
    }
    const asset = (release.assets || []).find((entry) => /ppt-master-skill-.*\.zip$/i.test(entry.name || ''));
    if (!asset?.browser_download_url) {
      throw new Error('最新 Release 中没有找到 ppt-master-skill-*.zip 技能包。');
    }
    version = release.tag_name || '';
    assetUrl = asset.browser_download_url;
  }
  const staging = path.join(TOOLS_DIR, `.ppt-master-staging-${Date.now().toString(36)}`);
  const zip = path.join(staging, 'ppt-master.zip');
  try {
    fs.mkdirSync(staging, { recursive: true });
    if (localZip) {
      if (!fs.existsSync(localZip)) throw new Error(`CUTI_PPT_MASTER_ZIP 指向的文件不存在：${localZip}`);
      fs.copyFileSync(localZip, zip);
    } else {
      await downloadFile(assetUrl, zip);
    }
    const unpacked = path.join(staging, 'unpacked');
    await extractZip(zip, unpacked, 600000);
    const found = findSkillDir(unpacked);
    if (!found) throw new Error('技能包解压后没有找到 SKILL.md 与 scripts/attribution_guard.py。');

    // 更新时保留用户自己的模板与 .env；官方文件仍然整体替换。
    const preserve = path.join(staging, 'preserve');
    const userTemplates = path.join(PPT_MASTER_SKILL_DIR, 'templates', 'local');
    const userEnv = path.join(PPT_MASTER_SKILL_DIR, '.env');
    if (fs.existsSync(userTemplates)) {
      fs.mkdirSync(path.join(preserve, 'templates'), { recursive: true });
      fs.cpSync(userTemplates, path.join(preserve, 'templates', 'local'), { recursive: true });
    }
    if (fs.existsSync(userEnv)) {
      fs.mkdirSync(preserve, { recursive: true });
      fs.copyFileSync(userEnv, path.join(preserve, '.env'));
    }

    fs.mkdirSync(path.dirname(PPT_MASTER_SKILL_DIR), { recursive: true });
    fs.rmSync(PPT_MASTER_SKILL_DIR, { recursive: true, force: true });
    fs.cpSync(found, PPT_MASTER_SKILL_DIR, { recursive: true });
    if (fs.existsSync(path.join(preserve, 'templates', 'local'))) {
      fs.mkdirSync(path.join(PPT_MASTER_SKILL_DIR, 'templates'), { recursive: true });
      fs.cpSync(path.join(preserve, 'templates', 'local'), path.join(PPT_MASTER_SKILL_DIR, 'templates', 'local'), {
        recursive: true,
        force: true
      });
    }
    if (fs.existsSync(path.join(preserve, '.env'))) {
      fs.copyFileSync(path.join(preserve, '.env'), path.join(PPT_MASTER_SKILL_DIR, '.env'));
    }
    if (version === 'custom') {
      try {
        const head = fs.readFileSync(path.join(PPT_MASTER_SKILL_DIR, 'SKILL.md'), 'utf8').slice(0, 1500);
        version = (head.match(/version:\s*["']?([\d.]+)/) || [])[1] || version;
      } catch { /* keep custom */ }
    }

    const previous = pptMarker();
    const marker = {
      version,
      asset: assetUrl,
      installedAt: new Date().toISOString(),
      depsInstalledAt: previous.depsInstalledAt || ''
    };
    fs.writeFileSync(PPT_MASTER_MARKER, JSON.stringify(marker, null, 2), 'utf8');
    return pptMasterStatus();
  } finally {
    try { fs.rmSync(staging, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

async function installPptMasterDeps() {
  const requirements = [
    path.join(PPT_MASTER_SKILL_DIR, 'requirements.txt'),
    path.join(PPT_MASTER_DIR, 'requirements.txt')
  ].find((file) => fs.existsSync(file));
  if (!requirements) throw new Error('技能包中没有找到 requirements.txt，无法安装 Python 依赖。');

  const pending = pptMarker();
  pending.depsInstalledAt = '';
  fs.writeFileSync(PPT_MASTER_MARKER, JSON.stringify(pending, null, 2), 'utf8');

  if (!fs.existsSync(venvPython())) {
    const py = systemPython();
    const venv = await runProcess(py, ['-m', 'venv', path.join(PPT_MASTER_DIR, '.venv')], {
      cwd: PPT_MASTER_DIR,
      timeoutMs: 180000
    });
    if (venv.code !== 0) {
      throw new Error(`创建 Python 虚拟环境失败：${truncate(venv.stderr || venv.stdout, 500)}`);
    }
  }
  // 有 uv 时优先用 uv：并行下载和解析通常比 pip 快很多；uv 失败时回退 pip。
  const indexUrl = String(process.env.CUTI_PIP_INDEX || process.env.PIP_INDEX_URL || '').trim();
  let install = null;
  const uvProbe = await runProcess('uv', ['--version'], { cwd: PPT_MASTER_DIR, timeoutMs: 15000 });
  if (uvProbe.code === 0) {
    install = await runProcess('uv', [
      'pip', 'install', '--python', venvPython(),
      ...(indexUrl ? ['--index-url', indexUrl] : []),
      '-r', requirements
    ], {
      cwd: PPT_MASTER_DIR,
      timeoutMs: 1800000,
      env: { UV_NO_PROGRESS: '1', NO_COLOR: '1' }
    });
  }
  if (!install || install.code !== 0) {
    install = await runProcess(venvPython(), [
      '-m', 'pip', 'install', '--disable-pip-version-check', '--no-input',
      ...(indexUrl ? ['-i', indexUrl] : []),
      '-r', requirements
    ], {
      cwd: PPT_MASTER_DIR,
      timeoutMs: 1800000,
      env: { PIP_NO_COLOR: '1' }
    });
  }
  if (install.code !== 0) {
    throw new Error(`安装 ppt-master Python 依赖失败：${truncate(install.stderr || install.stdout, 1200)}`);
  }
  const fresh = pptMarker();
  fresh.depsInstalledAt = new Date().toISOString();
  fs.writeFileSync(PPT_MASTER_MARKER, JSON.stringify(fresh, null, 2), 'utf8');
  return pptMasterStatus();
}

export async function ensurePptMaster({ force = false, withDeps = true, forceDeps = false } = {}) {
  if (RUNTIME.embedded) throw new Error('Android 内置模式没有 child_process / Python，PPT Master 不可用。');
  let status = pptMasterStatus();
  if (force || !status.installed) {
    if (!pptFilesPromise) {
      pptFilesPromise = installPptMasterFiles().finally(() => { pptFilesPromise = null; });
    }
    status = await pptFilesPromise;
  }
  if (withDeps && (forceDeps || !status.depsInstalled)) {
    if (!pptDepsPromise) {
      pptDepsPromise = installPptMasterDeps().finally(() => { pptDepsPromise = null; });
    }
    status = await pptDepsPromise;
  }
  return status;
}

function resolvePptPath(relPath = '') {
  const clean = String(relPath || '').trim().replace(/\\/g, '/');
  if (!clean) return PPT_MASTER_SKILL_DIR;
  if (clean.startsWith('skills/ppt-master/')) return resolveWithin(PPT_MASTER_DIR, clean);
  if (clean.startsWith('projects/') || clean.startsWith('exports/') || clean.startsWith('sources/')) {
    return resolveWithin(PPT_MASTER_DIR, clean);
  }
  return resolveWithin(PPT_MASTER_SKILL_DIR, clean);
}

export function readPptMasterFile(relPath = '') {
  const abs = resolvePptPath(relPath || 'SKILL.md');
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    throw new Error(`文件不存在：${relPath}`);
  }
  if (!/\.(md|txt|json|ya?ml|py|js|mjs|ts|css|html|csv|svg|xml|toml|ini)$/i.test(abs)) {
    throw new Error('只能读取技能目录内的文本文件（md / txt / json / yaml / py / svg 等）。');
  }
  const size = fileSize(abs);
  if (size > 2000000) throw new Error(`文件过大（${formatBytes(size)}），请只读取需要的部分，改用 action=search。`);
  const text = fs.readFileSync(abs, 'utf8');
  return { path: abs, text, size };
}

export function searchPptMasterFiles(query, relPath = '', limit = 40) {
  const needle = String(query || '').trim().toLowerCase();
  if (!needle) throw new Error('缺少 query。');
  const root = resolvePptPath(relPath);
  const explicitPath = Boolean(String(relPath || '').trim());
  const max = Math.min(100, Math.max(5, Number(limit) || 40));
  const results = [];
  let scanned = 0;
  const textExt = /\.(md|txt|json|ya?ml|py|csv|svg)$/i;
  const heavyDirs = new Set(['templates', 'images', 'icons', 'assets', 'sounds']);
  const scanFile = (abs) => {
    if (!textExt.test(path.basename(abs)) || fileSize(abs) > 1024 * 1024) return;
    scanned += 1;
    let lines = [];
    try { lines = fs.readFileSync(abs, 'utf8').split(/\r?\n/); } catch { return; }
    const rel = path.relative(PPT_MASTER_DIR, abs).replace(/\\/g, '/');
    for (let i = 0; i < lines.length; i += 1) {
      if (!lines[i].toLowerCase().includes(needle)) continue;
      results.push(`${rel}:${i + 1}: ${truncate(lines[i].trim(), 260)}`);
      if (results.length >= max) break;
    }
  };
  const walk = (dir, level) => {
    if (results.length >= max || scanned >= 4000 || level > 6) return;
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    entries.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (results.length >= max || scanned >= 4000) break;
      if (entry.name === '__pycache__' || entry.name === '.git' || entry.name === 'node_modules') continue;
      if (!explicitPath && heavyDirs.has(entry.name)) continue;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(abs, level + 1);
      else scanFile(abs);
    }
  };
  if (fs.existsSync(root) && fs.statSync(root).isFile()) scanFile(root);
  else walk(root, 0);
  return results.length
    ? `搜索「${query}」命中 ${results.length} 条（扫描 ${scanned} 个文本文件）：\n\n${results.join('\n')}`
    : `搜索「${query}」没有命中（扫描 ${scanned} 个文本文件）。换一个关键词，或用 action=list 浏览目录。`;
}

export function listPptMasterDir(relPath = '', depth = 2) {
  const root = resolvePptPath(relPath);
  if (!fs.existsSync(root)) throw new Error(`目录不存在：${relPath}`);
  if (fs.statSync(root).isFile()) return `${path.basename(root)}  ${formatBytes(fileSize(root))}`;
  const maxDepth = Math.min(4, Math.max(1, Number(depth) || 2));
  const lines = [];
  const walk = (dir, level) => {
    if (lines.length >= 300 || level > maxDepth) return;
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    entries.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.name === '__pycache__' || entry.name === '.git' || entry.name === 'node_modules') continue;
      const abs = path.join(dir, entry.name);
      const rel = path.relative(root, abs).replace(/\\/g, '/') || '.';
      if (entry.isDirectory()) {
        lines.push(`${'  '.repeat(level)}${rel}/`);
        walk(abs, level + 1);
      } else {
        lines.push(`${'  '.repeat(level)}${rel}  ${formatBytes(fileSize(abs))}`);
      }
      if (lines.length >= 300) break;
    }
  };
  walk(root, 0);
  return lines.join('\n') || '(空目录)';
}

export async function runPptMasterScript(script, args = [], ctx = {}, options = {}) {
  if (RUNTIME.embedded) return 'Android 内置模式没有 child_process / Python，PPT Master 不可用。请改用 HTML 演示或 Termux 模式。';
  const rel = String(script || '').trim();
  if (!rel) throw new Error('缺少 script。示例：{"action":"run","script":"scripts/project_manager.py","args":["init","demo"]}');
  const abs = resolvePptPath(rel);
  if (!abs.toLowerCase().endsWith('.py')) throw new Error('script 必须是技能目录内的 .py 文件。');
  if (!fs.existsSync(abs)) throw new Error(`脚本不存在：${rel}`);
  await ensurePptMaster({ withDeps: true });
  const python = fs.existsSync(venvPython()) ? venvPython() : systemPython();
  const cwd = options.cwd === 'workspace' ? ctx.workspaceDir : PPT_MASTER_DIR;
  const timeoutMs = timeoutOf(options.timeoutSec, 300, 3600) * 1000;
  const result = await runProcess(python, [abs, ...args], {
    cwd,
    timeoutMs,
    env: {
      PYTHONIOENCODING: 'utf-8',
      PYTHONUTF8: '1',
      PPT_MASTER_SKILL_DIR: PPT_MASTER_SKILL_DIR
    }
  });
  return resultText(`ppt-master: python ${rel} ${args.join(' ')}`.trim(), result,
    '提示：技能目录固定为 ' + PPT_MASTER_SKILL_DIR + '；生成到 exports/ 或 projects/ 的文件可用 action=export 复制到工作区，再用 send_file 交付。');
}

export function exportPptMasterFile(source, dest, workspaceDir) {
  const abs = resolvePptPath(source);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) throw new Error(`源文件不存在：${source}`);
  const destRel = String(dest || path.basename(abs)).replace(/\\/g, '/');
  const target = resolveWithin(workspaceDir, destRel);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(abs, target);
  return {
    path: destRel,
    size: fileSize(target),
    source: path.relative(PPT_MASTER_DIR, abs).replace(/\\/g, '/')
  };
}

function pptConversationKey(ctx = {}) {
  return String(ctx.conversationId || ctx.workspaceDir || 'default');
}

function markPptGuided(ctx) {
  pptGuidedConversations.add(pptConversationKey(ctx));
}

function isPptGuided(ctx) {
  return pptGuidedConversations.has(pptConversationKey(ctx));
}

export async function pptMasterGuide() {
  await ensurePptMaster({ withDeps: false });
  const skill = readPptMasterFile('SKILL.md');
  const guard = await runProcess(fs.existsSync(venvPython()) ? venvPython() : systemPython(), [
    path.join(PPT_MASTER_SKILL_DIR, 'scripts', 'attribution_guard.py')
  ], {
    cwd: PPT_MASTER_DIR,
    timeoutMs: 120000,
    env: { PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' }
  });
  if (guard.code !== 0) {
    return [
      '# ppt-master 完整性检查未通过',
      `退出码：${guard.code}`,
      truncate(guard.stderr || guard.stdout, 2000),
      '',
      '按上游要求，完整性检查失败时必须立即停止，不要检查、修复或绕过该保护。请让用户删除 data/tools/ppt-master 后重新安装官方技能包。'
    ].join('\n');
  }
  const lines = [
    `# ppt-master 已加载`,
    `版本：${pptVersion() || '未知'}`,
    `技能目录（SKILL_DIR）：${PPT_MASTER_SKILL_DIR}`,
    '完整性检查：通过',
    '',
    skill.text,
    '',
    '---',
    '执行要求：',
    '1. 先按 SKILL.md 的 Mandatory Load Order 读取 workflows/routing.md（用 action=read，path=workflows/routing.md），再只读取被选中的路线文档。',
    '2. 所有脚本都用 action=run 执行，不要自己拼接系统 Python 路径；脚本路径相对技能目录，例如 scripts/project_manager.py。',
    '3. 需要读取技能内任何文档时用 action=read；需要列出目录时用 action=list。',
    '4. 生成的原生 PPTX 通常在 exports/ 下，用 action=export 复制到当前对话工作区，再用文件工具 send_file 交付。'
  ].filter((line) => line !== undefined);
  return truncate(lines.join('\n'), 60000);
}

export async function runPptMasterTool(args = {}, ctx = {}) {
  if (RUNTIME.embedded) return 'Android 内置模式没有 child_process / Python，PPT Master 不可用。请改用 HTML 演示或 Termux 模式。';
  const inferred = args.script ? 'run' : args.dest ? 'export' : args.query ? 'search' : args.path ? 'read' : 'status';
  const action = String(args.action || inferred).toLowerCase();
  if (action === 'status') {
    const status = pptMasterStatus();
    return [
      `ppt-master：${status.installed ? '已安装' : '未安装'}`,
      `版本：${status.version || '未知'}`,
      `目录：${status.dir}`,
      `技能目录：${status.skillDir}`,
      `Python 依赖：${status.depsInstalled ? '已安装' : '未安装'}`,
      status.depsInstalled ? `虚拟环境：${status.python}` : '',
      status.installed && status.depsInstalled
        ? '可以直接用 action=guide 读取工作流；首次 action=run 会先自动载入 SKILL.md 并暂停执行，读取路线文档后再重新提交 run。'
        : '首次执行 install / guide / run 时会自动下载官方技能包并安装 Python 依赖（约 22 MB + pip 依赖）。',
      `项目：https://github.com/${PPT_MASTER_REPO}`
    ].filter(Boolean).join('\n');
  }
  if (action === 'install' || action === 'update') {
    const status = await ensurePptMaster({ force: true, withDeps: true, forceDeps: true });
    return [
      `ppt-master ${status.version || ''} 已${action === 'update' ? '更新' : '安装'}。`,
      `技能目录：${status.skillDir}`,
      `虚拟环境：${status.python}`,
      '现在可以 action=guide 读取工作流；首次 action=run 会先自动载入 SKILL.md。'
    ].join('\n');
  }
  if (action === 'guide' || action === 'skill') {
    const guide = await pptMasterGuide();
    if (guide.startsWith('# ppt-master 已加载')) markPptGuided(ctx);
    return guide;
  }
  if (action === 'read') {
    await ensurePptMaster({ withDeps: false });
    const file = readPptMasterFile(args.path || 'SKILL.md');
    const offset = Math.max(0, Number(args.offset) || 0);
    const maxChars = Math.min(120000, Math.max(1000, Number(args.max_chars) || 60000));
    const chunk = file.text.slice(offset, offset + maxChars);
    const end = offset + chunk.length;
    const more = end < file.text.length;
    const header = [
      `文件：${file.path}（${formatBytes(file.size)}，共 ${file.text.length} 字符）`,
      offset || more ? `范围：${offset}–${end}${more ? `，剩余 ${file.text.length - end} 字符；继续读取请把 offset 设为 ${end}` : ''}` : ''
    ].filter(Boolean);
    return `${header.join('\n')}\n\n${chunk}`;
  }
  if (action === 'list') {
    await ensurePptMaster({ withDeps: false });
    return `目录：${args.path || '.'}\n\n${listPptMasterDir(args.path || '', args.depth || 2)}`;
  }
  if (action === 'search') {
    await ensurePptMaster({ withDeps: false });
    return searchPptMasterFiles(args.query, args.path || '', args.limit);
  }
  if (action === 'run') {
    // 方案 A：首次运行脚本前自动载入 SKILL.md。这里只返回工作流，不执行脚本，
    // 确保模型先按 SKILL.md 的 Mandatory Load Order 选择路线。
    if (!isPptGuided(ctx)) {
      const guide = await pptMasterGuide();
      if (!guide.startsWith('# ppt-master 已加载')) return guide;
      markPptGuided(ctx);
      return [
        guide,
        '',
        '---',
        '# 已自动载入 ppt-master skill',
        '为避免跳过 SKILL.md 的 Mandatory Load Order，本次没有执行脚本。',
        '请先读取路线文档：{"action":"read","path":"workflows/routing.md"}；按选中的路线读取对应文档后，再重新提交原来的 action=run 请求。'
      ].join('\n');
    }
    await ensurePptMaster({ withDeps: true });
    const argv = argList(args);
    return runPptMasterScript(args.script || args.path, argv, ctx, {
      cwd: args.cwd,
      timeoutSec: args.timeout_sec
    });
  }
  if (action === 'export') {
    await ensurePptMaster({ withDeps: false });
    const file = exportPptMasterFile(args.path || args.source, args.dest, ctx.workspaceDir);
    return `已复制到当前对话工作区：${file.path}（${formatBytes(file.size)}）。来源：${file.source}。下一步用文件工具 send_file 发送给用户。`;
  }
  return `未知操作「${action}」。可用操作：status、install、update、guide、read、list、search、run、export。`;
}

export function resetOfficeToolState() {
  officeInstallPromise = null;
  pptFilesPromise = null;
  pptDepsPromise = null;
  pptGuidedConversations.clear();
}
