import fs from 'node:fs';
import path from 'node:path';
import {
  DATA_DIR, CONVERSATIONS_DIR, DECKS_DIR, RESEARCH_DIR, DEFAULT_WORKSPACE_ROOT,
  ensureDirs, STUDIO_DIR_NAME
} from './paths.js';
import {
  now, uid, safeName, slugDate, dayKey, resolveWithin, stripMarkdown, truncate, parseLocalDateTime
} from './util.js';
import { CATALOG } from './plugin-catalog.js';
import { RUNTIME, mobileSettingsDefaults, normalizeMobileSettings } from './runtime.js';

const clone = (value) => JSON.parse(JSON.stringify(value));

const DEFAULTS = {
  settings: {
    version: 1,
    providers: [],
    activeProviderId: '',
    activeModel: '',
    workspaceRoot: DEFAULT_WORKSPACE_ROOT,
    pythonPath: RUNTIME.python || 'python',
    search: { provider: 'auto', fallbackBing: true, searxngUrl: '', apiKey: '' },
    notifications: { enabled: true, dailyDigest: true, desktop: false, pluginRecommend: true },
    context: {
      maxHistory: RUNTIME.maxHistoryDefault,
      maxContext: RUNTIME.contextDefault,
      contextOverflow: 'compress',
      thinking: 'standard',
      temperature: 0.7,
      toolRounds: { ...RUNTIME.maxToolRounds },
      modeToolRounds: { ...RUNTIME.maxModeToolRounds }
    },
    ui: { sidebarCollapsed: false, workGroupCollapsible: false, theme: 'light' },
    ...mobileSettingsDefaults()
  },
  cutiai: { systemPrompt: '', memoryEnabled: true, memories: [] },
  plugins: {
    enabled: {},
    credentials: {},
    customSkills: [],
    mcpServers: []
  },
  workbench: { custom: [] },
  tasks: { items: [] },
  notifications: { items: [], lastDigest: '', readAt: '' },
  usage: { events: [] },
  decks: { items: [] },
  research: { items: [] },
  conversations: { items: [] }
};

const FILES = {
  settings: path.join(DATA_DIR, 'settings.json'),
  cutiai: path.join(DATA_DIR, 'cutiai.json'),
  plugins: path.join(DATA_DIR, 'plugins.json'),
  workbench: path.join(DATA_DIR, 'workbench.json'),
  tasks: path.join(DATA_DIR, 'tasks.json'),
  notifications: path.join(DATA_DIR, 'notifications.json'),
  usage: path.join(DATA_DIR, 'usage.json'),
  decks: path.join(DATA_DIR, 'decks.json'),
  research: path.join(DATA_DIR, 'research.json'),
  conversations: path.join(DATA_DIR, 'conversations.json')
};

const cache = new Map();

function deepMerge(base, patch) {
  if (Array.isArray(patch)) return clone(patch);
  if (patch && typeof patch === 'object' && !Array.isArray(patch)) {
    const out = { ...(base && typeof base === 'object' && !Array.isArray(base) ? base : {}) };
    for (const [key, value] of Object.entries(patch)) {
      out[key] = deepMerge(out[key], value);
    }
    return out;
  }
  return patch === undefined ? base : patch;
}

function read(name) {
  if (cache.has(name)) return cache.get(name);
  let data;
  try {
    data = JSON.parse(fs.readFileSync(FILES[name], 'utf8'));
  } catch {
    data = clone(DEFAULTS[name]);
    write(name, data);
  }
  cache.set(name, data);
  return data;
}

function write(name, data) {
  cache.set(name, data);
  fs.mkdirSync(path.dirname(FILES[name]), { recursive: true });
  fs.writeFileSync(FILES[name], JSON.stringify(data, null, 2), 'utf8');
  return data;
}

function refresh(name) {
  cache.delete(name);
  return read(name);
}

function normalizeBaseUrl(value) {
  return String(value || '').trim().replace(/\/+$/, '');
}

