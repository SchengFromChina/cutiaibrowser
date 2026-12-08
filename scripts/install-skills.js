/**
 * 把技能库中的 GitHub 技能预装到本地 data/skills/。
 *
 * 用法：
 *   npm run skills:install
 *   npm run skills:install -- --force
 *   npm run skills:install -- --only=office-docx,eng-code-review
 *
 * 运行时 use_skill 只读本地目录，不会联网；只有这个脚本和插件页的
 * 「下载到本地 / 更新本地技能」按钮会访问 GitHub。
 */

import { SKILLS } from '../lib/skill-catalog.js';
import { githubSourceFor } from '../lib/skill-sources.js';
import { installSkill, skillInstallStatus, SKILLS_DIR } from '../lib/skill-store.js';

const args = process.argv.slice(2);
const force = args.includes('--force');
const onlyArg = args.find((arg) => arg.startsWith('--only='));
const only = onlyArg
  ? new Set(onlyArg.slice('--only='.length).split(',').map((value) => value.trim()).filter(Boolean))
  : null;

const targets = SKILLS.filter((item) => {
  if (item.type !== 'skill' || !githubSourceFor(item)) return false;
  if (only && !only.has(item.id)) return false;
  return true;
});

console.log(`本地技能目录：${SKILLS_DIR}`);
console.log(`待处理技能：${targets.length} 个${force ? '（强制更新）' : '（已有本地副本则跳过）'}`);

let installed = 0;
let skipped = 0;
const failed = [];

for (const [index, item] of targets.entries()) {
  const prefix = `[${index + 1}/${targets.length}] ${item.id}`;
  const status = skillInstallStatus(item);
  if (status.installed && !force) {
    skipped += 1;
    console.log(`${prefix}  跳过（本地已有 ${status.files || '—'} 个文件）`);
    continue;
  }
  try {
    const fresh = await installSkill(item, { force });
    installed += 1;
    console.log(`${prefix}  完成：${fresh.files} 个文件，${(fresh.bytes / 1024).toFixed(0)} KB${fresh.version ? `，v${fresh.version}` : ''}`);
  } catch (err) {
    failed.push({ id: item.id, message: err.message });
    console.log(`${prefix}  失败：${err.message}`);
  }
}

console.log('');
console.log(`完成：新安装 ${installed} 个，跳过 ${skipped} 个，失败 ${failed.length} 个。`);
if (failed.length) {
  for (const entry of failed) console.log(`- ${entry.id}：${entry.message}`);
  process.exitCode = 1;
}
