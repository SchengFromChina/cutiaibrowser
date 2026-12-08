/**
 * 本地技能仓库。
 *
 * 技能由 npm run skills:install 或插件页的「下载到本地」显式预装到
 * data/skills/<skill-id>/，保留 SKILL.md 及其 references / scripts /
 * templates 等附件。运行时 use_skill 只读本地目录，不访问网络。
 *
 * 下载使用 Git Trees API 获取文件清单，再按 raw.githubusercontent.com
 * 拉取文件；仓库文件树会缓存 12 小时，避免重复消耗 GitHub API 配额。
 */

import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import tls from 'node:tls';
import { SKILLS_DIR, VERSION } from './paths.js';
import { githubSourceFor } from './skill-sources.js';
import { formatBytes, resolveWithin, truncate } from './util.js';

export { SKILLS_DIR };

const CACHE_DIR = path.join(SKILLS_DIR, '.cache');
const TREE_DIR = path.join(CACHE_DIR, 'trees');
const TREE_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_TOTAL_BYTES = 80 * 1024 * 1024;
const MAX_FILES = 2000;
const DOWNLOAD_CONCURRENCY = 4;
const UA = `CutiAIBrowser/${VERSION} (local workspace; skill repository)`;
const MARKER = '.cuti-skill.json';

const SKIP_SEGMENTS = new Set([
  '.git', 'node_modules', '__pycache__', '.venv', 'venv', 'dist', 'build',
  '.next', 'coverage', '.pytest_cache', '.mypy_cache'
]);
const SKIP_FILES = new Set(['package-lock.json', 'yarn.lock', 'pnpm-lock.yaml']);
const ROOT_SUPPORT_DIRS = [
  'references', 'reference', 'scripts', 'script', 'assets', 'templates',
  'template', 'workflows', 'resources', 'rules', 'lib', 'src'
];

fs.mkdirSync(SKILLS_DIR, { recursive: true });
fs.mkdirSync(TREE_DIR, { recursive: true });

const inflight = new Map();

/* ------------------------------- HTTP --------------------------------- */

function systemCertificates() {
  const list = [];
  try {
    if (typeof tls.getCACertificates === 'function') list.push(...tls.getCACertificates('system'));
  } catch { /* system store unavailable */ }
  try { list.push(...tls.rootCertificates); } catch { /* ignore */ }
  return [...new Set(list)];
}

function isCertificateError(err) {
  const code = err?.cause?.code || err?.code || '';
  const message = String(err?.cause?.message || err?.message || '');
  return /UNABLE_TO_VERIFY_LEAF_SIGNATURE|SELF_SIGNED_CERT|CERT_UNTRUSTED|CERT_HAS_EXPIRED|ERR_TLS_CERT_ALTNAME_INVALID/i.test(code)
    || /unable to verify the first certificate|self[- ]signed certificate|certificate/i.test(message);
}

function githubToken() {
  return String(process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '').trim();
}

function githubHeaders(extra = {}) {
  const headers = {
    'user-agent': UA,
    accept: 'application/vnd.github+json',
    'x-github-api-version': '2022-11-28',
    ...extra
  };
  const token = githubToken();
  if (token) headers.authorization = `Bearer ${token}`;
  return headers;
}

function httpsBuffer(url, headers, timeout, redirects = 0) {
  return new Promise((resolve, reject) => {
    const request = https.get(url, {
      headers,
      ca: systemCertificates()
    }, (res) => {
      const status = res.statusCode || 0;
      if (status >= 300 && status < 400 && res.headers.location && redirects < 4) {
        res.resume();
        const next = new URL(res.headers.location, url).toString();
        resolve(httpsBuffer(next, headers, timeout, redirects + 1));
        return;
      }
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const buffer = Buffer.concat(chunks);
        if (status < 200 || status >= 300) {
          const err = new Error(`HTTP ${status}：${truncate(buffer.toString('utf8'), 400)}`);
          err.status = status;
          reject(err);
          return;
        }
        resolve(buffer);
      });
      res.on('error', reject);
    });
    request.setTimeout(timeout, () => request.destroy(new Error('请求超时')));
    request.on('error', reject);
  });
}

