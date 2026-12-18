// v4.4.0: preview report of the billing workbook load, made by the same code as Masters > Import from billing
// workbook, on a COPY of data/db.json (migrated to schema 7 in memory). NOTHING IS APPLIED to the live data.
// v4.4.1: the decided defaults (missing contracts 0 from the month after, contracts in neither workbook closed, the
// workbooks' Apr-May 2026 rate of Rs 225) and the cleaned workbooks of 4 Dec 2026.
//
//   node scripts/billing-load-report.mjs [workbook.xlsx ...]
//
// Default workbooks: data/source/*.xlsx. Writes docs/billing-workbook-load-report-2026-12.xlsx and .md.
// Billing values, payroll amounts and GP% are not written: only approved headcount, whether a month reconciles, and
// the uniform rate per head implied by the sheets (uniform cost / headcount) for the rate check.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';
import { migrate } from '../server/migrate.js';
import * as billing from '../server/billingimport.js';
import { chooseSheets } from '../server/billingbook.js';
import { rateFor } from '../server/budgetcalc.js';

const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const VER = `v${pkg.version}`;

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(root, 'docs', 'billing-workbook-load-report-2026-12');
const args = process.argv.slice(2);
const files = (args.length ? args : fs.readdirSync(path.join(root, 'data', 'source')).filter((f) => /\.xlsx$/i.test(f) && !f.startsWith('~$') && /billing/i.test(f)).map((f) => path.join(root, 'data', 'source', f)))
  .map((p) => ({ name: path.basename(p), path: p }));
if (!files.length) { console.error('No workbooks found in data/source.'); process.exit(1); }

const db = JSON.parse(fs.readFileSync(path.join(root, 'data', 'db.json'), 'utf8'));
let n = 0;
const schemaBefore = db.meta?.schema;
migrate(db, { nextId: (p) => `${p}TMP${++n}`, nextDocNo: () => 'TMP' });
const t0 = Date.now();
const books = await billing.readBooks(files);
const g = billing.gather(books, {});
const r = billing.dryRun(db, g, {}, { name: 'report (preview only)', id: 'report' });
const s = r.summary;
// the alternatives the page offers, for comparison only
const sCarry = billing.dryRun(db, billing.gather(books, { missing: 'carry' }), {}, { name: 'report', id: 'report' }).summary;
const sOpen = billing.dryRun(db, billing.gather(books, { closeMissing: false }), {}, { name: 'report', id: 'report' }).summary;
const sKeep = billing.dryRun(db, billing.gather(books, { rates: 'keep' }), {}, { name: 'report', id: 'report' }).summary;
const afterTable = { settings: { rateTable: { rows: s.rateTableAfter }, rateMode: 'table' } };

const mon = (m) => { const [y, mm] = m.split('-'); return `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(mm) - 1]}-${y.slice(2)}`; };
const inr = (v) => `Rs ${Math.round(Number(v) || 0).toLocaleString('en-IN')}`;
const kindOf = (f) => (/residential/i.test(f) ? 'Residential' : 'Industrial');

// ---------- rate check: uniform rate per head implied by each month sheet, per business unit ----------
const rateCheck = [];
for (const book of books) {
  for (const ch of chooseSheets(book, { fromMonth: book.kind === 'residential' ? '2026-02' : '2026-04' })) {
    const byBu = {};
    for (const row of ch.sheet.rows) {
      const hc = row.payrollHc ?? row.billingHc;
      if (!row.uniformCost || !hc) continue;
      const bu = billing.classOfRow(book.kind, row).businessUnit || '(not set)';
      const rate = Math.round(row.uniformCost / hc);
      (byBu[bu] ||= {})[rate] = (byBu[bu][rate] || 0) + 1;
    }
    for (const [bu, rates] of Object.entries(byBu)) {
      const list = Object.entries(rates).sort((a, b) => b[1] - a[1]);
      const total = list.reduce((a, [, c]) => a + c, 0);
      const main = Number(list[0][0]);
      const table = rateFor(afterTable, null, { businessUnit: bu === '(not set)' ? '' : bu, segment: book.kind === 'residential' ? 'Rescom' : 'Industrial' }, ch.month).rate;
      rateCheck.push({ file: kindOf(book.fileName), month: ch.month, sheet: ch.chosen, header: ch.sheet.uniformHeader || '', bu, main, share: Math.round((list[0][1] / total) * 100), rows: total, others: list.slice(1, 4).map(([k, c]) => `${k} (${c})`).join(', '), table, agrees: ch.month < '2026-04' ? 'before FY (old rule)' : main === table ? 'yes' : 'NO' });
    }
  }
}
rateCheck.sort((a, b) => a.file.localeCompare(b.file) || a.month.localeCompare(b.month) || a.bu.localeCompare(b.bu));
const disagree = rateCheck.filter((x) => x.agrees === 'NO');

