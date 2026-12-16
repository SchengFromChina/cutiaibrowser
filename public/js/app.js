import { api } from './api.js';
import { cutiWordmark } from './brand.js';
import { icon } from './icons.js';
import { applyTheme } from './theme.js';
import {
  state, resetDraft, defaultProvider, enabledPluginIds
} from './state.js';
import { esc, toast, openModal, confirmDialog, promptDialog, relativeTime, fmtDate, groupLabel, loadingLine } from './ui.js';
import { mountHome, mountChat } from './views/chat.js';
import { mountCutiAI, mountTasks, mountPlugins, mountWorkbench } from './views/panels.js';
import { mountPpt, mountResearch, mountDocs, mountDocsEditor, mountImages } from './views/studio.js';
import { mountSettings } from './views/settings.js';
import { activeChatIds, onActiveChatsChanged, stopChatRun, syncActiveChats } from './chat-runtime.js';

const SECTION_NAMES = {
  home: '',
  chat: '对话',
  cutiai: 'CutiAI',
  tasks: '任务',
  plugins: '插件',
  workbench: '工作台',
  ppt: 'PPT',
  research: '深度研究',
  docs: '文档',
  'docs-editor': '文档库',
  images: '图片生成',
  settings: '设置',
  notfound: '未找到'
};

const app = document.getElementById('app');
const viewEl = document.getElementById('main-view');
const topbarLeft = document.getElementById('topbar-left');
const topbarActions = document.getElementById('topbar-actions');
const sidebarEl = document.getElementById('sidebar');
const backdrop = document.getElementById('mobile-backdrop');

let routeToken = 0;
let notificationsOpen = false;
let toastShown = new Set();
let historyRequestToken = 0;
let historyLoading = false;
let historySearchTimer = null;

/* --------------------------------------------------------------------------
   boot
   -------------------------------------------------------------------------- */

async function boot() {
  sidebarEl.innerHTML = loadingSidebar();
  viewEl.innerHTML = `<div class="page">${loadingLine('正在启动本地工作台')}</div>`;
  try {
    const data = await api('/api/bootstrap');
    state.bootstrap = data;
    state.settings = data.settings;
    state.cutiai = data.cutiai;
    state.plugins = data.plugins;
    state.workbench = data.workbench;
    state.conversations = data.conversations.items || [];
    state.historyTotal = data.conversations.total || 0;
    state.historyOffset = state.conversations.length;
    state.historyHasMore = Boolean(data.conversations.hasMore);
    state.notifications = data.notifications.items || [];
    state.unread = data.notifications.unread || 0;
    state.ready = true;
    resetDraft();
    // 页面刷新/重开后，服务器上仍在生成的对话继续显示“生成中”。
    syncActiveChats(Array.isArray(data.activeChats) ? data.activeChats : []);
    applyTheme(state.settings?.ui?.theme, { persist: true });
    if (state.settings.ui?.sidebarCollapsed) app.classList.add('sidebar-collapsed');
    renderSidebar();
    bindGlobalEvents();
    setTopbar({ left: '' });
    await renderRoute();
    showDigestToast();
    const recoverable = Array.isArray(data.recoverableRuns) ? data.recoverableRuns : [];
    if (recoverable.length) {
      const first = recoverable[0];
      toast(`上次有 ${recoverable.length} 个任务被系统中断，已保留生成进度。`, {
        title: '可恢复任务',
        actionLabel: '查看',
        onAction: () => navigate(`#/chat/${first.conversationId}`),
        duration: 10000
      });
    }
    startPolling();
  } catch (err) {
    sidebarEl.innerHTML = simpleSidebar();
    viewEl.innerHTML = `<div class="page">
      <div class="panel-hero"><div class="panel-hero-copy"><div class="eyebrow">启动失败</div><h1>无法连接本地服务</h1><p class="panel-desc">${esc(err.message)}</p></div></div>
      <button class="btn" id="boot-retry">重试</button>
    </div>`;
    document.getElementById('boot-retry')?.addEventListener('click', () => location.reload());
    console.error(err);
  }
}

function brandMark() {
  return `<span class="brand-mark"><img src="/brand/cuti-icon.svg" alt="" width="30" height="30" /></span>`;
}