export const CREATION_MODES = ['ppt', 'docs', 'research'];

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function normalizeContext(context) {
  const source = context && typeof context === 'object' ? context : {};
  const toolRounds = source.toolRounds && typeof source.toolRounds === 'object' ? source.toolRounds : {};
  const modeToolRounds = source.modeToolRounds && typeof source.modeToolRounds === 'object' ? source.modeToolRounds : {};
  if (!['fast', 'standard', 'deep'].includes(source.thinking)) source.thinking = 'standard';
  source.maxHistory = clampNumber(source.maxHistory, 6, 100, RUNTIME.maxHistoryDefault);
  source.maxContext = clampNumber(source.maxContext, 4000, 10000000, RUNTIME.contextDefault);
  if (!['stop', 'compress', 'search'].includes(source.contextOverflow)) source.contextOverflow = 'compress';
  const temperature = Number(source.temperature);
  source.temperature = Number.isFinite(temperature) ? Math.min(2, Math.max(0, temperature)) : 0.7;
  source.toolRounds = {
    fast: clampNumber(toolRounds.fast, 2, 200, RUNTIME.maxToolRounds.fast),
    standard: clampNumber(toolRounds.standard, 4, 200, RUNTIME.maxToolRounds.standard),
    deep: clampNumber(toolRounds.deep, 4, 300, RUNTIME.maxToolRounds.deep)
  };
  source.modeToolRounds = {
    ppt: clampNumber(modeToolRounds.ppt, 8, 300, RUNTIME.maxModeToolRounds.ppt),
    docs: clampNumber(modeToolRounds.docs, 8, 300, RUNTIME.maxModeToolRounds.docs),
    research: clampNumber(modeToolRounds.research, 8, 300, RUNTIME.maxModeToolRounds.research)
  };
  delete source.maxToolRounds;
  return source;
}

function workspaceRootOf(settings) {
  let root = String(settings.workspaceRoot || '').trim();
  if (!root) root = DEFAULT_WORKSPACE_ROOT;
  if (!path.isAbsolute(root)) root = path.resolve(DEFAULT_WORKSPACE_ROOT, '..', root);
  try {
    fs.mkdirSync(root, { recursive: true });
    fs.mkdirSync(path.join(root, STUDIO_DIR_NAME), { recursive: true });
  } catch {
    root = DEFAULT_WORKSPACE_ROOT;
    fs.mkdirSync(root, { recursive: true });
    fs.mkdirSync(path.join(root, STUDIO_DIR_NAME), { recursive: true });
  }
  return root;
}

export function getSettings() {
  const raw = read('settings');
  const merged = deepMerge(DEFAULTS.settings, raw);
  if (!Array.isArray(merged.providers)) merged.providers = [];
  merged.providers = merged.providers
    .filter((p) => p && p.id !== 'demo')
    .map((p) => ({
      ...p,
      baseUrl: normalizeBaseUrl(p.baseUrl),
      model: String(p.model || '').trim(),
      models: Array.isArray(p.models) ? p.models.filter(Boolean) : [],
      contextWindow: Number(p.contextWindow) > 0 ? Math.round(Number(p.contextWindow)) : 0
    }));
  if (!merged.providers.length) {
    merged.activeProviderId = '';
    merged.activeModel = '';
  } else if (!merged.providers.some((p) => p.id === merged.activeProviderId)) {
    merged.activeProviderId = merged.providers[0].id;
    merged.activeModel = merged.providers[0].model || merged.providers[0].models[0] || '';
  }
  const activeProvider = merged.providers.find((p) => p.id === merged.activeProviderId);
  if (activeProvider && !merged.activeModel) {
    merged.activeModel = activeProvider.model || activeProvider.models[0] || '';
  }
  merged.context = normalizeContext(merged.context);
  merged.mobile = normalizeMobileSettings(merged.mobile);
  merged.workspaceRoot = workspaceRootOf(merged);
  return merged;
}

export function publicSettings() {
  const settings = getSettings();
  return {
    ...settings,
    providers: settings.providers.map((p) => {
      const { apiKey, ...rest } = p;
      return { ...rest, hasKey: Boolean(apiKey), apiKey: '' };
    })
  };
}

export function updateSettings(patch = {}) {
  const current = getSettings();
  const incoming = deepMerge(current, patch);

  if (Array.isArray(patch.providers)) {
    const oldById = new Map(current.providers.map((p) => [p.id, p]));
    incoming.providers = patch.providers.map((p) => {
      const old = oldById.get(p.id) || {};
      let apiKey = old.apiKey || '';
      if (Object.prototype.hasOwnProperty.call(p, 'apiKey') && p.apiKey) apiKey = p.apiKey;
      if (p.clearApiKey) apiKey = '';
      const { clearApiKey, hasKey, ...rest } = p;
      return {
        ...old,
        ...rest,
        id: p.id || old.id || uid('provider-'),
        apiKey,
        baseUrl: normalizeBaseUrl(p.baseUrl ?? old.baseUrl),
        models: Array.isArray(p.models) ? p.models.filter(Boolean) : old.models || []
      };
    });
    if (!incoming.providers.length) {
      incoming.activeProviderId = '';
      incoming.activeModel = '';
    } else if (incoming.activeProviderId && !incoming.providers.some((p) => p.id === incoming.activeProviderId)) {
      incoming.activeProviderId = incoming.providers[0].id;
    }
  }

  if (patch.workspaceRoot) incoming.workspaceRoot = workspaceRootOf(incoming);
  incoming.context = normalizeContext(incoming.context);
  incoming.mobile = normalizeMobileSettings(incoming.mobile);
  const active = incoming.providers.find((p) => p.id === incoming.activeProviderId) || incoming.providers[0];
  if (!active) {
    incoming.activeProviderId = '';
    incoming.activeModel = '';
  } else {
    if (!incoming.activeProviderId) incoming.activeProviderId = active.id;
    if (!incoming.activeModel) incoming.activeModel = active.model || active.models[0] || '';
  }
  if (patch.ui?.sidebarCollapsed !== undefined) {
    incoming.ui.sidebarCollapsed = Boolean(patch.ui.sidebarCollapsed);
  }
  if (patch.ui?.workGroupCollapsible !== undefined) {
    incoming.ui.workGroupCollapsible = Boolean(patch.ui.workGroupCollapsible);
  }
  if (patch.ui?.theme !== undefined) {
    const theme = String(patch.ui.theme);
    incoming.ui.theme = ['light', 'dark', 'system'].includes(theme) ? theme : 'light';
  }
  write('settings', incoming);
  return publicSettings();
}

