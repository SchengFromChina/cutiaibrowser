import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import util, { TextDecoder, TextEncoder } from 'node:util';
import zlib from 'node:zlib';
import events from 'node:events';
import stream from 'node:stream';
import { fileURLToPath } from 'node:url';

/*
 * A small in-process command runtime for Android builds that do not expose
 * child_process (nodejs-mobile).  It intentionally implements a useful subset
 * of sh plus a JavaScript runner instead of pretending to be a real shell.
 *
 * Security model: every filesystem path is resolved inside the conversation
 * workspace.  Network access can be disabled with CUTI_MOBILE_ALLOW_NETWORK=0.
 */

const MOBILE_BUILTINS = new Set([
  'pwd', 'cd', 'ls', 'cat', 'head', 'tail', 'wc', 'grep', 'find',
  'mkdir', 'rm', 'cp', 'mv', 'touch', 'echo', 'printf', 'date', 'env',
  'du', 'df', 'sha256sum', 'base64', 'curl', 'which', 'sleep', 'true', 'false',
  'node', 'js'
]);

const MAX_OUTPUT = 24 * 1024;
const DEFAULT_TIMEOUT = 30;

function capAppend(current, chunk, limit = MAX_OUTPUT) {
  const next = current + chunk;
  return next.length > limit ? next.slice(0, limit) : next;
}

function normalizeOptions(shell, timeoutSec, allowNetwork) {
  return {
    shell: String(shell || 'auto').toLowerCase(),
    timeout: Math.min(300, Math.max(3, Number(timeoutSec) || DEFAULT_TIMEOUT)) * 1000,
    allowNetwork: allowNetwork === undefined
      ? process.env.CUTI_MOBILE_ALLOW_NETWORK !== '0'
      : Boolean(allowNetwork)
  };
}

function tokenize(line) {
  const tokens = [];
  let current = '';
  let quote = '';
  let escaped = false;
  const push = () => {
    if (current !== '') {
      tokens.push(current);
      current = '';
    }
  };
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (escaped) {
      current += ch;
      escaped = false;
      continue;
    }
    if (ch === '\\' && quote !== "'") {
      escaped = true;
      continue;
    }
    if (quote) {
      if (ch === quote) quote = '';
      else current += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '2' && line[i + 1] === '>' && line[i + 2] === '&' && line[i + 3] === '1') {
      push();
      tokens.push('2>&1');
      i += 3;
      continue;
    }
    if (ch === '2' && line[i + 1] === '>') {
      push();
      if (line[i + 2] === '>') {
        tokens.push('2>>');
        i += 2;
      } else {
        tokens.push('2>');
        i += 1;
      }
      continue;
    }
    if (ch === ';' || ch === '|' || ch === '&' || ch === '>' || ch === '<') {
      push();
      if (ch === '>' && line[i + 1] === '>') {
        tokens.push('>>');
        i += 1;
      } else if (ch === '|' && line[i + 1] === '|') {
        tokens.push('||');
        i += 1;
      } else if (ch === '&' && line[i + 1] === '&') {
        tokens.push('&&');
        i += 1;
      } else {
        tokens.push(ch);
      }
      continue;
    }
    if (/\s/.test(ch)) {
      push();
      continue;
    }
    current += ch;
  }
  push();
  return tokens;
}

function parseScript(tokens) {
  const groups = [];
  let group = { connector: ';', pipeline: [] };
  let command = { argv: [], stdinFile: '', stdoutFile: '', append: false, stderrFile: '', stderrAppend: false, mergeStderr: false };
  const finishCommand = () => {
    if (command.argv.length || command.stdinFile || command.stdoutFile) {
      group.pipeline.push(command);
    }
    command = { argv: [], stdinFile: '', stdoutFile: '', append: false, stderrFile: '', stderrAppend: false, mergeStderr: false };
  };
  const finishGroup = () => {
    finishCommand();
    if (group.pipeline.length) groups.push(group);
    group = { connector: ';', pipeline: [] };
  };
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (token === ';' || token === '&&' || token === '||') {
      finishGroup();
      group.connector = token;
      continue;
    }
    if (token === '|') {
      finishCommand();
      continue;
    }
    if (token === '>' || token === '>>') {
      const target = tokens[i + 1];
      if (target) {
        command.stdoutFile = target;
        command.append = token === '>>';
        i += 1;
      }
      continue;
    }
    if (token === '2>&1') {
      command.mergeStderr = true;
      continue;
    }
    if (token === '2>' || token === '2>>') {
      const target = tokens[i + 1];
      if (target === '&1') {
        command.mergeStderr = true;
        i += 1;
      } else if (target) {
        command.stderrFile = target;
        command.stderrAppend = token === '2>>';
        i += 1;
      }
      continue;
    }
    if (token === '<') {
      const target = tokens[i + 1];
      if (target) {
        command.stdinFile = target;
        i += 1;
      }
      continue;
    }
    command.argv.push(token);
  }
  finishGroup();
  return groups;
}

