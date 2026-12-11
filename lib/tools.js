import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { resolveWithin, stripHtml, truncate, formatBytes, mimeType } from './util.js';
import { generateImages } from './image.js';
import { getSettings, getPluginsData, addMemory } from './store.js';
import { callMcpTool, getMcpTools, mcpToolName } from './mcp.js';
import {
  SEARCH_PLUGINS_TOOL, USE_SKILL_TOOL, CALL_PLUGIN_TOOL,
  searchPluginLibrary, loadSkill, executePlugin
} from './plugin-runtime.js';
import { getCatalogItem } from './plugin-catalog.js';

const SKIP_DIRS = new Set(['node_modules', '.git', '.cuti-tmp', '__pycache__', '.venv', 'venv']);

const TOOL_DEFS = {
  web_search: {
    type: 'function',
    function: {
      name: 'web_search',
      description: 'Search the web for current information. For tool-dependent tasks, call search_plugins first; for public web/current-events lookups, use this directly. When used, batch 2–3 independent queries in one turn (different angles, synonyms, languages, site: filters) with count 6–8 each instead of sending searches one by one. Returns numbered results with title, URL and snippet.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Search query in the user language. Use a distinct angle for every parallel query.' },
          count: { type: 'integer', minimum: 1, maximum: 10, description: 'Number of results, default 8 when searching in batches.' }
        },
        required: ['query']
      }
    }
  },
  read_webpage: {
    type: 'function',
    function: {
      name: 'read_webpage',
      description: 'Fetch a web page and return its readable text. After a search, pick 2–4 promising URLs and call this tool for all of them in the same turn; do not read them one at a time. Use the original source, official documentation or paper whenever possible.',
      parameters: {
        type: 'object',
        properties: { url: { type: 'string', description: 'Absolute http(s) URL.' } },
        required: ['url']
      }
    }
  },
  list_files: {
    type: 'function',
    function: {
      name: 'list_files',
      description: 'List files and folders inside the current conversation workspace. Paths are relative to the workspace root.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative folder path, default ".".' },
          depth: { type: 'integer', minimum: 1, maximum: 4, description: 'Recursion depth, default 2.' }
        }
      }
    }
  },
  read_file: {
    type: 'function',
    function: {
      name: 'read_file',
      description: 'Read a UTF-8 text file in the conversation workspace. Read before editing.',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string', description: 'Relative file path.' } },
        required: ['path']
      }
    }
  },
  write_file: {
    type: 'function',
    function: {
      name: 'write_file',
      description: 'Create or overwrite a text file in the conversation workspace. Parent folders are created automatically. Use for reports, notes, code and documents.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative file path, keep the extension.' },
          content: { type: 'string', description: 'Full UTF-8 file content.' }
        },
        required: ['path', 'content']
      }
    }
  },
  edit_file: {
    type: 'function',
    function: {
      name: 'edit_file',
      description: 'Replace one exact occurrence of old_text with new_text in a workspace file. The match must be unique; read the file first.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          old_text: { type: 'string', description: 'Exact text to find, including indentation.' },
          new_text: { type: 'string' }
        },
        required: ['path', 'old_text', 'new_text']
      }
    }
  },
  send_file: {
    type: 'function',
    function: {
      name: 'send_file',
      description: 'Deliver an existing workspace file to the user in this conversation. The file must already exist in the workspace (use write_file/edit_file first). Only files sent with this tool become visible and downloadable in the chat; writing a file does not deliver it. Call this for every report, document, table, image, archive or deck the user should receive. This tool does not count toward the tool-call budget and remains available after the budget is exhausted.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative path of an existing file inside the conversation workspace.' },
          title: { type: 'string', description: 'Optional short display title.' },
          note: { type: 'string', description: 'Optional one-line description for the user.' }
        },
        required: ['path']
      }
    }
  },
  run_command: {
    type: 'function',
    function: {
      name: 'run_command',
      description: 'Run a local command in the conversation workspace. On Windows commands run through PowerShell; on macOS/Linux through bash/sh. Supports Python, PowerShell, cmd, Java, Node, build tools and tests. Prefer Python for calculations, data processing and verification unless the user explicitly asks for another language or shell. Working directory is the workspace. Output is truncated when long.',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: 'Command line to execute in the workspace, for example "python script.py" or "java -version".' },
          timeout_sec: { type: 'integer', minimum: 3, maximum: 300, description: 'Max runtime seconds, default 60.' },
          shell: { type: 'string', enum: ['auto', 'powershell', 'pwsh', 'cmd', 'bash', 'sh'], description: 'Optional shell override. Default auto: PowerShell on Windows, bash or sh on macOS/Linux.' }
        },
        required: ['command']
      }
    }
  },
  academic_search: {
    type: 'function',
    function: {
      name: 'academic_search',
      description: 'Search academic papers via Semantic Scholar. Batch multiple independent keyword searches in the same turn when comparing literature. Returns title, authors, year, venue, citation count, abstract and URL.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string' },
          limit: { type: 'integer', minimum: 1, maximum: 10 }
        },
        required: ['query']
      }
    }
  },
  generate_image: {
    type: 'function',
    function: {
      name: 'generate_image',
      description: 'Generate images with the configured image model and save them to the workspace. Use only when the user explicitly asks for an image.',
      parameters: {
        type: 'object',
        properties: {
          prompt: { type: 'string', description: 'Detailed visual prompt.' },
          size: { type: 'string', enum: ['1024x1024', '1536x1024', '1024x1536'], description: 'Image size.' },
          count: { type: 'integer', minimum: 1, maximum: 4 }
        },
        required: ['prompt']
      }
    }
  }
};