export function getProvider(id, model) {
  const settings = getSettings();
  const provider = settings.providers.find((p) => p.id === id)
    || settings.providers.find((p) => p.id === settings.activeProviderId)
    || settings.providers[0]
    || null;
  return { provider, model: model || provider?.model || provider?.models?.[0] || '' };
}

export function getCutiAI() {
  const data = deepMerge(DEFAULTS.cutiai, read('cutiai'));
  data.memoryEnabled = data.memoryEnabled !== false;
  if (!Array.isArray(data.memories)) data.memories = [];
  return data;
}

export function saveCutiAI(patch = {}) {
  const data = deepMerge(getCutiAI(), patch);
  data.memoryEnabled = data.memoryEnabled !== false;
  data.memories = Array.isArray(data.memories) ? data.memories : [];
  return write('cutiai', data);
}

export function addMemory(text, source = 'manual') {
  const data = getCutiAI();
  const value = truncate(String(text || '').trim(), 4000);
  if (!value) throw new Error('记忆内容不能为空');

  const duplicate = data.memories.find((m) => String(m.text || '').trim() === value);
  if (duplicate) {
    duplicate.source = source;
    duplicate.updatedAt = now();
    data.memories = [duplicate, ...data.memories.filter((m) => m.id !== duplicate.id)];
    write('cutiai', data);
    return duplicate;
  }

  const memory = {
    id: uid('mem-'),
    text: value,
    source,
    createdAt: now()
  };
  data.memories.unshift(memory);
  data.memories = data.memories.slice(0, 200);
  write('cutiai', data);
  return memory;
}

export function updateMemory(id, text) {
  const data = getCutiAI();
  const memory = data.memories.find((m) => m.id === id);
  if (!memory) throw new Error('记忆不存在');
  const value = truncate(String(text || '').trim(), 4000);
  if (!value) throw new Error('记忆内容不能为空');
  memory.text = value;
  memory.updatedAt = now();
  write('cutiai', data);
  return memory;
}

export function removeMemory(id) {
  const data = getCutiAI();
  data.memories = data.memories.filter((m) => m.id !== id);
  return write('cutiai', data);
}

export function getPluginsData() {
  const data = deepMerge(DEFAULTS.plugins, read('plugins'));
  data.enabled = data.enabled && typeof data.enabled === 'object' ? data.enabled : {};
  data.credentials = data.credentials && typeof data.credentials === 'object' ? data.credentials : {};
  data.customSkills = Array.isArray(data.customSkills) ? data.customSkills : [];
  data.mcpServers = Array.isArray(data.mcpServers) ? data.mcpServers : [];
  return data;
}

export function savePluginsData(patch = {}) {
  const data = deepMerge(getPluginsData(), patch);
  return write('plugins', data);
}

export function togglePlugin(id, enabled) {
  const data = getPluginsData();
  data.enabled[id] = Boolean(enabled);
  write('plugins', data);
  return data;
}

export function setPluginCredentials(id, values = {}) {
  const data = getPluginsData();
  const current = data.credentials[id] && typeof data.credentials[id] === 'object' ? data.credentials[id] : {};
  data.credentials[id] = { ...current, ...values };
  write('plugins', data);
  return data;
}

export function clearPluginCredentials(id) {
  const data = getPluginsData();
  delete data.credentials[id];
  write('plugins', data);
  return data;
}

export function defaultPluginIds() {
  const data = getPluginsData();
  const ids = CATALOG
    .filter((item) => data.enabled[item.id] !== false)
    .map((item) => item.id);
  for (const skill of data.customSkills) {
    if (data.enabled[skill.id] !== false) ids.push(skill.id);
  }
  for (const server of data.mcpServers) {
    const id = `mcp:${server.id}`;
    if (server.enabled !== false && data.enabled[id] !== false) ids.push(id);
  }
  return [...new Set(ids)];
}

export function getWorkbench() {
  const data = deepMerge(DEFAULTS.workbench, read('workbench'));
  data.custom = Array.isArray(data.custom) ? data.custom : [];
  return data;
}

