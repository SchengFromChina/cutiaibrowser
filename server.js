import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { URL, fileURLToPath } from 'node:url';
import { spawnDetached } from './lib/shell.js';

import {
  PUBLIC_DIR, DATA_DIR, DECKS_DIR, RESEARCH_DIR,
  VERSION, ensureDirs, STUDIO_DIR_NAME
} from './lib/paths.js';
import { RUNTIME, runtimeInfo, isMobileRuntime, maxUploadBytes } from './lib/runtime.js';
import {
  storageSummary, cleanCache, cleanOldArtifacts, applyRetention, systemMemory, clearStorageCache
} from './lib/storage-manager.js';
import {
  saveRunCheckpoint, removeRunCheckpoint, listRecoverableRuns, dismissRunCheckpoint,
  markRunningAsInterrupted, cleanupOldCheckpoints
} from './lib/run-checkpoints.js';
import {
  publicSettings, updateSettings, getSettings, createConversation, listConversations, getConversation,
  saveConversation, updateConversation, deleteConversation, appendMessage,
  getCutiAI, saveCutiAI, addMemory, updateMemory, removeMemory,
  getPluginsData, savePluginsData, togglePlugin, setPluginCredentials, clearPluginCredentials,
  getWorkbench, saveWorkbench,
  getTasks, createTask, updateTask, deleteTask, taskRunNow,
  getNotifications, markNotificationsRead, removeNotification, addNotification, setLastDigest,
  usageSummary, getDecks, addDeck, deleteDeck, getResearchList, deleteResearch,
  workspaceDirFor, getProvider, defaultPluginIds, readStats, clearAllConversations,
  branchInfoForConversation, forkConversation, switchConversationBranch
} from './lib/store.js';
import {
  mimeType, readJsonBody, sendJson, SSE, uid, safeName, now, dayKey, resolveWithin, truncate
} from './lib/util.js';
import {
  CATALOG, WORKBENCH_PRESETS, TOOL_SECTIONS, SKILL_SECTIONS,
  mcpCatalogItem, authFields, isConfigured, logoFields
} from './lib/plugin-catalog.js';
import { runChat, completeText } from './lib/agent.js';
import { generateDeck, generateResearch } from './lib/studio.js';
import { generateImages } from './lib/image.js';
import { getMcpStatus, testMcpServer, disposeAll } from './lib/mcp.js';
import { startScheduler, runTask } from './lib/scheduler.js';
import { installSkill, removeSkill, skillInstallStatus } from './lib/skill-store.js';
import { githubSourceFor } from './lib/skill-sources.js';

const PORT = Number(process.env.PORT) || 3210;
const HOST = process.env.HOST || '127.0.0.1';
const AUTH_TOKEN = String(process.env.CUTI_AUTH_TOKEN || '').trim()
  || (isMobileRuntime() ? randomBytes(24).toString('hex') : '');
const EVENT_CAP = RUNTIME.embedded ? 1200 : 5000;
// 生成任务属于服务进程，而不是某一条 HTTP 连接。网页关闭只会移除 SSE 订阅，
// runChat 继续执行并把最终消息写回对话；重新打开网页时可以接着回放事件流。
const chatRuns = new Map();
const CHAT_RUN_TTL_MS = isMobileRuntime() ? 2 * 60 * 1000 : 5 * 60 * 1000;

function safeEqual(left, right) {
  const a = Buffer.from(String(left || ''));
  const b = Buffer.from(String(right || ''));
  if (a.length !== b.length) return false;
  try { return timingSafeEqual(a, b); } catch { return false; }
}

function requestToken(req, url) {
  const header = String(req.headers.authorization || '');
  if (header.toLowerCase().startsWith('bearer ')) return header.slice(7).trim();
  const cookie = String(req.headers.cookie || '');
  for (const part of cookie.split(';')) {
    const at = part.indexOf('=');
    if (at < 0) continue;
    if (part.slice(0, at).trim() === 'cuti_token') return decodeURIComponent(part.slice(at + 1).trim());
  }
  return String(url.searchParams.get('token') || '');
}

function isAuthorized(req, url) {
  if (!AUTH_TOKEN) return true;
  return safeEqual(requestToken(req, url), AUTH_TOKEN);
}

export function getAuthToken() {
  return AUTH_TOKEN;
}

function runningChatIds() {
  return [...chatRuns.values()]
    .filter((run) => run.status === 'running')
    .map((run) => run.conversationId);
}

function recoverableSummaries() {
  return listRecoverableRuns().map((run) => ({
    conversationId: run.conversationId,
    title: run.title || '',
    status: run.status,
    startedAt: run.startedAt,
    updatedAt: run.updatedAt,
    preview: String(run.partialContent || '').slice(0, 240),
    toolCount: Array.isArray(run.toolCalls) ? run.toolCalls.length : 0
  }));
}

function createChatRun({ conversation, body }) {
  const run = {
    id: conversation.id,
    conversationId: conversation.id,
    title: conversation.title || '',
    conversation,
    body,
    controller: new AbortController(),
    events: [],
    seq: 0,
    subscribers: new Set(),
    status: 'running',
    userStopped: false,
    startedAt: Date.now(),
    finishedAt: 0,
    partialContent: '',
    partialReasoning: '',
    toolCalls: [],
    files: [],
    warnings: [],
    error: '',
    lastCheckpointAt: 0
  };
  chatRuns.set(run.id, run);
  saveRunCheckpoint(run);
  return run;
}

function observeRunEvent(run, event, data) {
  if (event === 'delta') {
    run.partialContent = `${run.partialContent || ''}${data?.text || ''}`;
  } else if (event === 'reasoning') {
    run.partialReasoning = `${run.partialReasoning || ''}${data?.text || ''}`;
  } else if (event === 'start' || event === 'title') {
    run.title = data?.title || run.title;
  } else if (event === 'tool') {
    run.toolCalls = Array.isArray(run.toolCalls) ? run.toolCalls : [];
    run.toolCalls.push({
      id: data?.id,
      name: data?.name,
      label: data?.label,
      args: data?.args || {},
      status: 'running',
      round: data?.round
    });
  } else if (event === 'tool_result') {
    const tool = (run.toolCalls || []).find((item) => item.id === data?.id);
    if (tool) {
      tool.status = data?.status || 'done';
      tool.result = data?.result || '';
      tool.duration = data?.duration;
    }
  } else if (event === 'file') {
    run.files = Array.isArray(run.files) ? run.files : [];
    run.files.push(data);
  } else if (event === 'warning') {
    run.warnings = Array.isArray(run.warnings) ? run.warnings : [];
    run.warnings.push(data?.message || '');
  } else if (event === 'error') {
    run.error = data?.message || '生成失败';
  }
  const important = event === 'tool_result' || event === 'file' || event === 'error' || event === 'done';
  const due = Date.now() - (run.lastCheckpointAt || 0) > 1200;
  if (important || due) {
    run.lastCheckpointAt = Date.now();
    saveRunCheckpoint(run);
  }
}

function pushChatEvent(run, event, data) {
  const item = { seq: run.seq += 1, event, data };
  run.events.push(item);
  if (run.events.length > EVENT_CAP) run.events.splice(0, run.events.length - EVENT_CAP);
  if (event === 'meta' && data?.title) run.title = data.title;
  observeRunEvent(run, event, data);
  for (const sub of [...run.subscribers]) {
    try { sub.send(event, data); } catch { run.subscribers.delete(sub); }
  }
}

function attachChatRun(res, run) {
  const sse = new SSE(res);
  const sub = {
    send: (event, data) => sse.send(event, data),
    end: () => sse.end()
  };
  for (const item of run.events) sse.send(item.event, item.data);
  if (run.status === 'running') {
    run.subscribers.add(sub);
    res.on('close', () => run.subscribers.delete(sub));
  } else {
    sse.end();
  }
  return sub;
}

