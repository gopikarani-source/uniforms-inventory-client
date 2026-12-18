// v4.4.0: reader for the monthly "Billing vs Payroll" workbooks (the Industrial consolidated workbook and the
// Residential workbook). Only what a uniform app needs is read: contract, site, OP manager, contract number,
// vertical / sub-vertical / zone, region, contract type, PO headcount and the CUSTOMER-APPROVED headcount and value.
// Billing value, payroll and GP% are never read.
//
// Every sheet is read by header NAME, not by position: the header row is found by looking for "Sl No" and a
// contract column in the first rows (row 1 in some sheets, row 2 in others), and columns with a blank header are
// recognised from their contents (contract numbers, RES / COM / TSS codes, site names).
//
// A month can have more than one sheet ("April-2026" and "April-2026 (2)", "Oct-26" and "PUNE Correction Oct26").
// chooseSheets() picks, for each month, the sheet whose total approved headcount and approved value match the
// workbook's own "Consolidated" sheet; when both or neither match it prefers the later "(2)" / correction sheet.
import ExcelJS from 'exceljs';

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const key = (v) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const ym = (d) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
export const CODE_RE = /^R?CT[_A-Z]*\d+[\/-]?\d*(-\d+)?$/i;

export function cellValue(v) {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    if ('error' in v) return null;
    if ('result' in v) return cellValue(v.result);
    if ('formula' in v || 'sharedFormula' in v) return null;
    if ('richText' in v) return v.richText.map((x) => x.text).join('');
    if ('text' in v) return String(v.text);
    return null;
  }
  return v;
}
const text = (v) => {
  const x = cellValue(v);
  if (x === null) return '';
  if (x instanceof Date) return x.toISOString().slice(0, 10);
  return String(x).replace(/\s+/g, ' ').trim();
};
const num = (v) => {
  const x = cellValue(v);
  if (x === null || x === '' || x instanceof Date) return null;
  const n = typeof x === 'number' ? x : Number(String(x).replace(/[,\sâ‚¹]/g, ''));
  return Number.isFinite(n) ? n : null;
};

