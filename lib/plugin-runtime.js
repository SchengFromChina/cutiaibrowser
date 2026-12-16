import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  CATALOG, mcpCatalogItem, sectionName, authFields,
  missingAuthFields, isConfigured, requiredAuthFields
} from './plugin-catalog.js';
import { getPluginsData } from './store.js';
import { RUNTIME } from './runtime.js';
import { getPluginUsage, pluginQuality, qualitySummary } from './plugin-quality.js';
import { truncate, stripHtml, resolveWithin, formatBytes } from './util.js';
import { generateImages } from './image.js';
import {
  officeCliStatus, pptMasterStatus, runOfficeCliTool, runPptMasterTool
} from './office-tools.js';
import { githubSourceFor } from './skill-sources.js';
import {
  skillInstallStatus, readSkillMarkdown, readSkillFile, listSkillFiles
} from './skill-store.js';

const UA = 'CutiAIBrowser/1.1.3 (local workspace; +https://github.com/)';
const MOBILE_BLOCKED_TOOLS = new Set(['officecli', 'ppt-master']);

function mobileBlocked(item) {
  return RUNTIME.embedded && (MOBILE_BLOCKED_TOOLS.has(item?.id) || item?.kind === 'mcp');
}
const STATUS_TEXT = { 1: '已废止', 2: '已修改', 3: '有效', 4: '尚未生效' };

const str = (description) => ({ type: 'string', description });
const num = (description) => ({ type: 'integer', description });

export const SEARCH_PLUGINS_TOOL = {
  type: 'function',
  function: {
    name: 'search_plugins',
    description: 'Search the local plugin library for ready-to-use tools and skills that match the task. For tool-dependent tasks (retrieval, data, APIs, legal, finance, research, office files), this is the first step before using non-core tools; for public web/current-events lookups, web_search may be used directly. Query tips: use 2–6 concrete keywords in the form "action + object + data type" (for example "A股 实时行情 市盈率", "公司 工商 股东 司法风险", "论文 DOI 引用"), not a full sentence and not words like "帮我找一下". Run 2–3 different-angle queries in parallel before falling back, and repeat with a different section or type if the first pass finds nothing. Results are ranked by relevance weighted with a 0–100 quality score: commercial/managed plugins and plugins with a good local success history rank higher. Only enabled, fully configured plugins are returned; the user is notified separately when a closer match still needs setup. Each tool result lists every parameter with required/optional, type, enum values, default, description and a ready-to-use call example; fill call_plugin arguments exactly as listed.',
    parameters: {
      type: 'object',
      properties: {
        query: str('2–6 concrete keywords describing the task, e.g. "A股 实时行情 市盈率", "巨潮 公告 年报", "PDF 表格 提取". Avoid full sentences and filler words.'),
        type: { type: 'string', enum: ['all', 'tool', 'skill'], description: 'Filter by plugin type. Keep all unless you already know whether you need a tool or a skill.' },
        section: str('Optional section id or name, for example basic, finance, legal, research, office, engineering, marketing, content, design.'),
        limit: num('Maximum results, default 8, max 20. Use 10–12 for the first broad pass.')
      },
      required: ['query']
    }
  }
};

export const USE_SKILL_TOOL = {
  type: 'function',
  function: {
    name: 'use_skill',
    description: 'Load a skill found with search_plugins from the local skill library. Skills are pre-installed under data/skills, so this tool reads the full local SKILL.md and lists its attachments without network access. Pass file to read one referenced attachment.',
    parameters: {
      type: 'object',
      properties: {
        skill_id: str('Skill id returned by search_plugins.'),
        name: str('Skill name, if the id is unknown.'),
        file: str('Optional file path inside the local skill folder, for example "references/routing.md" or "scripts/check.py". Omit to load SKILL.md.')
      }
    }
  }
};

export const CALL_PLUGIN_TOOL = {
  type: 'function',
  function: {
    name: 'call_plugin',
    description: 'Invoke a tool found with search_plugins. Core tools (web_search, read_webpage, files, run_command) are exposed directly and should be called directly. For every other tool, call search_plugins first, then call_plugin with the returned id and arguments. Use exactly the parameter names and enum values shown in the search result (field names are case-sensitive); do not invent or rename fields.',
    parameters: {
      type: 'object',
      properties: {
        plugin_id: str('Tool id returned by search_plugins, for example law-search or eastmoney-quote.'),
        arguments: {
          type: 'object',
          description: 'Arguments object that follows the parameter list returned by search_plugins: same field names, required ones present, enums taken from the allowed values, numbers as numbers.'
        }
      },
      required: ['plugin_id']
    }
  }
};

function nowId(prefix = '') {
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

function asLimit(value, def = 6, max = 20) {
  const n = Number(value);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(1, Math.round(n)));
}

function queryString(base, params) {
  const url = new URL(base);
  for (const [key, value] of Object.entries(params || {})) {
    if (value === undefined || value === null || value === '') continue;
    url.searchParams.set(key, String(value));
  }
  return url;
}

async function request(url, options = {}, timeout = 25000) {
  const headers = { 'user-agent': UA, ...(options.headers || {}) };
  const res = await fetch(url, { ...options, headers, signal: options.signal || AbortSignal.timeout(timeout) });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}${text ? `：${truncate(stripHtml(text), 360)}` : ''}`);
  return { res, text };
}

async function requestJson(url, options = {}, timeout = 25000) {
  const { res, text } = await request(url, options, timeout);
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`返回内容不是 JSON：${truncate(stripHtml(text), 260)}`);
  }
}

function weatherText(code) {
  const map = {
    0: '晴', 1: '大部晴朗', 2: '多云', 3: '阴', 45: '雾', 48: '雾凇',
    51: '小毛毛雨', 53: '毛毛雨', 55: '强毛毛雨', 56: '冻毛毛雨', 57: '强冻毛毛雨',
    61: '小雨', 63: '中雨', 65: '大雨', 66: '冻雨', 67: '强冻雨',
    71: '小雪', 73: '中雪', 75: '大雪', 77: '雪粒',
    80: '小阵雨', 81: '阵雨', 82: '强阵雨', 85: '小阵雪', 86: '强阵雪',
    95: '雷暴', 96: '雷暴伴小冰雹', 99: '雷暴伴强冰雹'
  };
  return map[Number(code)] || `天气代码 ${code}`;
}

function md5(value) {
  return crypto.createHash('md5').update(String(value), 'utf8').digest('hex');
}

const IFIND_TOKEN_CACHE = new Map();

async function ifindAccessToken(refreshToken) {
  const key = String(refreshToken || '');
  const cached = IFIND_TOKEN_CACHE.get(key);
  if (cached && cached.expires > Date.now()) return cached.token;
  const data = await requestJson('https://quantapi.51ifind.com/api/v1/get_access_token', {
    method: 'POST',
    headers: { 'content-type': 'application/json', refresh_token: key },
    body: '{}'
  });
  const token = data?.data?.access_token;
  if (!token) throw new Error(data?.errmsg || '获取 iFinD access_token 失败');
  IFIND_TOKEN_CACHE.set(key, { token, expires: Date.now() + 6 * 86400000 });
  return token;
}

function textValue(value) {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  return JSON.stringify(value, null, 2);
}

function cleanChineseTitle(value) {
  return stripHtml(value)
    .replace(/\s+/g, ' ')
    .replace(/(?<=[\u4e00-\u9fff])\s+(?=[\u4e00-\u9fff])/g, '')
    .trim();
}

function flattenTree(node, depth = 0, out = []) {
  if (!node) return out;
  if (node.title) out.push(`${'  '.repeat(depth)}${node.title}`);
  for (const child of node.children || []) flattenTree(child, depth + 1, out);
  return out;
}

function parseCsv(text, delimiter = ',') {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const source = String(text || '').replace(/^\uFEFF/, '');
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"' && source[i + 1] === '"') { cell += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === delimiter) {
      row.push(cell); cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && source[i + 1] === '\n') i += 1;
      row.push(cell); cell = '';
      if (row.some((item) => item !== '')) rows.push(row);
      row = [];
      if (rows.length >= 30000) break;
    } else {
      cell += ch;
    }
  }
  if (cell !== '' || row.length) { row.push(cell); if (row.some((item) => item !== '')) rows.push(row); }
  return rows;
}

function workspaceRelative(ctx, absolutePath) {
  return path.relative(ctx.workspaceDir, absolutePath).replace(/\\/g, '/');
}

function markdownFileLink(file) {
  const scope = file.scope || '_studio';
  return `/api/workspace-file?scope=${encodeURIComponent(scope)}&path=${encodeURIComponent(file.path)}`;
}

/* ------------------------- plugin discovery helpers ------------------------- */

function credentialsFor(data, id) {
  const all = data?.credentials && typeof data.credentials === 'object' ? data.credentials : {};
  return all[id] && typeof all[id] === 'object' ? all[id] : {};
}

function enabledFor(item, data, mcpServers = []) {
  if (item.kind === 'mcp' && item.serverId) {
    const server = mcpServers.find((entry) => entry.id === item.serverId);
    if (!server || server.enabled === false) return false;
    return data?.enabled?.[item.id] !== false;
  }
  return data?.enabled?.[item.id] !== false;
}

function isPresetInstalled(item, mcpServers = []) {
  if (item.kind !== 'mcp' || item.serverId) return false;
  return mcpServers.some((server) => server.presetId === item.id);
}

function installedPresetIds(mcpServers = []) {
  return new Set(mcpServers.map((server) => server.presetId).filter(Boolean));
}

export function pluginItems(data = getPluginsData(), mcpServers = []) {
  const custom = (data.customSkills || []).map((skill) => ({
    ...skill,
    type: 'skill',
    section: skill.section || 'office',
    category: skill.category || '自定义',
    auth: [],
    authOptional: true
  }));
  const mcpItems = (mcpServers || []).map((server) => mcpCatalogItem({
    ...server,
    name: CATALOG.find((entry) => entry.id === server.presetId)?.name || server.name
  }));
  const installed = installedPresetIds(mcpServers);
  return [...CATALOG, ...custom, ...mcpItems].filter((item) => !(item.kind === 'mcp' && !item.serverId && installed.has(item.id)));
}

export function allPluginItems(data = getPluginsData(), mcpServers = []) {
  return pluginItems(data, mcpServers);
}

function itemSearchText(item) {
  return [
    item.id, item.name, item.description, item.section, sectionName(item),
    item.category, item.kind, item.source, ...(item.tags || [])
  ].join(' ').toLowerCase();
}

// 插件搜索是关键词检索，不是聊天。过滤掉对话填充词，避免长句被拆成
// 十几个无意义 token，把真正的主体名词淹没。
const QUERY_STOPWORDS = new Set([
  '帮我', '帮忙', '请', '我想', '我要', '需要', '如何', '怎么', '怎样', '什么', '哪些',
  '一下', '一些', '相关', '关于', '进行', '使用', '调用', '工具', '插件', '查找', '查询',
  '搜索', '获取', '给出', '告诉', '可以', '能否', '是否', '有没有', '适合', '最好',
  '帮我找', '帮我查', '找一下', '查一下', '用一下', '相关的', '一个', '这个', '那个',
  'the', 'a', 'an', 'of', 'for', 'to', 'in', 'on', 'with', 'and', 'or', 'how', 'what',
  'which', 'please', 'help', 'find', 'search', 'look', 'need', 'want', 'using', 'use',
  'tool', 'tools', 'plugin', 'plugins', 'about', 'from', 'that', 'this',
  'open', 'source', 'alternative', 'app', 'apps', 'website', 'site', 'best', 'good',
  'like', 'make', 'can', 'does', 'my', 'me'
]);

// 整句里常见的对话前缀直接剔除，避免中文没有空格时整句变成一个无意义 token。
const QUERY_FILLERS = [
  '帮我找一下', '帮我查一下', '帮我搜索一下', '帮我看看', '帮我找', '帮我查', '请帮我',
  '我想找', '我想要', '我需要', '能不能', '可不可以', '有没有', '找一下', '查一下',
  '看一下', '搜索一下', '一下'
];

function normalizeQueryText(value) {
  let text = String(value || '')
    .toLowerCase()
    .replace(/[，。！？、；：""''（）【】《》!?.,;:"'()\[\]{}<>|\\/_-]+/g, ' ');
  for (const phrase of QUERY_FILLERS) text = text.split(phrase).join(' ');
  return text.replace(/\s+/g, ' ').trim();
}

function buildQueryPlan(rawQuery) {
  const raw = normalizeQueryText(rawQuery);
  const tokens = [];
  const seen = new Set();
  const add = (value, weight) => {
    const token = String(value || '').trim();
    if (token.length < 2 || QUERY_STOPWORDS.has(token) || seen.has(token)) return;
    seen.add(token);
    tokens.push({ value: token, weight });
  };
  for (const word of raw.split(' ').filter(Boolean)) {
    if (QUERY_STOPWORDS.has(word)) continue;
    add(word, 1);
    // 中文长词没有空格分隔：只对纯中文片段补二元组，避免中英混合的噪声
    // 片段（例如乱码里的 yz）误命中英文单词。
    const runs = word.match(/[\u4e00-\u9fff]+/g) || [];
    for (const run of runs) {
      if (run !== word && run.length >= 2) add(run, 0.8);
      if (run.length >= 3) {
        for (let index = 0; index < run.length - 1; index += 1) {
          add(run.slice(index, index + 2), 0.5);
        }
      }
    }
  }
  return { raw, tokens };
}

function includesToken(text, token) {
  if (!text || !token) return false;
  // 两三个字母的英文关键词按完整词匹配，避免 AI 命中 email、PDF 命中 xpdf 之类噪声。
  if (/^[a-z0-9.+#]+$/.test(token) && token.length <= 3) {
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:[^a-z0-9]|$)`, 'i').test(text);
  }
  return text.includes(token);
}

