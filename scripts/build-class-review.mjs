// v4.3.1: builds docs/segment-bu-region-suggestions.xlsx, the review list of the Segment / Business unit / Region
// helper's suggestions (Masters > Customers > Missing Segment / BU / Region), for people to check before anything is
// applied. READ ONLY: it reads data/db.json (or the file given) and the two Antigravity billing workbooks (for the
// cell references); it writes nothing else. The reviewed file is uploaded back through Masters > Customers (or Sites)
// > Import, which applies the Keep? = Yes / Edit rows as one batch that can be undone (server/classreview.js).
//   node scripts/build-class-review.mjs [db.json] [out.xlsx]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';
import { suggest } from '../server/classify.js';
import { CLASS_FIELDS } from '../server/contracts.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dbFile = process.argv[2] || path.join(ROOT, 'data', 'db.json');
const outFile = process.argv[3] || path.join(ROOT, 'docs', 'segment-bu-region-suggestions.xlsx');
const db = JSON.parse(fs.readFileSync(dbFile, 'utf8'));
const S = suggest(db);

// ---------- cell references in the source workbooks (same scan as scripts/extract-classification.mjs) ----------
const FILES = [
  ['Antigravity/Billing vs payroll  FY 2026-2027 consolidated (version 2).xlsx', 'Billing vs payroll FY 2026-27 (consolidated)'],
  ['Antigravity/Residential Billing Vs Payroll FY 2026-2027.xlsx', 'Residential billing vs payroll FY 2026-27'],
];
const fileOf = Object.fromEntries(FILES.map(([rel, label]) => [label, path.basename(rel)]));
const colL = (n) => { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
const val = (x) => (x && typeof x === 'object' ? (x.richText ? x.richText.map((t) => t.text).join('') : x.result ?? x.text ?? '') : x);
const cells = new Map(); // label|name -> "Sheet!B12 (Verticals D12, Region E12)"
for (const [rel, label] of FILES) {
  const file = path.join(ROOT, rel);
  if (!fs.existsSync(file)) { console.warn('not found (no cell references):', rel); continue; }
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  for (const ws of wb.worksheets) {
    let h = null;
    ws.eachRow((row, rn) => {
      const v = (row.values || []).map(val).map((x) => String(x ?? '').trim());
      if (!h) {
        const name = v.findIndex((x) => /^contract name$/i.test(x));
        const vert = v.findIndex((x) => /^verticals?$/i.test(x));
        const reg = v.findIndex((x) => /^region$/i.test(x));
        if (name >= 0 && vert >= 0 && reg >= 0) h = { name, vert, reg };
        return;
      }
      const n = v[h.name], vert = v[h.vert], reg = v[h.reg];
      if (!n || /total/i.test(n) || !vert || /vertical|billing/i.test(vert) || !reg || /region/i.test(reg)) return;
      cells.set(`${label}|${n}`, `${ws.name}!${colL(h.name)}${rn} (Verticals ${colL(h.vert)}${rn}, Region ${colL(h.reg)}${rn})`);
    });
  }
}

// ---------- confidence ----------
const RANK = { High: 3, Medium: 2, Low: 1 };
const minConf = (...c) => c.filter(Boolean).sort((a, b) => RANK[a] - RANK[b])[0] || '';
const STATES = ['TN', 'KA', 'MH', 'GJ', 'TS', 'AP', 'KL', 'DL', 'HYD', 'WB', 'UP', 'HR', 'RJ', 'PB', 'OD', 'MP'];
function siteConf(x) {
  if (!x.match) return { conf: '', notes: [] };
  const notes = [];
  let conf = 'High';
  const m = x.match;
  if (m.how !== 'exact name') { conf = minConf(conf, 'Medium'); notes.push(`Matched only by the start of the name ("${m.name}").`); }
  if (!x.proposed.segment || !x.proposed.businessUnit) {
    conf = 'Low';
    notes.push(/^CT\d/i.test(m.vertical) ? `The Verticals cell holds a contract number (${m.vertical}), not a vertical code: only Region is suggested.` : `Verticals "${m.vertical}" gives no ${[!x.proposed.segment && 'segment', !x.proposed.businessUnit && 'business unit'].filter(Boolean).join(' or ')}.`);
  }
  const tok = String(m.vertical).toUpperCase().split(/[^A-Z]+/).find((t) => STATES.includes(t));
  if (tok && (tok === 'HYD' ? 'TS' : tok) !== x.proposed.region) { conf = minConf(conf, 'Medium'); notes.push(`The code says ${tok} but the Region column says ${m.region}: Region column used.`); }
  if (x.proposed.region && !STATES.includes(x.proposed.region)) { conf = minConf(conf, 'Medium'); notes.push(`Region "${x.proposed.region}" is not an Indian state code: check.`); }
  if (/^(TSS|IAM)(-\d+)?$/i.test(m.vertical)) notes.push(`Generic code "${m.vertical}" (no region in it).`);
  return { conf, notes };
}
const srcFile = (m) => (m ? fileOf[m.source] || m.source : '');
const srcCell = (m) => (m ? cells.get(`${m.source}|${m.name}`) || `${m.sheet} (sheet)` : '');

// ---------- customers ----------
const activeSites = S.sites; // suggest() covers active sites only
const sitesOf = new Map();
for (const x of activeSites) { if (!sitesOf.has(x.customerCode)) sitesOf.set(x.customerCode, []); sitesOf.get(x.customerCode).push({ ...x, ...siteConf(x) }); }
const custRows = [];
const conflicts = [];
for (const c of db.customers.filter((x) => x.active !== false).sort((a, b) => a.name.localeCompare(b.name))) {
  const mine = sitesOf.get(c.code) || [];
  const matched = mine.filter((x) => x.proposed);
  const current = Object.fromEntries(CLASS_FIELDS.map(([k]) => [k, c[k] || '']));
  const sug = {};
  const notes = [];
  let conflict = false;
  for (const [k, l] of CLASS_FIELDS) {
    const count = new Map();
    for (const x of matched) if (x.proposed[k]) count.set(x.proposed[k], (count.get(x.proposed[k]) || 0) + 1);
    const ranked = [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    sug[k] = ranked[0]?.[0] || '';
    if (ranked.length > 1) {
      conflict = true;
      const desc = ranked.map(([v, n]) => `${v} (${n} site${n > 1 ? 's' : ''})`).join(', ');
      notes.push(`${l} differs between its sites: ${desc}. Most common suggested; the other sites get their own value as an override.`);
      conflicts.push({ customer: c.name, code: c.code, field: l, values: desc, suggested: sug[k], tie: ranked[0][1] === ranked[1][1] });
      if (ranked[0][1] === ranked[1][1]) notes.push(`${l}: a tie, so the first alphabetically was picked: check.`);
    }
  }
  const any = CLASS_FIELDS.some(([k]) => sug[k]);
  let conf = '';
  if (any) {
    conf = minConf(...matched.map((x) => x.conf));
    if (matched.length < mine.length) { conf = minConf(conf, 'Medium'); notes.push(`${mine.length - matched.length} of its ${mine.length} active sites have no match in the workbooks.`); }
    if (conflict || CLASS_FIELDS.some(([k]) => !sug[k])) conf = 'Low';
    if (CLASS_FIELDS.some(([k]) => !sug[k])) notes.push(`No suggestion for ${CLASS_FIELDS.filter(([k]) => !sug[k]).map(([, l]) => l).join(', ')}.`);
    for (const x of matched) for (const n of x.notes) notes.push(`${x.name}: ${n}`);
  } else notes.push(mine.length ? 'None of its active sites matched a contract in the workbooks.' : 'No active sites.');
  const ms = [...new Map(matched.map((x) => [x.match.name, x.match])).values()];
  custRows.push({
    code: c.code, name: c.name, sites: mine.length, matchedSites: matched.length, current, sug, conf, conflict,
    file: [...new Set(ms.map(srcFile))].join('; '),
    cell: ms.slice(0, 4).map(srcCell).join('; ') + (ms.length > 4 ? `; (+${ms.length - 4} more)` : ''),
    contracts: ms.slice(0, 4).map((m) => m.name).join('; ') + (ms.length > 4 ? `; (+${ms.length - 4} more)` : ''),
    notes: [...new Set(notes)].join(' '),
  });
}
const custSug = new Map(custRows.map((r) => [r.code, r]));

// ---------- sites ----------
const siteRows = [];
for (const x of [...activeSites].sort((a, b) => (a.customerCode || '').localeCompare(b.customerCode || '') || a.name.localeCompare(b.name))) {
  const rec = db.sites.find((s) => s.id === x.id);
  const cust = db.customers.find((c) => c.code === x.customerCode);
  const cr = custSug.get(x.customerCode);
  const { conf, notes } = siteConf(x);
  const inherits = Object.fromEntries(CLASS_FIELDS.map(([k]) => [k, cr?.sug[k] || cust?.[k] || '']));
  const own = Object.fromEntries(CLASS_FIELDS.map(([k]) => [k, rec?.[k] || '']));
  const override = Object.fromEntries(CLASS_FIELDS.map(([k]) => [k, x.proposed && x.proposed[k] && x.proposed[k] !== inherits[k] ? x.proposed[k] : '']));
  const n = [...notes];
  if (!x.match) n.unshift(CLASS_FIELDS.some(([k]) => inherits[k]) ? 'No match of its own: inherits its customer\'s values.' : 'No match in the workbooks and nothing to inherit: fill it with Edit.');
  else if (!CLASS_FIELDS.some(([k]) => override[k])) n.unshift('Same as its customer: inherits, no override needed.');
  else n.unshift(`Differs from its customer: override of ${CLASS_FIELDS.filter(([k]) => override[k]).map(([, l]) => l).join(', ')}.`);
  if (!cust) n.push('This site has no customer in the app: link it to a customer on the Sites page.');
  siteRows.push({ id: x.id, name: x.name, code: x.customerCode, customer: cust?.name || rec?.customerName || '', current: x.current, own, inherits, override, sugAll: x.proposed || {}, m: x.match, conf, notes: n.join(' ') });
}

// ---------- workbook ----------
const wb = new ExcelJS.Workbook();
wb.creator = 'Uniforms Inventory';
wb.created = new Date();
const NAVY = 'FF1F2A44', GREY = 'FFEDEFF3', BLUE = 'FFE3ECFA', YELLOW = 'FFFFF4CC';
const CONF = { High: 'FFD9F2E3', Medium: 'FFFFF0C2', Low: 'FFFBD9D9' };
function sheet(name, cols, rows, groups) {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1, xSplit: 2 }] });
  ws.columns = cols.map(([h, , w]) => ({ header: h, width: w || Math.max(12, h.length + 3) }));
  const head = ws.getRow(1);
  head.height = 32;
  head.eachCell((cell, i) => {
    const g = cols[i - 1][1];
    cell.font = { bold: true, color: { argb: g === 'review' ? 'FF000000' : 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: g === 'review' ? 'FFFFD966' : g === 'sug' ? 'FF2B5797' : NAVY } };
    cell.alignment = { wrapText: true, vertical: 'middle' };
  });
  for (const r of rows) {
    const row = ws.addRow(r);
    row.alignment = { vertical: 'top' };
    row.eachCell({ includeEmpty: true }, (cell, i) => {
      const g = cols[i - 1]?.[1];
      if (g === 'cur') cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GREY } };
      if (g === 'sug') cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BLUE } };
      if (g === 'review') cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: YELLOW } };
      if (g === 'wrap') cell.alignment = { wrapText: true, vertical: 'top' };
    });
  }
  const confCol = cols.findIndex(([h]) => h === 'Confidence') + 1;
  const keepCol = cols.findIndex(([h]) => h === 'Keep?') + 1;
  for (let r = 2; r <= rows.length + 1; r++) {
    const c = ws.getCell(r, confCol);
    if (CONF[c.value]) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: CONF[c.value] } };
    ws.getCell(r, keepCol).dataValidation = { type: 'list', allowBlank: true, formulae: ['"Yes,No,Edit"'], showErrorMessage: true, errorTitle: 'Keep?', error: 'Choose Yes, No or Edit (or leave blank).', showInputMessage: true, promptTitle: 'Keep?', prompt: 'Yes: use the suggestion. Edit: use the Final columns. No or blank: leave as it is.' };
  }
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
  return ws;
}
const ins = wb.addWorksheet('Instructions'); // first tab, filled at the end
const F = CLASS_FIELDS.map(([k]) => k);
const L = { segment: 'Segment', businessUnit: 'BU', region: 'Region' };

