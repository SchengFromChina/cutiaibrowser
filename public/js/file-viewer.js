import { icon } from './icons.js';
import { renderMarkdown } from './markdown.js';
import { esc, toast } from './ui.js';

/*
 * Right-side file inspector.
 *
 * PDF     -> Mozilla PDF.js
 * Word    -> mammoth.js
 * PPTX    -> PPTXjs
 * Code    -> highlight.js
 * HTML    -> sandboxed iframe
 * Markdown-> built-in renderer
 */

let panelEl = null;
let current = null;
let loadToken = 0;
let keyHandler = null;
const scriptCache = new Map();

const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'bmp', 'ico', 'avif']);
const CODE_EXT = new Set([
  'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'vue', 'svelte', 'py', 'java', 'c', 'h', 'cc', 'cpp', 'cxx', 'hpp',
  'cs', 'go', 'rs', 'rb', 'php', 'swift', 'kt', 'kts', 'scala', 'sh', 'bash', 'zsh', 'fish', 'ps1', 'bat', 'cmd',
  'sql', 'json', 'jsonc', 'yaml', 'yml', 'toml', 'ini', 'conf', 'xml', 'css', 'scss', 'sass', 'less', 'lua', 'r',
  'm', 'mm', 'pl', 'pm', 'dart', 'ex', 'exs', 'erl', 'hrl', 'clj', 'cljs', 'groovy', 'gradle', 'makefile', 'dockerfile'
]);
const TEXT_EXT = new Set(['txt', 'log', 'csv', 'tsv', 'md', 'markdown', 'rst', 'tex', 'bib', 'ipynb']);

const LANG_BY_EXT = {
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript', ts: 'typescript', tsx: 'typescript',
  py: 'python', java: 'java', c: 'c', h: 'c', cc: 'cpp', cpp: 'cpp', cxx: 'cpp', hpp: 'cpp', cs: 'csharp',
  go: 'go', rs: 'rust', rb: 'ruby', php: 'php', swift: 'swift', kt: 'kotlin', kts: 'kotlin', scala: 'scala',
  sh: 'bash', bash: 'bash', zsh: 'bash', fish: 'bash', ps1: 'powershell', bat: 'dos', cmd: 'dos',
  sql: 'sql', json: 'json', jsonc: 'json', yaml: 'yaml', yml: 'yaml', toml: 'ini', ini: 'ini', conf: 'ini',
  xml: 'xml', css: 'css', scss: 'scss', sass: 'scss', less: 'less', lua: 'lua', r: 'r', dart: 'dart',
  vue: 'xml', svelte: 'xml', tex: 'latex', bib: 'bibtex', makefile: 'makefile', dockerfile: 'dockerfile'
};

function extOf(filePath) {
  const name = String(filePath || '').split(/[\\/]/).pop() || '';
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : name.toLowerCase();
}

function baseName(filePath) {
  return String(filePath || '').split(/[\\/]/).filter(Boolean).pop() || '文件';
}

function dirName(filePath) {
  const normalized = String(filePath || '').replace(/\\/g, '/');
  const index = normalized.lastIndexOf('/');
  return index >= 0 ? normalized.slice(0, index + 1) : '';
}

function workspaceUrl(scope, filePath, download = false) {
  return `/api/workspace-file?scope=${encodeURIComponent(scope)}&path=${encodeURIComponent(filePath)}${download ? '&download=1' : ''}`;
}

function rawUrl(scope, filePath) {
  const encoded = String(filePath || '').split('/').map((part) => encodeURIComponent(part)).join('/');
  return `/api/workspace-raw/${encodeURIComponent(scope)}/${encoded}`;
}

function kindOf(filePath) {
  const ext = extOf(filePath);
  if (IMAGE_EXT.has(ext)) return 'image';
  if (ext === 'pdf') return 'pdf';
  if (ext === 'pptx') return 'pptx';
  if (ext === 'ppt') return 'ppt';
  if (ext === 'docx') return 'docx';
  if (ext === 'doc') return 'doc';
  if (ext === 'html' || ext === 'htm') return 'html';
  if (ext === 'md' || ext === 'markdown') return 'markdown';
  if (CODE_EXT.has(ext)) return 'code';
  if (TEXT_EXT.has(ext)) return 'text';
  return 'other';
}