const MEMORY_TOOL = {
  type: 'function',
  function: {
    name: 'save_memory',
    description: 'Save one concise cross-conversation memory. Call this when the user says something is important to remember long-term, or shares stable identity, preferences, constraints, project background or decisions. Memories are loaded into every future conversation. Do not save small talk, temporary tasks, secrets, API keys or passwords.',
    parameters: {
      type: 'object',
      properties: {
        text: {
          type: 'string',
          description: 'One short, self-contained sentence in the user language. Keep it under 160 Chinese characters or 320 English characters.'
        }
      },
      required: ['text']
    }
  }
};

const CORE_PLUGIN_TOOLS = {
  'web-search': ['web_search'],
  'web-reader': ['read_webpage'],
  files: ['list_files', 'read_file', 'write_file', 'edit_file', 'send_file'],
  'code-interpreter': ['run_command']
};

// PPT / 文档模式把这两个办公工具直接提供给模型；普通对话仍然通过
// search_plugins 搜索，再按需 call_plugin 装载使用。
const MODE_DIRECT_TOOLS = {
  officecli: 'officecli',
  'ppt-master': 'ppt_master'
};

export async function buildToolset({ pluginIds = [], mcpServers = [], conversationId = '', workspaceDir, mode = '', onEvent = null, memoryEnabled = false }) {
  const set = new Set(pluginIds);
  const pluginsData = getPluginsData();
  const definitions = [SEARCH_PLUGINS_TOOL, USE_SKILL_TOOL, CALL_PLUGIN_TOOL];
  if (memoryEnabled) definitions.push(MEMORY_TOOL);
  for (const [pluginId, names] of Object.entries(CORE_PLUGIN_TOOLS)) {
    if (!set.has(pluginId)) continue;
    for (const name of names) definitions.push(TOOL_DEFS[name]);
  }

  if (mode === 'ppt' || mode === 'docs') {
    for (const [pluginId, toolName] of Object.entries(MODE_DIRECT_TOOLS)) {
      if (!set.has(pluginId)) continue;
      if (pluginsData?.enabled?.[pluginId] === false) continue;
      const item = getCatalogItem(pluginId);
      if (!item) continue;
      definitions.push({
        type: 'function',
        function: {
          name: toolName,
          description: `${item.description} 当前是${mode === 'ppt' ? ' PPT ' : '文档'}模式，此工具已直接提供，可直接调用，不需要 search_plugins。`,
          parameters: item.inputSchema || { type: 'object', properties: {} }
        }
      });
    }
  }

  const mcpTools = [];
  for (const server of mcpServers) {
    if (!server || server.disabled) continue;
    const serverId = server.id;
    if (!set.has(`mcp:${serverId}`) && !set.has(serverId)) continue;
    const tools = await getMcpTools([server]);
    for (const tool of tools) {
      if (tool.error) {
        mcpTools.push(tool);
        continue;
      }
      const exposed = mcpToolName(serverId, tool.toolName);
      mcpTools.push(tool);
      definitions.push({
        type: 'function',
        function: {
          name: exposed,
          description: `[外部工具 ${tool.serverName}] ${tool.description || tool.toolName}`,
          parameters: tool.inputSchema || { type: 'object', properties: {} }
        }
      });
    }
  }

  const ctx = {
    conversationId,
    workspaceDir,
    pluginIds: set,
    pluginsData,
    mcpServers,
    suggestedPluginIds: new Set()
  };

  async function executeCore(name, args = {}) {
    if (name === 'files') {
      switch (args.action || 'list') {
        case 'read': return readFile(ctx.workspaceDir, args.path);
        case 'write': return writeFile(ctx.workspaceDir, args.path, args.content);
        case 'edit': return editFile(ctx.workspaceDir, args.path, args.old_text, args.new_text);
        case 'send': return sendFile(ctx.workspaceDir, args);
        default: return listFiles(ctx.workspaceDir, args.path || '.', args.depth || 2);
      }
    }
    switch (name) {
      case 'web_search': return webSearch(args.query, args.count, ctx);
      case 'read_webpage': return readWebpage(args.url);
      case 'list_files': return listFiles(ctx.workspaceDir, args.path || '.', args.depth || 2);
      case 'read_file': return readFile(ctx.workspaceDir, args.path);
      case 'write_file': return writeFile(ctx.workspaceDir, args.path, args.content);
      case 'edit_file': return editFile(ctx.workspaceDir, args.path, args.old_text, args.new_text);
      case 'send_file': return sendFile(ctx.workspaceDir, args);
      case 'run_command': return runCommand(ctx.workspaceDir, args.command, args.timeout_sec, args.shell);
      default:
        return `未知工具：${name}`;
    }
  }

  async function execute(name, args = {}) {
    if (name === 'save_memory') {
      if (!memoryEnabled) return '跨对话记忆未启用，无法保存。';
      const text = truncate(String(args.text || '').trim(), 600);
      if (!text) return '记忆内容为空，未保存。';
      try {
        const memory = addMemory(text, 'ai');
        return `已保存到跨对话记忆（${memory.id}）：${memory.text}`;
      } catch (err) {
        return `保存跨对话记忆失败：${err.message}`;
      }
    }
    if (name === 'search_plugins') {
      const suggestedIds = ctx.suggestedPluginIds;
      return searchPluginLibrary(args, pluginsData, mcpServers, {
        onSuggest: (suggestion) => {
          if (!suggestion || suggestedIds.has(suggestion.id)) return;
          suggestedIds.add(suggestion.id);
          if (typeof onEvent === 'function') onEvent('plugin_suggest', suggestion);
        }
      });
    }
    if (name === 'use_skill') {
      return await loadSkill(args, pluginsData, mcpServers);
    }
    if (name === 'call_plugin') {
      let pluginArgs = args.arguments || {};
      if (typeof pluginArgs === 'string') {
        try { pluginArgs = JSON.parse(pluginArgs); } catch { pluginArgs = {}; }
      }
      return executePlugin(args.plugin_id, pluginArgs, {
        ...ctx,
        coreExecute: executeCore
      });
    }
    const directPluginId = name === 'ppt_master' ? 'ppt-master' : (name === 'officecli' ? 'officecli' : '');
    if (directPluginId) {
      return executePlugin(directPluginId, args, {
        ...ctx,
        coreExecute: executeCore
      });
    }
    if (ctx.pluginIds.has('mcp') || name.startsWith('mcp__')) {
      const match = mcpTools.find((t) => t.exposedName === name);
      if (match) return callMcpTool(match.serverId, match.toolName, args);
    }
    return executeCore(name, args);
  }

  return { definitions, execute, mcpTools };
}