async function executeChatRun(run) {
  const { conversation, body } = run;
  pushChatEvent(run, 'start', {
    conversationId: conversation.id,
    workspaceDir: conversation.workspaceDir,
    title: conversation.title
  });
  try {
    await runChat({
      conversation,
      userText: body.message,
      attachments: body.attachments || [],
      pluginIds: body.pluginIds,
      providerId: body.providerId,
      model: body.model,
      thinkingLevel: body.thinkingLevel,
      emit: (event, payload) => pushChatEvent(run, event, payload),
      signal: run.controller.signal
    });
    run.status = run.controller.signal.aborted ? 'stopped' : 'done';
  } catch (err) {
    run.status = run.controller.signal.aborted ? 'stopped' : 'error';
    if (!run.controller.signal.aborted) {
      pushChatEvent(run, 'error', { message: err.message || '生成失败' });
      pushChatEvent(run, 'ended', { message: err.message || '生成失败' });
    }
  } finally {
    run.finishedAt = Date.now();
    if (run.status === 'done') {
      removeRunCheckpoint(run.conversationId);
    } else {
      saveRunCheckpoint({ ...run, status: 'interrupted' });
    }
    for (const sub of [...run.subscribers]) {
      try { sub.end(); } catch { /* noop */ }
    }
    run.subscribers.clear();
    const timer = setTimeout(() => {
      if (chatRuns.get(run.id) === run) chatRuns.delete(run.id);
    }, CHAT_RUN_TTL_MS);
    if (typeof timer.unref === 'function') timer.unref();
  }
}

function stopChatRunById(id) {
  const run = chatRuns.get(String(id || ''));
  if (!run) return false;
  run.userStopped = true;
  if (run.status === 'running') {
    try { run.controller.abort(); } catch { /* noop */ }
  }
  return true;
}

ensureDirs();

let server = null;

function createServer() {
  return http.createServer(async (req, res) => {
    const started = Date.now();
    let url;
    try {
      url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    } catch {
      res.writeHead(400); res.end('Bad Request'); return;
    }

    // Token bootstrap: open /?token=... once, then keep it in an HttpOnly cookie.
    if (AUTH_TOKEN && url.pathname === '/' && url.searchParams.get('token')) {
      if (!isAuthorized(req, url)) {
        res.writeHead(401); res.end('Unauthorized'); return;
      }
      res.writeHead(302, {
        'set-cookie': `cuti_token=${encodeURIComponent(AUTH_TOKEN)}; Path=/; HttpOnly; SameSite=Strict`,
        location: '/'
      });
      res.end();
      return;
    }

    if (AUTH_TOKEN && url.pathname.startsWith('/api/') && url.pathname !== '/api/health' && !isAuthorized(req, url)) {
      sendJson(res, 401, { error: 'Unauthorized' });
      return;
    }

    if (!url.pathname.startsWith('/api/')) {
      serveStatic(req, res, url);
      return;
    }

    try {
      await handleApi(req, res, url);
    } catch (err) {
      if (res.headersSent) {
        try { res.end(); } catch { /* noop */ }
        return;
      }
      const status = err.status || 500;
      if (status >= 500) console.error('[Cuti] API error:', err);
      sendJson(res, status, { error: err.message || '服务器错误' });
    } finally {
      if (process.env.CUTI_LOG === '1') {
        console.log(`[api] ${req.method} ${url.pathname} ${Date.now() - started}ms`);
      }
    }
  });
}

/* ---------------------------------- static --------------------------------- */

function serveStatic(req, res, url) {
  if (!['GET', 'HEAD'].includes(req.method)) {
    res.writeHead(405); res.end('Method Not Allowed'); return;
  }
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch { pathname = '/'; }
  if (pathname === '/') pathname = '/index.html';
  let filePath = path.resolve(PUBLIC_DIR, '.' + pathname);
  if (!filePath.startsWith(path.resolve(PUBLIC_DIR))) {
    res.writeHead(403); res.end('Forbidden'); return;
  }
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    if (!path.extname(pathname)) {
      filePath = path.join(PUBLIC_DIR, 'index.html');
    } else {
      res.writeHead(404); res.end('Not Found'); return;
    }
  }
  try {
    const stat = fs.statSync(filePath);
    const ext = path.extname(filePath);
    const noCache = ['.html', '.css', '.js', '.mjs', '.json'].includes(ext)
      || pathname.startsWith('/brand/')
      || pathname === '/favicon.ico'
      || pathname === '/favicon.svg';
    res.writeHead(200, {
      'content-type': mimeType(filePath),
      'content-length': stat.size,
      'cache-control': noCache ? 'no-store' : 'public, max-age=3600',
      'x-content-type-options': 'nosniff'
    });
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(filePath).pipe(res);
  } catch {
    res.writeHead(404); res.end('Not Found');
  }
}

/* ----------------------------------- api ----------------------------------- */

function publicConversation(conversation) {
  if (!conversation) return conversation;
  // 历史检索归档与完整分支树只在服务端使用，不随对话详情下发给浏览器。
  const { contextArchive, branchTree, branchInfo, ...rest } = conversation;
  return { ...rest, branchInfo: branchInfoForConversation(conversation) };
}