function kindMeta(kind) {
  switch (kind) {
    case 'image': return { label: '图片', icon: 'image' };
    case 'pdf': return { label: 'PDF', icon: 'file-text' };
    case 'pptx': return { label: 'PPT', icon: 'presentation' };
    case 'ppt': return { label: 'PPT', icon: 'presentation' };
    case 'docx': return { label: 'Word', icon: 'file-text' };
    case 'doc': return { label: 'Word', icon: 'file-text' };
    case 'html': return { label: 'HTML', icon: 'code' };
    case 'markdown': return { label: 'Markdown', icon: 'file-text' };
    case 'code': return { label: '代码', icon: 'code' };
    case 'text': return { label: '文本', icon: 'file' };
    default: return { label: '文件', icon: 'file' };
  }
}

function loadScript(src) {
  if (scriptCache.has(src)) return scriptCache.get(src);
  const promise = new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing) {
      if (existing.dataset.loaded === '1') { resolve(); return; }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error(`组件加载失败：${src}`)), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.addEventListener('load', () => { script.dataset.loaded = '1'; resolve(); }, { once: true });
    script.addEventListener('error', () => reject(new Error(`组件加载失败：${src}`)), { once: true });
    document.head.appendChild(script);
  });
  scriptCache.set(src, promise);
  return promise;
}

function sanitizeHtml(html) {
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
  doc.querySelectorAll('script,iframe,object,embed,link,meta,style,form,base').forEach((el) => el.remove());
  doc.querySelectorAll('*').forEach((el) => {
    for (const attr of [...el.attributes]) {
      if (/^on/i.test(attr.name) || /^(srcdoc|formaction|action)$/i.test(attr.name)) {
        el.removeAttribute(attr.name);
      } else if ((attr.name === 'href' || attr.name === 'src') && /^\s*javascript:/i.test(attr.value)) {
        el.removeAttribute(attr.name);
      }
    }
  });
  return doc.body.innerHTML;
}

async function fetchText(url, token, maxBytes = 4 * 1024 * 1024) {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`读取文件失败（HTTP ${res.status}）`);
  const buffer = await res.arrayBuffer();
  const slice = buffer.byteLength > maxBytes ? buffer.slice(0, maxBytes) : buffer;
  if (token !== loadToken) throw new Error('aborted');
  const text = new TextDecoder('utf-8').decode(slice);
  return {
    text,
    truncated: buffer.byteLength > maxBytes
  };
}

export function closeFileViewer({ immediate = false } = {}) {
  loadToken += 1;
  disposeCurrent();
  if (keyHandler) {
    document.removeEventListener('keydown', keyHandler, true);
    keyHandler = null;
  }
  if (!panelEl) return;
  const el = panelEl;
  panelEl = null;
  el.classList.remove('open');
  if (immediate) el.remove();
  else setTimeout(() => el.remove(), 240);
}

function disposeCurrent() {
  const item = current;
  current = null;
  if (!item) return;
  try { item.cleanup?.(); } catch { /* noop */ }
}