function inside(root, target) {
  const rel = path.relative(root, target);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function resolveWorkspacePath(cwd, input, { allowMissing = true } = {}) {
  const raw = String(input || '.');
  const abs = path.resolve(cwd, raw);
  if (!inside(cwd, abs)) throw new Error(`路径越出工作区：${input}`);
  if (!allowMissing && !fs.existsSync(abs)) throw new Error(`路径不存在：${input}`);
  return abs;
}

function formatListing(cwd, abs, { long = false, all = false } = {}) {
  const stat = fs.statSync(abs);
  if (!stat.isDirectory()) return `${path.basename(abs)}\n`;
  const entries = fs.readdirSync(abs, { withFileTypes: true })
    .filter((entry) => all || !entry.name.startsWith('.'))
    .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));
  if (!long) {
    return entries.map((entry) => `${entry.name}${entry.isDirectory() ? '/' : ''}`).join('\n') + (entries.length ? '\n' : '');
  }
  const rows = entries.map((entry) => {
    const full = path.join(abs, entry.name);
    let size = 0;
    try { size = fs.statSync(full).size; } catch { /* ignore */ }
    return `${entry.isDirectory() ? 'd' : '-'} ${String(size).padStart(10)} ${entry.name}${entry.isDirectory() ? '/' : ''}`;
  });
  return rows.join('\n') + (rows.length ? '\n' : '');
}

function readInput(state, command) {
  if (command.stdinFile) {
    return fs.readFileSync(resolveWorkspacePath(state.cwd, command.stdinFile, { allowMissing: false }), 'utf8');
  }
  return state.stdin || '';
}

function splitLines(text) {
  return String(text || '').replace(/\r\n/g, '\n').split('\n');
}

function applyRedirection(state, command, result) {
  let stdout = result.stdout || '';
  let stderr = result.stderr || '';
  if (command.mergeStderr) {
    stdout += stderr;
    stderr = '';
  }
  if (command.stdoutFile) {
    const target = resolveWorkspacePath(state.cwd, command.stdoutFile);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    if (command.append) fs.appendFileSync(target, stdout, 'utf8');
    else fs.writeFileSync(target, stdout, 'utf8');
    stdout = '';
  }
  if (command.stderrFile) {
    const target = resolveWorkspacePath(state.cwd, command.stderrFile);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    if (command.stderrAppend) fs.appendFileSync(target, stderr, 'utf8');
    else fs.writeFileSync(target, stderr, 'utf8');
    stderr = '';
  }
  return { stdout, stderr, code: result.code || 0 };
}

const SINGLE_PATH_METHODS = new Set([
  'access', 'appendFile', 'chmod', 'chown', 'createReadStream', 'createWriteStream',
  'exists', 'existsSync', 'lchmod', 'lchown', 'lstat', 'lutimes', 'mkdir', 'mkdtemp',
  'open', 'openAsBlob', 'opendir', 'readFile', 'readdir', 'readlink', 'realpath',
  'rm', 'rmdir', 'stat', 'statfs', 'truncate', 'unlink', 'utimes', 'watch', 'writeFile'
]);
const DOUBLE_PATH_METHODS = new Set([
  'copyFile', 'cp', 'link', 'rename', 'symlink'
]);

