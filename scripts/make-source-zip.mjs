// Builds uniforms-inventory-v<version>-source.zip in the app folder: the source only, without node_modules, dist,
// data, backups, screenshots (v4.3.0), the Antigravity folder or earlier zips.   node scripts/make-source-zip.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const major = pkg.version.split('.').slice(0, 2).join('.');
// v4.2.0: the full version in the name (uniforms-inventory-v4.2.0-source.zip)
const out = path.join(root, `uniforms-inventory-v${pkg.version}-source.zip`);
void major;
const SKIP = new Set(['node_modules', 'dist', 'data', 'backups', 'Antigravity', '.git', 'logs']);
const zip = new JSZip();
let n = 0;
function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, e.name);
    const rel = path.relative(root, abs).split(path.sep).join('/');
    if (e.isDirectory()) {
      if (SKIP.has(e.name) || e.name.startsWith('_backup_') || e.name.startsWith('screenshots') || /^uniforms-inventory-v[\d.]+-source$/.test(e.name)) continue;
      walk(abs);
    } else if (!/\.zip$/i.test(e.name) && !/^\.env$/.test(e.name) && !/^\.session/.test(e.name) && !(dir === root && /\.xlsx$/i.test(e.name))) {
      zip.file(rel, fs.readFileSync(abs));
      n++;
    }
  }
}
walk(root);
fs.writeFileSync(out, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 } }));
console.log(`${path.basename(out)}: ${n} files, ${(fs.statSync(out).size / 1024 / 1024).toFixed(1)} MB`);