export function openFileViewer({ scope, path, name = '', size = 0 } = {}) {
  if (!scope || !path) return;
  closeFileViewer({ immediate: true });
  const token = ++loadToken;
  const kind = kindOf(path);
  const meta = kindMeta(kind);
  const title = name || baseName(path);
  current = {
    scope,
    path,
    kind,
    text: '',
    cleanup: null
  };

  const el = document.createElement('div');
  el.className = 'file-panel-scrim';
  el.innerHTML = `
    <aside class="file-panel" role="dialog" aria-label="${esc(title)}">
      <header class="file-panel-head">
        <span class="file-panel-icon">${icon(meta.icon, 18)}</span>
        <div class="file-panel-heading">
          <div class="file-panel-title" title="${esc(title)}">${esc(title)}</div>
          <div class="file-panel-path" title="${esc(path)}">${esc(path)}</div>
        </div>
        <span class="file-panel-kind">${esc(meta.label)}</span>
        <button class="icon-btn" data-file-copy title="复制内容" aria-label="复制内容">${icon('copy', 15)}</button>
        <button class="icon-btn" data-file-open title="在新窗口打开" aria-label="在新窗口打开">${icon('external', 16)}</button>
        <a class="icon-btn" data-file-download href="${esc(workspaceUrl(scope, path, true))}" title="下载" aria-label="下载">${icon('download', 16)}</a>
        <button class="icon-btn" data-file-close title="关闭" aria-label="关闭">${icon('x', 18)}</button>
      </header>
      <div class="file-panel-status" data-file-status>${size ? `${formatBytes(size)} · ` : ''}正在读取文件</div>
      <div class="file-panel-body" data-file-body>
        <div class="file-panel-loading"><span class="proc-spinner"></span><span>正在读取文件</span></div>
      </div>
    </aside>`;
  document.body.appendChild(el);
  panelEl = el;
  requestAnimationFrame(() => el.classList.add('open'));

  const body = el.querySelector('[data-file-body]');
  const status = el.querySelector('[data-file-status]');
  const copyBtn = el.querySelector('[data-file-copy]');
  const setStatus = (text) => {
    if (!status) return;
    status.textContent = size ? `${formatBytes(size)} · ${text}` : text;
  };

  el.addEventListener('click', (event) => {
    if (event.target === el) { closeFileViewer(); return; }
    if (event.target.closest('[data-file-close]')) { closeFileViewer(); return; }
    if (event.target.closest('[data-file-open]')) {
      window.open(rawUrl(scope, path), '_blank', 'noopener');
      return;
    }
    if (event.target.closest('[data-file-copy]')) {
      const text = current?.text;
      if (!text) { toast('当前文件没有可复制的文本内容', { type: 'default' }); return; }
      navigator.clipboard?.writeText(text)
        .then(() => toast('已复制文件内容', { type: 'success' }))
        .catch(() => toast('复制失败', { type: 'error' }));
    }
  });
  keyHandler = (event) => {
    if (event.key === 'Escape' && panelEl === el) {
      event.stopPropagation();
      closeFileViewer();
    }
  };
  document.addEventListener('keydown', keyHandler, true);

  if (kind === 'image' || kind === 'markdown' || kind === 'code' || kind === 'text') {
    copyBtn.style.display = kind === 'image' ? 'none' : '';
  } else {
    copyBtn.style.display = 'none';
  }

  renderFile({ token, body, status, setStatus, kind, scope, path, meta }).catch((err) => {
    if (token !== loadToken) return;
    if (err?.message === 'aborted') return;
    setStatus('无法预览');
    body.innerHTML = `<div class="file-panel-error">
      <div class="file-panel-error-title">这个文件暂时无法预览</div>
      <div class="file-panel-error-text">${esc(err.message || '未知错误')}</div>
      <div class="row-8">
        <a class="btn btn-outline btn-sm" href="${esc(workspaceUrl(scope, path, true))}">${icon('download', 14)}下载文件</a>
        <button class="btn btn-sm" data-file-open>${icon('external', 14)}在新窗口打开</button>
      </div>
    </div>`;
  });
}

