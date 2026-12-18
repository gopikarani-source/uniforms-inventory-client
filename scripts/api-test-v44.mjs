// v4.4.0 checks, run from api-test.mjs (same server, same data copy):
//  - schema 7, the rate table (read, edit, reset, flat legacy mode) and a contract's own rate
//  - the billing workbook import: preview saves nothing, a user without Masters rights is refused, apply = ONE batch,
//    the new contracts' timeline, budgets with the Rescom / Industrial filter, undo puts everything back
//  - the contract timeline: edit a month, export to Excel, import an edited file as one batch, undo
import ExcelJS from 'exceljs';
import { sampleBook } from './unit-test-v44.mjs';

export async function run(ctx) {
  const { api, call, ok, tReq } = ctx;
  console.log('\nv4.4.0: rate table');
  const st = (await api('/settings')).body;
  ok(st.schema === 7, 'data schema 7', st.schema);
  const rt = (await api('/rate-table')).body;
  ok(rt.mode === 'table' && rt.rows.some((r) => r.field === 'businessUnit' && r.value === 'IAM West' && r.rate === 225 && r.from === '2026-04') && rt.rows.some((r) => r.field === 'all' && r.from === '2000-01' && r.rate === 250), 'FY 2026-27 rate table with the legacy row before April 2026', rt.rows);
  const bad = await api('/settings', { method: 'PUT', body: { rateTable: { rows: [{ field: 'segment', value: 'Rescom', rate: 250, from: '2026-04' }] } } });
  ok(bad.status === 400 && /Everything else/.test(bad.body.error), 'a table without a default row is refused', bad.body);
  const edited = await api('/settings', { method: 'PUT', body: { rateTable: { rows: [...rt.rows, { field: 'zone', value: 'IAM WEST', rate: 230, from: '2027-04', note: 'test' }] } } });
  ok(edited.status === 200 && (await api('/rate-table')).body.rows.length === rt.rows.length + 1, 'a row added (effective-dated)');
  await api('/settings', { method: 'PUT', body: { rateTable: null } });
  // v4.4.1: the default table has the workbooks' Apr-May 2026 rows (Rs 225), Rs 250 from June 2026
  const reset = (await api('/rate-table')).body.rows;
  ok(reset.length === 12 && reset.some((r) => r.value === 'TSS' && r.rate === 225 && r.from === '2026-04') && reset.some((r) => r.value === 'TSS' && r.rate === 250 && r.from === '2026-06'), 'reset to the default table (with the Apr-May 2026 rows)', reset);
  await api('/settings', { method: 'PUT', body: { rateTable: { rows: rt.rows } } });
  ok((await api('/rate-table')).body.rows.length === rt.rows.length, 'the v4.4.0 table put back for the checks below');
  const opts = (await api('/org/options')).body;
  ok(opts.segment.includes('Rescom') && opts.segment.includes('Industrial') && opts.businessUnit.includes('IAM West'), 'Rescom, Industrial and IAM West offered in the filters', opts.segment);

  console.log('\nv4.4.0: contract own rate');
  const list = (await api('/contracts')).body;
  const ct = list.find((c) => c.status === 'Active' && c.approvedPoHeadcount > 0 && c.siteIds.length === 1);
  ok(ct && ct.rateOverride === false && ct.ratePerHead === 250 && /from/.test(ct.rateSource || ''), 'contracts follow the rate table after the upgrade', ct && { r: ct.ratePerHead, o: ct.rateOverride, s: ct.rateSource });
  const body = (c, patch) => ({ code: c.code, name: c.name, customerCode: c.customerCode || '', siteIds: c.siteIds, opManager: c.opManager || '', startDate: c.startDate || '', endDate: c.endDate || '', approvedPoHeadcount: c.approvedPoHeadcount, poNumber: c.poNumber || '', monthlyBudget: c.monthlyBudget || 0, status: c.status, allocation: c.allocation || {}, ...patch });
  await api(`/contracts/${ct.id}`, { method: 'PUT', body: body(ct, { rateOverride: true, ratePerHead: 300 }) });
  let ct2 = (await api('/contracts')).body.find((c) => c.id === ct.id);
  ok(ct2.rateOverride === true && ct2.ratePerHead === 300 && ct2.budget === ct2.monthHeadcount * 300, 'own rate Rs 300 beats the table', { r: ct2.ratePerHead, b: ct2.budget, hc: ct2.monthHeadcount });
  await api('/settings', { method: 'PUT', body: { rateMode: 'flat' } });
  ct2 = (await api('/contracts')).body.find((c) => c.id === ct.id);
  ok(ct2.ratePerHead === 300, 'the own rate also beats Flat (legacy) mode');
  await api('/settings', { method: 'PUT', body: { rateMode: 'table' } });
  await api(`/contracts/${ct.id}`, { method: 'PUT', body: body(ct, { rateOverride: false, ratePerHead: null }) });
  ct2 = (await api('/contracts')).body.find((c) => c.id === ct.id);
  ok(ct2.rateOverride === false && ct2.ratePerHead === 250, 'back to the rate table');

  console.log('\nv4.4.0: contract timeline');
  const tl = await api(`/contracts/${ct.id}/timeline?from=2026-02&to=2026-12`);
  ok(tl.status === 200 && tl.body.months.length === 11 && tl.body.months[0].basis === 'before timeline' && tl.body.months[3].basis === 'contract', 'timeline: before April 2026 the old rule, then the contract headcount', tl.body.months?.slice(0, 4));
  const put = await api(`/contracts/${ct.id}/timeline`, { method: 'PUT', body: { rows: [{ month: '2026-09', hc: ct.approvedPoHeadcount + 2, note: 'test' }], from: '2026-08', to: '2026-12' } });
  const m = Object.fromEntries((put.body.months || []).map((x) => [x.month, x]));
  ok(put.status === 200 && m['2026-09']?.basis === 'month' && m['2026-09'].hc === ct.approvedPoHeadcount + 2 && m['2026-10']?.basis === 'carried' && m['2026-10'].carriedFrom === '2026-09' && m['2026-08']?.basis === 'contract', 'a month typed in; later months carry it forward', put.body.months?.map((x) => [x.month, x.hc, x.basis]));
  ok((await api(`/contracts/${ct.id}/timeline`, { method: 'PUT', body: { rows: [{ month: '2026-13', hc: 1 }] } })).status === 400, 'a wrong month is refused');
  ok((await call(tReq, `/contracts/${ct.id}/timeline`, { method: 'PUT', body: { rows: [{ month: '2026-09', hc: 1 }] } })).status === 403, 'a requester cannot edit the timeline');
  const x = await api(`/export/contract-timeline?id=${ct.id}&from=2026-08&to=2026-11`);
  ok(x.status === 200 && /spreadsheet/.test(x.type), 'timeline exported to Excel');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(x.body);
  const ws = wb.getWorksheet('Timeline');
  const head = ws.getRow(1).values;
  ok(['Contract code', 'Month', 'Approved headcount', 'Rate per head', 'Budget', 'Basis'].every((h) => head.includes(h)) && ws.rowCount === 5, 'export: one row per month with headcount, rate, budget and basis', head);
  const hcCol = head.indexOf('Approved headcount'), mCol = head.indexOf('Month');
  let target = 0;
  ws.eachRow((r, n) => { if (n > 1 && r.getCell(mCol).value === '2026-11') target = n; });
  ws.getRow(target).getCell(hcCol).value = 3;
  ws.addRow(['NO-SUCH-CODE', '', '2026-11', 4]);
  const file = Buffer.from(await wb.xlsx.writeBuffer()).toString('base64');
  const pv = await api('/contracts/timeline/import/preview', { method: 'POST', body: { file, fileName: 'timeline.xlsx' } });
  ok(pv.status === 200 && !pv.body.ok && pv.body.errors.some((e) => e.row === 6 && /does not exist/.test(e.error)), 'import preview: row-numbered error for an unknown contract', pv.body.errors);
  ws.spliceRows(6, 1);
  const pv2 = await api('/contracts/timeline/import/preview', { method: 'POST', body: { file: Buffer.from(await wb.xlsx.writeBuffer()).toString('base64'), fileName: 'timeline.xlsx' } });
  ok(pv2.body.ok && pv2.body.summary.new === 1 && pv2.body.summary.carriedSkipped >= 1, 'import preview: one month to add, unchanged carried rows left alone', pv2.body.summary);
  const cm = await api('/contracts/timeline/import/commit', { method: 'POST', body: { token: pv2.body.token } });
  const after = (await api(`/contracts/${ct.id}/timeline?from=2026-11&to=2026-11`)).body.months[0];
  ok(cm.status === 200 && cm.body.kind === 'timeline' && after.hc === 3 && after.basis === 'month', 'timeline import applied as one batch', { batch: cm.body.summary, after });
  const un = await api(`/import/batches/${cm.body.id}/undo`, { method: 'POST' });
  const back = (await api(`/contracts/${ct.id}/timeline?from=2026-11&to=2026-11`)).body.months[0];
  ok(un.status === 200 && back.basis === 'carried', 'timeline import undone', back);

  console.log('\nv4.4.0: import from billing workbook');
  const before = { contracts: (await api('/contracts')).body.length, sites: (await api('/sites')).body.length };
  const files = [{ name: 'Billing vs payroll test.xlsx', file: (await sampleBook()).toString('base64') }];
  ok((await call(tReq, '/billing-import/preview', { method: 'POST', body: { files } })).status === 403, 'a requester cannot use the billing import');
  const p = await api('/billing-import/preview', { method: 'POST', body: { files } });
  ok(p.status === 200 && p.body.counts.contracts.new === 2 && p.body.counts.timeline.created === 8 && p.body.choices.length === 4, 'preview: 2 new contracts, 8 timeline months, 4 months', p.body.counts);
  ok(p.body.choices.find((c) => c.month === '2026-10').chosen === 'PUNE Correction Oct26' && p.body.choices.find((c) => c.month === '2026-11').reconciles === false, 'preview: sheet choice and months that do not reconcile listed');
  ok(p.body.issues.some((i) => i.type === 'Row ignored' && i.row) && p.body.budget.length >= 9, 'preview: row-numbered issues and budget before / after per month');
  ok(!JSON.stringify(p.body).includes('approvedValue') && !JSON.stringify(p.body).includes('consolidatedValue'), 'preview sends no billing values');
  ok((await api('/contracts')).body.length === before.contracts, 'preview saves nothing');
  const rp = await api('/billing-import/repreview', { method: 'POST', body: { token: p.body.token, mappings: {} } });
  ok(rp.status === 200 && rp.body.counts.contracts.new === 2, 'check again with Did-you-mean choices without uploading again');
  ok(p.body.counts.contracts.closed === 0 && /only when the Industrial and the Residential/.test(p.body.closeSkipped) && p.body.appNotInWorkbooks.length > 0, 'v4.4.1: one workbook alone closes nothing (says why)', { closed: p.body.counts.contracts.closed, skip: p.body.closeSkipped });
  ok(p.body.rateChanges.length === 10 && p.body.options.missing === 'zero', 'v4.4.1: the Apr-May 2026 rate rows and "missing = 0" are the defaults', p.body.options);
  const ap = await api('/billing-import/commit', { method: 'POST', body: { token: p.body.token, mappings: {} } });
  ok(ap.status === 200 && ap.body.kind === 'billing' && ap.body.summary.contractsNew === 2 && ap.body.summary.timelineNew === 8, 'applied as ONE import batch', ap.body.summary);
  ok((await api('/billing-import/commit', { method: 'POST', body: { token: p.body.token } })).status === 400, 'the same preview cannot be applied twice');
  const all = (await api('/contracts')).body;
  const west = all.find((c) => c.code === 'CT00002/2026');
  ok(all.length === before.contracts + 2 && west && west.segment === 'Industrial' && west.businessUnit === 'IAM West' && west.region === 'MH' && west.timelineMonths === 4, 'new contract with Segment / BU / Region from the sheet and its 4 months', west && { s: west.segment, bu: west.businessUnit, r: west.region, n: west.timelineMonths });
  const wt = (await api(`/contracts/${west.id}/timeline?from=2026-07&to=2026-12`)).body.months;
  const w = Object.fromEntries(wt.map((t) => [t.month, t]));
  ok(w['2026-07'].budget === 0 && w['2026-08'].hc === 5 && w['2026-08'].rate === 225 && w['2026-08'].budget === 1125 && w['2026-11'].hc === 8 && w['2026-12'].basis === 'carried', 'timeline: month headcount x IAM West Rs 225; carried forward after the last month', wt.map((t) => [t.month, t.hc, t.rate, t.budget, t.basis]));
  ok((w['2026-08'].source || '').includes('Aug-26'), 'each month says which sheet and row it came from', w['2026-08'].source);
  const bud = (await api('/budgets?from=2026-08&to=2026-11&groupBy=contract&seg=Industrial')).body;
  const row = (bud.rows || []).find((r) => JSON.stringify(r).includes('CT00002/2026'));
  ok(row && Math.round(row.periodBudget) === (5 + 5 + 5 + 8) * 225, 'Budgets: period budget = sum of month headcount x rate (Industrial filter)', row && { pb: row.periodBudget });
  const resc = (await api('/budgets?from=2026-08&to=2026-11&groupBy=contract&seg=Rescom')).body;
  ok(resc.rows && !(resc.rows || []).some((r) => JSON.stringify(r).includes('CT00002/2026')), 'Budgets with the Rescom filter leave the Industrial contract out');
  const batches = (await api('/import/batches?kind=billing')).body;
  ok(batches[0]?.id === ap.body.id, 'listed under recent billing imports');
  const u = await api(`/import/batches/${ap.body.id}/undo`, { method: 'POST' });
  const afterUndo = (await api('/contracts')).body;
  ok(u.status === 200 && afterUndo.length === before.contracts && !afterUndo.some((c) => c.code === 'CT00002/2026') && (await api('/sites')).body.length === before.sites, 'undo removes the contracts, sites and timeline the load created', { n: afterUndo.length, want: before.contracts });
  const rtBack = (await api('/rate-table')).body.rows;
  ok(JSON.stringify(rtBack) === JSON.stringify(rt.rows), 'v4.4.1: undo puts the rate table back', rtBack.length);
}
