import { Nodejs } from '@capawesome/capacitor-nodejs';

const statusEl = document.getElementById('status');
const errorEl = document.getElementById('error');
let navigated = false;

function setStatus(text) {
  if (statusEl) statusEl.textContent = text;
}

function fail(err) {
  const message = err?.message || String(err || '启动失败');
  if (errorEl) errorEl.textContent = message;
  setStatus('启动失败');
  console.error('[Cuti] mobile shell:', err);
}

function openWorkbench(url) {
  if (!url || navigated) return;
  navigated = true;
  setStatus('正在打开工作台…');
  // The Node server sets an HttpOnly cookie from the token query on first load.
  window.location.replace(url);
}

function payloadUrl(args) {
  const first = Array.isArray(args) ? args[0] : args;
  if (typeof first === 'string') return first;
  return first?.url || first?.openUrl || '';
}

async function announceAppReady() {
  try {
    await Nodejs.send({ eventName: 'app-ready', args: [] });
  } catch { /* Node may still be starting */ }
}

async function boot() {
  try {
    await Nodejs.addListener('message', (event) => {
      if (event?.eventName === 'server-ready') openWorkbench(payloadUrl(event.args));
    });
    await Nodejs.addListener('ready', () => {
      setStatus('Node.js 已就绪，正在启动本地服务…');
      announceAppReady();
    });

    try {
      await Nodejs.start();
    } catch (err) {
      if (!/NODE_ALREADY_RUNNING/i.test(String(err))) throw err;
    }

    try {
      const ready = await Nodejs.isReady();
      if (ready?.ready) {
        setStatus('Node.js 已就绪，正在启动本地服务…');
        await announceAppReady();
      }
    } catch { /* the ready event will handle it */ }

    // Fallback: if the message was emitted before the listener attached, ask
    // the Node side to announce again.
    setTimeout(announceAppReady, 1800);
    setTimeout(announceAppReady, 4500);
  } catch (err) {
    fail(err);
  }
}

boot();