const SEARCH_DDG_TIMEOUT_MS = 6000;
const SEARCH_TIMEOUT_MS = 12000;

const SEARCH_ENGINE_META = {
  baidu: { label: '百度', search: searchBaidu },
  sogou: { label: '搜狗', search: searchSogou },
  '360': { label: '360 搜索', search: search360 },
  bing: { label: 'Bing', search: searchBing },
  duckduckgo: { label: 'DuckDuckGo', search: searchDuckDuckGo },
  searxng: { label: 'SearXNG', search: searchSearxng }
};
const CN_SEARCH_ORDER = ['sogou', '360', 'baidu'];
const FOREIGN_SEARCH_ORDER = ['bing'];
const SEARCH_PROVIDERS = ['auto', ...CN_SEARCH_ORDER, ...FOREIGN_SEARCH_ORDER, 'duckduckgo', 'searxng'];
const SEARCH_COOLDOWN_MS = 10 * 60 * 1000;
const searchCooldowns = new Map();

const SEARCH_HEADERS = {
  'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8'
};
const SEARCH_MOBILE_HEADERS = {
  'user-agent': 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8'
};

function describeSearchError(err) {
  if (!err) return '未知错误';
  if (err.name === 'TimeoutError') return '请求超时';
  const code = err?.cause?.code || err?.code;
  const message = String(err.message || err);
  if (code && !message.includes(code)) return `${message} (${code})`;
  return message;
}

function buildSearchOrder(provider, fallback) {
  const autoOrder = [...CN_SEARCH_ORDER, ...FOREIGN_SEARCH_ORDER];
  if (provider === 'auto') {
    return (fallback === false ? autoOrder.slice(0, 1) : autoOrder).filter((key) => SEARCH_ENGINE_META[key]);
  }
  const order = fallback === false ? [provider] : [provider, ...autoOrder.filter((key) => key !== provider)];
  return [...new Set(order)].filter((key) => SEARCH_ENGINE_META[key]);
}

