import fs from 'node:fs';
import path from 'node:path';
import { RUNS_DIR } from './paths.js';
import { now, truncate } from './util.js';

/*
 * Mobile processes are killed frequently.  A run is checkpointed after every
 * tool call and at most once per second, so reopening the app can show what was
 * already produced and let the user ask the model to continue.
 */

const MAX_TEXT = 240000;
const MAX_TOOLS = 200;

function runFile(conversationId) {
  return path.join(RUNS_DIR, `${String(conversationId || '').replace(/[^a-zA-Z0-9_-]/g, '_')}.json`);
}

export function saveRunCheckpoint(run) {
  if (!run?.conversationId) return;
  const data = {
    version: 1,
    conversationId: run.conversationId,
    title: String(run.title || ''),
    status: run.status || 'running',
    startedAt: run.startedAt || now(),
    updatedAt: now(),
    partialContent: truncate(run.partialContent || '', MAX_TEXT),
    partialReasoning: truncate(run.partialReasoning || '', MAX_TEXT),
    toolCalls: (run.toolCalls || []).slice(-MAX_TOOLS).map((tool) => ({
      ...tool,
      result: truncate(tool?.result || '', 3000)
    })),
    files: (run.files || []).slice(-MAX_TOOLS),
    warnings: (run.warnings || []).slice(-50),
    error: String(run.error || ''),
    lastEventSeq: Number(run.lastEventSeq) || 0
  };
  try {
    fs.mkdirSync(RUNS_DIR, { recursive: true });
    fs.writeFileSync(runFile(run.conversationId), JSON.stringify(data, null, 2), 'utf8');
  } catch { /* checkpoint must never break a run */ }
}

export function loadRunCheckpoint(conversationId) {
  try {
    const file = runFile(conversationId);
    if (!fs.existsSync(file)) return null;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

export function removeRunCheckpoint(conversationId) {
  try {
    fs.rmSync(runFile(conversationId), { force: true });
  } catch { /* ignore */ }
}

export function listRecoverableRuns() {
  let files = [];
  try {
    files = fs.readdirSync(RUNS_DIR).filter((name) => name.endsWith('.json'));
  } catch {
    return [];
  }
  const items = [];
  for (const file of files) {
    try {
      const data = JSON.parse(fs.readFileSync(path.join(RUNS_DIR, file), 'utf8'));
      if (!data?.conversationId) continue;
      if (data.status === 'running' || data.status === 'interrupted') {
        items.push({ ...data, status: 'interrupted' });
      }
    } catch { /* ignore */ }
  }
  items.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  return items;
}

export function markRunningAsInterrupted() {
  const items = listRecoverableRuns();
  for (const item of items) {
    saveRunCheckpoint({ ...item, status: 'interrupted' });
  }
  return items;
}

export function dismissRunCheckpoint(conversationId) {
  removeRunCheckpoint(conversationId);
}

export function cleanupOldCheckpoints(days = 7) {
  const cutoff = Date.now() - Math.max(1, days) * 24 * 60 * 60 * 1000;
  let removed = 0;
  try {
    for (const file of fs.readdirSync(RUNS_DIR)) {
      if (!file.endsWith('.json')) continue;
      const full = path.join(RUNS_DIR, file);
      try {
        if (fs.statSync(full).mtimeMs < cutoff) {
          fs.rmSync(full, { force: true });
          removed += 1;
        }
      } catch { /* ignore */ }
    }
  } catch { /* ignore */ }
  return removed;
}