sheet('Customers', [
  ['Customer code', 'id', 14], ['Customer', 'id', 40], ['Active sites', '', 9], ['Sites matched', '', 9],
  ...F.map((k) => [`Current ${L[k]}`, 'cur', 12]),
  ...F.map((k) => [`Suggested ${L[k]}`, 'sug', 14]),
  ['Source file', 'wrap', 34], ['Source sheet / cell', 'wrap', 46], ['Matched contract name(s)', 'wrap', 40], ['Confidence', '', 12], ['Conflict', '', 9], ['Notes', 'wrap', 70],
  ['Keep?', 'review', 9], ...F.map((k) => [`Final ${L[k]}`, 'review', 13]),
], custRows.map((r) => [r.code, r.name, r.sites, r.matchedSites, ...F.map((k) => r.current[k]), ...F.map((k) => r.sug[k]), r.file, r.cell, r.contracts, r.conf || 'None', r.conflict ? 'Yes' : '', r.notes, '', '', '', '']));

sheet('Sites', [
  ['Site ID', 'id', 10], ['Site', 'id', 40], ['Customer code', '', 14], ['Customer', '', 34],
  ...F.map((k) => [`Current ${L[k]}`, 'cur', 12]),
  ...F.map((k) => [`Inherits ${L[k]}`, 'cur', 13]),
  ...F.map((k) => [`Suggested override ${L[k]}`, 'sug', 15]),
  ['Site\'s own match (Segment / BU / Region)', 'wrap', 26], ['Matched contract name', 'wrap', 34], ['Match type', '', 14], ['Source file', 'wrap', 34], ['Source sheet / cell', 'wrap', 40], ['Confidence', '', 12], ['Notes', 'wrap', 70],
  ['Keep?', 'review', 9], ...F.map((k) => [`Final ${L[k]}`, 'review', 13]),
], siteRows.map((r) => [r.id, r.name, r.code, r.customer, ...F.map((k) => r.current[k]), ...F.map((k) => r.inherits[k]), ...F.map((k) => r.override[k]), r.m ? F.map((k) => r.sugAll[k] || '-').join(' / ') : '', r.m?.name || '', r.m?.how || 'no match', srcFile(r.m), srcCell(r.m), r.conf || 'None', r.notes, '', '', '', '']));

