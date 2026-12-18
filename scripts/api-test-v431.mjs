// v4.3.1 checks, run from api-test.mjs (same server, same data copy):
//  the reviewed Segment / BU / Region suggestions workbook (scripts/build-class-review.mjs) uploaded back through the
//  Customers (or Sites) import: Keep? = Yes uses the suggestion, Edit uses the Final columns, No / blank changes
//  nothing; both sheets in ONE batch; only the three fields change; undo puts everything back.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import ExcelJS from 'exceljs';

export async function run(ctx) {
  const { api, call, ok, tHd } = ctx;
  console.log('\nv4.3.1: reviewed Segment / BU / Region file through the Customers / Sites import');
  // build the review file from the test data, exactly as for docs/segment-bu-region-suggestions.xlsx
  await new Promise((r) => setTimeout(r, 2500)); // let the server write its data file
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uinv-review-'));
  const out = path.join(dir, 'review.xlsx');
  const dbFile = path.join(process.env.TEST_DATA_DIR || '', 'db.json');
  const gen = spawnSync(process.execPath, ['scripts/build-class-review.mjs', dbFile, out], { encoding: 'utf8' });
  ok(gen.status === 0 && fs.existsSync(out), 'review workbook built from the data (read only)', gen.stderr?.slice(-400));
  if (!fs.existsSync(out)) return;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(out);
  ok(['Instructions', 'Customers', 'Sites', 'Summary'].every((n) => wb.getWorksheet(n)), 'sheets: Instructions, Customers, Sites, Summary');
  const C = wb.getWorksheet('Customers'), S = wb.getWorksheet('Sites');
  const head = (ws) => Object.fromEntries(ws.getRow(1).values.map((v, i) => [v, i]).filter(([v]) => v));
  const hc = head(C), hs = head(S);
  ok(['Customer', 'Suggested Segment', 'Suggested BU', 'Suggested Region', 'Source file', 'Source sheet / cell', 'Confidence', 'Keep?', 'Final Segment', 'Final BU', 'Final Region'].every((h) => hc[h]), 'Customers columns', Object.keys(hc));
  ok(['Site', 'Customer', 'Inherits Segment', 'Suggested override Region', 'Confidence', 'Keep?', 'Final Region'].every((h) => hs[h]), 'Sites columns', Object.keys(hs));
  ok(C.getCell(2, hc['Keep?']).dataValidation?.formulae?.[0] === '"Yes,No,Edit"', 'Keep? has the Yes / No / Edit list');

  const rowsOf = (ws, h) => { const out2 = []; ws.eachRow((r, n) => { if (n > 1) out2.push({ n, get: (k) => String(r.getCell(h[k]).value ?? '') }); }); return out2; };
  const custBefore = (await api('/customers')).body;
  const sitesBefore = (await api('/sites')).body;
  const cRows = rowsOf(C, hc), sRows = rowsOf(S, hs);
  const blankCust = (r) => { const c = custBefore.find((x) => x.code === r.get('Customer code')); return c && !c.segment && !c.businessUnit && !c.region; };
  // Yes: a customer with a full suggestion and nothing set yet; Edit: another blank customer; No: a third
  const yesC = cRows.find((r) => r.get('Suggested Segment') && r.get('Suggested BU') && r.get('Suggested Region') && blankCust(r)) || cRows.find(blankCust);
  const editC = cRows.find((r) => r !== yesC && blankCust(r));
  const noC = cRows.find((r) => r !== yesC && r !== editC && blankCust(r));
  // a site of another customer: Edit with only Final Region (its other fields stay as they are)
  const editS = sRows.find((r) => r.get('Customer code') && ![yesC, editC, noC].some((c) => c?.get('Customer code') === r.get('Customer code')) && sitesBefore.find((s) => s.id === r.get('Site ID') && !s.region));
  ok(!!(yesC && editC && noC && editS), 'rows to test found in the review file');
  if (!(yesC && editC && noC && editS)) return;
  const setC = (r, keep, fin = {}) => { C.getCell(r.n, hc['Keep?']).value = keep; for (const [k, v] of Object.entries(fin)) C.getCell(r.n, hc[k]).value = v; };
  setC(yesC, 'Yes');
  setC(editC, 'Edit', { 'Final Segment': 'Commercial', 'Final BU': 'T431-BU', 'Final Region': 'KA' });
  setC(noC, 'No', { 'Final Segment': 'Ignored' });
  S.getCell(editS.n, hs['Keep?']).value = 'Edit';
  S.getCell(editS.n, hs['Final Region']).value = 'T431-RG';
  const yesHasSug = !!yesC.get('Suggested Segment');
  if (!yesHasSug) setC(yesC, 'Edit', { 'Final Segment': 'Residential' });

  // a bad Keep? value is reported by sheet and row, and nothing can be imported
  const badRow = cRows.find((r) => ![yesC, editC, noC].includes(r));
  C.getCell(badRow.n, hc['Keep?']).value = 'Maybe';
  let file = Buffer.from(await wb.xlsx.writeBuffer()).toString('base64');
  let pv = (await api('/import/customers/preview', { method: 'POST', body: { file, fileName: 'segment-bu-region-suggestions.xlsx' } })).body;
  ok(pv.review && !pv.ok && pv.errors.some((e) => e.row === badRow.n && /Customers/.test(e.column) && /Yes, No or Edit/.test(e.message)), 'Keep? = "Maybe" is refused with sheet and row', pv.errors?.slice(0, 3));
  C.getCell(badRow.n, hc['Keep?']).value = null;

  file = Buffer.from(await wb.xlsx.writeBuffer()).toString('base64');
  // the same file through the Sites import gives the same plan (both sheets are read)
  const pvS = (await api('/import/sites/preview', { method: 'POST', body: { file, fileName: 'segment-bu-region-suggestions.xlsx' } })).body;
  ok(pvS.review && pvS.ok && pvS.summary.classCustomers === 2 && pvS.summary.classSites === 1, 'Sites import reads both sheets too: 2 customers, 1 site', pvS.summary || pvS.errors);
  ok((await call(tHd, '/import/customers/preview', { method: 'POST', body: { file, fileName: 'x.xlsx' } })).status === 403, 'Help Desk cannot upload it');
  pv = (await api('/import/customers/preview', { method: 'POST', body: { file, fileName: 'segment-bu-region-suggestions.xlsx' } })).body;
  ok(pv.review && pv.ok && pv.token && pv.summary.classCustomers === 2 && pv.summary.classSites === 1 && pv.summary.leftAsIs >= 1, 'preview: 2 customers, 1 site, the rest left as they are', pv.summary || pv.errors);
  const b = (await api('/import/commit', { method: 'POST', body: { token: pv.token } })).body;
  ok(b?.id && b.kind === 'customers' && b.summary.classCustomers === 2 && b.summary.classSites === 1, 'one import batch for customers and sites', b?.summary);

  const custAfter = (await api('/customers')).body;
  const sitesAfter = (await api('/sites')).body;
  const cy = custAfter.find((x) => x.code === yesC.get('Customer code'));
  const want = yesHasSug ? { segment: yesC.get('Suggested Segment'), businessUnit: yesC.get('Suggested BU'), region: yesC.get('Suggested Region') } : { segment: 'Residential' };
  ok(Object.entries(want).every(([k, v]) => cy[k] === v), 'Keep? = Yes: the suggested values are applied', { got: { s: cy.segment, b: cy.businessUnit, r: cy.region }, want });
  const ce = custAfter.find((x) => x.code === editC.get('Customer code'));
  ok(ce.segment === 'Commercial' && ce.businessUnit === 'T431-BU' && ce.region === 'KA', 'Keep? = Edit: the Final columns are applied', { s: ce.segment, b: ce.businessUnit, r: ce.region });
  const cn = custAfter.find((x) => x.code === noC.get('Customer code'));
  ok(!cn.segment && !cn.businessUnit && !cn.region, 'Keep? = No: unchanged (even with a Final value typed)');
  const c0 = custBefore.find((x) => x.code === ce.code);
  ok(ce.name === c0.name && ce.active === c0.active && ce.approvalMode === c0.approvalMode, 'only Segment / BU / Region change on the customer');
  const se = sitesAfter.find((s) => s.id === editS.get('Site ID'));
  const s0 = sitesBefore.find((s) => s.id === se.id);
  ok(se.region === 'T431-RG' && se.effRegion === 'T431-RG' && se.name === s0.name && se.customerCode === s0.customerCode && se.opManager === s0.opManager, 'site: Final Region applied as its own value, nothing else changed', { r: se.region });
  ok((se.segment || '') === (s0.segment || '') && (se.businessUnit || '') === (s0.businessUnit || ''), 'site: blank Final columns without a suggestion leave the field as it is');
  const sitesOfYes = sitesAfter.filter((s) => s.customerCode === cy.code && s.active !== false);
  ok(sitesOfYes.every((s) => s.effSegment === cy.segment), 'the customer\'s sites inherit the applied values', sitesOfYes.map((s) => s.effSegment).slice(0, 3));
  const listed = (await api('/import/batches?kind=customers')).body || [];
  ok(listed[0]?.id === b.id, 'the batch is listed under Recent imports (Customers)');

  const u = await api(`/import/batches/${b.id}/undo`, { method: 'POST' });
  ok(u.status === 200, 'undo the whole batch');
  const custUndo = (await api('/customers')).body;
  const sitesUndo = (await api('/sites')).body;
  const same = (a, z) => ['segment', 'businessUnit', 'region'].every((k) => (a?.[k] || '') === (z?.[k] || ''));
  ok([yesC, editC].every((r) => same(custUndo.find((x) => x.code === r.get('Customer code')), custBefore.find((x) => x.code === r.get('Customer code')))), 'undo: customers back to before');
  ok(same(sitesUndo.find((s) => s.id === se.id), s0), 'undo: site back to before');
  fs.rmSync(dir, { recursive: true, force: true });
}