async function renderFile({ token, body, status, setStatus, kind, scope, path, meta }) {
  if (kind === 'image') {
    setStatus('图片预览');
    body.classList.add('is-image');
    body.innerHTML = `<div class="file-image-viewer"><img src="${esc(workspaceUrl(scope, path))}" alt="${esc(baseName(path))}" /></div>`;
    if (current) current.cleanup = () => { body.innerHTML = ''; };
    return;
  }

  if (kind === 'pdf') {
    await renderPdf({ token, body, setStatus, scope, path });
    return;
  }

  if (kind === 'pptx') {
    await renderPptx({ token, body, status, setStatus, scope, path });
    return;
  }

  if (kind === 'docx') {
    await renderDocx({ token, body, setStatus, scope, path });
    return;
  }

  if (kind === 'html') {
    await renderHtml({ token, body, setStatus, scope, path });
    return;
  }

  if (kind === 'markdown') {
    const { text, truncated } = await fetchText(rawUrl(scope, path), token);
    if (token !== loadToken) return;
    current.text = text;
    setStatus(truncated ? 'Markdown 预览 · 已截断' : 'Markdown 预览');
    const base = rawUrl(scope, dirName(path));
    body.innerHTML = `<article class="file-markdown">${renderMarkdown(rewriteRelativeLinks(text, base))}</article>`;
    return;
  }

  if (kind === 'code' || kind === 'text') {
    const { text, truncated } = await fetchText(rawUrl(scope, path), token);
    if (token !== loadToken) return;
    current.text = text;
    const ext = extOf(path);
    const language = LANG_BY_EXT[ext] || '';
    const lines = text ? text.split('\n').length : 0;
    setStatus(`${language || '纯文本'} · ${lines} 行${truncated ? ' · 已截断' : ''}`);
    body.classList.add('is-code');
    body.innerHTML = `<div class="file-code-viewer">
      <div class="file-code-head"><span>${esc((language || ext || 'text').toUpperCase())}</span><span>${lines} 行</span></div>
      <pre class="file-code-pre"><code class="hljs" data-file-code>${esc(text)}</code></pre>
    </div>`;
    if (kind === 'code' && text.length <= 500000) {
      try {
        await loadScript('/vendor/highlight/highlight.min.js');
        if (token !== loadToken) return;
        const hljs = window.hljs;
        const codeEl = body.querySelector('[data-file-code]');
        if (hljs && codeEl) {
          const result = language && hljs.getLanguage(language)
            ? hljs.highlight(text, { language, ignoreIllegals: true })
            : hljs.highlightAuto(text);
          codeEl.innerHTML = result.value;
        }
      } catch { /* syntax highlight is optional */ }
    }
    return;
  }

  if (kind === 'ppt' || kind === 'doc') {
    setStatus('旧版 Office 格式');
    body.innerHTML = `<div class="file-panel-empty">
      <div class="file-panel-empty-icon">${icon(meta.icon, 26)}</div>
      <div class="file-panel-empty-title">旧版 Office 格式无法在浏览器中直接预览</div>
      <p>请下载后用本机 Office / WPS 打开，或将文件另存为 ${kind === 'ppt' ? '.pptx' : '.docx'} 后再预览。</p>
      <div class="row-8">
        <a class="btn btn-outline btn-sm" href="${esc(workspaceUrl(scope, path, true))}">${icon('download', 14)}下载文件</a>
        <button class="btn btn-sm" data-file-open>${icon('external', 14)}在新窗口打开</button>
      </div>
    </div>`;
    return;
  }

  setStatus('文件详情');
  body.innerHTML = `<div class="file-panel-empty">
    <div class="file-panel-empty-icon">${icon(meta.icon, 26)}</div>
    <div class="file-panel-empty-title">${esc(baseName(path))}</div>
    <p>这个格式暂不支持在线预览，可以下载后打开。</p>
    <div class="row-8">
      <a class="btn btn-outline btn-sm" href="${esc(workspaceUrl(scope, path, true))}">${icon('download', 14)}下载文件</a>
      <button class="btn btn-sm" data-file-open>${icon('external', 14)}在新窗口打开</button>
    </div>
  </div>`;
}