/** month of a sheet name, e.g. "April-2026 (2)" -> 2026-04, "Oct-26" -> 2026-10, "PUNE Correction Oct26" -> 2026-10 */
export function monthOfName(name) {
  const m = String(name).toLowerCase().match(/(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s*[-' ]?\s*(\d{4}|\d{2})(?!\d)/);
  if (!m) return null;
  const y = m[2].length === 2 ? 2000 + Number(m[2]) : Number(m[2]);
  return `${y}-${String(MONTHS[m[1]]).padStart(2, '0')}`;
}
/** how "late" a variant of a month sheet is: base 0, "(2)" 2, "(3)" 3, a correction 9 */
export function variantRank(name) {
  if (/correct/i.test(name)) return 9;
  const m = String(name).match(/\((\d+)\)/);
  return m ? Number(m[1]) : 0;
}

// header name -> field. The first matching column wins unless "last" is set.
const FIELDS = [
  ['slNo', (k) => k === 'slno' || k === 'sno' || k === 'slnumber'],
  ['month', (k) => k === 'month'],
  ['contract', (k) => k.startsWith('contra') && !k.startsWith('contractno') && !k.startsWith('contracttype')],
  ['site', (k) => k === 'sitename' || k === 'site'],
  ['om', (k) => k === 'operationmanager' || k === 'opsmanager' || k === 'opmanager'],
  ['omLast', (k) => k === 'operationsmanager', true],
  ['contractNo', (k) => k === 'contractno' || k === 'contractnumber'],
  ['sla', (k) => k === 'slakpi'],
  ['vertical', (k) => k === 'verticals' || k === 'vertical'],
  ['subVertical', (k) => k === 'subvertica' || k === 'subvertical'],
  ['zone', (k) => k === 'subverticalzone'],
  ['contractType', (k) => k.startsWith('contracttype')],
  ['region', (k) => k === 'region'],
  ['poHc', (k) => k === 'poheadcount'],
  ['approvedValue', (k) => k === 'customerapprovedvalueasperpo'],
  ['approvedHc', (k) => k === 'customerapprovedvalueasperpoheadcount'],
  ['uniform', (k) => k.startsWith('uniformcostperperson')],
  // only to check the uniform rate per person the sheets use (uniform cost / headcount); never stored
  ['billingHc', (k) => k === 'billingheadcount' || k === 'actualbillingheadcount'],
  ['payrollHc', (k) => k === 'payrollpayoutheadcount' || k === 'payrollheadcount'],
];

/** "Uniform cost Per person (TN: 200 PUNE: 217)" -> { TN: 200, PUNE: 217 }; "(250)" -> { ALL: 250 } */
export function parseUniformHeader(h) {
  const out = {};
  const s = String(h || '');
  for (const m of s.matchAll(/([A-Za-z]+)\s*[:=-]\s*(\d+(?:\.\d+)?)/g)) out[m[1].toUpperCase()] = Number(m[2]);
  if (!Object.keys(out).length) {
    const m = s.match(/\((\d+(?:\.\d+)?)\)/);
    if (m) out.ALL = Number(m[1]);
  }
  return out;
}

function findHeader(ws) {
  for (let r = 1; r <= Math.min(8, ws.rowCount); r++) {
    const row = ws.getRow(r);
    const keys = [];
    row.eachCell({ includeEmpty: false }, (c, col) => (keys[col] = key(text(c.value))));
    if (keys.some((k) => k === 'slno') && keys.some((k) => k && k.startsWith('contra'))) return { r, keys, raw: row };
  }
  return null;
}

/** read one month sheet; null when it is not a contract sheet */
export function readSheet(ws) {
  const h = findHeader(ws);
  if (!h) return null;
  const cols = {};
  const headers = {};
  const maxCol = Math.min(ws.columnCount, 120);
  for (let c = 1; c <= maxCol; c++) {
    const k = h.keys[c];
    if (!k) continue;
    for (const [f, test, last] of FIELDS) {
      if (!test(k)) continue;
      if (cols[f] && !last) continue;
      cols[f] = c;
      headers[f] = text(h.raw.getCell(c).value);
    }
  }
  if (!cols.approvedHc || !cols.contract) return null;
  // blank-header columns between the contract and the region: recognise contract numbers, sub-verticals and sites
  const firstData = h.r + 1;
  const lastData = Math.min(ws.rowCount, firstData + 150);
  const inferred = {};
  for (let c = cols.contract + 1; c < (cols.region || cols.contract + 9); c++) {
    if (h.keys[c]) continue;
    const vals = [];
    for (let r = firstData; r <= lastData; r++) {
      const t = text(ws.getRow(r).getCell(c).value);
      if (t) vals.push(t);
    }
    if (!vals.length) continue;
    const share = (f) => vals.filter(f).length / vals.length;
    if (!cols.contractNo && share((v) => CODE_RE.test(v)) >= 0.5) { cols.contractNo = c; inferred.contractNo = c; continue; }
    if (!cols.subVertical && share((v) => /^(RES|COM|TSS|IAM|RESI|IND)$/i.test(v)) >= 0.6) { cols.subVertical = c; inferred.subVertical = c; continue; }
    if (!cols.site && share((v) => typeof v === 'string' && !/^\d+(\.\d+)?$/.test(v)) >= 0.6 && (!cols.om || c < cols.om || cols.om < cols.contract)) { cols.site = c; inferred.site = c; }
  }
  const rows = [];
  const ignored = [];
  const monthsSeen = {};
  for (let r = firstData; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const get = (f) => (cols[f] ? row.getCell(cols[f]).value : null);
    const contract = text(get('contract'));
    // skip totals, merged section titles ("Commercial BILLING VS PAYROLL Oct-2026") and repeated header rows
    if (!contract || /total|grand|billing\s*vs\s*payroll/i.test(contract) || /^-?\d+(\.\d+)?$/.test(contract) || key(contract) === h.keys[cols.contract]) continue;
    const approvedHc = num(get('approvedHc'));
    const approvedValue = num(get('approvedValue'));
    const poHc = num(get('poHc'));
    if (approvedHc === null && approvedValue === null && poHc === null) continue;
    const mv = cellValue(get('month'));
    if (mv instanceof Date) monthsSeen[ym(mv)] = (monthsSeen[ym(mv)] || 0) + 1;
    const code = text(get('contractNo')).toUpperCase().replace(/\s+/g, '');
    const sl = text(get('slNo'));
    // a contract row has a serial number or a contract number; anything else is a subtotal or a note row
    if (!/^\d+(\.0+)?$/.test(sl) && !CODE_RE.test(code)) {
      ignored.push({ row: r, contract, approvedHc, approvedValue, why: 'no Sl No and no contract number (subtotal or note row)' });
      continue;
    }
    rows.push({
      row: r, slNo: text(get('slNo')), contract, site: text(get('site')), om: text(get('om')) || text(get('omLast')),
      contractNo: CODE_RE.test(code) ? code : '', contractNoRaw: text(get('contractNo')), sla: text(get('sla')),
      vertical: text(get('vertical')), subVertical: text(get('subVertical')), zone: text(get('zone')), contractType: text(get('contractType')),
      region: text(get('region')).toUpperCase(), poHc, approvedHc, approvedValue,
      uniformCost: num(get('uniform')), billingHc: num(get('billingHc')), payrollHc: num(get('payrollHc')),
    });
  }
  const top = Object.entries(monthsSeen).sort((a, b) => b[1] - a[1])[0];
  return {
    name: ws.name, hidden: ws.state && ws.state !== 'visible', headerRow: h.r, cols, headers, inferred, rows, ignored,
    monthFromCells: top ? top[0] : null, monthFromName: monthOfName(ws.name), uniformRates: parseUniformHeader(headers.uniform),
    uniformHeader: headers.uniform || '',
    totals: { approvedHc: rows.reduce((a, x) => a + (x.approvedHc || 0), 0), approvedValue: rows.reduce((a, x) => a + (x.approvedValue || 0), 0) },
  };
}

/** the "Consolidated" sheet: per month, the overall approved headcount and approved value (rupees) */
export function readConsolidated(ws) {
  if (!ws) return null;
  let hr = null;
  for (let r = 1; r <= 6 && !hr; r++) {
    let hit = false;
    ws.getRow(r).eachCell((c) => { if (key(text(c.value)) === 'customerapprovedvalueasperpoheadcount') hit = true; });
    if (hit) hr = r;
  }
  if (!hr) return null;
  const groups = [];
  const head = ws.getRow(hr), grp = ws.getRow(hr - 1 >= 1 ? hr - 1 : hr);
  for (let c = 1; c <= Math.min(ws.columnCount, 200); c++) {
    if (key(text(head.getCell(c).value)) !== 'customerapprovedvalueasperpoheadcount') continue;
    // the value column is the next "Customer Approved Value as per PO" after the headcount in the same group
    let vc = null;
    for (let d = c + 1; d <= c + 4; d++) if (key(text(head.getCell(d).value)) === 'customerapprovedvalueasperpo') { vc = d; break; }
    groups.push({ name: text(grp.getCell(c).value), hcCol: c, valueCol: vc });
  }
  // the overall group: "Industrial" / "Industrail", "... Over All", "Total"; else the last one
  const overall = groups.filter((g) => /industr|over\s*all|total/i.test(g.name)).pop() || groups[groups.length - 1];
  if (!overall) return null;
  const months = {};
  for (let r = hr + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const d = cellValue(row.getCell(1).value);
    if (!(d instanceof Date)) continue;
    const hc = num(row.getCell(overall.hcCol).value);
    const val = overall.valueCol ? num(row.getCell(overall.valueCol).value) : null;
    if (hc === null && val === null) continue;
    months[ym(d)] = { approvedHc: hc, approvedValue: val === null ? null : val * 100000, valueLakhs: val, row: r };
  }
  return { group: overall.name, groups: groups.map((g) => g.name), months };
}

/** Residential or Industrial, from the file name or the sheets */
export function detectKind(fileName, sheets) {
  if (/resi/i.test(fileName || '')) return 'residential';
  const vals = sheets.flatMap((s) => s.rows.slice(0, 20).map((r) => `${r.zone} ${r.vertical} ${r.subVertical}`)).join(' ').toUpperCase();
  return /RESCOM|RESI-|\bRES\b/.test(vals) && !/\bTSS\b|\bIAM\b/.test(vals) ? 'residential' : 'industrial';
}

/** read a whole workbook (buffer or path) */
export async function readWorkbook(src, fileName = '') {
  const wb = new ExcelJS.Workbook();
  if (Buffer.isBuffer(src) || src instanceof ArrayBuffer) await wb.xlsx.load(src);
  else await wb.xlsx.readFile(src);
  const sheets = [];
  const skipped = [];
  for (const ws of wb.worksheets) {
    if (/consolidated|dash ?board|chart|summ|budget|^sheet\d*$|petty|conve/i.test(ws.name)) { skipped.push({ name: ws.name, why: 'not a month sheet' }); continue; }
    const s = readSheet(ws);
    if (!s) { skipped.push({ name: ws.name, why: 'no contract header (Sl No / Contract / approved headcount)' }); continue; }
    s.month = s.monthFromCells || s.monthFromName;
    s.rank = variantRank(ws.name);
    sheets.push(s);
  }
  // v4.4.1: a sheet copied from the month before keeps the old dates in its Month column ("Nov-26" whose Month cells
  // still say Oct-26). When the cells give a month that another sheet is NAMED for, and this sheet's name gives a
  // different month, the name wins and the sheet is flagged.
  const named = new Map();
  for (const s of sheets) if (s.monthFromName) (named.get(s.monthFromName) || named.set(s.monthFromName, []).get(s.monthFromName)).push(s);
  for (const s of sheets) {
    if (!s.monthFromCells || !s.monthFromName || s.monthFromCells === s.monthFromName) continue;
    if ((named.get(s.monthFromCells) || []).some((o) => o !== s)) {
      s.month = s.monthFromName;
      s.monthNote = `The Month column says ${s.monthFromCells}, but sheet "${(named.get(s.monthFromCells) || [])[0].name}" is that month: taken as ${s.monthFromName} from the sheet name.`;
    }
  }
  const consolidated = readConsolidated(wb.worksheets.find((w) => /^consolidated$/i.test(w.name.trim())));
  return { fileName, kind: detectKind(fileName, sheets), sheets, skipped, consolidated };
}

const HC_TOL = 0.5;
const valueTol = (v) => Math.max(50000, Math.abs(v || 0) * 0.001); // 0.5 lakh or 0.1%

/**
 * For each month: the candidate sheets, how each reconciles with the Consolidated sheet, and the chosen one.
 * Rule (user decision 3): the sheet whose approved headcount and approved value match Consolidated; if both or
 * neither match, the later "(2)" / correction sheet.
 */
export function chooseSheets(book, { fromMonth = '0000-00', toMonth = '9999-99' } = {}) {
  const byMonth = new Map();
  for (const s of book.sheets) {
    if (!s.month || s.month < fromMonth || s.month > toMonth) continue;
    (byMonth.get(s.month) || byMonth.set(s.month, []).get(s.month)).push(s);
  }
  const out = [];
  for (const [month, list] of [...byMonth.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const cons = book.consolidated?.months?.[month] || null;
    const cands = list.map((s) => {
      const hcOk = cons && cons.approvedHc !== null ? Math.abs(s.totals.approvedHc - cons.approvedHc) <= HC_TOL : null;
      const valOk = cons && cons.approvedValue !== null ? Math.abs(s.totals.approvedValue - cons.approvedValue) <= valueTol(cons.approvedValue) : null;
      return { sheet: s.name, rank: s.rank, hidden: s.hidden, rows: s.rows.length, approvedHc: s.totals.approvedHc, approvedValue: s.totals.approvedValue, hcOk, valOk, score: (hcOk ? 1 : 0) + (valOk ? 1 : 0) };
    });
    const best = Math.max(...cands.map((c) => c.score));
    const top = cands.filter((c) => c.score === best).sort((a, b) => b.rank - a.rank);
    const chosen = top[0];
    let reason;
    if (!cons) reason = list.length > 1 ? 'No Consolidated figure for this month: the later sheet was taken.' : 'Only sheet for this month (no Consolidated figure to check).';
    else if (best === 2) reason = top.length > 1 ? 'Both sheets match Consolidated: the later sheet was taken.' : 'Matches Consolidated (headcount and value).';
    else if (best === 1) reason = `${top.length > 1 ? 'Several sheets partly match' : 'Partly matches'} Consolidated (${chosen.hcOk ? 'headcount' : 'value'} only)${top.length > 1 ? ': the later sheet was taken' : ''}.`;
    else reason = list.length > 1 ? 'No sheet matches Consolidated: the later sheet was taken.' : 'Does not match Consolidated.';
    // a headcount difference that equals the rows of one region (for example a SAUDI contract left out of Consolidated)
    let explained = '';
    const chosenSheet = list.find((s) => s.name === chosen.sheet);
    if (cons && cons.approvedHc !== null && !chosen.hcOk) {
      const diff = chosen.approvedHc - cons.approvedHc;
      const byRegion = {};
      for (const r of chosenSheet.rows) byRegion[r.region || '(blank)'] = (byRegion[r.region || '(blank)'] || 0) + (r.approvedHc || 0);
      const hit = Object.entries(byRegion).find(([, v]) => Math.abs(v - diff) <= HC_TOL && v !== 0);
      if (hit) explained = `The headcount difference (${diff}) equals the ${hit[0]} rows, which Consolidated leaves out.`;
    }
    out.push({
      month, consolidated: cons, candidates: cands, chosen: chosen.sheet, reason, explained,
      reconciles: !!cons && best === 2, partial: !!cons && best === 1, sheet: list.find((s) => s.name === chosen.sheet), monthNote: chosenSheet.monthNote || '',
      others: list.filter((s) => s.name !== chosen.sheet),
    });
  }
  return out;
}