function makeFsProxy(cwd) {
  const normalize = (arg) => {
    if (typeof arg === 'string' && arg) return resolveWorkspacePath(cwd, arg);
    if (Buffer.isBuffer(arg)) return Buffer.from(resolveWorkspacePath(cwd, arg.toString()));
    if (arg && typeof arg === 'object' && arg.protocol === 'file:' && typeof arg.href === 'string') {
      return resolveWorkspacePath(cwd, fileURLToPath(arg));
    }
    return arg;
  };
  const wrap = (fn, baseName) => function guarded(...args) {
    if (SINGLE_PATH_METHODS.has(baseName) && args.length) {
      args[0] = normalize(args[0]);
    } else if (DOUBLE_PATH_METHODS.has(baseName) && args.length > 1) {
      args[0] = normalize(args[0]);
      args[1] = normalize(args[1]);
    }
    return fn.apply(fs, args);
  };
  const proxy = {};
  for (const key of Object.keys(fs)) {
    const value = fs[key];
    if (typeof value === 'function') {
      const baseName = key.replace(/Sync$/, '');
      proxy[key] = wrap(value, baseName);
    } else {
      proxy[key] = value;
    }
  }
  const promises = {};
  for (const key of Object.keys(fs.promises || {})) {
    const value = fs.promises[key];
    if (typeof value === 'function') {
      promises[key] = function guarded(...args) {
        if (SINGLE_PATH_METHODS.has(key) && args.length) {
          args[0] = normalize(args[0]);
        } else if (DOUBLE_PATH_METHODS.has(key) && args.length > 1) {
          args[0] = normalize(args[0]);
          args[1] = normalize(args[1]);
        }
        return value.apply(fs.promises, args);
      };
    } else {
      promises[key] = value;
    }
  }
  proxy.promises = promises;
  return proxy;
}