function rewriteRelativeLinks(text, base) {
  return String(text || '').replace(/(!?\[[^\]]*\]\()([^)\s]+)/g, (match, prefix, target) => {
    if (/^(https?:|mailto:|data:|#|\/)/i.test(target)) return match;
    return `${prefix}${base}${target}`;
  });
}

async function renderHtml({ token, body, setStatus, scope, path }) {
  setStatus('HTML 预览');
  body.classList.add('is-frame');
  const frame = document.createElement('iframe');
  frame.className = 'file-frame';
  frame.title = baseName(path);
  frame.setAttribute('sandbox', 'allow-scripts allow-forms allow-modals allow-popups allow-downloads');
  frame.setAttribute('referrerpolicy', 'no-referrer');
  body.innerHTML = '';
  body.appendChild(frame);
  if (current) current.cleanup = () => { body.innerHTML = ''; };

  try {
    const { text } = await fetchText(rawUrl(scope, path), token, 8 * 1024 * 1024);
    if (token !== loadToken) return;
    frame.srcdoc = injectHtmlShim(text, rawUrl(scope, dirName(path)));
  } catch {
    if (token !== loadToken) return;
    // Fall back to loading the file directly if reading its source fails.
    frame.removeAttribute('srcdoc');
    frame.src = rawUrl(scope, path);
  }
}

function injectHtmlShim(html, base) {
  const shim = `<script>
(function () {
  function memoryStore() {
    var data = Object.create(null);
    return {
      getItem: function (key) { key = String(key); return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null; },
      setItem: function (key, value) { data[String(key)] = String(value); },
      removeItem: function (key) { delete data[String(key)]; },
      clear: function () { data = Object.create(null); },
      key: function (index) { var keys = Object.keys(data); return index >= 0 && index < keys.length ? keys[index] : null; },
      get length() { return Object.keys(data).length; }
    };
  }
  try { Object.defineProperty(window, 'localStorage', { configurable: true, value: memoryStore() }); } catch (err) { /* noop */ }
  try { Object.defineProperty(window, 'sessionStorage', { configurable: true, value: memoryStore() }); } catch (err) { /* noop */ }
})();
<\/script>`;
  const injection = `${shim}<base href="${esc(base)}">`;
  const source = String(html || '');
  if (/<head[^>]*>/i.test(source)) {
    return source.replace(/<head[^>]*>/i, (match) => match + injection);
  }
  if (/<html[^>]*>/i.test(source)) {
    return source.replace(/<html[^>]*>/i, (match) => `${match}<head>${injection}</head>`);
  }
  return `<!doctype html><html><head>${injection}</head><body>${source}</body></html>`;
}

async function renderPdf({ token, body, setStatus, scope, path }) {
  setStatus('正在解析 PDF');
  body.classList.add('is-pdf');
  body.innerHTML = `<div class="file-panel-loading"><span class="proc-spinner"></span><span>正在解析 PDF</span></div>`;
  const pdfjs = await import('/vendor/pdfjs/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.mjs';
  const task = pdfjs.getDocument({
    url: workspaceUrl(scope, path),
    cMapUrl: '/vendor/pdfjs/cmaps/',
    cMapPacked: true,
    standardFontDataUrl: '/vendor/pdfjs/standard_fonts/'
  });
  const pdf = await task.promise;
  if (token !== loadToken) { pdf.destroy(); return; }
  setStatus(`PDF · ${pdf.numPages} 页`);
  const pages = document.createElement('div');
  pages.className = 'file-pdf-pages';
  body.innerHTML = '';
  body.appendChild(pages);
  const root = body;
  const tasks = new Set();
  let observer = null;

  const renderPage = async (holder, number) => {
    if (holder.dataset.rendered === '1' || token !== loadToken) return;
    holder.dataset.rendered = '1';
    try {
      const page = await pdf.getPage(number);
      if (token !== loadToken) return;
      const baseViewport = page.getViewport({ scale: 1 });
      const available = Math.max(280, (root.clientWidth || 720) - 52);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const scale = (available / baseViewport.width) * dpr;
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      const ctx = canvas.getContext('2d', { alpha: false });
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      const renderTask = page.render({ canvasContext: ctx, viewport });
      tasks.add(renderTask);
      await renderTask.promise;
      tasks.delete(renderTask);
      if (token !== loadToken) return;
      holder.querySelector('.file-pdf-canvas')?.replaceWith(canvas);
      canvas.className = 'file-pdf-canvas';
    } catch (err) {
      if (err?.name === 'RenderingCancelledException') return;
      holder.querySelector('.file-pdf-canvas')?.remove();
      holder.classList.add('has-error');
      const note = holder.querySelector('.file-pdf-fallback');
      if (note) note.textContent = '这一页渲染失败';
    }
  };

  for (let i = 1; i <= pdf.numPages; i += 1) {
    const holder = document.createElement('div');
    holder.className = 'file-pdf-page';
    holder.dataset.page = String(i);
    holder.innerHTML = `<div class="file-pdf-canvas file-pdf-placeholder"></div><div class="file-pdf-page-no">${i}</div><div class="file-pdf-fallback"></div>`;
    pages.appendChild(holder);
  }

  if ('IntersectionObserver' in window) {
    observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        observer.unobserve(entry.target);
        renderPage(entry.target, Number(entry.target.dataset.page));
      }
    }, { root: body, rootMargin: '360px 0px' });
    pages.querySelectorAll('.file-pdf-page').forEach((holder) => observer.observe(holder));
  } else {
    for (const holder of [...pages.querySelectorAll('.file-pdf-page')].slice(0, 20)) {
      renderPage(holder, Number(holder.dataset.page));
    }
  }

  if (current) current.cleanup = () => {
    observer?.disconnect();
    for (const renderTask of tasks) {
      try { renderTask.cancel(); } catch { /* noop */ }
    }
    tasks.clear();
    try { pdf.destroy(); } catch { /* noop */ }
  };
}

