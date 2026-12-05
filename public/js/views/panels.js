import { api } from '../api.js';
import { icon } from '../icons.js';
import { state } from '../state.js';
import {
  esc, toast, fmtNumber, fmtDate, relativeTime, openModal, confirmDialog, promptDialog,
  hero, emptyState, badge, modelSelectHtml, scheduleText, loadingLine
} from '../ui.js';

/* ==========================================================================
   CutiAI
   ========================================================================== */

export async function mountCutiAI(ctx) {
  ctx.setTopbar({ left: crumbs('CutiAI') });
  let usage = state.bootstrap?.usage || {};
  let stats = state.bootstrap?.stats || {};
  let cutiai = state.cutiai || { systemPrompt: '', memories: [] };
  try {
    const [usageData, cutiaiData] = await Promise.all([api('/api/usage'), api('/api/cutiai')]);
    usage = usageData;
    cutiai = cutiaiData.cutiai;
    stats = cutiaiData.stats;
    state.cutiai = cutiai;
    if (state.bootstrap) state.bootstrap.usage = usageData;
  } catch { /* keep cached values */ }

  ctx.view.innerHTML = `<div class="page">
    ${hero({
      label: 'Global context',
      title: 'CutiAI',
      description: '一份全局指令、一组长期记忆、一份真实用量。它们对所有对话生效，但始终保存在本机。',
      extra: `<div class="panel-hero-extra">${badge('跨对话', 'outline')}${badge('本地保存', 'outline')}${badge('自动注入', 'mint')}</div>`
    })}

    <div class="stats-band">
      <div class="stat-cell"><div class="stat-value">${fmtNumber(usage.today)}</div><div class="stat-label">今日 Tokens</div><div class="stat-sub">${fmtNumber(usage.todayRequests)} 次请求</div></div>
      <div class="stat-cell"><div class="stat-value">${fmtNumber(usage.week)}</div><div class="stat-label">近 7 天 Tokens</div></div>
      <div class="stat-cell"><div class="stat-value">${fmtNumber(usage.totalRequests)}</div><div class="stat-label">累计请求</div><div class="stat-sub">${fmtNumber(usage.total)} tokens</div></div>
      <div class="stat-cell"><div class="stat-value">${fmtNumber(stats.conversations)}</div><div class="stat-label">对话工作区</div></div>
    </div>

    <div class="section">
      <div class="cutiai-grid">
        <div>
          <div class="section-head"><div><h2 class="section-title">全局提示词</h2><p class="section-desc">每次对话都会注入这段指令。写清你的身份、偏好与禁区，不要写具体任务。</p></div></div>
          <textarea class="input prompt-editor" id="global-prompt" placeholder="例如：我是产品经理。回答先给结论，再给证据；不要使用营销腔；引用必须附原始链接。">${esc(cutiai.systemPrompt || '')}</textarea>
          <div class="form-actions mt-16"><button class="btn" id="save-prompt">保存全局提示词</button><span class="mini" id="prompt-status">${cutiai.systemPrompt ? '已配置' : '尚未配置'}</span></div>
        </div>
        <div>
          <div class="section-head"><div><h2 class="section-title">跨对话记忆</h2><p class="section-desc">只保存长期有效的事实与偏好。每次对话都会按相关性读取。</p></div><span class="badge badge-outline" id="memory-count">${cutiai.memories.length}</span></div>
          <div class="stack-8" id="memory-list">${renderMemories(cutiai.memories)}</div>
          <div class="mt-16">
            <label class="field"><span class="field-label">新增记忆</span>
              <textarea class="input" id="memory-text" rows="2" placeholder="例如：我长期关注本地优先的 AI 工具，回答时优先考虑可离线运行的方案。"></textarea>
            </label>
            <div class="form-actions mt-8"><button class="btn btn-outline" id="add-memory">加入记忆</button></div>
          </div>
        </div>
      </div>
    </div>

    <div class="section">
      <div class="section-head"><div><h2 class="section-title">用量统计</h2><p class="section-desc">按提供商与模型统计 tokens。部分 API 不返回 usage 时，会按字符数估算。</p></div></div>
      <div class="chart-panel">
        <div class="chart-head"><span class="label">最近 14 天</span><span class="mini">今日 ${fmtNumber(usage.today)} tokens</span></div>
        ${renderChart(usage.byDay || [])}
      </div>
      ${renderUsageTable(usage.byModel || [])}
    </div>
  </div>`;

  /* prompt */
  const promptEl = document.getElementById('global-prompt');
  document.getElementById('save-prompt')?.addEventListener('click', async () => {
    const btn = document.getElementById('save-prompt');
    btn.disabled = true;
    try {
      const data = await api('/api/cutiai', { method: 'PUT', body: { systemPrompt: promptEl.value } });
      state.cutiai = data.cutiai;
      document.getElementById('prompt-status').textContent = promptEl.value.trim() ? '已配置' : '尚未配置';
      toast('全局提示词已保存', { type: 'success' });
    } catch (err) {
      toast(err.message, { type: 'error' });
    } finally {
      btn.disabled = false;
    }
  });

  document.getElementById('prompt-status')?.addEventListener('click', () => {});

  /* memories */
  document.getElementById('add-memory')?.addEventListener('click', async () => {
    const input = document.getElementById('memory-text');
    const text = input.value.trim();
    if (!text) { toast('先写一条记忆', { type: 'default' }); return; }
    try {
      const data = await api('/api/cutiai/memories', { method: 'POST', body: { text } });
      state.cutiai = data.cutiai;
      input.value = '';
      document.getElementById('memory-list').innerHTML = renderMemories(state.cutiai.memories);
      document.getElementById('memory-count').textContent = String(state.cutiai.memories.length);
      bindMemoryDelete();
      toast('已加入长期记忆', { type: 'success' });
    } catch (err) {
      toast(err.message, { type: 'error' });
    }
  });

  function bindMemoryDelete() {
    document.querySelectorAll('[data-memory-del]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ok = await confirmDialog({ title: '删除记忆', message: '这条记忆将不再注入后续对话。', confirmLabel: '删除', danger: true });
        if (!ok) return;
        try {
          const data = await api(`/api/cutiai/memories/${btn.dataset.memoryDel}`, { method: 'DELETE' });
          state.cutiai = data.cutiai;
          document.getElementById('memory-list').innerHTML = renderMemories(state.cutiai.memories);
          document.getElementById('memory-count').textContent = String(state.cutiai.memories.length);
          bindMemoryDelete();
          toast('记忆已删除', { type: 'success' });
        } catch (err) {
          toast(err.message, { type: 'error' });
        }
      });
    });
  }
  bindMemoryDelete();
  return () => {};
}