function loadingSidebar() {
  return `<div class="sidebar-head">${brandMark()}<span class="brand-name">${cutiWordmark({ label: 'Cuti' })}</span></div><div class="sidebar-new"><div class="btn-new">${icon('plus', 18)}<span>新建对话</span></div></div>`;
}

function simpleSidebar() {
  return `<div class="sidebar-head"><a class="brand" href="#/">${brandMark()}<span class="brand-name">${cutiWordmark({ label: 'Cuti' })}</span></a></div>
  <div class="sidebar-new"><a class="btn-new" href="#/">${icon('plus', 18)}<span class="label">新建对话</span></a></div>`;
}

/* --------------------------------------------------------------------------
   sidebar
   -------------------------------------------------------------------------- */

function navGroup(id, label, items, options = {}) {
  const { collapsible = true, defaultOpen = true } = options;
  const stored = navGroups()[id];
  const open = collapsible ? (stored === undefined ? defaultOpen : stored !== false) : true;
  const labelHtml = collapsible
    ? `<button class="nav-group-label" type="button" data-group-toggle="${id}" aria-expanded="${open}">
      <span>${label}</span>${icon('chevron-down', 13)}
    </button>`
    : `<div class="nav-group-label static"><span>${label}</span></div>`;
  return `<div class="nav-group ${open ? '' : 'collapsed'}" data-group="${id}" data-collapsible="${collapsible}">
    ${labelHtml}
    <div class="nav-group-items">${items}</div>
  </div>`;
}