async function requestBuffer(url, { headers = {}, timeout = 45000 } = {}) {
  const finalHeaders = githubHeaders(headers);
  try {
    const res = await fetch(url, { headers: finalHeaders, signal: AbortSignal.timeout(timeout) });
    const buffer = Buffer.from(await res.arrayBuffer());
    if (!res.ok) {
      const err = new Error(`HTTP ${res.status}：${truncate(buffer.toString('utf8'), 400)}`);
      err.status = res.status;
      throw err;
    }
    return buffer;
  } catch (err) {
    if (!isCertificateError(err)) throw err;
    // 某些 Windows 环境由企业代理重签 HTTPS 证书，Node 默认 CA 不包含它；
    // 这里用系统证书重试一次，不修改全局 TLS 配置。
    return httpsBuffer(url, finalHeaders, timeout);
  }
}

async function requestJson(url, options = {}) {
  const buffer = await requestBuffer(url, options);
  try {
    return JSON.parse(buffer.toString('utf8'));
  } catch {
    throw new Error(`GitHub 返回的不是 JSON：${truncate(buffer.toString('utf8'), 300)}`);
  }
}

function githubError(err) {
  const status = Number(err?.status || 0);
  const text = String(err?.message || err || '');
  if (status === 403 && /rate limit|api rate/i.test(text)) {
    return new Error('GitHub API 速率受限（未认证请求 60 次/小时）。请设置 GITHUB_TOKEN 环境变量后重试，或稍后再试。');
  }
  if (status === 404) return new Error('GitHub 仓库或技能路径不存在（404）。');
  return err instanceof Error ? err : new Error(String(err));
}

/* ---------------------------- repo tree cache ------------------------- */

