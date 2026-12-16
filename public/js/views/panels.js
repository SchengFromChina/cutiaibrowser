import { api } from '../api.js';
import { icon } from '../icons.js';
import { brandLogo } from '../logos.js';
import { state } from '../state.js';
import {
  esc, toast, fmtNumber, fmtDate, relativeTime, openModal, closeModal, confirmDialog, promptDialog,
  emptyState, badge, modelSelectHtml, scheduleText, loadingLine
} from '../ui.js';

function setPageTopbar(ctx, label) {
  ctx.setTopbar({ left: '' });
}

/* ==========================================================================
   CutiAI
   ========================================================================== */

export async function mountCutiAI(ctx) {
  setPageTopbar(ctx, 'CutiAI');
  let usage = state.bootstrap?.usage || {};
  let stats = state.bootstrap?.stats || {};
  let cutiai = state.cutiai || { systemPrompt: '', memoryEnabled: true, memories: [] };
  try {
    const [usageData, cutiaiData] = await Promise.all([api('/api/usage'), api('/api/cutiai')]);
    usage = usageData;
    cutiai = cutiaiData.cutiai;
    stats = cutiaiData.stats;
    state.cutiai = cutiai;
    if (state.bootstrap) state.bootstrap.usage = usageData;
  } catch { /* keep cached values */ }

  ctx.view.innerHTML = `<div class="page">
    <div class="page-head">
      <div>
        <h1 class="page-title">CutiAI</h1>
        <div class="page-sub">全局指令 · 跨对话记忆 · 用量</div>
      </div>
    </div>

    <div class="stats-band">
      <div class="stat-cell"><div class="stat-value">${fmtNumber(usage.today)}</div><div class="stat-label">今日 Tokens</div><div class="stat-sub">${fmtNumber(usage.todayRequests)} 次请求</div></div>
      <div class="stat-cell"><div class="stat-value">${fmtNumber(usage.week)}</div><div class="stat-label">近 7 天</div></div>
      <div class="stat-cell"><div class="stat-value">${fmtNumber(usage.totalRequests)}</div><div class="stat-label">累计请求</div><div class="stat-sub">${fmtNumber(usage.total)} tokens</div></div>
      <div class="stat-cell"><div class="stat-value">${fmtNumber(stats.conversations)}</div><div class="stat-label">对话工作区</div></div>
    </div>

    <section class="section">
      <div class="section-head">
        <div><h2 class="section-title">日历热力图</h2></div>
        <span class="mini" id="heatmap-summary">${fmtNumber(usage.total)} tokens</span>
      </div>
      <div class="heatmap-card" id="heatmap-card">
        ${renderHeatmap(usage.calendar || [], usage.today || 0)}
      </div>
    </section>

    <div class="cutiai-grid section">
      <section>
        <div class="section-head"><div><h2 class="section-title">全局提示词</h2></div></div>
        <textarea class="input prompt-editor" id="global-prompt" placeholder="写下你的身份、偏好与禁区">${esc(cutiai.systemPrompt || '')}</textarea>
        <div class="form-actions mt-16"><button class="btn" id="save-prompt">保存</button><span class="mini" id="prompt-status">${cutiai.systemPrompt ? '已配置' : ''}</span></div>
      </section>
      <section>
        <div class="section-head"><div><h2 class="section-title">跨对话记忆</h2></div><span class="badge badge-outline" id="memory-count">${cutiai.memories.length}</span></div>
        <div class="toggle-row memory-toggle">
          <div class="toggle-copy">
            <div class="toggle-title">启用跨对话记忆</div>
            <div class="toggle-desc">开启后，Cuti 会获得 <code>save_memory</code> 核心工具；重要信息可被保存，并在每次对话开始时自动载入。</div>
          </div>
          <button class="switch ${cutiai.memoryEnabled !== false ? 'on' : ''}" id="memory-enabled" role="switch" aria-checked="${cutiai.memoryEnabled !== false}"></button>
        </div>
        <div class="stack-8 memory-list" id="memory-list">${renderMemories(cutiai.memories)}</div>
        <div class="mt-16">
          <textarea class="input" id="memory-text" rows="2" placeholder="手动新增一条跨对话记忆"></textarea>
          <div class="form-actions mt-8"><button class="btn btn-outline" id="add-memory">加入记忆</button></div>
        </div>
      </section>
    </div>

    <section class="section">
      <div class="section-head"><div><h2 class="section-title">按模型统计</h2></div></div>
      ${renderUsageTable(usage.byModel || [])}
    </section>
  </div>`;

  const promptEl = document.getElementById('global-prompt');
  document.getElementById('save-prompt')?.addEventListener('click', async () => {
    const btn = document.getElementById('save-prompt');
    btn.disabled = true;
    try {
      const data = await api('/api/cutiai', { method: 'PUT', body: { systemPrompt: promptEl.value } });
      state.cutiai = data.cutiai;
      document.getElementById('prompt-status').textContent = promptEl.value.trim() ? '已配置' : '';
      toast('已保存', { type: 'success' });
    } catch (err) {
      toast(err.message, { type: 'error' });
    } finally {
      btn.disabled = false;
    }
  });

  document.getElementById('memory-enabled')?.addEventListener('click', async (event) => {
    const btn = event.currentTarget;
    const next = !btn.classList.contains('on');
    btn.disabled = true;
    try {
      const data = await api('/api/cutiai', { method: 'PUT', body: { memoryEnabled: next } });
      state.cutiai = data.cutiai;
      btn.classList.toggle('on', data.cutiai.memoryEnabled !== false);
      btn.setAttribute('aria-checked', String(data.cutiai.memoryEnabled !== false));
      toast(next ? '跨对话记忆已启用' : '跨对话记忆已关闭', { type: 'success' });
    } catch (err) {
      toast(err.message, { type: 'error' });
    } finally {
      btn.disabled = false;
    }
  });

  document.getElementById('add-memory')?.addEventListener('click', async () => {
    const input = document.getElementById('memory-text');
    const text = input.value.trim();
    if (!text) { toast('先写一条记忆', { type: 'default' }); return; }
    try {
      const data = await api('/api/cutiai/memories', { method: 'POST', body: { text } });
      state.cutiai = data.cutiai;
      input.value = '';
      refreshMemoryList();
      toast('已加入跨对话记忆', { type: 'success' });
    } catch (err) {
      toast(err.message, { type: 'error' });
    }
  });

  function refreshMemoryList() {
    const list = document.getElementById('memory-list');
    if (list) list.innerHTML = renderMemories(state.cutiai.memories);
    const count = document.getElementById('memory-count');
    if (count) count.textContent = String(state.cutiai.memories.length);
    bindMemoryActions();
  }

  function bindMemoryActions() {
    document.querySelectorAll('[data-memory-edit]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const memory = (state.cutiai.memories || []).find((item) => item.id === btn.dataset.memoryEdit);
        if (!memory) return;
        const text = await promptDialog({
          title: '编辑跨对话记忆',
          label: 'Cuti 会在后续对话中读到这段描述',
          value: memory.text,
          confirmLabel: '保存修改',
          textarea: true
        });
        if (!text) return;
        try {
          const data = await api(`/api/cutiai/memories/${encodeURIComponent(memory.id)}`, { method: 'PUT', body: { text } });
          state.cutiai = data.cutiai;
          refreshMemoryList();
          toast('记忆已更新', { type: 'success' });
        } catch (err) {
          toast(err.message, { type: 'error' });
        }
      });
    });

    document.querySelectorAll('[data-memory-del]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ok = await confirmDialog({ title: '删除记忆', message: '删除后不再注入后续对话。', confirmLabel: '删除', danger: true });
        if (!ok) return;
        try {
          const data = await api(`/api/cutiai/memories/${encodeURIComponent(btn.dataset.memoryDel)}`, { method: 'DELETE' });
          state.cutiai = data.cutiai;
          refreshMemoryList();
          toast('记忆已删除', { type: 'success' });
        } catch (err) {
          toast(err.message, { type: 'error' });
        }
      });
    });
  }

  bindMemoryActions();
  return () => {};
}