function navGroups() {
  try {
    const raw = JSON.parse(localStorage.getItem('cuti-nav-groups') || '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch { return {}; }
}

function renderSidebar() {
  const collapsed = app.classList.contains('sidebar-collapsed');
  const workCollapsible = Boolean(state.settings?.ui?.workGroupCollapsible);
  sidebarEl.innerHTML = `
    <div class="sidebar-head">
      <a class="brand" href="#/" title="Cuti 首页">
        ${brandMark()}
        <span class="brand-name">${cutiWordmark({ label: 'Cuti' })}</span>
      </a>
      <button class="icon-btn sidebar-toggle" id="sidebar-toggle" title="${collapsed ? '展开侧栏' : '收起侧栏'}" aria-label="${collapsed ? '展开侧栏' : '收起侧栏'}" aria-expanded="${!collapsed}">${icon(collapsed ? 'expand' : 'collapse', 16)}</button>
    </div>
    <div class="sidebar-new">
      <button class="btn-new" data-new-chat title="新建对话">
        ${icon('plus', 18)}<span class="label">新建对话</span>
      </button>
    </div>
    <div class="sidebar-scroll" id="sidebar-scroll">
      <nav class="nav" aria-label="导航">
        ${navGroup('work', '工作', `
          <a class="nav-item" data-nav="cutiai" href="#/cutiai" title="CutiAI">${icon('sparkles', 18)}<span class="label">CutiAI</span></a>
          <a class="nav-item" data-nav="tasks" href="#/tasks" title="任务">${icon('clock', 18)}<span class="label">任务</span></a>
          <a class="nav-item" data-nav="plugins" href="#/plugins" title="插件">${icon('puzzle', 18)}<span class="label">插件</span></a>
          <a class="nav-item" data-nav="workbench" href="#/workbench" title="工作台">${icon('grid', 18)}<span class="label">工作台</span></a>
        `, { collapsible: workCollapsible })}
        ${navGroup('create', '创作', `
          <a class="nav-item" data-nav="ppt" href="#/ppt" title="PPT">${icon('presentation', 18)}<span class="label">PPT</span></a>
          <a class="nav-item" data-nav="research" href="#/research" title="深度研究">${icon('microscope', 18)}<span class="label">深度研究</span></a>
          <a class="nav-item" data-nav="docs" href="#/docs" title="文档">${icon('file-text', 18)}<span class="label">文档</span></a>
          <a class="nav-item" data-nav="images" href="#/images" title="图片生成">${icon('image', 18)}<span class="label">图片生成</span></a>
        `, { defaultOpen: false })}
      </nav>
      <div class="sidebar-history">
        <div class="history-head">
          <span class="history-label">历史</span>
          <span class="history-count" id="history-count">${state.historyTotal}</span>
        </div>
        <div class="history-search">
          <div class="search-wrap">${icon('search', 14)}<input id="history-search" type="search" placeholder="搜索对话" aria-label="搜索对话" /></div>
        </div>
        <div class="history-scroll" id="history-scroll">
          <div id="history-list"></div>
          <div class="history-loading hidden" id="history-loading"><span class="loading-square"></span>载入</div>
          <div class="history-end hidden" id="history-end">已经到底</div>
        </div>
      </div>
    </div>
    <div class="sidebar-foot">
      <a class="nav-item" data-nav="settings" href="#/settings" title="设置">${icon('settings', 18)}<span class="label">设置</span></a>
      <span class="sidebar-meta">${state.bootstrap?.version ? 'v' + esc(state.bootstrap.version) : ''}</span>
    </div>`;

  document.getElementById('sidebar-toggle')?.addEventListener('click', toggleSidebar);
  document.getElementById('history-search')?.addEventListener('input', (event) => {
    clearTimeout(historySearchTimer);
    historySearchTimer = setTimeout(() => {
      state.historyQuery = event.target.value.trim();
      loadHistory(true);
    }, 220);
  });
  document.getElementById('sidebar-scroll')?.addEventListener('scroll', onSidebarScroll, { passive: true });
  sidebarEl.querySelectorAll('[data-group-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => toggleNavGroup(btn.dataset.groupToggle));
  });
  sidebarEl.querySelectorAll('[data-new-chat]').forEach((el) => el.addEventListener('click', newChat));
  sidebarEl.addEventListener('click', onSidebarClick);
  renderHistory();
  updateSidebarActive();
}

function toggleNavGroup(id) {
  const group = sidebarEl.querySelector(`.nav-group[data-group="${CSS.escape(id)}"]`);
  if (!group) return;
  if (group.dataset.collapsible === 'false') return;
  const open = group.classList.contains('collapsed');
  group.classList.toggle('collapsed', !open);
  group.querySelector('[data-group-toggle]')?.setAttribute('aria-expanded', String(open));
  const saved = navGroups();
  saved[id] = open;
  try { localStorage.setItem('cuti-nav-groups', JSON.stringify(saved)); } catch { /* noop */ }
}

function onSidebarClick(event) {
  const link = event.target.closest('a[href^="#/"]');
  if (link && window.innerWidth <= 980) closeMobile();
  const historyItem = event.target.closest('.history-item');
  if (!historyItem) return;
  if (event.target.closest('.history-more')) {
    event.preventDefault();
    event.stopPropagation();
    openHistoryMenu(historyItem.dataset.id);
    return;
  }
  if (event.target.closest('button')) return;
  if (window.innerWidth <= 980) closeMobile();
  navigate(`#/chat/${historyItem.dataset.id}`);
}

function toggleSidebar() {
  const collapsed = !app.classList.contains('sidebar-collapsed');
  app.classList.toggle('sidebar-collapsed', collapsed);
  syncSidebarToggle();
  state.settings.ui = { ...(state.settings.ui || {}), sidebarCollapsed: collapsed };
  api('/api/settings', { method: 'PUT', body: { ui: { sidebarCollapsed: collapsed } } }).catch(() => {});
}

function syncSidebarToggle() {
  const collapsed = app.classList.contains('sidebar-collapsed');
  const toggle = document.getElementById('sidebar-toggle');
  if (!toggle) return;
  toggle.innerHTML = icon(collapsed ? 'expand' : 'collapse', 16);
  toggle.title = collapsed ? '展开侧栏' : '收起侧栏';
  toggle.setAttribute('aria-label', toggle.title);
  toggle.setAttribute('aria-expanded', String(!collapsed));
}

function toggleMore() {
  const sub = document.getElementById('nav-sub');
  const btn = document.getElementById('more-toggle');
  if (!sub || !btn) return;
  const open = !sub.classList.contains('open');
  sub.classList.toggle('open', open);
  btn.setAttribute('aria-expanded', String(open));
  localStorage.setItem('cuti-more', open ? '1' : '0');
  updateMoreIcon();
}

function updateMoreIcon() {
  const btn = document.getElementById('more-toggle');
  if (btn) btn.setAttribute('aria-expanded', String(Boolean(document.getElementById('nav-sub')?.classList.contains('open'))));
}

function ensureMoreOpen() {
  const sub = document.getElementById('nav-sub');
  if (sub && !sub.classList.contains('open')) {
    sub.classList.add('open');
    localStorage.setItem('cuti-more', '1');
    updateMoreIcon();
  }
}

function renderHistory() {
  const root = document.getElementById('history-list');
  if (!root) return;
  const count = document.getElementById('history-count');
  if (count) count.textContent = String(state.historyTotal);
  const end = document.getElementById('history-end');
  const loading = document.getElementById('history-loading');
  if (!state.conversations.length) {
    root.innerHTML = state.historyQuery
      ? `<div class="history-empty">没有匹配「${esc(state.historyQuery)}」的对话。</div>`
      : `<div class="history-empty">还没有历史对话。从上方开始第一次对话。</div>`;
    end?.classList.add('hidden');
    loading?.classList.add('hidden');
    return;
  }
  let html = '';
  let lastGroup = '';
  const running = new Set(activeChatIds());
  for (const conv of state.conversations) {
    const group = groupLabel(conv.updatedAt);
    if (group !== lastGroup) {
      html += `<div class="history-group">${group}</div>`;
      lastGroup = group;
    }
    const active = state.route.name === 'chat' && state.route.params.id === conv.id;
    const isRunning = running.has(conv.id);
    html += `<div class="history-item ${active ? 'active' : ''} ${isRunning ? 'running' : ''}" data-id="${esc(conv.id)}" role="button" tabindex="0" title="${esc(conv.title || '新对话')} · ${esc(fmtDate(conv.updatedAt))}${isRunning ? ' · 正在生成' : ''}">
      <span class="title">${esc(conv.title || '新对话')}</span>
      ${isRunning ? '<span class="history-spinner" title="正在生成" aria-label="正在生成"></span>' : ''}
      <button class="history-more" title="对话操作" aria-label="对话操作">${icon('more', 14)}</button>
    </div>`;
  }
  root.innerHTML = html;
  end?.classList.toggle('hidden', state.historyHasMore);
  loading?.classList.add('hidden');
  root.querySelectorAll('.history-item').forEach((el) => {
    el.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        navigate(`#/chat/${el.dataset.id}`);
      }
    });
  });
}

