// v4.4.0 unit checks, run from scripts/unit-test.mjs:
//  - the billing workbook reader finds columns by header NAME (any order, header not on row 1, totals and subtotal
//    rows skipped), and on the real workbooks in data/source when they are there
//  - the sheet choice (reconciles with Consolidated; else the later "(2)" / Correction sheet)
//  - the monthly timeline budget: headcount of the month, carried forward, before the timeline (history unchanged)
//  - the rate table: most specific field, effective-dated, contract override, flat legacy mode
//  - the billing import applied on a copy of the data as ONE batch and undone (everything back as it was)
// v4.4.1: Apr-May 2026 rate rows (Rs 225), a sheet whose Month column carries the month before, missing contracts 0
// the month after, app contracts in neither workbook closed, the rate table put back by the undo
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';
import { readWorkbook, chooseSheets, monthOfName, variantRank, parseUniformHeader } from '../server/billingbook.js';
import * as billing from '../server/billingimport.js';
import { rateFor, headcountFor, budgetContext, siteContractMonth, contractTimeline, defaultRateTable, cleanRateTable, rateTableV440, withSheetRates } from '../server/budgetcalc.js';
import { migrate } from '../server/migrate.js';
import { undo } from '../server/dataimport.js';
import { syncSiteContracts, siteClass } from '../server/contracts.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** a small workbook laid out like the real ones, columns in another order */
export async function sampleBook() {
  const wb = new ExcelJS.Workbook();
  const HEAD = ['Contract No', 'Sl No', 'Contract', 'Operation Manager', 'Region', 'Customer Approved Value as per PO', 'Customer Approved Value as per PO Headcount', 'Sub Vertical Zone', 'Sub Vertica', 'Uniform cost Per person (TN: 200 PUNE: 217)', 'Payroll Payout Headcount'];
  const month = (name, rows, extra = []) => {
    const ws = wb.addWorksheet(name);
    ws.addRow([`BILLING VS PAYROLL ${name}`]);
    ws.addRow(HEAD);
    rows.forEach(([code, contract, hc, region = 'TN', sub = 'TSS'], i) => ws.addRow([code, i + 1, contract, 'Ravi Kumar', region, hc * 10000, hc, `IND-${sub}-${region} 01`, sub, hc * 250, hc]));
    for (const e of extra) ws.addRow(e);
    ws.addRow(['', '', 'Total', '', '', 0, rows.reduce((a, r) => a + r[2], 0)]);
  };
  const A = ['CT00001/2026', 'ALPHA-PLANT-HK', 10], B = ['CT00002/2026', 'BETA-PLANT-HK', 5, 'MH', 'IAM WEST'];
  month('Aug-26', [A, B], [['', '', 'BETA Zoro Billing', '', '', 0, 5]]);
  month('Aug-26 (2)', [A, [B[0], B[1], 6, 'MH', 'IAM WEST']]);
  month('Sep-26', [A, B]);
  month('Sep-26 (2)', [A, B]);
  month('Oct-26', [A, B]);
  month('Oct-26 (2)', [A, B]);
  month('PUNE Correction Oct26', [A, B]);
  month('Nov-26', [A, [B[0], B[1], 7, 'MH', 'IAM WEST']]);
  month('Nov-26 (2)', [A, [B[0], B[1], 8, 'MH', 'IAM WEST']]);
  const c = wb.addWorksheet('Consolidated');
  c.addRow(['', 'Industrial', '']);
  c.addRow(['Month', 'Customer Approved Value as per PO Headcount', 'Customer Approved Value as per PO']);
  for (const [m, hc] of [['2026-08-01', 15], ['2026-09-01', 15], ['2026-10-01', 15], ['2026-11-01', 30]]) c.addRow([new Date(`${m}T00:00:00Z`), hc, hc * 10000 / 1e5]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function run({ eq }) {
  console.log('v4.4.0: billing workbook reader (headers by name)');
  const buf = await sampleBook();
  const book = await readWorkbook(buf, 'Billing vs payroll test.xlsx');
  const aug = book.sheets.find((s) => s.name === 'Aug-26');
  eq(book.sheets.length, 9, 'nine month sheets found, Consolidated read separately');
  eq(aug.headerRow, 2, 'header found below a title row');
  eq(aug.rows.map((r) => [r.contractNo, r.contract, r.approvedHc, r.region, r.subVertical, r.om]), [['CT00001/2026', 'ALPHA-PLANT-HK', 10, 'TN', 'TSS', 'Ravi Kumar'], ['CT00002/2026', 'BETA-PLANT-HK', 5, 'MH', 'IAM WEST', 'Ravi Kumar']], 'columns read by name, in any order');
  eq([aug.ignored.length, aug.ignored[0]?.contract], [1, 'BETA Zoro Billing'], 'subtotal / note row without Sl No and number is ignored and reported');
  eq(aug.totals.approvedHc, 15, 'Total row skipped (not counted twice)');
  eq(book.consolidated.months['2026-08'], { approvedHc: 15, approvedValue: 150000, valueLakhs: 1.5, row: 3 }, 'Consolidated: headcount and value (lakhs to rupees) per month');
  eq([monthOfName('April-2026 (2)'), monthOfName('PUNE Correction Oct26'), monthOfName('June-26'), monthOfName('Feb-26 (2) Withoutsite')], ['2026-04', '2026-10', '2026-06', '2026-02'], 'month from the sheet name');
  eq([variantRank('Aug-26'), variantRank('Aug-26 (2)'), variantRank('PUNE Correction Oct26')], [0, 2, 9], 'later variants rank higher');
  eq([parseUniformHeader('Uniform cost Per person (TN: 200 PUNE: 217)'), parseUniformHeader('Uniform cost (250)')], [{ TN: 200, PUNE: 217 }, { ALL: 250 }], 'uniform heading parsed for the rate check');

  console.log('v4.4.0: sheet choice per month');
  const ch = Object.fromEntries(chooseSheets(book).map((c) => [c.month, c]));
  eq([ch['2026-08'].chosen, ch['2026-08'].reconciles], ['Aug-26', true], 'only the base sheet reconciles: base taken over (2)');
  eq([ch['2026-09'].chosen, /Both sheets match/.test(ch['2026-09'].reason)], ['Sep-26 (2)', true], 'both reconcile: the later (2) taken');
  eq(ch['2026-10'].chosen, 'PUNE Correction Oct26', 'all reconcile: the Correction sheet taken');
  eq([ch['2026-11'].chosen, ch['2026-11'].reconciles, /No sheet matches/.test(ch['2026-11'].reason)], ['Nov-26 (2)', false, true], 'none reconciles: the later sheet, month flagged');
  eq(chooseSheets(book, { fromMonth: '2026-10' }).map((c) => c.month), ['2026-10', '2026-11'], 'months before "from" left out');

  console.log('v4.4.1: a sheet whose Month column still says the month before');
  const mwb = new ExcelJS.Workbook();
  for (const [name, hc] of [['Oct-26', 10], ['Nov-26', 12]]) {
    const ws = mwb.addWorksheet(name);
    ws.addRow(['Sl No', 'Month', 'Contract', 'Contract No', 'Customer Approved Value as per PO Headcount']);
    ws.addRow([1, new Date('2026-10-01T00:00:00Z'), 'ALPHA-PLANT-HK', 'CT00001/2026', hc]);
  }
  const mb = await readWorkbook(Buffer.from(await mwb.xlsx.writeBuffer()), 'Residential test.xlsx');
  eq(mb.sheets.map((s) => [s.name, s.month]), [['Oct-26', '2026-10'], ['Nov-26', '2026-11']], 'the copied sheet is read as Nov-26 from its name');
  eq(/Month column says 2026-10/.test(mb.sheets[1].monthNote || ''), true, 'and flagged');
  const mg = billing.gather([mb], { fromMonth: { residential: '2026-04' } });
  eq([mg.choices.map((c) => c.month).join(), mg.issues.some((i) => i.type === 'Month taken from the sheet name')], ['2026-10,2026-11', true], 'both months loaded, issue reported');

  console.log('v4.4.0: Segment / BU / Region from the rows');
  eq(billing.classOfRow('industrial', { subVertical: 'IAM WEST', zone: 'IND-IAM WEST-MH 01', region: 'PUNE' }), { segment: 'Industrial', businessUnit: 'IAM West', zone: 'IND-IAM WEST-MH 01', region: 'MH' }, 'Industrial IAM WEST -> BU IAM West, PUNE -> MH');
  eq(billing.classOfRow('industrial', { subVertical: 'COM', zone: '', vertical: 'IND-COM', region: 'HYD' }).businessUnit, 'Commercial', 'COM -> Commercial');
  eq(billing.classOfRow('residential', { subVertical: 'RES', zone: 'RESI-SOUTH-APEX-TN 1', region: 'TN' }).segment, 'Rescom', 'Residential workbook -> Segment Rescom');

  console.log('v4.4.0: rate table (effective-dated, most specific wins)');
  const db = { settings: { rateTable: defaultRateTable(), rateMode: 'table', budgetPerHead: 250 } };
  const westC = { businessUnit: 'IAM West' }, tssC = { businessUnit: 'TSS' };
  eq(rateFor(db, westC, { businessUnit: 'IAM West' }, '2026-04').rate, 225, 'IAM West Rs 225 from April 2026');
  eq(rateFor(db, westC, { businessUnit: 'IAM West' }, '2026-03').rate, 250, 'IAM West before April 2026: legacy Rs 250 (history unchanged)');
  eq(rateFor(db, tssC, { businessUnit: 'TSS' }, '2026-10').rate, 250, 'TSS Rs 250');
  eq(rateFor(db, {}, { segment: 'Rescom', businessUnit: 'Residential' }, '2026-06').source, 'Segment Rescom from 2026-06', 'Residential follows the Rescom segment row');

  console.log('v4.4.1: the workbooks\' Apr-May 2026 rate (Rs 225)');
  const rr = (m, a) => rateFor(db, {}, a, m).rate;
  eq([rr('2026-04', { businessUnit: 'TSS' }), rr('2026-05', { businessUnit: 'Commercial' }), rr('2026-05', { businessUnit: 'IAM' }), rr('2026-04', { segment: 'Rescom', businessUnit: 'Residential' }), rr('2026-05', {})], [225, 225, 225, 225, 225], 'every business unit and Rescom at Rs 225 in April and May 2026');
  eq([rr('2026-06', { businessUnit: 'TSS' }), rr('2026-06', { segment: 'Rescom' }), rr('2026-06', {}), rr('2026-06', { businessUnit: 'IAM West' }), rr('2026-03', { businessUnit: 'TSS' })], [250, 250, 250, 225, 250], 'Rs 250 from June 2026, IAM West Rs 225 all year, Rs 250 before April 2026');
  const w = withSheetRates(rateTableV440());
  eq([w.changes.length, w.table.rows.length, withSheetRates(w.table).changes.length], [10, 12, 0], 'v4.4.0 table: 5 rows moved to June and 5 Rs 225 rows added; a second run changes nothing');
  eq(JSON.stringify(w.table) === JSON.stringify(defaultRateTable()), true, 'the default table (Reset to default) is the v4.4.0 table with the Apr-May rows');
  eq(cleanRateTable(defaultRateTable()).error, undefined, 'the new default table passes the Settings check');
  const typed = { rows: [...rateTableV440().rows.filter((r) => r.id !== 'R3'), { id: 'R3', field: 'businessUnit', value: 'TSS', rate: 260, from: '2026-04' }] };
  eq(withSheetRates(typed).table.rows.filter((r) => r.value === 'TSS').map((r) => [r.rate, r.from]), [[260, '2026-04']], 'a rate a user typed is left alone');
  eq(rateFor(db, {}, {}, '2026-06').rate, 250, 'nothing set: Everything else Rs 250');
  const zoneDb = { settings: { rateTable: { rows: [...defaultRateTable().rows, { id: 'Z', field: 'zone', value: 'IAM WEST', rate: 230, from: '2026-07' }] } } };
  eq([rateFor(zoneDb, {}, { zone: 'IND-IAM WEST-MH 01', businessUnit: 'IAM West' }, '2026-06').rate, rateFor(zoneDb, {}, { zone: 'IND-IAM WEST-MH 01', businessUnit: 'IAM West' }, '2026-07').rate], [225, 230], 'a zone row beats the business unit from its own month (zone matched by "contains")');
  const later = { settings: { rateTable: { rows: [...defaultRateTable().rows, { id: 'L', field: 'businessUnit', value: 'TSS', rate: 275, from: '2027-04' }] } } };
  eq([rateFor(later, tssC, { businessUnit: 'TSS' }, '2027-03').rate, rateFor(later, tssC, { businessUnit: 'TSS' }, '2027-04').rate], [250, 275], 'the latest "effective from" not after the month');
  eq(rateFor(db, { rateOverride: true, ratePerHead: 300 }, { businessUnit: 'TSS' }, '2026-10'), { rate: 300, source: 'Contract rate' }, 'own rate of a contract beats the table');
  eq(rateFor({ settings: { ...db.settings, rateMode: 'flat' } }, westC, { businessUnit: 'IAM West' }, '2026-10').rate, 250, 'Flat (legacy) mode: Rs 250 for all');
  eq(cleanRateTable({ rows: [{ field: 'businessUnit', value: 'TSS', rate: 250, from: '2026-04' }] }).error, 'Keep at least one "Everything else" row, so every contract has a rate.', 'rate table must keep a default row');
  eq(cleanRateTable({ rows: [{ field: 'all', rate: 250, from: '2026-4' }] }).error, 'Row 1: "effective from" must be a month (YYYY-MM).', 'effective from must be YYYY-MM');

  console.log('v4.4.0: monthly headcount timeline');
  const rows = [{ month: '2026-04', hc: 10 }, { month: '2026-06', hc: 12 }];
  const c1 = { approvedPoHeadcount: 12, hcBeforeTimeline: 8 };
  eq(headcountFor(c1, rows, '2026-04'), { hc: 10, basis: 'month', from: '2026-04', row: rows[0] }, 'a month with data');
  eq([headcountFor(c1, rows, '2026-05').hc, headcountFor(c1, rows, '2026-05').basis, headcountFor(c1, rows, '2026-05').from], [10, 'carried', '2026-04'], 'a month without data inherits the last value (carried forward)');
  eq(headcountFor(c1, rows, '2026-03'), { hc: 8, basis: 'before timeline' }, 'before April 2026: the headcount the contract had before the load');
  eq(headcountFor({ ...c1, addedByTimeline: true }, rows, '2026-03').hc, 0, 'a contract added by the load is not in earlier budgets');
  eq(headcountFor({ approvedPoHeadcount: 7 }, [], '2026-08'), { hc: 7, basis: 'contract' }, 'no timeline: the contract headcount');
  eq(headcountFor({ ...c1, endDate: '2026-05-31' }, rows, '2026-06').basis, 'ended', 'after the end date: no budget');
  const tdb = {
    settings: db.settings,
    contracts: [{ id: 'CT1', code: 'CT00001/2026', siteIds: ['S1'], approvedPoHeadcount: 12, hcBeforeTimeline: 8, businessUnit: 'IAM West', monthlyBudget: 0 }],
    contractMonths: [{ id: 'CM1', contractId: 'CT1', month: '2026-04', hc: 10 }, { id: 'CM2', contractId: 'CT1', month: '2026-06', hc: 12 }],
    sites: [{ id: 'S1', contracts: [{ code: 'CT00001/2026', contractId: 'CT1', approvedPoHeadcount: 12, active: true }] }],
  };
  const ctx = budgetContext(tdb, () => ({}));
  const b = (m) => siteContractMonth(ctx, tdb.sites[0], tdb.sites[0].contracts[0], m).budget;
  eq([b('2026-03'), b('2026-04'), b('2026-05'), b('2026-06')], [2000, 2250, 2250, 2700], 'budget = month headcount x month rate (8x250 before April; 10x225; carried 10x225; 12x225)');
  const tl = contractTimeline(ctx, tdb.contracts[0], '2026-03', '2026-06');
  eq(tl.map((t) => [t.month, t.hc, t.rate, t.budget, t.basis]), [['2026-03', 8, 250, 2000, 'before timeline'], ['2026-04', 10, 225, 2250, 'month'], ['2026-05', 10, 225, 2250, 'carried'], ['2026-06', 12, 225, 2700, 'month']], 'contract timeline for the Timeline tab');
  tdb.contracts[0].rateOverride = true;
  tdb.contracts[0].ratePerHead = 300;
  eq(b('2026-06'), 3600, 'rate override on the contract: 12 x 300');

  // ---------- the real workbooks and data (skipped when not there, for example in CI) ----------
  const src = path.join(root, 'data', 'source');
  const real = fs.existsSync(src) ? fs.readdirSync(src).filter((f) => /billing.*\.xlsx$/i.test(f)) : [];
  if (real.length !== 2 || !fs.existsSync(path.join(root, 'data', 'db.json'))) { console.log('  (real workbooks or data not found: those checks skipped)'); return; }
  console.log('v4.4.0: the real billing workbooks (data/source)');
  const books = await billing.readBooks(real.map((f) => ({ name: f, path: path.join(src, f) })));
  const ind = books.find((x) => x.kind === 'industrial'), res = books.find((x) => x.kind === 'residential');
  eq([!!ind, !!res], [true, true], 'one Industrial and one Residential workbook recognised');
  eq(ind.sheets.every((s) => s.cols.approvedHc && s.cols.contract && s.cols.slNo), true, 'every Industrial month sheet has Sl No, Contract and approved headcount found by name');
  const indCh = Object.fromEntries(chooseSheets(ind, { fromMonth: '2026-04' }).map((c) => [c.month, c]));
  // v4.4.1: the cleaned Industrial workbook of 4 Dec 2026 has one sheet per month; Consolidated leaves out the SAUDI rows
  eq([indCh['2026-10'].chosen, indCh['2026-10'].candidates.length], ['Oct-26', 1], 'Industrial Oct-26: one sheet (cleaned workbook)');
  eq(/SAUDI/.test(indCh['2026-10'].explained), true, 'Industrial Oct-26 headcount differs from Consolidated by the SAUDI rows only (no title or subtotal rows counted)');
  const resCh = Object.fromEntries(chooseSheets(res, { fromMonth: '2026-02' }).map((c) => [c.month, c]));
  eq([resCh['2026-09'].reconciles, resCh['2026-10'].reconciles], [true, true], 'Residential Sep-26 and Oct-26 reconcile (total row not counted twice)');
  eq([resCh['2026-11']?.chosen, resCh['2026-10'].candidates.length], ['Nov-26', 1], 'Residential Nov-26 is its own month (not a second Oct-26 sheet)');

  console.log('v4.4.0: billing import applied as ONE batch on a copy of the data, then undone');
  const live = JSON.parse(fs.readFileSync(path.join(root, 'data', 'db.json'), 'utf8'));
  let n = 0;
  migrate(live, { nextId: (p) => `${p}T${++n}`, nextDocNo: () => 'T' });
  const before = JSON.parse(JSON.stringify(live));
  const files = real.map((f) => ({ name: f, file: fs.readFileSync(path.join(src, f)).toString('base64') }));
  const user = { id: 'U-test', name: 'unit test' };
  const p = await billing.preview(live, { files }, user);
  eq([p.options.missing, p.options.closeMissing, p.options.rates], ['zero', true, 'sheets'], 'v4.4.1 defaults: missing contracts 0, close the others, the workbooks\' rates');
  eq(p.notInLatest.every((x) => x.zeroFrom && p.decisions.find((d) => d.code === x.code || d.name === x.name)?.months.some((m) => m.month === x.zeroFrom && m.hc === 0)), true, 'every contract missing from the latest month gets a 0 month after its last month');
  eq([p.counts.contracts.closed, p.counts.contracts.closed === p.appNotInWorkbooks.length, p.rateChanges.length], [p.appNotInWorkbooks.length, true, 10], 'app contracts in neither workbook are closed; 10 rate table changes');
  const pOpen = await billing.preview(live, { files, options: { closeMissing: false, missing: 'carry', rates: 'keep' } }, user);
  eq([pOpen.counts.contracts.closed, pOpen.rateChanges.length, pOpen.notInLatest.every((x) => !x.zeroFrom)], [0, 0, true], 'the other choices: nothing closed, table kept, headcount carried');
  eq(pOpen.budget.filter((b) => b.beforeFy).every((b) => b.after === b.before), true, 'with nothing closed, budgets before April 2026 are unchanged');
  eq(JSON.stringify(live) === JSON.stringify(before), true, 'preview changes nothing');
  eq(p.choices.every((c) => !('consolidatedValue' in c) && c.candidates.every((k) => !('approvedValue' in k))), true, 'billing values are not sent to the browser');
  const ids = {};
  const nextId = (pre) => { ids[pre] = (ids[pre] || 9000) + 1; return `${pre}${ids[pre]}`; };
  const batch = billing.commit(live, p.token, {}, user, { nextId });
  eq([batch.kind, live.importBatches[0].id === batch.id], ['billing', true], 'one import batch of kind billing');
  eq([batch.summary.contractsNew, batch.summary.timelineNew], [p.counts.contracts.new, p.counts.timeline.created], 'apply creates what the preview showed');
  const codes = live.contracts.map((c) => c.code.toLowerCase());
  eq(codes.length === new Set(codes).size, true, 'contract codes stay unique');
  const cu = new Map(live.customers.map((c) => [c.code, c])), sb = new Map(live.sites.map((s) => [s.id, s]));
  const lctx = budgetContext(live, (id) => siteClass(live, sb.get(id), cu));
  const cu0 = new Map(before.customers.map((c) => [c.code, c])), sb0 = new Map(before.sites.map((s) => [s.id, s]));
  const bctx = budgetContext(before, (id) => siteClass(before, sb0.get(id), cu0));
  const tot = (d, cx, m) => d.sites.filter((s) => s.active !== false).reduce((a, s) => a + (s.contracts || []).reduce((x, e) => x + siteContractMonth(cx, s, e, m).budget, 0), 0);
  const closedIds = new Set(live.contracts.filter((c) => c.status === 'Closed' && !before.contracts.find((x) => x.id === c.id && x.status === 'Closed')).map((c) => c.id));
  eq([closedIds.size, batch.summary.contractsClosed, live.contracts.filter((c) => closedIds.has(c.id)).every((c) => c.active === false && c.closedReason)], [p.counts.contracts.closed, p.counts.contracts.closed, true], 'apply closes the contracts the preview listed (status Closed, inactive, reason kept)');
  eq(live.contracts.length, before.contracts.length + p.counts.contracts.new, 'no contract is deleted');
  const closedBudget = (m) => before.sites.filter((s) => s.active !== false).reduce((a, s) => a + (s.contracts || []).filter((e) => closedIds.has(e.contractId)).reduce((x, e) => x + siteContractMonth(bctx, s, e, m).budget, 0), 0);
  eq([tot(live, lctx, '2026-03'), tot(live, lctx, '2026-02')], [tot(before, bctx, '2026-03') - closedBudget('2026-03'), tot(before, bctx, '2026-02') - closedBudget('2026-02')], 'budgets before April 2026 change only by the closed contracts');
  eq([rateFor(live, {}, { businessUnit: 'TSS' }, '2026-05').rate, rateFor(live, {}, { businessUnit: 'TSS' }, '2026-06').rate, batch.summary.rateRowsChanged], [225, 250, 10], 'apply puts the Apr-May 2026 rows in the rate table');
  undo(live, batch.id, { isReferenced: () => false, syncSiteContracts });
  const strip = (d) => JSON.stringify({ contracts: d.contracts, customers: d.customers, opManagers: d.opManagers, contractMonths: d.contractMonths, sites: d.sites.map(({ contracts, ...s }) => s), rateTable: d.settings.rateTable });
  eq(strip(live) === strip(before), true, 'undo puts contracts (closed ones open again), sites, customers, OP managers, the timeline and the rate table back exactly');
  const proj = (d) => JSON.stringify(d.sites.map((s) => (s.contracts || []).map((e) => [e.code, e.approvedPoHeadcount, e.opManager])));
  eq(proj(live) === proj(before), true, 'site contract lists back as they were');
}
