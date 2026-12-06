import {
  getTasks, updateTask, markTaskDone, createConversation, addNotification, getSettings, defaultPluginIds
} from './store.js';
import { runChat } from './agent.js';
import { stripMarkdown, truncate, now } from './util.js';

let timer = null;
let ticking = false;

export function startScheduler() {
  if (timer) return;
  setTimeout(() => tick().catch(() => {}), 4000);
  timer = setInterval(() => tick().catch(() => {}), 30000);
  if (timer.unref) timer.unref();
  console.log('[Cuti] 定时任务调度器已启动');
}

export async function tick() {
  if (ticking) return;
  ticking = true;
  try {
    const tasks = getTasks().items.filter((task) => task.enabled !== false && !task.running && task.nextRun);
    for (const task of tasks) {
      if (new Date(task.nextRun).getTime() > Date.now()) continue;
      await runTask(task);
    }
  } finally {
    ticking = false;
  }
}

export async function runTask(task) {
  const settings = getSettings();
  const running = updateTask(task.id, { running: true, lastError: '' });
  if (!running) return null;
  const conversation = createConversation({
    title: `[定时] ${task.title}`.slice(0, 40),
    providerId: task.providerId || settings.activeProviderId,
    model: task.model || settings.activeModel,
    pluginIds: defaultPluginIds()
  });
  try {
    const userText = [
      `这是一个定时任务「${task.title}」。`,
      `执行时间：${new Date().toLocaleString('zh-CN', { hour12: false })}`,
      '',
      task.prompt,
      '',
      '请直接执行任务并给出结果。如果需要写入文件，请保存在当前工作区；需要交付给用户的文件，请用 send_file 发送。'
    ].join('\n');
    const { assistant } = await runChat({
      conversation,
      userText,
      emit: () => {}
    });
    const finalText = assistant.answer || assistant.content || '';
    markTaskDone(task.id, {
      result: assistant.error ? `执行失败：${assistant.error}` : finalText,
      conversationId: conversation.id
    });
    addNotification({
      title: assistant.error ? `定时任务失败：${task.title}` : `定时任务已完成：${task.title}`,
      body: truncate(stripMarkdown(assistant.error || finalText), 260),
      type: 'task',
      conversationId: conversation.id,
      meta: { taskId: task.id }
    });
    return conversation;
  } catch (err) {
    markTaskDone(task.id, { result: `执行失败：${err.message}` });
    addNotification({
      title: `定时任务失败：${task.title}`,
      body: truncate(err.message, 260),
      type: 'task',
      conversationId: conversation.id,
      meta: { taskId: task.id }
    });
    return null;
  }
}
