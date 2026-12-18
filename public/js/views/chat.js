import { api, uploadAttachment } from '../api.js';
import { cutiWordmark } from '../brand.js';
import { icon } from '../icons.js';
import { brandLogo } from '../logos.js';
import { renderMarkdown } from '../markdown.js';
import {
  startChatRun, stopChatRun, getChatRun, subscribeChatRun, isChatActive, resumeChatRun, syncActiveChats
} from '../chat-runtime.js';
import { openFileViewer, closeFileViewer } from '../file-viewer.js';
import {
  state, resetDraft, defaultProvider, providerById, enabledPluginIds, displayModel, THINKING_LEVELS, thinkingById
} from '../state.js';
import {
  esc, toast, fmtNumber, fmtBytes, relativeTime, timeOnly, fmtDate,
  openModal, confirmDialog, promptDialog, copyText, uid, debounce
} from '../ui.js';

const SUGGESTIONS = [
  { label: '深度研究', prompt: '帮我系统梳理一个方向：关键玩家、产品差异、真实需求与机会，并给出可验证的判断。' },
  { label: '产品文档', prompt: '把一个模糊的产品想法整理成可执行的 PRD：问题、用户故事、范围、验收标准与风险。' },
  { label: '代码与数据', prompt: '用 Python 写一个可运行的脚本，分析一段数据并给出图表与结论。' },
  { label: '演示文稿', prompt: '帮我设计一份 8 页的极简风格演示：先给故事线，再给每页标题与要点。' }
];

const FILE_ACCEPT = 'image/*,.pdf,.md,.txt,.csv,.json,.js,.py,.ts,.tsx,.html,.css,.doc,.docx,.xlsx,.pptx';

/* ==========================================================================
   Home / mode home
   ========================================================================== */

export async function mountHome(ctx, mode = null) {
  if (!mode) state.draft.pluginIds = enabledPluginIds();
  const title = mode?.title || '今天想做什么？';
  const suggestions = mode?.suggestions || SUGGESTIONS;
  ctx.view.innerHTML = `
    <div class="home ${mode ? 'mode-home' : ''}">
      <div class="home-head">
        ${mode
          ? `<div class="mode-title-chip">${icon(mode.icon || 'sparkles', 17)}<span>${esc(mode.label)}</span></div>`
          : `<div class="home-mark">${cutiWordmark({ orbit: true, animated: true, className: 'home-wordmark', label: 'Cuti' })}</div>`}
        <h1 class="home-title">${esc(title)}</h1>
      </div>
      <div class="home-composer" id="home-composer"></div>
      <div class="home-suggestions">
        ${suggestionsHtml(suggestions)}
      </div>
    </div>`;

  const composer = new Composer({
    container: document.getElementById('home-composer'),
    mode: 'home',
    ctx,
    modeKey: mode?.mode || '',
    modeLabel: mode?.label || '',
    modeIcon: mode?.icon || '',
    pluginIds: mode?.pluginIds || null,
    placeholder: mode?.placeholder || '给 Cuti 发消息',
    onSend: async ({ text, files }) => {
      const message = text || (files.length ? '请查看我上传的附件。' : '');
      if (!message) return;
      let conversation;
      try {
        conversation = await api('/api/conversations', {
          method: 'POST',
          body: {
            title: '',
            providerId: composer.providerId,
            model: composer.model,
            mode: mode?.mode || '',
            pluginIds: composer.getPluginIds()
          }
        });
      } catch (err) {
        toast(`无法创建对话：${err.message}`, { type: 'error' });
        throw err;
      }
      const attachments = [];
      if (files.length) {
        for (const item of files) {
          try {
            composer.setBusyLabel(`上传 ${item.name}`);
            const { attachment } = await uploadAttachment(conversation.conversation.id, item.file);
            attachments.push(attachment);
          } catch (err) {
            toast(`附件「${item.name}」上传失败：${err.message}`, { type: 'error' });
            ctx.navigate(`#/chat/${conversation.conversation.id}`);
            throw err;
          }
        }
      }
      state.pendingSend = {
        conversationId: conversation.conversation.id,
        message,
        attachments
      };
      ctx.refreshHistory();
      ctx.navigate(`#/chat/${conversation.conversation.id}`);
    }
  });

  ctx.view.querySelectorAll('[data-suggestion]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const prompt = suggestions[Number(btn.dataset.suggestion)]?.prompt;
      if (prompt) composer.submitNow(prompt);
    });
  });

  const onNewChat = () => {
    composer.clear();
    composer.syncDefaults();
    composer.focus();
  };
  window.addEventListener('cuti:new-chat', onNewChat);
  composer.focus();

  return () => {
    window.removeEventListener('cuti:new-chat', onNewChat);
    composer.destroy();
  };
}

function suggestionsHtml(items = SUGGESTIONS) {
  return `<div class="suggestion-grid">${items.map((item, index) => `
    <button class="suggestion" data-suggestion="${index}">
      <span class="suggestion-label">${esc(item.label)}</span>
      <span class="suggestion-title">${esc(item.prompt.length > 52 ? item.prompt.slice(0, 50) + '…' : item.prompt)}</span>
      ${icon('arrow-up-right', 16)}
    </button>`).join('')}</div>`;
}

/* ==========================================================================
   Chat view
   ========================================================================== */

