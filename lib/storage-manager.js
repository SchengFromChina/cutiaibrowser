import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import v8 from 'node:v8';
import {
  DATA_DIR, CONVERSATIONS_DIR, DECKS_DIR, RESEARCH_DIR, RUNS_DIR, TMP_DIR,
  SKILLS_DIR, STUDIO_DIR_NAME
} from './paths.js';
import { getSettings } from './store.js';

const CACHE_TTL = 20 * 1000;
let summaryCache = { at: 0, value: null };

function normalizeDays(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.min(3650, Math.round(n)) : 0;
}

async function readJson(file) {
  try {
    return JSON.parse(await fsp.readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

async function dirStats(dir, options = {}) {
  const { skip = new Set(), maxFiles = 500000 } = options;
  const result = { bytes: 0, files: 0, dirs: 0 };
  try {
    const rootStat = await fsp.lstat(dir);
    if (rootStat.isFile()) {
      result.bytes = rootStat.size;
      result.files = 1;
      return result;
    }
  } catch {
    return result;
  }
  let stack = [dir];
  while (stack.length) {
    const current = stack.pop();
    let entries;
    try {
      entries = await fsp.readdir(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (skip.has(entry.name)) continue;
      const full = path.join(current, entry.name);
      try {
        if (entry.isSymbolicLink()) continue;
        if (entry.isDirectory()) {
          result.dirs += 1;
          stack.push(full);
        } else if (entry.isFile()) {
          const stat = await fsp.lstat(full);
          result.bytes += stat.size;
          result.files += 1;
          if (result.files >= maxFiles) return result;
        }
      } catch { /* ignore */ }
    }
  }
  return result;
}

async function fileBytes(file) {
  try {
    const stat = await fsp.stat(file);
    return stat.isFile() ? stat.size : 0;
  } catch {
    return 0;
  }
}

async function conversationIndexIds() {
  const index = await readJson(path.join(DATA_DIR, 'conversations.json'));
  return new Set((Array.isArray(index?.items) ? index.items : []).map((item) => item.id).filter(Boolean));
}

function hasConversationIndex() {
  try { return fs.statSync(path.join(DATA_DIR, 'conversations.json')).isFile(); } catch { return false; }
}

async function workspaceDetails(workspaceRoot) {
  const activeIds = await conversationIndexIds();
  const details = {
    bytes: 0,
    files: 0,
    count: 0,
    orphanCount: 0,
    orphanBytes: 0,
    items: []
  };
  let entries = [];
  try {
    entries = await fsp.readdir(workspaceRoot, { withFileTypes: true });
  } catch {
    return details;
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name === STUDIO_DIR_NAME || entry.name.startsWith('.')) continue;
    const dir = path.join(workspaceRoot, entry.name);
    const meta = await readJson(path.join(dir, '.cuti.json'));
    if (!meta) continue;
    const stats = await dirStats(dir);
    const conversationId = String(meta.conversationId || '');
    const orphan = !conversationId || !activeIds.has(conversationId);
    details.count += 1;
    details.bytes += stats.bytes;
    details.files += stats.files;
    if (orphan) {
      details.orphanCount += 1;
      details.orphanBytes += stats.bytes;
    }
    if (details.items.length < 300) {
      details.items.push({
        conversationId,
        name: entry.name,
        title: String(meta.title || ''),
        bytes: stats.bytes,
        files: stats.files,
        orphan,
        updatedAt: meta.updatedAt || meta.createdAt || ''
      });
    }
  }
  details.items.sort((a, b) => b.bytes - a.bytes);
  return details;
}

async function deviceStorage() {
  try {
    const stat = typeof fsp.statfs === 'function' ? await fsp.statfs(DATA_DIR) : null;
    if (!stat) return null;
    const blockSize = Number(stat.bsize) || 0;
    const total = Number(stat.blocks) * blockSize;
    const free = Number(stat.bfree) * blockSize;
    return { totalBytes: total, freeBytes: free, usedBytes: Math.max(0, total - free) };
  } catch {
    return null;
  }
}

export async function storageSummary({ force = false } = {}) {
  const now = Date.now();
  if (!force && summaryCache.value && now - summaryCache.at < CACHE_TTL) return summaryCache.value;
  const settings = getSettings();
  const workspaceRoot = settings.workspaceRoot;

  const [conversationStats, conversationFile, workspaces, studioStats, deckStats, researchStats, skillsStats, toolsStats, runsStats, tempStats, device] = await Promise.all([
    dirStats(CONVERSATIONS_DIR),
    fileBytes(path.join(DATA_DIR, 'conversations.json')),
    workspaceDetails(workspaceRoot),
    dirStats(path.join(workspaceRoot, STUDIO_DIR_NAME)),
    dirStats(DECKS_DIR),
    dirStats(RESEARCH_DIR),
    dirStats(SKILLS_DIR),
    dirStats(path.join(DATA_DIR, 'tools')),
    dirStats(RUNS_DIR),
    dirStats(TMP_DIR),
    deviceStorage()
  ]);

  const historyBytes = conversationStats.bytes + conversationFile;
  const studioBytes = studioStats.bytes + deckStats.bytes + researchStats.bytes;
  const appBytes = historyBytes + workspaces.bytes + studioBytes + skillsStats.bytes + toolsStats.bytes + runsStats.bytes + tempStats.bytes;
  const value = {
    dataDir: DATA_DIR,
    workspaceRoot,
    totalBytes: appBytes,
    device,
    history: {
      bytes: historyBytes,
      conversations: (await conversationIndexIds()).size,
      files: conversationStats.files
    },
    workspaces: {
      bytes: workspaces.bytes,
      files: workspaces.files,
      count: workspaces.count,
      orphanCount: workspaces.orphanCount,
      orphanBytes: workspaces.orphanBytes,
      items: workspaces.items
    },
    studio: {
      bytes: studioBytes,
      files: studioStats.files + deckStats.files + researchStats.files
    },
    skills: { bytes: skillsStats.bytes, files: skillsStats.files },
    tools: { bytes: toolsStats.bytes, files: toolsStats.files },
    runs: { bytes: runsStats.bytes, files: runsStats.files },
    temp: { bytes: tempStats.bytes, files: tempStats.files },
    mobile: settings.mobile,
    scannedAt: new Date(now).toISOString()
  };
  summaryCache = { at: now, value };
  return value;
}

async function removeDirContents(dir) {
  let removed = { files: 0, bytes: 0, dirs: 0 };
  let entries = [];
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true });
  } catch {
    return removed;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    const stats = await dirStats(full);
    try {
      await fsp.rm(full, { recursive: true, force: true });
      removed.files += stats.files;
      removed.bytes += stats.bytes;
      removed.dirs += stats.dirs + 1;
    } catch { /* ignore */ }
  }
  return removed;
}