async function handleApi(req, res, url) {
  const { pathname, searchParams } = url;
  const method = req.method || 'GET';

  if (method === 'GET' && pathname === '/api/health') {
    sendJson(res, 200, { ok: true, version: VERSION, time: now(), pid: process.pid });
    return;
  }

  if (method === 'GET' && pathname === '/api/bootstrap') {
    ensureDailyDigest();
    const settings = publicSettings();
    const plugins = pluginPayload();
    const conversations = listConversations({ offset: 0, limit: 30 });
    const notifications = getNotifications();
    sendJson(res, 200, {
      version: VERSION,
      settings,
      cutiai: getCutiAI(),
      plugins,
      workbench: workbenchPayload(),
      conversations,
      activeChats: runningChatIds(),
      notifications: {
        items: notifications.items.slice(0, 50),
        unread: notifications.items.filter((n) => !n.read).length,
        lastDigest: notifications.lastDigest
      },
      usage: usageSummary(),
      stats: readStats(),
      paths: {
        data: DATA_DIR,
        workspaceRoot: settings.workspaceRoot,
        studio: path.join(settings.workspaceRoot, STUDIO_DIR_NAME)
      },
      platform: process.platform,
      runtime: runtimeInfo(),
      recoverableRuns: recoverableSummaries(),
      memory: systemMemory()
    });
    return;
  }

  if (pathname === '/api/settings') {
    if (method === 'GET') { sendJson(res, 200, { settings: publicSettings() }); return; }
    if (method === 'PUT' || method === 'PATCH') {
      const body = await readJsonBody(req);
      const settings = updateSettings(body);
      sendJson(res, 200, { settings });
      return;
    }
  }

  const providerModelsMatch = pathname.match(/^\/api\/providers\/([^/]+)\/models$/);
  if (method === 'GET' && providerModelsMatch) {
    const { provider } = getProvider(decodeURIComponent(providerModelsMatch[1]));
    const models = await fetchModels(provider);
    sendJson(res, 200, { models });
    return;
  }

  if (method === 'POST' && pathname === '/api/providers/test') {
    const body = await readJsonBody(req);
    let provider = body.provider;
    if (!provider && body.providerId) {
      provider = getProvider(body.providerId).provider;
    }
    if (!provider) throw httpError(400, '缺少提供商配置');
    const stored = getSettings().providers.find((p) => p.id === provider.id);
    if (stored) {
      provider = {
        ...stored,
        ...provider,
        apiKey: provider.apiKey || stored.apiKey
      };
    }
    const models = await fetchModels(provider);
    sendJson(res, 200, { ok: true, models });
    return;
  }

  if (pathname === '/api/conversations' && method === 'GET') {
    const offset = Number(searchParams.get('offset')) || 0;
    const limit = Number(searchParams.get('limit')) || 30;
    const q = searchParams.get('q') || '';
    sendJson(res, 200, listConversations({ offset, limit, q }));
    return;
  }

  if (pathname === '/api/conversations' && method === 'POST') {
    const body = await readJsonBody(req);
    const conversation = createConversation({
      title: body.title || '',
      providerId: body.providerId,
      model: body.model,
      mode: body.mode,
      pluginIds: body.pluginIds
    });
    sendJson(res, 201, { conversation: publicConversation(conversation) });
    return;
  }

  const convMatch = pathname.match(/^\/api\/conversations\/([^/]+)$/);
  if (convMatch) {
    const id = decodeURIComponent(convMatch[1]);
    if (method === 'GET') {
      const conversation = getConversation(id);
      if (!conversation) throw httpError(404, '对话不存在');
      sendJson(res, 200, { conversation: publicConversation(conversation) });
      return;
    }
    if (method === 'PATCH') {
      const body = await readJsonBody(req);
      const allowed = {};
      for (const key of ['title', 'providerId', 'model', 'pluginIds', 'pinned', 'archived']) {
        if (body[key] !== undefined) allowed[key] = body[key];
      }
      const conversation = updateConversation(id, allowed);
      if (!conversation) throw httpError(404, '对话不存在');
      sendJson(res, 200, { conversation: publicConversation(conversation) });
      return;
    }
    if (method === 'DELETE') {
      // 删除对话前先停掉后台任务，避免它继续消耗 API 额度。
      stopChatRunById(id);
      const ok = deleteConversation(id);
      if (!ok) throw httpError(404, '对话不存在');
      sendJson(res, 200, { ok: true, note: '工作区文件已保留在磁盘上' });
      return;
    }
  }

  const forkMatch = pathname.match(/^\/api\/conversations\/([^/]+)\/fork$/);
  if (method === 'POST' && forkMatch) {
    const id = decodeURIComponent(forkMatch[1]);
    const body = await readJsonBody(req);
    const active = chatRuns.get(id);
    if (active?.status === 'running') throw httpError(409, '对话正在生成中，请稍后再 Fork');
    const result = forkConversation(id, { messageId: body.messageId });
    if (result.error === 'not_found') throw httpError(404, '对话不存在');
    if (result.error === 'message_not_found') throw httpError(404, '要 Fork 的消息不存在');
    sendJson(res, 201, { conversation: publicConversation(result.conversation) });
    return;
  }

  const branchSwitchMatch = pathname.match(/^\/api\/conversations\/([^/]+)\/branches\/switch$/);
  if (method === 'POST' && branchSwitchMatch) {
    const id = decodeURIComponent(branchSwitchMatch[1]);
    const body = await readJsonBody(req);
    const active = chatRuns.get(id);
    if (active?.status === 'running') throw httpError(409, '对话正在生成中，请稍后再切换分支');
    const result = switchConversationBranch(id, { messageId: body.messageId, direction: body.direction });
    if (result.error === 'not_found') throw httpError(404, '对话不存在');
    if (result.error === 'message_not_found') throw httpError(404, '分支消息不存在');
    if (result.error === 'message_not_on_branch') throw httpError(409, '该消息不在当前分支上');
    if (result.error === 'no_more_branches') throw httpError(400, '没有更多分支');
    sendJson(res, 200, { conversation: publicConversation(result.conversation) });
    return;
  }

  const uploadMatch = pathname.match(/^\/api\/conversations\/([^/]+)\/upload$/);
  if (method === 'POST' && uploadMatch) {
    const id = decodeURIComponent(uploadMatch[1]);
    const conversation = getConversation(id);
    if (!conversation) throw httpError(404, '对话不存在');
    const body = await readJsonBody(req, Math.ceil(maxUploadBytes(getSettings()) * 1.5) + 2 * 1024 * 1024);
    const attachment = saveUpload(conversation, body);
    sendJson(res, 200, { attachment });
    return;
  }

  if (method === 'POST' && pathname === '/api/chat') {
    const body = await readJsonBody(req, 40 * 1024 * 1024);
    const conversation = getConversation(body.conversationId);
    if (!conversation) throw httpError(404, '对话不存在');
    if (!body.message || !String(body.message).trim()) throw httpError(400, '消息不能为空');
    const existing = chatRuns.get(conversation.id);
    if (existing?.status === 'running') throw httpError(409, '该对话正在生成中，请等待或停止当前回复');
    if (body.revertMessageId) {
      // Revert：保留被修改消息之前的上下文，在其父节点下创建新的用户消息分支。
      // 旧分支的消息仍保存在 branchTree 中，可通过分支导航切回。
      const revertId = String(body.revertMessageId);
      const index = conversation.messages.findIndex((m) => m.id === revertId && m.role === 'user');
      if (index < 0) throw httpError(404, '要修改的问题不存在或已不在当前分支');
      conversation.messages = conversation.messages.slice(0, index);
    }
    const run = createChatRun({ conversation, body });
    // 先挂上当前 SSE，再启动生成，避免错过最早的 start 事件。
    attachChatRun(res, run);
    executeChatRun(run);
    return;
  }

  // 重新打开网页时接回仍在进行中的生成；事件会从缓冲区回放。
  if (method === 'GET' && pathname === '/api/chat/stream') {
    const id = searchParams.get('conversationId') || '';
    const run = chatRuns.get(id);
    if (!run) {
      const sse = new SSE(res);
      sse.send('idle', { conversationId: id });
      sse.end();
      return;
    }
    attachChatRun(res, run);
    return;
  }

  if (method === 'GET' && pathname === '/api/chat/active') {
    const items = [...chatRuns.values()]
      .filter((run) => run.status === 'running')
      .map((run) => ({
        conversationId: run.conversationId,
        title: run.conversation.title || '',
        startedAt: run.startedAt
      }));
    sendJson(res, 200, { items });
    return;
  }

  if (method === 'POST' && pathname === '/api/chat/stop') {
    const body = await readJsonBody(req);
    const ok = stopChatRunById(body.conversationId);
    sendJson(res, 200, { ok });
    return;
  }

  if (pathname === '/api/cutiai' && method === 'GET') {
    sendJson(res, 200, { cutiai: getCutiAI(), usage: usageSummary(), stats: readStats() });
    return;
  }

  if (pathname === '/api/cutiai' && (method === 'PUT' || method === 'PATCH')) {
    const body = await readJsonBody(req);
    const patch = {};
    if (body.systemPrompt !== undefined) patch.systemPrompt = String(body.systemPrompt ?? '');
    if (body.memoryEnabled !== undefined) patch.memoryEnabled = Boolean(body.memoryEnabled);
    const data = saveCutiAI(patch);
    sendJson(res, 200, { cutiai: data });
    return;
  }

  if (pathname === '/api/cutiai/memories' && method === 'POST') {
    const body = await readJsonBody(req);
    const memory = addMemory(body.text, body.source || 'manual');
    sendJson(res, 201, { memory, cutiai: getCutiAI() });
    return;
  }

  const memoryMatch = pathname.match(/^\/api\/cutiai\/memories\/([^/]+)$/);
  if ((method === 'PUT' || method === 'PATCH') && memoryMatch) {
    const body = await readJsonBody(req);
    const memory = updateMemory(decodeURIComponent(memoryMatch[1]), body.text);
    sendJson(res, 200, { memory, cutiai: getCutiAI() });
    return;
  }
  if (method === 'DELETE' && memoryMatch) {
    const data = removeMemory(decodeURIComponent(memoryMatch[1]));
    sendJson(res, 200, { cutiai: data });
    return;
  }

  if (method === 'GET' && pathname === '/api/usage') {
    sendJson(res, 200, usageSummary());
    return;
  }

  if (method === 'GET' && pathname === '/api/storage') {
    sendJson(res, 200, await storageSummary({ force: searchParams.get('force') === '1' }));
    return;
  }

  if (method === 'POST' && pathname === '/api/storage/clean') {
    const body = await readJsonBody(req);
    const scopes = ['cache', 'history', 'all', 'studio', 'uploads', 'runs', 'webview'];
    const scope = scopes.includes(body.scope) ? body.scope : 'cache';
    const settings = getSettings();
    const before = await storageSummary({ force: true });
    if (scope === 'history') {
      // 先中止所有后台生成，避免清理后又被写回。
      for (const run of chatRuns.values()) {
        run.userStopped = true;
        try { run.controller.abort(); } catch { /* noop */ }
      }
      await new Promise((resolve) => setTimeout(resolve, 350));
      clearAllConversations();
    }
    const removed = {
      workspaces: 0, files: 0, dirs: 0, bytes: 0, tempFiles: 0, tempBytes: 0, scope
    };
    const merge = (result) => {
      if (!result) return;
      for (const key of ['workspaces', 'files', 'dirs', 'bytes', 'tempFiles', 'tempBytes']) {
        removed[key] = (removed[key] || 0) + (Number(result[key]) || 0);
      }
    };
    if (scope === 'cache' || scope === 'all') merge(await cleanCache());
    if (scope === 'studio' || scope === 'all') {
      merge(await cleanOldArtifacts('studio', Number(body.days) || settings.mobile?.retention?.studioDays || 60));
    }
    if (scope === 'uploads' || scope === 'all') {
      merge(await cleanOldArtifacts('uploads', Number(body.days) || settings.mobile?.retention?.workspaceDays || 30));
    }
    if (scope === 'runs' || scope === 'all') {
      merge(await cleanOldArtifacts('runs', Number(body.days) || 7));
    }
    const after = await storageSummary({ force: true });
    sendJson(res, 200, {
      ok: true,
      scope,
      freedBytes: Math.max(0, before.totalBytes - after.totalBytes),
      removed,
      native: scope === 'webview' ? { required: true } : undefined,
      storage: after
    });
    return;
  }

  if (method === 'GET' && pathname === '/api/memory') {
    const memory = systemMemory();
    const runs = [...chatRuns.values()];
    const running = runs.filter((run) => run.status === 'running');
    sendJson(res, 200, {
      ...memory,
      heapLimitMB: memory.heapLimit
        ? Math.min(
          Math.round(memory.heapLimit / 1024 / 1024),
          RUNTIME.heapMB || Number.MAX_SAFE_INTEGER
        )
        : RUNTIME.heapMB || null,
      activeRuns: running.length,
      trackedRuns: runs.length,
      sseClients: runs.reduce((total, run) => total + run.subscribers.size, 0),
      bufferedEvents: runs.reduce((total, run) => total + run.events.length, 0),
      eventCap: EVENT_CAP,
      lowMemoryMode: Boolean(getSettings().mobile?.lowMemoryMode)
    });
    return;
  }

  if (method === 'POST' && pathname === '/api/memory/trim') {
    const body = await readJsonBody(req);
    const before = systemMemory();
    const keepRunning = body.keepRunning !== false;
    for (const [id, run] of [...chatRuns.entries()]) {
      if (keepRunning && run.status === 'running') {
        run.events = run.events.slice(-200);
        continue;
      }
      if (run.status === 'running') {
        run.userStopped = true;
        try { run.controller.abort(); } catch { /* ignore */ }
      }
      chatRuns.delete(id);
    }
    clearStorageCache();
    if (typeof globalThis.gc === 'function') {
      try { globalThis.gc(); } catch { /* ignore */ }
    }
    const after = systemMemory();
    sendJson(res, 200, {
      ok: true,
      before,
      after,
      freedBytes: Math.max(0, before.rss - after.rss),
      storageCacheCleared: true,
      native: { trimWebView: true }
    });
    return;
  }

  if (method === 'GET' && pathname === '/api/chat/recoverable') {
    sendJson(res, 200, { items: listRecoverableRuns() });
    return;
  }

  const recoverMatch = pathname.match(/^\/api\/chat\/recoverable\/([^/]+)$/);
  if (recoverMatch && method === 'DELETE') {
    dismissRunCheckpoint(decodeURIComponent(recoverMatch[1]));
    sendJson(res, 200, { ok: true });
    return;
  }

  if (pathname === '/api/tasks' && method === 'GET') {
    sendJson(res, 200, { items: getTasks().items, now: now() });
    return;
  }

  if (pathname === '/api/tasks' && method === 'POST') {
    const body = await readJsonBody(req);
    if (!body.title || !String(body.title).trim()) throw httpError(400, '请填写任务名称');
    if (!body.prompt || !String(body.prompt).trim()) throw httpError(400, '请填写任务指令');
    const task = createTask(body);
    sendJson(res, 201, { task });
    return;
  }

  const taskMatch = pathname.match(/^\/api\/tasks\/([^/]+)$/);
  if (taskMatch && method === 'PATCH') {
    const id = decodeURIComponent(taskMatch[1]);
    const body = await readJsonBody(req);
    const old = getTasks().items.find((t) => t.id === id);
    if (!old) throw httpError(404, '任务不存在');
    const patch = { ...body };
    if (body.schedule) patch.schedule = { ...old.schedule, ...body.schedule };
    const task = updateTask(id, patch);
    sendJson(res, 200, { task });
    return;
  }
  if (taskMatch && method === 'DELETE') {
    deleteTask(decodeURIComponent(taskMatch[1]));
    sendJson(res, 200, { ok: true });
    return;
  }

  const taskRunMatch = pathname.match(/^\/api\/tasks\/([^/]+)\/run$/);
  if (taskRunMatch && method === 'POST') {
    const task = taskRunNow(decodeURIComponent(taskRunMatch[1]));
    if (!task) throw httpError(404, '任务不存在');
    runTask(task).catch((err) => console.error('[Cuti] task failed:', err));
    sendJson(res, 202, { ok: true, queued: true });
    return;
  }

  if (pathname === '/api/notifications' && method === 'GET') {
    const data = getNotifications();
    sendJson(res, 200, {
      items: data.items,
      unread: data.items.filter((n) => !n.read).length,
      lastDigest: data.lastDigest
    });
    return;
  }

  if (pathname === '/api/notifications/read' && method === 'POST') {
    const body = await readJsonBody(req);
    markNotificationsRead(body.ids);
    sendJson(res, 200, { items: getNotifications().items });
    return;
  }

  if (pathname === '/api/notifications/clear' && method === 'POST') {
    const data = getNotifications();
    data.items = [];
    sendJson(res, 200, { ok: true, items: [] });
    return;
  }

  const noteMatch = pathname.match(/^\/api\/notifications\/([^/]+)$/);
  if (noteMatch && method === 'DELETE') {
    removeNotification(decodeURIComponent(noteMatch[1]));
    sendJson(res, 200, { ok: true });
    return;
  }

  if (pathname === '/api/plugins' && method === 'GET') {
    sendJson(res, 200, pluginPayload());
    return;
  }

  const toggleMatch = pathname.match(/^\/api\/plugins\/([^/]+)\/toggle$/);
  if (toggleMatch && method === 'PUT') {
    const body = await readJsonBody(req);
    const data = togglePlugin(decodeURIComponent(toggleMatch[1]), body.enabled);
    sendJson(res, 200, { plugins: pluginPayload(), enabled: data.enabled });
    return;
  }

  const configMatch = pathname.match(/^\/api\/plugins\/([^/]+)\/config$/);
  if (configMatch && (method === 'PUT' || method === 'PATCH')) {
    const id = decodeURIComponent(configMatch[1]);
    const body = await readJsonBody(req);
    const item = [...CATALOG, ...getPluginsData().customSkills].find((entry) => entry.id === id);
    if (!item) throw httpError(404, '插件不存在');
    const allowed = new Set(authFields(item).map((field) => field.key));
    const values = {};
    for (const [key, value] of Object.entries(body.values || body || {})) {
      if (!allowed.has(key)) continue;
      const text = String(value ?? '').trim();
      if (text) values[key] = truncate(text, 4000);
    }
    if (!Object.keys(values).length) throw httpError(400, '没有可保存的配置项');
    setPluginCredentials(id, values);
    sendJson(res, 200, { plugins: pluginPayload() });
    return;
  }
  if (configMatch && method === 'DELETE') {
    const id = decodeURIComponent(configMatch[1]);
    clearPluginCredentials(id);
    sendJson(res, 200, { plugins: pluginPayload() });
    return;
  }

  if (pathname === '/api/plugins/mcp/install' && method === 'POST') {
    const body = await readJsonBody(req);
    const preset = CATALOG.find((item) => item.id === body.presetId && item.kind === 'mcp' && !item.serverId);
    if (!preset) throw httpError(404, '工具服务预设不存在');
    const values = body.values && typeof body.values === 'object' ? body.values : {};
    const missing = preset.authOptional ? [] : authFields(preset).filter((field) => !String(values[field.key] ?? '').trim());
    if (missing.length) throw httpError(400, `请填写：${missing.map((field) => field.label).join('、')}`);
    const data = getPluginsData();
    const args = (preset.mcp?.args || []).map((arg) => String(arg).replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? '')));
    const env = {};
    for (const [envKey, fieldKey] of Object.entries(preset.mcp?.env || {})) {
      if (values[fieldKey]) env[envKey] = String(values[fieldKey]).trim();
    }
    let server = data.mcpServers.find((entry) => entry.presetId === preset.id);
    if (server) {
      server.name = preset.name;
      server.command = preset.mcp?.command || server.command;
      server.args = args;
      server.env = env;
      server.section = preset.section;
      server.enabled = true;
    } else {
      server = {
        id: `mcp-${Date.now().toString(36)}`,
        presetId: preset.id,
        name: preset.name,
        description: preset.description,
        command: preset.mcp?.command || '',
        args,
        env,
        cwd: '',
        section: preset.section,
        enabled: true,
        createdAt: now()
      };
      data.mcpServers.push(server);
    }
    data.enabled[`mcp:${server.id}`] = true;
    savePluginsData(data);
    sendJson(res, 201, { server, plugins: pluginPayload() });
    return;
  }

  if (pathname === '/api/plugins/skills' && method === 'POST') {
    const body = await readJsonBody(req);
    if (!body.name || !body.prompt) throw httpError(400, '技能名称与提示词不能为空');
    const data = getPluginsData();
    const section = SKILL_SECTIONS.some((entry) => entry.id === body.section) ? body.section : 'office';
    const skill = {
      id: `custom-${Date.now().toString(36)}`,
      type: 'skill',
      section,
      name: String(body.name).trim(),
      description: String(body.description || '').trim(),
      category: String(body.category || SKILL_SECTIONS.find((entry) => entry.id === section)?.name || '自定义').trim(),
      icon: body.icon || 'spark',
      kimi: false,
      source: '自定义',
      auth: [],
      authOptional: true,
      tags: Array.isArray(body.tags) ? body.tags.map(String).slice(0, 5) : [],
      prompt: String(body.prompt),
      createdAt: now()
    };
    data.customSkills.unshift(skill);
    data.enabled[skill.id] = true;
    savePluginsData(data);
    sendJson(res, 201, { skill, plugins: pluginPayload() });
    return;
  }

  const skillInstallMatch = pathname.match(/^\/api\/plugins\/skills\/([^/]+)\/install$/);
  if (skillInstallMatch) {
    const id = decodeURIComponent(skillInstallMatch[1]);
    const data = getPluginsData();
    const item = [...CATALOG, ...data.customSkills].find((entry) => entry.id === id && entry.type === 'skill');
    if (!item) throw httpError(404, '技能不存在');
    if (method === 'POST') {
      const body = await readJsonBody(req);
      const status = await installSkill(item, { force: body.force !== false });
      sendJson(res, 200, { status, plugins: pluginPayload() });
      return;
    }
    if (method === 'DELETE') {
      removeSkill(item);
      sendJson(res, 200, { plugins: pluginPayload() });
      return;
    }
  }

  const customSkillMatch = pathname.match(/^\/api\/plugins\/skills\/([^/]+)$/);
  if (customSkillMatch && method === 'DELETE') {
    const id = decodeURIComponent(customSkillMatch[1]);
    const data = getPluginsData();
    data.customSkills = data.customSkills.filter((s) => s.id !== id);
    delete data.enabled[id];
    savePluginsData(data);
    sendJson(res, 200, { plugins: pluginPayload() });
    return;
  }

  if (pathname === '/api/plugins/mcp' && method === 'POST') {
    const body = await readJsonBody(req);
    if (!body.command) throw httpError(400, '请填写启动命令，例如 npx');
    const data = getPluginsData();
    const server = {
      id: `mcp-${Date.now().toString(36)}`,
      presetId: body.presetId ? String(body.presetId) : '',
      name: String(body.name || body.command).trim(),
      description: String(body.description || '').trim(),
      command: String(body.command).trim(),
      args: Array.isArray(body.args) ? body.args.map(String) : (typeof body.args === 'string' ? splitArgs(body.args) : []),
      env: body.env && typeof body.env === 'object' ? body.env : {},
      cwd: body.cwd ? String(body.cwd) : '',
      section: TOOL_SECTIONS.some((entry) => entry.id === body.section) ? body.section : 'other',
      enabled: body.enabled !== false,
      createdAt: now()
    };
    data.mcpServers.push(server);
    data.enabled[`mcp:${server.id}`] = server.enabled;
    savePluginsData(data);
    sendJson(res, 201, { server, plugins: pluginPayload() });
    return;
  }

  const mcpMatch = pathname.match(/^\/api\/plugins\/mcp\/([^/]+)$/);
  if (mcpMatch && method === 'PATCH') {
    const id = decodeURIComponent(mcpMatch[1]);
    const body = await readJsonBody(req);
    const data = getPluginsData();
    const server = data.mcpServers.find((s) => s.id === id);
    if (!server) throw httpError(404, 'MCP 服务器不存在');
    for (const key of ['name', 'description', 'command', 'args', 'env', 'cwd', 'enabled', 'section']) {
      if (body[key] !== undefined) server[key] = body[key];
    }
    if (server.enabled) data.enabled[`mcp:${id}`] = true;
    else delete data.enabled[`mcp:${id}`];
    savePluginsData(data);
    sendJson(res, 200, { server, plugins: pluginPayload() });
    return;
  }
  if (mcpMatch && method === 'DELETE') {
    const id = decodeURIComponent(mcpMatch[1]);
    const data = getPluginsData();
    data.mcpServers = data.mcpServers.filter((s) => s.id !== id);
    delete data.enabled[`mcp:${id}`];
    savePluginsData(data);
    sendJson(res, 200, { plugins: pluginPayload() });
    return;
  }

  const mcpTestMatch = pathname.match(/^\/api\/plugins\/mcp\/([^/]+)\/test$/);
  if (mcpTestMatch && method === 'POST') {
    const id = decodeURIComponent(mcpTestMatch[1]);
    const body = await readJsonBody(req);
    const stored = getPluginsData().mcpServers.find((s) => s.id === id);
    const config = stored || body.server;
    if (!config) throw httpError(404, 'MCP 服务器不存在');
    try {
      const result = await testMcpServer({ ...config, ...body.server });
      sendJson(res, 200, { ok: true, ...result });
    } catch (err) {
      sendJson(res, 200, { ok: false, error: err.message });
    }
    return;
  }

  if (pathname === '/api/workbench' && method === 'GET') {
    sendJson(res, 200, workbenchPayload());
    return;
  }

  if (pathname === '/api/workbench' && method === 'POST') {
    const body = await readJsonBody(req);
    if (!body.name || !Array.isArray(body.pluginIds) || !body.pluginIds.length) {
      throw httpError(400, '请填写名称并至少选择一个插件或技能');
    }
    const data = getWorkbench();
    const item = {
      id: `bench-${Date.now().toString(36)}`,
      name: String(body.name).trim(),
      description: String(body.description || '').trim(),
      label: String(body.label || '自定义').trim(),
      icon: body.icon || 'grid',
      pluginIds: body.pluginIds.map(String),
      custom: true,
      createdAt: now()
    };
    data.custom.push(item);
    saveWorkbench(data);
    sendJson(res, 201, { item, ...workbenchPayload() });
    return;
  }

  const benchMatch = pathname.match(/^\/api\/workbench\/([^/]+)$/);
  if (benchMatch && method === 'DELETE') {
    const data = getWorkbench();
    data.custom = data.custom.filter((b) => b.id !== decodeURIComponent(benchMatch[1]));
    saveWorkbench(data);
    sendJson(res, 200, workbenchPayload());
    return;
  }

  if (pathname === '/api/studio/ppt' && method === 'POST') {
    const body = await readJsonBody(req);
    const sse = new SSE(res);
    const controller = new AbortController();
    let finished = false;
    res.on('close', () => { if (!finished) controller.abort(); });
    try {
      const deck = await generateDeck({
        topic: body.topic,
        audience: body.audience,
        slideCount: body.slideCount,
        style: body.style,
        providerId: body.providerId,
        model: body.model,
        emit: (event, payload) => sse.send(event, payload),
        signal: controller.signal
      });
      sse.send('done', { deck });
    } catch (err) {
      if (!controller.signal.aborted) sse.send('error', { message: err.message || '生成失败' });
    } finally {
      finished = true;
      sse.end();
    }
    return;
  }

  if (pathname === '/api/decks' && method === 'GET') {
    sendJson(res, 200, { items: getDecks().items });
    return;
  }

  const deckMatch = pathname.match(/^\/api\/decks\/([^/]+)$/);
  if (deckMatch) {
    const id = decodeURIComponent(deckMatch[1]);
    if (!/^deck-[a-z0-9]+$/i.test(id)) throw httpError(400, '无效的演示 ID');
    const file = path.join(DECKS_DIR, `${id}.html`);
    if (method === 'GET') {
      if (!fs.existsSync(file)) throw httpError(404, '演示不存在');
      const html = fs.readFileSync(file);
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'content-length': html.length,
        'cache-control': 'no-store',
        ...(searchParams.get('download') ? { 'content-disposition': `attachment; filename="${id}.html"` } : {})
      });
      res.end(html);
      return;
    }
    if (method === 'DELETE') {
      deleteDeck(id);
      sendJson(res, 200, { ok: true });
      return;
    }
  }

  if (pathname === '/api/studio/research' && method === 'POST') {
    const body = await readJsonBody(req);
    const sse = new SSE(res);
    const controller = new AbortController();
    let finished = false;
    res.on('close', () => { if (!finished) controller.abort(); });
    try {
      const report = await generateResearch({
        query: body.query,
        depth: body.depth,
        providerId: body.providerId,
        model: body.model,
        emit: (event, payload) => sse.send(event, payload),
        signal: controller.signal
      });
      sse.send('done', { report });
    } catch (err) {
      if (!controller.signal.aborted) sse.send('error', { message: err.message || '研究失败' });
    } finally {
      finished = true;
      sse.end();
    }
    return;
  }

  if (pathname === '/api/research' && method === 'GET') {
    sendJson(res, 200, { items: getResearchList().items });
    return;
  }

  const researchMatch = pathname.match(/^\/api\/research\/([^/]+)(\/raw)?$/);
  if (researchMatch) {
    const id = decodeURIComponent(researchMatch[1]);
    const item = getResearchList().items.find((r) => r.id === id);
    if (!item) throw httpError(404, '报告不存在');
    const file = path.join(RESEARCH_DIR, item.file);
    if (researchMatch[2]) {
      if (!fs.existsSync(file)) throw httpError(404, '报告文件不存在');
      const content = fs.readFileSync(file);
      res.writeHead(200, {
        'content-type': 'text/markdown; charset=utf-8',
        'content-length': content.length,
        ...(searchParams.get('download') ? { 'content-disposition': `attachment; filename="${item.file}"` } : {})
      });
      res.end(content);
      return;
    }
    if (method === 'GET') {
      const content = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
      sendJson(res, 200, { item, content });
      return;
    }
    if (method === 'DELETE') {
      deleteResearch(id);
      sendJson(res, 200, { ok: true });
      return;
    }
  }

  if (pathname === '/api/studio/images' && method === 'POST') {
    const body = await readJsonBody(req);
    const scope = body.scope || STUDIO_DIR_NAME;
    const workspaceDir = workspaceDirFor(scope, true);
    const result = await generateImages({
      prompt: body.prompt,
      size: body.size,
      count: body.count,
      providerId: body.providerId,
      model: body.model,
      workspaceDir,
      conversationId: scope === STUDIO_DIR_NAME ? '' : scope,
      saveSubdir: body.saveSubdir || 'images'
    });
    const files = result.files.map((f) => ({
      ...f,
      url: `/api/workspace-file?scope=${encodeURIComponent(scope)}&path=${encodeURIComponent(f.relativePath)}`
    }));
    sendJson(res, 200, { files, note: result.note, demo: result.demo, scope });
    return;
  }

  if (pathname === '/api/images' && method === 'GET') {
    const scope = searchParams.get('scope') || STUDIO_DIR_NAME;
    let workspaceDir;
    try { workspaceDir = workspaceDirFor(scope); } catch { workspaceDir = workspaceDirFor(STUDIO_DIR_NAME); }
    const dir = path.join(workspaceDir, 'images');
    const items = [];
    if (fs.existsSync(dir)) {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (!entry.isFile() || !/\.(png|jpe?g|webp|gif|svg)$/i.test(entry.name)) continue;
        const stat = fs.statSync(path.join(dir, entry.name));
        items.push({
          name: entry.name,
          path: `images/${entry.name}`,
          size: stat.size,
          mtime: stat.mtime.toISOString(),
          url: `/api/workspace-file?scope=${encodeURIComponent(scope)}&path=${encodeURIComponent(`images/${entry.name}`)}`
        });
      }
    }
    items.sort((a, b) => b.mtime.localeCompare(a.mtime));
    sendJson(res, 200, { items, scope });
    return;
  }

  if (pathname === '/api/workspace-file' && method === 'GET') {
    const scope = searchParams.get('scope') || STUDIO_DIR_NAME;
    const rel = searchParams.get('path') || '';
    const workspaceDir = workspaceDirFor(scope);
    const abs = resolveWithin(workspaceDir, rel);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) throw httpError(404, '文件不存在');
    const stat = fs.statSync(abs);
    if (stat.size > 50 * 1024 * 1024) throw httpError(413, '文件过大');
    const download = searchParams.get('download') === '1';
    res.writeHead(200, {
      'content-type': mimeType(abs),
      'content-length': stat.size,
      'cache-control': 'no-store',
      ...(download ? { 'content-disposition': `attachment; filename="${path.basename(abs)}"` } : {})
    });
    fs.createReadStream(abs).pipe(res);
    return;
  }

  // Raw workspace route. Unlike /api/workspace-file this keeps directory
  // structure in the URL, so HTML previews can load their relative CSS,
  // scripts, images and fonts.
  const rawMatch = pathname.match(/^\/api\/workspace-raw\/([^/]+)\/(.+)$/);
  if (rawMatch && method === 'GET') {
    const scope = decodeURIComponent(rawMatch[1]);
    const rel = rawMatch[2].split('/').map((part) => decodeURIComponent(part)).join('/');
    const workspaceDir = workspaceDirFor(scope);
    const abs = resolveWithin(workspaceDir, rel);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) throw httpError(404, '文件不存在');
    const stat = fs.statSync(abs);
    if (stat.size > 50 * 1024 * 1024) throw httpError(413, '文件过大');
    const download = searchParams.get('download') === '1';
    const type = mimeType(abs);
    res.writeHead(200, {
      'content-type': type,
      'content-length': stat.size,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...(/^text\/html/i.test(type) ? { 'content-security-policy': 'sandbox allow-scripts allow-forms allow-modals allow-popups allow-downloads' } : {}),
      ...(download ? { 'content-disposition': `attachment; filename="${path.basename(abs)}"` } : {})
    });
    fs.createReadStream(abs).pipe(res);
    return;
  }

  const wsMatch = pathname.match(/^\/api\/workspaces\/([^/]+)\/(info|files|file|mkdir|open)$/);
  if (wsMatch) {
    const scope = decodeURIComponent(wsMatch[1]);
    const action = wsMatch[2];
    const workspaceDir = workspaceDirFor(scope, true);

    if (action === 'info' && method === 'GET') {
      sendJson(res, 200, { scope, path: workspaceDir, exists: fs.existsSync(workspaceDir) });
      return;
    }
    if (action === 'files' && method === 'GET') {
      const recursive = searchParams.get('recursive') === '1';
      const extFilter = searchParams.get('ext');
      const sub = searchParams.get('path') || '.';
      const start = resolveWithin(workspaceDir, sub);
      if (!fs.existsSync(start)) throw httpError(404, '目录不存在');
      const files = [];
      const walk = (dir, depth) => {
        if (files.length >= 1500) return;
        let entries;
        try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
        for (const entry of entries) {
          if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
          const abs = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            if (recursive || depth === 0) walk(abs, depth + 1);
          } else {
            if (extFilter) {
              const exts = extFilter.split(',').map((e) => e.replace(/^\./, '').toLowerCase());
              if (!exts.includes(path.extname(entry.name).slice(1).toLowerCase())) continue;
            }
            const stat = fs.statSync(abs);
            files.push({
              path: path.relative(workspaceDir, abs).replace(/\\/g, '/'),
              name: entry.name,
              size: stat.size,
              mtime: stat.mtime.toISOString(),
              ext: path.extname(entry.name).slice(1).toLowerCase()
            });
          }
        }
      };
      walk(start, 0);
      files.sort((a, b) => b.mtime.localeCompare(a.mtime));
      sendJson(res, 200, { scope, root: workspaceDir, items: files });
      return;
    }
    if (action === 'file') {
      const rel = searchParams.get('path') || '';
      const abs = resolveWithin(workspaceDir, rel);
      if (method === 'GET') {
        if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) throw httpError(404, '文件不存在');
        const stat = fs.statSync(abs);
        if (stat.size > 2 * 1024 * 1024) throw httpError(413, '文本文件超过 2MB');
        sendJson(res, 200, {
          scope,
          path: rel,
          content: fs.readFileSync(abs, 'utf8'),
          size: stat.size,
          mtime: stat.mtime.toISOString()
        });
        return;
      }
      if (method === 'PUT') {
        const body = await readJsonBody(req);
        if (typeof body.content !== 'string') throw httpError(400, '缺少 content');
        if (body.content.length > 5 * 1024 * 1024) throw httpError(413, '文件超过 5MB 上限');
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.writeFileSync(abs, body.content, 'utf8');
        const stat = fs.statSync(abs);
        sendJson(res, 200, {
          ok: true,
          path: rel,
          size: stat.size,
          mtime: stat.mtime.toISOString()
        });
        return;
      }
      if (method === 'DELETE') {
        if (!fs.existsSync(abs)) throw httpError(404, '文件不存在');
        fs.rmSync(abs, { recursive: true, force: true });
        sendJson(res, 200, { ok: true });
        return;
      }
    }
    if (action === 'mkdir' && method === 'POST') {
      const body = await readJsonBody(req);
      fs.mkdirSync(resolveWithin(workspaceDir, body.path || ''), { recursive: true });
      sendJson(res, 200, { ok: true });
      return;
    }
    if (action === 'open' && method === 'POST') {
      openFolder(workspaceDir);
      sendJson(res, 200, { ok: true, path: workspaceDir });
      return;
    }
  }

  if (pathname === '/api/conversations' && method === 'GET') { /* handled above */ }

  throw httpError(404, `接口不存在：${method} ${pathname}`);
}

