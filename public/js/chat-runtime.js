import { streamSSE } from './api.js';

/*
 * Keeps AI runs alive outside the chat view.
 *
 * The SSE connection is owned by this module instead of the view. Navigating to
 * another page only unsubscribes the view; the generation keeps running, and
 * the sidebar can still show which conversations are active. Returning to the
 * conversation attaches to the same live run again.
 */

const runs = new Map();
const globalListeners = new Set();

function activeIds() {
  return [...runs.keys()];
}

function notifyGlobal(type, detail = {}) {
  const payload = { type, ids: activeIds(), ...detail };
  for (const fn of [...globalListeners]) {
    try { fn(payload); } catch (err) { console.error('[Cuti] chat runtime listener failed:', err); }
  }
  try {
    window.dispatchEvent(new CustomEvent('cuti:active-chats-changed', { detail: payload }));
  } catch { /* noop */ }
}

function emit(run, event, data) {
  for (const fn of [...run.listeners]) {
    try { fn(event, data, run); } catch (err) { console.error('[Cuti] chat listener failed:', err); }
  }
}

function liveRound(run, index) {
  const live = run.live;
  if (!live) return null;
  const numeric = Number(index);
  const target = Number.isFinite(numeric)
    ? numeric
    : (live.rounds.length ? live.rounds[live.rounds.length - 1].index : 1);
  let round = live.rounds.find((item) => item.index === target);
  if (!round) {
    round = { index: target, text: '', reasoning: '', toolIds: [] };
    live.rounds.push(round);
  }
  return round;
}

function handleEvent(run, event, data) {
  if (run.finalized) return;
  const live = run.live;
  if (live) {
    if (event === 'delta') {
      const round = liveRound(run, data.round);
      if (round) round.text += data.text || '';
      live.content += data.text || '';
    } else if (event === 'reasoning') {
      const round = liveRound(run, data.round);
      if (round) round.reasoning += data.text || '';
      live.reasoning += data.text || '';
    } else if (event === 'tool') {
      const round = liveRound(run, data.round);
      const tool = {
        id: data.id || `tool-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        name: data.name,
        label: data.label || '',
        args: data.args || {},
        rawArgs: data.rawArgs || '',
        status: 'running',
        ts: new Date().toISOString()
      };
      live.toolCalls.push(tool);
      if (round && !round.toolIds.includes(tool.id)) round.toolIds.push(tool.id);
    } else if (event === 'tool_result') {
      const tool = live.toolCalls.find((item) => item.id === data.id);
      if (tool) {
        tool.status = data.status || 'done';
        tool.result = data.result || '';
        tool.duration = data.duration;
      }
    } else if (event === 'file') {
      live.files = live.files || [];
      if (data.path) {
        const existing = live.files.find((file) => file.path === data.path);
        if (existing) Object.assign(existing, data);
        else live.files.push(data);
      }
    } else if (event === 'warning') {
      live.warnings = live.warnings || [];
      live.warnings.push(data.message);
    } else if (event === 'usage') {
      live.usage = data.usage;
    } else if (event === 'error') {
      live.error = data.message || '生成失败';
    }
  }

  if (event === 'title' && data?.title) {
    run.title = data.title;
    try {
      window.dispatchEvent(new CustomEvent('cuti:conversation-updated', { detail: { id: run.conversationId, title: data.title } }));
    } catch { /* noop */ }
  } else if (event === 'meta') {
    run.meta = data;
  } else if (event === 'done') {
    run.donePayload = data;
    return;
  }
  emit(run, event, data);
}

function finalize(run) {
  if (run.finalized) return;
  run.finalized = true;
  if (run.donePayload) {
    emit(run, 'done', run.donePayload);
  } else if (run.aborted || run.userStopped) {
    emit(run, 'stopped', {});
  } else {
    emit(run, 'ended', { message: run.transportError || '' });
  }
  runs.delete(run.conversationId);
  if (run.donePayload) {
    try {
      window.dispatchEvent(new CustomEvent('cuti:conversation-updated', {
        detail: { id: run.conversationId, title: run.donePayload?.conversation?.title || run.title || '' }
      }));
    } catch { /* noop */ }
  }
  notifyGlobal('end', { conversationId: run.conversationId });
}

async function execute(run) {
  try {
    await streamSSE('/api/chat', run.body, {
      signal: run.controller.signal,
      onEvent: (event, data) => handleEvent(run, event, data)
    });
  } catch (err) {
    if (err.name === 'AbortError' || run.controller.signal.aborted) {
      run.aborted = true;
    } else {
      run.transportError = err.message || '网络错误';
      if (run.live) run.live.error = run.transportError;
      emit(run, 'transport-error', { message: run.transportError });
    }
  } finally {
    finalize(run);
  }
}

export function activeChatIds() {
  return activeIds();
}

export function isChatActive(conversationId) {
  return runs.has(conversationId);
}

export function getChatRun(conversationId) {
  return runs.get(conversationId) || null;
}

export function onActiveChatsChanged(fn) {
  globalListeners.add(fn);
  return () => globalListeners.delete(fn);
}

export function subscribeChatRun(conversationId, fn) {
  const run = runs.get(conversationId);
  if (!run) return () => {};
  run.listeners.add(fn);
  return () => run.listeners.delete(fn);
}

export function startChatRun({ conversation, live, body }) {
  const id = conversation.id;
  const existing = runs.get(id);
  if (existing) return existing;
  const run = {
    conversationId: id,
    conversation,
    live,
    body,
    controller: new AbortController(),
    listeners: new Set(),
    startedAt: Date.now(),
    title: conversation.title || '',
    donePayload: null,
    transportError: '',
    userStopped: false,
    aborted: false,
    finalized: false
  };
  runs.set(id, run);
  notifyGlobal('start', { conversationId: id, title: run.title });
  execute(run);
  return run;
}

export function stopChatRun(conversationId) {
  const run = runs.get(conversationId);
  if (!run) return;
  run.userStopped = true;
  try { run.controller.abort(); } catch { /* noop */ }
}