function updateHistoryCounts() {
  const count = document.getElementById('history-count');
  if (count) count.textContent = String(state.historyTotal);
}

async function loadHistory(reset = false) {
  if (!reset && historyLoading) return;
  if (!state.historyHasMore && !reset) return;
  if (reset) {
    state.historyOffset = 0;
    state.historyHasMore = true;
  }
  const token = ++historyRequestToken;
  historyLoading = true;
  const loading = document.getElementById('history-loading');
  loading?.classList.remove('hidden');
  try {
    const limit = 30;
    const data = await api(`/api/conversations?offset=${state.historyOffset}&limit=${limit}&q=${encodeURIComponent(state.historyQuery)}`);
    if (token !== historyRequestToken) return;
    if (reset) state.conversations = [];
    const existing = new Set(state.conversations.map((c) => c.id));
    for (const item of data.items) if (!existing.has(item.id)) state.conversations.push(item);
    state.historyTotal = data.total;
    state.historyOffset += data.items.length;
    state.historyHasMore = data.hasMore;
    renderHistory();
    updateHistoryCounts();
  } catch (err) {
    if (token === historyRequestToken) toast(err.message, { type: 'error' });
  } finally {
    if (token === historyRequestToken) {
      historyLoading = false;
      loading?.classList.add('hidden');
    }
  }
}

function onSidebarScroll() {
  const el = document.getElementById('sidebar-scroll');
  if (!el || !state.historyHasMore) return;
  if (el.scrollTop + el.clientHeight >= el.scrollHeight - 120) loadHistory(false);
}