/* --------------------------------- helpers --------------------------------- */

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function pluginPayload() {
  const data = getPluginsData();
  const custom = data.customSkills.map((skill) => ({
    ...skill,
    type: 'skill',
    section: skill.section || 'office',
    category: skill.category || '自定义',
    auth: [],
    authOptional: true
  }));
  const installedPresets = new Set(data.mcpServers.map((server) => server.presetId).filter(Boolean));
  const mobileBlockedIds = new Set(['officecli', 'ppt-master']);
  const builtIn = CATALOG
    .filter((item) => !(item.kind === 'mcp' && !item.serverId && installedPresets.has(item.id)))
    .map((item) => ({
      ...item,
      ...logoFields(item),
      mobileAvailable: !(RUNTIME.embedded && (mobileBlockedIds.has(item.id) || item.kind === 'mcp')),
      ...(RUNTIME.embedded && item.id === 'code-interpreter'
        ? { description: '在 Android 内置运行时执行 JavaScript 与内置 sh 子集命令（无 child_process / Python）。' }
        : {})
    }));
  const customSkillItems = custom.map((skill) => ({ ...skill, ...logoFields(skill) }));
  const mcpItems = data.mcpServers.map((server) => {
    const preset = CATALOG.find((entry) => entry.id === server.presetId);
    const item = mcpCatalogItem({ ...server, name: preset?.name || server.name });
    return {
      ...item,
      ...logoFields(preset ? { ...preset, type: 'tool' } : item),
      installed: true,
      command: server.command,
      args: server.args || []
    };
  });
  const catalog = [...builtIn, ...customSkillItems, ...mcpItems];
  const skillStatus = {};
  for (const item of catalog) {
    if (item.type !== 'skill') continue;
    item.github = githubSourceFor(item);
    skillStatus[item.id] = skillInstallStatus(item);
  }
  const enabled = {};
  const configured = {};
  for (const item of catalog) {
    const server = item.serverId ? data.mcpServers.find((entry) => entry.id === item.serverId) : null;
    enabled[item.id] = item.kind === 'mcp' && item.serverId
      ? Boolean(server && server.enabled !== false && data.enabled[item.id] !== false)
      : data.enabled[item.id] !== false;
    configured[item.id] = item.kind === 'mcp' && item.serverId
      ? true
      : isConfigured(item, data.credentials?.[item.id] || {});
  }
  return {
    enabled,
    configured,
    customSkills: data.customSkills,
    mcpServers: data.mcpServers,
    catalog,
    tools: catalog.filter((item) => item.type === 'tool'),
    skills: catalog.filter((item) => item.type === 'skill'),
    skillStatus,
    presets: WORKBENCH_PRESETS,
    sections: { tools: TOOL_SECTIONS, skills: SKILL_SECTIONS },
    mcpStatus: getMcpStatus(data.mcpServers)
  };
}