function assertSearchPage(html, label) {
  const head = String(html || '').slice(0, 5000);
  if (/anticaptcha|unusual traffic|recaptcha|hcaptcha/i.test(head) || /<title>[^<]*(?:安全验证|验证码|verification)/i.test(head)) {
    throw new Error(`${label} 触发验证`);
  }
  return html;
}

function normalizeSearchUrl(value, origin) {
  let url = decodeHtml(value).trim();
  if (url.startsWith('//')) url = `https:${url}`;
  if (url.startsWith('/')) url = `${origin}${url}`;
  return url;
}

function resolveResultUrl(value, base, origin) {
  const raw = normalizeSearchUrl(value, origin);
  try {
    const parsed = new URL(raw, base);
    const target = parsed.searchParams.get('url') || parsed.searchParams.get('u') || parsed.searchParams.get('pcurl');
    if (target && /^https?:/i.test(target)) return target;
    return parsed.href;
  } catch {
    return raw;
  }
}

function isVerticalResult(url) {
  try {
    return /^(?:image|video|map|pic)\.(?:baidu|so|sogou)\.com$/i.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

function isSearchLandingUrl(url) {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname;
    if (/(?:^|\.)sogou\.com$/i.test(host) && /^\/web\/(?:searchList\.jsp|$)/i.test(parsed.pathname)) return true;
    if (/(?:^|\.)so\.com$/i.test(host) && parsed.pathname === '/s') return true;
    if (/(?:^|\.)baidu\.com$/i.test(host) && parsed.pathname === '/s') return true;
  } catch {
    return false;
  }
  return false;
}

function pushSearchResult(out, item, limit) {
  if (out.length >= limit) return;
  const title = stripHtml(decodeHtml(item.title || '')).trim();
  const url = String(item.url || '').trim();
  if (!title || !/^https?:/i.test(url) || isVerticalResult(url) || isSearchLandingUrl(url)) return;
  if (/baidu\.com\/baidu\.php/i.test(url)) return;
  if (out.some((result) => result.url === url)) return;
  out.push({ title, url, snippet: stripHtml(decodeHtml(item.snippet || '')).trim() });
}

async function webSearch(query, count = 8) {
  const q = String(query || '').trim();
  if (!q) return '搜索词为空。';
  const settings = getSettings();
  const limit = Math.min(10, Math.max(1, Number(count) || 8));
  const search = settings.search || {};
  const provider = SEARCH_PROVIDERS.includes(search.provider) ? search.provider : 'auto';
  const fallback = search.fallbackBing !== false;
  const order = buildSearchOrder(provider, fallback);
  const tries = [];
  let results = [];
  let usedEngine = '';

  for (const key of order) {
    const meta = SEARCH_ENGINE_META[key];
    if (key === 'searxng' && !search.searxngUrl) {
      tries.push('SearXNG 未配置 URL');
      continue;
    }
    if ((searchCooldowns.get(key) || 0) > Date.now()) {
      tries.push(`${meta.label} 暂不可用`);
      continue;
    }
    try {
      const found = await meta.search(q, limit, search);
      tries.push(found.length ? `${meta.label} ${found.length} 条` : `${meta.label} 无结果`);
      if (found.length) {
        results = found;
        usedEngine = key;
        break;
      }
    } catch (err) {
      if (/触发验证/.test(err.message)) searchCooldowns.set(key, Date.now() + SEARCH_COOLDOWN_MS);
      tries.push(`${meta.label} 失败：${describeSearchError(err)}`);
    }
  }

  if (!results.length) {
    const detail = tries.length ? `（${tries.join('；')}）` : '';
    return `搜索失败：未获取到结果${detail}。请在「设置 → 搜索」切换搜索提供方或检查网络；当前环境可能访问搜索服务受限。不要编造搜索结果，请向用户说明联网受限。`;
  }
  const label = SEARCH_ENGINE_META[usedEngine]?.label || usedEngine;
  const source = usedEngine === order[0] ? label : `${label}（备用）`;
  return [
    `搜索：${q}`,
    `引擎：${source}`,
    `共 ${results.length} 条结果。引用时请使用原始链接。`,
    '',
    ...results.map((r, i) => `${i + 1}. ${stripHtml(decodeHtml(r.title))}\n   ${r.url}\n   ${truncate(stripHtml(decodeHtml(r.snippet)), 500)}`)
  ].join('\n');
}

async function searchSearxng(query, limit, search) {
  const base = search.searxngUrl.replace(/\/+$/, '');
  const url = new URL(base.endsWith('/search') ? base : `${base}/search`);
  url.searchParams.set('q', query);
  url.searchParams.set('format', 'json');
  const res = await fetch(url, {
    headers: { 'user-agent': 'CutiAIBrowser/1.0', ...(search.apiKey ? { authorization: `Bearer ${search.apiKey}` } : {}) },
    signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS)
  });
  if (!res.ok) throw new Error(`SearXNG 返回 ${res.status}`);
  const data = await res.json();
  return (data.results || []).slice(0, limit).map((r) => ({
    title: r.title || r.url,
    url: r.url,
    snippet: r.content || ''
  }));
}

