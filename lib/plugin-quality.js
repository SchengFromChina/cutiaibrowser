import fs from 'node:fs';
import path from 'node:path';
import { CONVERSATIONS_DIR, DEFAULT_WORKSPACE_ROOT } from './paths.js';
import { authFields } from './plugin-catalog.js';
import { getSettings } from './store.js';

/*
 * 插件质量评分。
 *
 * 搜索排序不能只看关键词相关性：一个能稳定返回结构化数据的商用 API，
 * 通常比一个随时可能改版、限流的免费抓取接口更好用。这里用两层信息：
 *
 * 1. 能力来源的先验分：核心直连 / 商用 API / 官方网关 / 本地托管 / 免费接口。
 * 2. 本地真实调用记录：扫描 data/conversations 与 workspaces 里的历史，
 *    统计调用次数、成功率、耗时与最近使用时间，修正先验分。
 *
 * 结果是一个 0–100 的分数，供 search_plugins 与相关性加权排序使用。
 */

const USAGE_CACHE_MS = 30_000;
const MAX_WORKSPACE_DEPTH = 3;

const TIER_LABEL = {
  core: '核心直连',
  commercial: '商用 API',
  gateway: '官方网关',
  local: '本地托管',
  mcp: '外部 MCP',
  builtin: '内置接口',
  community: '开放接口',
  skill: '技能'
};

const CORE_TOOL_PLUGIN = {
  web_search: 'web-search',
  read_webpage: 'web-reader',
  files: 'files',
  run_command: 'code-interpreter'
};

let usageCache = {
  at: 0,
  signature: '',
  stats: new Map(),
  scanned: 0
};

function safeId(value) {
  return String(value || '').replace(/[^a-zA-Z0-9_]/g, '_');
}

function clamp(value, min = 1, max = 100) {
  return Math.min(max, Math.max(min, value));
}

function walkFiles(dir, depth, out, matcher) {
  if (depth > MAX_WORKSPACE_DEPTH) return;
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === '.venv') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (depth < MAX_WORKSPACE_DEPTH) walkFiles(full, depth + 1, out, matcher);
    } else if (matcher(entry.name)) {
      out.push(full);
    }
  }
}

function usageSourceFiles() {
  const files = [];
  try {
    for (const name of fs.readdirSync(CONVERSATIONS_DIR)) {
      if (name.endsWith('.json')) files.push(path.join(CONVERSATIONS_DIR, name));
    }
  } catch { /* 第一次启动时目录可能还不存在 */ }
  // 兼容把对话快照写进工作区的情况：扫描 .cuti.json 中的历史调用。
  const roots = new Set([DEFAULT_WORKSPACE_ROOT]);
  try {
    const root = getSettings().workspaceRoot;
    if (root) roots.add(root);
  } catch { /* 设置文件尚未就绪时只扫默认目录 */ }
  for (const root of roots) {
    walkFiles(root, 0, files, (name) => name === '.cuti.json');
  }
  return files;
}

function filesSignature(files) {
  let parts = [];
  for (const file of files) {
    try {
      const stat = fs.statSync(file);
      parts.push(`${path.basename(file)}:${stat.size}:${Math.round(stat.mtimeMs)}`);
    } catch { /* 文件可能在扫描期间被删除 */ }
  }
  return `${files.length}|${parts.sort().join('|')}`;
}

function messageToolCalls(message) {
  if (!message || message.role !== 'assistant') return [];
  return Array.isArray(message.toolCalls) ? message.toolCalls : [];
}

function pluginIdOfCall(call) {
  const name = String(call?.name || '');
  const args = call?.args && typeof call.args === 'object' ? call.args : {};
  if (name === 'call_plugin') return String(args.plugin_id || args.pluginId || '').trim();
  if (name === 'use_skill') return String(args.skill_id || args.skillId || '').trim();
  if (name === 'ppt_master') return 'ppt-master';
  if (name === 'officecli') return 'officecli';
  if (CORE_TOOL_PLUGIN[name]) return CORE_TOOL_PLUGIN[name];
  if (name.startsWith('mcp__')) {
    const rest = name.slice(5);
    const split = rest.indexOf('__');
    if (split > 0) return `mcp:${rest.slice(0, split)}`;
  }
  return '';
}

function recordCall(stats, pluginId, call) {
  if (!pluginId) return;
  const entry = stats.get(pluginId) || {
    calls: 0,
    ok: 0,
    fail: 0,
    stopped: 0,
    totalMs: 0,
    timed: 0,
    lastUsed: '',
    lastUsedAt: 0
  };
  entry.calls += 1;
  const status = String(call?.status || '').toLowerCase();
  const result = String(call?.result ?? '');
  const failed = status === 'error' || /^工具「.+」执行失败/.test(result);
  if (status === 'stopped') entry.stopped += 1;
  else if (failed) entry.fail += 1;
  else entry.ok += 1;
  const duration = Number(call?.duration);
  if (Number.isFinite(duration) && duration >= 0) {
    entry.totalMs += duration;
    entry.timed += 1;
  }
  const ts = String(call?.ts || '');
  const at = Date.parse(ts) || 0;
  if (at > entry.lastUsedAt) {
    entry.lastUsedAt = at;
    entry.lastUsed = ts;
  }
  stats.set(pluginId, entry);
}