// ---------- summary ----------
const sum = wb.addWorksheet('Summary');
sum.columns = [{ width: 46 }, { width: 22 }, { width: 22 }, { width: 22 }, { width: 50 }];
const title = (t) => { const r = sum.addRow([t]); r.font = { bold: true, size: 13, color: { argb: NAVY } }; };
const hdr = (...h) => { const r = sum.addRow(h); r.font = { bold: true, color: { argb: 'FFFFFFFF' } }; r.eachCell((c) => (c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } })); };
const byConf = (rows, c) => rows.filter((r) => r.conf === c).length;
title(`Segment / BU / Region suggestions: review list (built ${new Date().toISOString().slice(0, 10)} from ${path.basename(dbFile)})`);
sum.addRow([`Rule: ${S.rule}`]).getCell(1).alignment = { wrapText: false };
sum.addRow([`Source: ${S.sourceRows} contract rows from the two Antigravity billing vs payroll workbooks (server/seed/classification.json).`]);
sum.addRow([]);
title('Totals');
hdr('', 'Customers', 'Sites');
sum.addRow(['Active records', custRows.length, siteRows.length]);
sum.addRow(['With a suggestion (customers) / own match (sites)', custRows.filter((r) => r.conf).length, siteRows.filter((r) => r.m).length]);
sum.addRow(['  High confidence', byConf(custRows, 'High'), byConf(siteRows, 'High')]);
sum.addRow(['  Medium confidence', byConf(custRows, 'Medium'), byConf(siteRows, 'Medium')]);
sum.addRow(['  Low confidence', byConf(custRows, 'Low'), byConf(siteRows, 'Low')]);
sum.addRow(['No suggestion', custRows.filter((r) => !r.conf).length, siteRows.filter((r) => !r.m).length]);
const effAfter = (r) => Object.fromEntries(F.map((k) => [k, r.override[k] || r.inherits[k]]));
sum.addRow(['Sites with no own match but inheriting from the customer', '', siteRows.filter((r) => !r.m && F.some((k) => r.inherits[k])).length]);
sum.addRow(['Sites with no value at all, even after every suggestion', '', siteRows.filter((r) => F.every((k) => !effAfter(r)[k])).length]);
sum.addRow(['Sites with a suggested override (differ from their customer)', '', siteRows.filter((r) => F.some((k) => r.override[k])).length]);
sum.addRow(['Customers whose sites disagree (conflicts)', custRows.filter((r) => r.conflict).length, '']);
sum.addRow(['Records that already have a value (current)', custRows.filter((r) => F.some((k) => r.current[k])).length, siteRows.filter((r) => F.some((k) => r.current[k])).length]);
sum.addRow([]);
title('Counts per value (if every suggestion is kept)');
hdr('Field / value', 'Customers (suggested)', 'Sites (effective)');
for (const k of F) {
  const vals = new Map();
  for (const r of custRows) { const v = r.sug[k] || '(no suggestion)'; vals.set(v, [(vals.get(v)?.[0] || 0) + 1, vals.get(v)?.[1] || 0]); }
  for (const r of siteRows) { const v = effAfter(r)[k] || '(no suggestion)'; vals.set(v, [vals.get(v)?.[0] || 0, (vals.get(v)?.[1] || 0) + 1]); }
  sum.addRow([CLASS_FIELDS.find(([x]) => x === k)[1]]).font = { bold: true };
  for (const [v, [c, s]] of [...vals.entries()].sort((a, b) => (a[0].startsWith('(') ? 1 : 0) - (b[0].startsWith('(') ? 1 : 0) || b[1][1] - a[1][1])) sum.addRow([`  ${v}`, c, s]);
}
sum.addRow([]);
title('Conflicts: one customer, several values among its sites');
hdr('Customer', 'Customer code', 'Field', 'Suggested (most common)', 'Values found');
for (const c of conflicts) sum.addRow([c.customer, c.code, c.field, c.suggested + (c.tie ? ' (tie)' : ''), c.values]);
if (!conflicts.length) sum.addRow(['None']);