async function searchDuckDuckGo(query, limit) {
  const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
  const res = await fetch(url, {
    headers: {
      'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36',
      'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8'
    },
    signal: AbortSignal.timeout(SEARCH_DDG_TIMEOUT_MS)
  });
  if (!res.ok) throw new Error(`DuckDuckGo 返回 ${res.status}`);
  return parseDuckDuckGo(await res.text(), limit);
}

async function searchBing(query, limit) {
  const res = await fetch(`https://www.bing.com/search?q=${encodeURIComponent(query)}&setlang=zh-CN`, {
    headers: {
      'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36',
      'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8'
    },
    signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS)
  });
  if (!res.ok) throw new Error(`Bing 返回 ${res.status}`);
  const html = await res.text();
  const out = [];
  const blockRe = /<li class="b_algo"[\s\S]*?<\/li>/g;
  const blocks = html.match(blockRe) || [];
  for (const block of blocks) {
    const link = block.match(/<h2[^>]*>\s*<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!link) continue;
    const snippet = block.match(/<p[^>]*>([\s\S]*?)<\/p>/);
    out.push({ url: link[1], title: stripHtml(link[2]), snippet: stripHtml(snippet?.[1] || '') });
    if (out.length >= limit) break;
  }
  return out;
}

async function searchSogou(query, limit) {
  const res = await fetch(`https://m.sogou.com/web/searchList.jsp?keyword=${encodeURIComponent(query)}`, {
    headers: SEARCH_MOBILE_HEADERS,
    signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS)
  });
  if (!res.ok) throw new Error(`搜狗返回 ${res.status}`);
  return parseSogou(assertSearchPage(await res.text(), '搜狗'), limit);
}

function parseSogou(html, limit) {
  const out = [];
  let blocks = html.split(/<div[^>]+react_card_root="1"[^>]*>/i).slice(1);
  if (blocks.length < 2) {
    blocks = html.split(/<div[^>]+class="[^"]*(?:vrwrap|rb)[^"]*"[^>]*>/i).slice(1);
  }
  for (const block of blocks) {
    if (out.length >= limit) break;
    const link = block.match(/<a[^>]+href="([^"]+)"[^>]*>\s*<h3[^>]*>([\s\S]*?)<\/h3>/i)
      || block.match(/<h3[^>]*>[\s\S]*?<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    if (!link) continue;
    const url = resolveResultUrl(link[1], 'https://m.sogou.com/web/', 'https://m.sogou.com');
    if (!/^https?:/i.test(url)) continue;
    const snippet = block.match(/<div[^>]+class="[^"]*(?:summary|clamp2|text-layout|space-txt|str_info)[^"]*"[^>]*>([\s\S]*?)<\/div>/i)
      || block.match(/<p[^>]+class="[^"]*(?:summary|str_info)[^"]*"[^>]*>([\s\S]*?)<\/p>/i);
    pushSearchResult(out, { title: link[2], url, snippet: snippet?.[1] || '' }, limit);
  }
  return out;
}

async function search360(query, limit) {
  const res = await fetch(`https://m.so.com/s?q=${encodeURIComponent(query)}`, {
    headers: SEARCH_MOBILE_HEADERS,
    signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS)
  });
  if (!res.ok) throw new Error(`360 搜索返回 ${res.status}`);
  return parse360(assertSearchPage(await res.text(), '360 搜索'), limit);
}

function parse360(html, limit) {
  const out = [];
  const blocks = html.split(/<div[^>]+class="[^"]*\bres-list\b[^"]*"[^>]*>/i).slice(1);
  for (const block of blocks) {
    if (out.length >= limit) break;
    const link = block.match(/<a[^>]+href="([^"]+)"[^>]*>\s*<h3[^>]*>([\s\S]*?)<\/h3>/i)
      || block.match(/<h3[^>]*>[\s\S]*?<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    if (!link) continue;
    const url = resolveResultUrl(link[1], 'https://m.so.com/', 'https://m.so.com');
    if (!/^https?:/i.test(url)) continue;
    const snippet = block.match(/<div[^>]+class="[^"]*\bsummary\b[^"]*"[^>]*>([\s\S]*?)<\/div>/i)
      || block.match(/<p[^>]+class="[^"]*res-desc[^"]*"[^>]*>([\s\S]*?)<\/p>/i);
    pushSearchResult(out, { title: link[2], url, snippet: snippet?.[1] || '' }, limit);
  }
  return out;
}