function collectMessagesFromFile(file) {
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return [];
  }
  if (Array.isArray(data?.messages)) return data.messages;
  if (Array.isArray(data?.conversation?.messages)) return data.conversation.messages;
  return [];
}

/**
 * 汇总本地历史里的插件调用记录。结果会缓存 30 秒，并在文件变化时立即失效。
 */
export function getPluginUsage() {
  const files = usageSourceFiles();
  const signature = filesSignature(files);
  const fresh = Date.now() - usageCache.at < USAGE_CACHE_MS;
  if (fresh && signature === usageCache.signature) return usageCache.stats;

  const stats = new Map();
  for (const file of files) {
    for (const message of collectMessagesFromFile(file)) {
      for (const call of messageToolCalls(message)) {
        recordCall(stats, pluginIdOfCall(call), call);
      }
    }
  }
  usageCache = { at: Date.now(), signature, stats, scanned: files.length };
  return stats;
}

function statFor(item, stats) {
  if (!item) return null;
  const candidates = [item.id];
  if (item.kind === 'mcp' && item.serverId) {
    candidates.push(`mcp:${item.serverId}`, `mcp:${safeId(item.serverId)}`);
  }
  for (const key of candidates) {
    const entry = stats.get(key);
    if (entry) return entry;
  }
  return null;
}

function baseQuality(item) {
  if (item.type === 'skill') {
    const stars = Number(item.stars) || 0;
    let base = 58;
    if (stars >= 100000) base += 24;
    else if (stars >= 20000) base += 20;
    else if (stars >= 5000) base += 15;
    else if (stars >= 1000) base += 10;
    else if (stars >= 200) base += 5;
    else if (stars > 0) base += 2;
    if (String(item.prompt || '').length > 6000) base += 2;
    return { base: clamp(base), tier: 'skill' };
  }

  const required = authFields(item).filter((field) => !field.optional);
  const commercial = required.length > 0;
  let base;
  let tier;
  if (item.kind === 'core') {
    base = 86;
    tier = 'core';
  } else if (item.kind === 'local') {
    base = 80;
    tier = 'local';
  } else if (item.kind === 'mcp') {
    base = item.serverId ? 70 : 60;
    tier = 'mcp';
  } else if (commercial) {
    base = 84;
    tier = 'commercial';
  } else if (item.gateway) {
    base = 80;
    tier = 'gateway';
  } else if (item.source === '内置') {
    base = 68;
    tier = 'builtin';
  } else {
    base = 56;
    tier = 'community';
  }
  if (commercial && item.gateway) base += 2;
  if (item.docsUrl && /\.gov(\.cn)?\//i.test(String(item.docsUrl))) base += 2;
  return { base: clamp(base), tier };
}

function usageScore(entry) {
  const calls = entry.calls;
  if (!calls) return null;
  const success = (entry.ok + entry.stopped * 0.4) / calls;
  const volume = Math.min(1, Math.log10(1 + calls) / Math.log10(31));
  const days = entry.lastUsedAt ? (Date.now() - entry.lastUsedAt) / 86400000 : 999;
  const recency = days <= 3 ? 1 : days <= 14 ? 0.78 : days <= 45 ? 0.52 : 0.28;
  const avgMs = entry.timed ? entry.totalMs / entry.timed : 0;
  const speed = !avgMs
    ? 70
    : avgMs <= 1500
      ? 100
      : avgMs <= 5000
        ? 86
        : avgMs <= 15000
          ? 70
          : avgMs <= 40000
            ? 55
            : 38;
  return success * 60 + volume * 18 + recency * 12 + (speed / 100) * 10;
}

/**
 * 单个插件的质量分与可读说明。
 * @returns {{score:number, tier:string, tierLabel:string, usage:object|null, successRate:number|null, avgMs:number|null}}
 */
export function pluginQuality(item, stats = getPluginUsage()) {
  const base = baseQuality(item);
  const entry = statFor(item, stats);
  const observed = entry ? usageScore(entry) : null;
  const score = Math.round(clamp(observed === null ? base.base : base.base * 0.66 + observed * 0.34));
  const successRate = entry?.calls ? Math.round((entry.ok / entry.calls) * 100) : null;
  return {
    score,
    tier: base.tier,
    tierLabel: TIER_LABEL[base.tier] || '插件',
    base: base.base,
    usage: entry || null,
    successRate,
    avgMs: entry?.timed ? Math.round(entry.totalMs / entry.timed) : null
  };
}

export function qualitySummary(quality) {
  if (!quality) return '';
  const parts = [quality.tierLabel];
  if (quality.usage?.calls) {
    const calls = quality.usage.calls;
    parts.push(`历史 ${calls} 次调用`);
    if (quality.successRate !== null) parts.push(`成功率 ${quality.successRate}%`);
    if (quality.avgMs !== null) {
      parts.push(quality.avgMs < 1000
        ? `平均 ${Math.max(1, Math.round(quality.avgMs))} ms`
        : `平均 ${(quality.avgMs / 1000).toFixed(1)} s`);
    }
  }
  return `质量 ${quality.score}/100（${parts.join('，')}）`;
}