function workbenchPayload() {
  return {
    presets: WORKBENCH_PRESETS,
    custom: getWorkbench().custom
  };
}

function ensureDailyDigest() {
  try {
    const settings = getSettings();
    if (!settings.notifications?.enabled || !settings.notifications?.dailyDigest) return;
    const today = dayKey();
    const notifications = getNotifications();
    if (notifications.lastDigest === today) return;
    const usage = usageSummary();
    const tasks = getTasks().items.filter((t) => t.enabled);
    const unread = notifications.items.filter((n) => !n.read).length;
    const parts = [];
    if (usage.todayRequests) parts.push(`今天已使用 ${usage.today.toLocaleString()} tokens（${usage.todayRequests} 次请求）`);
    else parts.push('今天还没有模型调用记录');
    parts.push(tasks.length ? `${tasks.length} 个定时任务已启用` : '暂无启用的定时任务');
    if (unread) parts.push(`${unread} 条未读通知`);
    addNotification({
      title: `${today} · 今日概览`,
      body: parts.join('。'),
      type: 'digest'
    });
    setLastDigest(today);
  } catch (err) {
    console.error('[Cuti] digest failed:', err.message);
  }
}

async function fetchModels(provider) {
  if (!provider) throw httpError(404, '提供商不存在');
  if (!provider.baseUrl) throw httpError(400, '缺少 Base URL');
  if (!provider.apiKey && !/localhost|127\.0\.0\.1|0\.0\.0\.0/.test(provider.baseUrl)) {
    throw httpError(400, '缺少 API Key');
  }
  const base = provider.baseUrl.replace(/\/+$/, '');
  let res;
  try {
    res = await fetch(`${base}/models`, {
      headers: {
        ...(provider.apiKey ? { authorization: `Bearer ${provider.apiKey}` } : {}),
        'user-agent': 'CutiAIBrowser/1.0'
      },
      signal: AbortSignal.timeout(15000)
    });
  } catch (err) {
    throw httpError(502, `无法连接 ${base}：${err.message}`);
  }
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = null; }
  if (!res.ok) {
    throw httpError(502, `接口返回 ${res.status}：${truncate(data?.error?.message || text, 500)}`);
  }
  const list = Array.isArray(data?.data) ? data.data : (Array.isArray(data?.models) ? data.models : []);
  const models = list.map((m) => (typeof m === 'string' ? m : m.id || m.name)).filter(Boolean);
  if (!models.length) {
    throw httpError(502, '接口没有返回模型列表。可手动填写模型名。');
  }
  return models;
}