async function removeOldFiles(dir, days) {
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  let removed = { files: 0, bytes: 0 };
  const walk = async (current) => {
    let entries = [];
    try {
      entries = await fsp.readdir(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
        continue;
      }
      if (!entry.isFile()) continue;
      try {
        const stat = await fsp.lstat(full);
        if (stat.mtimeMs < cutoff) {
          await fsp.rm(full, { force: true });
          removed.files += 1;
          removed.bytes += stat.size;
        }
      } catch { /* ignore */ }
    }
  };
  await walk(dir);
  return removed;
}

export async function cleanCache() {
  const settings = getSettings();
  const workspaceRoot = settings.workspaceRoot;
  const activeIds = await conversationIndexIds();
  const hasIndex = hasConversationIndex();
  const removed = { workspaces: 0, files: 0, dirs: 0, bytes: 0, tempFiles: 0, tempBytes: 0 };

  // Without an index we cannot distinguish an orphan from a user workspace.
  // Only clean workspaces after conversations.json exists.
  let entries = [];
  if (hasIndex) {
    try {
      entries = await fsp.readdir(workspaceRoot, { withFileTypes: true });
    } catch { /* ignore */ }
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name === STUDIO_DIR_NAME || entry.name.startsWith('.')) continue;
    const dir = path.join(workspaceRoot, entry.name);
    const meta = await readJson(path.join(dir, '.cuti.json'));
    if (!meta) continue;
    const conversationId = String(meta.conversationId || '');
    if (conversationId && activeIds.has(conversationId)) continue;
    const stats = await dirStats(dir);
    try {
      await fsp.rm(dir, { recursive: true, force: true });
      removed.workspaces += 1;
      removed.files += stats.files;
      removed.dirs += stats.dirs;
      removed.bytes += stats.bytes;
    } catch { /* ignore */ }
  }

  if (hasIndex) {
    try {
      for (const file of await fsp.readdir(CONVERSATIONS_DIR)) {
        if (!file.endsWith('.json')) continue;
        const id = file.replace(/\.json$/i, '');
        if (activeIds.has(id)) continue;
        const full = path.join(CONVERSATIONS_DIR, file);
        const bytes = await fileBytes(full);
        await fsp.rm(full, { force: true });
        removed.files += 1;
        removed.bytes += bytes;
      }
    } catch { /* ignore */ }
  }

  const temp = await removeDirContents(TMP_DIR);
  removed.files += temp.files;
  removed.dirs += temp.dirs;
  removed.bytes += temp.bytes;
  removed.tempFiles += temp.files;
  removed.tempBytes += temp.bytes;

  summaryCache = { at: 0, value: null };
  return removed;
}