function buildJsContext({ cwd, stdout, stderr, allowNetwork, timeout }) {
  const moduleCache = new Map();

  const consoleProxy = {
    log: (...args) => { stdout.value = capAppend(stdout.value, `${args.map(String).join(' ')}\n`); },
    info: (...args) => { stdout.value = capAppend(stdout.value, `${args.map(String).join(' ')}\n`); },
    warn: (...args) => { stderr.value = capAppend(stderr.value, `${args.map(String).join(' ')}\n`); },
    error: (...args) => { stderr.value = capAppend(stderr.value, `${args.map(String).join(' ')}\n`); },
    debug: (...args) => { stdout.value = capAppend(stdout.value, `${args.map(String).join(' ')}\n`); }
  };

  const fsProxy = makeFsProxy(cwd);
  const safeEnv = {};
  for (const key of ['LANG', 'LC_ALL', 'TZ', 'TMPDIR', 'HOME']) {
    if (process.env[key]) safeEnv[key] = process.env[key];
  }
  const processProxy = {
    argv: ['node', 'script.js'],
    env: safeEnv,
    platform: process.platform,
    arch: process.arch,
    versions: process.versions,
    cwd: () => cwd,
    exit: (code) => { throw new Error(`脚本调用了 process.exit(${code})`); },
    nextTick: (fn, ...args) => process.nextTick(fn, ...args),
    stdout: { write: (text) => { stdout.value = capAppend(stdout.value, String(text)); } },
    stderr: { write: (text) => { stderr.value = capAppend(stderr.value, String(text)); } }
  };

  const context = vm.createContext({
    console: consoleProxy,
    process: processProxy,
    Buffer,
    URL,
    URLSearchParams,
    TextEncoder,
    TextDecoder,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    setImmediate,
    clearImmediate,
    queueMicrotask,
    fetch: allowNetwork ? globalThis.fetch : () => { throw new Error('移动端网络访问已关闭'); },
    AbortController,
    AbortSignal,
    Response,
    Request,
    Headers,
    Blob,
    FormData,
    atob: (value) => Buffer.from(String(value), 'base64').toString('binary'),
    btoa: (value) => Buffer.from(String(value), 'binary').toString('base64')
  });

  function builtinModule(name) {
    if (name === 'fs') return fsProxy;
    if (name === 'path') return path;
    if (name === 'crypto') return crypto;
    if (name === 'zlib') return zlib;
    if (name === 'util') return util;
    if (name === 'url') return { URL, URLSearchParams };
    if (name === 'buffer') return { Buffer };
    if (name === 'events') return events;
    if (name === 'stream') return stream;
    if (name === 'os') return { platform: () => process.platform, arch: () => process.arch, cwd: () => cwd, tmpdir: () => safeEnv.TMPDIR || '/tmp' };
    if (name === 'child_process' || name === 'cluster' || name === 'worker_threads') {
      throw new Error(`移动端不支持 ${name}；请用 JS 或内置命令完成。`);
    }
    return null;
  }

  function makeRequire(fromFile) {
    return function require(name) {
      const request = String(name || '');
      if (request.startsWith('node:')) return makeRequire(fromFile)(request.slice(5));
      if (request.startsWith('.')) {
        const base = path.resolve(path.dirname(fromFile), request);
        const candidates = [base, `${base}.js`, `${base}.json`, path.join(base, 'index.js')];
        const hit = candidates.find((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile());
        if (!hit) throw new Error(`找不到模块：${name}`);
        if (moduleCache.has(hit)) return moduleCache.get(hit).exports;
        if (hit.endsWith('.json')) {
          const value = JSON.parse(fs.readFileSync(hit, 'utf8'));
          const module = { exports: value };
          moduleCache.set(hit, module);
          return value;
        }
        const module = { exports: {} };
        moduleCache.set(hit, module);
        const code = fs.readFileSync(hit, 'utf8');
        const fn = new vm.Script(
          `(function (exports, require, module, __filename, __dirname) {\n${code}\n})`,
          { filename: hit }
        ).runInContext(context);
        fn(module.exports, makeRequire(hit), module, hit, path.dirname(hit));
        return module.exports;
      }
      const mod = builtinModule(request);
      if (mod && typeof mod.then === 'function') {
        throw new Error(`模块 ${request} 需要异步加载，请改用 fs/path/crypto 等同步模块。`);
      }
      if (mod) return mod;
      throw new Error(`移动端未提供模块：${request}`);
    };
  }

  return { context, makeRequire, consoleProxy, processProxy, fsProxy };
}

async function executeJs(state, argv, options) {
  let file = '';
  let code = '';
  const rest = [];
  if (argv[0] === '-e' || argv[0] === '--eval') {
    code = argv[1] || '';
    rest.push(...argv.slice(2));
  } else {
    file = argv[0] || '';
    rest.push(...argv.slice(1));
    if (!file) throw new Error('用法：node <file.js> 或 node -e "<code>"');
  }
  const absFile = file ? resolveWorkspacePath(state.cwd, file, { allowMissing: false }) : path.join(state.cwd, '[eval].js');
  if (file) code = fs.readFileSync(absFile, 'utf8');
  if (!code.trim()) throw new Error('脚本内容为空');

  const stdout = { value: '' };
  const stderr = { value: '' };
  const sandbox = buildJsContext({
    cwd: state.cwd,
    stdout,
    stderr,
    allowNetwork: options.allowNetwork,
    timeout: options.timeout
  });
  sandbox.processProxy.argv = ['node', file || '[eval].js', ...rest];
  const module = { exports: {} };
  const filename = absFile;
  const dirname = path.dirname(absFile);
  const script = new vm.Script(
    `(function (exports, require, module, __filename, __dirname) {\n${code}\n})`,
    { filename }
  );
  const fn = script.runInContext(sandbox.context, { timeout: options.timeout });
  let timer = null;
  const timeoutPromise = new Promise((resolve) => {
    timer = setTimeout(() => resolve('__TIMEOUT__'), options.timeout);
  });
  let result;
  try {
    result = await Promise.race([
      Promise.resolve(fn(module.exports, sandbox.makeRequire(filename), module, filename, dirname)),
      timeoutPromise
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (result === '__TIMEOUT__') {
    return { stdout: stdout.value, stderr: `${stderr.value}\n命令超时（${options.timeout / 1000}s）`, code: 124 };
  }
  return { stdout: stdout.value, stderr: stderr.value, code: 0 };
}

async function executeBuiltin(state, argv, options) {
  const name = argv[0];
  const args = argv.slice(1);
  const out = (text) => ({ stdout: text, stderr: '', code: 0 });
  const fail = (message, code = 1) => ({ stdout: '', stderr: `${message}\n`, code });
  const readText = () => readInput(state, { stdinFile: '' });

  switch (name) {
    case 'pwd':
      return out(`${state.cwd}\n`);
    case 'cd': {
      const target = args[0] || cwdHome(state);
      const abs = resolveWorkspacePath(state.cwd, target);
      if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) return fail(`cd: 不是目录：${target}`);
      state.cwd = abs;
      return out('');
    }
    case 'ls': {
      const long = args.includes('-l');
      const all = args.includes('-a') || args.includes('-A');
      const targets = args.filter((arg) => !arg.startsWith('-'));
      const list = targets.length ? targets : ['.'];
      let text = '';
      for (const target of list) {
        const abs = resolveWorkspacePath(state.cwd, target, { allowMissing: false });
        if (list.length > 1) text += `${target}:\n`;
        text += formatListing(state.cwd, abs, { long, all });
      }
      return out(text);
    }
    case 'cat': {
      const files = args.filter((arg) => !arg.startsWith('-'));
      if (!files.length) return out(readText());
      let text = '';
      for (const file of files) {
        text += fs.readFileSync(resolveWorkspacePath(state.cwd, file, { allowMissing: false }), 'utf8');
      }
      return out(text);
    }
    case 'head':
    case 'tail': {
      const countIndex = args.findIndex((arg) => arg === '-n' || arg === '-c');
      let count = 10;
      let files = args;
      if (countIndex >= 0) {
        count = Math.max(0, Number(args[countIndex + 1]) || 10);
        files = args.filter((_, index) => index !== countIndex && index !== countIndex + 1);
      }
      files = files.filter((arg) => !arg.startsWith('-'));
      const text = files.length
        ? files.map((file) => fs.readFileSync(resolveWorkspacePath(state.cwd, file, { allowMissing: false }), 'utf8')).join('')
        : readText();
      const lines = splitLines(text);
      return out(`${(name === 'head' ? lines.slice(0, count) : lines.slice(-count)).join('\n')}${text.endsWith('\n') ? '\n' : ''}`);
    }
    case 'wc': {
      const files = args.filter((arg) => !arg.startsWith('-'));
      const text = files.length
        ? files.map((file) => fs.readFileSync(resolveWorkspacePath(state.cwd, file, { allowMissing: false }), 'utf8')).join('')
        : readText();
      const lines = text ? text.split('\n').length - (text.endsWith('\n') ? 1 : 0) : 0;
      const words = (text.match(/\S+/g) || []).length;
      const bytes = Buffer.byteLength(text);
      if (args.includes('-l')) return out(`${lines}\n`);
      if (args.includes('-w')) return out(`${words}\n`);
      if (args.includes('-c')) return out(`${bytes}\n`);
      return out(`${lines} ${words} ${bytes}\n`);
    }
    case 'grep': {
      const flags = args.filter((arg) => arg.startsWith('-'));
      const rest = args.filter((arg) => !arg.startsWith('-'));
      const pattern = rest.shift();
      if (!pattern) return fail('grep: 缺少匹配模式');
      const ignoreCase = flags.some((flag) => flag.includes('i'));
      const showLine = flags.some((flag) => flag.includes('n'));
      const invert = flags.some((flag) => flag.includes('v'));
      const recursive = flags.some((flag) => flag.includes('r'));
      const re = new RegExp(pattern, ignoreCase ? 'i' : '');
      const files = rest.length ? rest : [];
      if (!files.length) {
        const lines = splitLines(readText());
        const hits = [];
        lines.forEach((line, index) => {
          if (re.test(line) !== invert) hits.push(`${showLine ? `${index + 1}:` : ''}${line}`);
        });
        return out(hits.length ? `${hits.join('\n')}\n` : '');
      }
      const hits = [];
      const scanFile = (rel, display) => {
        const abs = resolveWorkspacePath(state.cwd, rel, { allowMissing: false });
        const lines = splitLines(fs.readFileSync(abs, 'utf8'));
        lines.forEach((line, index) => {
          if (re.test(line) !== invert) hits.push(`${display}${showLine ? `:${index + 1}` : ''}:${line}`);
        });
      };
      const walk = (rel) => {
        const abs = resolveWorkspacePath(state.cwd, rel, { allowMissing: false });
        const stat = fs.statSync(abs);
        if (stat.isDirectory()) {
          for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
            if (entry.name.startsWith('.')) continue;
            walk(path.join(rel, entry.name));
          }
        } else {
          scanFile(rel, rel);
        }
      };
      for (const file of files) {
        if (recursive) walk(file);
        else scanFile(file, file);
      }
      return out(hits.length ? `${hits.join('\n')}\n` : '');
    }
    case 'find': {
      let root = '.';
      let namePattern = '';
      let type = '';
      let maxDepth = Infinity;
      for (let i = 0; i < args.length; i += 1) {
        if (args[i] === '-name') namePattern = args[++i] || '';
        else if (args[i] === '-type') type = args[++i] || '';
        else if (args[i] === '-maxdepth') maxDepth = Number(args[++i]) || Infinity;
        else if (!args[i].startsWith('-')) root = args[i];
      }
      const re = namePattern ? new RegExp(`^${namePattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`) : null;
      const results = [];
      const walk = (rel, depth) => {
        const abs = resolveWorkspacePath(state.cwd, rel, { allowMissing: false });
        const stat = fs.statSync(abs);
        const matchName = !re || re.test(path.basename(abs));
        const matchType = !type || (type === 'd' ? stat.isDirectory() : stat.isFile());
        if (depth > 0 && matchName && matchType) results.push(rel);
        if (stat.isDirectory() && depth < maxDepth) {
          for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
            if (entry.name === '.git' || entry.name === 'node_modules') continue;
            walk(path.join(rel, entry.name), depth + 1);
          }
        }
      };
      walk(root, 0);
      return out(results.length ? `${results.join('\n')}\n` : '');
    }
    case 'mkdir': {
      const targets = args.filter((arg) => !arg.startsWith('-'));
      for (const target of targets) fs.mkdirSync(resolveWorkspacePath(state.cwd, target), { recursive: true });
      return out('');
    }
    case 'rm': {
      const recursive = args.some((arg) => /^-[a-z]*r/i.test(arg));
      const targets = args.filter((arg) => !arg.startsWith('-'));
      for (const target of targets) {
        const abs = resolveWorkspacePath(state.cwd, target);
        if (abs === state.cwd) return fail('rm: 拒绝删除工作区根目录');
        fs.rmSync(abs, { recursive, force: true });
      }
      return out('');
    }
    case 'cp':
    case 'mv': {
      const recursive = args.some((arg) => /^-[a-z]*r/i.test(arg));
      const rest = args.filter((arg) => !arg.startsWith('-'));
      if (rest.length < 2) return fail(`${name}: 需要源和目标`);
      const target = rest.pop();
      const destAbs = resolveWorkspacePath(state.cwd, target);
      for (const source of rest) {
        const sourceAbs = resolveWorkspacePath(state.cwd, source, { allowMissing: false });
        const finalDest = fs.existsSync(destAbs) && fs.statSync(destAbs).isDirectory()
          ? path.join(destAbs, path.basename(sourceAbs))
          : destAbs;
        if (!inside(state.cwd, finalDest)) return fail(`${name}: 目标越出工作区`);
        fs.mkdirSync(path.dirname(finalDest), { recursive: true });
        if (name === 'mv') fs.renameSync(sourceAbs, finalDest);
        else fs.cpSync(sourceAbs, finalDest, { recursive, force: true });
      }
      return out('');
    }
    case 'touch': {
      for (const target of args.filter((arg) => !arg.startsWith('-'))) {
        const abs = resolveWorkspacePath(state.cwd, target);
        if (!fs.existsSync(abs)) fs.writeFileSync(abs, '');
        const now = new Date();
        fs.utimesSync(abs, now, now);
      }
      return out('');
    }
    case 'echo': {
      const noNewline = args[0] === '-n';
      const text = (noNewline ? args.slice(1) : args).join(' ');
      return out(`${text}${noNewline ? '' : '\n'}`);
    }
    case 'printf': {
      const format = args[0] || '';
      const values = args.slice(1);
      let index = 0;
      return out(format.replace(/%[sd]/g, () => String(values[index++] ?? '')));
    }
    case 'date':
      return out(`${new Date().toISOString()}\n`);
    case 'env':
      return out(Object.entries(process.env).filter(([key]) => /^(LANG|LC_|TZ|HOME|PWD|PATH)$/.test(key)).map(([key, value]) => `${key}=${value}`).join('\n') + '\n');
    case 'du': {
      const targets = args.filter((arg) => !arg.startsWith('-'));
      const list = targets.length ? targets : ['.'];
      const sizeOf = (abs) => {
        const stat = fs.statSync(abs);
        if (!stat.isDirectory()) return stat.size;
        let total = 0;
        for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
          if (entry.name === '.git' || entry.name === 'node_modules') continue;
          total += sizeOf(path.join(abs, entry.name));
        }
        return total;
      };
      const lines = list.map((target) => `${sizeOf(resolveWorkspacePath(state.cwd, target, { allowMissing: false }))}\t${target}`);
      return out(`${lines.join('\n')}\n`);
    }
    case 'df': {
      if (typeof fs.statfsSync !== 'function') return fail('df: 当前运行时没有 statfs');
      const stat = fs.statfsSync(state.cwd);
      const total = Number(stat.blocks) * Number(stat.bsize);
      const free = Number(stat.bfree) * Number(stat.bsize);
      return out(`Filesystem 1K-blocks Used Available Use% Mounted on\nworkspace ${Math.round(total / 1024)} ${Math.round((total - free) / 1024)} ${Math.round(free / 1024)} ${total ? Math.round(((total - free) / total) * 100) : 0}% ${state.cwd}\n`);
    }
    case 'sha256sum': {
      const files = args.filter((arg) => !arg.startsWith('-'));
      if (!files.length) return fail('sha256sum: 缺少文件');
      const lines = files.map((file) => {
        const abs = resolveWorkspacePath(state.cwd, file, { allowMissing: false });
        return `${crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex')}  ${file}`;
      });
      return out(`${lines.join('\n')}\n`);
    }
    case 'base64': {
      const decode = args.includes('-d') || args.includes('--decode');
      const files = args.filter((arg) => !arg.startsWith('-'));
      const text = files.length
        ? files.map((file) => fs.readFileSync(resolveWorkspacePath(state.cwd, file, { allowMissing: false }), 'utf8')).join('')
        : readText();
      return out(decode ? Buffer.from(text, 'base64').toString('utf8') : `${Buffer.from(text, 'utf8').toString('base64')}\n`);
    }
    case 'curl': {
      if (!options.allowNetwork) return fail('curl: 移动端网络访问已关闭');
      let url = '';
      let output = '';
      let method = 'GET';
      let body = '';
      const headers = {};
      for (let i = 0; i < args.length; i += 1) {
        const arg = args[i];
        if (arg === '-o' || arg === '--output') output = args[++i] || '';
        else if (arg === '-X' || arg === '--request') method = (args[++i] || 'GET').toUpperCase();
        else if (arg === '-H' || arg === '--header') {
          const header = args[++i] || '';
          const at = header.indexOf(':');
          if (at > 0) headers[header.slice(0, at).trim()] = header.slice(at + 1).trim();
        } else if (arg === '-d' || arg === '--data' || arg === '--data-raw') {
          body = args[++i] || '';
          if (method === 'GET') method = 'POST';
        } else if (!arg.startsWith('-')) url = arg;
      }
      if (!url) return fail('curl: 缺少 URL');
      const response = await fetch(url, {
        method,
        headers,
        body: body || undefined,
        signal: AbortSignal.timeout(options.timeout)
      });
      const text = await response.text();
      if (output) {
        fs.writeFileSync(resolveWorkspacePath(state.cwd, output), text, 'utf8');
        return out('');
      }
      return out(text.endsWith('\n') ? text : `${text}\n`);
    }
    case 'which':
      return out(MOBILE_BUILTINS.has(args[0]) ? `${args[0]}\n` : '');
    case 'sleep':
      await new Promise((resolve) => setTimeout(resolve, Math.min(30000, Math.max(0, Number(args[0]) || 0) * 1000)));
      return out('');
    case 'true':
      return out('');
    case 'false':
      return { stdout: '', stderr: '', code: 1 };
    default:
      return null;
  }
}