function renderMemories(memories) {
  if (!memories?.length) {
    return `<div class="empty-inline">还没有跨对话记忆。开启上方开关后，Cuti 会在重要信息出现时主动保存。</div>`;
  }
  return memories.map((memory) => `<div class="memory-item">
    <div class="memory-text">${esc(memory.text)}<div class="memory-meta">${esc(memory.source === 'ai' ? '由 Cuti 保存' : '手动添加')} · ${esc(relativeTime(memory.updatedAt || memory.createdAt))}</div></div>
    <div class="memory-actions">
      <button class="icon-btn small" data-memory-edit="${esc(memory.id)}" title="编辑" aria-label="编辑记忆">${icon('pen', 14)}</button>
      <button class="icon-btn small" data-memory-del="${esc(memory.id)}" title="删除" aria-label="删除记忆">${icon('trash', 14)}</button>
    </div>
  </div>`).join('');
}

function renderHeatmap(calendar, todayTokens) {
  if (!calendar.length) return `<div class="empty-inline">还没有用量记录</div>`;
  const max = Math.max(1, ...calendar.map((d) => d.tokens || 0));
  const level = (tokens) => {
    if (!tokens) return 0;
    const ratio = tokens / max;
    if (ratio <= 0.12) return 1;
    if (ratio <= 0.35) return 2;
    if (ratio <= 0.65) return 3;
    return 4;
  };
  const weeks = [];
  for (let i = 0; i < calendar.length; i += 7) weeks.push(calendar.slice(i, i + 7));
  const monthNames = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];
  let lastMonth = -1;
  const monthMarks = [];
  weeks.forEach((week, index) => {
    const first = week[0];
    if (!first) return;
    const month = Number(first.day.slice(5, 7));
    if (month !== lastMonth) {
      lastMonth = month;
      monthMarks.push({ index, label: monthNames[month - 1] || '' });
    }
  });
  const spacedMarks = [];
  for (const mark of monthMarks) {
    if (!spacedMarks.length) { spacedMarks.push(mark); continue; }
    const prev = spacedMarks[spacedMarks.length - 1];
    if (mark.index - prev.index < 3) spacedMarks[spacedMarks.length - 1] = mark;
    else spacedMarks.push(mark);
  }
  const weekdays = ['', '一', '', '三', '', '五', ''];
  const cells = weeks.map((week) => `<div class="heat-week">${week.map((day) => {
    const lv = level(day.tokens || 0);
    return `<span class="heat-cell level-${lv}" title="${esc(day.day)} · ${fmtNumber(day.tokens)} tokens · ${fmtNumber(day.requests)} 次请求"></span>`;
  }).join('')}</div>`).join('');
  return `<div class="heatmap">
    <div class="heatmap-months">${spacedMarks.map((mark) => `<span class="heat-month" style="left:${mark.index * 17}px">${mark.label}</span>`).join('')}</div>
    <div class="heatmap-body">
      <div class="heatmap-weekdays">${weekdays.map((label) => `<span>${label}</span>`).join('')}</div>
      <div class="heatmap-grid">${cells}</div>
    </div>
    <div class="heatmap-foot">
      <span class="mini">今日 ${fmtNumber(todayTokens)} tokens</span>
      <span class="heatmap-legend"><span>少</span>${[0, 1, 2, 3, 4].map((lv) => `<i class="heat-cell level-${lv}"></i>`).join('')}<span>多</span></span>
    </div>
  </div>`;
}

function renderUsageTable(byModel) {
  if (!byModel.length) {
    return `<div class="empty-inline">还没有用量</div>`;
  }
  return `<div class="table-card"><table class="table">
    <thead><tr><th>提供商 · 模型</th><th class="num">Tokens</th><th class="num">请求</th></tr></thead>
    <tbody>${byModel.map((row) => `<tr><td>${esc(row.name)}</td><td class="num">${fmtNumber(row.tokens)}</td><td class="num">${fmtNumber(row.requests)}</td></tr>`).join('')}</tbody>
  </table></div>`;
}

/* ==========================================================================
   Tasks
   ========================================================================== */