async function searchBaidu(query, limit) {
  const res = await fetch(`https://m.baidu.com/s?word=${encodeURIComponent(query)}`, {
    headers: SEARCH_MOBILE_HEADERS,
    signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS)
  });
  if (!res.ok) throw new Error(`百度返回 ${res.status}`);
  return parseBaidu(assertSearchPage(await res.text(), '百度'), limit);
}

function parseBaidu(html, limit) {
  const out = [];
  const re = /<h3[^>]*>([\s\S]*?)<\/h3>/gi;
  const junk = /^(相关搜索|大家还在搜|百度热搜|为您推荐|查看更多)/;
  let m;
  while ((m = re.exec(html)) !== null && out.length < limit) {
    const before = html.slice(Math.max(0, m.index - 1200), m.index);
    const after = html.slice(m.index + m[0].length, m.index + m[0].length + 3000);
    const linkInTitle = m[1].match(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    const beforeLinks = before.match(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/ig);
    const lastBefore = beforeLinks && beforeLinks.length
      ? beforeLinks[beforeLinks.length - 1].match(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i)
      : null;
    const linkAfter = after.match(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    const link = linkInTitle || lastBefore || linkAfter;
    if (!link) continue;
    const url = resolveResultUrl(link[1], 'https://m.baidu.com/', 'https://m.baidu.com');
    const title = stripHtml(decodeHtml(linkInTitle ? linkInTitle[2] : m[1] || link[2] || '')).trim();
    if (!title || junk.test(title) || /^javascript:/i.test(url) || /^#/.test(url)) continue;
    if (!/^https?:/i.test(url)) continue;
    const snippet = after.match(/<div[^>]+class="[^"]*(?:c-abstract|content-right|summary|cos-text-subtitle|cos-line-clamp)[^"]*"[^>]*>([\s\S]*?)<\/div>/i)
      || after.match(/<span[^>]+class="[^"]*(?:content-right|c-abstract)[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
    pushSearchResult(out, { title, url, snippet: snippet?.[1] || '' }, limit);
  }
  return out;
}

function parseDuckDuckGo(html, limit) {
  const out = [];
  const blocks = html.split(/<div[^>]+class="[^"]*result[^"]*"[^>]*>/i);
  const re = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:<a[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/a>|<div[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/div>)?/gi;
  let m;
  while ((m = re.exec(html)) !== null && out.length < limit) {
    let url = decodeHtml(m[1]);
    if (url.includes('uddg=')) {
      try {
        const u = new URL(url, 'https://duckduckgo.com');
        url = u.searchParams.get('uddg') || url;
      } catch { /* keep */ }
    }
    if (url.includes('duckduckgo.com/y.js') || url.startsWith('https://duckduckgo.com/?')) continue;
    out.push({ title: stripHtml(m[2]), url, snippet: stripHtml(m[3] || m[4] || '') });
  }
  return out;
}

function decodeHtml(value) {
  return String(value || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      try { return String.fromCodePoint(parseInt(hex, 16)); } catch { return ''; }
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      try { return String.fromCodePoint(Number(dec)); } catch { return ''; }
    })
    .replace(/&nbsp;/g, ' ')
    .replace(/&ensp;/g, ' ')
    .replace(/&emsp;/g, ' ')
    .replace(/&mdash;/g, '—')
    .replace(/&ndash;/g, '–')
    .replace(/&hellip;/g, '…')
    .replace(/&middot;/g, '·')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

async function readWebpage(url) {
  let target;
  try {
    target = new URL(String(url || '').trim());
    if (!['http:', 'https:'].includes(target.protocol)) throw new Error('仅支持 http/https');
  } catch {
    return '无效的 URL。';
  }
  try {
    const res = await fetch(target, {
      headers: {
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36',
        accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5'
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(30000)
    });
    if (!res.ok) return `抓取失败：HTTP ${res.status}`;
    const type = res.headers.get('content-type') || '';
    if (!/text\/|html|xml|json/i.test(type)) return `内容类型 ${type} 不是可读文本，跳过。`;
    const buffer = Buffer.from(await res.arrayBuffer());
    let text;
    const charset = (type.match(/charset=([\w-]+)/i) || [])[1] || 'utf-8';
    try { text = new TextDecoder(charset).decode(buffer); } catch { text = buffer.toString('utf8'); }
    if (/html/i.test(type)) text = stripHtml(text);
    const title = (buffer.toString('utf8').match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '';
    return [
      `URL: ${res.url}`,
      title ? `标题: ${stripHtml(title)}` : '',
      '',
      truncate(text.trim(), 18000)
    ].filter((line) => line !== undefined).join('\n');
  } catch (err) {
    return `抓取失败：${err.message}`;
  }
}

function listFiles(workspaceDir, rel = '.', depth = 2) {
  const root = resolveWithin(workspaceDir, rel);
  if (!fs.existsSync(root)) return `目录不存在：${rel}`;
  const lines = [];
  const walk = (dir, level) => {
    if (level > depth) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    entries.sort((a, b) => (a.isDirectory() === b.isDirectory() ? a.name.localeCompare(b.name) : a.isDirectory() ? -1 : 1));
    for (const entry of entries) {
      if (entry.name === '.cuti.json') continue;
      if (entry.isDirectory() && SKIP_DIRS.has(entry.name)) continue;
      const abs = path.join(dir, entry.name);
      const relPath = path.relative(workspaceDir, abs).replace(/\\/g, '/');
      let size = '';
      try { size = entry.isDirectory() ? '' : ` · ${formatBytes(fs.statSync(abs).size)}`; } catch { /* ignore */ }
      lines.push(`${'  '.repeat(level - 1)}${entry.isDirectory() ? '▸' : '·'} ${relPath}${size}`);
      if (entry.isDirectory() && level < depth) walk(abs, level + 1);
    }
  };
  walk(root, 1);
  return lines.length ? `工作区文件（${rel}）：\n${lines.join('\n')}` : '目录为空。';
}

function readFile(workspaceDir, rel) {
  if (!rel) return '缺少文件路径。';
  const abs = resolveWithin(workspaceDir, rel);
  if (!fs.existsSync(abs)) return `文件不存在：${rel}`;
  const stat = fs.statSync(abs);
  if (stat.isDirectory()) return '目标是一个目录，请使用 list_files。';
  if (stat.size > 2 * 1024 * 1024) return `文件过大（${formatBytes(stat.size)}），超过 2MB 读取上限。`;
  try {
    return `文件：${rel}\n\n${fs.readFileSync(abs, 'utf8')}`;
  } catch (err) {
    return `读取失败：${err.message}`;
  }
}

function writeFile(workspaceDir, rel, content) {
  if (!rel) return '缺少文件路径。';
  if (String(content ?? '').length > 5 * 1024 * 1024) return '内容超过 5MB 上限。';
  const abs = resolveWithin(workspaceDir, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const existed = fs.existsSync(abs);
  fs.writeFileSync(abs, String(content ?? ''), 'utf8');
  return `已${existed ? '覆盖' : '创建'}文件：${rel}（${formatBytes(Buffer.byteLength(String(content ?? '')))}）`;
}

function editFile(workspaceDir, rel, oldText, newText) {
  if (!rel) return '缺少文件路径。';
  const abs = resolveWithin(workspaceDir, rel);
  if (!fs.existsSync(abs)) return `文件不存在：${rel}`;
  const source = fs.readFileSync(abs, 'utf8');
  if (!oldText) return 'old_text 不能为空。';
  const first = source.indexOf(oldText);
  if (first < 0) return '未找到 old_text。请先 read_file 核对精确文本（包括缩进）。';
  const second = source.indexOf(oldText, first + oldText.length);
  if (second >= 0) return 'old_text 在文件中出现多次，请提供更多上下文使其唯一。';
  fs.writeFileSync(abs, source.slice(0, first) + String(newText ?? '') + source.slice(first + oldText.length), 'utf8');
  return `已编辑文件：${rel}`;
}

function sendFile(workspaceDir, args = {}) {
  const requested = String(args.path || '').trim();
  if (!requested) return { output: '缺少文件路径。', status: 'error' };
  let abs;
  try {
    abs = resolveWithin(workspaceDir, requested);
  } catch (err) {
    return { output: `无法发送：${err.message}`, status: 'error' };
  }
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    return { output: `文件不存在：${requested}。请先创建文件，再调用 send_file。`, status: 'error' };
  }
  const stat = fs.statSync(abs);
  if (stat.size > 50 * 1024 * 1024) {
    return { output: `文件超过 50MB，无法发送：${requested}`, status: 'error' };
  }
  const relativePath = path.relative(workspaceDir, abs).replace(/\\/g, '/');
  const file = {
    path: relativePath,
    name: path.basename(abs),
    size: stat.size,
    mime: mimeType(abs),
    title: String(args.title || '').trim(),
    note: String(args.note || '').trim()
  };
  return {
    output: `已发送文件给用户：${relativePath}（${formatBytes(stat.size)}）。文件现在会显示在对话中。`,
    files: [file]
  };
}

function runCommand(workspaceDir, command, timeoutSec = 60, shell = 'auto') {
  const line = String(command || '').trim();
  if (!line) return '命令为空。';
  if (line.length > 100000) return '命令过长。';
  const timeout = Math.min(300, Math.max(3, Number(timeoutSec) || 60)) * 1000;
  const spec = shellSpec(line, shell);
  const env = { ...process.env, ...(spec.env || {}) };
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    const proc = spawn(spec.file, spec.args, {
      cwd: workspaceDir,
      windowsHide: true,
      env
    });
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
        '',
        '--- 已捕获输出 ---',
        truncate(stdout, 4000),
        truncate(stderr, 4000)
      ].join('\n'));
    }, timeout);

    proc.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
      if (stdout.length > 60000) stdout = stdout.slice(0, 60000);
    });
    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
      if (stderr.length > 30000) stderr = stderr.slice(0, 30000);
    });
    proc.on('error', (err) => {
      const hint = err.code === 'ENOENT'
        ? `未找到命令解释器「${spec.file}」。请确认它已安装并加入 PATH，或改用其他 shell。`
        : err.message;
      finish(`无法启动命令：${hint}`);
    });
    proc.on('close', (code) => {
      const parts = [`命令：${line}`, `Shell：${spec.label}`, `退出码：${code}`];
      if (stdout.trim()) parts.push('', '--- stdout ---', truncate(stdout.trim(), 20000));
      if (stderr.trim()) parts.push('', '--- stderr ---', truncate(stderr.trim(), 12000));
      if (!stdout.trim() && !stderr.trim()) parts.push('(无输出)');
      finish(parts.join('\n'));
    });
  });
}