function cwdHome(state) {
  return state.home || state.cwd;
}

async function executePipeline(state, commands, options) {
  let stdin = state.stdin || '';
  let last = { stdout: '', stderr: '', code: 0 };
  for (const command of commands) {
    const argv = command.argv;
    if (!argv.length) continue;
    if (command.stdinFile) {
      stdin = fs.readFileSync(resolveWorkspacePath(state.cwd, command.stdinFile, { allowMissing: false }), 'utf8');
    }
    let result;
    const name = argv[0];
    if (name === 'node' || name === 'js') {
      try {
        result = await executeJs(state, argv.slice(1), options);
      } catch (err) {
        result = { stdout: '', stderr: `${err.message}\n`, code: 1 };
      }
    } else if (name === 'python' || name === 'python3') {
      result = {
        stdout: '',
        stderr: '移动端没有系统 Python。可在设置中启用移动 Python 运行时（Pyodide），或使用 Termux 模式。\n',
        code: 127
      };
    } else if (MOBILE_BUILTINS.has(name)) {
      state.stdin = stdin;
      try {
        result = await executeBuiltin(state, argv, options);
      } catch (err) {
        result = { stdout: '', stderr: `${err.message}\n`, code: 1 };
      }
    } else {
      result = {
        stdout: '',
        stderr: `命令未找到：${name}。移动端可用命令：${[...MOBILE_BUILTINS].join('、')}。也可以写 JS 文件后用 node 执行。\n`,
        code: 127
      };
    }
    last = applyRedirection(state, command, result || { stdout: '', stderr: '', code: 0 });
    stdin = last.stdout || '';
    if (last.stderr) state.stderr = capAppend(state.stderr, last.stderr);
    if (last.code !== 0) {
      // A failed command in a pipeline terminates the pipeline.
      state.stdin = '';
      break;
    }
    state.stdin = '';
  }
  return last;
}