function splitArgs(input) {
  const text = String(input || '').trim();
  if (!text) return [];
  const out = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m;
  while ((m = re.exec(text)) !== null) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}

function saveUpload(conversation, body) {
  const name = safeName(body.name || 'attachment', 'attachment');
  const dataUrl = String(body.data || '');
  const match = dataUrl.match(/^data:([^;,]+)?(;base64)?,([\s\S]*)$/);
  let buffer;
  let mime = body.mime || 'application/octet-stream';
  if (match) {
    mime = match[1] || mime;
    buffer = match[2] ? Buffer.from(match[3], 'base64') : Buffer.from(decodeURIComponent(match[3]), 'utf8');
  } else if (typeof body.text === 'string') {
    buffer = Buffer.from(body.text, 'utf8');
    mime = body.mime || 'text/plain';
  } else {
    throw httpError(400, '无效的附件数据');
  }
  const uploadLimit = maxUploadBytes(getSettings());
  if (buffer.length > uploadLimit) throw httpError(413, `附件超过 ${Math.round(uploadLimit / 1024 / 1024)}MB`);
  const ext = path.extname(name);
  const fileName = `${Date.now().toString(36)}-${name}${ext ? '' : extFromMime(mime)}`;
  const rel = `uploads/${fileName}`;
  const abs = resolveWithin(conversation.workspaceDir, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, buffer);
  return {
    name,
    path: rel,
    mime: mime.split(';')[0],
    size: buffer.length
  };
}