// ---------- markdown ----------
const L = [];
const tbl = (head, rows) => { L.push(`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`); for (const row of rows) L.push(`| ${row.map((c) => String(c ?? '').replace(/\|/g, '/').replace(/\n/g, ' ')).join(' | ')} |`); L.push(''); };
const c = s.counts;
L.push('# Billing workbook load: preview report (December 2026)', '');
L.push('> **PREVIEW ONLY. NOTHING HAS BEEN APPLIED TO THE LIVE DATA.**', `> This report was made by Uniforms Inventory ${VER} on a copy of \`data/db.json\`. To load the data, an Admin or a user with Masters edit rights opens **Masters > Billing workbook**, uploads the same two workbooks (from \`data/source\`), keeps the default choices, reviews the "Did you mean" choices and clicks **Apply as one import** (one batch that can be undone: it also opens the closed contracts again and puts the rate table back).`, '');
const lastM = s.budget[s.budget.length - 1];
L.push('## Decisions used (6 Dec 2026)', '');
L.push(`1. **Only contracts present in the workbooks are kept.** A contract missing from the latest month of its workbook gets headcount 0 from the month after its last month (no carry forward): ${s.notInLatest.length} contracts.`);
L.push(`2. **Live app contracts that are in neither workbook are closed** (status Closed, not deleted; the undo of the import opens them again): ${c.contracts.closed} contracts.`);
L.push(`3. **Rates as in the workbooks:** Rs 225 for every business unit in April and May 2026 (new effective-dated rows), Rs 250 from June 2026, IAM West Rs 225 all year. ${s.rateChanges.length} rate table changes, part of the same import.`);
L.push('4. **Cleaned workbooks** from Operations Dashboard\\Input Files (Industrial of 4 Dec 2026 without duplicate sheets; Residential FY 2026-27 including Nov-26), copied to `data/source` (the older copies are in `data/source/old`). Approved headcount only, sheet that matches the Consolidated values, Rescom = Residential and Commercial.', '');
L.push(`Made ${new Date().toISOString().slice(0, 16).replace('T', ' ')} from: ${files.map((f) => `\`${f.name}\``).join(', ')}. Data schema ${schemaBefore} migrated to 7 in memory only. Read in ${Math.round((Date.now() - t0) / 1000)} s.`, '');
L.push('Only "Customer Approved Value as per PO Headcount" (approved headcount) is loaded. Billing values, payroll and GP% stay out of the app and out of this report.', '');
L.push('## Headline', '');
tbl(['What', 'New', 'Updated', 'Unchanged / other'], [
  ['Contracts', c.contracts.new, c.contracts.updated, `${c.contracts.unchanged} unchanged; ${c.contracts.inWorkbooks} in the workbooks; ${c.contracts.appNotInWorkbooks} app contracts not in them, ${c.contracts.closed} closed; ${c.contracts.liveAfter} live contracts after the load`],
  ['Sites', c.sites.new, c.sites.updated, c.sites.unchanged],
  ['Customers (Segment / BU / Region)', c.customers.new, c.customers.updated, c.customers.unchanged],
  ['OP managers', c.opManagers.new, '', `${c.opManagers.matched} matched`],
  ['Timeline months (contract x month)', c.timeline.created, c.timeline.updated, `${c.timeline.unchanged} unchanged`],
]);
L.push(`Issues: **${c.issues}** (row-numbered, sheet "Issues"). Matches to check ("Did you mean"): **${c.ambiguous}**. Months that do not fully reconcile with Consolidated: **${c.monthsNotReconciled}**. Contracts missing from the latest month: **${s.notInLatest.length}** (0 from the month after their last month). Rate table changes: **${s.rateChanges.length}**.`, '');
const how = {};
for (const d of s.decisions) { const k = d.how.replace(/\s*\(.*\)$/, ''); how[k] = (how[k] || 0) + 1; }
L.push(`How workbook contracts were matched: ${Object.entries(how).map(([k, v]) => `${k} ${v}`).join(', ')}.`, '');

L.push('## Budget before and after (all live contracts)', '');
L.push('Before = the app today. After (flat Rs 250) = loaded monthly headcounts at the legacy flat rate (documented legacy option, Settings > Budget rates > Flat). After (rate table) = loaded headcounts x the rate table after the load (Rs 225 in Apr-May 2026). **Months before April 2026 keep the old rule** (flat Rs 250 on the contract headcount as it was); they change only because the closed contracts no longer count (a closed contract has no budget in any month).', '');
tbl(['Month', 'Before', 'After (flat 250)', 'After (rate table)', 'Change', 'HC before', 'HC after'], s.budget.map((b) => [mon(b.month) + (b.beforeFy ? ' (before FY)' : ''), inr(b.before), inr(b.afterFlat), inr(b.after), inr(b.after - b.before), b.beforeHc, b.afterHc]));
const lastB = lastM;
L.push(`By segment, ${mon(lastB.month)}:`, '');
tbl(['Segment', 'Before', 'After (flat 250)', 'After (rate table)'], lastB.segments.map((x) => [x.segment, inr(x.before), inr(x.afterFlat), inr(x.after)]));
const at = (sum, m) => sum.budget.find((b) => b.month === m) || { after: 0, afterHc: 0 };
const cmpMonths = ['2026-04', '2026-05', '2026-10', lastB.month].filter((m, i, a) => a.indexOf(m) === i && s.budget.some((b) => b.month === m));
L.push('The other choices on the page, for comparison (not used):', '');
tbl(['Choice', ...cmpMonths.map(mon)], [
  ['Decided defaults (this report)', ...cmpMonths.map((m) => `${inr(at(s, m).after)} (${at(s, m).afterHc} heads)`)],
  ['Carry the last headcount forward', ...cmpMonths.map((m) => `${inr(at(sCarry, m).after)} (${at(sCarry, m).afterHc} heads)`)],
  ['Leave contracts not in the workbooks open', ...cmpMonths.map((m) => `${inr(at(sOpen, m).after)} (${at(sOpen, m).afterHc} heads)`)],
  ['Keep the rate table (Rs 250 from April)', ...cmpMonths.map((m) => `${inr(at(sKeep, m).after)} (${at(sKeep, m).afterHc} heads)`)],
]);
L.push(`The Industrial workbook ends at Oct-26 and the Residential one at Nov-26, so in ${mon(lastB.month)} the Industrial contracts carry their Oct-26 headcount (marked "carried forward" on the Timeline tab) until the Nov-26 Industrial sheet is loaded.`, '');

L.push('## Rates', '');
L.push('Rate table after the load (Settings > Budget rates; effective-dated, editable, with per-contract overrides):', '');
tbl(['Applies to', 'Value', 'Rate', 'From', 'Note'], s.rateTableAfter.map((x) => [x.field, x.value || '(everything else)', x.rate, x.from, x.note]));
L.push('Changes the load makes to the table:', '');
tbl(['Applies to', 'Value', 'From', 'Rate', 'Change'], s.rateChanges.map((x) => [x.field, x.value || '(everything else)', x.from, x.rate, x.what]));
L.push('Rates in use after the load (latest month):', '');
tbl(['Segment / BU', 'Rate', 'Rule', 'Contracts'], s.rates.map((x) => [x.key, x.rate, x.source, x.contracts]));
L.push('### Rate check against the workbooks', '');
L.push('Implied rate = uniform cost / headcount on each row of the sheet used, most common value per business unit. "Header" is the text of the uniform column heading.', '');
tbl(['File', 'Month', 'Sheet', 'BU', 'Implied rate', 'Rows at it', 'Other rates (rows)', 'Rate table', 'Agrees', 'Header'], rateCheck.map((x) => [x.file, mon(x.month), x.sheet, x.bu, x.main, `${x.share}% of ${x.rows}`, x.others, x.table, x.agrees, x.header.slice(0, 60)]));
L.push(`**Where the files disagree with the rate table (${disagree.length} month x BU):** ${disagree.length ? disagree.map((x) => `${x.file} ${mon(x.month)} ${x.bu}: sheets imply Rs ${x.main}, table says Rs ${x.table}`).join('; ') : 'none'}.`, '');
L.push('IAM West stays at Rs 225 by decision, so its Jun-26 to Sep-26 rows (Rs 250 in the sheets) are the expected differences. Also: the Industrial uniform column headings say "TN: 200 PUNE: 217", which matches neither the rows nor the table; Residential headings say 225 up to June-26 and "(250)" from Sep-26.', '');

L.push('## Sheet chosen for each month', '');
L.push('Rule: the sheet that reconciles with the Consolidated sheet for approved headcount and Customer Approved Value; if both or neither do, the later "(2)" or Correction sheet.', '');
tbl(['File', 'Month', 'Sheet used', 'Other sheets', 'HC matches', 'Value matches', 'Reconciles', 'Why'], s.choices.map((x) => {
  const ch = x.candidates.find((k) => k.sheet === x.chosen) || {};
  return [kindOf(x.file), mon(x.month), x.chosen, x.candidates.filter((k) => k.sheet !== x.chosen).map((k) => k.sheet).join(', '), ch.hcOk ? 'yes' : 'no', ch.valOk ? 'yes' : 'no', x.reconciles ? 'yes' : x.partial ? 'partly' : 'NO', `${x.reason}${x.explained ? ` ${x.explained}` : ''}${x.monthNote ? ` ${x.monthNote}` : ''}`];
}));
const nr = s.choices.filter((x) => !x.reconciles);
L.push(`**Months that do not fully reconcile (${nr.length}):** ${nr.map((x) => `${kindOf(x.file)} ${mon(x.month)} (${x.chosen})`).join(', ') || 'none'}.`, '');

L.push(`## Matches to check: "Did you mean" (${s.ambiguous.length})`, '');
tbl(['Workbook contract', 'Code', 'Linked to now', 'Why', 'Best suggestion', 'Sheet, row'], s.ambiguous.map((a) => [a.name, a.code, a.matched ? `${a.matched.code} ${a.matched.name}` : 'new contract', a.why, a.suggestions[0] ? `${a.suggestions[0].code} ${a.suggestions[0].name} (${Math.round(a.suggestions[0].score * 100)}%)` : '', `${a.sheet} r${a.row}`]));
L.push(`## New contracts (${s.newContracts.length})`, '');
tbl(['Code', 'Contract', 'Site', 'Site found by', 'OP manager', 'HC', 'Months', 'Segment / BU / Region', 'Sheet, row'], s.newContracts.map((x) => [x.code, x.name, x.site, x.siteHow, x.om, x.hc, `${mon(x.first)} to ${mon(x.last)}`, `${x.segment} / ${x.businessUnit} / ${x.region}`, `${x.sheet} r${x.row}`]));
L.push(`## Headcount changes on existing contracts (${s.headcountChanges.length})`, '');
tbl(['Code', 'Contract', 'Before', 'After', 'Month', 'Sheet, row'], s.headcountChanges.map((x) => [x.code, x.name, x.before ?? '', x.after, mon(x.month), `${x.sheet} r${x.row}`]));
L.push(`## OP manager changes (${s.omChanges.length}) and new OP managers (${s.newOpManagers.length})`, '');
tbl(['Code', 'Contract', 'Before', 'After', 'Name in sheet'], s.omChanges.map((x) => [x.code, x.name, x.before, x.after, x.sheetName]));
tbl(['New OP manager', 'Name in sheet', 'Closest in the app'], s.newOpManagers.map((x) => [x.name, x.sheet, x.closest]));
L.push(`## Sites without a customer (${s.sitesWithoutCustomer.length})`, '');
tbl(['Site', 'Contract', 'Code', 'Sheet, row'], s.sitesWithoutCustomer.map((x) => [x.site, x.contract, x.code, `${x.sheet} r${x.row}`]));
L.push(`## Contracts missing from the latest month (${s.notInLatest.length}): 0 from the month after`, '');
tbl(['Code', 'Contract', 'Last month', 'Last HC', 'Latest month of the file', '0 from'], s.notInLatest.map((x) => [x.code, x.name, mon(x.last), x.lastHc, mon(x.latest), x.zeroFrom ? mon(x.zeroFrom) : 'carried']));
L.push(`## App contracts not in the workbooks (${s.appNotInWorkbooks.length}): closed`, '');
tbl(['Code', 'Contract', 'Site', 'OP manager', 'HC', 'After the load'], s.appNotInWorkbooks.map((x) => [x.code, x.name, x.site, x.om, x.hc ?? '', x.closed ? 'Closed' : 'Left open']));
const byType = {};
for (const i of s.issues) byType[i.type] = (byType[i.type] || 0) + 1;
L.push(`## Issues (${s.issues.length})`, '');
tbl(['Type', 'Count'], Object.entries(byType));
L.push('Every issue with file, sheet and row is in the Excel report, sheet "Issues".', '');
L.push('## To check before applying', '');
L.push(`1. The ${s.ambiguous.length} "Did you mean" matches above.`);
const noteMonths = s.choices.filter((x) => x.monthNote);
if (noteMonths.length) L.push(`2. ${noteMonths.map((x) => `${kindOf(x.file)} sheet "${x.chosen}": ${x.monthNote}`).join(' ')} It has no Consolidated figure yet, so it cannot be reconciled.`);
let qn = noteMonths.length ? 3 : 2;
L.push(`${qn++}. Closing a contract removes it from every month's budget, including Feb-26 and Mar-26 (the "before FY" rows above).`);
const withHc = s.appNotInWorkbooks.filter((x) => x.closed && Number(x.hc) > 0);
if (withHc.length) L.push(`${qn++}. Closed contracts that still have a headcount in the app: ${withHc.map((x) => `${x.code} ${x.name} (${x.hc})`).join(', ')}.`);
const internal = s.appNotInWorkbooks.filter((x) => x.closed && /internal|head office/i.test(`${x.code} ${x.name} ${x.site}`));
if (internal.length) L.push(`${qn++}. ${internal.map((x) => `${x.code} "${x.name}"`).join(', ')} is not a billed contract but is closed too under the decision. If head office requests use it, set it back to Active on the Contracts page after the load.`);
L.push('');
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(`${OUT}.md`, L.join('\n'));