function renderMemories(memories) {
  if (!memories?.length) {
    return emptyState({ iconName: 'sparkles', title: '还没有长期记忆', text: '把「我是谁、我偏好什么、不要做什么」保存下来，Cuti 会在之后的对话里继续记得。' });
  }
  return memories.map((memory) => `<div class="memory-item">
    <div class="memory-text">${esc(memory.text)}<div class="memory-meta">${esc(relativeTime(memory.createdAt))} · ${esc(memory.source || 'manual')}</div></div>
    <button class="icon-btn" data-memory-del="${esc(memory.id)}" title="删除记忆" aria-label="删除记忆">${icon('trash', 15)}</button>
  </div>`).join('');
}

function renderChart(byDay) {
  const max = Math.max(1, ...byDay.map((d) => d.tokens || 0));
  const today = new Date().toISOString().slice(0, 10);
  return `<div class="chart-bars">${byDay.map((day) => {
    const height = Math.max(2, Math.round(((day.tokens || 0) / max) * 140));
    const isToday = day.day === today;
    return `<div class="chart-col ${isToday ? 'today' : ''}" title="${esc(day.day)} · ${fmtNumber(day.tokens)} tokens">
      <span class="bar-value">${day.tokens ? fmtNumber(day.tokens) : ''}</span>
      <i style="height:${height}px"></i>
    </div>`;
  }).join('')}</div>
  <div class="chart-labels">${byDay.map((day) => `<span>${esc(day.day.slice(5))}</span>`).join('')}</div>`;
}

function renderUsageTable(byModel) {
  if (!byModel.length) {
    return `<div class="mt-24">${emptyState({ iconName: 'chart', title: '还没有用量', text: '完成一次对话后，这里会按模型展示用量。' })}</div>`;
  }
  return `<table class="table mt-24">
    <thead><tr><th>提供商 · 模型</th><th class="num">Tokens</th><th class="num">请求</th></tr></thead>
    <tbody>${byModel.map((row) => `<tr><td>${esc(row.name)}</td><td class="num">${fmtNumber(row.tokens)}</td><td class="num">${fmtNumber(row.requests)}</td></tr>`).join('')}</tbody>
  </table>`;
}

/* ==========================================================================
   Tasks
   ========================================================================== */