function updateSidebarActive() {
  const name = state.route.name;
  sidebarEl.querySelectorAll('.nav-item[data-nav]').forEach((el) => {
    el.classList.toggle('active', el.dataset.nav === name || (name === 'docs-editor' && el.dataset.nav === 'docs'));
  });
  sidebarEl.querySelectorAll('.history-item').forEach((el) => {
    el.classList.toggle('active', name === 'chat' && el.dataset.id === state.route.params.id);
  });
}

async function openHistoryMenu(id) {
  const conv = state.conversations.find((c) => c.id === id);
  if (!conv) return;
  openModal({
    title: conv.title || '对话',
    body: `<div class="stack-8">
      <div class="mini">${esc(fmtDate(conv.updatedAt))} · ${esc(conv.workspaceName || '')}</div>
      <div class="notice"><div>删除对话会同时删除聊天记录；工作区文件会保留在磁盘上。</div></div>
    </div>`,
    actions: [
      { label: '取消', variant: 'outline' },
      {
        label: conv.pinned ? '取消置顶' : '置顶',
        variant: 'outline',
        onClick: async () => {
          await api(`/api/conversations/${id}`, { method: 'PATCH', body: { pinned: !conv.pinned } });
          await loadHistory(true);
        }
      },
      {
        label: '打开工作区',
        variant: 'outline',
        onClick: async () => {
          await api(`/api/workspaces/${id}/open`, { method: 'POST' });
        }
      },
      {
        label: '重命名',
        variant: 'outline',
        onClick: () => {
          setTimeout(async () => {
            const title = await promptDialog({ title: '重命名对话', label: '名称', value: conv.title || '', confirmLabel: '保存' });
            if (!title) return;
            await api(`/api/conversations/${id}`, { method: 'PATCH', body: { title } });
            await loadHistory(true);
            window.dispatchEvent(new CustomEvent('cuti:conversation-updated', { detail: { id, title } }));
          }, 0);
        }
      },
      {
        label: '删除',
        variant: 'outline',
        onClick: () => {
          setTimeout(async () => {
            const ok = await confirmDialog({
              title: '删除对话',
              message: '聊天记录将被删除，工作区文件会保留。确定继续？',
              confirmLabel: '删除',
              danger: true
            });
            if (!ok) return;
            stopChatRun(id);
            await api(`/api/conversations/${id}`, { method: 'DELETE' });
            await loadHistory(true);
            if (state.route.name === 'chat' && state.route.params.id === id) navigate('#/');
            toast('对话已删除，工作区文件已保留', { type: 'success' });
          }, 0);
        }
      }
    ],
    onMount: (overlay) => {
      overlay.querySelector('.modal-actions')?.classList.add('modal-actions');
    }
  });
}

/* --------------------------------------------------------------------------
   topbar
   -------------------------------------------------------------------------- */

function newChatButton() {
  return `<button class="icon-btn" data-new-chat title="新建对话" aria-label="新建对话">${icon('plus', 18)}</button>`;
}

function bellButton() {
  return `<button class="icon-btn bell-btn" data-bell title="通知" aria-label="通知">
    ${icon('bell', 18)}
    ${state.unread ? '<span class="bell-dot"></span>' : ''}
  </button>`;
}

function setTopbar({ left = '', actions = '' } = {}) {
  topbarLeft.innerHTML = `<button class="icon-btn mobile-menu" id="mobile-menu" aria-label="打开工作栏">${icon('menu', 18)}</button>${left}`;
  topbarActions.innerHTML = `${actions}${newChatButton()}${bellButton()}`;
  document.getElementById('mobile-menu')?.addEventListener('click', toggleMobile);
  updateSidebarActive();
}

function setTopbarTitle(title) {
  const el = topbarLeft.querySelector('.topbar-title');
  if (el) el.textContent = title;
}

function updateBell() {
  const bell = topbarActions.querySelector('[data-bell]');
  if (!bell) return;
  bell.innerHTML = `${icon('bell', 18)}${state.unread ? '<span class="bell-dot"></span>' : ''}`;
}

/* --------------------------------------------------------------------------
   notifications
   -------------------------------------------------------------------------- */

