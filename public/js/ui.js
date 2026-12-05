import { icon } from './icons.js';
import { providerModelOptions } from './state.js';

export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function fmtNumber(value) {
  return Number(value || 0).toLocaleString('zh-CN');
}

export function fmtBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function fmtDate(iso, withTime = true) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  if (!withTime) return date;
  return `${date} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function timeOnly(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function relativeTime(iso) {
  if (!iso) return '';
  const diff = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(diff)) return '';
  const min = Math.floor(diff / 60000);
  if (min < 1) return '刚刚';
  if (min < 60) return `${min} 分钟前`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} 小时前`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d} 天前`;
  return fmtDate(iso, false);
}

export function debounce(fn, wait = 200) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

export function uid(prefix = '') {
  return `${prefix}${Math.random().toString(36).slice(2, 10)}`;
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(String(text ?? ''));
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = String(text ?? '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    try { document.execCommand('copy'); return true; } catch { return false; } finally { area.remove(); }
  }
}

/* ---------------------------------- toast ---------------------------------- */

export function toast(message, { type = 'default', actionLabel = '', onAction = null, duration = 4800, title = '' } = {}) {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.setAttribute('role', 'status');

  const mark = document.createElement('span');
  mark.className = 'toast-mark';
  mark.innerHTML = type === 'success' ? icon('check', 16) : type === 'error' ? '!' : icon('info', 16);

  const body = document.createElement('div');
  body.className = 'toast-body';
  if (title) {
    const t = document.createElement('div');
    t.className = 'toast-title';
    t.textContent = title;
    body.appendChild(t);
  }
  const text = document.createElement('div');
  text.className = 'toast-text';
  text.textContent = message;
  body.appendChild(text);

  const close = document.createElement('button');
  close.className = 'icon-btn toast-close';
  close.setAttribute('aria-label', '关闭通知');
  close.innerHTML = icon('x', 14);
  close.addEventListener('click', () => remove());

  el.appendChild(mark);
  el.appendChild(body);
  if (actionLabel && onAction) {
    const action = document.createElement('button');
    action.className = 'toast-action';
    action.textContent = actionLabel;
    action.addEventListener('click', () => { onAction(); remove(); });
    el.appendChild(action);
  }
  el.appendChild(close);
  root.appendChild(el);

  let timer;
  const remove = () => {
    clearTimeout(timer);
    el.classList.add('toast-out');
    setTimeout(() => el.remove(), 180);
  };
  timer = setTimeout(remove, duration);
  return { remove };
}

/* ---------------------------------- modal ---------------------------------- */

let modalCleanup = null;

export function openModal({ title = '', body = '', actions = [], wide = false, onMount = null }) {
  const root = document.getElementById('modal-root');
  if (!root) return null;
  closeModal();

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal ${wide ? 'modal-wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title || '对话框')}">
      <div class="modal-head">
        <h2>${esc(title)}</h2>
        <button class="icon-btn" data-close aria-label="关闭">${icon('x', 18)}</button>
      </div>
      <div class="modal-body"></div>
      <div class="modal-actions"></div>
    </div>`;
  overlay.querySelector('.modal-body').innerHTML = body;

  const actionRoot = overlay.querySelector('.modal-actions');
  for (const action of actions) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `btn ${action.variant === 'primary' ? '' : action.variant === 'ghost' ? 'btn-ghost' : 'btn-outline'} ${action.small ? 'btn-sm' : ''}`;
    btn.textContent = action.label;
    btn.addEventListener('click', async () => {
      if (!action.onClick) { closeModal(); return; }
      btn.disabled = true;
      try {
        const result = await action.onClick(overlay);
        if (result !== false) closeModal();
      } catch (err) {
        toast(err.message || '操作失败', { type: 'error' });
      } finally {
        btn.disabled = false;
      }
    });
    actionRoot.appendChild(btn);
  }
  if (!actions.length) actionRoot.remove();

  const onKey = (event) => {
    if (event.key === 'Escape') closeModal();
    if (event.key === 'Tab') {
      const focusable = overlay.querySelectorAll('button, input, textarea, select, a[href]');
      if (!focusable.length) return;
      const list = [...focusable].filter((el) => !el.disabled);
      if (!list.length) return;
      const first = list[0];
      const last = list[list.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
  };
  const onOverlay = (event) => { if (event.target === overlay) closeModal(); };
  const previousFocus = document.activeElement;
  document.addEventListener('keydown', onKey);
  overlay.addEventListener('mousedown', onOverlay);
  root.appendChild(overlay);
  root.classList.add('has-modal');
  document.body.classList.add('modal-open');

  modalCleanup = () => {
    document.removeEventListener('keydown', onKey);
    overlay.remove();
    root.classList.remove('has-modal');
    document.body.classList.remove('modal-open');
    if (previousFocus && previousFocus.focus) previousFocus.focus();
    modalCleanup = null;
  };

  overlay.querySelectorAll('[data-close]').forEach((btn) => btn.addEventListener('click', closeModal));
  const firstInput = overlay.querySelector('input, textarea, select');
  (firstInput || overlay.querySelector('.modal-actions .btn') || overlay.querySelector('[data-close]'))?.focus();
  if (onMount) onMount(overlay);
  return overlay;
}

export function closeModal() {
  if (modalCleanup) modalCleanup();
}

export function confirmDialog({ title = '确认操作', message = '', confirmLabel = '确认', cancelLabel = '取消', danger = false } = {}) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => { if (!settled) { settled = true; resolve(value); } };
    openModal({
      title,
      body: `<p class="modal-copy">${esc(message)}</p>`,
      actions: [
        { label: cancelLabel, variant: 'outline', onClick: () => { finish(false); } },
        {
          label: confirmLabel,
          variant: danger ? 'outline' : 'primary',
          onClick: () => { finish(true); }
        }
      ]
    });
    const overlay = document.getElementById('modal-root')?.lastElementChild;
    if (overlay) {
      const observer = new MutationObserver(() => {
        if (!document.body.contains(overlay)) { finish(false); observer.disconnect(); }
      });
      observer.observe(document.getElementById('modal-root'), { childList: true });
    }
  });
}