export async function mountTasks(ctx) {
  ctx.setTopbar({ left: crumbs('任务中心') });
  let tasks = [];
  let notifications = state.notifications || [];
  let formOpen = false;
  let refreshTimer = null;

  ctx.view.innerHTML = `<div class="page">
    ${hero({
      label: 'Scheduled work',
      title: '任务中心',
      description: '让 Cuti 在指定时间执行一件事，并把结果放进通知与独立工作区。打开网页时也会推送今日概览。',
      actions: `<button class="btn" id="new-task">${icon('plus', 16)}新建任务</button>`
    })}
    <div id="task-form-root"></div>
    <div class="two-col">
      <section>
        <div class="section-head"><div><h2 class="section-title">任务</h2><p class="section-desc">定时任务会在本地服务运行时执行；关闭网页不影响调度。</p></div><span class="badge badge-outline" id="task-count">0</span></div>
        <div class="task-list" id="task-list">${loadingLine('载入任务')}</div>
      </section>
      <aside>
        <div class="section-head"><div><h2 class="section-title">推送</h2><p class="section-desc">任务结果与每日概览。</p></div><button class="btn btn-ghost btn-sm" id="mark-all">全部已读</button></div>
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
        text: '每天早上的行业简报、每周的项目复盘，或者一个稍后提醒。',
        action: '<button class="btn btn-outline" data-empty-new>创建第一个任务</button>'
      });
      root.querySelector('[data-empty-new]')?.addEventListener('click', () => { formOpen = true; renderForm(); });
      return;
    }
    root.innerHTML = tasks.map((task) => `<div class="task-card">
      <span class="task-mark ${task.enabled ? 'on' : ''}" title="${task.enabled ? '已启用' : '已暂停'}"></span>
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
          <span>下次：${task.nextRun ? esc(fmtDate(task.nextRun)) : '—'}</span>
          <span>上次：${task.lastRun ? esc(relativeTime(task.lastRun)) : '从未'}</span>
        </div>
        ${task.lastResult ? `<div class="mini mt-8">上次结果：${esc(task.lastResult.slice(0, 120))}${task.lastResult.length > 120 ? '…' : ''}</div>` : ''}
        <div class="task-actions">
          <button class="btn btn-outline btn-sm" data-task-run="${esc(task.id)}">${icon('play', 12)}立即运行</button>
          <button class="btn btn-outline btn-sm" data-task-toggle="${esc(task.id)}">${task.enabled ? '暂停' : '启用'}</button>
          ${task.lastConversationId ? `<button class="btn btn-ghost btn-sm" data-task-open="${esc(task.lastConversationId)}">查看结果</button>` : ''}
          <button class="btn btn-ghost btn-sm" data-task-del="${esc(task.id)}">删除</button>
        </div>
      </div>
    </div>`).join('');

    root.querySelectorAll('[data-task-run]').forEach((btn) => btn.addEventListener('click', async () => {
      try {
        await api(`/api/tasks/${btn.dataset.taskRun}/run`, { method: 'POST' });
        toast('任务已加入执行队列，完成后会出现在通知里', { type: 'success' });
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
      const ok = await confirmDialog({ title: `删除任务「${task.title}」`, message: '任务计划会被删除，已经生成的结果仍保留。', confirmLabel: '删除', danger: true });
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
      <h3>新建定时任务</h3>
      <div class="form-grid">
        <label class="field"><span class="field-label">任务名称</span><input class="input" id="task-title" placeholder="例如：每日 AI 行业简报" /></label>
        <label class="field"><span class="field-label">执行模型</span>${modelSelectHtml('task-model', provider?.id, provider?.model)}</label>
        <label class="field field-full"><span class="field-label">任务指令</span><textarea class="input" id="task-prompt" rows="3" placeholder="具体、可执行。例如：检索过去 24 小时的 AI 产品新闻，筛出 5 条最重要的，写入今天的简报文件。"></textarea></label>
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
        <button class="btn" id="task-save">创建任务</button>
        <button class="btn btn-outline" id="task-cancel">取消</button>
        <span class="mini">任务会在后台调用当前配置的模型，消耗相应 tokens。</span>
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
      if (!title) { toast('请填写任务名称', { type: 'error' }); return; }
      if (!prompt) { toast('请填写任务指令', { type: 'error' }); return; }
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
        toast('定时任务已创建', { type: 'success' });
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
      root.innerHTML = `<div class="notification-item read"><span class="notification-dot"></span><div><div class="notification-title">暂无通知</div><div class="notification-body">任务执行完成后，结果会出现在这里。每日首次打开网页也会生成今日概览。</div></div></div>`;
      return;
    }
    root.innerHTML = notifications.slice(0, 8).map((note) => `<button class="notification-item ${note.read ? 'read' : ''}" data-note="${esc(note.id)}" data-conv="${esc(note.conversationId || '')}">
      <span class="notification-dot"></span>
      <span style="min-width:0;text-align:left">
        <span class="notification-title">${esc(note.title)}</span>
        <span class="notification-body">${esc(note.body || '')}</span>
        <span class="notification-time">${esc(relativeTime(note.createdAt))}${note.type ? ` · ${esc(note.type)}` : ''}</span>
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

export async function mountPlugins(ctx) {
  ctx.setTopbar({ left: crumbs('插件') });
  let tab = ctx.query.get('tab') === 'mcp' ? 'mcp' : 'all';
  let filter = 'all';
  let search = '';

  ctx.view.innerHTML = `<div class="page">
    ${hero({
      label: 'Capability library',
      title: '插件',
      description: '像搭积木一样给对话加能力。工具会真正执行；技能把方法论注入系统提示；MCP 连接本地或远程能力服务器。',
      actions: `<button class="btn btn-outline" id="import-skill">${icon('fileplus', 16)}导入技能</button>
        <button class="btn" id="add-mcp">${icon('plug', 16)}添加 MCP</button>`
    })}
    <div class="kimi-strip">
      <div class="kimi-copy">
        <div class="kimi-title">Kimi 插件兼容</div>
        <p>Kimi 常用插件形态已内置：搜索、读网页、文件、代码、学术、图片理解、PPT 与长文写作。部分能力以技能形式提供。</p>
      </div>
      <div class="kimi-chips" id="kimi-chips"></div>
    </div>
    <div class="tabs" role="tablist">
      <button class="tab ${tab !== 'mcp' ? 'active' : ''}" data-tab="all">插件与技能</button>
      <button class="tab ${tab === 'mcp' ? 'active' : ''}" data-tab="mcp">MCP 服务器 <span class="mini" id="mcp-tab-count">${state.plugins.mcpServers.length}</span></button>
    </div>
    <div id="plugins-panel"></div>
  </div>`;

  document.getElementById('kimi-chips').innerHTML = (state.plugins.catalog || [])
    .filter((item) => item.kimi)
    .slice(0, 10)
    .map((item) => badge(item.kimiName || item.name, 'outline'))
    .join('');

  document.querySelectorAll('[data-tab]').forEach((btn) => btn.addEventListener('click', () => {
    tab = btn.dataset.tab;
    document.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('active', b === btn));
    renderPanel();
  }));

  document.getElementById('import-skill')?.addEventListener('click', openImportSkill);
  document.getElementById('add-mcp')?.addEventListener('click', openAddMcp);

  function renderPanel() {
    const panel = document.getElementById('plugins-panel');
    const mcpCount = document.getElementById('mcp-tab-count');
    if (mcpCount) mcpCount.textContent = String(state.plugins.mcpServers.length);
    if (tab === 'mcp') {
      panel.innerHTML = renderMcpPanel();
      bindMcpPanel();
      return;
    }
    const catalog = state.plugins.catalog || [];
    const filtered = catalog.filter((item) => {
      if (filter === 'kimi' && !item.kimi) return false;
      if (filter === 'tool' && item.type !== 'tool') return false;
      if (filter === 'skill' && item.type !== 'skill') return false;
      if (search) {
        const haystack = `${item.name} ${item.description} ${item.category} ${(item.tags || []).join(' ')}`.toLowerCase();
        if (!haystack.includes(search.toLowerCase())) return false;
      }
      return true;
    });
    panel.innerHTML = `<div class="filter-bar">
      <div class="search-wrap">${icon('search', 15)}<input class="input" id="plugin-search" placeholder="搜索插件、技能或标签…" value="${esc(search)}" /></div>
      <button class="filter-chip ${filter === 'all' ? 'active' : ''}" data-filter="all">全部 <span class="mini">${catalog.length}</span></button>
      <button class="filter-chip ${filter === 'kimi' ? 'active' : ''}" data-filter="kimi">Kimi 兼容</button>
      <button class="filter-chip ${filter === 'tool' ? 'active' : ''}" data-filter="tool">工具</button>
      <button class="filter-chip ${filter === 'skill' ? 'active' : ''}" data-filter="skill">技能</button>
      <span class="filter-spacer"></span>
      <span class="mini">${filtered.length} 项</span>
    </div>
    <div class="plugin-grid" id="plugin-grid">${filtered.map(pluginCard).join('')}</div>
    ${filtered.length ? '' : emptyState({ iconName: 'search', title: '没有匹配的能力', text: '换个关键词，或导入一个自定义技能。' })}`;

    document.getElementById('plugin-search')?.addEventListener('input', (event) => {
      search = event.target.value;
      renderPanel();
      document.getElementById('plugin-search')?.focus();
    });
    document.querySelectorAll('[data-filter]').forEach((btn) => btn.addEventListener('click', () => {
      filter = btn.dataset.filter;
      renderPanel();
    }));
    panel.querySelectorAll('[data-plugin-toggle]').forEach((btn) => btn.addEventListener('click', () => togglePluginState(btn.dataset.pluginToggle, btn)));
    panel.querySelectorAll('[data-delete-skill]').forEach((btn) => btn.addEventListener('click', () => deleteCustomSkill(btn.dataset.deleteSkill)));
  }

  function pluginCard(item) {
    const enabled = Boolean(state.plugins.enabled[item.id]);
    return `<article class="plugin-card">
      <div class="plugin-top">
        <div class="plugin-icon">${icon(item.icon || 'square', 19)}</div>
        <div class="plugin-title-wrap">
          <div class="plugin-name">${esc(item.name)}</div>
          <div class="plugin-source">${esc(item.source || '内置')} · ${esc(item.category || (item.type === 'tool' ? '工具' : '技能'))}</div>
        </div>
        ${item.kimi ? badge('Kimi', 'yellow') : ''}
      </div>
      <div class="plugin-desc">${esc(item.description || '')}</div>
      <div class="plugin-tags">${(item.tags || []).slice(0, 3).map((tag) => `<span class="tag">${esc(tag)}</span>`).join('')}${item.type === 'tool' ? '<span class="tag">会执行</span>' : '<span class="tag">注入提示</span>'}</div>
      <div class="plugin-bottom">
        <span class="plugin-status">${enabled ? '已启用 · 新对话默认加载' : '未启用'}</span>
        <div class="row-8">
          ${item.source === '自定义' ? `<button class="icon-btn small" data-delete-skill="${esc(item.id)}" title="删除技能" aria-label="删除技能">${icon('trash', 14)}</button>` : ''}
          <button class="switch ${enabled ? 'on' : ''}" data-plugin-toggle="${esc(item.id)}" role="switch" aria-checked="${enabled}" aria-label="${esc(item.name)}"></button>
        </div>
      </div>
    </article>`;
  }

  async function togglePluginState(id, btn) {
    const next = !state.plugins.enabled[id];
    btn.disabled = true;
    try {
      const data = await api(`/api/plugins/${encodeURIComponent(id)}/toggle`, { method: 'PUT', body: { enabled: next } });
      state.plugins = data.plugins;
      state.draft.pluginIds = null;
      const card = btn.closest('.plugin-card');
      btn.classList.toggle('on', next);
      btn.setAttribute('aria-checked', String(next));
      const status = card?.querySelector('.plugin-status');
      if (status) status.textContent = next ? '已启用 · 新对话默认加载' : '未启用';
    } catch (err) {
      toast(err.message, { type: 'error' });
    } finally {
      btn.disabled = false;
    }
  }

  async function deleteCustomSkill(id) {
    const skill = state.plugins.customSkills.find((s) => s.id === id);
    if (!skill) return;
    const ok = await confirmDialog({ title: `删除技能「${skill.name}」`, message: '删除后不再出现在能力库中。', confirmLabel: '删除', danger: true });
    if (!ok) return;
    try {
      const data = await api(`/api/plugins/skills/${id}`, { method: 'DELETE' });
      state.plugins = data.plugins;
      state.draft.pluginIds = null;
      renderPanel();
      toast('技能已删除', { type: 'success' });
    } catch (err) { toast(err.message, { type: 'error' }); }
  }

  function openImportSkill() {
    openModal({
      title: '导入技能',
      wide: true,
      body: `<div class="notice"><div><strong>技能 = 一段可复用的方法论。</strong>它不会执行代码，只会在选用时注入系统提示。适合写作规范、审查清单、领域流程。</div></div>
        <div class="form-grid">
          <label class="field"><span class="field-label">名称</span><input class="input" id="skill-name" placeholder="例如：财报精读" /></label>
          <label class="field"><span class="field-label">分类</span><input class="input" id="skill-category" placeholder="研究 / 写作 / 设计…" /></label>
          <label class="field field-full"><span class="field-label">一句话描述</span><input class="input" id="skill-desc" placeholder="它解决什么问题？" /></label>
          <label class="field field-full"><span class="field-label">技能提示词</span><textarea class="input" id="skill-prompt" rows="7" placeholder="写清步骤、约束、输出结构。不要写成一句口号。"></textarea></label>
        </div>`,
      actions: [
        { label: '取消', variant: 'outline' },
        {
          label: '保存技能',
          variant: 'primary',
          onClick: async (overlay) => {
            const name = overlay.querySelector('#skill-name').value.trim();
            const category = overlay.querySelector('#skill-category').value.trim() || '自定义';
            const description = overlay.querySelector('#skill-desc').value.trim();
            const promptText = overlay.querySelector('#skill-prompt').value.trim();
            if (!name || !promptText) { toast('名称与提示词不能为空', { type: 'error' }); return false; }
            const data = await api('/api/plugins/skills', { method: 'POST', body: { name, category, description, prompt: promptText } });
            state.plugins = data.plugins;
            state.draft.pluginIds = null;
            tab = 'all';
            document.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === 'all'));
            renderPanel();
            toast('技能已导入，并已启用', { type: 'success' });
          }
        }
      ]
    });
  }

  /* MCP */

  function renderMcpPanel() {
    const servers = state.plugins.mcpServers || [];
    const status = state.plugins.mcpStatus || [];
    return `<div class="notice notice-ochre mt-24" style="margin-bottom:24px">
      <div><div class="notice-title">本地进程权限</div>MCP 服务器以本机进程运行，拥有当前用户的文件与网络权限。只添加你信任的启动命令。</div>
    </div>
    ${servers.length ? `<div class="stack-16">${servers.map((server) => {
      const st = status.find((s) => s.id === server.id);
      return `<div class="mcp-card">
        <div class="mcp-top">
          <div>
            <div class="mcp-name">${esc(server.name)} ${server.enabled ? badge('已启用', 'mint') : badge('已停用', 'outline')}</div>
            <div class="mini mt-8">${esc(server.command)} ${esc((server.args || []).join(' '))}</div>
          </div>
          <div class="row-8">
            <button class="btn btn-outline btn-sm" data-mcp-test="${esc(server.id)}">测试连接</button>
            <button class="switch ${server.enabled ? 'on' : ''}" data-mcp-toggle="${esc(server.id)}" role="switch" aria-checked="${server.enabled !== false}" aria-label="启用服务器"></button>
            <button class="icon-btn" data-mcp-del="${esc(server.id)}" title="删除服务器" aria-label="删除服务器">${icon('trash', 15)}</button>
          </div>
        </div>
        <div class="mcp-cmd">${esc(server.command)} ${esc((server.args || []).join(' '))}</div>
        ${st?.tools?.length ? `<div class="mcp-result">已连接 · ${st.tools.length} 个工具：${st.tools.map((t) => esc(t.name)).join(' · ')}</div>` : ''}
        ${st?.error ? `<div class="mcp-result error">${esc(st.error)}</div>` : ''}
        <div class="row-8" data-mcp-test-result="${esc(server.id)}"></div>
      </div>`;
    }).join('')}</div>` : emptyState({
      iconName: 'plug',
      title: '还没有 MCP 服务器',
      text: '填入一个 stdio MCP 启动命令，例如 npx -y @modelcontextprotocol/server-filesystem D:\\docs。连接后，它会出现在对话的插件列表里。',
      action: '<button class="btn btn-outline" data-empty-mcp>添加第一个服务器</button>'
    })}
    <div class="section">
      <div class="section-head"><div><h2 class="section-title">如何使用</h2></div></div>
      <div class="flat-card stack-8">
        <div><strong>1.</strong> 添加命令并测试连接。</div>
        <div><strong>2.</strong> 启用后，新建对话会自动挂载它的工具。</div>
        <div><strong>3.</strong> 也可以在任意对话的「插件」选择器里单独勾选。</div>
        <div class="mini mt-8">需要 Node.js 的命令可使用 npx；命令在项目根目录运行。连接超时约 20 秒。</div>
      </div>
    </div>`;
  }

  function bindMcpPanel() {
    document.querySelector('[data-empty-mcp]')?.addEventListener('click', openAddMcp);
    document.querySelectorAll('[data-mcp-test]').forEach((btn) => btn.addEventListener('click', async () => {
      const id = btn.dataset.mcpTest;
      const resultRoot = document.querySelector(`[data-mcp-test-result="${cssEscape(id)}"]`);
      btn.disabled = true;
      btn.textContent = '连接中…';
      if (resultRoot) resultRoot.innerHTML = '';
      try {
        const data = await api(`/api/plugins/mcp/${id}/test`, { method: 'POST', body: {} });
        if (data.ok) {
          if (resultRoot) resultRoot.innerHTML = `<div class="mcp-result">连接成功 · ${data.tools.length} 个工具\n${data.tools.map((t) => `· ${esc(t.name)}`).join('\n')}</div>`;
          toast('MCP 连接成功', { type: 'success' });
        } else {
          if (resultRoot) resultRoot.innerHTML = `<div class="mcp-result error">${esc(data.error || '连接失败')}</div>`;
          toast('MCP 连接失败', { type: 'error' });
        }
        const fresh = await api('/api/plugins');
        state.plugins = fresh;
      } catch (err) {
        if (resultRoot) resultRoot.innerHTML = `<div class="mcp-result error">${esc(err.message)}</div>`;
        toast(err.message, { type: 'error' });
      } finally {
        btn.disabled = false;
        btn.textContent = '测试连接';
      }
    }));
    document.querySelectorAll('[data-mcp-toggle]').forEach((btn) => btn.addEventListener('click', async () => {
      const id = btn.dataset.mcpToggle;
      const server = state.plugins.mcpServers.find((s) => s.id === id);
      if (!server) return;
      try {
        const data = await api(`/api/plugins/mcp/${id}`, { method: 'PATCH', body: { enabled: !server.enabled } });
        state.plugins = data.plugins;
        renderPanel();
      } catch (err) { toast(err.message, { type: 'error' }); }
    }));
    document.querySelectorAll('[data-mcp-del]').forEach((btn) => btn.addEventListener('click', async () => {
      const id = btn.dataset.mcpDel;
      const server = state.plugins.mcpServers.find((s) => s.id === id);
      if (!server) return;
      const ok = await confirmDialog({ title: `删除 MCP「${server.name}」`, message: '服务器配置会被删除，不影响已安装的软件。', confirmLabel: '删除', danger: true });
      if (!ok) return;
      try {
        const data = await api(`/api/plugins/mcp/${id}`, { method: 'DELETE' });
        state.plugins = data.plugins;
        renderPanel();
      } catch (err) { toast(err.message, { type: 'error' }); }
    }));
  }

  function openAddMcp() {
    openModal({
      title: '添加 MCP 服务器',
      wide: true,
      body: `<div class="notice notice-ochre"><div>命令会在本机执行，请确认来源可信。测试连接可能需要几秒到 20 秒。</div></div>
        <div class="form-grid">
          <label class="field"><span class="field-label">显示名称</span><input class="input" id="mcp-name" placeholder="文件系统 / SQLite / 浏览器" /></label>
          <label class="field"><span class="field-label">启动命令</span><input class="input input-code" id="mcp-command" placeholder="npx" /></label>
          <label class="field field-full"><span class="field-label">参数（空格分隔）</span><input class="input input-code" id="mcp-args" placeholder="-y @modelcontextprotocol/server-filesystem D:\\docs" /></label>
          <label class="field field-full"><span class="field-label">环境变量（每行 KEY=VALUE，可选）</span><textarea class="input input-code" id="mcp-env" rows="3" placeholder="API_KEY=xxx"></textarea></label>
          <label class="field field-full"><span class="field-label">工作目录（可选）</span><input class="input input-code" id="mcp-cwd" placeholder="留空则使用项目根目录" /></label>
        </div>`,
      actions: [
        { label: '取消', variant: 'outline' },
        { label: '保存并启用', variant: 'primary', onClick: async (overlay) => {
          const name = overlay.querySelector('#mcp-name').value.trim();
          const command = overlay.querySelector('#mcp-command').value.trim();
          const args = overlay.querySelector('#mcp-args').value.trim();
          const envText = overlay.querySelector('#mcp-env').value.trim();
          const cwd = overlay.querySelector('#mcp-cwd').value.trim();
          if (!command) { toast('启动命令不能为空', { type: 'error' }); return false; }
          const env = {};
          for (const line of envText.split('\n')) {
            const idx = line.indexOf('=');
            if (idx > 0) env[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
          }
          const data = await api('/api/plugins/mcp', {
            method: 'POST',
            body: { name: name || command, command, args, env, cwd }
          });
          state.plugins = data.plugins;
          tab = 'mcp';
          document.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === 'mcp'));
          renderPanel();
          toast('MCP 服务器已添加，可点击测试连接', { type: 'success' });
        } }
      ],
      onMount: (overlay) => overlay.querySelector('#mcp-name')?.focus()
    });
  }

  renderPanel();
  return () => {};
}