async function loadNotifications({ initial = false } = {}) {
  try {
    const data = await api('/api/notifications');
    const previousIds = new Set(state.notifications.map((n) => n.id));
    state.notifications = data.items || [];
    state.unread = data.unread || 0;
    updateBell();
    if (!initial) {
      const fresh = state.notifications.filter((n) => !n.read && !previousIds.has(n.id));
      if (fresh.length && state.settings?.notifications?.desktop && 'Notification' in window && Notification.permission === 'granted') {
        for (const note of fresh.slice(0, 2)) {
          new Notification(note.title, { body: note.body, tag: note.id });
        }
      }
      if (notificationsOpen) renderNotificationsPopover();
    }
  } catch { /* silent */ }
}

function markNotificationsRead(ids) {
  if (!state.unread && !ids) return;
  state.notifications.forEach((n) => {
    if (!ids || ids.includes(n.id)) n.read = true;
  });
  state.unread = state.notifications.filter((n) => !n.read).length;
  updateBell();
  api('/api/notifications/read', { method: 'POST', body: { ids } })
    .then(() => loadNotifications())
    .catch(() => {});
}

function showNotifications() {
  if (notificationsOpen) { closeNotifications(); return; }
  notificationsOpen = true;
  loadNotifications().then(() => renderNotificationsPopover());
}

function closeNotifications() {
  notificationsOpen = false;
  document.querySelector('.notify-popover')?.remove();
}

function renderNotificationsPopover() {
  document.querySelector('.notify-popover')?.remove();
  if (!notificationsOpen) return;
  const pop = document.createElement('div');
  pop.className = 'notify-popover';
  const items = state.notifications.slice(0, 12);
  pop.innerHTML = `
    <div class="notify-head">
      <span class="notify-title">通知 ${state.unread ? `<span class="badge badge-pink">${state.unread}</span>` : ''}</span>
      <button class="icon-btn small" data-note-close aria-label="关闭">${icon('x', 15)}</button>
    </div>
    <div class="notify-list">
      ${items.length ? items.map((note) => `
        <button class="notify-item ${note.read ? 'read' : ''}" data-note-id="${esc(note.id)}" data-note-conv="${esc(note.conversationId || '')}">
          <span class="dot"></span>
          <span style="min-width:0">
            <span class="notify-item-title">${esc(note.title)}</span>
            <span class="notify-item-body">${esc(note.body || '')}</span>
            <span class="notify-item-time">${esc(relativeTime(note.createdAt))} · ${esc(note.type)}</span>
          </span>
        </button>`).join('') : '<div class="notify-empty">暂无通知。定时任务执行后，结果会出现在这里。</div>'}
    </div>
    <div class="notify-foot">
      <button class="btn btn-ghost btn-sm" data-note-all>全部已读</button>
      <button class="btn btn-ghost btn-sm" data-note-clear>清空</button>
    </div>`;
  document.getElementById('topbar').appendChild(pop);
  document.getElementById('topbar')?.classList.add('notify-open');

  pop.querySelector('[data-note-close]')?.addEventListener('click', closeNotifications);
  pop.querySelectorAll('.notify-item').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.dataset.noteId;
      const conv = el.dataset.noteConv;
      markNotificationsRead([id]);
      closeNotifications();
      if (conv) navigate(`#/chat/${conv}`);
      else navigate('#/tasks');
    });
  });
  pop.querySelector('[data-note-all]')?.addEventListener('click', () => {
    markNotificationsRead();
    renderNotificationsPopover();
  });
  pop.querySelector('[data-note-clear]')?.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: '清空通知', message: '所有通知将从列表中移除。', confirmLabel: '清空', danger: true });
    if (!ok) return;
    await api('/api/notifications/clear', { method: 'POST' });
    await loadNotifications();
    closeNotifications();
  });
}

function showDigestToast() {
  const digest = state.notifications.find((n) => n.type === 'digest' && !n.read);
  if (!digest) return;
  const key = `cuti-digest-${digest.id}`;
  if (toastShown.has(key) || sessionStorage.getItem(key)) return;
  toastShown.add(key);
  sessionStorage.setItem(key, '1');
  toast(digest.body, {
    title: digest.title,
    actionLabel: '查看',
    onAction: () => navigate('#/tasks'),
    duration: 9000
  });
}