export async function cleanOldArtifacts(scope, days) {
  const settings = getSettings();
  const workspaceRoot = settings.workspaceRoot;
  const keepDays = normalizeDays(days);
  if (!keepDays) return { files: 0, bytes: 0, scope };
  let removed = { files: 0, bytes: 0, scope };
  if (scope === 'studio') {
    for (const dir of [
      path.join(workspaceRoot, STUDIO_DIR_NAME),
      DECKS_DIR,
      RESEARCH_DIR
    ]) {
      const result = await removeOldFiles(dir, keepDays);
      removed.files += result.files;
      removed.bytes += result.bytes;
    }
  } else if (scope === 'uploads') {
    let entries = [];
    try {
      entries = await fsp.readdir(workspaceRoot, { withFileTypes: true });
    } catch { /* ignore */ }
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      const uploads = path.join(workspaceRoot, entry.name, 'uploads');
      const result = await removeOldFiles(uploads, keepDays);
      removed.files += result.files;
      removed.bytes += result.bytes;
    }
  } else if (scope === 'runs') {
    const result = await removeOldFiles(RUNS_DIR, keepDays);
    removed.files += result.files;
    removed.bytes += result.bytes;
  }
  summaryCache = { at: 0, value: null };
  return removed;
}

/**
 * Applies the user's retention policy.  Conversations and current workspaces
 * are never removed automatically; only generated artifacts, uploads inside
 * workspaces, interrupted run checkpoints and orphan cache are eligible.
 */
export async function applyRetention() {
  const settings = getSettings();
  const mobile = settings.mobile || {};
  const retention = mobile.retention || {};
  const result = { freedBytes: 0, files: 0, scopes: [] };
  if (!retention.autoClean) return result;

  if (normalizeDays(retention.studioDays)) {
    const removed = await cleanOldArtifacts('studio', retention.studioDays);
    result.freedBytes += removed.bytes;
    result.files += removed.files;
    if (removed.files) result.scopes.push('studio');
  }
  if (normalizeDays(retention.workspaceDays)) {
    const removed = await cleanOldArtifacts('uploads', retention.workspaceDays);
    result.freedBytes += removed.bytes;
    result.files += removed.files;
    if (removed.files) result.scopes.push('uploads');
  }
  const cache = await cleanCache();
  result.freedBytes += cache.bytes;
  result.files += cache.files;
  if (cache.files || cache.workspaces) result.scopes.push('cache');
  return result;
}

export function clearStorageCache() {
  summaryCache = { at: 0, value: null };
}

export async function storageTrend() {
  const summary = await storageSummary({ force: true });
  const settings = getSettings();
  const maxTotal = Number(settings.mobile?.retention?.maxTotalMB) * 1024 * 1024;
  return {
    ...summary,
    overLimit: Boolean(maxTotal && summary.totalBytes > maxTotal),
    maxTotalBytes: maxTotal || 0
  };
}

export function systemMemory() {
  const usage = process.memoryUsage();
  let heap = null;
  try {
    heap = v8.getHeapStatistics();
  } catch { /* ignore */ }
  return {
    rss: usage.rss,
    heapTotal: usage.heapTotal,
    heapUsed: usage.heapUsed,
    external: usage.external,
    arrayBuffers: usage.arrayBuffers || 0,
    heapLimit: heap?.heap_size_limit || 0,
    totalSystemMem: (() => { try { return os.totalmem(); } catch { return 0; } })(),
    freeSystemMem: (() => { try { return os.freemem(); } catch { return 0; } })(),
    platform: process.platform,
    mobileRuntime: Boolean(process.versions?.mobile)
  };
}