export function saveWorkbench(data) {
  return write('workbench', { custom: Array.isArray(data.custom) ? data.custom : [] });
}

export function getStudioDir() {
  const root = getSettings().workspaceRoot;
  const dir = path.join(root, STUDIO_DIR_NAME);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function workspaceDirFor(conversationId, create = false) {
  if (conversationId === STUDIO_DIR_NAME) return getStudioDir();
  const conv = getConversation(conversationId);
  if (!conv) throw new Error('对话不存在');
  if (create) fs.mkdirSync(conv.workspaceDir, { recursive: true });
  return conv.workspaceDir;
}

export function createConversation({ title = '', providerId, model, mode = '', pluginIds } = {}) {
  const settings = getSettings();
  const id = shortConversationId();
  const root = settings.workspaceRoot;
  const folder = `${slugDate()}-${safeName(title || '新对话', 'chat')}-${id.slice(0, 4)}`;
  const workspaceDir = path.join(root, folder);
  fs.mkdirSync(workspaceDir, { recursive: true });
  fs.writeFileSync(path.join(workspaceDir, '.cuti.json'), JSON.stringify({
    version: 1,
    conversationId: id,
    title: title || '新对话',
    createdAt: now()
  }, null, 2), 'utf8');

  const provider = settings.providers.find((p) => p.id === (providerId || settings.activeProviderId)) || settings.providers[0] || null;
  const conversation = {
    id,
    title: title || '新对话',
    createdAt: now(),
    updatedAt: now(),
    preview: '',
    messageCount: 0,
    workspaceDir,
    workspaceName: folder,
    providerId: provider?.id || '',
    model: model || provider?.model || provider?.models?.[0] || '',
    mode: CREATION_MODES.includes(String(mode || '')) ? String(mode) : '',
    pluginIds: Array.isArray(pluginIds) && pluginIds.length ? pluginIds : defaultPluginIds(),
    pinned: false,
    archived: false,
    messages: []
  };
  saveConversation(conversation, true);
  return conversation;
}

function shortConversationId() {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

/* ------------------------------ conversation branches ------------------------------ */

function ensureMessageId(message) {
  if (message && typeof message === 'object' && !message.id) message.id = uid('msg-');
  return message;
}

function buildTreeFromMessages(messages = []) {
  const nodes = [];
  const seen = new Set();
  let parentId = null;
  for (const message of messages) {
    if (!message || typeof message !== 'object') continue;
    ensureMessageId(message);
    if (seen.has(String(message.id))) message.id = uid('msg-');
    const id = String(message.id);
    seen.add(id);
    nodes.push({ id, parentId, message });
    parentId = id;
  }
  return { version: 1, activeLeafId: parentId || '', nodes };
}

function normalizeStoredTree(rawTree) {
  if (!rawTree || !Array.isArray(rawTree.nodes) || !rawTree.nodes.length) return null;
  const nodes = [];
  const seen = new Set();
  for (const entry of rawTree.nodes) {
    if (!entry || !entry.message || typeof entry.message !== 'object') continue;
    ensureMessageId(entry.message);
    const id = String(entry.message.id);
    if (seen.has(id)) continue;
    seen.add(id);
    nodes.push({
      id,
      parentId: entry.parentId ? String(entry.parentId) : null,
      message: entry.message
    });
  }
  if (!nodes.length) return null;
  const activeLeafId = rawTree.activeLeafId && seen.has(String(rawTree.activeLeafId))
    ? String(rawTree.activeLeafId)
    : nodes[nodes.length - 1].id;
  return { version: 1, activeLeafId, nodes };
}

function treeIndex(tree) {
  const byId = new Map();
  const children = new Map();
  for (const node of tree.nodes || []) {
    byId.set(node.id, node);
    const key = node.parentId || '';
    if (!children.has(key)) children.set(key, []);
    children.get(key).push(node);
  }
  return { byId, children };
}

function pathFromTree(tree) {
  const { byId } = treeIndex(tree);
  const path = [];
  const seen = new Set();
  let node = byId.get(tree.activeLeafId) || null;
  while (node && !seen.has(node.id)) {
    seen.add(node.id);
    path.push(node.message);
    node = node.parentId ? byId.get(node.parentId) || null : null;
  }
  return path.reverse();
}

function resolveActiveTree(tree, fallbackMessages = []) {
  const { byId } = treeIndex(tree);
  if (!byId.has(tree.activeLeafId)) {
    const last = tree.nodes[tree.nodes.length - 1];
    tree.activeLeafId = last ? last.id : '';
  }
  const path = pathFromTree(tree);
  return path.length ? tree : buildTreeFromMessages(fallbackMessages);
}

function syncBranchTree(conversation, messages = []) {
  const tree = normalizeStoredTree(conversation.branchTree) || { version: 1, activeLeafId: '', nodes: [] };
  const nodes = tree.nodes;
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const pathIds = new Set();
  let parentId = null;
  for (const message of messages) {
    if (!message || typeof message !== 'object') continue;
    ensureMessageId(message);
    let id = String(message.id);
    if (pathIds.has(id)) {
      message.id = uid('msg-');
      id = String(message.id);
    }
    pathIds.add(id);
    const existing = byId.get(id);
    if (existing) {
      existing.message = message;
    } else {
      const node = { id, parentId, message };
      nodes.push(node);
      byId.set(id, node);
    }
    parentId = id;
  }
  return { version: 1, activeLeafId: parentId || '', nodes };
}

export function branchInfoForConversation(conversation) {
  if (!conversation) return {};
  const tree = normalizeStoredTree(conversation.branchTree)
    || buildTreeFromMessages(conversation.messages || []);
  if (!tree.nodes.length) return {};
  const { children } = treeIndex(tree);
  const activeIds = new Set(
    (conversation.messages || []).map((message) => String(message?.id || '')).filter(Boolean)
  );
  const info = {};
  for (const node of tree.nodes) {
    if (node.message?.role !== 'user' || !activeIds.has(node.id)) continue;
    const siblings = (children.get(node.parentId || '') || [])
      .filter((item) => item.message?.role === 'user');
    if (siblings.length <= 1) continue;
    const index = siblings.findIndex((item) => item.id === node.id);
    if (index < 0) continue;
    info[node.id] = { index: index + 1, total: siblings.length };
  }
  return info;
}

export function forkConversation(sourceId, { messageId } = {}) {
  const source = getConversation(sourceId);
  if (!source) return { error: 'not_found' };
  const messages = Array.isArray(source.messages) ? source.messages : [];
  const index = messages.findIndex((message) => message?.id === String(messageId || '') && message?.role === 'user');
  if (index < 0) return { error: 'message_not_found' };
  let end = index + 1;
  if (messages[end]?.role === 'assistant') end += 1;
  const forkMessages = clone(messages.slice(0, end));

  const settings = getSettings();
  const id = shortConversationId();
  const root = settings.workspaceRoot;
  const baseTitle = source.title || '新对话';
  const title = `${baseTitle} (fork)`;
  const folder = `${slugDate()}-${safeName(title, 'chat')}-${id.slice(0, 4)}`;
  const workspaceDir = path.join(root, folder);
  fs.mkdirSync(workspaceDir, { recursive: true });
  if (source.workspaceDir && fs.existsSync(source.workspaceDir)) {
    try {
      fs.cpSync(source.workspaceDir, workspaceDir, { recursive: true });
    } catch { /* workspace copy is best effort; keep the new conversation usable */ }
  }
  try {
    fs.writeFileSync(path.join(workspaceDir, '.cuti.json'), JSON.stringify({
      version: 1,
      conversationId: id,
      title,
      createdAt: now(),
      forkedFrom: sourceId,
      forkedFromMessage: String(messageId || '')
    }, null, 2), 'utf8');
  } catch { /* ignore metadata write errors */ }

  const provider = settings.providers.find((p) => p.id === source.providerId) || null;
  const conversation = {
    id,
    title,
    createdAt: now(),
    updatedAt: now(),
    preview: '',
    messageCount: 0,
    workspaceDir,
    workspaceName: folder,
    providerId: source.providerId || provider?.id || '',
    model: source.model || '',
    mode: CREATION_MODES.includes(String(source.mode || '')) ? String(source.mode) : '',
    pluginIds: Array.isArray(source.pluginIds) && source.pluginIds.length
      ? [...source.pluginIds]
      : defaultPluginIds(),
    pinned: false,
    archived: false,
    messages: forkMessages
  };
  saveConversation(conversation, true);
  return { conversation };
}

export function switchConversationBranch(id, { messageId, direction } = {}) {
  const conversation = getConversation(id);
  if (!conversation) return { error: 'not_found' };
  const tree = conversation.branchTree;
  const { byId, children } = treeIndex(tree);
  const node = byId.get(String(messageId || ''));
  if (!node || node.message?.role !== 'user') return { error: 'message_not_found' };
  const activeIds = new Set((conversation.messages || []).map((message) => String(message?.id || '')));
  if (!activeIds.has(node.id)) return { error: 'message_not_on_branch' };
  const siblings = (children.get(node.parentId || '') || [])
    .filter((item) => item.message?.role === 'user');
  const index = siblings.findIndex((item) => item.id === node.id);
  const step = Number(direction) < 0 ? -1 : 1;
  const target = siblings[index + step];
  if (!target) return { error: 'no_more_branches' };
  let leaf = target;
  const guard = new Set();
  while (leaf && !guard.has(leaf.id)) {
    guard.add(leaf.id);
    const kids = children.get(leaf.id) || [];
    if (!kids.length) break;
    leaf = kids[kids.length - 1];
  }
  tree.activeLeafId = leaf?.id || target.id;
  conversation.branchTree = tree;
  conversation.messages = pathFromTree(tree);
  saveConversation(conversation);
  return { conversation };
}

export function listConversations({ offset = 0, limit = 30, q = '' } = {}) {
  const index = read('conversations');
  let items = Array.isArray(index.items) ? index.items : [];
  if (q) {
    const needle = String(q).toLowerCase();
    items = items.filter((c) => (c.title || '').toLowerCase().includes(needle)
      || (c.preview || '').toLowerCase().includes(needle));
  }
  items = [...items].sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
    return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
  });
  const total = items.length;
  const start = Math.max(0, Number(offset) || 0);
  const size = Math.min(100, Math.max(1, Number(limit) || 30));
  const slice = items.slice(start, start + size).map(({ messages, ...rest }) => rest);
  return { items: slice, total, hasMore: start + size < total, nextOffset: start + slice.length };
}