// ---------- instructions ----------
ins.columns = [{ width: 130 }];
for (const [t, bold] of [
  ['How to review and upload this file', true],
  ['Nothing has been changed in the app. These are suggestions from the Segment / BU / Region helper, matched from the contract names in the two Antigravity billing vs payroll workbooks.'],
  [''],
  ['1. Customers sheet: one row per active customer.', true],
  ['   Current = what the app has now (grey). Suggested = the helper\'s value (blue), with the source file, sheet and cell, the matched contract names, a confidence and notes.'],
  ['   Confidence: High = exact name match with a full vertical code; Medium = matched only by the start of the name, the code and the Region column disagree, some sites have no match, or an unusual region; Low = the sites disagree (conflict) or a field could not be worked out; None = no suggestion.'],
  ['   When a customer\'s sites disagree, the most common value is suggested and the other sites get an override on the Sites sheet (see Summary > Conflicts).'],
  ['2. Sites sheet: one row per active site.', true],
  ['   A site inherits its customer\'s values. "Inherits" shows what it gets from its customer once the customer row is applied. "Suggested override" is filled only where the site\'s own match differs from its customer; blank = no override needed.'],
  ['3. Fill the yellow columns.', true],
  ['   Keep? = Yes: use the Suggested values of that row (a blank suggestion leaves that field as it is; Yes on a site with no override changes nothing).'],
  ['   Keep? = Edit: use the Final Segment / Final BU / Final Region you type. A Final column left blank uses the row\'s suggestion for that field.'],
  ['   Keep? = No, or blank: the row is not changed.'],
  ['   Customers with no suggestion: choose Edit and type the values, or leave blank to do it later.'],
  ['   Use the same spelling as the other rows (for example Residential, Commercial, Industrial; RESCOM, TSS, IAM; TN, KA, MH): the filters list every spelling separately.'],
  ['4. Upload it back.', true],
  ['   In the app: Masters > Customers > Import (or Masters > Sites > Import) > Upload filled file, and choose this file. Do not rename the sheets or the column headings.'],
  ['   The app recognises this review file by its Customers and Sites sheets with the Keep? column, and reads BOTH sheets whichever page you upload it from.'],
  ['   The preview lists every problem by sheet and row before anything is saved. Only Segment, Business unit and Region are written; names, customers, OP managers and Active are not touched.'],
  ['   Customers are applied first, then sites. A site value equal to what the site already shows (inherited) is not written, so the site keeps inheriting.'],
  ['   Everything is saved as ONE import, which can be undone from the Recent imports list in the dialog or Settings > Data import.'],
  ['   Who can upload: Admin and Store Manager (permission sites.edit). Values can still be edited later on each customer or site.'],
  [''],
  [`Built by scripts/build-class-review.mjs (read only). Re-run it to refresh the list after changes: node scripts/build-class-review.mjs`],
]) { const r = ins.addRow([t]); if (bold) r.font = { bold: true, size: 12 }; r.alignment = { wrapText: true }; }

fs.mkdirSync(path.dirname(outFile), { recursive: true });
await wb.xlsx.writeFile(outFile);
const out = {
  file: outFile,
  customers: { active: custRows.length, suggested: custRows.filter((r) => r.conf).length, high: byConf(custRows, 'High'), medium: byConf(custRows, 'Medium'), low: byConf(custRows, 'Low'), none: custRows.filter((r) => !r.conf).length, conflicts: custRows.filter((r) => r.conflict).length },
  sites: { active: siteRows.length, ownMatch: siteRows.filter((r) => r.m).length, high: byConf(siteRows, 'High'), medium: byConf(siteRows, 'Medium'), low: byConf(siteRows, 'Low'), none: siteRows.filter((r) => !r.m).length, inheritOnly: siteRows.filter((r) => !r.m && F.some((k) => r.inherits[k])).length, nothing: siteRows.filter((r) => F.every((k) => !effAfter(r)[k])).length, overrides: siteRows.filter((r) => F.some((k) => r.override[k])).length },
  conflicts,
  cellRefs: cells.size,
};
console.log(JSON.stringify(out, null, 1));