async function refreshActiveChats() {
  if (document.hidden) return;
  try {
    const data = await api('/api/chat/active');
    syncActiveChats((data.items || []).map((item) => item.conversationId || item.id).filter(Boolean));
  } catch { /* 服务重启时静默重试 */ }
}

function startPolling() {
  setInterval(() => {
    if (document.hidden) return;
    loadNotifications();
  }, 45000);
  // 后台生成在页面关闭后仍会继续，轮询让侧栏能及时收起“生成中”。
  setInterval(refreshActiveChats, 8000);
  window.addEventListener('focus', refreshActiveChats);
}

/* --------------------------------------------------------------------------
   routing
   -------------------------------------------------------------------------- */

function parseRoute() {
  const raw = (location.hash || '#/').replace(/^#/, '');
  const [pathPart, queryPart] = raw.split('?');
  const parts = pathPart.split('/').filter(Boolean).map((s) => {
    try { return decodeURIComponent(s); } catch { return s; }
  });
  const query = new URLSearchParams(queryPart || '');
  if (!parts.length) return { name: 'home', params: {}, query };
  if (parts[0] === 'chat' && parts[1]) return { name: 'chat', params: { id: parts[1] }, query };
  if (parts[0] === 'docs' && parts[1] === 'editor') return { name: 'docs-editor', params: {}, query };
  if (['cutiai', 'tasks', 'plugins', 'workbench', 'ppt', 'research', 'docs', 'images', 'settings'].includes(parts[0])) {
    return { name: parts[0], params: {}, query };
  }
  return { name: 'notfound', params: {}, query };
}

async function renderRoute() {
  const token = ++routeToken;
  closeNotifications();
  closeMobile();
  if (state.cleanup) {
    try { state.cleanup(); } catch { /* noop */ }
    state.cleanup = null;
  }
  state.currentConversation = null;
  const route = parseRoute();
  state.route = route;
  viewEl.className = 'view';
  viewEl.scrollTop = 0;
  const sectionLabel = SECTION_NAMES[route.name] || 'Cuti';
  document.title = sectionLabel === 'Cuti' ? 'Cuti' : `${sectionLabel} · Cuti`;
  setTopbar({
    left: ''
  });
  updateSidebarActive();
  viewEl.innerHTML = `<div class="page">${loadingLine('载入中')}</div>`;

  const ctx = makeContext(route);
  try {
    let cleanup;
    switch (route.name) {
      case 'home': cleanup = await mountHome(ctx); break;
      case 'chat': cleanup = await mountChat(ctx, route.params.id); break;
      case 'cutiai': cleanup = await mountCutiAI(ctx); break;
      case 'tasks': cleanup = await mountTasks(ctx); break;
      case 'plugins': cleanup = await mountPlugins(ctx); break;
      case 'workbench': cleanup = await mountWorkbench(ctx); break;
      case 'ppt': cleanup = await mountPpt(ctx); break;
      case 'research': cleanup = await mountResearch(ctx); break;
      case 'docs': cleanup = await mountDocs(ctx); break;
      case 'docs-editor': cleanup = await mountDocsEditor(ctx); break;
      case 'images': cleanup = await mountImages(ctx); break;
      case 'settings': cleanup = await mountSettings(ctx); break;
      default: cleanup = renderNotFound(ctx);
    }
    if (token !== routeToken) { try { cleanup?.(); } catch { /* noop */ } return; }
    state.cleanup = typeof cleanup === 'function' ? cleanup : null;
    updateSidebarActive();
    viewEl.focus({ preventScroll: true });
  } catch (err) {
    if (token !== routeToken) return;
    console.error(err);
    setTopbar({
      left: `<div class="crumbs"><span>Cuti</span><span class="sep">/</span><span class="current">错误</span></div>`
    });
    viewEl.innerHTML = `<div class="page">
      <div class="panel-hero"><div class="panel-hero-copy"><div class="eyebrow">页面错误</div><h1>这里出了点问题</h1><p class="panel-desc">${esc(err.message || '未知错误')}</p></div></div>
      <button class="btn" id="route-retry">重新载入</button>
    </div>`;
    document.getElementById('route-retry')?.addEventListener('click', () => renderRoute());
  }
}

function makeContext(route) {
  return {
    route,
    view: viewEl,
    topbarLeft,
    topbarActions,
    params: route.params,
    query: route.query,
    navigate,
    setTopbar,
    setTopbarTitle,
    refreshHistory: () => loadHistory(true),
    refreshNotifications: () => loadNotifications(),
    markNotificationsRead,
    showNotifications,
    updateSidebarActive,
    enterChat(conversation) {
      state.currentConversation = conversation;
      state.route = { name: 'chat', params: { id: conversation.id }, query: new URLSearchParams() };
      history.replaceState(null, '', `#/chat/${conversation.id}`);
      document.title = `${conversation.title || '新对话'} · Cuti`;
      updateSidebarActive();
    },
    renameChat(conversation) {
      document.title = `${conversation.title || '新对话'} · Cuti`;
      loadHistory(true);
    }
  };
}

function renderNotFound() {
  setTopbar({ left: `<div class="crumbs"><span>Cuti</span><span class="sep">/</span><span class="current">未找到</span></div>` });
  viewEl.innerHTML = `<div class="page">
    <div class="panel-hero"><div class="panel-hero-copy"><div class="eyebrow">404</div><h1>这个页面不存在</h1><p class="panel-desc">检查地址，或回到新对话。</p></div></div>
    <a class="btn" href="#/">返回首页</a>
  </div>`;
}

/* --------------------------------------------------------------------------
   global events
   -------------------------------------------------------------------------- */

function bindGlobalEvents() {
  window.addEventListener('hashchange', renderRoute);

  topbarActions.addEventListener('click', (event) => {
    if (event.target.closest('[data-new-chat]')) { newChat(); return; }
    if (event.target.closest('[data-bell]')) { showNotifications(); }
  });

  document.addEventListener('click', (event) => {
    if (notificationsOpen) {
      const pop = document.querySelector('.notify-popover');
      const bell = event.target.closest('[data-bell]');
      if (pop && !pop.contains(event.target) && !bell) closeNotifications();
    }
    const copyBtn = event.target.closest('[data-copy-code]');
    if (copyBtn) {
      const code = copyBtn.closest('.code-block')?.querySelector('code')?.textContent || '';
      navigator.clipboard?.writeText(code).then(() => {
        const old = copyBtn.textContent;
        copyBtn.textContent = '已复制';
        setTimeout(() => { copyBtn.textContent = old; }, 1400);
      }).catch(() => toast('复制失败', { type: 'error' }));
    }
    const link = event.target.closest('a[href^="#/chat/"]');
    if (link && window.innerWidth <= 980) closeMobile();
  });

  backdrop?.addEventListener('click', closeMobile);

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closeNotifications();
      closeMobile();
    }
  });

  window.addEventListener('cuti:conversation-updated', () => loadHistory(true));
  window.addEventListener('cuti:settings-saved', () => renderSidebar());
  onActiveChatsChanged((detail) => {
    if (detail?.type === 'start' && detail.conversationId && !state.conversations.some((c) => c.id === detail.conversationId)) {
      loadHistory(true);
    } else {
      renderHistory();
    }
  });
}

function navigate(hash) {
  if (location.hash === hash) {
    if (hash === '#/') window.dispatchEvent(new CustomEvent('cuti:new-chat'));
    return;
  }
  location.hash = hash;
}

function newChat() {
  resetDraft();
  if (state.route.name === 'home') {
    window.dispatchEvent(new CustomEvent('cuti:new-chat'));
  } else {
    navigate('#/');
  }
  closeMobile();
}

function toggleMobile() {
  app.classList.toggle('mobile-open');
}

function closeMobile() {
  app.classList.remove('mobile-open');
}

/* 品牌 logo 加载失败时逐级回退，最后回到内置图标 */
document.addEventListener('error', (event) => {
  const img = event.target;
  if (!(img instanceof HTMLImageElement) || !img.classList.contains('brand-logo')) return;
  const remaining = String(img.dataset.logoSources || '').split('|').filter(Boolean);
  if (remaining.length) {
    img.src = remaining.shift();
    img.dataset.logoSources = remaining.join('|');
  } else {
    img.remove();
  }
}, true);

/* boot */
boot();