function scoreItem(item, plan) {
  // 查询全是填充词时退化为“按质量浏览”，而不是返回空结果。
  if (!plan?.tokens?.length) return 1;
  const name = String(item.name || '').toLowerCase();
  const id = String(item.id || '').toLowerCase();
  const description = String(item.description || '').toLowerCase();
  const tags = (item.tags || []).join(' ').toLowerCase();
  const section = sectionName(item).toLowerCase();
  const haystack = itemSearchText(item);
  let score = 0;

  for (const { value: token, weight } of plan.tokens) {
    let hit = 0;
    // 同一个词在名称、描述、标签、板块里都出现，说明它确实是该插件的主题，
    // 比只在名称里偶然撞到一个词的插件更可信。
    if (includesToken(name, token)) hit += 15 * weight;
    if (includesToken(id, token)) hit += 10 * weight;
    if (includesToken(tags, token)) hit += 7 * weight;
    if (includesToken(description, token)) hit += 5 * weight;
    if (includesToken(section, token)) hit += 4 * weight;
    if (!hit && includesToken(haystack, token)) hit += 2 * weight;
    score += hit;
  }

  // 短查询整体命中时给额外奖励；长句不再整句匹配，交给上面的关键词与二元组。
  if (plan.raw && plan.raw.length <= 24) {
    if (includesToken(name, plan.raw)) score += 24;
    else if (includesToken(id, plan.raw)) score += 18;
    else if (includesToken(haystack, plan.raw)) score += 10;
  }
  return score;
}

// 搜索结果里的参数表必须让模型能“照着填”，所以除了名称与类型，还要给出
// 必填/可选、枚举、默认值和说明；数组与嵌套对象展开一层字段名。
const PARAM_SAMPLE_VALUES = new Map(Object.entries({
  query: '关键词', keyword: '关键词', searchstring: '主力资金流向',
  symbol: '600519', codes: '600519.SH,300033.SZ', code: '600519',
  url: 'https://example.com', path: 'data.csv',
  text: '要处理的文本', address: '北京市朝阳区', location: '北京',
  city: '北京', ip: '8.8.8.8', domain: 'example.com', word: 'example',
  doi: '10.1038/nature12373', id: 'ID', from: 'USD', to: 'CNY',
  timezone: 'Asia/Shanghai', seriesid: 'CPIAUCSL', package: 'react',
  com: 'sf', num: 'SF1234567890', indicators: 'open,high,low,latest',
  indicator: 'ths_total_shares_stock', startdate: '2024-01-01',
  enddate: '2024-12-31', start: '2024-01-01T09:00:00',
  end: '2024-01-01T10:00:00', filename: 'events.ics', title: '标题',
  description: '描述', tag: 'python', forms: '10-K,8-K', fn: 'GLOBAL_QUOTE',
  delimiter: ',', shell: 'pwsh', zones: ['Asia/Shanghai'],
  args: ['create', 'deck.pptx'],
  events: [{ title: '事件', start: '2024-01-01T09:00:00', end: '2024-01-01T10:00:00' }]
}));

const PARAM_SAMPLE_NUMBERS = new Map(Object.entries({
  limit: 8, count: 8, page: 1, days: 3, amount: 100, size: 320,
  timeout_sec: 180, max_chars: 60000, offset: 0, depth: 2, preview: 12000
}));