function treeCacheFile(repo) {
  return path.join(TREE_DIR, `${repo.replace(/[^\w.-]+/g, '__')}.json`);
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

async function loadRepoTree(repo, { force = false } = {}) {
  const cacheFile = treeCacheFile(repo);
  if (!force) {
    const cached = readJson(cacheFile);
    if (cached?.version === 2 && cached?.tree?.length && Date.now() - Number(cached.fetchedAt || 0) < TREE_TTL_MS) {
      return cached.tree;
    }
  }
  let payload;
  try {
    payload = await requestJson(`https://api.github.com/repos/${repo}/git/trees/HEAD?recursive=1`);
  } catch (err) {
    throw githubError(err);
  }
  if (payload.truncated) {
    throw new Error(`GitHub 仓库 ${repo} 的文件树过大，无法完整读取；请在 lib/skill-sources.js 中改用具体技能目录。`);
  }
  const tree = (payload.tree || [])
    .filter((entry) => entry.type === 'blob' && entry.path)
    .map((entry) => ({ path: entry.path, size: Number(entry.size || 0), mode: entry.mode || '' }));
  if (!tree.length) throw new Error(`GitHub 仓库 ${repo} 没有可下载文件。`);
  fs.mkdirSync(TREE_DIR, { recursive: true });
  fs.writeFileSync(cacheFile, JSON.stringify({ version: 2, repo, fetchedAt: Date.now(), tree }), 'utf8');
  return tree;
}

/* --------------------------- source resolution ------------------------ */

function normalizeDir(value) {
  return String(value || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').toLowerCase();
}

function skillCandidates(tree) {
  const map = new Map();
  for (const entry of tree) {
    if (!/(^|\/)SKILL\.md$/i.test(entry.path)) continue;
    const dir = entry.path.slice(0, -'SKILL.md'.length).replace(/\/$/, '');
    map.set(normalizeDir(dir), dir);
  }
  return [...map.values()].map((dir) => ({ dir }));
}

const SECTION_TOKENS = new Set(['office', 'biz', 'content', 'mkt', 'acad', 'eng', 'design', 'skill', 'skills']);

function skillTokens(item) {
  const tokens = new Set();
  const add = (value) => {
    const token = String(value || '').toLowerCase().replace(/[^a-z0-9.+#]/g, '');
    if (token.length >= 2 && !SECTION_TOKENS.has(token)) tokens.add(token);
  };
  for (const part of String(item.id || '').toLowerCase().split(/[-_/]+/)) add(part);
  for (const tag of item.tags || []) {
    for (const part of String(tag).toLowerCase().split(/[^a-z0-9.+#]+/)) add(part);
  }
  return [...tokens];
}

function scoreCandidate(candidate, tokens) {
  const dir = candidate.dir.toLowerCase();
  const base = dir.split('/').pop() || '';
  const compact = base.replace(/[^a-z0-9]/g, '');
  let score = 0;
  for (const token of tokens) {
    const compactToken = token.replace(/[^a-z0-9]/g, '');
    if (!compactToken) continue;
    if (compact === compactToken) score += 80;
    else if (compact.includes(compactToken) || (compact.length >= 3 && compactToken.includes(compact))) score += 40;
    else if (dir.includes(tempToken(compactToken))) score += 12;
  }
  if (/^(skills|\.agents\/skills|\.claude\/skills)\//.test(dir)) score += 8;
  if (/(^|\/)(docs|examples|templates?)\//.test(dir)) score -= 25;
  if (dir.split('/').length <= 2) score += 4;
  return score;
}

function tempToken(token) {
  return token.length > 3 ? token.replace(/s$/, '') : token;
}

function resolveSkillDir(item, tree, source) {
  const candidates = skillCandidates(tree);
  if (!candidates.length) throw new Error(`仓库 ${source.repo} 中没有找到任何 SKILL.md。`);

  if (source.explicit) {
    const wanted = normalizeDir(source.path);
    if (!wanted) {
      if (!tree.some((entry) => normalizeDir(entry.path) === 'skill.md')) {
        throw new Error(`仓库 ${source.repo} 根目录没有 SKILL.md。`);
      }
      return { dir: '', root: true };
    }
    const exact = candidates.find((entry) => normalizeDir(entry.dir) === wanted);
    if (exact) return { dir: exact.dir, root: false };
    const nested = candidates.find((entry) => normalizeDir(entry.dir).endsWith(`/${wanted}`));
    if (nested) return { dir: nested.dir, root: false };
    throw new Error(`GitHub 仓库 ${source.repo} 中不存在技能目录「${source.path}」。`);
  }

  if (candidates.length === 1) return { dir: candidates[0].dir, root: false };
  const tokens = skillTokens(item);
  const ranked = candidates
    .map((entry) => ({ entry, score: scoreCandidate(entry, tokens) }))
    .sort((a, b) => b.score - a.score
      || a.entry.dir.length - b.entry.dir.length
      || a.entry.dir.localeCompare(b.entry.dir));
  const best = ranked[0];
  if (best && best.score >= 25) return { dir: best.entry.dir, root: false };

  const sample = candidates.slice(0, 8).map((entry) => entry.dir || '(根目录)').join('、');
  throw new Error(`未能在 ${source.repo} 中匹配「${item.name}」对应的 SKILL.md。候选示例：${sample}。可在 lib/skill-sources.js 中补充路径。`);
}

/* ----------------------------- file listing --------------------------- */

function skipBlob(filePath) {
  const parts = filePath.split('/');
  if (parts.some((part) => SKIP_SEGMENTS.has(part))) return true;
  return SKIP_FILES.has(parts[parts.length - 1] || '');
}

function selectRootFiles(tree, skillMarkdown) {
  const topDirs = new Set(tree.filter((entry) => entry.path.includes('/')).map((entry) => entry.path.split('/')[0]));
  const referenced = new Set();
  const exact = new Set();
  for (const match of String(skillMarkdown || '').matchAll(/(?:\.\/)?([A-Za-z0-9_.-]+\/[A-Za-z0-9_./-]+)/g)) {
    const value = match[1].replace(/[).,;:]+$/, '');
    const first = value.split('/')[0];
    if (topDirs.has(first)) referenced.add(first);
    exact.add(value);
  }
  for (const dir of ROOT_SUPPORT_DIRS) {
    if (topDirs.has(dir)) referenced.add(dir);
  }
  const files = tree.filter((entry) => {
    if (skipBlob(entry.path)) return false;
    if (entry.path === 'SKILL.md' || entry.path === 'README.md') return true;
    if (exact.has(entry.path)) return true;
    return referenced.has(entry.path.split('/')[0]);
  });
  if (!files.length) return [];
  return files.sort((a, b) => {
    if (a.path === 'SKILL.md') return -1;
    if (b.path === 'SKILL.md') return 1;
    return a.path.localeCompare(b.path);
  });
}

function selectDirFiles(tree, dir) {
  const prefix = `${dir}/`;
  return tree
    .filter((entry) => entry.path.startsWith(prefix) && !skipBlob(entry.path))
    .sort((a, b) => a.path.localeCompare(b.path));
}

/* ------------------------------- download ----------------------------- */

function rawUrl(repo, filePath) {
  const encoded = filePath.split('/').map((part) => encodeURIComponent(part)).join('/');
  return `https://raw.githubusercontent.com/${repo}/HEAD/${encoded}`;
}

async function downloadSkillBlob(repo, blob, depth = 0) {
  const buffer = await requestBuffer(rawUrl(repo, blob.path), {
    headers: { accept: '*/*' },
    timeout: 90000
  });
  // Git 仓库里的符号链接在 raw 下载中会得到“目标相对路径”文本，需要跟随一次。
  if (blob.mode !== '120000' || depth >= 3) return buffer;
  const target = buffer.toString('utf8').trim();
  if (!target || target.startsWith('/') || /^[a-z][a-z0-9+.-]*:/i.test(target)) return buffer;
  const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(blob.path), target));
  if (resolved.startsWith('..')) return buffer;
  return downloadSkillBlob(repo, { path: resolved, mode: '' }, depth + 1);
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let index = 0;
  let failure = null;
  async function run() {
    while (index < items.length && !failure) {
      const current = index;
      index += 1;
      try {
        results[current] = await worker(items[current], current);
      } catch (err) {
        failure = err;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  if (failure) throw failure;
  return results;
}

function skillFolderName(item) {
  const value = String(item.id || 'skill').replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '');
  return value || 'skill';
}

function skillDirFor(item) {
  return path.join(SKILLS_DIR, skillFolderName(item));
}

function markerFile(item) {
  return path.join(skillDirFor(item), MARKER);
}

function skillVersion(text) {
  const head = String(text || '').slice(0, 4000);
  const match = head.match(/^\s*version:\s*["']?([^"'\s]+)/mi);
  return match ? match[1] : '';
}

export function skillInstallStatus(item) {
  const dir = skillDirFor(item);
  const installed = fs.existsSync(path.join(dir, 'SKILL.md'));
  const marker = readJson(markerFile(item)) || {};
  const source = githubSourceFor(item);
  return {
    installed,
    dir,
    folder: skillFolderName(item),
    repo: marker.repo || source?.repo || '',
    path: marker.path ?? source?.path ?? '',
    sourceUrl: marker.sourceUrl || source?.sourceUrl || '',
    version: marker.version || '',
    files: Number(marker.files || 0),
    bytes: Number(marker.bytes || 0),
    installedAt: marker.installedAt || ''
  };
}

export function removeSkill(item) {
  const dir = skillDirFor(item);
  fs.rmSync(dir, { recursive: true, force: true });
  return skillInstallStatus(item);
}

function replaceDirectory(staging, target) {
  const backup = `${target}.old-${Date.now().toString(36)}`;
  let moved = false;
  try {
    if (fs.existsSync(target)) {
      fs.renameSync(target, backup);
      moved = true;
    }
    fs.renameSync(staging, target);
    if (moved) fs.rmSync(backup, { recursive: true, force: true });
  } catch (err) {
    if (moved && !fs.existsSync(target) && fs.existsSync(backup)) {
      try { fs.renameSync(backup, target); } catch { /* best effort */ }
    }
    throw err;
  }
}

export async function installSkill(item, { force = false } = {}) {
  const key = skillFolderName(item);
  if (inflight.has(key)) return inflight.get(key);
  const task = installSkillInternal(item, { force }).finally(() => inflight.delete(key));
  inflight.set(key, task);
  return task;
}

async function installSkillInternal(item, { force = false } = {}) {
  const source = githubSourceFor(item);
  if (!source) throw new Error(`技能「${item.name}」没有配置 GitHub 来源，使用内置方法。`);
  const current = skillInstallStatus(item);
  if (current.installed && !force) return current;

  const tree = await loadRepoTree(source.repo);
  const resolved = resolveSkillDir(item, tree, source);
  let blobs;
  let markdown = '';
  if (resolved.root) {
    markdown = (await requestBuffer(rawUrl(source.repo, 'SKILL.md'))).toString('utf8');
    blobs = selectRootFiles(tree, markdown);
  } else {
    blobs = selectDirFiles(tree, resolved.dir);
  }
  if (!blobs.length) throw new Error(`技能目录为空：${source.repo}/${resolved.dir || '.'}`);
  if (!blobs.some((entry) => normalizeDir(entry.path) === 'skill.md')) {
    blobs.unshift({ path: resolved.root ? 'SKILL.md' : `${resolved.dir}/SKILL.md`, size: 0 });
  }
  if (blobs.length > MAX_FILES) {
    throw new Error(`技能包含 ${blobs.length} 个文件，超过 ${MAX_FILES} 个上限。`);
  }
  const declaredBytes = blobs.reduce((sum, entry) => sum + Number(entry.size || 0), 0);
  if (declaredBytes > MAX_TOTAL_BYTES) {
    throw new Error(`技能总大小 ${formatBytes(declaredBytes)}，超过 ${formatBytes(MAX_TOTAL_BYTES)} 上限。`);
  }

  const staging = path.join(SKILLS_DIR, `.staging-${skillFolderName(item)}-${Date.now().toString(36)}`);
  fs.mkdirSync(staging, { recursive: true });
  try {
    let bytes = 0;
    let downloaded = 0;
    let skipped = 0;
    await mapLimit(blobs, DOWNLOAD_CONCURRENCY, async (blob) => {
      const relative = resolved.dir && blob.path.startsWith(`${resolved.dir}/`)
        ? blob.path.slice(resolved.dir.length + 1)
        : blob.path;
      const target = resolveWithin(staging, relative);
      let buffer;
      try {
        buffer = await downloadSkillBlob(source.repo, blob);
      } catch (err) {
        // 指向目录的 Git 符号链接在 raw 上是 404，树里也不会展开其内容；
        // 这类附属目录直接跳过，不影响 SKILL.md 和主附件。
        if (blob.mode === '120000' && /HTTP 404/.test(err.message)) {
          skipped += 1;
          return;
        }
        throw new Error(`下载 ${blob.path} 失败：${err.message}`);
      }
      if (buffer.length > MAX_FILE_BYTES) {
        throw new Error(`文件 ${blob.path} 大小 ${formatBytes(buffer.length)}，超过单文件上限。`);
      }
      bytes += buffer.length;
      if (bytes > MAX_TOTAL_BYTES) {
        throw new Error(`技能下载超过 ${formatBytes(MAX_TOTAL_BYTES)} 上限。`);
      }
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, buffer);
      downloaded += 1;
    });

    const mainFile = path.join(staging, 'SKILL.md');
    if (!fs.existsSync(mainFile)) {
      if (!markdown) markdown = (await requestBuffer(rawUrl(source.repo, resolved.root ? 'SKILL.md' : `${resolved.dir}/SKILL.md`))).toString('utf8');
      fs.writeFileSync(mainFile, markdown, 'utf8');
    }
    const version = skillVersion(fs.readFileSync(mainFile, 'utf8'));
    const installedAt = new Date().toISOString();
    const marker = {
      id: item.id,
      name: item.name,
      repo: source.repo,
      path: resolved.dir,
      ref: source.ref,
      sourceUrl: source.sourceUrl,
      version,
      files: downloaded,
      skipped,
      bytes,
      installedAt
    };
    fs.writeFileSync(path.join(staging, MARKER), JSON.stringify(marker, null, 2), 'utf8');
    replaceDirectory(staging, skillDirFor(item));
    return skillInstallStatus(item);
  } finally {
    try { fs.rmSync(staging, { recursive: true, force: true }); } catch { /* best effort */ }
  }
}

/* ------------------------------ file access --------------------------- */

function walkFiles(root, { limit = 400 } = {}) {
  const files = [];
  const queue = [{ dir: root, depth: 0 }];
  while (queue.length && files.length < limit) {
    const { dir, depth } = queue.shift();
    if (depth > 10) continue;
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (files.length >= limit) break;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (SKIP_SEGMENTS.has(entry.name)) continue;
        queue.push({ dir: abs, depth: depth + 1 });
      } else if (entry.isFile()) {
        if (entry.name === MARKER) continue;
        let size = 0;
        try { size = fs.statSync(abs).size; } catch { /* ignore */ }
        files.push({ path: path.relative(root, abs).replace(/\\/g, '/'), size });
      }
    }
  }
  return files;
}

export function listSkillFiles(item, { limit = 200 } = {}) {
  const status = skillInstallStatus(item);
  if (!status.installed) return [];
  return walkFiles(status.dir, { limit });
}

export function readSkillMarkdown(item, { max = 48000 } = {}) {
  const status = skillInstallStatus(item);
  if (!status.installed) throw new Error('技能尚未下载。');
  const text = fs.readFileSync(path.join(status.dir, 'SKILL.md'), 'utf8');
  return { text: truncate(text, max), truncated: text.length > max, bytes: Buffer.byteLength(text) };
}

export function readSkillFile(item, relativePath, { max = 300000 } = {}) {
  const status = skillInstallStatus(item);
  if (!status.installed) throw new Error('技能尚未下载，请先调用 use_skill 加载。');
  const clean = String(relativePath || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!clean) throw new Error('缺少文件路径。');
  let target = resolveWithin(status.dir, clean);
  if (!fs.existsSync(target)) {
    const wanted = clean.toLowerCase();
    const found = walkFiles(status.dir, { limit: 2000 }).find((entry) => entry.path.toLowerCase() === wanted);
    if (!found) throw new Error(`技能目录中没有文件「${clean}」。`);
    target = resolveWithin(status.dir, found.path);
  }
  const stat = fs.statSync(target);
  if (stat.isDirectory()) {
    return walkFiles(target, { limit: 200 })
      .map((entry) => `${entry.path}  ${formatBytes(entry.size)}`)
      .join('\n');
  }
  if (stat.size > max) {
    return `文件 ${clean} 大小为 ${formatBytes(stat.size)}，超过单次读取上限；请按需截取或直接执行脚本。`;
  }
  const buffer = fs.readFileSync(target);
  if (buffer.includes(0)) return `文件 ${clean} 是二进制文件（${formatBytes(stat.size)}），无法按文本读取。`;
  return buffer.toString('utf8');
}