export function promptDialog({ title = '输入', label = '', value = '', placeholder = '', confirmLabel = '保存', textarea = false } = {}) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result) => { if (!settled) { settled = true; resolve(result); } };
    const field = textarea
      ? `<textarea class="input" data-prompt rows="5" placeholder="${esc(placeholder)}">${esc(value)}</textarea>`
      : `<input class="input" data-prompt value="${esc(value)}" placeholder="${esc(placeholder)}" />`;
    openModal({
      title,
      body: `<label class="field"><span class="field-label">${esc(label)}</span>${field}</label>`,
      actions: [
        { label: '取消', variant: 'outline', onClick: () => finish(null) },
        {
          label: confirmLabel,
          variant: 'primary',
          onClick: (overlay) => {
            const input = overlay.querySelector('[data-prompt]');
            const text = input?.value?.trim() || '';
            if (!text) { toast('内容不能为空', { type: 'error' }); return false; }
            finish(text);
          }
        }
      ],
      onMount: (overlay) => {
        const input = overlay.querySelector('[data-prompt]');
        input?.focus();
        input?.select?.();
        input?.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' && !textarea && !event.isComposing) {
            event.preventDefault();
            overlay.querySelector('.modal-actions .btn:last-child')?.click();
          }
        });
      }
    });
  });
}

/* ---------------------------------- views ---------------------------------- */

export function hero({ label, title, description = '', actions = '', extra = '' }) {
  return `<header class="panel-hero">
    <div class="panel-hero-copy">
      ${label ? `<div class="eyebrow">${esc(label)}</div>` : ''}
      <h1>${title}</h1>
      ${description ? `<p class="panel-desc">${description}</p>` : ''}
      ${extra}
    </div>
    ${actions ? `<div class="panel-actions">${actions}</div>` : ''}
  </header>`;
}

export function emptyState({ iconName = 'square', title = '暂无内容', text = '', action = '' }) {
  return `<div class="empty-state">
    <div class="empty-icon">${icon(iconName, 28)}</div>
    <h3>${esc(title)}</h3>
    ${text ? `<p>${esc(text)}</p>` : ''}
    ${action ? `<div class="empty-action">${action}</div>` : ''}
  </div>`;
}

export function modelSelectHtml(id, selectedProviderId, selectedModel, { allowDemo = true } = {}) {
  const options = providerModelOptions(selectedProviderId, selectedModel);
  const filtered = allowDemo ? options : options.filter((o) => o.providerId !== 'demo');
  const groups = new Map();
  for (const option of filtered) {
    if (!groups.has(option.providerName)) groups.set(option.providerName, []);
    groups.get(option.providerName).push(option);
  }
  const html = [];
  for (const [providerName, items] of groups) {
    html.push(`<optgroup label="${esc(providerName)}">`);
    for (const item of items) {
      html.push(`<option value="${esc(item.value)}" ${item.selected ? 'selected' : ''}>${esc(item.model || '默认模型')}</option>`);
    }
    html.push('</optgroup>');
  }
  if (!html.length) html.push('<option value="">请先在设置中配置 API</option>');
  return `<select class="input select" id="${esc(id)}">${html.join('')}</select>`;
}

export function badge(text, variant = '') {
  return `<span class="badge ${variant ? `badge-${variant}` : ''}">${esc(text)}</span>`;
}

export function loadingLine(label = '载入中') {
  return `<div class="loading-line"><span class="loading-square"></span>${esc(label)}</div>`;
}

export function scheduleText(task) {
  const s = task.schedule || {};
  if (s.type === 'daily') return `每天 ${s.time}`;
  if (s.type === 'once') return `${s.date || '今天'} ${s.time}`;
  if (s.type === 'interval') {
    const min = Number(s.everyMinutes) || 60;
    if (min % 60 === 0) return `每 ${min / 60} 小时`;
    return `每 ${min} 分钟`;
  }
  return '未设置';
}

export function groupLabel(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '更早';
  const nowDate = new Date();
  const startOfToday = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate()).getTime();
  const time = date.getTime();
  if (time >= startOfToday) return '今天';
  if (time >= startOfToday - 86400000) return '昨天';
  if (time >= startOfToday - 6 * 86400000) return '近 7 天';
  return '更早';
}

export function errorMessage(error) {
  return error?.message || String(error || '未知错误');
}

export function escapeAttr(value) {
  return esc(value).replace(/\n/g, '&#10;');
}