export function getConversation(id) {
  const index = read('conversations');
  const summary = (index.items || []).find((c) => c.id === id);
  if (!summary) return null;
  let messages = [];
  let compaction = null;
  let contextArchive = null;
  let contextStopped = null;
  let branchTree = null;
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(CONVERSATIONS_DIR, `${id}.json`), 'utf8'));
    messages = Array.isArray(raw.messages) ? raw.messages : [];
    compaction = raw.compaction && typeof raw.compaction === 'object' ? raw.compaction : null;
    contextArchive = raw.contextArchive && typeof raw.contextArchive === 'object' ? raw.contextArchive : null;
    contextStopped = raw.contextStopped && typeof raw.contextStopped === 'object' ? raw.contextStopped : null;
    branchTree = normalizeStoredTree(raw.branchTree);
  } catch {
    messages = [];
  }
  const tree = branchTree ? resolveActiveTree(branchTree, messages) : buildTreeFromMessages(messages);
  if (tree.nodes.length) messages = pathFromTree(tree);
  return { ...summary, messages, compaction, contextArchive, contextStopped, branchTree: tree };
}

export function saveConversation(conversation, isNew = false) {
  const {
    messages = [], compaction = null, contextArchive = null, contextStopped = null,
    branchTree: _ignoredTree = null, branchInfo: _ignoredInfo = null, ...summary
  } = conversation;
  summary.updatedAt = summary.updatedAt || now();
  summary.messageCount = messages.length;
  const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant' && (m.answer || m.content));
  const lastUser = [...messages].reverse().find((m) => m.role === 'user');
  summary.preview = stripMarkdown(lastAssistant?.answer || lastAssistant?.content || lastUser?.content || '').slice(0, 140);
  if (!summary.title || summary.title === '新对话') {
    if (lastUser?.content) summary.title = truncate(stripMarkdown(lastUser.content).replace(/\s+/g, ' '), 26, '');
  }
  const branchTree = syncBranchTree(conversation, messages);
  conversation.branchTree = branchTree;

  fs.writeFileSync(
    path.join(CONVERSATIONS_DIR, `${conversation.id}.json`),
    JSON.stringify({
      id: conversation.id,
      messages,
      ...(branchTree.nodes.length ? { branchTree } : {}),
      ...(compaction ? { compaction } : {}),
      ...(contextArchive ? { contextArchive } : {}),
      ...(contextStopped ? { contextStopped } : {})
    }, null, 2),
    'utf8'
  );

  const index = refresh('conversations');
  if (!Array.isArray(index.items)) index.items = [];
  const at = index.items.findIndex((c) => c.id === conversation.id);
  if (at >= 0) index.items[at] = { ...index.items[at], ...summary, isNew: undefined };
  else index.items.unshift(summary);
  write('conversations', index);
  return conversation;
}