// ---------- Excel ----------
const wb = new ExcelJS.Workbook();
wb.creator = `Uniforms Inventory ${VER}`;
const sheet = (name, head, rows, widths = []) => {
  const ws = wb.addWorksheet(name);
  ws.addRow(head);
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F2A44' } };
  for (const row of rows) ws.addRow(row);
  head.forEach((h, i) => (ws.getColumn(i + 1).width = widths[i] || Math.min(50, Math.max(12, h.length + 4))));
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  if (rows.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: head.length } };
  return ws;
};
const sum = wb.addWorksheet('Summary');
sum.getColumn(1).width = 60;
sum.getColumn(2).width = 18;
sum.getColumn(3).width = 18;
sum.getColumn(4).width = 60;
const title = sum.addRow(['PREVIEW ONLY: NOTHING HAS BEEN APPLIED TO THE LIVE DATA']);
title.font = { bold: true, size: 14, color: { argb: 'FFC00000' } };
sum.addRow(['Apply from Masters > Billing workbook after review (one undoable import), with the default choices.']);
sum.addRow(['Decisions used (6 Dec 2026): only contracts in the workbooks (0 the month after a contract leaves); app contracts in neither workbook closed; Rs 225 in Apr-May 2026, Rs 250 from Jun 2026, IAM West Rs 225.']);
sum.addRow([`Workbooks: ${files.map((f) => f.name).join(' + ')}`]);
sum.addRow([`Made ${new Date().toISOString().slice(0, 16).replace('T', ' ')} by ${VER} on a copy of data/db.json (schema ${schemaBefore} -> 7 in memory)`]);
sum.addRow([]);
const hr = sum.addRow(['What', 'New', 'Updated', 'Other']);
hr.font = { bold: true };
sum.addRow(['Contracts', c.contracts.new, c.contracts.updated, `${c.contracts.unchanged} unchanged; ${c.contracts.appNotInWorkbooks} app contracts not in the workbooks, ${c.contracts.closed} closed; ${c.contracts.liveAfter} live after the load`]);
sum.addRow(['Sites', c.sites.new, c.sites.updated, `${c.sites.unchanged} unchanged`]);
sum.addRow(['Customers (Segment / BU / Region)', c.customers.new, c.customers.updated, `${c.customers.unchanged} unchanged`]);
sum.addRow(['OP managers', c.opManagers.new, '', `${c.opManagers.matched} matched`]);
sum.addRow(['Timeline months', c.timeline.created, c.timeline.updated, `${c.timeline.unchanged} unchanged`]);
sum.addRow(['Issues', c.issues]);
sum.addRow(['Matches to check (Did you mean)', c.ambiguous]);
sum.addRow(['Months not fully reconciled', c.monthsNotReconciled]);
sum.addRow(['Contracts missing from the latest month (0 the month after)', s.notInLatest.length]);
sum.addRow(['Contracts closed (in neither workbook)', c.contracts.closed]);
sum.addRow(['Rate table changes', s.rateChanges.length]);
for (const m of ['2026-04', '2026-10']) { const b = s.budget.find((x) => x.month === m); if (b) sum.addRow([`Budget ${mon(m)} (before / after)`, b.before, b.after, `heads ${b.beforeHc} -> ${b.afterHc}`]); }
sum.addRow([]);
sum.addRow(['Months before April 2026 keep the old rule (flat Rs 250 on the contract headcount); they change only by the closed contracts.']);
sum.addRow(['Billing values, payroll and GP% are not loaded and not in this report.']);
sheet('Budget', ['Month', 'Before FY 2026-27', 'Before', 'After (flat 250)', 'After (rate table)', 'Change', 'HC before', 'HC after'], s.budget.map((b) => [b.month, b.beforeFy ? 'yes' : '', b.before, b.afterFlat, b.after, b.after - b.before, b.beforeHc, b.afterHc]));
sheet('Budget by segment', ['Month', 'Segment', 'Before', 'After (flat 250)', 'After (rate table)'], s.budget.flatMap((b) => b.segments.map((x) => [b.month, x.segment, x.before, x.afterFlat, x.after])));
sheet('Rate table', ['Applies to', 'Value', 'Rate', 'Effective from', 'Note'], s.rateTableAfter.map((x) => [x.field, x.value, x.rate, x.from, x.note]), [16, 16, 8, 14, 80]);
sheet('Rate changes', ['Applies to', 'Value', 'From', 'Rate', 'Change'], s.rateChanges.map((x) => [x.field, x.value, x.from, x.rate, x.what]), [16, 16, 10, 8, 60]);
sheet('Rate check', ['File', 'Month', 'Sheet', 'BU', 'Implied rate', 'Share %', 'Rows', 'Other rates (rows)', 'Rate table', 'Agrees', 'Header'], rateCheck.map((x) => [x.file, x.month, x.sheet, x.bu, x.main, x.share, x.rows, x.others, x.table, x.agrees, x.header]), [12, 10, 22, 14, 12, 9, 8, 24, 10, 18, 60]);
sheet('Sheet choice', ['File', 'Month', 'Sheet used', 'Candidates', 'HC matches', 'Value matches', 'Reconciles', 'Consolidated HC', 'Why'], s.choices.map((x) => { const ch = x.candidates.find((k) => k.sheet === x.chosen) || {}; return [kindOf(x.file), x.month, x.chosen, x.candidates.map((k) => `${k.sheet}${k.hidden ? ' (hidden)' : ''}: HC ${k.approvedHc} ${k.hcOk ? 'ok' : 'x'} / value ${k.valOk ? 'ok' : 'x'}`).join('; '), ch.hcOk ? 'yes' : 'no', ch.valOk ? 'yes' : 'no', x.reconciles ? 'yes' : x.partial ? 'partly' : 'NO', x.consolidatedHc, `${x.reason}${x.explained ? ` ${x.explained}` : ''}${x.monthNote ? ` ${x.monthNote}` : ''}`]; }), [12, 10, 24, 70, 10, 12, 10, 14, 70]);
sheet('Did you mean', ['Workbook contract', 'Code', 'Linked to now', 'Why', 'Suggestion 1', 'Suggestion 2', 'Suggestion 3', 'Sheet', 'Row'], s.ambiguous.map((a) => [a.name, a.code, a.matched ? `${a.matched.code} ${a.matched.name}` : 'new contract', a.why, ...[0, 1, 2].map((i) => (a.suggestions[i] ? `${a.suggestions[i].code} ${a.suggestions[i].name} (${Math.round(a.suggestions[i].score * 100)}%)` : '')), a.sheet, a.row]), [40, 18, 40, 50, 40, 40, 40, 18, 6]);
sheet('Matching', ['Workbook contract', 'Code', 'File', 'Matched how', 'Confidence', 'App contract', 'First', 'Last', 'Segment', 'BU', 'Zone', 'Region'], s.decisions.map((d) => [d.name, d.code, kindOf(d.file), d.how, d.confidence, d.contract ? `${d.contract.code} ${d.contract.name}` : '(new)', d.first, d.last, d.segment, d.businessUnit, d.zone, d.region]), [40, 18, 12, 40, 10, 50, 9, 9, 12, 12, 28, 8]);
sheet('Timeline', ['Code', 'Workbook contract', 'Month', 'Approved HC', 'Sheet', 'Row', 'Flags'], s.decisions.flatMap((d) => d.months.map((m) => [d.code, d.name, m.month, m.hc, m.sheet, m.row, (m.flags || []).join('; ')])), [18, 40, 9, 12, 22, 6, 50]);
sheet('New contracts', ['Code', 'Contract', 'Site', 'Site found by', 'Customer', 'OP manager', 'HC', 'First', 'Last', 'Segment', 'BU', 'Zone', 'Region', 'Sheet', 'Row', 'No number'], s.newContracts.map((x) => [x.code, x.name, x.site, x.siteHow, x.customer, x.om, x.hc, x.first, x.last, x.segment, x.businessUnit, x.zone, x.region, x.sheet, x.row, x.noNumber ? 'yes' : '']));
sheet('Headcount changes', ['Code', 'Contract', 'Before', 'After', 'Month', 'Sheet', 'Row'], s.headcountChanges.map((x) => [x.code, x.name, x.before, x.after, x.month, x.sheet, x.row]));
sheet('OP manager changes', ['Code', 'Contract', 'Before', 'After', 'Name in sheet', 'Month'], s.omChanges.map((x) => [x.code, x.name, x.before, x.after, x.sheetName, x.month]));
sheet('New OP managers', ['Name', 'Name in sheet', 'Closest in the app'], s.newOpManagers.map((x) => [x.name, x.sheet, x.closest]));
sheet('Class changes', ['Record', 'Code', 'Name', 'Field', 'Before', 'After'], (s.classChanges || []).map((x) => [x.collection || x.kind || '', x.code || x.id || '', x.name || '', x.field || '', x.before ?? '', x.after ?? '']));
sheet('Sites without customer', ['Site', 'Contract', 'Code', 'Sheet', 'Row'], s.sitesWithoutCustomer.map((x) => [x.site, x.contract, x.code, x.sheet, x.row]));
sheet('Not in latest month', ['Code', 'Contract', 'Last month', 'Last HC', 'Latest month of file', '0 from', 'Sheet', 'Row'], s.notInLatest.map((x) => [x.code, x.name, x.last, x.lastHc, x.latest, x.zeroFrom || 'carried', x.sheet, x.row]));
sheet('Closed (not in workbooks)', ['Code', 'Contract', 'Site', 'OP manager', 'HC', 'Status before', 'After the load'], s.appNotInWorkbooks.map((x) => [x.code, x.name, x.site, x.om, x.hc, x.status, x.closed ? 'Closed' : 'Left open']), [20, 44, 30, 30, 8, 12, 14]);
sheet('Issues', ['File', 'Sheet', 'Row', 'Type', 'Detail'], s.issues.map((i) => [kindOf(i.file), i.sheet, i.row, i.type, i.detail]), [12, 24, 6, 28, 110]);
await wb.xlsx.writeFile(`${OUT}.xlsx`);
console.log(JSON.stringify({ md: `${OUT}.md`, xlsx: `${OUT}.xlsx`, counts: c, budget: s.budget.map((b) => [b.month, b.before, b.afterFlat, b.after, b.afterHc]), closed: c.contracts.closed, liveAfter: c.contracts.liveAfter, rateChanges: s.rateChanges.length, notInLatest: s.notInLatest.length, disagree: disagree.length, ambiguous: s.ambiguous.length, newContracts: s.newContracts.length }, null, 1));
