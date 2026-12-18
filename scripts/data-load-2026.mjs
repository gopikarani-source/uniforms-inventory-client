// v4.1 history load from the stores workbook (see server/dataload.js for the rules).
//   node scripts/data-load-2026.mjs            preview: writes the reconciliation report, saves nothing
//   node scripts/data-load-2026.mjs --commit   loads it as one import batch (undo on the Import page)
//   add --go-live to first archive every transaction and start clean on 31 Mar 2026 (Settings > Go-live)
//   --file "data/source/Uniform stock list (2026-12-03).xlsx"   another copy of the workbook
// Stop the app first (it keeps the data in memory and would overwrite the load). Running it twice changes nothing.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);
const args = process.argv.slice(2);
const commit = args.includes('--commit');
const wantGoLive = args.includes('--go-live');
const fileArg = args.includes('--file') ? args[args.indexOf('--file') + 1] : null;
const srcDir = path.join(root, 'data', 'source');
const file = fileArg ? path.resolve(fileArg) : fs.readdirSync(srcDir).filter((f) => /^uniform stock list.*\.xlsx$/i.test(f)).map((f) => path.join(srcDir, f)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
if (!file || !fs.existsSync(file)) { console.error('No "Uniform stock list*.xlsx" in data/source.'); process.exit(1); }

const { config } = await import('../server/config.js');
if (commit) {
  const up = await fetch(`http://localhost:${config.port}/api/health`).then((r) => r.ok).catch(() => false);
  if (up) { console.error(`The app is running on port ${config.port}. Stop it first, then run the load again.`); process.exit(1); }
}
const store = await import('../server/store.js');
const { run, goLive, writeReport, LOAD_KEY, OPENING_DATE } = await import('../server/dataload.js');
await store.init();
const live = store.get();
const done = (live.importBatches || []).find((b) => b.loadKey === LOAD_KEY && !b.undone);
if (done) {
  console.log(`Already loaded as import ${done.id} on ${done.at} (${JSON.stringify(done.counts || done.summary)}). Nothing to do. Undo it on the Import page to load again.`);
  process.exit(0);
}
const db = commit ? live : JSON.parse(JSON.stringify(live));
let goLiveResult = null;
if (wantGoLive) {
  if (commit) goLiveResult = await goLive(db, store, OPENING_DATE, { name: 'Data load v4.1' });
  else goLiveResult = { date: OPENING_DATE, backup: '(preview: not archived)', archived: { movements: db.movements.length, requests: db.requests.length, mails: (db.mails || []).length } };
  if (!commit) { db.movements = []; db.requests = []; db.mails = []; db.importBatches = []; }
} else if (db.movements.length) {
  console.log(`Note: ${db.movements.length} movements already exist; they are kept (use --go-live to start clean).`);
}
// in a preview the numbering must not move the live counters
const ctx = commit ? { nextId: store.nextId, nextDocNo: store.nextDocNo } : (() => {
  const c = JSON.parse(JSON.stringify(db.meta.counters || {}));
  const nid = (p) => { c[p] = (c[p] || 0) + 1; return `${p}${String(c[p] + 9000).padStart(4, '0')}`; };
  const ndn = (t, d) => { const k = `${{ Delivery: 'DEL', Purchase: 'PUR', Adjustment: 'ADJ', Return: 'RET', GRN: 'GRN' }[t]}-${d.slice(2, 4)}${d.slice(5, 7)}`; c[k] = (c[k] || 0) + 1; return `${k}-${String(c[k]).padStart(4, '0')}`; };
  return { nextId: nid, nextDocNo: ndn };
})();
const { batch, report } = await run(db, { workbookPath: file, fileName: path.basename(file), ctx });
if (commit) {
  store.audit({ name: 'Data load v4.1' }, 'import', 'history', batch.id, `${path.basename(file)}: ${JSON.stringify(batch.summary)}`);
  store.save();
  await store.flush();
}
fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
await writeReport(report, batch, { xlsxPath: path.join(root, 'docs', 'data-load-2026-12-report.xlsx'), mdPath: path.join(root, 'docs', 'data-load-2026-12-report.md'), fileName: path.basename(file), goLiveResult, dryRun: !commit });
console.log(commit ? `Loaded as import ${batch.id}` : 'Preview only (nothing saved)');
if (goLiveResult) console.log('Go-live reset:', JSON.stringify(goLiveResult));
console.log(JSON.stringify(report.counts, null, 1));
console.log('Report: docs/data-load-2026-12-report.xlsx and .md');
process.exit(0);
