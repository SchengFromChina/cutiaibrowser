import { ROOT, VERSION } from './paths.js';
import { shortId, truncate } from './util.js';
import { RUNTIME } from './runtime.js';

let spawnRef = null;
async function getSpawn() {
  if (RUNTIME.embedded) throw new Error('Android 内置模式不支持 stdio MCP；请使用 HTTP MCP 或 Termux 模式。');
  if (!spawnRef) {
    try {
      const mod = await import('node:child_process');
      spawnRef = mod.spawn;
    } catch {
      throw new Error('当前运行时没有 child_process，无法启动本地 MCP 服务器。');
    }
  }
  return spawnRef;
}

/**
 * 极简 MCP stdio 客户端。
 * 说明：MCP 服务器是用户显式配置的本地命令，拥有与本进程相同的权限。
 * 仅在 127.0.0.1 上运行，并请只添加可信的服务器。
 */
class McpClient {
  constructor(config) {
    this.config = config;
    this.id = config.id;
    this.proc = null;
    this.buffer = '';
    this.pending = new Map();
    this.nextId = 1;
    this.tools = null;
    this.stderr = '';
    this.ready = false;
    this.startPromise = null;
  }

  logError(text) {
    this.stderr = truncate((this.stderr + text).slice(-4000), 4000);
  }

  async start() {
    if (this.ready) return this;
    if (this.startPromise) return this.startPromise;
    this.startPromise = this.#doStart().finally(() => { this.startPromise = null; });
    return this.startPromise;
  }

  async #doStart() {
    const { command, args = [], env = {} } = this.config;
    if (!command) throw new Error('MCP 服务器缺少启动命令');
    const spawn = await getSpawn();
    this.proc = spawn(command, args, {
      cwd: this.config.cwd || ROOT,
      env: { ...process.env, ...env },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      shell: process.platform === 'win32'
    });

    this.proc.stdout.on('data', (chunk) => this.#onData(chunk));
    this.proc.stderr.on('data', (chunk) => this.logError(String(chunk)));
    this.proc.on('exit', (code) => {
      this.ready = false;
      this.tools = null;
      for (const [, waiter] of this.pending) {
        clearTimeout(waiter.timer);
        waiter.reject(new Error(`MCP 服务器已退出 (code ${code})${this.stderr ? `：${this.stderr.slice(-600)}` : ''}`));
      }
      this.pending.clear();
    });
    this.proc.on('error', (err) => this.logError(err.message));

    const init = await this.request('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: { roots: { listChanged: false } },
      clientInfo: { name: 'CutiAIBrowser', version: VERSION }
    }, 20000);
    this.notify('notifications/initialized');
    const tools = await this.request('tools/list', {}, 20000);
    this.tools = Array.isArray(tools?.tools) ? tools.tools : [];
    this.ready = true;
    this.initResult = init;
    return this;
  }

  #onData(chunk) {
    this.buffer += chunk.toString('utf8');
    let index;
    while ((index = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, index).trim();
      this.buffer = this.buffer.slice(index + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      if (msg.id !== undefined && this.pending.has(msg.id)) {
        const waiter = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        clearTimeout(waiter.timer);
        if (msg.error) waiter.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else waiter.resolve(msg.result);
      }
    }
  }

  request(method, params = {}, timeout = 30000) {
    if (!this.proc) return Promise.reject(new Error('MCP 服务器未启动'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`MCP 请求超时：${method}`));
      }, timeout);
      this.pending.set(id, { resolve, reject, timer });
      const payload = JSON.stringify({ jsonrpc: '2.0', id, method, params });
      this.proc.stdin.write(payload + '\n', (err) => {
        if (err) {
          clearTimeout(timer);
          this.pending.delete(id);
          reject(err);
        }
      });
    });
  }

  notify(method, params = {}) {
    if (!this.proc?.stdin.writable) return;
    this.proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
  }

  async callTool(name, args = {}) {
    const result = await this.request('tools/call', { name, arguments: args }, 120000);
    const parts = [];
    if (Array.isArray(result?.content)) {
      for (const item of result.content) {
        if (item.type === 'text') parts.push(item.text);
        else if (item.type === 'image') parts.push(`[图片 ${item.mimeType || ''}]`);
        else if (item.type === 'resource') parts.push(item.resource?.text || `[资源 ${item.resource?.uri || ''}]`);
        else parts.push(JSON.stringify(item));
      }
    }
    if (result?.structuredContent) parts.push(JSON.stringify(result.structuredContent, null, 2));
    if (result?.isError) throw new Error(parts.join('\n') || 'MCP 工具返回错误');
    return parts.join('\n').trim() || '(无输出)';
  }

  dispose() {
    try { this.proc?.kill(); } catch { /* noop */ }
    this.proc = null;
    this.ready = false;
    this.tools = null;
  }
}