export function updateConversation(id, patch = {}) {
  const conv = getConversation(id);
  if (!conv) return null;
  Object.assign(conv, patch);
  conv.updatedAt = now();
  return saveConversation(conv);
}

export function deleteConversation(id) {
  const conv = getConversation(id);
  if (!conv) return false;
  const index = refresh('conversations');
  index.items = (index.items || []).filter((c) => c.id !== id);
  write('conversations', index);
  try { fs.rmSync(path.join(CONVERSATIONS_DIR, `${id}.json`)); } catch { /* noop */ }
  return true;
}

export function clearAllConversations() {
  let removed = 0;
  try {
    for (const file of fs.readdirSync(CONVERSATIONS_DIR)) {
      if (!file.endsWith('.json')) continue;
      try {
        fs.rmSync(path.join(CONVERSATIONS_DIR, file), { force: true });
        removed += 1;
      } catch { /* ignore individual files */ }
    }
  } catch { /* ignore missing directory */ }
  const index = refresh('conversations');
  index.items = [];
  write('conversations', index);
  return { cleared: removed };
}

export function appendMessage(conversationId, message) {
  const conv = getConversation(conversationId);
  if (!conv) throw new Error('对话不存在');
  conv.messages.push(message);
  conv.updatedAt = now();
  saveConversation(conv);
  return conv;
}