function extFromMime(mime) {
  const m = String(mime || '').toLowerCase();
  if (m.includes('png')) return '.png';
  if (m.includes('jpeg') || m.includes('jpg')) return '.jpg';
  if (m.includes('webp')) return '.webp';
  if (m.includes('gif')) return '.gif';
  if (m.includes('svg')) return '.svg';
  if (m.includes('pdf')) return '.pdf';
  if (m.includes('json')) return '.json';
  if (m.includes('csv')) return '.csv';
  if (m.includes('markdown')) return '.md';
  if (m.startsWith('text/')) return '.txt';
  return '.bin';
}

function openFolder(dir) {
  fs.mkdirSync(dir, { recursive: true });
  if (RUNTIME.termux) {
    spawnDetached('termux-open', [dir]);
    return;
  }
  if (isMobileRuntime()) return;
  if (process.platform === 'win32') {
    spawnDetached('explorer.exe', [dir], { windowsHide: true });
  } else if (process.platform === 'darwin') {
    spawnDetached('open', [dir]);
  } else {
    spawnDetached('xdg-open', [dir]);
  }
}

/* ---------------------------------- start ---------------------------------- */

let schedulerStarted = false;

export async function startServer({ port = PORT, host = HOST, openBrowser } = {}) {
  if (server) return { server, port: server.address()?.port || port, url: '', token: AUTH_TOKEN };

  markRunningAsInterrupted();
  cleanupOldCheckpoints(7);
  server = createServer();

  await new Promise((resolve, reject) => {
    const onError = (err) => {
      server.off('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.off('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });

  server.on('error', (err) => {
    console.error('[Cuti] HTTP server error:', err.message || err);
  });
  const actualPort = server.address()?.port || port;
  const displayHost = host === '0.0.0.0' ? '127.0.0.1' : host;
  const url = `http://${displayHost}:${actualPort}`;
  const openUrl = AUTH_TOKEN ? `${url}/?token=${AUTH_TOKEN}` : url;
  const settings = getSettings();
  console.log('');
  console.log('  ██████╗██╗   ██╗████████╗██╗');
  console.log('  ██╔════╝██║   ██║╚══██╔══╝██║');
  console.log('  ██║     ██║   ██║   ██║   ██║');
  console.log('  ██║     ██║   ██║   ██║   ██║');
  console.log('  ╚██████╗╚██████╔╝   ██║   ██║');
  console.log('   ╚═════╝ ╚═════╝    ╚═╝   ╚═╝   CutiAIBrowser ' + VERSION);
  console.log('');
  console.log(`  → 打开：${openUrl}`);
  console.log(`  → 运行时：${runtimeInfo().label}`);
  console.log(`  → 数据：${DATA_DIR}`);
  console.log(`  → 工作区：${settings.workspaceRoot}`);
  if (AUTH_TOKEN) console.log('  → 已启用本机访问令牌；请使用上面的完整链接打开。');
  console.log('  → 按 Ctrl+C 停止');
  console.log('');

  if (!schedulerStarted) {
    schedulerStarted = true;
    startScheduler();
  }
  applyRetention().catch((err) => console.error('[Cuti] retention failed:', err.message));

  const shouldOpen = openBrowser !== undefined
    ? Boolean(openBrowser)
    : process.env.CUTI_NO_OPEN !== '1' && !isMobileRuntime() && process.env.NODE_ENV !== 'test';
  if (shouldOpen) {
    setTimeout(() => {
      if (process.platform === 'win32') {
        spawnDetached('cmd.exe', ['/c', 'start', '', openUrl], { windowsHide: true });
      } else if (process.platform === 'darwin') {
        spawnDetached('open', [openUrl]);
      }
    }, 600);
  }

  return { server, port: actualPort, url, openUrl, token: AUTH_TOKEN };
}

export async function stopServer() {
  for (const run of chatRuns.values()) {
    run.userStopped = true;
    try { run.controller.abort(); } catch { /* noop */ }
    saveRunCheckpoint({ ...run, status: 'interrupted' });
  }
  disposeAll();
  if (!server) return;
  const current = server;
  server = null;
  try { current.closeAllConnections?.(); } catch { /* ignore */ }
  await new Promise((resolve) => {
    const timer = setTimeout(resolve, 1200);
    timer.unref?.();
    current.close(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}

function shutdown() {
  console.log('\n[Cuti] 正在退出…');
  stopServer().finally(() => process.exit(0));
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  startServer().catch((err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`\n[Cuti] 端口 ${PORT} 已被占用。请设置 PORT 环境变量后重启，例如：`);
      console.error('  Windows PowerShell:  $env:PORT=3211; npm start');
    } else {
      console.error('[Cuti] 启动失败:', err);
    }
    process.exit(1);
  });
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