export async function mountTasks(ctx) {
  setPageTopbar(ctx, '任务');
  let tasks = [];
  let notifications = state.notifications || [];
  let formOpen = false;
  let refreshTimer = null;

  ctx.view.innerHTML = `<div class="page">
    <div class="page-head">
      <h1 class="page-title">任务</h1>
      <div class="page-actions"><button class="btn" id="new-task">${icon('plus', 15)}新建任务</button></div>
    </div>
    <div id="task-form-root"></div>
    <div class="two-col">
      <section>
        <div class="section-head"><div><h2 class="section-title">定时任务</h2></div><span class="badge badge-outline" id="task-count">0</span></div>
        <div class="task-list" id="task-list">${loadingLine('载入任务')}</div>
      </section>
      <aside>
        <div class="section-head"><div><h2 class="section-title">通知</h2></div><button class="btn btn-ghost btn-sm" id="mark-all">全部已读</button></div>
        <div class="notification-list" id="notification-list"></div>
        <div class="form-actions mt-16">
          <button class="btn btn-outline btn-sm" id="notify-settings">${icon('bell', 14)}通知设置</button>
        </div>
      </aside>
    </div>
  </div>`;

  document.getElementById('new-task')?.addEventListener('click', () => {
    formOpen = !formOpen;
    renderForm();
  });
  document.getElementById('notify-settings')?.addEventListener('click', () => ctx.navigate('#/settings'));
  document.getElementById('mark-all')?.addEventListener('click', async () => {
    ctx.markNotificationsRead();
    notifications = state.notifications;
    renderNotifications();
    try { await api('/api/notifications/read', { method: 'POST', body: {} }); } catch { /* noop */ }
  });

  await loadTasks();
  try {
    const fresh = await api('/api/notifications');
    state.notifications = fresh.items || [];
    state.unread = fresh.unread || 0;
    notifications = state.notifications;
  } catch { /* keep cached */ }
  renderNotifications();

  async function loadTasks() {
    try {
      const data = await api('/api/tasks');
      tasks = data.items || [];
      renderTasks();
      document.getElementById('task-count').textContent = String(tasks.length);
    } catch (err) {
      document.getElementById('task-list').innerHTML = `<div class="notice notice-ochre"><div>${esc(err.message)}</div></div>`;
    }
  }

  function renderTasks() {
    const root = document.getElementById('task-list');
    if (!root) return;
    if (!tasks.length) {
      root.innerHTML = emptyState({
        iconName: 'clock',
        title: '还没有定时任务',
        action: '<button class="btn btn-outline" data-empty-new>新建任务</button>'
      });
      root.querySelector('[data-empty-new]')?.addEventListener('click', () => { formOpen = true; renderForm(); });
      return;
    }
    root.innerHTML = tasks.map((task) => `<div class="task-card">
      <span class="task-mark ${task.enabled ? 'on' : ''}"></span>
      <div class="task-main">
        <div class="task-top">
          <div>
            <div class="task-name">${esc(task.title)}</div>
            <div class="task-prompt">${esc(task.prompt)}</div>
          </div>
          ${task.running ? badge('执行中', 'pink') : task.enabled ? badge('已启用', 'mint') : badge('已暂停', 'outline')}
        </div>
        <div class="task-meta">
          <span>${esc(scheduleText(task))}</span>
          <span>下次 ${task.nextRun ? esc(fmtDate(task.nextRun)) : '—'}</span>
          <span>上次 ${task.lastRun ? esc(relativeTime(task.lastRun)) : '从未'}</span>
        </div>
        ${task.lastResult ? `<div class="mini mt-8 task-result">${esc(task.lastResult.slice(0, 120))}${task.lastResult.length > 120 ? '…' : ''}</div>` : ''}
        <div class="task-actions">
          <button class="btn btn-outline btn-sm" data-task-run="${esc(task.id)}">${icon('play', 12)}运行</button>
          <button class="btn btn-outline btn-sm" data-task-toggle="${esc(task.id)}">${task.enabled ? '暂停' : '启用'}</button>
          ${task.lastConversationId ? `<button class="btn btn-ghost btn-sm" data-task-open="${esc(task.lastConversationId)}">查看结果</button>` : ''}
          <button class="btn btn-ghost btn-sm" data-task-del="${esc(task.id)}">删除</button>
        </div>
      </div>
    </div>`).join('');

    root.querySelectorAll('[data-task-run]').forEach((btn) => btn.addEventListener('click', async () => {
      try {
        await api(`/api/tasks/${btn.dataset.taskRun}/run`, { method: 'POST' });
        toast('任务已加入队列', { type: 'success' });
        await loadTasks();
        startTaskRefresh();
      } catch (err) { toast(err.message, { type: 'error' }); }
    }));
    root.querySelectorAll('[data-task-toggle]').forEach((btn) => btn.addEventListener('click', async () => {
      const task = tasks.find((t) => t.id === btn.dataset.taskToggle);
      if (!task) return;
      try {
        await api(`/api/tasks/${task.id}`, { method: 'PATCH', body: { enabled: !task.enabled, schedule: task.schedule } });
        await loadTasks();
      } catch (err) { toast(err.message, { type: 'error' }); }
    }));
    root.querySelectorAll('[data-task-del]').forEach((btn) => btn.addEventListener('click', async () => {
      const task = tasks.find((t) => t.id === btn.dataset.taskDel);
      if (!task) return;
      const ok = await confirmDialog({ title: `删除「${task.title}」`, message: '任务计划会删除，已有结果保留。', confirmLabel: '删除', danger: true });
      if (!ok) return;
      try {
        await api(`/api/tasks/${task.id}`, { method: 'DELETE' });
        await loadTasks();
        toast('任务已删除', { type: 'success' });
      } catch (err) { toast(err.message, { type: 'error' }); }
    }));
    root.querySelectorAll('[data-task-open]').forEach((btn) => btn.addEventListener('click', () => ctx.navigate(`#/chat/${btn.dataset.taskOpen}`)));
  }

  function startTaskRefresh() {
    clearInterval(refreshTimer);
    let tries = 0;
    refreshTimer = setInterval(async () => {
      tries += 1;
      await loadTasks();
      ctx.refreshNotifications();
      try {
        const fresh = await api('/api/notifications');
        state.notifications = fresh.items || [];
        state.unread = fresh.unread || 0;
        notifications = state.notifications;
        renderNotifications();
      } catch { /* noop */ }
      if (tries > 15) { clearInterval(refreshTimer); refreshTimer = null; }
    }, 4000);
  }

  function renderForm() {
    const root = document.getElementById('task-form-root');
    if (!formOpen) { root.innerHTML = ''; return; }
    const provider = state.settings.providers.find((p) => p.id === state.settings.activeProviderId) || state.settings.providers[0];
    root.innerHTML = `<div class="schedule-form">
      <h3>新建任务</h3>
      <div class="form-grid">
        <label class="field"><span class="field-label">名称</span><input class="input" id="task-title" placeholder="任务名称" /></label>
        <label class="field"><span class="field-label">模型</span>${modelSelectHtml('task-model', provider?.id, provider?.model)}</label>
        <label class="field field-full"><span class="field-label">指令</span><textarea class="input" id="task-prompt" rows="3" placeholder="要执行的具体任务"></textarea></label>
        <div class="field field-full"><span class="field-label">频率</span>
          <div class="segmented" id="task-type">
            <button type="button" class="active" data-type="daily">每天</button>
            <button type="button" data-type="once">一次</button>
            <button type="button" data-type="interval">间隔</button>
          </div>
        </div>
        <label class="field" data-schedule-time><span class="field-label">时间</span><input class="input" id="task-time" type="time" value="09:00" /></label>
        <label class="field hidden" data-schedule-date><span class="field-label">日期</span><input class="input" id="task-date" type="date" /></label>
        <label class="field hidden" data-schedule-interval><span class="field-label">间隔（分钟）</span><input class="input" id="task-every" type="number" min="5" step="5" value="1440" /></label>
      </div>
      <div class="form-actions mt-16">
        <button class="btn" id="task-save">创建</button>
        <button class="btn btn-outline" id="task-cancel">取消</button>
      </div>
    </div>`;

    let type = 'daily';
    root.querySelectorAll('#task-type button').forEach((btn) => btn.addEventListener('click', () => {
      type = btn.dataset.type;
      root.querySelectorAll('#task-type button').forEach((b) => b.classList.toggle('active', b === btn));
      root.querySelector('[data-schedule-time]').classList.toggle('hidden', type === 'interval');
      root.querySelector('[data-schedule-date]').classList.toggle('hidden', type !== 'once');
      root.querySelector('[data-schedule-interval]').classList.toggle('hidden', type !== 'interval');
    }));
    const dateInput = document.getElementById('task-date');
    if (dateInput) dateInput.value = new Date(Date.now() + 86400000).toISOString().slice(0, 10);

    document.getElementById('task-cancel')?.addEventListener('click', () => { formOpen = false; renderForm(); });
    document.getElementById('task-save')?.addEventListener('click', async () => {
      const title = document.getElementById('task-title').value.trim();
      const prompt = document.getElementById('task-prompt').value.trim();
      const modelValue = document.getElementById('task-model').value;
      const sep = modelValue.indexOf('|');
      if (!title) { toast('请填写名称', { type: 'error' }); return; }
      if (!prompt) { toast('请填写指令', { type: 'error' }); return; }
      const btn = document.getElementById('task-save');
      btn.disabled = true;
      try {
        await api('/api/tasks', {
          method: 'POST',
          body: {
            title,
            prompt,
            providerId: sep >= 0 ? modelValue.slice(0, sep) : '',
            model: sep >= 0 ? modelValue.slice(sep + 1) : '',
            schedule: {
              type,
              time: document.getElementById('task-time').value || '09:00',
              date: document.getElementById('task-date').value,
              everyMinutes: Number(document.getElementById('task-every').value) || 1440
            }
          }
        });
        formOpen = false;
        renderForm();
        await loadTasks();
        toast('任务已创建', { type: 'success' });
      } catch (err) {
        toast(err.message, { type: 'error' });
      } finally {
        btn.disabled = false;
      }
    });
    document.getElementById('task-title')?.focus();
  }

  function renderNotifications() {
    const root = document.getElementById('notification-list');
    if (!root) return;
    if (!notifications.length) {
      root.innerHTML = `<div class="notification-item read"><span class="notification-dot"></span><div><div class="notification-title">暂无通知</div></div></div>`;
      return;
    }
    root.innerHTML = notifications.slice(0, 8).map((note) => `<button class="notification-item ${note.read ? 'read' : ''}" data-note="${esc(note.id)}" data-conv="${esc(note.conversationId || '')}">
      <span class="notification-dot"></span>
      <span style="min-width:0;text-align:left">
        <span class="notification-title">${esc(note.title)}</span>
        <span class="notification-body">${esc(note.body || '')}</span>
        <span class="notification-time">${esc(relativeTime(note.createdAt))}</span>
      </span>
    </button>`).join('');
    root.querySelectorAll('[data-note]').forEach((el) => el.addEventListener('click', () => {
      const id = el.dataset.note;
      ctx.markNotificationsRead([id]);
      notifications = state.notifications;
      if (el.dataset.conv) ctx.navigate(`#/chat/${el.dataset.conv}`);
    }));
  }

  return () => { clearInterval(refreshTimer); };
}