function shellSpec(command, requested) {
  const choice = ['auto', 'powershell', 'pwsh', 'cmd', 'bash', 'sh'].includes(String(requested || '').toLowerCase())
    ? String(requested || '').toLowerCase()
    : 'auto';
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
  const bash = fs.existsSync('/bin/bash') ? '/bin/bash' : '/bin/sh';
  return {
    label: bash.endsWith('bash') ? 'bash' : 'sh',
    file: bash,
    args: ['-lc', command],
    env: process.env.LANG ? {} : { LANG: 'C.UTF-8' }
  };
}

async function academicSearch(query, limit = 6) {
  const q = String(query || '').trim();
  if (!q) return '搜索词为空。';
  const n = Math.min(10, Math.max(1, Number(limit) || 6));
  try {
    const url = new URL('https://api.semanticscholar.org/graph/v1/paper/search');
    url.searchParams.set('query', q);
    url.searchParams.set('limit', String(n));
    url.searchParams.set('fields', 'title,authors,year,venue,abstract,url,citationCount,externalIds');
    const res = await fetch(url, {
      headers: { 'user-agent': 'CutiAIBrowser/1.0' },
      signal: AbortSignal.timeout(25000)
    });
    if (!res.ok) throw new Error(`Semantic Scholar ${res.status}`);
    const data = await res.json();
    const papers = Array.isArray(data.data) ? data.data : [];
    if (!papers.length) return `没有找到与「${q}」相关的论文。`;
    return [
      `学术搜索：${q}`,
      ...papers.map((p, i) => {
        const authors = (p.authors || []).map((a) => a.name).slice(0, 6).join(', ');
        const doi = p.externalIds?.DOI ? ` · DOI ${p.externalIds.DOI}` : '';
        return `${i + 1}. ${p.title} (${p.year || 'n.d.'})\n   作者：${authors || '未提供'}\n   来源：${p.venue || '未提供'} · 被引 ${p.citationCount ?? 0}${doi}\n   ${p.url || ''}\n   摘要：${truncate(p.abstract || '无摘要', 700)}`;
      })
    ].join('\n');
  } catch (err) {
    return `学术搜索失败：${err.message}。不要编造论文信息，请说明检索不可用。`;
  }
}

async function generateImageTool(args, ctx) {
  try {
    const result = await generateImages({
      prompt: args.prompt,
      size: args.size,
      count: args.count,
      workspaceDir: ctx.workspaceDir,
      conversationId: ctx.conversationId,
      saveSubdir: 'images'
    });
    const scope = ctx.conversationId || '_studio';
    const lines = [result.note, '已保存：'];
    for (const file of result.files) {
      const url = `/api/workspace-file?scope=${encodeURIComponent(scope)}&path=${encodeURIComponent(file.relativePath)}`;
      lines.push(`- ${file.relativePath}\n  ![${file.name}](${url})`);
    }
    return lines.join('\n');
  } catch (err) {
    return `图片生成失败：${err.message}`;
  }
}


