// Builds the single-file offline demo: Uniforms-Inventory-v4.4.2-DEMO.html in the app folder.
//   node demo-build/build.mjs
// Reads demo-build/snapshot/db.json (a copy of data/db.json; the live file is never opened for writing),
// bundles the web app and the server code into one page, and embeds the snapshot.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import react from '@vitejs/plugin-react';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, '..');
const OUT = path.join(ROOT, 'Uniforms-Inventory-v4.4.2-DEMO.html');
const SNAP = path.join(here, 'snapshot', 'db.json');
const shim = (f) => path.join(here, 'shims', f);
const serverLog = path.join(ROOT, 'server', 'log.js');

const redirect = {
  name: 'demo-redirect',
  enforce: 'pre',
  resolveId(source, importer) {
    if (importer && source.startsWith('.') && path.resolve(path.dirname(importer), source) === serverLog) return shim('log.js');
    return null;
  },
};

await build({
  root: here,
  base: './',
  configFile: false,
  logLevel: 'warn',
  plugins: [redirect, react()],
  define: { 'process.env.NODE_ENV': '"production"' },
  resolve: {
    alias: [
      { find: /^(node:)?fs$/, replacement: shim('fs.js') },
      { find: /^(node:)?path$/, replacement: shim('path.js') },
      { find: /^(node:)?crypto$/, replacement: shim('crypto.js') },
      { find: /^(node:)?url$/, replacement: shim('url.js') },
      { find: /^express$/, replacement: shim('express.js') },
      { find: /^@azure\/identity$/, replacement: shim('empty.js') },
      { find: /^pdfkit$/, replacement: path.join(ROOT, 'node_modules', 'pdfkit', 'js', 'pdfkit.standalone.js') },
      { find: /^buffer$/, replacement: path.join(ROOT, 'node_modules', 'buffer', 'index.js') },
    ],
  },
  build: {
    outDir: path.join(here, 'dist'),
    emptyOutDir: true,
    target: 'es2022',
    assetsInlineLimit: 100 * 1024 * 1024,
    cssCodeSplit: false,
    modulePreload: false,
    chunkSizeWarningLimit: 100000,
    reportCompressedSize: false,
    commonjsOptions: { transformMixedEsModules: true },
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});

// ---- one file: inline the script and the stylesheet, embed the data ----
const dist = path.join(here, 'dist');
let html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
const assets = fs.readdirSync(path.join(dist, 'assets'));
const js = assets.filter((f) => f.endsWith('.js'));
const css = assets.filter((f) => f.endsWith('.css'));
if (js.length !== 1) throw new Error(`expected one script, got ${js.join(', ')}`);
const others = assets.filter((f) => !f.endsWith('.js') && !f.endsWith('.css'));
if (others.length) throw new Error(`files not inlined: ${others.join(', ')}`);

let code = fs.readFileSync(path.join(dist, 'assets', js[0]), 'utf8');
code = code.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
const style = css.map((f) => fs.readFileSync(path.join(dist, 'assets', f), 'utf8')).join('\n').replace(/<\/style/gi, '<\\/style');

html = html.replace(/\s*<script type="module" crossorigin src="[^"]+"><\/script>/, '');
html = html.replace(/\s*<link rel="stylesheet" crossorigin href="[^"]+">/, '');
if (/src="\.\/assets|href="\.\/assets/.test(html)) throw new Error('an asset reference is left in index.html');

const st = fs.statSync(SNAP);
const raw = JSON.parse(fs.readFileSync(SNAP, 'utf8'));
for (const u of raw.users || []) delete u.password;
const ist = new Date(st.mtime.getTime() + 330 * 60e3);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const p2 = (n) => String(n).padStart(2, '0');
const label = `${ist.getUTCDate()} ${MON[ist.getUTCMonth()]} ${ist.getUTCFullYear()}, ${p2(ist.getUTCHours())}:${p2(ist.getUTCMinutes())} IST`;
const meta = { snapshotAt: st.mtime.toISOString(), snapshotLabel: label, schema: raw.meta?.schema, version: '4.4.2-demo' };
const safeJson = (o) => JSON.stringify(o).replace(/</g, '\\u003c').replace(new RegExp(String.fromCharCode(0x2028), 'g'), '\\u2028').replace(new RegExp(String.fromCharCode(0x2029), 'g'), '\\u2029');

const data = `<script type="application/json" id="demo-meta">${safeJson(meta)}</script>\n    <script type="application/json" id="demo-db">${safeJson(raw)}</script>`;
html = html.replace('<!--DEMO-DATA-->', () => data);
html = html.replace('</head>', () => `    <meta name="description" content="Uniforms Inventory v4.4.2 offline demo copy. Snapshot ${label}. Read only." />\n    <style>${style}</style>\n  </head>`);
html = html.replace('</body>', () => `    <script type="module">${code}</script>\n  </body>`);
fs.writeFileSync(OUT, html);
console.log(JSON.stringify({ out: OUT, bytes: fs.statSync(OUT).size, snapshot: label, js: js[0], css: css.length }));
