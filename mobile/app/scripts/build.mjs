import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(HERE, '..');
const ROOT = path.resolve(APP, '..', '..');
const WWW = path.join(APP, 'www');
const NODE = path.join(WWW, 'nodejs');

function rm(target) {
  fs.rmSync(target, { recursive: true, force: true });
}

function copy(source, dest) {
  fs.cpSync(source, dest, { recursive: true, force: true });
}

rm(WWW);
fs.mkdirSync(WWW, { recursive: true });
fs.mkdirSync(path.join(NODE, 'mobile'), { recursive: true });

// The Node.js project is copied as-is.  It uses only Node built-ins.
copy(path.join(ROOT, 'server.js'), path.join(NODE, 'server.js'));
copy(path.join(ROOT, 'lib'), path.join(NODE, 'lib'));
copy(path.join(ROOT, 'public'), path.join(NODE, 'public'));
copy(path.join(ROOT, 'mobile', 'main.js'), path.join(NODE, 'mobile', 'main.js'));

const rootPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const nodePkg = {
  name: 'cuti-node-runtime',
  version: rootPkg.version || '1.0.0',
  private: true,
  type: 'module',
  main: 'mobile/main.js',
  description: 'Embedded Cuti Node.js runtime'
};
fs.writeFileSync(path.join(NODE, 'package.json'), JSON.stringify(nodePkg, null, 2), 'utf8');

copy(path.join(APP, 'src', 'index.html'), path.join(WWW, 'index.html'));
await build({
  entryPoints: [path.join(APP, 'src', 'main.js')],
  bundle: true,
  outfile: path.join(WWW, 'app.js'),
  format: 'iife',
  platform: 'browser',
  target: ['es2020'],
  logLevel: 'info'
});

const files = [];
function count(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) count(full);
    else files.push(full);
  }
}
count(WWW);
const bytes = files.reduce((total, file) => total + fs.statSync(file).size, 0);
console.log(`[cuti] web assets: ${files.length} files, ${(bytes / 1024 / 1024).toFixed(1)} MB`);
console.log(`[cuti] output: ${WWW}`);