function sampleFromDescription(description) {
  const match = String(description || '').match(/例如[：:]?\s*[「『"']?([^」』"'，。；;、\s]+)/);
  return match ? match[1] : '';
}

function sampleValue(key, prop = {}, depth = 0) {
  if (Array.isArray(prop.examples) && prop.examples.length) return prop.examples[0];
  if (prop.default !== undefined) return prop.default;
  if (Array.isArray(prop.enum) && prop.enum.length) return prop.enum[0];
  const type = prop.type || (prop.properties ? 'object' : prop.items ? 'array' : '');
  // 说明里的「例如 …」通常就是最贴近真实用法的取值，优先于通用占位符。
  if (type === 'string') {
    const fromDescription = sampleFromDescription(prop.description);
    if (fromDescription) return fromDescription;
  }
  const lower = String(key || '').toLowerCase();
  if (PARAM_SAMPLE_VALUES.has(lower)) return PARAM_SAMPLE_VALUES.get(lower);
  if (lower === 'year') return new Date().getFullYear();
  if (PARAM_SAMPLE_NUMBERS.has(lower)) return PARAM_SAMPLE_NUMBERS.get(lower);
  if (depth >= 2) return {};
  if (prop.type === 'array') {
    const items = prop.items || {};
    if (Array.isArray(items.enum) && items.enum.length) return [items.enum[0]];
    if (items.type === 'object' || items.properties) return [sampleObject(items, depth + 1)];
    if (items.type === 'string') return ['示例'];
    return [];
  }
  if (prop.type === 'object' || prop.properties) return sampleObject(prop, depth + 1);
  if (prop.type === 'boolean') return false;
  if (prop.type === 'integer' || prop.type === 'number') return 1;
  return sampleFromDescription(prop.description) || '示例';
}

function sampleObject(schema = {}, depth = 0) {
  const props = schema.properties && typeof schema.properties === 'object' ? schema.properties : {};
  const required = new Set(Array.isArray(schema.required) ? schema.required : []);
  const keys = Object.keys(props);
  const chosen = keys.filter((key) => required.has(key));
  const list = (chosen.length ? chosen : keys).slice(0, 5);
  const out = {};
  for (const key of list) out[key] = sampleValue(key, props[key], depth);
  return out;
}

function paramTypeLabel(prop = {}) {
  const type = prop.type || (prop.properties ? 'object' : prop.items ? 'array' : 'value');
  if (type === 'array') {
    const items = prop.items || {};
    const itemType = items.type || (items.properties ? 'object' : 'value');
    return `array<${itemType}>`;
  }
  return type;
}

function formatDefaultValue(value) {
  return typeof value === 'string' ? JSON.stringify(value) : String(value);
}

function formatParameterLine(key, prop = {}, required = false) {
  const type = paramTypeLabel(prop);
  const notes = [];
  if (Array.isArray(prop.enum) && prop.enum.length) notes.push(`枚举 ${prop.enum.join('|')}`);
  if (prop.default !== undefined) notes.push(`默认 ${formatDefaultValue(prop.default)}`);
  const head = `    - ${key}（${required ? '必填' : '可选'}，${type}${notes.length ? `，${notes.join('，')}` : ''}）`;
  const description = truncate(String(prop.description || '').trim(), 160);
  let line = description ? `${head}：${description}` : head;
  const nested = prop.type === 'array' ? prop.items?.properties : prop.properties;
  if (nested && typeof nested === 'object') {
    const names = Object.keys(nested).slice(0, 8);
    if (names.length) line += `（每项字段：${names.join('、')}）`;
  }
  return line;
}

const PARAM_BLOCK_MAX_CHARS = 2600;

function formatParameters(item) {
  const schema = item.inputSchema || {};
  const props = schema.properties && typeof schema.properties === 'object' ? schema.properties : {};
  const required = new Set(Array.isArray(schema.required) ? schema.required : []);
  const entries = Object.entries(props);
  if (!entries.length) return ['    （无参数）'];
  const allLines = entries.map(([key, value]) => formatParameterLine(key, value, required.has(key)));
  const lines = [];
  let used = 0;
  for (const line of allLines) {
    if (used + line.length > PARAM_BLOCK_MAX_CHARS && lines.length) break;
    lines.push(line);
    used += line.length;
  }
  if (lines.length < allLines.length) {
    const omitted = entries.slice(lines.length).map(([key]) => key);
    lines.push(`    - …其余 ${omitted.length} 个参数（仅列名）：${omitted.join('、')}`);
  }
  return lines;
}

function buildExampleArgs(item) {
  const schema = item.inputSchema || {};
  const props = schema.properties && typeof schema.properties === 'object' ? schema.properties : {};
  const required = new Set(Array.isArray(schema.required) ? schema.required : []);
  const keys = Object.keys(props);
  const chosen = keys.filter((key) => required.has(key));
  // 没有必填参数时只取第一个，例如 weather-now 的 location、cninfo 的 keyword，
  // 避免生成一串看起来像真实业务数据的可选参数。带 action 选择器的工具再补一个
  // 主输入参数，例如 ifind-quant 的 action + codes。
  const list = (chosen.length ? chosen : keys.slice(0, 1)).slice(0, 6);
  if (!chosen.length && keys[0] === 'action') {
    const primary = keys.find((key) => ['codes', 'query', 'keyword', 'text', 'indicator'].includes(key));
    if (primary && !list.includes(primary)) list.push(primary);
  }
  const args = {};
  for (const key of list) args[key] = sampleValue(key, props[key]);
  return args;
}

function formatCallExample(item) {
  return `call_plugin(${JSON.stringify({ plugin_id: item.id, arguments: buildExampleArgs(item) })})`;
}

function formatItem(item, data, quality = null) {
  const section = sectionName(item);
  const qualityLine = quality ? `  ${qualitySummary(quality)}` : '';
  if (item.type === 'skill') {
    const github = githubSourceFor(item);
    const status = skillInstallStatus(item);
    const sourceLine = status.installed
      ? `  完整技能：本地已安装（${status.files || '—'} 个文件${status.version ? ` · v${status.version}` : ''}）`
      : github
        ? '  完整技能：本地未安装；先在插件页下载，或运行 npm run skills:install'
        : '  技能来源：项目内置方法（没有本地完整包）';
    return [
      `[技能] ${item.name}（${item.id}）· ${section}`,
      `  ${item.description || ''}`,
      qualityLine,
      sourceLine,
      `  加载：use_skill({"skill_id":"${item.id}"})`
    ].filter(Boolean).join('\n');
  }
  const enabled = enabledFor(item, data);
  const configured = isConfigured(item, credentialsFor(data, item.id));
  const managedReady = item.id === 'officecli'
    ? officeCliStatus().installed
    : item.id === 'ppt-master'
      ? pptMasterStatus().installed && pptMasterStatus().depsInstalled
      : true;
  const status = !enabled
    ? '已停用'
    : item.kind === 'mcp' && !item.serverId
      ? '待添加'
      : !configured
        ? '未配置（需要用户在插件页填写密钥）'
        : !managedReady
          ? '首次调用自动安装'
          : '可用';
  const lines = [
    `[工具] ${item.name}（${item.id}）· ${section} · ${status}`,
    `  ${item.description || ''}`,
    qualityLine
  ].filter(Boolean);
  if (item.kind === 'core') {
    lines.push(`  核心工具：直接调用 ${item.core === 'files' ? '文件工具' : item.core}，不需要 call_plugin。`);
  } else if (item.kind === 'mcp' && item.serverId) {
    lines.push('  已连接的外部工具服务：其工具已以 mcp__ 前缀直接暴露。若未看到，请在插件页测试连接。');
  } else if (item.kind === 'mcp') {
    lines.push('  尚未添加：请用户在插件页打开该卡片并点击「添加并配置」。');
  } else {
    lines.push('  参数：');
    lines.push(...formatParameters(item));
    lines.push(`  调用示例：${formatCallExample(item)}`);
    if (item.id === 'officecli') {
      const status = officeCliStatus();
      lines.push(status.installed
        ? `  运行时：已安装 OfficeCLI ${status.version || ''}（${status.bin}）。`
        : '  运行时：尚未安装；第一次 action=run 会自动下载官方单文件二进制，无需系统 PATH。');
    }
    if (item.id === 'ppt-master') {
      const status = pptMasterStatus();
      lines.push(status.installed && status.depsInstalled
        ? `  运行时：已安装 ppt-master ${status.version || ''}（${status.skillDir}）。`
        : '  运行时：尚未完整安装；第一次 action=guide / run 会自动下载技能包并安装 Python 依赖。');
      lines.push('  先 action=guide 读取工作流；首次 action=run 也会自动载入 SKILL.md 并暂停执行，随后按 Mandatory Load Order 用 action=read 读取路线文档。');
    }
    if (!configured) {
      lines.push(`  需要配置：${missingAuthFields(item, credentialsFor(data, item.id)).map((field) => field.label).join('、')}`);
    }
  }
  return lines.join('\n');
}

function isReadyForSearch(item, data) {
  if (!item) return false;
  if (item.kind === 'mcp') return Boolean(item.serverId);
  return isConfigured(item, credentialsFor(data, item.id));
}

function suggestionOf(item) {
  if (!item) return null;
  return {
    id: item.id,
    name: item.name,
    type: item.type,
    kind: item.kind,
    requiresKey: requiredAuthFields(item).length > 0,
    fields: requiredAuthFields(item).map((field) => field.label)
  };
}

// 相关性是主排序依据，质量分作为稳定修正项：既能压过同分噪声，
// 又不会让一个高质量但仅沾边的插件挤掉真正匹配的结果。
const SEARCH_RELEVANCE_WEIGHT = 1;
const SEARCH_QUALITY_WEIGHT = 0.3;

export function searchPluginLibrary({ query = '', type = 'all', section = '', limit = 8 } = {}, data = getPluginsData(), mcpServers = [], { onSuggest = null } = {}) {
  const items = pluginItems(data, mcpServers)
    .filter((item) => enabledFor(item, data, mcpServers))
    .filter((item) => !mobileBlocked(item));
  const ready = items.filter((item) => isReadyForSearch(item, data));
  const plan = buildQueryPlan(query);
  const usage = getPluginUsage();
  const sectionQuery = String(section || '').toLowerCase();
  const filtered = items.filter((item) => {
    if (type && type !== 'all' && item.type !== type) return false;
    if (sectionQuery) {
      const hay = `${item.section} ${sectionName(item)}`.toLowerCase();
      if (!hay.includes(sectionQuery)) return false;
    }
    return true;
  });
  const ranked = filtered
    .map((item) => {
      const relevance = scoreItem(item, plan);
      const quality = pluginQuality(item, usage);
      return {
        item,
        relevance,
        quality,
        score: relevance * SEARCH_RELEVANCE_WEIGHT + quality.score * SEARCH_QUALITY_WEIGHT
      };
    })
    .filter((entry) => !plan.raw || entry.relevance > 0)
    .sort((a, b) => b.score - a.score
      || b.relevance - a.relevance
      || (a.item.type === b.item.type ? 0 : a.item.type === 'tool' ? -1 : 1));
  const top = ranked[0]?.item || null;
  const suggested = top && !isReadyForSearch(top, data) ? top : null;
  if (suggested && typeof onSuggest === 'function') {
    try { onSuggest(suggestionOf(suggested)); } catch { /* suggestion is best-effort */ }
  }
  const visible = ranked
    .filter(({ item }) => isReadyForSearch(item, data))
    .slice(0, asLimit(limit, 8, 20));
  if (!visible.length) {
    if (suggested) {
      const what = suggested.kind === 'mcp' && !suggested.serverId ? '添加' : '配置';
      return `没有找到可直接使用的匹配插件。最匹配的「${suggested.name}」需要先${what}，已提示用户在插件页处理；在完成之前请使用其他已配置工具，或直接基于已有信息回答，不要编造该工具的结果。`;
    }
    return `没有找到与「${query || '全部'}」匹配的已启用插件。把查询改成 2–6 个具体关键词（动作 + 对象 + 数据类型，例如「巨潮 公告 年报」「论文 DOI 引用」），或用同义词/英文再试一次；仍没有结果时再告诉用户在插件页启用/添加对应能力。核心工具（web_search、read_webpage、文件、run_command）可直接使用。`;
  }
  const suggestNote = suggested
    ? `注意：「${suggested.name}」与任务更匹配但尚未配置，已提示用户在插件页处理；下面只列出可直接使用的能力。\n`
    : '';
  return [
    `找到 ${visible.length} 个可直接使用的匹配插件（按相关性与质量加权排序，共 ${ready.length} 个可用能力）：`,
    suggestNote,
    '',
    ...visible.map(({ item, quality }) => formatItem(item, data, quality)),
    '',
    '结果只包含已启用且已配置好的插件。质量分综合能力来源（商用/官方/内置优先）与本地历史调用成功率。技能用 use_skill 读取本地 data/skills 中的完整 SKILL.md 与附件；工具用 call_plugin 调用。若这里没有合适能力，再考虑联网搜索。'
  ].join('\n');
}

export async function loadSkill({ skill_id: skillId = '', name = '', file = '' } = {}, data = getPluginsData(), mcpServers = []) {
  const items = pluginItems(data, mcpServers);
  const query = String(skillId || name || '').trim().toLowerCase();
  if (!query) return '缺少 skill_id 或 name。请先调用 search_plugins 搜索技能。';
  let item = items.find((entry) => entry.type === 'skill' && entry.id.toLowerCase() === query);
  if (!item) item = items.find((entry) => entry.type === 'skill' && (entry.name || '').toLowerCase() === query);
  if (!item) item = items.find((entry) => entry.type === 'skill' && (entry.name || '').toLowerCase().includes(query));
  if (!item) return `没有找到技能「${skillId || name}」。请先调用 search_plugins({"query":"...","type":"skill"})。`;
  if (!enabledFor(item, data, mcpServers)) return `技能「${item.name}」已停用，请用户在插件页启用。`;

  const github = githubSourceFor(item);
  const status = skillInstallStatus(item);
  const installHint = github
    ? `完整技能尚未安装到本地。请运行 npm run skills:install，或在插件页打开「${item.name}」点击「下载到本地」。`
    : '';

  if (file) {
    if (!status.installed) {
      return [`本地技能目录中没有「${item.name}」：${status.dir}`, installHint].filter(Boolean).join('\n');
    }
    try {
      const content = readSkillFile(item, file);
      return [
        `# 技能文件：${item.name} / ${file}`,
        `本地技能目录：${status.dir}`,
        '',
        content
      ].join('\n');
    } catch (err) {
      return `读取本地技能文件失败：${err.message}`;
    }
  }

  const header = [
    `# 技能：${item.name}`,
    github ? `来源：${github.repo}${github.path ? ` / ${github.path}` : ''}${item.stars ? `（${item.stars} stars）` : ''}` : (item.source ? `来源：${item.source}` : ''),
    item.description ? `用途：${item.description}` : ''
  ].filter(Boolean);

  if (status.installed) {
    try {
      const doc = readSkillMarkdown(item);
      const files = listSkillFiles(item, { limit: 160 });
      const lines = [
        ...header,
        `完整技能：读取本地目录${status.version ? ` · v${status.version}` : ''}`,
        `本地技能目录：${status.dir}`,
        `附件（${files.length}${files.length >= 160 ? '+' : ''} 个）：`
      ];
      const shown = files.slice(0, 60);
      for (const entry of shown) {
        lines.push(`- ${entry.path}${entry.size ? `  ${formatBytes(entry.size)}` : ''}`);
      }
      if (files.length > shown.length) lines.push(`- …其余 ${files.length - shown.length} 个文件未展开`);
      lines.push('');
      lines.push(`读取附件：use_skill({"skill_id":"${item.id}","file":"references/xxx.md"})。`);
      lines.push('需要执行技能脚本时用 run_command，并把上面的本地技能目录作为绝对路径或工作目录。');
      lines.push('');
      lines.push('----- SKILL.md -----');
      lines.push(doc.text);
      if (doc.truncated) {
        lines.push(`\n> SKILL.md 较长，上面只显示前 ${doc.text.length} 个字符（完整 ${formatBytes(doc.bytes)}）。需要剩余内容时用 use_skill 的 file 参数读取 SKILL.md 后分段定位。`);
      }
      lines.push('');
      lines.push('请实际遵循 SKILL.md 与所引用附件中的步骤，不要只复述技能内容。');
      return lines.join('\n');
    } catch (err) {
      return [
        ...header,
        `> 本地技能目录存在，但读取失败：${truncate(err.message, 500)}`,
        `> 目录：${status.dir}`
      ].join('\n');
    }
  }

  return [
    ...header,
    github
      ? `> ${installHint}`
      : '> 这个自定义技能没有本地完整包，使用下面的内置方法。',
    '> 当前可用的是项目内置精简方法，可直接执行：',
    '',
    item.prompt || item.description || '',
    '',
    '请实际遵循以上步骤，不要只复述技能内容。'
  ].filter((line) => line !== undefined).join('\n');
}

/* -------------------------------- handlers -------------------------------- */

const HANDLERS = {
  officecli: async (args, item, ctx) => runOfficeCliTool(args, ctx),

  'ppt-master': async (args, item, ctx) => runPptMasterTool(args, ctx),

  'wikipedia-search': async (args) => {
    const language = String(args.language || 'zh').replace(/[^a-z-]/gi, '') || 'zh';
    const base = `https://${language}.wikipedia.org/w/api.php`;
    const search = await requestJson(queryString(base, {
      action: 'query', list: 'search', srsearch: args.query, format: 'json', utf8: 1,
      srlimit: asLimit(args.limit, 5, 10)
    }), { headers: { 'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8' } });
    const hits = search?.query?.search || [];
    if (!hits.length) return `维基百科没有找到「${args.query}」。`;
    const first = hits[0];
    let extract = '';
    try {
      const detail = await requestJson(queryString(base, {
        action: 'query', prop: 'extracts', explaintext: 1, exintro: 1,
        titles: first.title, format: 'json', utf8: 1
      }));
      const pages = detail?.query?.pages || {};
      extract = Object.values(pages)[0]?.extract || '';
    } catch { /* search results are enough */ }
    return [
      `维基百科：${args.query}`,
      ...hits.map((hit, index) => `${index + 1}. ${stripHtml(hit.title)}\n   https://${language}.wikipedia.org/wiki/${encodeURIComponent(hit.title.replace(/\s+/g, '_'))}\n   ${truncate(stripHtml(hit.snippet || ''), 300)}`),
      extract ? `\n摘要（${first.title}）：\n${truncate(extract, 1800)}` : ''
    ].filter(Boolean).join('\n');
  },

  'weather-now': async (args) => {
    let latitude = Number(args.latitude);
    let longitude = Number(args.longitude);
    let place = args.location || '';
    if ((!Number.isFinite(latitude) || !Number.isFinite(longitude)) && place) {
      const geo = await requestJson(queryString('https://geocoding-api.open-meteo.com/v1/search', {
        name: place, count: 1, language: 'zh', format: 'json'
      }));
      const hit = geo?.results?.[0];
      if (!hit) return `没有找到地点「${place}」，请改用经纬度。`;
      latitude = hit.latitude;
      longitude = hit.longitude;
      place = `${hit.name}${hit.admin1 ? `，${hit.admin1}` : ''}${hit.country ? `，${hit.country}` : ''}`;
    }
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return '请提供 location 或 latitude/longitude。';
    const data = await requestJson(queryString('https://api.open-meteo.com/v1/forecast', {
      latitude, longitude,
      current: 'temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m',
      daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
      timezone: 'auto', forecast_days: 3
    }));
    const current = data.current || {};
    const daily = data.daily || {};
    const lines = [
      `天气：${place || `${latitude},${longitude}`}`,
      `当前：${weatherText(current.weather_code)}，${current.temperature_2m}°C（体感 ${current.apparent_temperature}°C），湿度 ${current.relative_humidity_2m}%，风速 ${current.wind_speed_10m} km/h`,
      '未来三天：'
    ];
    for (let i = 0; i < (daily.time || []).length; i += 1) {
      lines.push(`- ${daily.time[i]}：${weatherText(daily.weather_code?.[i])}，${daily.temperature_2m_min?.[i]}–${daily.temperature_2m_max?.[i]}°C，降水概率 ${daily.precipitation_probability_max?.[i] ?? '—'}%`);
    }
    lines.push('数据来源：Open-Meteo');
    return lines.join('\n');
  },

  'currency-rates': async (args) => {
    const from = String(args.from || 'USD').toUpperCase();
    const to = String(args.to || 'CNY').toUpperCase();
    const amount = Number(args.amount) || 1;
    const data = await requestJson(queryString('https://api.frankfurter.dev/v1/latest', { base: from, symbols: to }));
    const rate = data?.rates?.[to];
    if (!rate) return `没有找到 ${from} → ${to} 的汇率。`;
    return `${amount} ${from} = ${(amount * rate).toFixed(4)} ${to}\n汇率：1 ${from} = ${rate} ${to}\n日期：${data.date || '最新'}\n数据来源：Frankfurter（ECB）`;
  },

  'ip-geo': async (args) => {
    const ip = String(args.ip || '').trim();
    if (!ip) return '请提供 IP 或域名。';
    const data = await requestJson(queryString(`http://ip-api.com/json/${encodeURIComponent(ip)}`, { lang: 'zh-CN', fields: 'status,message,country,regionName,city,isp,org,as,timezone,query' }));
    if (data.status !== 'success') return `查询失败：${data.message || '未知错误'}`;
    return [
      `IP：${data.query}`,
      `国家/地区：${data.country || '—'} ${data.regionName || ''} ${data.city || ''}`,
      `运营商：${data.isp || '—'}${data.org ? ` / ${data.org}` : ''}`,
      `AS：${data.as || '—'}`,
      `时区：${data.timezone || '—'}`
    ].join('\n');
  },

  'holiday-cn': async (args) => {
    const year = Number(args.year) || new Date().getFullYear();
    const data = await requestJson(`https://timor.tech/api/holiday/year/${year}`);
    if (data.code !== 0) return `节假日接口返回错误：${data.msg || data.code}`;
    const rows = Object.entries(data.holiday || {}).map(([day, info]) => {
      const kind = info.holiday ? '放假' : '调休上班';
      return `- ${year}-${day}：${info.name || ''}（${kind}${info.wage ? `，${info.wage} 倍工资` : ''}）`;
    });
    return rows.length ? `中国 ${year} 年节假日与调休：\n${rows.join('\n')}` : `没有获取到 ${year} 年节假日数据。`;
  },

  'world-time': async (args) => {
    const zones = Array.isArray(args.zones) && args.zones.length ? args.zones : [args.timezone || 'Asia/Shanghai'];
    return zones.slice(0, 12).map((zone) => {
      try {
        const text = new Intl.DateTimeFormat('zh-CN', {
          timeZone: zone, dateStyle: 'full', timeStyle: 'long', hour12: false
        }).format(new Date());
        return `${zone}：${text}`;
      } catch {
        return `${zone}：无效的 IANA 时区`;
      }
    }).join('\n');
  },

  'qr-code': async (args, item, ctx) => {
    const text = String(args.text || '').trim();
    if (!text) return '请提供要编码的文本。';
    const size = Math.min(1000, Math.max(120, Number(args.size) || 320));
    const res = await fetch(queryString('https://api.qrserver.com/v1/create-qr-code/', { size: `${size}x${size}`, data: text }), {
      headers: { 'user-agent': UA },
      signal: AbortSignal.timeout(25000)
    });
    if (!res.ok) throw new Error(`二维码接口返回 HTTP ${res.status}`);
    const buffer = Buffer.from(await res.arrayBuffer());
    const dir = path.join(ctx.workspaceDir, 'images');
    fs.mkdirSync(dir, { recursive: true });
    const filename = `qr-${nowId()}.png`;
    const abs = path.join(dir, filename);
    fs.writeFileSync(abs, buffer);
    const rel = workspaceRelative(ctx, abs);
    return `二维码已生成：${rel}\n![二维码](${markdownFileLink({ path: rel, scope: ctx.conversationId })})`;
  },

  'csv-analyze': async (args, item, ctx) => {
    const rel = String(args.path || '').trim();
    if (!rel) return '请提供工作区内的 CSV 路径。';
    const abs = resolveWithin(ctx.workspaceDir, rel);
    if (!fs.existsSync(abs)) return `文件不存在：${rel}`;
    const raw = fs.readFileSync(abs, 'utf8');
    const rows = parseCsv(raw, String(args.delimiter || ','));
    if (!rows.length) return 'CSV 为空。';
    const headers = rows[0];
    const body = rows.slice(1);
    const lines = [`CSV：${rel}`, `行数：${body.length}，列数：${headers.length}`, '', '字段概览：'];
    for (let c = 0; c < headers.length; c += 1) {
      const values = body.map((row) => row[c] ?? '').filter((v) => String(v).trim() !== '');
      const numbers = values.map((v) => Number(String(v).replace(/,/g, ''))).filter((n) => Number.isFinite(n));
      const missing = body.length - values.length;
      const isNumeric = numbers.length >= Math.max(3, values.length * 0.7);
      if (isNumeric) {
        const min = Math.min(...numbers);
        const max = Math.max(...numbers);
        const mean = numbers.reduce((a, b) => a + b, 0) / numbers.length;
        lines.push(`- ${headers[c]}：数值 ${numbers.length} 个，缺失 ${missing}，min ${min.toFixed(2)} / mean ${mean.toFixed(2)} / max ${max.toFixed(2)}`);
      } else {
        const counts = new Map();
        for (const value of values) counts.set(value, (counts.get(value) || 0) + 1);
        const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([v, n]) => `${v}(${n})`).join('，');
        lines.push(`- ${headers[c]}：非空 ${values.length}，缺失 ${missing}，高频：${top || '—'}`);
      }
    }
    lines.push('', '前 5 行预览：', '```csv');
    lines.push([headers, ...body.slice(0, 5)].map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\n'));
    lines.push('```');
    return lines.join('\n');
  },

  'ics-create': async (args, item, ctx) => {
    const events = Array.isArray(args.events) ? args.events : [];
    if (!events.length) return '请提供 events 数组。';
    const stamp = (value) => {
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return '';
      return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
    };
    const escape = (value) => String(value || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//CutiAIBrowser//Plugin//CN', 'CALSCALE:GREGORIAN'];
    for (const event of events.slice(0, 100)) {
      const start = stamp(event.start);
      const end = stamp(event.end);
      if (!start || !end) continue;
      lines.push('BEGIN:VEVENT', `UID:${nowId('evt-')}@cutiai.local`, `DTSTAMP:${stamp(new Date())}`, `DTSTART:${start}`, `DTEND:${end}`);
      lines.push(`SUMMARY:${escape(event.title || '事件')}`);
      if (event.location) lines.push(`LOCATION:${escape(event.location)}`);
      if (event.description) lines.push(`DESCRIPTION:${escape(event.description)}`);
      lines.push('END:VEVENT');
    }
    lines.push('END:VCALENDAR');
    const filename = String(args.filename || 'events.ics').replace(/[<>:"/\\|?*]/g, '-');
    const abs = path.join(ctx.workspaceDir, filename);
    fs.writeFileSync(abs, lines.join('\r\n'), 'utf8');
    return `日历已生成：${workspaceRelative(ctx, abs)}（${events.length} 个事件）。可以继续用文件工具发送给用户。`;
  },

  'mymemory-translate': async (args) => {
    const from = String(args.from || 'zh-CN');
    const to = String(args.to || 'en');
    const data = await requestJson(queryString('https://api.mymemory.translated.net/get', { q: args.text, langpair: `${from}|${to}` }));
    const translated = data?.responseData?.translatedText;
    if (!translated) return '翻译接口没有返回结果。';
    return `原文（${from}）：${args.text}\n译文（${to}）：${translated}\n来源：MyMemory`;
  },

  'dictionary-en': async (args) => {
    const word = String(args.word || '').trim();
    const data = await requestJson(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`);
    if (!Array.isArray(data) || !data.length) return `没有找到单词「${word}」。`;
    const entry = data[0];
    const lines = [`${entry.word}${entry.phonetic ? ` ${entry.phonetic}` : ''}`];
    for (const meaning of (entry.meanings || []).slice(0, 4)) {
      lines.push(`\n${meaning.partOfSpeech}`);
      for (const def of (meaning.definitions || []).slice(0, 3)) {
        lines.push(`- ${def.definition}`);
        if (def.example) lines.push(`  例：${def.example}`);
      }
    }
    return lines.join('\n');
  },

  'books-search': async (args) => {
    const data = await requestJson(queryString('https://openlibrary.org/search.json', { q: args.query, limit: asLimit(args.limit, 6, 15) }));
    const docs = data?.docs || [];
    if (!docs.length) return `没有找到图书「${args.query}」。`;
    return [`图书检索：${args.query}`, ...docs.map((doc, index) => `${index + 1}. ${doc.title}${doc.first_publish_year ? `（${doc.first_publish_year}）` : ''}\n   作者：${(doc.author_name || []).slice(0, 3).join(', ') || '—'}\n   https://openlibrary.org${doc.key || ''}`)].join('\n');
  },

  'media-search': async (args) => {
    const data = await requestJson(queryString('https://api.tvmaze.com/search/shows', { q: args.query }));
    const items = (Array.isArray(data) ? data : []).slice(0, asLimit(args.limit, 6, 15));
    if (!items.length) return `没有找到剧集「${args.query}」。`;
    return [`影视检索：${args.query}`, ...items.map(({ show }, index) => {
      const summary = stripHtml(show.summary || '');
      return `${index + 1}. ${show.name}${show.premiered ? `（${show.premiered}）` : ''}\n   类型：${(show.genres || []).join(' / ') || '—'} · 评分：${show.rating?.average ?? '—'}\n   ${show.url || ''}\n   ${truncate(summary, 220)}`;
    })].join('\n');
  },

  'email-resend': async (args, item, ctx) => {
    const creds = ctx.credentials || {};
    const payload = {
      from: creds.from,
      to: String(args.to || '').split(',').map((value) => value.trim()).filter(Boolean),
      subject: args.subject,
      text: args.text || undefined,
      html: args.html || undefined
    };
    if (!payload.text && !payload.html) payload.text = '(无正文)';
    const data = await requestJson('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${creds.apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify(payload)
    });
    return `邮件已提交：${data.id || '(无 id)'}\n收件人：${payload.to.join(', ')}\n主题：${args.subject}`;
  },

  'notion-search': async (args, item, ctx) => {
    const data = await requestJson('https://api.notion.com/v1/search', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${ctx.credentials.token}`,
        'notion-version': '2022-06-28',
        'content-type': 'application/json'
      },
      body: JSON.stringify({ query: args.query, page_size: asLimit(args.limit, 8, 20) })
    });
    const results = data?.results || [];
    if (!results.length) return `Notion 中没有找到「${args.query}」。`;
    return [`Notion 检索：${args.query}`, ...results.map((result, index) => {
      const titleParts = result.title
        || Object.values(result.properties || {}).find((property) => property.type === 'title')?.title
        || [];
      const title = titleParts.map((part) => part.plain_text || '').join('') || result.id;
      return `${index + 1}. [${result.object}] ${title}\n   ${result.url || ''}`;
    })].join('\n');
  },

  'deepl-translate': async (args, item, ctx) => {
    const endpoint = ctx.credentials?.endpoint || 'https://api-free.deepl.com/v2/translate';
    const body = new URLSearchParams();
    body.set('text', args.text);
    body.set('target_lang', String(args.target || 'ZH').toUpperCase());
    if (args.source) body.set('source_lang', String(args.source).toUpperCase());
    const data = await requestJson(endpoint, {
      method: 'POST',
      headers: { authorization: `DeepL-Auth-Key ${ctx.credentials.apiKey}`, 'content-type': 'application/x-www-form-urlencoded' },
      body: body.toString()
    });
    const translated = (data?.translations || []).map((t) => t.text).join('\n');
    return `译文（${String(args.target || 'ZH').toUpperCase()}）：\n${translated}\n来源：DeepL`;
  },

  'baidu-translate': async (args, item, ctx) => {
    const appid = ctx.credentials.appid;
    const key = ctx.credentials.key;
    const salt = String(Date.now());
    const sign = md5(`${appid}${args.text}${salt}${key}`);
    const data = await requestJson(queryString('https://fanyi-api.baidu.com/api/trans/vip/translate', {
      q: args.text, from: args.from || 'auto', to: args.to, appid, salt, sign
    }));
    if (data.error_code) return `百度翻译错误 ${data.error_code}：${data.error_msg || ''}`;
    const translated = (data.trans_result || []).map((row) => row.dst).join('\n');
    return `译文（${args.to}）：\n${translated}\n来源：百度翻译`;
  },

  'amap-geocode': async (args, item, ctx) => {
    const data = await requestJson(queryString('https://restapi.amap.com/v3/geocode/geo', {
      key: ctx.credentials.key, address: args.address, city: args.city || ''
    }));
    const geocodes = data?.geocodes || [];
    if (!geocodes.length) return `高德没有找到地址「${args.address}」。`;
    return [`高德地理编码：${args.address}`, ...geocodes.slice(0, 5).map((geo, index) => `${index + 1}. ${geo.formatted_address}\n   经纬度：${geo.location}\n   省市区：${geo.province || ''} ${geo.city || ''} ${geo.district || ''}\n   行政区划：${geo.adcode || ''}`)].join('\n');
  },

  'qweather-now': async (args, item, ctx) => {
    const key = ctx.credentials.key;
    let location = String(args.location || '').trim();
    if (!/^\d+$/.test(location)) {
      const geo = await requestJson(queryString('https://geoapi.qweather.com/v2/city/lookup', { location, key, number: 1 }));
      const hit = geo?.location?.[0];
      if (!hit) return `和风天气没有找到城市「${location}」。`;
      location = hit.id;
    }
    const current = await requestJson(queryString('https://devapi.qweather.com/v7/weather/now', { location, key }));
    const now = current?.now || {};
    const lines = [
      `和风天气：${args.location || location}`,
      `实况：${now.text || '—'}，${now.temp || '—'}°C（体感 ${now.feelsLike || '—'}°C），${now.windDir || ''} ${now.windScale || ''} 级，湿度 ${now.humidity || '—'}%`
    ];
    if (Number(args.days) > 1) {
      const daily = await requestJson(queryString('https://devapi.qweather.com/v7/weather/3d', { location, key }));
      for (const day of (daily?.daily || []).slice(0, 3)) {
        lines.push(`- ${day.fxDate}：${day.textDay}，${day.tempMin}–${day.tempMax}°C`);
      }
    }
    return lines.join('\n');
  },

  'feishu-bot': async (args, item, ctx) => {
    const data = await requestJson(ctx.credentials.webhook, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ msg_type: 'text', content: { text: String(args.text || '') } })
    });
    return `飞书机器人响应：${textValue(data).slice(0, 800)}`;
  },

  'wecom-bot': async (args, item, ctx) => {
    const data = await requestJson(ctx.credentials.webhook, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ msgtype: 'text', text: { content: String(args.text || '') } })
    });
    return `企业微信机器人响应：${textValue(data).slice(0, 800)}`;
  },

  'eastmoney-quote': async (args) => {
    let quoteId = String(args.symbol || '').trim();
    if (!/^\d+\.\d+$/.test(quoteId)) {
      if (/^\d{5,6}$/.test(quoteId)) {
        quoteId = `${/^[569]/.test(quoteId) ? '1' : '0'}.${quoteId}`;
      } else {
        const suggest = await requestJson(queryString('https://searchapi.eastmoney.com/api/suggest/get', {
          input: quoteId, type: 14, token: 'D43BF722C8E33BDC906FB84D85E326E8', count: 5
        }), { headers: { referer: 'https://quote.eastmoney.com/' } });
        const hit = suggest?.QuotationCodeTable?.Data?.[0];
        if (!hit) return `东方财富没有找到「${args.symbol}」。`;
        quoteId = hit.QuoteID;
      }
    }
    const data = await requestJson(queryString('https://push2.eastmoney.com/api/qt/stock/get', {
      secid: quoteId,
      fields: 'f43,f44,f45,f46,f47,f48,f57,f58,f60,f116,f117,f162,f167,f169,f170'
    }), { headers: { referer: 'https://quote.eastmoney.com/' } });
    const quote = data?.data;
    if (!quote) return `没有获取到 ${args.symbol} 的行情。`;
    const scale = (value) => Number.isFinite(Number(value)) ? (Number(value) / 100).toFixed(2) : '—';
    return [
      `${quote.f58 || ''}（${quote.f57 || quoteId}）`,
      `现价：${scale(quote.f43)}　涨跌：${scale(quote.f169)}（${scale(quote.f170)}%）`,
      `今开：${scale(quote.f46)}　最高：${scale(quote.f44)}　最低：${scale(quote.f45)}`,
      `昨收：${scale(quote.f60)}　成交量：${quote.f47 ?? '—'} 手　成交额：${quote.f48 ?? '—'}`,
      `市盈率：${scale(quote.f162)}　市净率：${scale(quote.f167)}`,
      `总市值：${quote.f116 ?? '—'}　流通市值：${quote.f117 ?? '—'}`,
      '来源：东方财富公开行情接口'
    ].join('\n');
  },

  'ths-quote': async (args) => {
    const raw = String(args.symbol || '').trim();
    if (!raw) return '请提供 6 位股票代码或股票名称。';
    let code = (raw.match(/\d{6}/) || [])[0] || '';
    if (!code) {
      const suggest = await requestJson(queryString('https://searchapi.eastmoney.com/api/suggest/get', {
        input: raw, type: 14, token: 'D43BF722C8E33BDC906FB84D85E326E8', count: 5
      }), { headers: { referer: 'https://quote.eastmoney.com/' } });
      const hit = suggest?.QuotationCodeTable?.Data?.[0];
      code = String(hit?.Code || hit?.QuoteID || '').match(/\d{6}/)?.[0] || '';
    }
    if (!code) return `同花顺没有找到「${raw}」。`;
    const market = String(args.market || 'hs').replace(/[^a-z]/gi, '') || 'hs';
    const { text } = await request(`https://d.10jqka.com.cn/v6/realhead/${market}_${code}/defer/last.js`, {
      headers: { referer: `https://stockpage.10jqka.com.cn/${code}/` }
    });
    const match = text.match(/\((\{[\s\S]*\})\)\s*;?\s*$/);
    if (!match) return `同花顺行情返回格式异常：${truncate(stripHtml(text), 200)}`;
    let payload;
    try {
      payload = JSON.parse(match[1]);
    } catch {
      return '同花顺行情解析失败，请稍后重试。';
    }
    const items = payload?.items || {};
    const n = (key) => {
      const value = Number(items[key]);
      return Number.isFinite(value) ? value : null;
    };
    const fixed = (value, digits = 2) => (value === null ? '—' : value.toFixed(digits));
    const money = (value) => {
      if (value === null) return '—';
      if (Math.abs(value) >= 1e12) return `${(value / 1e12).toFixed(2)} 万亿`;
      if (Math.abs(value) >= 1e8) return `${(value / 1e8).toFixed(2)} 亿`;
      if (Math.abs(value) >= 1e4) return `${(value / 1e4).toFixed(2)} 万`;
      return value.toFixed(0);
    };
    const volume = n('13');
    return [
      `同花顺实时行情：${items.name || code}（${items['5'] || code}）`,
      `现价：${fixed(n('10'))}　涨跌：${fixed(n('264648'))}（${fixed(n('199112'))}%）`,
      `昨收：${fixed(n('6'))}　今开：${fixed(n('7'))}　最高：${fixed(n('8'))}　最低：${fixed(n('9'))}`,
      `均价：${fixed(n('30'))}　成交量：${volume === null ? '—' : `${(volume / 100 / 10000).toFixed(2)} 万手`}　成交额：${money(n('19'))}`,
      `换手率：${fixed(n('1968584'))}%　市盈率：${fixed(n('2034120'))}　市净率：${fixed(n('1149395'))}`,
      `总市值：${money(n('3475914'))}　流通市值：${money(n('3541450'))}`,
      `52 周区间：${fixed(n('70'))} – ${fixed(n('69'))}`,
      `状态：${items.stockStatus || '—'}　更新时间：${items.updateTime || items.time || '—'}`,
      '来源：同花顺公开行情接口'
    ].join('\n');
  },

  'ifind-quant': async (args, item, ctx) => {
    const refreshToken = String(ctx.credentials.refreshToken || '').trim();
    if (!refreshToken) return '同花顺 iFinD 需要 refresh_token，请先在插件页配置。';
    const action = ['realtime', 'history', 'basic', 'edb', 'smart'].includes(args.action) ? args.action : 'realtime';
    const codes = String(args.codes || '')
      .split(/[,，\s]+/).filter(Boolean)
      .map((code) => (/^\d{6}$/.test(code) ? `${code}.${/^[569]/.test(code) ? 'SH' : 'SZ'}` : code.toUpperCase()))
      .join(',');
    const headers = { 'content-type': 'application/json', access_token: await ifindAccessToken(refreshToken) };
    let endpoint = 'real_time_quotation';
    let payload = {};
    if (action === 'realtime') {
      if (!codes) return '请提供 codes，例如 600519.SH,300033.SZ。';
      payload = { codes, indicators: args.indicators || 'open,high,low,latest,changeRatio,volume,amount' };
    } else if (action === 'history') {
      if (!codes) return '请提供 codes，例如 600519.SH。';
      endpoint = 'cmd_history_quotation';
      payload = {
        codes,
        indicators: args.indicators || 'open,high,low,close',
        startdate: args.startDate || '',
        enddate: args.endDate || '',
        functionpara: { Fill: 'Blank' }
      };
    } else if (action === 'basic') {
      if (!codes || !args.indicator) return '基础数据需要 codes 与 indicator。';
      endpoint = 'basic_data_service';
      payload = {
        codes,
        indipara: [{
          indicator: String(args.indicator),
          indiparams: String(args.params || '').split(/[,，]/).map((value) => value.trim()).filter(Boolean)
        }]
      };
    } else if (action === 'edb') {
      endpoint = 'edb_service';
      payload = {
        indicators: String(args.indicators || args.indicator || ''),
        startdate: args.startDate || '',
        enddate: args.endDate || ''
      };
      if (!payload.indicators) return '宏观经济数据需要 indicators，例如 G009035746。';
    } else {
      endpoint = 'smart_stock_picking';
      payload = {
        searchstring: String(args.searchstring || args.query || ''),
        searchtype: args.searchtype || 'stock'
      };
      if (!payload.searchstring) return '智能选股需要 searchstring，例如「主力资金流向」。';
    }
    const data = await requestJson(`https://quantapi.51ifind.com/api/v1/${endpoint}`, {
      method: 'POST', headers, body: JSON.stringify(payload)
    }, 30000);
    if (Number(data?.errorcode) !== 0) {
      return `同花顺 iFinD 错误 ${data.errorcode ?? '—'}：${data.errmsg || '未知错误'}`;
    }
    const body = data?.tables ?? data?.data ?? data;
    return `同花顺 iFinD · ${action}\n${truncate(JSON.stringify(body, null, 2), 9000)}`;
  },

  'cninfo-announcement': async (args) => {
    const body = new URLSearchParams({
      pageNum: '1', pageSize: String(asLimit(args.limit, 8, 30)), column: 'szse', tabName: 'fulltext',
      plate: '', stock: '', searchkey: String(args.keyword || ''), secid: '', category: '', trade: '', seDate: ''
    });
    const data = await requestJson('http://www.cninfo.com.cn/new/hisAnnouncement/query', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8' }, body: body.toString()
    });
    const list = data?.announcements || [];
    if (!list.length) return `巨潮资讯没有找到「${args.keyword || '最新'}」的公告。`;
    const lines = [`巨潮资讯公告：${args.keyword || '最新'}（共 ${data.totalAnnouncement ?? list.length} 条）`];
    for (const [index, row] of list.entries()) {
      const date = row.announcementTime ? new Date(row.announcementTime).toISOString().slice(0, 10) : '';
      lines.push(`${index + 1}. ${row.secName || ''}（${row.secCode || ''}）${row.announcementTitle || ''}\n   ${date} · https://static.cninfo.com.cn/${row.adjunctUrl || ''}`);
    }
    return lines.join('\n');
  },

  'coingecko-price': async (args) => {
    const ids = String(args.ids || 'bitcoin').split(',').map((s) => s.trim()).filter(Boolean).slice(0, 20);
    const currencies = String(args.currencies || 'usd,cny').split(',').map((s) => s.trim()).filter(Boolean).slice(0, 5);
    const data = await requestJson(queryString('https://api.coingecko.com/api/v3/simple/price', {
      ids: ids.join(','), vs_currencies: currencies.join(','), include_24hr_change: 'true', include_market_cap: 'true'
    }));
    return Object.entries(data).map(([id, values]) => {
      const prices = currencies.map((currency) => `${values[currency] ?? '—'} ${currency.toUpperCase()}`).join(' / ');
      const change = values[`${currencies[0]}_24h_change`];
      return `${id}：${prices}${change !== undefined ? `（24h ${Number(change).toFixed(2)}%）` : ''}`;
    }).join('\n') || '没有获取到价格。';
  },

  'sec-edgar-search': async (args) => {
    const url = queryString('https://efts.sec.gov/LATEST/search-index', {
      q: args.query,
      dateRange: 'custom',
      startdt: '2001-01-01',
      enddt: new Date().toISOString().slice(0, 10),
      forms: args.forms || ''
    });
    const data = await requestJson(url, { headers: { 'user-agent': 'CutiAIBrowser/1.1.3 local-research contact@localhost' } });
    const hits = data?.hits?.hits || [];
    if (!hits.length) return `SEC EDGAR 没有找到「${args.query}」。`;
    return [`SEC EDGAR：${args.query}`, ...hits.slice(0, asLimit(args.limit, 6, 15)).map((hit, index) => {
      const source = hit._source || {};
      return `${index + 1}. ${source.display_names?.join(', ') || source.entity_name || ''} · ${source.form || ''} · ${source.file_date || ''}\n   https://www.sec.gov/Archives/edgar/data/${source.cik || ''}/${source.adsh || ''}`;
    })].join('\n');
  },

  'alpha-vantage': async (args, item, ctx) => {
    const data = await requestJson(queryString('https://www.alphavantage.co/query', {
      function: args.fn || 'GLOBAL_QUOTE', symbol: args.symbol, apikey: ctx.credentials.apiKey
    }));
    return truncate(JSON.stringify(data, null, 2), 6000);
  },

  'fred-series': async (args, item, ctx) => {
    const data = await requestJson(queryString('https://api.stlouisfed.org/fred/series/observations', {
      series_id: args.seriesId, api_key: ctx.credentials.apiKey, file_type: 'json',
      sort_order: 'desc', limit: asLimit(args.limit, 12, 60)
    }));
    const observations = data?.observations || [];
    if (!observations.length) return `FRED 没有找到系列 ${args.seriesId}。`;
    return [`FRED：${args.seriesId}`, ...observations.map((row) => `- ${row.date}：${row.value}`)].join('\n');
  },

  'tushare': async (args, item, ctx) => {
    const payload = {
      api_name: args.apiName,
      token: ctx.credentials.token,
      params: {
        ts_code: args.tsCode || undefined,
        start_date: args.startDate || undefined,
        end_date: args.endDate || undefined
      },
      fields: ''
    };
    const data = await requestJson('https://api.tushare.pro', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload)
    });
    if (data.code !== 0) return `Tushare 错误 ${data.code}：${data.msg || ''}`;
    const fields = data.data?.fields || [];
    const items = (data.data?.items || []).slice(0, 20);
    const rows = items.map((row) => Object.fromEntries(fields.map((field, index) => [field, row[index]])));
    return truncate(JSON.stringify(rows, null, 2), 8000);
  },

  'tianyancha-search': async (args, item, ctx) => {
    const data = await requestJson(queryString('https://open.api.tianyancha.com/services/open/search/2.0', { keyword: args.keyword }), {
      headers: { authorization: ctx.credentials.token }
    });
    return truncate(JSON.stringify(data, null, 2), 8000);
  },

  'qcc-search': async (args, item, ctx) => {
    const timespan = String(Math.floor(Date.now() / 1000));
    const token = md5(`${ctx.credentials.appKey}${timespan}${ctx.credentials.secretKey}`).toUpperCase();
    const data = await requestJson(queryString('https://api.qichacha.com/ECIV4/Search', {
      key: ctx.credentials.appKey, keyword: args.keyword, pageIndex: Number(args.page) || 1
    }), { headers: { Token: token } });
    return truncate(JSON.stringify(data, null, 2), 8000);
  },

  'github-search': async (args) => {
    const type = ['repositories', 'issues', 'users'].includes(args.type) ? args.type : 'repositories';
    const data = await requestJson(queryString(`https://api.github.com/search/${type}`, {
      q: args.query, per_page: asLimit(args.limit, 6, 15), sort: type === 'repositories' ? 'stars' : undefined
    }), { headers: { accept: 'application/vnd.github+json' } });
    const items = data?.items || [];
    if (!items.length) return `GitHub 没有找到「${args.query}」。`;
    return [`GitHub ${type}：${args.query}（共 ${data.total_count ?? items.length}）`, ...items.map((entry, index) => {
      if (type === 'repositories') {
        return `${index + 1}. ${entry.full_name} ★${entry.stargazers_count ?? 0} · ${entry.language || '—'}\n   ${truncate(entry.description || '', 220)}\n   ${entry.html_url}`;
      }
      if (type === 'issues') {
        return `${index + 1}. ${entry.title} [${entry.state}]\n   ${entry.html_url}`;
      }
      return `${index + 1}. ${entry.login}\n   ${entry.html_url}`;
    })].join('\n');
  },

  'npm-info': async (args) => {
    const name = String(args.package || '').trim();
    const data = await requestJson(`https://registry.npmjs.org/${encodeURIComponent(name).replace(/%40/g, '@')}`);
    const latest = data?.['dist-tags']?.latest;
    const info = latest ? data.versions?.[latest] : null;
    return [
      `npm：${data.name || name}`,
      `最新版本：${latest || '—'}　许可证：${info?.license || data.license || '—'}`,
      `描述：${data.description || '—'}`,
      `仓库：${info?.repository?.url || data.repository?.url || '—'}`,
      `依赖：${info?.dependencies ? Object.keys(info.dependencies).slice(0, 20).join(', ') : '—'}`
    ].join('\n');
  },

  'pypi-info': async (args) => {
    const name = String(args.package || '').trim();
    const data = await requestJson(`https://pypi.org/pypi/${encodeURIComponent(name)}/json`);
    const info = data?.info || {};
    return [
      `PyPI：${info.name || name}`,
      `版本：${info.version || '—'}　许可证：${info.license || '—'}`,
      `摘要：${info.summary || '—'}`,
      `主页：${info.home_page || info.project_url || '—'}`,
      `依赖：${(info.requires_dist || []).slice(0, 20).join(', ') || '—'}`
    ].join('\n');
  },

  'stackoverflow-search': async (args) => {
    const data = await requestJson(queryString('https://api.stackexchange.com/2.3/search/advanced', {
      order: 'desc', sort: 'relevance', q: args.query, tagged: args.tag || undefined,
      site: 'stackoverflow', pagesize: asLimit(args.limit, 6, 15), filter: 'withbody'
    }));
    const items = data?.items || [];
    if (!items.length) return `Stack Overflow 没有找到「${args.query}」。`;
    return [`Stack Overflow：${args.query}`, ...items.map((entry, index) => `${index + 1}. ${stripHtml(entry.title)}（评分 ${entry.score}，回答 ${entry.answer_count}）\n   ${entry.link}\n   ${truncate(stripHtml(entry.body || ''), 300)}`)].join('\n');
  },

  'hackernews-top': async (args) => {
    const ids = await requestJson('https://hacker-news.firebaseio.com/v0/topstories.json');
    const limit = asLimit(args.limit, 10, 20);
    const items = await Promise.all(ids.slice(0, limit).map((id) => requestJson(`https://hacker-news.firebaseio.com/v0/item/${id}.json`).catch(() => null)));
    return ['Hacker News 头条', ...items.filter(Boolean).map((item, index) => `${index + 1}. ${item.title}（${item.score} 分，${item.descendants || 0} 评论）\n   ${item.url || `https://news.ycombinator.com/item?id=${item.id}`}`)].join('\n');
  },

  'dockerhub-search': async (args) => {
    const data = await requestJson(queryString('https://hub.docker.com/v2/search/repositories/', { query: args.query, page_size: asLimit(args.limit, 6, 15) }));
    const results = data?.results || [];
    if (!results.length) return `Docker Hub 没有找到「${args.query}」。`;
    return [`Docker Hub：${args.query}`, ...results.map((entry, index) => `${index + 1}. ${entry.repo_name}${entry.is_official ? '（官方）' : ''} ★${entry.star_count ?? 0}\n   ${truncate(entry.short_description || '', 220)}\n   https://hub.docker.com/r/${entry.repo_name}`)].join('\n');
  },

  'rfc-read': async (args) => {
    const number = String(Number(args.number) || '').replace(/\D/g, '');
    if (!number) return '请提供 RFC 编号。';
    const { text } = await request(`https://www.rfc-editor.org/rfc/rfc${number}.txt`);
    return `RFC ${number}\n\n${truncate(text, asLimit(args.preview, 12000, 30000))}`;
  },

  'arxiv-search': async (args) => {
    const { text } = await request(queryString('http://export.arxiv.org/api/query', {
      search_query: `all:${args.query}`, start: 0, max_results: asLimit(args.limit, 6, 15)
    }));
    const entries = [...text.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((match) => match[1]);
    if (!entries.length) return `arXiv 没有找到「${args.query}」。`;
    return [`arXiv：${args.query}`, ...entries.map((entry, index) => {
      const title = stripHtml((entry.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '');
      const summary = stripHtml((entry.match(/<summary>([\s\S]*?)<\/summary>/) || [])[1] || '');
      const id = (entry.match(/<id>([\s\S]*?)<\/id>/) || [])[1] || '';
      const published = (entry.match(/<published>([\s\S]*?)<\/published>/) || [])[1] || '';
      const authors = [...entry.matchAll(/<name>([\s\S]*?)<\/name>/g)].map((m) => stripHtml(m[1])).slice(0, 6).join(', ');
      return `${index + 1}. ${title}\n   作者：${authors || '—'} · ${published.slice(0, 10)}\n   ${id}\n   ${truncate(summary, 420)}`;
    })].join('\n');
  },

  'openalex-search': async (args) => {
    const data = await requestJson(queryString('https://api.openalex.org/works', {
      search: args.query, per_page: asLimit(args.limit, 6, 15),
      select: 'id,title,publication_year,doi,cited_by_count,primary_location,authorships'
    }));
    const items = data?.results || [];
    if (!items.length) return `OpenAlex 没有找到「${args.query}」。`;
    return [`OpenAlex：${args.query}`, ...items.map((work, index) => {
      const authors = (work.authorships || []).slice(0, 4).map((a) => a.author?.display_name).filter(Boolean).join(', ');
      return `${index + 1}. ${work.title || '无标题'}（${work.publication_year || '—'}）\n   作者：${authors || '—'} · 被引 ${work.cited_by_count ?? 0}\n   ${work.doi || work.id || ''}`;
    })].join('\n');
  },

  'crossref-search': async (args) => {
    const data = await requestJson(queryString('https://api.crossref.org/works', {
      query: args.query, rows: asLimit(args.limit, 6, 15),
      select: 'title,author,DOI,issued,container-title,is-referenced-by-count'
    }));
    const items = data?.message?.items || [];
    if (!items.length) return `Crossref 没有找到「${args.query}」。`;
    return [`Crossref：${args.query}`, ...items.map((work, index) => {
      const title = (work.title || ['无标题'])[0];
      const authors = (work.author || []).slice(0, 4).map((a) => `${a.given || ''} ${a.family || ''}`.trim()).join(', ');
      return `${index + 1}. ${title}\n   作者：${authors || '—'} · ${work.issued?.['date-parts']?.[0]?.[0] || '—'} · 被引 ${work['is-referenced-by-count'] ?? 0}\n   https://doi.org/${work.DOI}`;
    })].join('\n');
  },

  'pubmed-search': async (args) => {
    const limit = asLimit(args.limit, 5, 10);
    const search = await requestJson(queryString('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi', {
      db: 'pubmed', term: args.query, retmode: 'json', retmax: limit, sort: 'relevance'
    }));
    const ids = search?.esearchresult?.idlist || [];
    if (!ids.length) return `PubMed 没有找到「${args.query}」。`;
    const summary = await requestJson(queryString('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi', {
      db: 'pubmed', id: ids.join(','), retmode: 'json'
    }));
    return [`PubMed：${args.query}`, ...ids.map((id, index) => {
      const item = summary?.result?.[id] || {};
      return `${index + 1}. ${item.title || id}\n   ${item.fulljournalname || item.source || ''} · ${item.pubdate || ''} · PMID ${id}\n   https://pubmed.ncbi.nlm.nih.gov/${id}/`;
    })].join('\n');
  },

  'semantic-scholar': async (args) => {
    try {
      const data = await requestJson(queryString('https://api.semanticscholar.org/graph/v1/paper/search', {
        query: args.query, limit: asLimit(args.limit, 6, 10),
        fields: 'title,authors,year,venue,abstract,url,citationCount,externalIds'
      }));
      const papers = data?.data || [];
      if (!papers.length) return `Semantic Scholar 没有找到「${args.query}」。`;
      return [`Semantic Scholar：${args.query}`, ...papers.map((paper, index) => {
        const authors = (paper.authors || []).slice(0, 5).map((a) => a.name).join(', ');
        const doi = paper.externalIds?.DOI ? ` · DOI ${paper.externalIds.DOI}` : '';
        return `${index + 1}. ${paper.title}（${paper.year || 'n.d.'}）\n   作者：${authors || '—'} · 被引 ${paper.citationCount ?? 0}${doi}\n   ${paper.url || ''}\n   ${truncate(paper.abstract || '', 300)}`;
      })].join('\n');
    } catch (err) {
      // 公共接口限流时自动回退到 OpenAlex，避免整次检索失败。
      const data = await requestJson(queryString('https://api.openalex.org/works', {
        search: args.query, per_page: asLimit(args.limit, 6, 10),
        select: 'id,title,publication_year,doi,cited_by_count,authorships'
      }));
      const items = data?.results || [];
      if (!items.length) throw err;
      return [`Semantic Scholar 限流，已回退到 OpenAlex：${args.query}`, ...items.map((work, index) => {
        const authors = (work.authorships || []).slice(0, 4).map((a) => a.author?.display_name).filter(Boolean).join(', ');
        return `${index + 1}. ${work.title || '无标题'}（${work.publication_year || '—'}）\n   作者：${authors || '—'} · 被引 ${work.cited_by_count ?? 0}\n   ${work.doi || work.id || ''}`;
      })].join('\n');
    }
  },

  'zenodo-search': async (args) => {
    const data = await requestJson(queryString('https://zenodo.org/api/records', { q: args.query, size: asLimit(args.limit, 6, 15) }));
    const hits = data?.hits?.hits || [];
    if (!hits.length) return `Zenodo 没有找到「${args.query}」。`;
    return [`Zenodo：${args.query}`, ...hits.map((record, index) => {
      const meta = record.metadata || {};
      return `${index + 1}. ${meta.title || record.id}\n   ${meta.publication_date || ''} · ${meta.resource_type?.title || ''}\n   https://doi.org/${record.doi || meta.doi || ''}`;
    })].join('\n');
  },

  'datacite-search': async (args) => {
    const data = await requestJson(queryString('https://api.datacite.org/dois', { query: args.query, 'page[size]': asLimit(args.limit, 6, 15) }));
    const items = data?.data || [];
    if (!items.length) return `DataCite 没有找到「${args.query}」。`;
    return [`DataCite：${args.query}`, ...items.map((item, index) => {
      const attr = item.attributes || {};
      return `${index + 1}. ${attr.titles?.[0]?.title || item.id}\n   ${attr.publisher || ''} · ${attr.publicationYear || ''}\n   https://doi.org/${attr.doi || item.id}`;
    })].join('\n');
  },

  'europepmc-search': async (args) => {
    const data = await requestJson(queryString('https://www.ebi.ac.uk/europepmc/webservices/rest/search', {
      query: args.query, format: 'json', pageSize: asLimit(args.limit, 6, 15), resultType: 'core'
    }), {}, 30000);
    const items = data?.resultList?.result || [];
    if (!items.length) return `Europe PMC 没有找到「${args.query}」。`;
    return [`Europe PMC：${args.query}`, ...items.map((item, index) => `${index + 1}. ${item.title || item.id}\n   ${item.journalTitle || ''} · ${item.pubYear || ''} · ${item.doi ? `DOI ${item.doi}` : ''}\n   https://europepmc.org/article/${item.source || 'MED'}/${item.id}`)].join('\n');
  },

  'unpaywall': async (args, item, ctx) => {
    const doi = String(args.doi || '').replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').trim();
    const data = await requestJson(queryString(`https://api.unpaywall.org/v2/${encodeURIComponent(doi)}`, { email: ctx.credentials.email }));
    if (!data || data.error) return `Unpaywall 查询失败：${data?.message || '未知错误'}`;
    const best = data.best_oa_location;
    return [
      `Unpaywall：${data.title || doi}`,
      `开放获取：${data.is_oa ? '是' : '否'}`,
      best ? `PDF：${best.url_for_pdf || best.url}` : '没有找到合法开放获取版本。',
      `DOI：https://doi.org/${doi}`
    ].join('\n');
  },

  'core-api': async (args, item, ctx) => {
    const data = await requestJson(queryString('https://api.core.ac.uk/v3/search/works', { q: args.query, limit: asLimit(args.limit, 6, 15) }), {
      headers: { authorization: `Bearer ${ctx.credentials.apiKey}` }
    });
    const results = data?.results || [];
    if (!results.length) return `CORE 没有找到「${args.query}」。`;
    return [`CORE：${args.query}`, ...results.map((work, index) => `${index + 1}. ${work.title || '无标题'}\n   ${work.yearPublished || ''} · ${work.doi || ''}\n   ${work.downloadUrl || work.sourceFulltextUrls?.[0] || ''}`)].join('\n');
  },

  'law-search': async (args) => {
    const limit = asLimit(args.limit, 8, 20);
    const statusMap = { effective: 3, amended: 2, repealed: 1, pending: 4 };
    const normalizedQuery = String(args.query || '')
      .replace(/^中华人民共和国/, '')
      .replace(/[《》]/g, '')
      .trim() || String(args.query || '');
    const makeBody = (searchType) => ({
      searchRange: args.scope === 'content' ? 2 : 1,
      sxrq: [], gbrq: [],
      searchType,
      sxx: args.status && statusMap[args.status] ? [statusMap[args.status]] : [],
      gbrqYear: [], flfgCodeId: [], zdjgCodeId: [],
      searchContent: normalizedQuery,
      page: 1,
      size: limit
    });
    const callApi = (searchType) => requestJson('https://flk.npc.gov.cn/law-search/search/list', {
      method: 'POST',
      headers: {
        'content-type': 'application/json;charset=utf-8',
        referer: 'https://flk.npc.gov.cn/search',
        origin: 'https://flk.npc.gov.cn'
      },
      body: JSON.stringify(makeBody(searchType))
    }, 30000);
    try {
      // 先精确标题，避免「劳动合同法」被模糊匹配成上千条；没有再退回模糊。
      let data = await callApi(1);
      if (!args.exact && !(data?.rows || []).length) data = await callApi(2);
      const rows = (data?.rows || []).slice(0, limit);
      if (!rows.length) return `国家法律法规数据库没有找到「${args.query}」。`;
      return [
        `国家法律法规数据库：${args.query}（共 ${data.total ?? rows.length} 条，显示 ${rows.length} 条）`,
        ...rows.map((row, index) => {
          const status = STATUS_TEXT[row.sxx] || '未知状态';
          return `${index + 1}. ${cleanChineseTitle(row.title || '')}\n   类型：${row.flxz || '—'} · 制定机关：${row.zdjgName || '—'}\n   公布：${row.gbrq || '—'} · 施行：${row.sxrq || '—'} · 状态：${status}\n   ID：${row.bbbs}\n   https://flk.npc.gov.cn/detail?id=${row.bbbs}`;
        }),
        '',
        '需要全文时，用 law-detail 并传入上面的 ID。'
      ].join('\n');
    } catch (err) {
      const fallback = await searchGovPolicy(args.query, 'gwy', Math.min(5, limit)).catch(() => null);
      if (!fallback) throw err;
      return `国家法律法规数据库接口暂时不可用（${err.message}），以下为国务院政策文件库的近似结果。\n\n${fallback}\n\n官方检索：https://flk.npc.gov.cn/search?keyword=${encodeURIComponent(args.query)}`;
    }
  },

  'law-detail': async (args) => {
    const id = String(args.id || '').trim();
    if (!id) return '请提供法规 ID（bbbs）。';
    const data = await requestJson(queryString('https://flk.npc.gov.cn/law-search/search/flfgDetails', { bbbs: id }), {
      headers: { referer: 'https://flk.npc.gov.cn/search', accept: 'application/json' }
    }, 30000);
    const detail = data?.data;
    if (!detail) return `没有找到 ID 为 ${id} 的法规。`;
    const meta = [
      `# ${detail.title || '法规'}`,
      `类型：${detail.flxz || '—'}　制定机关：${detail.zdjgName || '—'}`,
      `公布：${detail.gbrq || '—'}　施行：${detail.sxrq || '—'}　状态：${STATUS_TEXT[detail.sxx] || '—'}`,
      `官方页面：https://flk.npc.gov.cn/detail?id=${id}`
    ];
    const outline = flattenTree(detail.content).slice(0, 220);
    let fullText = '';
    try {
      const group = detail.flxz || '法律';
      const apiPath = `https://api.github.com/repos/lawtext/laws/contents/content/${encodeURIComponent(group)}/${encodeURIComponent(id)}.md`;
      const { text } = await request(apiPath, {
        headers: { accept: 'application/vnd.github.raw+json', 'user-agent': 'CutiAIBrowser/1.1.3' }
      }, 25000);
      fullText = text;
    } catch { /* fall back to outline */ }
    if (fullText) {
      const cleaned = fullText.replace(/^---[\s\S]*?\n---\s*/, '').trim();
      return [...meta, '', '## 全文', truncate(cleaned, asLimit(args.preview, 16000, 40000))].join('\n');
    }
    return [...meta, '', '## 条文目录', outline.length ? outline.join('\n') : '（官方详情接口未返回目录）', '', '全文镜像暂不可用，请打开官方页面核对原文。'].join('\n');
  },

  'gov-policy-search': async (args) => searchGovPolicy(args.query, args.scope === 'bm' ? 'bm' : 'gwy', asLimit(args.limit, 8, 20)),
  'gov-rules-search': async (args) => searchGovPolicy(args.query, 'bm', asLimit(args.limit, 8, 20), '部委规章与政策文件'),

  'court-cases': async (args, item, ctx) => gatewaySearch(args, ctx, '人民法院案例库'),
  'pkulaw-search': async (args, item, ctx) => gatewaySearch(args, ctx, '北大法宝'),
  'wolterskluwer-search': async (args, item, ctx) => gatewaySearch(args, ctx, '威科先行'),

  'rss-fetch': async (args) => {
    const { text } = await request(args.url, { headers: { accept: 'application/rss+xml, application/atom+xml, text/xml, */*' } });
    const blocks = [...text.matchAll(/<(item|entry)[\s\S]*?<\/\1>/gi)].map((match) => match[0]);
    if (!blocks.length) return `RSS 中没有解析到条目：${args.url}`;
    const limit = asLimit(args.limit, 8, 20);
    return [`RSS：${args.url}`, ...blocks.slice(0, limit).map((block, index) => {
      const title = stripHtml((block.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '无标题');
      const linkMatch = block.match(/<link[^>]*>([\s\S]*?)<\/link>/i) || block.match(/<link[^>]*href="([^"]+)"/i);
      const link = (linkMatch?.[1] || '').trim();
      return `${index + 1}. ${title}${link ? `\n   ${link}` : ''}`;
    })].join('\n');
  },

  'dns-lookup': async (args) => {
    const domain = String(args.domain || '').trim();
    const type = String(args.type || 'A').toUpperCase();
    const endpoints = [
      'https://cloudflare-dns.com/dns-query',
      'https://dns.google/resolve',
      'https://1.1.1.1/dns-query'
    ];
    let lastError = null;
    for (const endpoint of endpoints) {
      try {
        const data = await requestJson(queryString(endpoint, { name: domain, type }), {
          headers: { accept: 'application/dns-json' }
        }, 12000);
        const answers = data?.Answer || [];
        if (!answers.length) return `${domain} 没有 ${type} 记录。`;
        return [`DNS ${domain} ${type}`, ...answers.map((row) => `- ${row.name} ${row.TTL}s → ${row.data}`)].join('\n');
      } catch (err) { lastError = err; }
    }
    throw new Error(`DNS 查询接口不可达：${lastError?.message || '未知错误'}`);
  },

  'site-status': async (args) => {
    const url = String(args.url || '').trim();
    const started = Date.now();
    const { res, text } = await request(url, { redirect: 'follow' }, 20000);
    const elapsed = Date.now() - started;
    const title = stripHtml((text.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '');
    return [`站点：${url}`, `状态：${res.status} ${res.statusText}`, `响应：${elapsed}ms`, `最终地址：${res.url}`, title ? `标题：${title}` : ''].filter(Boolean).join('\n');
  },

  'public-ip': async () => {
    const endpoints = ['https://api.ipify.org?format=json', 'https://api64.ipify.org?format=json', 'https://ifconfig.me/all.json'];
    let lastError = null;
    for (const endpoint of endpoints) {
      try {
        const data = await requestJson(endpoint, {}, 10000);
        return `公网 IP：${data.ip || data.ip_addr || textValue(data)}\n来源：${endpoint}`;
      } catch (err) { lastError = err; }
    }
    throw new Error(`公网 IP 查询失败：${lastError?.message || '未知错误'}`);
  },

  'tmdb-search': async (args, item, ctx) => {
    const data = await requestJson(queryString('https://api.themoviedb.org/3/search/multi', {
      api_key: ctx.credentials.apiKey, query: args.query, language: 'zh-CN', include_adult: 'false'
    }));
    const results = (data?.results || []).slice(0, 8);
    if (!results.length) return `TMDb 没有找到「${args.query}」。`;
    return [`TMDb：${args.query}`, ...results.map((entry, index) => `${index + 1}. ${entry.title || entry.name || ''}（${(entry.release_date || entry.first_air_date || '').slice(0, 10)}）\n   评分：${entry.vote_average ?? '—'} · 类型：${entry.media_type}\n   ${truncate(entry.overview || '', 220)}`)].join('\n');
  },

  'unsplash-search': async (args, item, ctx) => {
    const data = await requestJson(queryString('https://api.unsplash.com/search/photos', {
      query: args.query, per_page: asLimit(args.limit, 6, 15), client_id: ctx.credentials.apiKey
    }));
    const results = data?.results || [];
    if (!results.length) return `Unsplash 没有找到「${args.query}」。`;
    return [`Unsplash：${args.query}`, ...results.map((photo, index) => `${index + 1}. ${photo.alt_description || photo.description || '图片'}\n   作者：${photo.user?.name || '—'} · ${photo.width}×${photo.height}\n   ${photo.links?.html || ''}\n   下载：${photo.urls?.regular || ''}`)].join('\n');
  },

  'kuaidi100': async (args, item, ctx) => {
    const param = JSON.stringify({ com: args.com, num: args.num });
    const sign = md5(`${param}${ctx.credentials.key}${ctx.credentials.customer}`).toUpperCase();
    const body = new URLSearchParams({ customer: ctx.credentials.customer, sign, param });
    const data = await requestJson('https://poll.kuaidi100.com/poll/query.do', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: body.toString()
    });
    if (data.message && data.returnCode !== '200') return `快递查询失败：${data.message}`;
    const items = data.data || [];
    return [`快递：${args.com} ${args.num}\n状态：${data.state || '—'}`, ...items.slice(0, 20).map((row) => `- ${row.ftime || ''} ${row.context || ''}`)].join('\n');
  },

  'webhook-generic': async (args, item, ctx) => {
    const payload = args.payload && typeof args.payload === 'object' ? args.payload : { text: args.text || '' };
    const data = await requestJson(ctx.credentials.url, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload)
    }).catch(async () => {
      const { text } = await request(ctx.credentials.url, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload)
      });
      return { text };
    });
    return `Webhook 已发送：${truncate(textValue(data), 1200)}`;
  },

  'image-gen': async (args, item, ctx) => {
    const result = await generateImages({
      prompt: args.prompt,
      size: args.size,
      count: args.count,
      workspaceDir: ctx.workspaceDir,
      conversationId: ctx.conversationId,
      saveSubdir: 'images'
    });
    const lines = [result.note || '图片已生成', '已保存：'];
    for (const file of result.files || []) {
      lines.push(`- ${file.relativePath}\n  ![${file.name}](${markdownFileLink({ path: file.relativePath, scope: ctx.conversationId })})`);
    }
    return lines.join('\n');
  }
};

async function searchGovPolicy(query, scope, limit, label = '国务院政策文件库') {
  const t = scope === 'bm' ? 'zhengcelibrary_bm' : 'zhengcelibrary_gwy';
  const data = await requestJson(queryString('https://sousuo.www.gov.cn/search-gov/data', {
    t, q: query, p: 1, n: limit, sort: 'pubtime', sortType: 1
  }), { headers: { referer: 'https://sousuo.www.gov.cn/' } });
  const rows = data?.searchVO?.listVO || [];
  if (!rows.length) return `${label}没有找到「${query}」。`;
  return [
    `${label}：${query}（共 ${data.searchVO?.totalCount ?? rows.length} 条，显示 ${rows.length} 条）`,
    ...rows.map((row, index) => {
      const summary = stripHtml(row.summary || '');
      return `${index + 1}. ${stripHtml(row.title || '')}\n   文号：${row.pcode || '—'} · 发文机关：${row.puborg || '—'} · 日期：${row.pubtimeStr || row.pubtime || '—'}\n   ${row.url || ''}${summary ? `\n   ${truncate(summary, 260)}` : ''}`;
    })
  ].join('\n');
}

async function gatewaySearch(args, ctx, label) {
  const base = String(ctx.credentials.baseUrl || '').trim().replace(/\/+$/, '');
  if (!base) return `${label}需要先在插件页配置网关地址。`;
  const url = new URL(`${base}/search`);
  url.searchParams.set('q', String(args.query || ''));
  url.searchParams.set('limit', String(asLimit(args.limit, 8, 20)));
  const headers = { accept: 'application/json' };
  if (ctx.credentials.token) headers.authorization = `Bearer ${ctx.credentials.token}`;
  if (ctx.credentials.apiKey) headers['x-api-key'] = ctx.credentials.apiKey;
  const data = await requestJson(url, { headers }, 30000);
  return `${label}：${args.query}\n${truncate(JSON.stringify(data, null, 2), 8000)}`;
}

/* ------------------------------- invocation ------------------------------- */

function resolveToolItem(idOrName, data, mcpServers) {
  const query = String(idOrName || '').trim();
  if (!query) return null;
  const items = pluginItems(data, mcpServers);
  return items.find((item) => item.id === query)
    || items.find((item) => item.type === 'tool' && (item.name || '') === query)
    || items.find((item) => item.type === 'tool' && (item.name || '').includes(query))
    || null;
}

export async function executePlugin(pluginId, args = {}, ctx = {}) {
  const data = ctx.pluginsData || getPluginsData();
  const mcpServers = ctx.mcpServers || data.mcpServers || [];
  const item = resolveToolItem(pluginId, data, mcpServers);
  if (!item) return `没有找到工具「${pluginId}」。请先调用 search_plugins 搜索。`;
  if (mobileBlocked(item)) {
    return item.kind === 'mcp'
      ? 'Android 内置模式不支持 stdio MCP；请使用 HTTP MCP 或 Termux 模式。'
      : `「${item.name}」需要桌面端原生二进制/Python 环境，当前 Android 内置运行时不可用。请改用 HTML/Markdown 交付，或使用 Termux 模式。`;
  }
  if (item.type === 'skill') return `「${item.name}」是技能，请用 use_skill({"skill_id":"${item.id}"}) 加载。`;
  if (!enabledFor(item, data, mcpServers)) return `工具「${item.name}」已停用，请用户在插件页启用。`;
  if (item.kind === 'core') {
    if (typeof ctx.coreExecute === 'function') {
      return item.core === 'files'
        ? ctx.coreExecute('files', args)
        : ctx.coreExecute(item.core, args);
    }
    return `「${item.name}」是核心工具，已直接提供，请直接调用 ${item.core}。`;
  }
  if (item.kind === 'mcp') {
    if (!item.serverId) return `「${item.name}」尚未添加。请用户在插件页打开该卡片并点击「添加并配置」。`;
    return `「${item.name}」是已连接的外部工具服务。它提供的工具已以 mcp__ 前缀直接暴露，请直接调用对应的 mcp__ 工具；如果列表中没有，请让用户在插件页测试连接。`;
  }
  const creds = credentialsFor(data, item.id);
  const missing = missingAuthFields(item, creds);
  if (missing.length) {
    return `工具「${item.name}」还需要配置：${missing.map((field) => field.label).join('、')}。请告诉用户在「插件 → 工具」中打开该工具并填写密钥；配置完成后可以重试。不要猜测或编造调用结果。`;
  }
  const handler = HANDLERS[item.id];
  if (!handler) return `工具「${item.name}」暂未实现执行适配器。可以改用相近工具，或告诉用户该能力待接入。`;
  try {
    const result = await handler({ ...(args || {}) }, item, { ...ctx, credentials: creds, pluginsData: data, mcpServers });
    return typeof result === 'string' ? result : textValue(result);
  } catch (err) {
    return `工具「${item.name}」执行失败：${err.message}。请不要编造结果；可以换一个查询、改用其他工具，或向用户说明失败原因。`;
  }
}

export function pluginConfigSummary(data = getPluginsData(), mcpServers = []) {
  const items = pluginItems(data, mcpServers);
  return items.map((item) => ({
    id: item.id,
    type: item.type,
    section: item.section,
    name: item.name,
    enabled: enabledFor(item, data, mcpServers),
    configured: item.kind === 'mcp'
      ? (item.serverId ? true : !authFields(item).length)
      : isConfigured(item, credentialsFor(data, item.id)),
    requiresKey: authFields(item).length > 0,
    auth: authFields(item).map((field) => ({ key: field.key, label: field.label, secret: Boolean(field.secret) }))
  }));
}