export async function runMobileCommand({ command, cwd, timeoutSec = DEFAULT_TIMEOUT, shell = 'auto', maxOutput = MAX_OUTPUT, allowNetwork } = {}) {
  const line = String(command || '').trim();
  if (!line) return '命令为空。';
  if (line.length > 100000) return '命令过长。';
  const options = normalizeOptions(shell, timeoutSec, allowNetwork);
  const state = {
    cwd: path.resolve(cwd),
    home: path.resolve(cwd),
    stdin: '',
    stdout: '',
    stderr: ''
  };
  const started = Date.now();
  try {
    const tokens = tokenize(line);
    const groups = parseScript(tokens);
    let lastCode = 0;
    for (const group of groups) {
      if (group.connector === '&&' && lastCode !== 0) continue;
      if (group.connector === '||' && lastCode === 0) continue;
      const result = await executePipeline(state, group.pipeline, options);
      lastCode = result.code || 0;
      if (result.stdout) state.stdout = capAppend(state.stdout, result.stdout);
    }
    const duration = Date.now() - started;
    const parts = [`命令：${line}`, 'Shell：mobile', `退出码：${lastCode}`, `耗时：${duration}ms`];
    if (state.stdout.trim()) parts.push('', '--- stdout ---', state.stdout.trim());
    if (state.stderr.trim()) parts.push('', '--- stderr ---', state.stderr.trim());
    if (!state.stdout.trim() && !state.stderr.trim()) parts.push('(无输出)');
    return parts.join('\n');
  } catch (err) {
    return [`命令：${line}`, 'Shell：mobile', `执行失败：${err.message}`].join('\n');
  }
}

export function mobileCommandHelp() {
  return `移动端命令运行时（无 child_process）\n可用命令：${[...MOBILE_BUILTINS].sort().join('、')}\nJS：node script.js / node -e "代码"\n限制：路径限定在工作区；默认超时 ${DEFAULT_TIMEOUT}s；输出最多 ${MAX_OUTPUT} 字节。`;
}