const clients = new Map();

function safeId(value) {
  return String(value || '').replace(/[^a-zA-Z0-9_]/g, '_');
}

export function mcpToolName(serverId, toolName) {
  return `mcp__${safeId(serverId)}__${safeId(toolName)}`.slice(0, 64);
}

export async function getMcpTools(servers = []) {
  if (RUNTIME.embedded) {
    return (servers || []).filter((config) => config?.id && config?.command && !config.disabled).map((config) => ({
      serverId: config.id,
      serverName: config.name || config.id,
      error: 'Android 内置模式不支持 stdio MCP；请改用 HTTP MCP 或 Termux 模式。'
    }));
  }
  const out = [];
  for (const config of servers) {
    if (!config?.id || !config?.command || config.disabled) continue;
    let client = clients.get(config.id);
    const signature = JSON.stringify([config.command, config.args, config.env, config.cwd]);
    if (!client || client.signature !== signature) {
      client?.dispose();
      client = new McpClient(config);
      client.signature = signature;
      clients.set(config.id, client);
    }
    try {
      await client.start();
      for (const tool of client.tools || []) {
        out.push({
          serverId: config.id,
          serverName: config.name || config.id,
          toolName: tool.name,
          exposedName: mcpToolName(config.id, tool.name),
          description: tool.description || '',
          inputSchema: tool.inputSchema || { type: 'object', properties: {} }
        });
      }
    } catch (err) {
      out.push({
        serverId: config.id,
        serverName: config.name || config.id,
        error: err.message
      });
    }
  }
  return out;
}

export async function callMcpTool(serverId, toolName, args = {}) {
  if (RUNTIME.embedded) throw new Error('Android 内置模式不支持 stdio MCP；请使用 HTTP MCP 或 Termux 模式。');
  const client = clients.get(serverId);
  if (!client) throw new Error('MCP 服务器尚未连接');
  await client.start();
  return client.callTool(toolName, args);
}

export function getMcpStatus(servers = []) {
  return servers.map((s) => {
    const client = clients.get(s.id);
    return {
      id: s.id,
      name: s.name,
      command: s.command,
      args: s.args || [],
      enabled: s.enabled !== false,
      connected: Boolean(client?.ready),
      tools: (client?.tools || []).map((t) => ({ name: t.name, description: t.description || '' })),
      error: client?.stderr ? truncate(client.stderr, 1000) : ''
    };
  });
}

export async function testMcpServer(config) {
  if (RUNTIME.embedded) throw new Error('Android 内置模式不支持 stdio MCP；请使用 HTTP MCP 或 Termux 模式。');
  const temp = new McpClient({ ...config, id: config.id || `test-${shortId()}` });
  try {
    await temp.start();
    const tools = (temp.tools || []).map((t) => ({ name: t.name, description: t.description || '' }));
    return { ok: true, tools, serverInfo: temp.initResult?.serverInfo || null };
  } finally {
    temp.dispose();
  }
}

export function disposeAll() {
  for (const client of clients.values()) client.dispose();
  clients.clear();
}

process.on('exit', disposeAll);