export async function mountChat(ctx, id) {
  ctx.view.classList.add('view-chat');
  ctx.view.innerHTML = `<div class="chat-shell"><div class="chat-scroll"><div class="chat-inner"><div class="loading-line"><span class="loading-square"></span>载入对话</div></div></div></div>`;

  let conversation;
  try {
    const data = await api(`/api/conversations/${id}`);
    conversation = data.conversation;
  } catch (err) {
    ctx.setTopbar({
      left: `<div class="chat-top-title"><div class="topbar-title">对话不存在</div></div>`
    });
    ctx.view.innerHTML = `<div class="page"><div class="panel-hero"><div class="panel-hero-copy"><div class="eyebrow">404</div><h1>找不到这个对话</h1><p class="panel-desc">${esc(err.message)}</p></div></div><a class="btn" href="#/">返回首页</a></div>`;
    return () => {};
  }

  state.currentConversation = conversation;
  let destroyed = false;

  // 另一个标签页/窗口启动的生成不会经过当前页面的 chat-runtime，
  // 打开对话或网络中断后主动向服务器确认一次，避免漏接正在生成的任务。
  async function refreshServerRunState() {
    try {
      const active = await api('/api/chat/active');
      syncActiveChats((active.items || []).map((item) => item.conversationId).filter(Boolean));
    } catch { /* 服务暂时不可用时按普通对话渲染 */ }
  }

  let run = getChatRun(conversation.id);
  if (!run) await refreshServerRunState();
  // 页面刷新后本地没有 SSE，但服务器仍在生成：接回同一个事件流。
  if (!run && isChatActive(conversation.id)) {
    run = resumeChatRun({ conversation, live: createLiveState(conversation) });
  }
  let streaming = Boolean(run);
  let live = run?.live || null;
  let liveEl = null;
  let unsubscribeRun = null;
  let stickToBottom = true;
  let drawerOpen = false;
  let drawerEls = null;
  let renderQueued = false;
  let renderTimer = null;
  let lastLiveRenderAt = 0;
  let pointerHold = 0;
  let pointerReleaseTimer = null;
  let userScrollHoldUntil = 0;
  let lastScrollTop = 0;
  let liveParts = emptyLiveParts();
  let branchBusy = false;
  const procOpen = new Map();
  const reasonOpen = new Map();
  const stepOpen = new Set();
  const recommendedPlugins = new Set();

  if (run && run.live && run.body?.message) {
    const lastUser = [...conversation.messages].reverse().find((msg) => msg.role === 'user');
    const hasRunUser = Boolean(lastUser && lastUser.content === run.body.message);
    if (!hasRunUser) {
      conversation.messages.push({
        id: `pending-${run.startedAt}`,
        role: 'user',
        content: run.body.message,
        attachments: run.body.attachments || [],
        ts: new Date(run.startedAt).toISOString()
      });
    }
  }

  ctx.view.innerHTML = `
    <div class="chat-shell">
      <div class="chat-scroll" id="chat-scroll">
        <div class="chat-inner" id="chat-inner"></div>
      </div>
      <button class="to-bottom hidden" id="to-bottom" aria-label="回到底部">${icon('chevron-down', 17)}</button>
      <div class="chat-composer-area">
        <div class="chat-composer-inner" id="chat-composer"></div>
      </div>
    </div>`;

  const scrollEl = document.getElementById('chat-scroll');
  const inner = document.getElementById('chat-inner');
  const toBottom = document.getElementById('to-bottom');

  updateChatTopbar();
  renderMessages();

  const composer = new Composer({
    container: document.getElementById('chat-composer'),
    mode: 'chat',
    ctx,
    conversation,
    modeKey: conversation.mode || '',
    placeholder: '继续对话',
    onSend: async ({ text, attachments }) => {
      sendMessage(text, attachments);
    },
    onStop: () => stopStreaming()
  });

  const onModelChanged = () => updateChatTopbar();
  window.addEventListener('cuti:chat-model-changed', onModelChanged);
  const initialRun = getChatRun(conversation.id);
  if (initialRun) {
    run = initialRun;
    live = initialRun.live;
    streaming = true;
    if (initialRun.title) conversation.title = initialRun.title;
    renderMessages();
    composer.setStreaming(true);
    updateChatTopbar();
    unsubscribeRun = subscribeChatRun(conversation.id, onRunEvent);
  } else if (run) {
    run = null;
    live = null;
    streaming = false;
    renderMessages();
    updateChatTopbar();
    setTimeout(() => reloadConversation(), 350);
  }
  composer.focus();

  /* ------------------------------- topbar -------------------------------- */

  function updateChatTopbar() {
    if (destroyed) return;
    document.title = `${conversation.title || '对话'} · Cuti`;
    const modelInfo = displayModel(conversation.providerId, conversation.model);
    const workspaceName = conversation.workspaceName || basename(conversation.workspaceDir);
    ctx.setTopbar({
      left: `<div class="chat-top-title">
        <div class="topbar-title" id="chat-title">${esc(conversation.title || '新对话')}</div>
        <div class="topbar-sub">${esc(modelInfo.providerName)} · ${esc(modelInfo.model)}${streaming ? ' · 生成中' : ''}</div>
      </div>`,
      actions: `<button class="top-chip" id="workspace-chip" title="${esc(conversation.workspaceDir)}">
        ${icon('folder', 14)}<span>${esc(workspaceName)}</span>
      </button>
      <button class="icon-btn" id="chat-menu" title="对话操作" aria-label="对话操作">${icon('more', 18)}</button>`
    });
    document.getElementById('workspace-chip')?.addEventListener('click', openDrawer);
    document.getElementById('chat-menu')?.addEventListener('click', openChatMenu);
  }

  /* ------------------------------ messages ------------------------------- */

  function renderMessages() {
    if (destroyed) return;
    const messages = conversation.messages || [];
    if (!messages.length && !live) {
      inner.innerHTML = chatWelcome();
      inner.querySelectorAll('[data-suggestion]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const prompt = SUGGESTIONS[Number(btn.dataset.suggestion)]?.prompt;
          if (prompt) composer.submitNow(prompt);
        });
      });
      return;
    }
    inner.innerHTML = messages.map((msg) => renderMessage(msg, false, {
      procOpen,
      reasonOpen,
      stepOpen,
      key: msg.id,
      streaming
    })).join('');
    liveEl = null;
    if (live) {
      const wrapper = document.createElement('div');
      wrapper.innerHTML = renderLiveShell(live, { procOpen, reasonOpen, stepOpen });
      liveEl = wrapper.firstElementChild;
      inner.appendChild(liveEl);
      liveParts = emptyLiveParts();
      patchLive(true);
    }
    bindMessageActions(inner);
    if (!live) requestAnimationFrame(() => scrollToBottom(false));
  }

  function bindMessageActions(root = inner) {
    root.querySelectorAll('[data-copy-msg]').forEach((btn) => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', async () => {
        const msgId = btn.dataset.copyMsg;
        const msg = msgId === 'live' ? live : conversation.messages.find((m) => m.id === msgId);
        if (!msg) return;
        const text = msg.role === 'assistant' ? (msg.answer || msg.content) : msg.content;
        if (!text) return;
        const ok = await copyText(text);
        toast(ok ? '已复制回复' : '复制失败', { type: ok ? 'success' : 'error' });
      });
    });
    root.querySelectorAll('[data-open-file]').forEach((btn) => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', () => openFileViewer({
        scope: conversation.id,
        path: btn.dataset.openFile,
        name: btn.dataset.fileName || '',
        size: Number(btn.dataset.fileSize) || 0
      }));
    });
    root.querySelectorAll('[data-fork-msg]').forEach((btn) => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', () => forkFromMessage(btn.dataset.forkMsg));
    });
    root.querySelectorAll('[data-revert-msg]').forEach((btn) => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', () => beginRevert(btn.dataset.revertMsg, btn));
    });
    root.querySelectorAll('[data-branch-msg]').forEach((btn) => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', () => switchBranch(btn.dataset.branchMsg, Number(btn.dataset.branchDir) || 1));
    });
    root.querySelectorAll('[data-proc]').forEach((details) => {
      if (details.dataset.bound) return;
      details.dataset.bound = '1';
      details.addEventListener('toggle', () => {
        if (details.dataset.procKey) procOpen.set(details.dataset.procKey, details.open);
      });
    });
    root.querySelectorAll('[data-step-detail]').forEach((details) => {
      if (details.dataset.bound) return;
      details.dataset.bound = '1';
      details.addEventListener('toggle', () => {
        const id = details.dataset.stepDetail;
        if (!id) return;
        if (details.open) stepOpen.add(id);
        else stepOpen.delete(id);
      });
    });
    root.querySelectorAll('[data-reason-detail]').forEach((details) => {
      if (details.dataset.bound) return;
      details.dataset.bound = '1';
      details.querySelector('summary')?.addEventListener('click', () => {
        details.dataset.userToggle = '1';
      });
      details.addEventListener('toggle', () => {
        const key = details.dataset.reasonDetail;
        if (!key) return;
        // Programmatic open/close (auto-collapse while streaming) must not be
        // mistaken for an explicit user choice.
        if (details.dataset.userToggle === '1') {
          details.dataset.userToggle = '';
          reasonOpen.set(key, details.open);
        }
        const stateEl = details.querySelector('.reasoning-state');
        if (stateEl && !stateEl.classList.contains('running')) {
          stateEl.textContent = details.open ? '展开' : '已折叠';
        }
      });
    });
  }

  /**
   * 只更新发生变化的分区，不再整块替换正在生成的消息。
   * 这样滚动条、折叠面板和工具步骤在流式输出时保持稳定，可以正常点击/拖拽。
   */
  function patchLive(force = false) {
    if (!live || destroyed) return;
    if (!liveEl || !liveEl.isConnected) {
      const wrapper = document.createElement('div');
      wrapper.innerHTML = renderLiveShell(live, { procOpen, reasonOpen, stepOpen });
      liveEl = wrapper.firstElementChild;
      inner.appendChild(liveEl);
      liveParts = emptyLiveParts();
      force = true;
    }
    // 用户正在点选/拖拽时先攒着，松开后再统一刷新。
    if (!force && pointerHold > 0) return;
    // 正在选中流式文本时不要替换节点，否则选区会被打断。
    if (!force) {
      const selection = window.getSelection?.();
      if (selection && !selection.isCollapsed && liveEl.contains(selection.anchorNode)) return;
    }

    const metaText = liveMeta(live);
    if (force || metaText !== liveParts.meta) {
      const metaEl = liveEl.querySelector('[data-live-meta]');
      if (metaEl) metaEl.textContent = metaText;
      liveParts.meta = metaText;
    }

    const processSig = processSignature(live);
    if (force || processSig !== liveParts.process) {
      const slot = liveEl.querySelector('[data-live-process]');
      // 键盘操作折叠面板时，焦点在 summary 上，重建会打断操作。
      if (slot && !(document.activeElement && slot.contains(document.activeElement))) {
        slot.innerHTML = renderProcess(live, true, { procOpen, reasonOpen, stepOpen, key: 'live' });
        bindMessageActions(slot);
      }
      liveParts.process = processSig;
    }

    const warnings = Array.isArray(live.warnings) ? live.warnings : [];
    const warningSig = warnings.join('\u0001');
    if (force || warningSig !== liveParts.warnings) {
      const slot = liveEl.querySelector('[data-live-warnings]');
      if (slot) slot.innerHTML = warnings.map((warning) => `<div class="chat-warning">${esc(warning)}</div>`).join('');
      liveParts.warnings = warningSig;
    }

    const answer = resolveAnswerText(live);
    if (force || answer !== liveParts.answer) {
      const slot = liveEl.querySelector('[data-live-answer]');
      if (slot) {
        slot.innerHTML = answer
          ? `${renderMarkdown(answer)}<span class="stream-caret" aria-label="生成中"></span>`
          : '<div class="stream-placeholder">正在处理<span class="stream-caret" aria-label="生成中"></span></div>';
      }
      liveParts.answer = answer;
    }

    const filesSig = JSON.stringify(live.files || []);
    if (force || filesSig !== liveParts.files) {
      const slot = liveEl.querySelector('[data-live-files]');
      if (slot) {
        slot.innerHTML = renderSentFiles(live);
        bindMessageActions(slot);
      }
      liveParts.files = filesSig;
    }

    const error = live.error || '';
    if (force || error !== liveParts.error) {
      const slot = liveEl.querySelector('[data-live-error]');
      if (slot) slot.innerHTML = error ? `<div class="msg-error"><div class="err-label">Error</div>${esc(error)}</div>` : '';
      liveParts.error = error;
    }

    const contextSig = JSON.stringify(live.context || null);
    if (force || contextSig !== liveParts.context) {
      const slot = liveEl.querySelector('[data-live-context]');
      if (slot) slot.innerHTML = contextFooterHtml(live.context);
      liveParts.context = contextSig;
    }

    const hasAnswer = Boolean(answer);
    if (force || hasAnswer !== liveParts.hasAnswer) {
      const slot = liveEl.querySelector('[data-live-actions]');
      if (slot) {
        slot.innerHTML = hasAnswer
          ? `<button class="icon-btn small" data-copy-msg="live" title="复制回复" aria-label="复制回复">${icon('copy', 14)}</button>`
          : '';
        bindMessageActions(slot);
      }
      liveParts.hasAnswer = hasAnswer;
    }

    maybeFollowBottom();
  }

  function renderLive() {
    patchLive(false);
  }

  function scheduleLiveRender() {
    if (renderQueued || destroyed) return;
    renderQueued = true;
    const wait = Math.max(0, 110 - (Date.now() - lastLiveRenderAt));
    if (renderTimer) clearTimeout(renderTimer);
    renderTimer = setTimeout(() => {
      renderTimer = null;
      requestAnimationFrame(() => {
        renderQueued = false;
        lastLiveRenderAt = Date.now();
        renderLive();
      });
    }, wait);
  }

  function maybeFollowBottom() {
    if (!stickToBottom || pointerHold > 0) return;
    if (Date.now() < userScrollHoldUntil) return;
    scrollEl.scrollTop = scrollEl.scrollHeight;
    toBottom.classList.add('hidden');
  }

  /* ------------------------------ scrolling ------------------------------ */

  function nearBottom() {
    return scrollEl.scrollHeight - scrollEl.scrollTop - scrollEl.clientHeight < 140;
  }

  function scrollToBottom(force = true) {
    if (!scrollEl) return;
    if (force) scrollEl.scrollTop = scrollEl.scrollHeight;
    toBottom.classList.add('hidden');
    stickToBottom = true;
  }

  const onScroll = () => {
    const top = scrollEl.scrollTop;
    const near = nearBottom();
    // 用户主动往上滚（包括拖拽滚动条）时，暂停自动跟随，避免和渲染抢滚动位置。
    if (top < lastScrollTop - 2) {
      stickToBottom = false;
      userScrollHoldUntil = Date.now() + 1200;
    } else if (near) {
      stickToBottom = true;
      userScrollHoldUntil = 0;
    }
    lastScrollTop = top;
    if (near) toBottom.classList.add('hidden');
    else if ((conversation.messages?.length || 0) + (live ? 1 : 0) > 1) toBottom.classList.remove('hidden');
  };
  const onWheel = (event) => {
    if (event.deltaY < 0) {
      stickToBottom = false;
      userScrollHoldUntil = Date.now() + 1200;
    } else if (nearBottom()) {
      stickToBottom = true;
    }
  };
  const holdPointer = () => {
    pointerHold += 1;
    if (pointerReleaseTimer) clearTimeout(pointerReleaseTimer);
    pointerReleaseTimer = null;
    // 拖出窗口等极端情况下收不到 pointerup，别把渲染永久冻住。
    pointerReleaseTimer = setTimeout(() => {
      pointerReleaseTimer = null;
      pointerHold = 0;
      if (live && !destroyed) scheduleLiveRender();
    }, 5000);
  };
  const releasePointer = () => {
    pointerHold = Math.max(0, pointerHold - 1);
    if (pointerReleaseTimer) clearTimeout(pointerReleaseTimer);
    // 等 click/toggle 事件处理完再恢复流式渲染。
    pointerReleaseTimer = setTimeout(() => {
      pointerReleaseTimer = null;
      if (live && !destroyed) scheduleLiveRender();
    }, 260);
  };
  scrollEl.addEventListener('scroll', onScroll, { passive: true });
  scrollEl.addEventListener('wheel', onWheel, { passive: true });
  scrollEl.addEventListener('pointerdown', holdPointer, true);
  window.addEventListener('pointerup', releasePointer, true);
  window.addEventListener('pointercancel', releasePointer, true);

  toBottom.addEventListener('click', () => scrollToBottom(true));

  /* ------------------------------ streaming ------------------------------ */

  function onRunEvent(event, data) {
    if (destroyed) return;
    if (event === 'delta' || event === 'reasoning' || event === 'tool' || event === 'tool_result' || event === 'warning' || event === 'error' || event === 'usage') {
      scheduleLiveRender();
    } else if (event === 'file') {
      if (drawerOpen) loadFiles();
      scheduleLiveRender();
    } else if (event === 'plugin_suggest') {
      if (state.settings?.notifications?.pluginRecommend === false) return;
      if (!data?.id || recommendedPlugins.has(data.id)) return;
      recommendedPlugins.add(data.id);
      const setup = data.kind === 'mcp' ? '添加并配置' : '配置';
      toast(`${data.name} 更适合当前任务，${setup}后即可直接调用。`, {
        title: '推荐配置插件',
        actionLabel: '去配置',
        duration: 9000,
        onAction: () => ctx.navigate(`#/plugins?focus=${encodeURIComponent(data.id)}`)
      });
    } else if (event === 'title') {
      if (data.title && conversation.title !== data.title) {
        conversation.title = data.title;
        updateChatTopbar();
        ctx.renameChat({ ...conversation, title: data.title });
      }
    } else if (event === 'meta') {
      conversation.providerId = data.provider?.id || conversation.providerId;
      conversation.model = data.model || conversation.model;
      updateChatTopbar();
    } else if (event === 'done') {
      finishRun(data);
    } else if (event === 'stopped') {
      finishStopped();
    } else if (event === 'idle') {
      finishIdle();
    } else if (event === 'ended') {
      finishEnded(data);
    } else if (event === 'transport-error' && data?.message) {
      toast(data.message, { type: 'error' });
    }
  }

  function sendMessage(text, attachments = []) {
    if (streaming || destroyed || getChatRun(conversation.id)) return;
    const message = String(text || '').trim() || (attachments.length ? '请查看我上传的附件。' : '');
    if (!message) return;
    const userMessage = {
      id: `local-${uid()}`,
      role: 'user',
      content: message,
      attachments,
      ts: new Date().toISOString()
    };
    conversation.messages.push(userMessage);
    live = createLiveState(conversation, message);
    liveEl = null;
    procOpen.delete('live');
    for (const key of [...reasonOpen.keys()]) {
      if (String(key).startsWith('live:')) reasonOpen.delete(key);
    }
    streaming = true;
    state.streaming = true;
    composer.setStreaming(true);
    updateChatTopbar();
    renderMessages();
    stickToBottom = true;
    requestAnimationFrame(() => scrollToBottom(true));
    startChatRun({
      conversation,
      live,
      body: {
        conversationId: conversation.id,
        message,
        attachments,
        providerId: composer.providerId,
        model: composer.model,
        pluginIds: composer.getPluginIds(),
        thinkingLevel: composer.thinking
      }
    });
    unsubscribeRun?.();
    unsubscribeRun = subscribeChatRun(conversation.id, onRunEvent);
  }

  /* ------------------------------ fork / revert --------------------------- */

  function canBranchAct() {
    return !destroyed && !streaming && !branchBusy && !getChatRun(conversation.id);
  }

  async function forkFromMessage(messageId) {
    if (!canBranchAct()) return;
    branchBusy = true;
    try {
      const data = await api(`/api/conversations/${conversation.id}/fork`, {
        method: 'POST',
        body: { messageId }
      });
      if (destroyed) return;
      const forked = data.conversation;
      ctx.refreshHistory();
      toast('已创建 Fork 对话，原工作区已复制', { type: 'success' });
      ctx.navigate(`#/chat/${forked.id}`);
    } catch (err) {
      toast(err.message || 'Fork 失败', { type: 'error' });
    } finally {
      branchBusy = false;
    }
  }

  async function switchBranch(messageId, direction) {
    if (!canBranchAct()) return;
    branchBusy = true;
    try {
      const data = await api(`/api/conversations/${conversation.id}/branches/switch`, {
        method: 'POST',
        body: { messageId, direction }
      });
      if (destroyed) return;
      conversation = data.conversation;
      state.currentConversation = conversation;
      updateChatTopbar();
      renderMessages();
      stickToBottom = true;
      requestAnimationFrame(() => scrollToBottom(true));
    } catch (err) {
      toast(err.message || '切换分支失败', { type: 'error' });
    } finally {
      branchBusy = false;
    }
  }

  function beginRevert(messageId, btn) {
    if (!canBranchAct()) return;
    const msg = conversation.messages.find((m) => m.id === messageId && m.role === 'user');
    if (!msg) return;
    const stack = btn.closest('.msg-user')?.querySelector('.msg-user-stack');
    if (!stack || stack.querySelector('.msg-user-editor')) return;
    const bubble = stack.querySelector('.bubble');
    const foot = stack.querySelector('.msg-user-foot');
    const editor = document.createElement('div');
    editor.className = 'msg-user-editor';
    editor.innerHTML = `<textarea class="msg-edit-input" data-revert-input rows="3" aria-label="修改问题">${esc(msg.content || '')}</textarea>
      <div class="msg-edit-actions">
        ${Array.isArray(msg.attachments) && msg.attachments.length ? `<span class="msg-edit-hint">保留原附件</span>` : ''}
        <button class="btn btn-outline btn-sm" type="button" data-revert-cancel>取消</button>
        <button class="btn btn-sm" type="button" data-revert-submit>${icon('arrow-up', 13)}发送</button>
      </div>`;
    if (bubble) bubble.style.display = 'none';
    if (foot) foot.style.display = 'none';
    stack.appendChild(editor);
    const input = editor.querySelector('[data-revert-input]');
    const autoGrow = () => {
      input.style.height = 'auto';
      input.style.height = `${Math.min(240, input.scrollHeight)}px`;
    };
    const close = () => {
      editor.remove();
      if (bubble) bubble.style.display = '';
      if (foot) foot.style.display = '';
    };
    const submit = () => {
      const next = input.value.trim();
      if (!next) { toast('问题不能为空', { type: 'error' }); input.focus(); return; }
      if (next === String(msg.content || '').trim()) { toast('问题没有修改', { type: 'default' }); input.focus(); return; }
      revertMessage(msg, next);
    };
    editor.querySelector('[data-revert-cancel]')?.addEventListener('click', close);
    editor.querySelector('[data-revert-submit]')?.addEventListener('click', submit);
    input.addEventListener('input', autoGrow);
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') { event.preventDefault(); close(); return; }
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.isComposing) {
        event.preventDefault();
        submit();
      }
    });
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
    autoGrow();
  }

  function revertMessage(msg, newContent) {
    if (!canBranchAct()) return;
    const index = conversation.messages.findIndex((m) => m.id === msg.id);
    if (index < 0) return;
    const oldInfo = conversation.branchInfo?.[msg.id];
    const total = (oldInfo?.total || 1) + 1;
    const localUser = {
      id: `local-${uid()}`,
      role: 'user',
      content: newContent,
      attachments: Array.isArray(msg.attachments) ? msg.attachments : [],
      ts: new Date().toISOString()
    };
    conversation.messages = [...conversation.messages.slice(0, index), localUser];
    conversation.branchInfo = {
      ...(conversation.branchInfo || {}),
      [localUser.id]: { index: total, total }
    };
    live = createLiveState(conversation, newContent);
    liveEl = null;
    procOpen.delete('live');
    for (const key of [...reasonOpen.keys()]) {
      if (String(key).startsWith('live:')) reasonOpen.delete(key);
    }
    streaming = true;
    state.streaming = true;
    composer.setStreaming(true);
    updateChatTopbar();
    renderMessages();
    stickToBottom = true;
    requestAnimationFrame(() => scrollToBottom(true));
    startChatRun({
      conversation,
      live,
      body: {
        conversationId: conversation.id,
        message: newContent,
        attachments: localUser.attachments,
        providerId: composer.providerId,
        model: composer.model,
        pluginIds: composer.getPluginIds(),
        thinkingLevel: composer.thinking,
        revertMessageId: msg.id
      }
    });
    unsubscribeRun?.();
    unsubscribeRun = subscribeChatRun(conversation.id, onRunEvent);
  }

  async function finishRun(donePayload) {
    if (!donePayload?.message) {
      finishEnded({ message: '连接意外中断，请重试。' });
      return;
    }
    if (donePayload.conversation?.deleted) {
      ctx.navigate('#/');
      return;
    }
    procOpen.delete('live');
    for (const key of [...reasonOpen.keys()]) {
      if (String(key).startsWith('live:')) reasonOpen.delete(key);
    }
    // 拉取服务端最新对话，同步真实消息 ID 与分支信息（revert 后本地是临时消息）。
    let latest = null;
    try {
      const data = await api(`/api/conversations/${conversation.id}`);
      latest = data?.conversation || null;
    } catch { /* 拉取失败时保留本地状态 */ }
    if (destroyed) return;
    if (latest) {
      conversation = latest;
      state.currentConversation = conversation;
    } else if (!conversation.messages.some((msg) => msg.id === donePayload.message.id)) {
      conversation.messages.push(donePayload.message);
    }
    conversation.title = donePayload.conversation?.title || conversation.title;
    conversation.updatedAt = donePayload.conversation?.updatedAt || conversation.updatedAt || new Date().toISOString();
    if (donePayload.aborted) toast('已停止生成', { type: 'default' });
    live = null;
    liveEl = null;
    streaming = false;
    run = null;
    state.streaming = false;
    composer.setStreaming(false);
    updateChatTopbar();
    renderMessages();
    ctx.renameChat({ ...conversation, title: conversation.title });
    ctx.refreshNotifications();
    composer.focus();
  }

  async function finishStopped() {
    streaming = false;
    run = null;
    state.streaming = false;
    composer.setStreaming(false);
    updateChatTopbar();
    toast('已停止生成', { type: 'default' });
    await sleep(800);
    await reloadConversation();
    composer.focus();
  }

  async function finishEnded(data = {}) {
    if (live) {
      if (!live.error) live.error = data.message || '连接意外中断，请重试。';
      renderLive();
    }
    streaming = false;
    run = null;
    state.streaming = false;
    composer.setStreaming(false);
    updateChatTopbar();
    await sleep(500);
    await reloadConversation();
  }

  async function finishIdle() {
    streaming = false;
    run = null;
    state.streaming = false;
    composer.setStreaming(false);
    updateChatTopbar();
    await reloadConversation();
  }

  function stopStreaming() {
    if (!streaming) return;
    stopChatRun(conversation.id);
  }

  async function reloadConversation() {
    if (destroyed) return;
    unsubscribeRun?.();
    unsubscribeRun = null;
    procOpen.delete('live');
    for (const key of [...reasonOpen.keys()]) {
      if (String(key).startsWith('live:')) reasonOpen.delete(key);
    }
    try {
      const data = await api(`/api/conversations/${conversation.id}`);
      conversation = data.conversation;
      state.currentConversation = conversation;
      live = null;
      liveEl = null;
      updateChatTopbar();
      renderMessages();
      ctx.renameChat(conversation);
      if (!getChatRun(conversation.id)) await refreshServerRunState();
      const stillRunning = getChatRun(conversation.id)
        || (isChatActive(conversation.id)
          ? resumeChatRun({ conversation, live: createLiveState(conversation) })
          : null);
      if (stillRunning) {
        run = stillRunning;
        live = stillRunning.live;
        streaming = true;
        renderMessages();
        composer.setStreaming(true);
        updateChatTopbar();
        unsubscribeRun = subscribeChatRun(conversation.id, onRunEvent);
      }
    } catch (err) {
      if (err.status === 404) {
        if (state.route.name === 'chat' && state.route.params.id === conversation.id) ctx.navigate('#/');
        return;
      }
      toast(`刷新对话失败：${err.message}`, { type: 'error' });
    }
  }

  /* ------------------------------ chat menu ------------------------------ */

  function openChatMenu() {
    openModal({
      title: conversation.title || '对话',
      body: `<div class="stack-8">
        <div class="mini">${esc(fmtDate(conversation.updatedAt))} · ${esc(conversation.workspaceDir || '')}</div>
        <div class="notice"><div>对话工作区独立保存在磁盘上。删除对话不会删除其中的文件。</div></div>
      </div>`,
      actions: [
        { label: '取消', variant: 'outline' },
        {
          label: '重命名',
          variant: 'outline',
          onClick: () => {
            setTimeout(async () => {
              const title = await promptDialog({ title: '重命名对话', label: '名称', value: conversation.title || '', confirmLabel: '保存' });
              if (!title) return;
              const data = await api(`/api/conversations/${conversation.id}`, { method: 'PATCH', body: { title } });
              conversation = { ...conversation, ...data.conversation };
              state.currentConversation = conversation;
              updateChatTopbar();
              ctx.renameChat(conversation);
            }, 0);
          }
        },
        {
          label: '复制全部',
          variant: 'outline',
          onClick: async () => {
            const md = conversation.messages.map((m) => `## ${m.role === 'user' ? '你' : 'Cuti'}\n\n${m.role === 'assistant' ? (m.answer || m.content || '') : (m.content || '')}`).join('\n\n---\n\n');
            const ok = await copyText(md);
            toast(ok ? '完整对话已复制为 Markdown' : '复制失败', { type: ok ? 'success' : 'error' });
          }
        },
        {
          label: '导出 Markdown',
          variant: 'outline',
          onClick: () => {
            const md = [`# ${conversation.title || 'Cuti 对话'}`, '', `工作区：${conversation.workspaceDir || ''}`, '']
              .concat(conversation.messages.map((m) => `## ${m.role === 'user' ? '你' : 'Cuti'}\n\n${m.role === 'assistant' ? (m.answer || m.content || '') : (m.content || '')}\n`))
              .join('\n');
            downloadText(`${conversation.title || 'cuti-chat'}.md`, md);
          }
        },
        {
          label: '打开工作区',
          variant: 'outline',
          onClick: async () => { await api(`/api/workspaces/${conversation.id}/open`, { method: 'POST' }); }
        },
        {
          label: '删除对话',
          variant: 'outline',
          onClick: () => {
            setTimeout(async () => {
              const ok = await confirmDialog({
                title: '删除对话',
                message: '聊天记录会被删除，工作区文件保留。确定继续？',
                confirmLabel: '删除',
                danger: true
              });
              if (!ok) return;
              stopChatRun(conversation.id);
              await api(`/api/conversations/${conversation.id}`, { method: 'DELETE' });
              ctx.refreshHistory();
              toast('对话已删除，工作区文件已保留', { type: 'success' });
              ctx.navigate('#/');
            }, 0);
          }
        }
      ]
    });
  }

  /* ----------------------------- workspace drawer ------------------------ */

  async function openDrawer() {
    if (drawerOpen) return;
    drawerOpen = true;
    const backdrop = document.createElement('div');
    backdrop.className = 'drawer-backdrop open';
    const drawer = document.createElement('aside');
    drawer.className = 'drawer';
    drawer.setAttribute('aria-label', '工作区文件');
    drawer.innerHTML = `
      <div class="drawer-head">
        <div class="drawer-title">工作区 · ${esc(conversation.workspaceName || basename(conversation.workspaceDir))}</div>
        <button class="icon-btn" data-drawer-refresh title="刷新" aria-label="刷新">${icon('refresh', 17)}</button>
        <button class="icon-btn" data-drawer-close title="关闭" aria-label="关闭">${icon('x', 18)}</button>
      </div>
      <div class="drawer-sub" title="${esc(conversation.workspaceDir)}">${esc(conversation.workspaceDir)}</div>
      <div class="drawer-toolbar">
        <button class="btn btn-outline btn-sm" data-drawer-open-folder">${icon('folder-open', 14)}在资源管理器中打开</button>
        <button class="btn btn-outline btn-sm" data-drawer-docs>${icon('file', 14)}在文档中编辑</button>
      </div>
      <div class="drawer-list" data-file-list><div class="loading-line"><span class="loading-square"></span>读取文件</div></div>`;
    document.body.appendChild(backdrop);
    document.body.appendChild(drawer);
    drawerEls = { backdrop, drawer };
    requestAnimationFrame(() => drawer.classList.add('open'));

    const close = () => closeDrawer();
    backdrop.addEventListener('click', close);
    drawer.querySelector('[data-drawer-close]')?.addEventListener('click', close);
    drawer.querySelector('[data-drawer-refresh]')?.addEventListener('click', loadFiles);
    drawer.querySelector('[data-drawer-open-folder]')?.addEventListener('click', async () => {
      try {
        await api(`/api/workspaces/${conversation.id}/open`, { method: 'POST' });
      } catch (err) { toast(err.message, { type: 'error' }); }
    });
    drawer.querySelector('[data-drawer-docs]')?.addEventListener('click', () => {
      closeDrawer();
      ctx.navigate(`#/docs?scope=${encodeURIComponent(conversation.id)}`);
    });
    await loadFiles();
  }

  async function loadFiles() {
    const list = drawerEls?.drawer.querySelector('[data-file-list]');
    if (!list) return;
    list.innerHTML = `<div class="loading-line"><span class="loading-square"></span>读取文件</div>`;
    try {
      const data = await api(`/api/workspaces/${conversation.id}/files?recursive=1`);
      if (!data.items.length) {
        list.innerHTML = `<div class="drawer-empty">工作区还是空的。让 Cuti 创建文件，或上传一个附件。</div>`;
        return;
      }
      list.innerHTML = data.items.map((file) => `
        <button class="drawer-file" data-file-path="${esc(file.path)}" data-file-name="${esc(file.name)}" data-file-size="${Number(file.size) || 0}">
          ${icon(/\.(png|jpe?g|webp|gif|svg)$/i.test(file.name) ? 'image' : /\.(md|txt)$/i.test(file.name) ? 'file' : 'code', 15)}
          <span class="path" title="${esc(file.path)}">${esc(file.path)}</span>
          <span class="size">${fmtBytes(file.size)}</span>
        </button>`).join('');
      list.querySelectorAll('[data-file-path]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const file = {
            path: btn.dataset.filePath,
            name: btn.dataset.fileName,
            size: Number(btn.dataset.fileSize) || 0
          };
          closeDrawer();
          openFileViewer({ scope: conversation.id, ...file });
        });
      });
    } catch (err) {
      list.innerHTML = `<div class="drawer-empty">${esc(err.message)}</div>`;
    }
  }

  function closeDrawer() {
    if (!drawerEls) return;
    const { backdrop, drawer } = drawerEls;
    drawer.classList.remove('open');
    backdrop.remove();
    setTimeout(() => drawer.remove(), 200);
    drawerEls = null;
    drawerOpen = false;
  }

  /* --------------------------- pending auto-send ------------------------- */

  if (state.pendingSend && state.pendingSend.conversationId === conversation.id) {
    const pending = state.pendingSend;
    state.pendingSend = null;
    setTimeout(() => sendMessage(pending.message, pending.attachments || []), 60);
  }

  /* -------------------------------- cleanup ------------------------------ */

  return () => {
    destroyed = true;
    window.removeEventListener('cuti:chat-model-changed', onModelChanged);
    window.removeEventListener('pointerup', releasePointer, true);
    window.removeEventListener('pointercancel', releasePointer, true);
    if (renderTimer) clearTimeout(renderTimer);
    if (pointerReleaseTimer) clearTimeout(pointerReleaseTimer);
    unsubscribeRun?.();
    // Do not abort the run here: generation continues on the server and the
    // sidebar keeps showing its spinner until it finishes.
    composer.destroy();
    closeDrawer();
    closeFileViewer({ immediate: true });
    if (state.currentConversation?.id === conversation.id) state.currentConversation = null;
  };
}