export function addUsage(event) {
  const data = read('usage');
  if (!Array.isArray(data.events)) data.events = [];
  data.events.push({
    id: uid('use-'),
    ts: now(),
    day: dayKey(),
    providerId: event.providerId || 'unknown',
    providerName: event.providerName || '',
    model: event.model || '',
    promptTokens: Math.max(0, Math.round(event.promptTokens || 0)),
    completionTokens: Math.max(0, Math.round(event.completionTokens || 0)),
    cachedTokens: Math.max(0, Math.round(event.cachedTokens || 0)),
    totalTokens: Math.max(0, Math.round(event.totalTokens || 0)),
    conversationId: event.conversationId || '',
    kind: event.kind || 'chat'
  });
  data.events = data.events.slice(-5000);
  write('usage', data);
}

export function usageSummary() {
  const events = (read('usage').events || []);
  const today = dayKey();
  const sums = { today: 0, week: 0, month: 0, total: 0, todayRequests: 0, totalRequests: events.length };
  const startOfToday = new Date(`${today}T00:00:00`).getTime();
  const weekAgo = Date.now() - 6 * 86400000;
  const monthAgo = Date.now() - 29 * 86400000;
  const byModel = new Map();
  const byDay = new Map();
  for (let i = 0; i < 14; i += 1) {
    const d = new Date(Date.now() - (13 - i) * 86400000);
    byDay.set(dayKey(d), { day: dayKey(d), tokens: 0, requests: 0 });
  }
  const calendarMap = new Map();
  const calendarStart = new Date();
  calendarStart.setHours(0, 0, 0, 0);
  calendarStart.setDate(calendarStart.getDate() - (364 + calendarStart.getDay()));
  for (let i = 0; i < 371; i += 1) {
    const d = new Date(calendarStart);
    d.setDate(calendarStart.getDate() + i);
    calendarMap.set(dayKey(d), { day: dayKey(d), tokens: 0, requests: 0 });
  }
  for (const e of events) {
    const t = new Date(e.ts).getTime();
    const tokens = Number(e.totalTokens) || 0;
    if (e.day === today) { sums.today += tokens; sums.todayRequests += 1; }
    if (t >= startOfToday) { /* already counted */ }
    if (t >= weekAgo) sums.week += tokens;
    if (t >= monthAgo) sums.month += tokens;
    sums.total += tokens;
    const mk = `${e.providerName || e.providerId} · ${e.model}`;
    const m = byModel.get(mk) || { name: mk, tokens: 0, requests: 0 };
    m.tokens += tokens;
    m.requests += 1;
    byModel.set(mk, m);
    if (byDay.has(e.day)) {
      const d = byDay.get(e.day);
      d.tokens += tokens;
      d.requests += 1;
    }
    if (calendarMap.has(e.day)) {
      const d = calendarMap.get(e.day);
      d.tokens += tokens;
      d.requests += 1;
    }
  }
  return {
    ...sums,
    byModel: [...byModel.values()].sort((a, b) => b.tokens - a.tokens).slice(0, 8),
    byDay: [...byDay.values()],
    calendar: [...calendarMap.values()],
    recent: events.slice(-20).reverse()
  };
}

export function getTasks() {
  const data = read('tasks');
  if (!Array.isArray(data.items)) data.items = [];
  return data;
}

export function createTask(input = {}) {
  const data = getTasks();
  const task = {
    id: uid('task-'),
    title: String(input.title || '定时任务').trim(),
    prompt: String(input.prompt || '').trim(),
    enabled: input.enabled !== false,
    schedule: {
      type: ['daily', 'once', 'interval'].includes(input.schedule?.type) ? input.schedule.type : 'daily',
      time: input.schedule?.time || '09:00',
      date: input.schedule?.date || '',
      everyMinutes: Math.max(5, Number(input.schedule?.everyMinutes) || 1440)
    },
    providerId: input.providerId || '',
    model: input.model || '',
    createdAt: now(),
    lastRun: '',
    lastResult: '',
    lastConversationId: '',
    nextRun: '',
    running: false
  };
  task.nextRun = computeNextRun(task, true);
  data.items.unshift(task);
  write('tasks', data);
  return task;
}

export function updateTask(id, patch = {}) {
  const data = getTasks();
  const task = data.items.find((t) => t.id === id);
  if (!task) return null;
  Object.assign(task, patch);
  if (task.enabled === false) task.nextRun = '';
  else if (patch.schedule || patch.enabled !== undefined) task.nextRun = computeNextRun(task, true);
  task.running = false;
  write('tasks', data);
  return task;
}