/* ==========================================================================
   Plugins
   ========================================================================== */

const TONES = ['blue', 'violet', 'green', 'amber', 'rose', 'teal', 'indigo', 'orange'];

export async function mountPlugins(ctx) {
  setPageTopbar(ctx, '插件');
  let tab = ctx.query.get('tab') === 'skill' ? 'skill' : 'tool';
  let search = '';
  const sections = state.plugins?.sections || { tools: [], skills: [] };

  ctx.view.innerHTML = `<div class="page plugins-page">
    <div class="page-head">
      <div>
        <h1 class="page-title">插件</h1>
        <div class="page-sub">工具与技能默认全部开启 · AI 会先搜索再调用</div>
      </div>
      <div class="page-actions">
        <button class="btn btn-ghost btn-sm" id="import-skill">${icon('fileplus', 15)}导入技能</button>
        <button class="btn btn-outline btn-sm" id="add-custom-tool">${icon('plus', 15)}添加自定义工具</button>
      </div>
    </div>
    <div class="plugin-toolbar">
      <div class="tabs-pill" role="tablist">
        <button class="tab-pill ${tab === 'tool' ? 'active' : ''}" data-tab="tool">工具 <span id="tool-tab-count"></span></button>
        <button class="tab-pill ${tab === 'skill' ? 'active' : ''}" data-tab="skill">技能 <span id="skill-tab-count"></span></button>
      </div>
      <div class="search-wrap plugin-search">${icon('search', 15)}<input id="plugin-search" placeholder="搜索工具或技能" value="${esc(search)}" /></div>
    </div>
    <div class="plugin-notice">${icon('info', 15)}<span>所有工具与技能默认开启。AI 会先搜索插件库，再加载技能或调用工具；未配置或未添加的插件不会出现在搜索结果中，需要密钥的卡片会显示「需配置」。</span></div>
    <div id="plugins-panel"></div>
  </div>`;

  document.querySelectorAll('.plugins-page [data-tab]').forEach((btn) => btn.addEventListener('click', () => {
    tab = btn.dataset.tab;
    document.querySelectorAll('.plugins-page [data-tab]').forEach((b) => b.classList.toggle('active', b === btn));
    renderPanel();
  }));

  document.getElementById('import-skill')?.addEventListener('click', openImportSkill);
  document.getElementById('add-custom-tool')?.addEventListener('click', openAddCustomTool);

  document.getElementById('plugin-search')?.addEventListener('input', (event) => {
    search = event.target.value;
    renderPanel(true);
  });

  function sectionMap() {
    const map = new Map();
    for (const section of [...(sections.tools || []), ...(sections.skills || [])]) map.set(`${section.id}`, section);
    return map;
  }

  function sectionLabel(item) {
    const found = [...(sections.tools || []), ...(sections.skills || [])].find((section) => section.id === item.section);
    return found?.name || item.category || '';
  }

  function statusOf(item) {
    const enabled = state.plugins?.enabled?.[item.id] !== false;
    if (!enabled) return { label: '已停用', cls: 'off' };
    if (item.mobileAvailable === false) return { label: '移动端不可用', cls: 'off' };
    if (item.kind === 'mcp' && !item.serverId) return { label: '待添加', cls: 'needs-config' };
    if (state.plugins?.configured?.[item.id] === false) return { label: '需配置', cls: 'needs-config' };
    if (item.kind === 'mcp' && item.serverId) return { label: '已连接', cls: 'ready' };
    if (item.kind === 'core') return { label: '核心', cls: 'core' };
    return { label: '可用', cls: 'ready' };
  }

  function pluginCard(item, index) {
    const tone = TONES[index % TONES.length];
    const status = statusOf(item);
    const enabled = state.plugins?.enabled?.[item.id] !== false;
    return `<article class="plugin-card ${enabled ? '' : 'plugin-card-off'}" data-plugin-card="${esc(item.id)}" tabindex="0" role="button" aria-label="${esc(item.name)}">
      <div class="plugin-icon tone-${tone}">${brandLogo(item, 22)}</div>
      <div class="plugin-main">
        <div class="plugin-name">${esc(item.name)}<span class="plugin-enabled-dot ${enabled ? '' : 'off'}" title="${enabled ? '已启用' : '已停用'}"></span></div>
        <div class="plugin-desc">${esc(item.description || '')}</div>
        <div class="plugin-card-meta">
          <span class="plugin-status ${status.cls}">${status.label}</span>
          <span class="plugin-section-label">${esc(sectionLabel(item))}</span>
          ${(item.tags || []).slice(0, 1).map((tag) => `<span class="plugin-tag">${esc(tag)}</span>`).join('')}
        </div>
      </div>
      <button class="plugin-more" data-plugin-more="${esc(item.id)}" aria-label="更多">${icon('more', 16)}</button>
    </article>`;
  }

  function renderPanel(keepSearchFocus = false) {
    const panel = document.getElementById('plugins-panel');
    const catalog = state.plugins?.catalog || [];
    const type = tab === 'skill' ? 'skill' : 'tool';
    const all = catalog.filter((item) => item.type === type);
    const needle = String(search || '').trim().toLowerCase();
    const filtered = all.filter((item) => {
      if (!needle) return true;
      const haystack = `${item.name} ${item.description || ''} ${sectionLabel(item)} ${(item.tags || []).join(' ')} ${item.source || ''} ${item.kind || ''}`.toLowerCase();
      return haystack.includes(needle);
    });
    const defs = type === 'tool' ? (sections.tools || []) : (sections.skills || []);
    const groups = defs.map((section) => ({
      section,
      items: filtered.filter((item) => item.section === section.id)
    })).filter((group) => group.items.length);
    const uncategorized = filtered.filter((item) => !defs.some((section) => section.id === item.section));
    if (uncategorized.length) groups.push({ section: { id: 'other', name: '其他', description: '', icon: 'grid' }, items: uncategorized });

    const toolCount = catalog.filter((item) => item.type === 'tool').length;
    const skillCount = catalog.filter((item) => item.type === 'skill').length;
    const toolTabCount = document.getElementById('tool-tab-count');
    const skillTabCount = document.getElementById('skill-tab-count');
    if (toolTabCount) toolTabCount.textContent = String(toolCount);
    if (skillTabCount) skillTabCount.textContent = String(skillCount);

    if (!groups.length) {
      panel.innerHTML = emptyState({
        iconName: 'search',
        title: filtered.length ? '没有匹配的插件' : '这个板块还没有内容',
        text: needle ? '换一个关键词，或清空搜索。' : ''
      });
    } else {
      panel.innerHTML = groups.map(({ section, items }) => `<section class="plugin-section" data-section="${esc(section.id)}">
        <div class="plugin-section-head">
          <div class="plugin-section-title-wrap">
            <span class="plugin-section-icon">${icon(section.icon || 'grid', 16)}</span>
            <h2 class="plugin-section-title">${esc(section.name)}</h2>
            <span class="plugin-section-count">${items.length}</span>
          </div>
          ${section.description ? `<p class="plugin-section-desc">${esc(section.description)}</p>` : ''}
        </div>
        <div class="plugin-grid">${items.map((item, index) => pluginCard(item, index)).join('')}</div>
      </section>`).join('');
    }

    panel.querySelectorAll('[data-plugin-card]').forEach((card) => {
      const open = () => {
        const item = catalog.find((entry) => entry.id === card.dataset.pluginCard);
        if (item) openPluginDetail(item);
      };
      card.addEventListener('click', open);
      card.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(); }
      });
    });
    if (keepSearchFocus) {
      const input = document.getElementById('plugin-search');
      input?.focus();
      input?.setSelectionRange(search.length, search.length);
    }
  }

  function detailMeta(item) {
    return [
      sectionLabel(item),
      item.type === 'tool' ? '工具' : '技能',
      item.source || '',
      item.stars ? `${fmtNumber(item.stars)} stars` : ''
    ].filter(Boolean);
  }

  function openPluginDetail(item) {
    const enabled = state.plugins?.enabled?.[item.id] !== false;
    const status = statusOf(item);
    const skillStatus = item.type === 'skill' ? state.plugins?.skillStatus?.[item.id] : null;
    const index = Math.max(0, (state.plugins.catalog || []).findIndex((entry) => entry.id === item.id));
    const tone = TONES[index % TONES.length];
    const actions = [{ label: '关闭', variant: 'outline' }];

    if (item.kind === 'mcp' && item.serverId) {
      actions.push({
        label: '测试连接',
        variant: 'outline',
        onClick: async () => {
          const data = await api(`/api/plugins/mcp/${encodeURIComponent(item.serverId)}/test`, { method: 'POST', body: {} });
          if (data.ok) {
            toast(`连接成功 · ${data.tools.length} 个工具`, { type: 'success' });
            const fresh = await api('/api/plugins');
            state.plugins = fresh;
            renderPanel();
          } else {
            toast(data.error || '连接失败', { type: 'error' });
          }
          return false;
        }
      });
      actions.push({
        label: '删除',
        variant: 'outline',
        onClick: async () => {
          const ok = await confirmDialog({ title: `删除「${item.name}」`, message: '只删除这个外部工具服务，不影响已有对话。', confirmLabel: '删除', danger: true });
          if (!ok) return false;
          const data = await api(`/api/plugins/mcp/${encodeURIComponent(item.serverId)}`, { method: 'DELETE' });
          state.plugins = data.plugins;
          state.draft.pluginIds = null;
          renderPanel();
          toast('已删除', { type: 'success' });
          return false;
        }
      });
    } else if (item.kind === 'mcp') {
      actions.push({
        label: (item.auth || []).length ? '添加并配置' : '添加',
        variant: 'primary',
        onClick: () => { openMcpPreset(item); return false; }
      });
    } else if ((item.auth || []).length) {
      actions.push({
        label: state.plugins?.configured?.[item.id] === false ? '配置密钥' : '重新配置',
        variant: state.plugins?.configured?.[item.id] === false ? 'primary' : 'outline',
        onClick: () => { openConfig(item); return false; }
      });
    }

    if (item.type === 'skill' && item.github) {
      actions.push({
        label: skillStatus?.installed ? '更新本地技能' : '下载到本地',
        variant: skillStatus?.installed ? 'outline' : 'primary',
        onClick: async () => {
          try {
            const data = await api(`/api/plugins/skills/${encodeURIComponent(item.id)}/install`, {
              method: 'POST',
              body: { force: true }
            });
            state.plugins = data.plugins;
            renderPanel();
            toast(`技能已保存到本地 · ${data.status?.files || 0} 个文件`, { type: 'success' });
          } catch (err) {
            toast(err.message || '技能下载失败', { type: 'error' });
            return false;
          }
          return true;
        }
      });
      if (skillStatus?.installed) {
        actions.push({
          label: '删除本地副本',
          variant: 'outline',
          onClick: async () => {
            const ok = await confirmDialog({
              title: `删除「${item.name}」的本地副本`,
              message: '只删除 data/skills 下的完整技能文件，不删除技能条目；需要时可在插件页重新下载，或运行 npm run skills:install。',
              confirmLabel: '删除',
              danger: true
            });
            if (!ok) return false;
            const data = await api(`/api/plugins/skills/${encodeURIComponent(item.id)}/install`, { method: 'DELETE' });
            state.plugins = data.plugins;
            renderPanel();
            toast('本地技能副本已删除', { type: 'success' });
            return true;
          }
        });
      }
    }

    actions.push({
      label: enabled ? '停用' : '启用',
      variant: 'outline',
      onClick: async () => {
        const data = await api(`/api/plugins/${encodeURIComponent(item.id)}/toggle`, { method: 'PUT', body: { enabled: !enabled } });
        state.plugins = data.plugins;
        state.draft.pluginIds = null;
        renderPanel();
        toast(enabled ? '已停用' : '已启用', { type: 'success' });
        return false;
      }
    });

    if (item.type === 'skill' && item.source === '自定义') {
      actions.push({
        label: '删除技能',
        variant: 'outline',
        onClick: async () => {
          const ok = await confirmDialog({ title: `删除「${item.name}」`, message: '将同时从所有对话的能力列表中移除。', confirmLabel: '删除', danger: true });
          if (!ok) return false;
          const data = await api(`/api/plugins/skills/${encodeURIComponent(item.id)}`, { method: 'DELETE' });
          state.plugins = data.plugins;
          state.draft.pluginIds = null;
          renderPanel();
          toast('技能已删除', { type: 'success' });
          return false;
        }
      });
    }

    const requiredFields = (item.auth || []).filter((field) => !field.optional);
    const optionalFields = (item.auth || []).filter((field) => field.optional);
    const authRows = (item.auth || []).length
      ? `<div class="plugin-config-block">
          <div class="plugin-config-title">${icon('key', 15)}${requiredFields.length ? '需要配置' : '可选参数'}</div>
          ${requiredFields.length ? `<div class="plugin-auth-list">${requiredFields.map((field) => `<span>${esc(field.label)}</span>`).join('')}</div>` : `<p class="plugin-hint-text">没有必填参数，可直接使用；以下为可选项。</p>`}
          ${optionalFields.length ? `<div class="plugin-auth-list plugin-auth-optional">${optionalFields.map((field) => `<span>${esc(field.label)} · 可选</span>`).join('')}</div>` : ''}
          ${item.docsUrl ? `<a class="plugin-doc-link" href="${esc(item.docsUrl)}" target="_blank" rel="noreferrer">获取方式 ${icon('external', 13)}</a>` : ''}
        </div>`
      : '';

    const mcpBlock = item.kind === 'mcp'
      ? `<pre class="mcp-cmd-block">${esc(item.command || '')} ${esc((item.args || []).join(' '))}</pre>`
      : '';

    const skillBlock = item.type === 'skill' && item.prompt
      ? `<details class="plugin-prompt"><summary>查看内置速览（GitHub 下载失败时使用）</summary><pre>${esc(item.prompt)}</pre></details>`
      : '';

    const skillGithubBlock = item.type === 'skill' && item.github
      ? `<div class="plugin-config-block">
          <div class="plugin-config-title">${icon('download', 15)} 本地完整技能</div>
          <p class="plugin-hint-text">${skillStatus?.installed
            ? `已保存 ${skillStatus.files || 0} 个文件${skillStatus.version ? ` · v${esc(skillStatus.version)}` : ''}，位置 <code>data/skills/${esc(skillStatus.folder || item.id)}</code>；AI 通过 use_skill 直接读取本地文件。`
            : '本地尚未安装。AI 只会读取本地技能目录；请先点下方「下载到本地」，或运行 <code>npm run skills:install</code>。'}</p>
          <code>${esc(item.github.repo)}${item.github.path ? ` / ${esc(item.github.path)}` : ''}</code>
        </div>`
      : '';

    openModal({
      title: item.name,
      wide: item.type === 'skill',
      body: `<div class="plugin-detail">
        <div class="plugin-icon large tone-${tone}">${brandLogo(item, 26)}</div>
        <p class="plugin-detail-desc">${esc(item.description || '')}</p>
        <div class="plugin-detail-meta">
          ${detailMeta(item).map((label) => `<span>${esc(label)}</span>`).join('')}
          <span class="plugin-status ${status.cls}">${status.label}</span>
        </div>
        ${item.repo ? `<a class="plugin-doc-link" href="${esc(item.repo)}" target="_blank" rel="noreferrer">查看 GitHub 来源 ${icon('external', 13)}</a>` : ''}
        ${item.kind === 'core' ? '<p class="plugin-hint-text">这是核心工具，已直接提供给 AI，可直接调用，不需要搜索。</p>' : ''}
        ${authRows}
        ${skillGithubBlock}
        ${mcpBlock}
        ${skillBlock}
      </div>`,
      actions
    });
  }

  function openConfig(item) {
    const fields = item.auth || [];
    if (!fields.length) { toast('这个工具不需要任何配置', { type: 'default' }); return; }
    const required = fields.filter((field) => !field.optional);
    const optional = fields.filter((field) => field.optional);
    const gateway = required.filter((field) => field.key === 'baseUrl' || field.gateway);
    const basic = required.filter((field) => !gateway.includes(field));
    const configured = state.plugins?.configured?.[item.id] !== false;
    const fieldHtml = (field) => `<label class="field field-full">
      <span class="field-label">${esc(field.label)}${field.optional ? ' <span class="field-optional">可选</span>' : ''}</span>
      <input class="input ${field.secret ? 'input-code' : ''}" data-auth-key="${esc(field.key)}" type="${field.secret ? 'password' : 'text'}" autocomplete="off" placeholder="${esc(field.placeholder || (configured ? '已保存，留空保持不变' : '请输入'))}" />
      ${field.help ? `<span class="field-hint">${esc(field.help)}</span>` : ''}
    </label>`;
    const sectionTitle = (label, hint = '') => `<div class="plugin-config-group field-full"><span>${esc(label)}</span>${hint ? `<em>${esc(hint)}</em>` : ''}</div>`;
    openModal({
      title: `配置 ${item.name}`,
      wide: true,
      body: `<div class="form-grid">
        ${basic.length ? sectionTitle('必填配置') : ''}
        ${basic.map(fieldHtml).join('')}
        ${gateway.length ? sectionTitle('网关', '仅自建或代理服务需要填写') : ''}
        ${gateway.map(fieldHtml).join('')}
        ${optional.length ? sectionTitle('可选参数', '不填写也能使用该工具') : ''}
        ${optional.map(fieldHtml).join('')}
        ${!required.length ? '<p class="plugin-hint-text field-full">这个工具没有必填参数，直接保存即可开启。</p>' : ''}
        <p class="plugin-hint-text field-full">配置只保存在本机 data/plugins.json，不会上传。${item.docsUrl ? `获取方式见 <a href="${esc(item.docsUrl)}" target="_blank" rel="noreferrer">官方文档</a>。` : ''}</p>
      </div>`,
      actions: [
        { label: '取消', variant: 'outline' },
        ...(configured ? [{
          label: '清除配置',
          variant: 'outline',
          onClick: async () => {
            const data = await api(`/api/plugins/${encodeURIComponent(item.id)}/config`, { method: 'DELETE' });
            state.plugins = data.plugins;
            renderPanel();
            toast('配置已清除', { type: 'success' });
          }
        }] : []),
        {
          label: '保存',
          variant: 'primary',
          onClick: async (overlay) => {
            const values = {};
            overlay.querySelectorAll('[data-auth-key]').forEach((input) => {
              if (input.value.trim()) values[input.dataset.authKey] = input.value.trim();
            });
            const missing = required.filter((field) => !values[field.key]);
            if (missing.length && !configured) {
              toast(`请填写：${missing.map((field) => field.label).join('、')}`, { type: 'error' });
              return false;
            }
            if (!Object.keys(values).length) {
              if (!required.length) {
                const data = await api(`/api/plugins/${encodeURIComponent(item.id)}/toggle`, { method: 'PUT', body: { enabled: true } });
                state.plugins = data.plugins;
                state.draft.pluginIds = null;
                renderPanel();
                toast('该工具无需必填配置，已开启', { type: 'success' });
                return;
              }
              if (configured) { toast('没有新的配置需要保存', { type: 'default' }); return false; }
              toast('请至少填写一项必填配置', { type: 'error' });
              return false;
            }
            const data = await api(`/api/plugins/${encodeURIComponent(item.id)}/config`, { method: 'PUT', body: { values } });
            state.plugins = data.plugins;
            if (data.plugins?.enabled?.[item.id] === false) {
              const toggled = await api(`/api/plugins/${encodeURIComponent(item.id)}/toggle`, { method: 'PUT', body: { enabled: true } });
              state.plugins = toggled.plugins;
            }
            state.draft.pluginIds = null;
            renderPanel();
            toast(required.length ? '配置已保存' : '可选参数已保存，工具已开启', { type: 'success' });
          }
        }
      ]
    });
  }

  function openMcpPreset(item) {
    const fields = item.auth || [];
    if (!fields.length) {
      installMcpPreset(item, {});
      return;
    }
    openModal({
      title: `添加 ${item.name}`,
      wide: true,
      body: `<div class="form-grid">
        <p class="plugin-hint-text field-full">这是一个外部工具服务。填写配置后会在本机启动对应命令，启动前请确认来源可信。</p>
        ${fields.map((field) => `<label class="field ${field.secret ? '' : 'field-full'}">
          <span class="field-label">${esc(field.label)}</span>
          <input class="input input-code" data-auth-key="${esc(field.key)}" type="${field.secret ? 'password' : 'text'}" autocomplete="off" placeholder="${esc(field.placeholder || '')}" />
          ${field.help ? `<span class="field-hint">${esc(field.help)}</span>` : ''}
        </label>`).join('')}
        <pre class="mcp-cmd-block field-full">${esc(item.mcp?.command || '')} ${esc((item.mcp?.args || []).join(' '))}</pre>
      </div>`,
      actions: [
        { label: '取消', variant: 'outline' },
        {
          label: '添加',
          variant: 'primary',
          onClick: async (overlay) => {
            const values = {};
            overlay.querySelectorAll('[data-auth-key]').forEach((input) => {
              if (input.value.trim()) values[input.dataset.authKey] = input.value.trim();
            });
            await installMcpPreset(item, values, true);
          }
        }
      ]
    });
  }

  async function installMcpPreset(item, values, keepOpen = false) {
    try {
      const data = await api('/api/plugins/mcp/install', { method: 'POST', body: { presetId: item.id, values } });
      state.plugins = data.plugins;
      state.draft.pluginIds = null;
      renderPanel();
      toast(`${item.name} 已添加`, { type: 'success' });
      return true;
    } catch (err) {
      toast(err.message, { type: 'error' });
      return keepOpen ? false : undefined;
    }
  }

  function openImportSkill() {
    const skillSections = sections.skills || [];
    openModal({
      title: '导入技能',
      wide: true,
      body: `<div class="form-grid">
        <label class="field"><span class="field-label">名称</span><input class="input" id="skill-name" placeholder="技能名称" /></label>
        <label class="field"><span class="field-label">板块</span><select class="input select" id="skill-section">${skillSections.map((section) => `<option value="${esc(section.id)}">${esc(section.name)}</option>`).join('')}</select></label>
        <label class="field field-full"><span class="field-label">描述</span><input class="input" id="skill-desc" placeholder="一句话说明" /></label>
        <label class="field field-full"><span class="field-label">提示词</span><textarea class="input" id="skill-prompt" rows="7" placeholder="步骤、约束与输出结构"></textarea></label>
      </div>`,
      actions: [
        { label: '取消', variant: 'outline' },
        {
          label: '保存',
          variant: 'primary',
          onClick: async (overlay) => {
            const name = overlay.querySelector('#skill-name').value.trim();
            const section = overlay.querySelector('#skill-section').value;
            const description = overlay.querySelector('#skill-desc').value.trim();
            const promptText = overlay.querySelector('#skill-prompt').value.trim();
            if (!name || !promptText) { toast('名称与提示词不能为空', { type: 'error' }); return false; }
            const data = await api('/api/plugins/skills', { method: 'POST', body: { name, section, description, prompt: promptText } });
            state.plugins = data.plugins;
            state.draft.pluginIds = null;
            tab = 'skill';
            document.querySelectorAll('.plugins-page [data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === 'skill'));
            renderPanel();
            toast('技能已导入', { type: 'success' });
          }
        }
      ]
    });
  }

  function openAddCustomTool() {
    const toolSections = sections.tools || [];
    openModal({
      title: '添加自定义工具',
      wide: true,
      body: `<div class="form-grid">
        <p class="plugin-hint-text field-full">兼容 MCP 协议的本地命令会作为工具接入；添加前请确认命令来源可信。它和内置工具一样由 AI 搜索后调用。</p>
        <label class="field"><span class="field-label">名称</span><input class="input" id="mcp-name" placeholder="文件系统 / 数据库 / 自定义服务" /></label>
        <label class="field"><span class="field-label">板块</span><select class="input select" id="mcp-section">${toolSections.map((section) => `<option value="${esc(section.id)}">${esc(section.name)}</option>`).join('')}</select></label>
        <label class="field"><span class="field-label">启动命令</span><input class="input input-code" id="mcp-command" placeholder="npx" /></label>
        <label class="field"><span class="field-label">参数</span><input class="input input-code" id="mcp-args" placeholder="-y @modelcontextprotocol/server-filesystem D:\\docs" /></label>
        <label class="field field-full"><span class="field-label">环境变量</span><textarea class="input input-code" id="mcp-env" rows="3" placeholder="KEY=VALUE"></textarea></label>
        <label class="field field-full"><span class="field-label">工作目录</span><input class="input input-code" id="mcp-cwd" placeholder="可选" /></label>
      </div>`,
      actions: [
        { label: '取消', variant: 'outline' },
        {
          label: '保存',
          variant: 'primary',
          onClick: async (overlay) => {
            const name = overlay.querySelector('#mcp-name').value.trim();
            const section = overlay.querySelector('#mcp-section').value;
            const command = overlay.querySelector('#mcp-command').value.trim();
            const args = overlay.querySelector('#mcp-args').value.trim();
            const envText = overlay.querySelector('#mcp-env').value.trim();
            const cwd = overlay.querySelector('#mcp-cwd').value.trim();
            if (!command) { toast('命令不能为空', { type: 'error' }); return false; }
            const env = {};
            for (const line of envText.split('\n')) {
              const idx = line.indexOf('=');
              if (idx > 0) env[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
            }
            const data = await api('/api/plugins/mcp', {
              method: 'POST',
              body: { name: name || command, command, args, env, cwd, section }
            });
            state.plugins = data.plugins;
            state.draft.pluginIds = null;
            tab = 'tool';
            document.querySelectorAll('.plugins-page [data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === 'tool'));
            renderPanel();
            toast('自定义工具已添加', { type: 'success' });
          }
        }
      ],
      onMount: (overlay) => overlay.querySelector('#mcp-name')?.focus()
    });
  }

  renderPanel();
  const focusId = ctx.query.get('focus');
  if (focusId) {
    const item = (state.plugins?.catalog || []).find((entry) => entry.id === focusId);
    if (item) {
      tab = item.type === 'skill' ? 'skill' : 'tool';
      document.querySelectorAll('.plugins-page [data-tab]').forEach((btn) => btn.classList.toggle('active', btn.dataset.tab === tab));
      renderPanel();
      openPluginDetail(item);
    }
  }
  return () => closeModal();
}

/* ==========================================================================
   Workbench
   ========================================================================== */

export async function mountWorkbench(ctx) {
  setPageTopbar(ctx, '工作台');
  let presets = state.workbench?.presets || state.plugins?.presets || [];
  let custom = state.workbench?.custom || [];
  try {
    const data = await api('/api/workbench');
    presets = data.presets || presets;
    custom = data.custom || [];
    state.workbench = data;
  } catch { /* keep cached */ }

  ctx.view.innerHTML = `<div class="page">
    <div class="page-head">
      <h1 class="page-title">工作台</h1>
      <div class="page-actions"><button class="btn btn-outline" id="new-bench">${icon('plus', 15)}新建组合</button></div>
    </div>
    <section class="section">
      <div class="section-head"><div><h2 class="section-title">内置组合</h2></div></div>
      <div class="bench-grid" id="preset-grid">${presets.map((preset) => benchCard(preset)).join('')}</div>
    </section>
    <section class="section">
      <div class="section-head"><div><h2 class="section-title">我的组合</h2></div><span class="badge badge-outline" id="custom-count">${custom.length}</span></div>
      <div class="bench-grid" id="custom-grid">${custom.length ? custom.map((preset) => benchCard(preset, true)).join('') : emptyState({ iconName: 'grid', title: '还没有自定义组合', action: '<button class="btn btn-outline" data-empty-bench>新建组合</button>' })}</div>
    </section>
  </div>`;

  document.getElementById('new-bench')?.addEventListener('click', openNewBench);
  document.querySelector('[data-empty-bench]')?.addEventListener('click', openNewBench);
  bindUseButtons();

  function benchCard(preset, isCustom = false) {
    const names = (preset.pluginIds || []).map((id) => pluginName(id)).filter(Boolean);
    return `<article class="bench-card" data-preset="${esc(preset.id)}">
      <div class="bench-card-top">
        <div class="bench-icon">${icon(preset.icon || 'grid', 20)}</div>
        <div class="row-8">${badge(preset.label || '组合', 'outline')}${isCustom ? `<button class="icon-btn small" data-bench-del="${esc(preset.id)}" title="删除" aria-label="删除">${icon('trash', 14)}</button>` : ''}</div>
      </div>
      <div>
        <div class="bench-name">${esc(preset.name)}</div>
        <div class="bench-desc">${esc(preset.description || '')}</div>
      </div>
      <div class="bench-plugins">${names.slice(0, 6).map((name) => `<span class="tag">${esc(name)}</span>`).join('')}${names.length > 6 ? `<span class="tag">+${names.length - 6}</span>` : ''}</div>
      <div class="bench-foot">
        <span class="mini">${names.length} 项能力</span>
        <button class="bench-btn" data-bench-use="${esc(preset.id)}">使用 ${icon('arrow-right', 13)}</button>
      </div>
    </article>`;
  }

  function pluginName(id) {
    return state.plugins?.catalog?.find((item) => item.id === id)?.name
      || (id.startsWith('mcp:') ? state.plugins?.mcpServers?.find((s) => s.id === id.slice(4))?.name : '')
      || id;
  }

  function bindUseButtons() {
    ctx.view.querySelectorAll('[data-bench-use]').forEach((btn) => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', async () => {
        const preset = [...presets, ...custom].find((p) => p.id === btn.dataset.benchUse);
        if (!preset) return;
        btn.disabled = true;
        btn.textContent = '正在装载';
        try {
          const provider = state.settings.providers.find((p) => p.id === state.settings.activeProviderId) || state.settings.providers[0];
          const { conversation } = await api('/api/conversations', {
            method: 'POST',
            body: {
              title: preset.name,
              providerId: provider?.id,
              model: provider?.model,
              pluginIds: preset.pluginIds
            }
          });
          ctx.refreshHistory();
          ctx.navigate(`#/chat/${conversation.id}`);
        } catch (err) {
          toast(err.message, { type: 'error' });
          btn.disabled = false;
          btn.innerHTML = `使用 ${icon('arrow-right', 13)}`;
        }
      });
    });
    ctx.view.querySelectorAll('[data-bench-del]').forEach((btn) => btn.addEventListener('click', async () => {
      const item = custom.find((c) => c.id === btn.dataset.benchDel);
      if (!item) return;
      const ok = await confirmDialog({ title: `删除「${item.name}」`, message: '只删除组合，不影响已有对话。', confirmLabel: '删除', danger: true });
      if (!ok) return;
      try {
        const data = await api(`/api/workbench/${item.id}`, { method: 'DELETE' });
        custom = data.custom;
        state.workbench = { ...(state.workbench || {}), ...data };
        document.getElementById('custom-grid').innerHTML = custom.length ? custom.map((p) => benchCard(p, true)).join('') : emptyState({ iconName: 'grid', title: '还没有自定义组合', action: '<button class="btn btn-outline" data-empty-bench>新建组合</button>' });
        document.getElementById('custom-count').textContent = String(custom.length);
        bindUseButtons();
        document.querySelector('[data-empty-bench]')?.addEventListener('click', openNewBench);
      } catch (err) { toast(err.message, { type: 'error' }); }
    }));
  }

  function openNewBench() {
    const selected = new Set(['web-search', 'files']);
    const toolSections = state.plugins?.sections?.tools || [];
    const skillSections = state.plugins?.sections?.skills || [];
    const catalog = state.plugins?.catalog || [];
    const sectionPicker = (section, type) => {
      const items = catalog.filter((item) => item.type === type && item.section === section.id);
      if (!items.length) return '';
      return `<div class="picker-section-label">${esc(section.name)}</div>
        ${items.map((item) => `<label class="picker-item"><input type="checkbox" value="${esc(item.id)}" ${selected.has(item.id) ? 'checked' : ''} /><span>${esc(item.name)}</span></label>`).join('')}`;
    };
    const picker = `<div class="plugin-picker" id="bench-picker">
      <div class="picker-section-label picker-section-title">工具</div>
      ${toolSections.map((section) => sectionPicker(section, 'tool')).join('')}
      <div class="picker-section-label picker-section-title">技能</div>
      ${skillSections.map((section) => sectionPicker(section, 'skill')).join('')}
    </div>`;

    openModal({
      title: '新建组合',
      wide: true,
      body: `<div class="form-grid">
        <label class="field"><span class="field-label">名称</span><input class="input" id="bench-name" placeholder="组合名称" /></label>
        <label class="field"><span class="field-label">标签</span><input class="input" id="bench-label" placeholder="研究 / 写作 / 代码" /></label>
        <label class="field field-full"><span class="field-label">描述</span><input class="input" id="bench-desc" placeholder="适合什么任务" /></label>
        <div class="field field-full"><span class="field-label">能力</span>${picker}</div>
      </div>`,
      actions: [
        { label: '取消', variant: 'outline' },
        {
          label: '保存',
          variant: 'primary',
          onClick: async (overlay) => {
            const name = overlay.querySelector('#bench-name').value.trim();
            const label = overlay.querySelector('#bench-label').value.trim() || '自定义';
            const description = overlay.querySelector('#bench-desc').value.trim();
            const pluginIds = [...overlay.querySelectorAll('#bench-picker input:checked')].map((input) => input.value);
            if (!name) { toast('请填写名称', { type: 'error' }); return false; }
            if (!pluginIds.length) { toast('至少选择一项能力', { type: 'error' }); return false; }
            const data = await api('/api/workbench', { method: 'POST', body: { name, label, description, pluginIds } });
            custom = data.custom;
            state.workbench = { ...(state.workbench || {}), ...data };
            document.getElementById('custom-count').textContent = String(custom.length);
            document.getElementById('custom-grid').innerHTML = custom.map((p) => benchCard(p, true)).join('');
            bindUseButtons();
            toast('工作台已保存', { type: 'success' });
          }
        }
      ]
    });
  }

  return () => {};
}