async function renderDocx({ token, body, setStatus, scope, path }) {
  setStatus('正在排版 Word 文档');
  body.classList.add('is-docx');
  body.innerHTML = `<div class="file-panel-loading"><span class="proc-spinner"></span><span>正在解析 Word 文档</span></div>`;
  const res = await fetch(rawUrl(scope, path), { cache: 'no-store' });
  if (!res.ok) throw new Error(`读取文件失败（HTTP ${res.status}）`);
  const arrayBuffer = await res.arrayBuffer();
  if (token !== loadToken) return;
  await loadScript('/vendor/mammoth/mammoth.browser.min.js');
  if (token !== loadToken) return;
  if (!window.mammoth) throw new Error('Word 预览组件加载失败');
  const result = await window.mammoth.convertToHtml({ arrayBuffer });
  if (token !== loadToken) return;
  setStatus(result.messages?.length ? `Word · ${result.messages.length} 条排版提示` : 'Word 预览');
  body.innerHTML = `<article class="file-docx-viewer">${sanitizeHtml(result.value)}</article>`;
  if (current) current.cleanup = () => { body.innerHTML = ''; };
}

async function renderPptx({ token, body, status, setStatus, scope, path }) {
  setStatus('正在渲染演示文稿');
  body.classList.add('is-pptx');
  body.innerHTML = `<div class="file-panel-loading"><span class="proc-spinner"></span><span>正在渲染演示文稿</span></div>`;
  await loadScript('/vendor/pptxjs/pptxjs.umd.js');
  if (token !== loadToken) return;
  const Viewer = window.PPTXjs?.PptxViewer;
  if (!Viewer) throw new Error('PPT 预览组件加载失败');
  body.innerHTML = '<div class="file-pptx-host"></div>';
  const host = body.querySelector('.file-pptx-host');
  const viewer = new Viewer(host, { mode: 'list', scale: 'fit', keyboard: true, incremental: true });
  if (current) current.cleanup = () => {
    try { viewer.destroy(); } catch { /* noop */ }
    body.innerHTML = '';
  };
  viewer.on?.('progress', ({ done, total }) => {
    if (token !== loadToken) return;
    setStatus(`正在渲染演示文稿 · ${done}/${total} 页`);
  });
  await viewer.load(rawUrl(scope, path));
  if (token !== loadToken) return;
  setStatus(`PPT · ${viewer.slideCount || 0} 页`);
}

function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
}
