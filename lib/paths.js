import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PUBLIC_DIR = path.join(ROOT, 'public');
export const DATA_DIR = process.env.CUTI_DATA_DIR
  ? path.resolve(process.env.CUTI_DATA_DIR)
  : path.join(ROOT, 'data');
export const CONVERSATIONS_DIR = path.join(DATA_DIR, 'conversations');
export const RUNS_DIR = path.join(DATA_DIR, 'runs');
export const TMP_DIR = path.join(DATA_DIR, 'tmp');
export const DECKS_DIR = path.join(DATA_DIR, 'decks');
export const RESEARCH_DIR = path.join(DATA_DIR, 'research');
// GitHub 完整技能统一落盘到这里：data/skills/<skill-id>/SKILL.md + 附件。
export const SKILLS_DIR = path.join(DATA_DIR, 'skills');
export const DEFAULT_WORKSPACE_ROOT = process.env.CUTI_WORKSPACE_ROOT
  ? path.resolve(process.env.CUTI_WORKSPACE_ROOT)
  : path.join(ROOT, 'workspaces');
export const STUDIO_DIR_NAME = '_studio';

// 版本号唯一来源：package.json 的 version 字段。
function readVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    return typeof pkg.version === 'string' && pkg.version.trim() ? pkg.version.trim() : '0.0.0';
  } catch {
    return '0.0.0';
  }
}

export const VERSION = readVersion();

export function ensureDirs() {
  for (const dir of [
    DATA_DIR, CONVERSATIONS_DIR, RUNS_DIR, TMP_DIR, DECKS_DIR, RESEARCH_DIR, SKILLS_DIR,
    DEFAULT_WORKSPACE_ROOT, path.join(DEFAULT_WORKSPACE_ROOT, STUDIO_DIR_NAME)
  ]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}