/* ==========================================================================
   Workbench
   ========================================================================== */

export async function mountWorkbench(ctx) {
  ctx.setTopbar({ left: crumbs('工作台') });
  let presets = state.workbench?.presets || state.plugins?.presets || [];
  let custom = state.workbench?.custom || [];
  try {
    const data = await api('/api/workbench');
    presets = data.presets || presets;
    custom = data.custom || [];
    state.workbench = data;
  } catch { /* keep cached */ }

  ctx.view.innerHTML = `<div class="page">
    ${hero({
      label: 'Plugin compositions',
      title: '工作台',
      description: '把常用插件与技能组合成一套能力，下一次一键装载。工作台会创建新的对话与独立工作区。',
      actions: `<button class="btn btn-outline" id="new-bench">${icon('plus', 16)}新建组合</button>`
    })}
    <div class="section">
      <div class="section-head"><div><h2 class="section-title">内置工作台</h2><p class="section-desc">为常见任务预调好的能力组合。</p></div></div>
      <div class="bench-grid" id="preset-grid">${presets.map((preset) => benchCard(preset)).join('')}</div>
    </div>
    <div class="section">
      <div class="section-head"><div><h2 class="section-title">我的工作台</h2><p class="section-desc">你自己组合并保存的插件集合。</p></div><span class="badge badge-outline" id="custom-count">${custom.length}</span></div>
      <div class="bench-grid" id="custom-grid">${custom.length ? custom.map((preset) => benchCard(preset, true)).join('') : emptyState({ iconName: 'grid', title: '还没有自定义组合', text: '把常用的插件放在一起，下次直接进入状态。', action: '<button class="btn btn-outline" data-empty-bench>新建一个组合</button>' })}</div>
    </div>
  </div>`;

  document.getElementById('new-bench')?.addEventListener('click', openNewBench);
  document.querySelector('[data-empty-bench]')?.addEventListener('click', openNewBench);
  bindUseButtons();

  function benchCard(preset, isCustom = false) {
    const names = (preset.pluginIds || []).map((id) => pluginName(id)).filter(Boolean);
    return `<article class="bench-card" data-preset="${esc(preset.id)}">
      <div class="bench-card-top">
        <div class="bench-icon">${icon(preset.icon || 'grid', 20)}</div>
        <div class="row-8">${badge(preset.label || '组合', 'outline')}${isCustom ? `<button class="icon-btn small" data-bench-del="${esc(preset.id)}" title="删除组合" aria-label="删除组合">${icon('trash', 14)}</button>` : ''}</div>
      </div>
      <div>
        <div class="bench-name">${esc(preset.name)}</div>
        <div class="bench-desc mt-8">${esc(preset.description || '')}</div>
      </div>
      <div class="bench-plugins">${names.slice(0, 6).map((name) => `<span class="tag">${esc(name)}</span>`).join('')}${names.length > 6 ? `<span class="tag">+${names.length - 6}</span>` : ''}</div>
      <div class="bench-foot">
        <span class="mini">${names.length} 项能力</span>
        <button class="bench-btn" data-bench-use="${esc(preset.id)}">使用此工作台 ${icon('arrow-right', 13)}</button>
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
      btn.textContent = '正在装载…';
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
        btn.innerHTML = `使用此工作台 ${icon('arrow-right', 13)}`;
      }
      });
    });
    ctx.view.querySelectorAll('[data-bench-del]').forEach((btn) => btn.addEventListener('click', async () => {
      const item = custom.find((c) => c.id === btn.dataset.benchDel);
      if (!item) return;
      const ok = await confirmDialog({ title: `删除组合「${item.name}」`, message: '只会删除组合，不影响已有对话。', confirmLabel: '删除', danger: true });
      if (!ok) return;
      try {
        const data = await api(`/api/workbench/${item.id}`, { method: 'DELETE' });
        custom = data.custom;
        state.workbench = { ...(state.workbench || {}), ...data };
        document.getElementById('custom-grid').innerHTML = custom.length ? custom.map((p) => benchCard(p, true)).join('') : emptyState({ iconName: 'grid', title: '还没有自定义组合', text: '把常用的插件放在一起，下次直接进入状态。', action: '<button class="btn btn-outline" data-empty-bench>新建一个组合</button>' });
        document.getElementById('custom-count').textContent = String(custom.length);
        bindUseButtons();
        document.querySelector('[data-empty-bench]')?.addEventListener('click', openNewBench);
      } catch (err) { toast(err.message, { type: 'error' }); }
    }));
  }

  function openNewBench() {
    const tools = state.plugins.catalog.filter((item) => item.type === 'tool');
    const skills = state.plugins.catalog.filter((item) => item.type === 'skill');
    const mcp = state.plugins.mcpServers || [];
    const selected = new Set(['web-search', 'files']);
    const picker = `<div class="plugin-picker" id="bench-picker">
      <div class="picker-section-label">工具</div>
      ${tools.map((item) => `<label class="picker-item"><input type="checkbox" value="${esc(item.id)}" ${selected.has(item.id) ? 'checked' : ''} /><span>${esc(item.name)}</span></label>`).join('')}
      <div class="picker-section-label">技能</div>
      ${skills.map((item) => `<label class="picker-item"><input type="checkbox" value="${esc(item.id)}" /><span>${esc(item.name)}</span></label>`).join('')}
      ${mcp.length ? `<div class="picker-section-label">MCP 服务器</div>${mcp.map((server) => `<label class="picker-item"><input type="checkbox" value="mcp:${esc(server.id)}" /><span>${esc(server.name)}</span></label>`).join('')}` : ''}
    </div>`;

    openModal({
      title: '新建工作台',
      wide: true,
      body: `<div class="form-grid">
          <label class="field"><span class="field-label">名称</span><input class="input" id="bench-name" placeholder="例如：竞品周报" /></label>
          <label class="field"><span class="field-label">标签</span><input class="input" id="bench-label" placeholder="研究 / 写作 / 代码" /></label>
          <label class="field field-full"><span class="field-label">描述</span><input class="input" id="bench-desc" placeholder="这套组合适合什么任务？" /></label>
          <div class="field field-full"><span class="field-label">选择能力</span>${picker}</div>
        </div>`,
      actions: [
        { label: '取消', variant: 'outline' },
        {
          label: '保存组合',
          variant: 'primary',
          onClick: async (overlay) => {
            const name = overlay.querySelector('#bench-name').value.trim();
            const label = overlay.querySelector('#bench-label').value.trim() || '自定义';
            const description = overlay.querySelector('#bench-desc').value.trim();
            const pluginIds = [...overlay.querySelectorAll('#bench-picker input:checked')].map((input) => input.value);
            if (!name) { toast('请填写组合名称', { type: 'error' }); return false; }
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

/* -------------------------------------------------------------------------- */

function crumbs(label) {
  return `<div class="crumbs"><span>Cuti</span><span class="sep">/</span><span class="current">${esc(label)}</span></div>`;
}

function cssEscape(value) {
  return String(value).replace(/["\\]/g, '\\$&');
}