function chatWelcome() {
  return `<div class="chat-welcome">
    <div class="chat-welcome-logo">${cutiWordmark({ className: 'welcome-wordmark', label: 'Cuti' })}</div>
    <div class="chat-welcome-text">今天想做什么？</div>
    ${suggestionsHtml()}
  </div>`;
}

function basename(value) {
  return String(value || '').split(/[\\/]/).filter(Boolean).pop() || 'workspace';
}

function downloadText(filename, text) {
  const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.replace(/[\\/:*?"<>|]/g, '-');
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/* ==========================================================================
   Message rendering
   ========================================================================== */

function emptyLiveParts() {
  return {
    process: '',
    answer: '',
    warnings: '',
    files: '',
    error: '',
    meta: '',
    context: '',
    hasAnswer: false
  };
}

function createLiveState(conversation, message = '') {
  const messages = Array.isArray(conversation?.messages) ? conversation.messages : [];
  const lastUser = [...messages].reverse().find((msg) => msg.role === 'user');
  return {
    id: 'live',
    role: 'assistant',
    content: '',
    answer: '',
    reasoning: '',
    rounds: [],
    toolCalls: [],
    files: [],
    warnings: [],
    processTitle: taskTitle(message || lastUser?.content || ''),
    ts: new Date().toISOString(),
    model: conversation?.model,
    providerId: conversation?.providerId,
    usage: null,
    context: null
  };
}

function liveMeta(msg) {
  return [msg.model || state.currentConversation?.model, timeOnly(msg.ts), '生成中']
    .filter(Boolean).join(' · ');
}

function processSignature(msg) {
  const rounds = Array.isArray(msg.rounds) ? msg.rounds : [];
  const tools = Array.isArray(msg.toolCalls) ? msg.toolCalls : [];
  const roundSig = rounds.map((round) => {
    const text = String(round.text || '');
    const reasoning = String(round.reasoning || '');
    return `${round.index}:${text.length}:${text.slice(-12)}:${reasoning.length}:${reasoning.slice(-12)}:${(round.toolIds || []).join('.')}`;
  }).join('|');
  const toolSig = tools.map((tool) => `${tool.id}:${tool.status || ''}:${tool.duration || ''}:${String(tool.result || '').length}`).join('|');
  return `${roundSig}#${toolSig}#${msg.stopped ? 1 : 0}#${msg.error || ''}`;
}

function renderLiveShell(msg, ui = {}) {
  return `<div class="msg msg-assistant" data-message="live">
    <div class="msg-avatar" aria-hidden="true">C</div>
    <div class="msg-body">
      <div class="msg-head">
        <span class="msg-author">Cuti</span>
        <span class="msg-meta" data-live-meta>${esc(liveMeta(msg))}</span>
      </div>
      <div data-live-process>${renderProcess(msg, true, { ...ui, key: 'live' })}</div>
      <div data-live-warnings></div>
      <div data-live-answer></div>
      <div data-live-files></div>
      <div data-live-error></div>
      <div data-live-context></div>
      <div class="msg-actions" data-live-actions></div>
    </div>
  </div>`;
}

function cacheHitRate(usage) {
  const prompt = Number(usage?.promptTokens || 0);
  if (!prompt || usage?.cachedTokens === undefined || usage?.cachedTokens === null) return null;
  const cached = Number(usage.cachedTokens) || 0;
  return Math.max(0, Math.min(100, Math.round((cached / prompt) * 1000) / 10));
}

function tokenUsageHtml(usage) {
  if (!usage?.totalTokens) return '';
  const rate = cacheHitRate(usage);
  const rows = [
    ['输入', `${fmtNumber(usage.promptTokens || 0)} tokens`],
    ['输出', `${fmtNumber(usage.completionTokens || 0)} tokens`],
    ['缓存命中率', rate === null ? '—' : `${rate}%`]
  ];
  return `<span class="token-usage" tabindex="0" aria-label="Token 用量">${fmtNumber(usage.totalTokens)} tokens<span class="token-tip" role="tooltip">${rows.map(([label, value]) => `<span class="token-tip-row"><span>${label}</span><b>${value}</b></span>`).join('')}</span></span>`;
}

function contextFooterHtml(context) {
  if (!context?.window) return '';
  const windowTokens = Math.max(1, Number(context.window) || 0);
  const used = Math.max(0, Number(context.used) || 0);
  const remaining = Math.max(0, windowTokens - used);
  const percent = Math.min(100, Math.round((used / windowTokens) * 100));
  const level = percent >= 90 ? 'critical' : percent >= 70 ? 'warn' : '';
  const usedLabel = context.estimated ? '估算已用' : '已用';
  return `<div class="context-meter ${level}" title="${usedLabel} ${fmtNumber(used)} tokens · 余量 ${fmtNumber(remaining)} tokens">
    <span class="context-meter-label">上下文余量</span>
    <span class="context-meter-bar"><i style="width:${percent}%"></i></span>
    <span class="context-meter-value">${fmtNumber(remaining)} / ${fmtNumber(windowTokens)}</span>
  </div>`;
}

function renderMessage(msg, isLive = false, ui = {}) {
  if (msg.role === 'user') {
    const convId = state.currentConversation?.id;
    const attachments = Array.isArray(msg.attachments) ? msg.attachments : [];
    const attachmentHtml = attachments.length ? `<div class="attach-line">${attachments.map((att) => {
      const url = convId && att.path ? `/api/workspace-file?scope=${encodeURIComponent(convId)}&path=${encodeURIComponent(att.path)}` : '';
      if (url && /^image\//.test(att.mime || '')) {
        return `<a href="${esc(url)}" target="_blank" rel="noopener"><img class="bubble-image" src="${esc(url)}" alt="${esc(att.name)}" loading="lazy" /></a>`;
      }
      return `<span>${icon('paperclip', 12)} ${esc(att.name)}${att.size ? ` · ${fmtBytes(att.size)}` : ''}</span>`;
    }).join('')}</div>` : '';
    const branch = state.currentConversation?.branchInfo?.[msg.id];
    const busy = Boolean(ui.streaming);
    const branchHtml = branch && branch.total > 1 ? `<div class="branch-nav" data-branch-nav="${esc(msg.id)}">
      <span class="branch-count" title="当前分支 / 分支总数">${branch.index}/${branch.total}</span>
      <button class="branch-btn" type="button" data-branch-msg="${esc(msg.id)}" data-branch-dir="-1" title="上一个分支" aria-label="上一个分支" ${busy || branch.index <= 1 ? 'disabled' : ''}>${icon('chevron-left', 13)}</button>
      <button class="branch-btn" type="button" data-branch-msg="${esc(msg.id)}" data-branch-dir="1" title="下一个分支" aria-label="下一个分支" ${busy || branch.index >= branch.total ? 'disabled' : ''}>${icon('chevron-right', 13)}</button>
    </div>` : '';
    return `<div class="msg msg-user" data-message="${esc(msg.id)}">
      <div class="msg-user-stack">
        <div class="bubble">${esc(msg.content || '')}${attachmentHtml}</div>
        <div class="msg-user-foot">
          <div class="msg-user-tools">
            <button class="msg-mini-btn" type="button" data-fork-msg="${esc(msg.id)}" title="Fork 新对话（复制工作区与此前对话）" aria-label="Fork 新对话" ${busy ? 'disabled' : ''}>${icon('fork', 14)}</button>
            <button class="msg-mini-btn" type="button" data-revert-msg="${esc(msg.id)}" title="修改此问题（创建对话分支）" aria-label="修改此问题" ${busy ? 'disabled' : ''}>${icon('revert', 14)}</button>
          </div>
          ${branchHtml}
        </div>
      </div>
    </div>`;
  }

  const metaParts = [msg.model || state.currentConversation?.model, timeOnly(msg.ts), isLive ? '生成中' : '']
    .filter(Boolean).map((part) => esc(part));
  const usageHtml = !isLive ? tokenUsageHtml(msg.usage) : '';
  if (usageHtml) metaParts.push(usageHtml);
  const hasAnswer = Boolean(resolveAnswerText(msg));
  return `<div class="msg msg-assistant" data-message="${esc(msg.id)}">
    <div class="msg-avatar" aria-hidden="true">C</div>
    <div class="msg-body">
      <div class="msg-head">
        <span class="msg-author">Cuti</span>
        <span class="msg-meta">${metaParts.join(' · ')}</span>
      </div>
      ${renderAssistantBody(msg, isLive, ui)}
      <div class="msg-actions">
        ${hasAnswer ? `<button class="icon-btn small" data-copy-msg="${esc(msg.id)}" title="复制回复" aria-label="复制回复">${icon('copy', 14)}</button>` : ''}
      </div>
    </div>
  </div>`;
}

function renderAssistantBody(msg, isLive, ui = {}) {
  const warnings = Array.isArray(msg.warnings) ? msg.warnings : [];
  let html = renderProcess(msg, isLive, ui);
  html += warnings.map((warning) => `<div class="chat-warning">${esc(warning)}</div>`).join('');
  const answer = resolveAnswerText(msg);
  if (answer) {
    html += renderMarkdown(answer);
    if (isLive) html += '<span class="stream-caret" aria-label="生成中"></span>';
  } else if (isLive) {
    html += `<div class="stream-placeholder">正在处理<span class="stream-caret" aria-label="生成中"></span></div>`;
  }
  html += renderSentFiles(msg);
  if (msg.error) {
    html += `<div class="msg-error"><div class="err-label">Error</div>${esc(msg.error)}</div>`;
  }
  html += contextFooterHtml(msg.context);
  return html;
}

function resolveAnswerText(msg) {
  const rounds = Array.isArray(msg.rounds) ? msg.rounds : [];
  if (rounds.length) {
    const sorted = [...rounds].sort((a, b) => (Number(a.index) || 0) - (Number(b.index) || 0));
    const last = sorted[sorted.length - 1];
    if (last && !(Array.isArray(last.toolIds) ? last.toolIds.length : 0) && last.text) return last.text;
    return msg.answer || '';
  }
  if (msg.answer !== undefined && msg.answer !== null) return msg.answer;
  return msg.content || '';
}

function taskTitle(text) {
  const first = String(text || '').split('\n').map((line) => line.trim()).find(Boolean) || '';
  const plain = first.replace(/^#+\s*/, '').replace(/\*\*/g, '');
  return plain.length > 46 ? `${plain.slice(0, 46)}…` : (plain || '执行过程');
}

function normalizeProcessRounds(msg) {
  const rounds = (Array.isArray(msg.rounds) ? msg.rounds : [])
    .filter((round) => round && typeof round === 'object')
    .map((round, index) => ({
      index: Number(round.index) || index + 1,
      text: String(round.text || ''),
      reasoning: String(round.reasoning || ''),
      toolIds: Array.isArray(round.toolIds) ? [...round.toolIds] : []
    }))
    .sort((a, b) => a.index - b.index);
  if (rounds.length) return rounds;
  const tools = Array.isArray(msg.toolCalls) ? msg.toolCalls : [];
  if (!tools.length && !msg.reasoning) return [];
  return [{
    index: 1,
    text: '',
    reasoning: String(msg.reasoning || ''),
    toolIds: tools.map((tool) => tool.id).filter(Boolean)
  }];
}

const TOOL_ICONS = {
  read_file: 'file-text',
  list_files: 'folder',
  write_file: 'fileplus',
  edit_file: 'pen',
  send_file: 'paperclip',
  run_command: 'terminal',
  web_search: 'search',
  read_webpage: 'globe',
  academic_search: 'library',
  search_dialog: 'search',
  generate_image: 'image',
  save_memory: 'brain',
  officecli: 'file-text',
  ppt_master: 'presentation'
};

function toolIconName(name) {
  if (String(name || '').startsWith('mcp__')) return 'plug';
  return TOOL_ICONS[name] || 'wrench';
}

function toolFallbackLabel(tool) {
  const name = String(tool.name || '');
  const args = tool.args || {};
  const file = basename(String(args.path || ''));
  if (name === 'read_file') return `读取文件 ${file}`;
  if (name === 'list_files') return '查看工作区文件';
  if (name === 'write_file') return `写入文件 ${file}`;
  if (name === 'edit_file') return `编辑文件 ${file}`;
  if (name === 'send_file') return `发送文件 ${file}`;
  if (name === 'search_dialog') return `检索历史对话「${String(args.query || '').slice(0, 30)}」`;
  if (name === 'run_command') {
    const command = String(args.command || '').split(/\r?\n/).find((line) => line.trim()) || '';
    return command ? `运行命令 ${command.trim().slice(0, 34)}` : '运行命令';
  }
  if (name === 'web_search') return `搜索「${String(args.query || '').slice(0, 34)}」`;
  if (name === 'read_webpage') return '阅读网页';
  if (name === 'academic_search') return '检索学术文献';
  if (name === 'generate_image') return '生成图片';
  if (name === 'save_memory') return `保存跨对话记忆「${String(args.text || '').slice(0, 24)}」`;
  if (name.startsWith('mcp__')) return `调用 MCP 工具 ${name.replace(/^mcp__[^_]+_/, '')}`;
  return tool.label || name || '工具调用';
}

function toolStatusMeta(tool) {
  if (tool.status === 'running') return { label: '执行中', cls: 'running' };
  if (tool.status === 'error') return { label: '失败', cls: 'error' };
  if (tool.status === 'stopped') return { label: '已停止', cls: 'stopped' };
  if (tool.duration) {
    const label = tool.duration < 1000
      ? `${Math.max(1, Math.round(tool.duration))} ms`
      : `${(tool.duration / 1000).toFixed(1)} s`;
    return { label, cls: 'done' };
  }
  return { label: '完成', cls: 'done' };
}

function renderReasoningBlock(text, { key, open, running }) {
  return `<details class="reasoning-block" data-reason-detail="${esc(key)}" ${open ? 'open' : ''}>
    <summary class="reasoning-head">
      <span class="reasoning-chevron">${icon('chevron-down', 13)}</span>
      <span class="reasoning-title">思考链</span>
      <span class="reasoning-state ${running ? 'running' : ''}">${running ? '<span class="proc-spinner"></span>推理中' : open ? '展开' : '已折叠'}</span>
    </summary>
    <div class="reasoning-body">${esc(text)}</div>
  </details>`;
}

const WEB_SEARCH_TOOLS = new Set(['web_search', 'academic_search']);
const WEB_READ_TOOLS = new Set(['read_webpage']);

function webHost(url) {
  try {
    return new URL(String(url || '')).hostname.replace(/^www\./, '');
  } catch {
    return String(url || '');
  }
}

function readPageTitle(tool) {
  const match = String(tool.result || '').match(/^标题[:：]\s*(.+)$/m);
  return match ? match[1].trim() : '';
}

function readPageUrl(tool) {
  return String(tool.args?.url || (String(tool.result || '').match(/^URL[:：]\s*(\S+)$/m) || [])[1] || '');
}

function searchMeta(tool) {
  const result = String(tool.result || '');
  const count = (result.match(/共\s*(\d+)\s*条结果/) || [])[1];
  const engine = (result.match(/^引擎[:：]\s*(.+)$/m) || [])[1];
  return [engine, count ? `${count} 条结果` : ''].filter(Boolean).join(' · ');
}

function renderWebGroup(kind, tools) {
  const running = tools.some((tool) => tool.status === 'running');
  const errors = tools.filter((tool) => tool.status === 'error').length;
  const label = kind === 'search'
    ? `执行了 ${tools.length} 次搜索`
    : `阅读了 ${tools.length} 个网页`;
  const stateLabel = running ? '执行中' : errors ? `${errors} 个失败` : '完成';
  const rows = tools.map((tool) => {
    const isRead = kind === 'read';
    const url = isRead ? readPageUrl(tool) : '';
    const title = isRead
      ? (readPageTitle(tool) || webHost(url) || '网页')
      : `「${String(tool.args?.query || '').slice(0, 80) || '搜索'}」`;
    const meta = isRead ? url : (searchMeta(tool) || String(tool.label || ''));
    const safeHref = isRead && /^https?:\/\//i.test(url) ? url : '';
    const statusIcon = tool.status === 'running'
      ? '<span class="proc-spinner"></span>'
      : tool.status === 'error'
        ? icon('x', 12)
        : icon('check', 12);
    const titleHtml = safeHref
      ? `<a class="web-group-link" href="${esc(safeHref)}" target="_blank" rel="noopener noreferrer">${esc(title)}</a>`
      : `<span class="web-group-row-title">${esc(title)}</span>`;
    return `<div class="web-group-row ${tool.status || ''}">
      <span class="web-group-row-icon">${icon(toolIconName(tool.name), 13)}</span>
      <span class="web-group-row-copy">${titleHtml}<span class="web-group-row-meta">${esc(meta)}</span></span>
      <span class="web-group-row-status">${statusIcon}</span>
    </div>`;
  }).join('');
  return `<div class="web-group ${running ? 'running' : ''} ${errors ? 'has-error' : ''}" tabindex="0">
    <div class="web-group-head">
      <span class="web-group-icon">${icon(kind === 'search' ? 'search' : 'globe', 14)}</span>
      <span class="web-group-label">${label}</span>
      <span class="web-group-state">${running ? '<span class="proc-spinner"></span>' : ''}${stateLabel}</span>
      ${icon('chevron-down', 12)}
    </div>
    <div class="web-group-pop" role="tooltip">
      <div class="web-group-pop-head">${label}</div>
      <div class="web-group-rows">${rows}</div>
    </div>
  </div>`;
}

function renderProcess(msg, isLive, ui = {}) {
  const rounds = normalizeProcessRounds(msg);
  if (!rounds.length) return '';
  const tools = Array.isArray(msg.toolCalls) ? msg.toolCalls : [];
  const toolMap = new Map(tools.map((tool) => [tool.id, tool]));
  const searchTools = tools.filter((tool) => WEB_SEARCH_TOOLS.has(tool.name));
  const readTools = tools.filter((tool) => WEB_READ_TOOLS.has(tool.name));
  const groupSearch = searchTools.length > 1;
  const groupRead = readTools.length > 1;
  const groupedIds = new Set([
    ...(groupSearch ? searchTools.map((tool) => tool.id) : []),
    ...(groupRead ? readTools.map((tool) => tool.id) : [])
  ]);
  let searchGroupAdded = false;
  let readGroupAdded = false;
  const used = new Set();
  const items = [];
  const key = ui.key || msg.id || 'live';
  const lastRoundIndex = rounds.length ? rounds[rounds.length - 1].index : null;

  const pushWebGroup = (tool) => {
    if (groupSearch && WEB_SEARCH_TOOLS.has(tool.name)) {
      if (!searchGroupAdded) {
        items.push('\u0005SEARCH_GROUP\u0005');
        searchGroupAdded = true;
      }
      return true;
    }
    if (groupRead && WEB_READ_TOOLS.has(tool.name)) {
      if (!readGroupAdded) {
        items.push('\u0005READ_GROUP\u0005');
        readGroupAdded = true;
      }
      return true;
    }
    return false;
  };

  for (const round of rounds) {
    if (round.reasoning) {
      const reasoningKey = `${key}:reason:${round.index}`;
      const stored = ui.reasonOpen?.get(reasoningKey);
      // Only the reasoning that is still being produced stays open. Once the
      // model starts writing or calling tools, that reasoning auto-collapses,
      // even while the rest of the reply is still streaming.
      const running = Boolean(isLive && round.index === lastRoundIndex && !round.text && !round.toolIds.length);
      const open = stored !== undefined ? Boolean(stored) : running;
      items.push(renderReasoningBlock(round.reasoning, { key: reasoningKey, open, running }));
    }
    if (round.text && round.toolIds.length) {
      items.push(`<div class="proc-narration">${renderMarkdown(round.text)}</div>`);
    }
    for (const toolId of round.toolIds) {
      const tool = toolMap.get(toolId);
      if (!tool) continue;
      used.add(toolId);
      if (groupedIds.has(toolId) && pushWebGroup(tool)) continue;
      items.push(renderProcessStep(tool, ui));
    }
  }
  for (const tool of tools) {
    if (used.has(tool.id)) continue;
    used.add(tool.id);
    if (groupedIds.has(tool.id) && pushWebGroup(tool)) continue;
    items.push(renderProcessStep(tool, ui));
  }
  if (!items.length) return '';

  let bodyHtml = items.join('');
  bodyHtml = bodyHtml
    .replace('\u0005SEARCH_GROUP\u0005', () => (groupSearch ? renderWebGroup('search', searchTools) : ''))
    .replace('\u0005READ_GROUP\u0005', () => (groupRead ? renderWebGroup('read', readTools) : ''));

  const open = ui.procOpen?.has(key) ? ui.procOpen.get(key) : Boolean(isLive);
  const state = msg.error ? 'error' : isLive ? 'running' : msg.stopped ? 'stopped' : 'done';
  const stateLabel = msg.error ? '出错' : isLive ? '执行中' : msg.stopped ? '已停止' : '已完成';
  const title = msg.processTitle || taskTitle('');
  return `<details class="proc" data-proc data-proc-key="${esc(key)}" ${open ? 'open' : ''}>
    <summary class="proc-head">
      <span class="proc-chevron">${icon('chevron-down', 14)}</span>
      <span class="proc-title">${esc(title)}</span>
      <span class="proc-state ${state}">${state === 'running' ? '<span class="proc-spinner"></span>' : ''}${stateLabel}</span>
    </summary>
    <div class="proc-body">${bodyHtml}</div>
  </details>`;
}

function renderProcessStep(tool, ui = {}) {
  const status = toolStatusMeta(tool);
  const label = tool.label || toolFallbackLabel(tool);
  const args = tool.args && Object.keys(tool.args).length
    ? JSON.stringify(tool.args, null, 2)
    : (tool.rawArgs || '');
  const open = ui.stepOpen?.has(tool.id);
  const statusIcon = status.cls === 'running'
    ? '<span class="proc-spinner"></span>'
    : status.cls === 'error'
      ? icon('x', 12)
      : status.cls === 'stopped'
        ? icon('stop', 10)
        : icon('check', 12);
  return `<details class="proc-step ${status.cls}" data-step-detail="${esc(tool.id || '')}" ${open ? 'open' : ''}>
    <summary>
      <span class="proc-step-icon">${icon(toolIconName(tool.name), 14)}</span>
      <span class="proc-step-label">${esc(label)}</span>
      <span class="proc-step-status">${statusIcon}<span>${status.label}</span></span>
    </summary>
    <div class="proc-step-body">
      ${args ? `<div class="proc-detail-label">参数</div><pre>${esc(truncateText(args, 4000))}</pre>` : ''}
      ${tool.result !== undefined && tool.result !== '' ? `
        <div class="proc-detail-label">输出</div>
        <div class="proc-detail-result ${status.cls === 'error' ? 'is-error' : ''}">${esc(truncateText(String(tool.result), 5000))}</div>` : ''}
      ${!args && (tool.result === undefined || tool.result === '') ? '<div class="proc-detail-empty">没有更多细节</div>' : ''}
    </div>
  </details>`;
}

function renderSentFiles(msg) {
  const files = Array.isArray(msg.files) ? msg.files : [];
  if (!files.length) return '';
  const convId = state.currentConversation?.id || '';
  return `<div class="sent-files">
    <div class="sent-files-head">${icon('paperclip', 13)}<span>已发送 ${files.length} 个文件</span></div>
    <div class="sent-files-list">${files.map((file) => {
      const url = convId ? `/api/workspace-file?scope=${encodeURIComponent(convId)}&path=${encodeURIComponent(file.path)}` : '';
      const isImage = /^image\//.test(file.mime || '') && !/svg/i.test(file.mime || '');
      const label = file.title || file.name || file.path;
      return `<div class="sent-file">
        <button class="sent-file-main" data-open-file="${esc(file.path)}" data-file-name="${esc(label)}" data-file-size="${Number(file.size) || 0}" title="${esc(file.path)}" aria-label="预览 ${esc(label)}">
          ${isImage && url
            ? `<span class="sent-file-thumb"><img src="${esc(url)}" alt="" loading="lazy" /></span>`
            : `<span class="sent-file-icon">${icon(isImage ? 'image' : 'file', 18)}</span>`}
          <span class="sent-file-copy">
            <span class="sent-file-name">${esc(label)}</span>
            <span class="sent-file-meta">${esc(file.path)}${file.size ? ` · ${fmtBytes(file.size)}` : ''}</span>
            ${file.note ? `<span class="sent-file-note">${esc(file.note)}</span>` : ''}
          </span>
        </button>
        ${url ? `<a class="icon-btn small" href="${esc(url)}&download=1" title="下载" aria-label="下载">${icon('download', 15)}</a>` : ''}
      </div>`;
    }).join('')}</div>
  </div>`;
}

function truncateText(value, max) {
  const text = String(value ?? '');
  return text.length > max ? `${text.slice(0, max)}\n…（已截断）` : text;
}

/* ==========================================================================
   Composer
   ========================================================================== */

class Composer {
  constructor(options) {
    this.container = options.container;
    this.mode = options.mode;
    this.ctx = options.ctx;
    this.getConversation = options.getConversation || (() => (this.mode === 'chat' ? this.conversation : null));
    this.onSend = options.onSend;
    this.onStop = options.onStop;
    this.placeholder = options.placeholder || '给 Cuti 发消息';
    this.conversation = options.conversation || state.currentConversation || null;
    this.destroyed = false;
    this.abortController = new AbortController();
    this.attachments = [];
    this.streaming = false;
    this.busy = false;
    this.busyLabel = '';
    this.popoverKind = null;
    this.modeKey = options.modeKey || this.conversation?.mode || '';
    this.modeLabel = options.modeLabel || '';
    this.modeIcon = options.modeIcon || '';
    this.thinking = state.settings?.context?.thinking || state.draft.thinking || 'standard';
    if (this.fastDisabled && this.thinking === 'fast') this.thinking = 'standard';

    const provider = providerById(this.conversation?.providerId || state.draft.providerId) || defaultProvider();
    this.providerId = provider?.id || '';
    this.model = this.conversation?.model || state.draft.model || provider?.model || provider?.models?.[0] || '';
    this.pluginIds = [...(options.pluginIds || this.conversation?.pluginIds || state.draft.pluginIds || enabledPluginIds())];

    this.render();
    this.bind();
    this.refreshSendState();
  }

  get fastDisabled() {
    return ['ppt', 'docs', 'research'].includes(this.modeKey);
  }

  render() {
    this.container.innerHTML = `
      <div class="composer" data-composer>
        <div class="composer-attachments hidden" data-attachments></div>
        <textarea data-input rows="1" placeholder="${esc(this.placeholder)}" aria-label="消息输入"></textarea>
        <div class="composer-toolbar">
          <input type="file" multiple hidden data-file-input accept="${FILE_ACCEPT}" />
          ${this.modeLabel ? `<span class="composer-mode">${icon(this.modeIcon || 'sparkles', 15)}<span>${esc(this.modeLabel)}</span></span>` : ''}
          <button class="tool-btn icon-only" data-attach title="添加附件" aria-label="添加附件">${icon('paperclip', 16)}</button>
          <button class="tool-btn model-toggle" data-model-toggle aria-expanded="false" title="选择模型">
            ${icon('layers', 14)}<span class="model-name" data-model-label></span>${icon('chevron-down', 12)}
          </button>
          <button class="tool-btn" data-thinking-toggle aria-expanded="false" title="思考难度">
            ${icon('brain', 14)}<span data-thinking-label></span>${icon('chevron-down', 12)}
          </button>
          <button class="tool-btn" data-plugin-toggle aria-expanded="false" title="插件与技能">
            ${icon('puzzle', 14)}<span data-plugin-label>插件</span>${icon('chevron-down', 12)}
          </button>
          <span class="spacer"></span>
          <button class="send-btn" data-send title="发送" aria-label="发送" disabled>${icon('arrow-up', 18)}</button>
        </div>
      </div>`;
    this.el = this.container.querySelector('[data-composer]');
    this.input = this.container.querySelector('[data-input]');
    this.sendBtn = this.container.querySelector('[data-send]');
    this.attachRoot = this.container.querySelector('[data-attachments]');
    this.fileInput = this.container.querySelector('[data-file-input]');
    this.modelLabel = this.container.querySelector('[data-model-label]');
    this.thinkingLabel = this.container.querySelector('[data-thinking-label]');
    this.pluginLabel = this.container.querySelector('[data-plugin-label]');
    this.refreshHeader();
  }

  bind() {
    const signal = this.abortController.signal;
    this.input.addEventListener('input', () => { this.autoGrow(); this.refreshSendState(); });
    this.input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
        event.preventDefault();
        this.submit();
      }
    });
    this.input.addEventListener('focus', () => this.closePopover());
    this.sendBtn.addEventListener('click', () => {
      if (this.streaming) this.onStop?.();
      else this.submit();
    });
    this.container.querySelector('[data-attach]')?.addEventListener('click', () => this.fileInput.click());
    this.fileInput.addEventListener('change', () => {
      this.addFiles([...this.fileInput.files || []]);
      this.fileInput.value = '';
    });
    this.container.querySelector('[data-model-toggle]')?.addEventListener('click', (event) => {
      event.stopPropagation();
      this.togglePopover('model');
    });
    this.container.querySelector('[data-thinking-toggle]')?.addEventListener('click', (event) => {
      event.stopPropagation();
      this.togglePopover('thinking');
    });
    this.container.querySelector('[data-plugin-toggle]')?.addEventListener('click', (event) => {
      event.stopPropagation();
      this.togglePopover('plugins');
    });
    this.el.addEventListener('paste', (event) => {
      const files = [...(event.clipboardData?.files || [])];
      if (files.length) {
        event.preventDefault();
        this.addFiles(files);
      }
    });
    this.el.addEventListener('dragover', (event) => {
      event.preventDefault();
      this.el.classList.add('dragover');
    });
    this.el.addEventListener('dragleave', (event) => {
      if (!this.el.contains(event.relatedTarget)) this.el.classList.remove('dragover');
    });
    this.el.addEventListener('drop', (event) => {
      event.preventDefault();
      this.el.classList.remove('dragover');
      const files = [...(event.dataTransfer?.files || [])];
      if (files.length) this.addFiles(files);
    });
    this.attachRoot.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-remove-attachment]');
      if (btn) this.removeAttachment(btn.dataset.removeAttachment);
    });
    document.addEventListener('click', (event) => {
      if (!this.popoverKind) return;
      if (event.target.closest('[data-popover]') || event.target.closest('[data-model-toggle]') || event.target.closest('[data-plugin-toggle]') || event.target.closest('[data-thinking-toggle]')) return;
      this.closePopover();
    }, { signal });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && this.popoverKind) {
        event.stopPropagation();
        this.closePopover();
      }
    }, { signal });
  }

  autoGrow() {
    this.input.style.height = 'auto';
    this.input.style.height = `${Math.min(210, this.input.scrollHeight)}px`;
  }

  refreshHeader() {
    const provider = providerById(this.providerId);
    const label = this.model || provider?.model || '选择模型';
    if (this.modelLabel) {
      this.modelLabel.textContent = label;
      this.modelLabel.title = provider ? `${provider.name} · ${this.model || '默认'}` : label;
    }
    if (this.thinkingLabel) this.thinkingLabel.textContent = thinkingById(this.thinking).label;
    if (this.pluginLabel) this.pluginLabel.textContent = '插件';
  }

  refreshSendState() {
    if (!this.sendBtn) return;
    if (this.streaming) {
      this.sendBtn.disabled = false;
      this.sendBtn.classList.add('stop');
      this.sendBtn.innerHTML = icon('stop', 16);
      this.sendBtn.title = '停止生成';
      this.sendBtn.setAttribute('aria-label', '停止生成');
      return;
    }
    this.sendBtn.classList.remove('stop');
    this.sendBtn.innerHTML = icon('arrow-up', 18);
    this.sendBtn.title = '发送';
    this.sendBtn.setAttribute('aria-label', '发送');
    const hasText = Boolean(this.input?.value.trim());
    const hasFiles = this.attachments.length > 0;
    const prepping = this.attachments.some((a) => a.status === 'uploading' || a.status === 'error');
    this.sendBtn.disabled = this.busy || prepping || (!hasText && !hasFiles);
  }

  setStreaming(value) {
    this.streaming = Boolean(value);
    this.refreshSendState();
  }

  setBusy(value, label = '') {
    this.busy = Boolean(value);
    this.busyLabel = label;
    if (this.input) this.input.disabled = this.busy;
    this.sendBtn.disabled = this.busy;
    this.refreshSendState();
    if (this.busy) {
      this.sendBtn.innerHTML = '<span class="loading-square" style="background:#fff"></span>';
    }
  }

  setBusyLabel(label) {
    this.busyLabel = label;
  }

  async submit() {
    if (this.streaming) { this.onStop?.(); return; }
    if (this.busy) return;
    if (!this.providerId) {
      toast('先在设置中添加一个提供商', { type: 'default' });
      this.ctx?.navigate?.('#/settings');
      return;
    }
    if (this.attachments.some((a) => a.status === 'uploading')) {
      toast('附件仍在上传，请稍候', { type: 'default' });
      return;
    }
    if (this.attachments.some((a) => a.status === 'error')) {
      toast('请先移除上传失败的附件', { type: 'error' });
      return;
    }
    const text = this.input.value.trim();
    const ready = this.attachments.filter((a) => a.status === 'ready');
    const hasFiles = this.mode === 'home' ? this.attachments.length > 0 : ready.length > 0;
    if (!text && !hasFiles) return;
    this.setBusy(true);
    try {
      if (this.mode === 'home') {
        await this.onSend({ text, files: this.attachments.map((a) => a), attachments: [] });
      } else {
        await this.onSend({ text, files: [], attachments: ready.map((a) => a.meta).filter(Boolean) });
      }
      this.clear();
    } catch (err) {
      if (!this.destroyed) toast(err.message || '发送失败', { type: 'error' });
    } finally {
      if (!this.destroyed) {
        this.busy = false;
        this.setBusy(false);
        this.refreshSendState();
      }
    }
  }

  submitNow(text) {
    if (this.streaming) return;
    this.input.value = text;
    this.input.focus();
    this.autoGrow();
    this.refreshSendState();
    this.submit();
  }

  clear() {
    if (!this.input) return;
    this.input.value = '';
    this.input.style.height = 'auto';
    this.clearAttachments();
    this.refreshSendState();
  }

  focus() {
    if (this.destroyed) return;
    requestAnimationFrame(() => this.input?.focus());
  }

  getPluginIds() {
    return [...this.pluginIds];
  }

  syncDefaults() {
    const provider = providerById(state.draft.providerId) || defaultProvider();
    this.providerId = provider?.id || '';
    this.model = state.draft.model || provider?.model || provider?.models?.[0] || '';
    this.pluginIds = [...(state.draft.pluginIds || enabledPluginIds())];
    this.thinking = state.settings?.context?.thinking || state.draft.thinking || 'standard';
    if (this.fastDisabled && this.thinking === 'fast') this.thinking = 'standard';
    this.refreshHeader();
  }

  /* ------------------------------ attachments ---------------------------- */

  addFiles(files) {
    if (!files.length) return;
    const remaining = Math.max(0, 6 - this.attachments.length);
    if (!remaining) { toast('每条消息最多 6 个附件', { type: 'default' }); return; }
    for (const file of files.slice(0, remaining)) {
      if (file.size > 20 * 1024 * 1024) {
        toast(`「${file.name}」超过 20MB 上限`, { type: 'error' });
        continue;
      }
      const item = {
        id: uid('att-'),
        name: file.name,
        size: file.size,
        mime: file.type || 'application/octet-stream',
        file,
        status: this.mode === 'chat' ? 'uploading' : 'local',
        previewUrl: file.type?.startsWith('image/') ? URL.createObjectURL(file) : '',
        meta: null
      };
      this.attachments.push(item);
      if (this.mode === 'chat' && this.conversation) this.uploadItem(item);
    }
    this.renderAttachments();
    this.refreshSendState();
  }

  async uploadItem(item) {
    try {
      const { attachment } = await uploadAttachment(this.conversation.id, item.file);
      item.meta = attachment;
      item.status = 'ready';
      this.renderAttachments();
      this.refreshSendState();
    } catch (err) {
      item.status = 'error';
      this.renderAttachments();
      this.refreshSendState();
      toast(`附件上传失败：${err.message}`, { type: 'error' });
    }
  }

  removeAttachment(id) {
    const item = this.attachments.find((a) => a.id === id);
    if (item?.previewUrl) URL.revokeObjectURL(item.previewUrl);
    this.attachments = this.attachments.filter((a) => a.id !== id);
    this.renderAttachments();
    this.refreshSendState();
  }

  clearAttachments() {
    for (const item of this.attachments) if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
    this.attachments = [];
    this.renderAttachments();
  }

  renderAttachments() {
    if (!this.attachRoot) return;
    this.attachRoot.classList.toggle('hidden', !this.attachments.length);
    this.attachRoot.innerHTML = this.attachments.map((item) => `
      <span class="attachment-chip ${item.status === 'uploading' ? 'pending' : ''}" title="${esc(item.name)}">
        ${item.previewUrl ? `<img src="${esc(item.previewUrl)}" alt="" />` : icon(item.mime?.startsWith('image/') ? 'image' : 'file', 14)}
        <span class="name">${esc(item.name)}</span>
        <span class="mini">${item.status === 'uploading' ? '上传中' : item.status === 'error' ? '失败' : ''}</span>
        <button class="remove" data-remove-attachment="${esc(item.id)}" aria-label="移除附件">${icon('x', 11)}</button>
      </span>`).join('');
  }

  /* ------------------------------- popovers ------------------------------ */

  togglePopover(kind) {
    if (this.popoverKind === kind) this.closePopover();
    else this.openPopover(kind);
  }

  openPopover(kind) {
    this.closePopover();
    this.popoverKind = kind;
    const html = kind === 'model'
      ? this.modelPopoverHtml()
      : kind === 'thinking'
        ? this.thinkingPopoverHtml()
        : this.pluginPopoverHtml();
    const wrapper = document.createElement('div');
    wrapper.className = 'composer-popover';
    wrapper.setAttribute('data-popover', kind);
    wrapper.innerHTML = html;
    this.el.appendChild(wrapper);
    const rect = wrapper.getBoundingClientRect();
    if (rect.top < 70) {
      wrapper.style.maxHeight = `${Math.max(180, rect.bottom - 70)}px`;
    }
    this.el.querySelector('[data-model-toggle]')?.setAttribute('aria-expanded', String(kind === 'model'));
    this.el.querySelector('[data-thinking-toggle]')?.setAttribute('aria-expanded', String(kind === 'thinking'));
    this.el.querySelector('[data-plugin-toggle]')?.setAttribute('aria-expanded', String(kind === 'plugins'));
    if (kind === 'model') this.bindModelPopover(wrapper);
    else if (kind === 'thinking') this.bindThinkingPopover(wrapper);
    else this.bindPluginPopover(wrapper);
    wrapper.querySelector('[data-close-popover]')?.addEventListener('click', () => this.closePopover());
    wrapper.querySelector('[data-open-settings]')?.addEventListener('click', (event) => {
      event.stopPropagation();
      this.closePopover();
      this.ctx.navigate('#/settings');
    });
    wrapper.addEventListener('click', (event) => event.stopPropagation());
  }

  closePopover() {
    if (!this.popoverKind) return;
    this.el?.querySelector('[data-popover]')?.remove();
    this.popoverKind = null;
    this.el?.querySelector('[data-model-toggle]')?.setAttribute('aria-expanded', 'false');
    this.el?.querySelector('[data-thinking-toggle]')?.setAttribute('aria-expanded', 'false');
    this.el?.querySelector('[data-plugin-toggle]')?.setAttribute('aria-expanded', 'false');
  }

  modelPopoverHtml() {
    const providers = state.settings?.providers || [];
    const groups = providers.map((provider) => {
      const models = provider.models?.length ? provider.models : (provider.model ? [provider.model] : []);
      if (!models.length) models.push('');
      const rows = models.map((model) => {
        const active = provider.id === this.providerId && model === this.model;
        return `<button class="popover-option ${active ? 'active' : ''}" data-model-provider="${esc(provider.id)}" data-model-name="${esc(model)}">
          <span class="check">${active ? '✓' : ''}</span>
          <span>${esc(model || '默认模型')}</span>
          ${active ? '<span class="option-meta">当前</span>' : ''}
        </button>`;
      }).join('');
      return `<div class="popover-section">
        <div class="popover-group-label">${esc(provider.name)}${provider.hasKey ? '' : ' · 未配置 Key'}</div>
        ${rows}
      </div>`;
    }).join('');
    return `<div class="popover-head">
      <span class="popover-title">模型</span>
      <button class="icon-btn small" data-close-popover aria-label="关闭">${icon('x', 14)}</button>
    </div>
    ${groups || '<div class="popover-note">还没有提供商。</div>'}
    <div class="popover-footer">
      <button class="btn btn-outline btn-sm" data-open-settings>管理 API</button>
      <span class="mini">${providers.length} 个提供商</span>
    </div>`;
  }

  bindModelPopover(wrapper) {
    wrapper.querySelectorAll('[data-model-provider]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const providerId = btn.dataset.modelProvider;
        const model = btn.dataset.modelName;
        this.providerId = providerId;
        this.model = model;
        if (this.mode === 'chat' && this.conversation) {
          this.conversation.providerId = providerId;
          this.conversation.model = model;
          if (state.currentConversation?.id === this.conversation.id) {
            state.currentConversation.providerId = providerId;
            state.currentConversation.model = model;
          }
          try {
            await api(`/api/conversations/${this.conversation.id}`, { method: 'PATCH', body: { providerId, model } });
          } catch (err) {
            toast(`切换模型失败：${err.message}`, { type: 'error' });
          }
        } else {
          state.draft.providerId = providerId;
          state.draft.model = model;
        }
        state.settings.activeProviderId = providerId;
        state.settings.activeModel = model;
        api('/api/settings', { method: 'PUT', body: { activeProviderId: providerId, activeModel: model } }).catch(() => {});
        this.refreshHeader();
        this.closePopover();
        if (this.mode === 'chat') window.dispatchEvent(new CustomEvent('cuti:chat-model-changed'));
      });
    });
  }

  thinkingPopoverHtml() {
    return `<div class="popover-head">
      <span class="popover-title">思考难度</span>
      <button class="icon-btn small" data-close-popover aria-label="关闭">${icon('x', 14)}</button>
    </div>
    <div class="thinking-options">
      ${THINKING_LEVELS.map((level) => {
        const disabled = this.fastDisabled && level.id === 'fast';
        return `<button class="thinking-option ${this.thinking === level.id ? 'active' : ''}" data-thinking-level="${level.id}" ${disabled ? 'disabled aria-disabled="true"' : ''}>
          <span class="thinking-mark">${icon(level.id === 'fast' ? 'zap' : level.id === 'deep' ? 'sparkles' : 'brain', 17)}</span>
          <span class="thinking-copy"><strong>${level.label}</strong><small>${disabled ? '创作模式不使用快速挡位' : level.hint}</small></span>
          <span class="check">${this.thinking === level.id ? '✓' : ''}</span>
        </button>`;
      }).join('')}
    </div>`;
  }

  bindThinkingPopover(wrapper) {
    wrapper.querySelectorAll('[data-thinking-level]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        this.thinking = btn.dataset.thinkingLevel;
        state.draft.thinking = this.thinking;
        if (!state.settings.context) state.settings.context = {};
        state.settings.context.thinking = this.thinking;
        api('/api/settings', { method: 'PUT', body: { context: { thinking: this.thinking } } }).catch(() => {});
        this.refreshHeader();
        this.closePopover();
      });
    });
  }

  pluginPopoverHtml() {
    const catalog = state.plugins?.catalog || [];
    const toolSections = state.plugins?.sections?.tools || [];
    const skillSections = state.plugins?.sections?.skills || [];
    const option = (item, meta = item.source) => {
      const active = this.pluginIds.includes(item.id);
      return `<button class="popover-option plugin-picker-option ${active ? 'active' : ''}" data-plugin-id="${esc(item.id)}" data-search-text="${esc(`${item.name} ${item.description || ''} ${item.tags?.join(' ') || ''}`.toLowerCase())}">
        <span class="check">${active ? '✓' : ''}</span>
        <span class="plugin-picker-logo">${brandLogo(item, 15)}</span>
        <span>${esc(item.name)}</span>
        <span class="option-meta">${esc(meta || '')}</span>
      </button>`;
    };
    const groups = (type, defs) => defs.map((section) => {
      const items = catalog.filter((item) => item.type === type && item.section === section.id);
      if (!items.length) return '';
      return `<div class="popover-section">
        <div class="popover-group-label">${esc(section.name)}</div>
        ${items.map((item) => option(item)).join('')}
      </div>`;
    }).join('');
    return `<div class="popover-head">
      <span class="popover-title">工具与技能</span>
      <button class="icon-btn small" data-close-popover aria-label="关闭">${icon('x', 14)}</button>
    </div>
    <div class="popover-head" style="border-bottom:1px solid var(--line-soft);padding:8px 12px;position:static">
      <input class="input input-sm" data-plugin-search placeholder="搜索工具或技能" style="border-width:1px" />
    </div>
    <div data-plugin-rows>
      ${groups('tool', toolSections)}
      ${groups('skill', skillSections)}
    </div>
    <div class="popover-footer">
      <button class="btn btn-outline btn-sm" data-open-settings>管理插件</button>
      <button class="btn btn-sm" data-close-popover>完成</button>
    </div>`;
  }

  bindPluginPopover(wrapper) {
    wrapper.querySelectorAll('[data-plugin-id]').forEach((btn) => {
      btn.addEventListener('click', () => this.togglePlugin(btn.dataset.pluginId, btn));
    });
    const search = wrapper.querySelector('[data-plugin-search]');
    search?.addEventListener('input', () => {
      const q = search.value.trim().toLowerCase();
      wrapper.querySelectorAll('[data-plugin-id]').forEach((btn) => {
        const match = !q || (btn.dataset.searchText || '').includes(q) || btn.textContent.toLowerCase().includes(q);
        btn.classList.toggle('hidden', !match);
      });
    });
    search?.focus();
  }

  togglePlugin(id, btn) {
    const has = this.pluginIds.includes(id);
    if (has) this.pluginIds = this.pluginIds.filter((item) => item !== id);
    else this.pluginIds.push(id);
    btn.classList.toggle('active', !has);
    btn.querySelector('.check').textContent = !has ? '✓' : '';
    this.refreshHeader();
    if (this.mode === 'chat' && this.conversation) {
      this.conversation.pluginIds = [...this.pluginIds];
      if (state.currentConversation?.id === this.conversation.id) state.currentConversation.pluginIds = [...this.pluginIds];
      api(`/api/conversations/${this.conversation.id}`, { method: 'PATCH', body: { pluginIds: this.pluginIds } })
        .catch((err) => toast(`保存插件选择失败：${err.message}`, { type: 'error' }));
    } else {
      state.draft.pluginIds = [...this.pluginIds];
    }
  }

  destroy() {
    this.destroyed = true;
    this.abortController.abort();
    for (const item of this.attachments) if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
    this.attachments = [];
    this.container.innerHTML = '';
  }
}