export function deleteTask(id) {
  const data = getTasks();
  data.items = data.items.filter((t) => t.id !== id);
  write('tasks', data);
  return true;
}

export function taskRunNow(id) {
  const data = getTasks();
  const task = data.items.find((t) => t.id === id);
  if (!task) return null;
  task.nextRun = new Date().toISOString();
  write('tasks', data);
  return task;
}

export function markTaskDone(id, { result = '', conversationId = '' } = {}) {
  const data = getTasks();
  const task = data.items.find((t) => t.id === id);
  if (!task) return;
  task.lastRun = now();
  task.lastResult = truncate(stripMarkdown(result), 500);
  task.lastConversationId = conversationId;
  task.running = false;
  if (task.schedule.type === 'once') task.enabled = false;
  task.nextRun = computeNextRun(task, false);
  write('tasks', data);
}

export function computeNextRun(task, force = false) {
  if (!task.enabled && !force) return '';
  const s = task.schedule || {};
  if (s.type === 'interval') {
    const base = new Date();
    return new Date(base.getTime() + (Number(s.everyMinutes) || 1440) * 60000).toISOString();
  }
  if (s.type === 'once') {
    const dt = parseLocalDateTime(s.date, s.time || '09:00');
    if (!dt) return '';
    if (dt.getTime() <= Date.now()) {
      return force ? new Date(Date.now() + 60000).toISOString() : '';
    }
    return dt.toISOString();
  }
  const candidate = parseLocalDateTime('', s.time || '09:00');
  if (!candidate) return '';
  if (candidate.getTime() <= Date.now()) candidate.setDate(candidate.getDate() + 1);
  return candidate.toISOString();
}

export function getNotifications() {
  const data = read('notifications');
  if (!Array.isArray(data.items)) data.items = [];
  return data;
}

export function addNotification({ title, body = '', type = 'system', conversationId = '', meta = {} }) {
  const data = getNotifications();
  const item = {
    id: uid('note-'),
    title: String(title || '通知'),
    body: String(body || ''),
    type,
    conversationId,
    meta,
    read: false,
    createdAt: now()
  };
  data.items.unshift(item);
  data.items = data.items.slice(0, 200);
  write('notifications', data);
  return item;
}

export function markNotificationsRead(ids) {
  const data = getNotifications();
  if (Array.isArray(ids) && ids.length) {
    const set = new Set(ids);
    data.items.forEach((n) => { if (set.has(n.id)) n.read = true; });
  } else {
    data.items.forEach((n) => { n.read = true; });
  }
  data.readAt = now();
  return write('notifications', data);
}

export function removeNotification(id) {
  const data = getNotifications();
  data.items = data.items.filter((n) => n.id !== id);
  write('notifications', data);
  return true;
}

export function setLastDigest(day) {
  const data = getNotifications();
  data.lastDigest = day;
  write('notifications', data);
}

export function getDecks() {
  const data = read('decks');
  if (!Array.isArray(data.items)) data.items = [];
  return data;
}

export function addDeck(deck) {
  const data = getDecks();
  data.items.unshift(deck);
  data.items = data.items.slice(0, 60);
  write('decks', data);
  return deck;
}

export function deleteDeck(id) {
  const data = getDecks();
  data.items = data.items.filter((d) => d.id !== id);
  write('decks', data);
  try { fs.rmSync(path.join(DECKS_DIR, `${id}.html`)); } catch { /* noop */ }
  try { fs.rmSync(path.join(getStudioDir(), 'decks', `${id}.html`)); } catch { /* noop */ }
  return true;
}

export function getResearchList() {
  const data = read('research');
  if (!Array.isArray(data.items)) data.items = [];
  return data;
}

export function addResearch(item) {
  const data = getResearchList();
  data.items.unshift(item);
  data.items = data.items.slice(0, 60);
  write('research', data);
  return item;
}

export function deleteResearch(id) {
  const data = getResearchList();
  const item = data.items.find((r) => r.id === id);
  data.items = data.items.filter((r) => r.id !== id);
  write('research', data);
  if (!item) return false;
  try { fs.rmSync(path.join(RESEARCH_DIR, item.file)); } catch { /* noop */ }
  try { fs.rmSync(path.join(getStudioDir(), 'research', item.file)); } catch { /* noop */ }
  return true;
}

export function readStats() {
  const index = read('conversations');
  const tasks = getTasks();
  return {
    conversations: (index.items || []).length,
    tasks: (tasks.items || []).length,
    notifications: (getNotifications().items || []).filter((n) => !n.read).length,
    decks: getDecks().items.length,
    research: getResearchList().items.length
  };
}

ensureDirs();
getSettings();
getCutiAI();
getPluginsData();
getWorkbench();
getTasks();
getNotifications();
getUsage();
getDecks();
getResearchList();

function getUsage() {
  return read('usage');
}

export { resolveWithin };
