// v4.3.1: the reviewed Segment / Business unit / Region suggestions workbook (docs/segment-bu-region-suggestions.xlsx,
// built by scripts/build-class-review.mjs) uploaded back through the Customers or Sites import.
// The workbook has a Customers sheet and a Sites sheet with a "Keep?" column:
//   Yes  -> the Suggested values of that row are applied (blank suggestions leave the field as it is);
//   Edit -> the Final columns are applied (a blank Final column falls back to the suggestion of that row);
//   No or blank -> the row is left as it is (so is Yes on a row with no suggestion, such as a site that inherits).
// Only Segment, Business unit and Region are written: names, customers, OP managers and Active are never touched.
// Both sheets are applied together, customers first, as ONE import batch that can be undone.
import { CLASS_FIELDS, siteClass } from './contracts.js';

const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const LABELS = { segment: ['segment'], businessUnit: ['bu', 'business unit'], region: ['region'] };
export const REVIEW_KEEP = ['Yes', 'No', 'Edit'];

function cellText(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object' && !(v instanceof Date)) {
    if ('result' in v) return cellText(v.result);
    if ('richText' in v) return v.richText.map((x) => x.text).join('').trim();
    if ('text' in v) return String(v.text).trim();
  }
  return String(v).trim();
}

/** column index of a header (1-based) in a header map, trying several spellings */
const col = (head, names) => { for (const n of names) if (head.has(norm(n))) return head.get(norm(n)); return 0; };
const fieldCols = (head, prefix) => Object.fromEntries(CLASS_FIELDS.map(([k]) => [k, col(head, LABELS[k].map((l) => `${prefix} ${l}`))]));

/** the review sheets of a workbook, or null when it is not a review workbook */
export function reviewSheets(wb) {
  const out = {};
  for (const name of ['Customers', 'Sites']) {
    const ws = wb.getWorksheet(name);
    if (!ws) continue;
    const head = new Map();
    (ws.getRow(1).values || []).forEach((v, i) => { if (i > 0 && cellText(v)) head.set(norm(cellText(v)), i); });
    if (!head.has('keep')) continue;
    out[name] = { ws, head };
  }
  return Object.keys(out).length ? out : null;
}

/**
 * Validate the review sheets and build the plan. Returns { ops, errors, summary }.
 * opts.inScope(siteId) limits sites to the user's scope; findSite(name) is the import's site matcher.
 */
export function planReview(db, sheets, { inScope = () => true, findSite } = {}) {
  const errors = [];
  const ops = [];
  const err = (sheet, row, column, message) => errors.push({ row, column: `${sheet}: ${column}`, message });
  let left = 0;
  let yesN = 0;
  let editN = 0;
  const readRows = (name, idCols, nameCols) => {
    const s = sheets[name];
    if (!s) return [];
    const { ws, head } = s;
    const c = { keep: head.get('keep'), id: col(head, idCols), name: col(head, nameCols), sug: fieldCols(head, 'suggested'), fin: fieldCols(head, 'final') };
    // the Sites sheet calls its suggestions "Suggested override ..."
    for (const [k] of CLASS_FIELDS) if (!c.sug[k]) c.sug[k] = col(head, LABELS[k].map((l) => `suggested override ${l}`));
    const rows = [];
    ws.eachRow({ includeEmpty: false }, (row, n) => {
      if (n === 1) return;
      const get = (i) => (i ? cellText(row.getCell(i).value) : '');
      const keepRaw = get(c.keep);
      const id = get(c.id);
      const label = get(c.name);
      if (!id && !label) return;
      const keep = REVIEW_KEEP.find((k) => norm(k) === norm(keepRaw)) || (keepRaw ? null : '');
      if (keep === null) { err(name, n, 'Keep?', `"${keepRaw}" is not Yes, No or Edit.`); return; }
      if (!keep || keep === 'No') { left++; return; }
      const set = {};
      for (const [k, l] of CLASS_FIELDS) {
        const v = (keep === 'Edit' && get(c.fin[k])) || get(c.sug[k]);
        if (v.length > 60) err(name, n, l, `${l} is longer than 60 characters.`);
        else if (v) set[k] = v;
      }
      if (!Object.keys(set).length) {
        // Yes on a row without a suggestion (a site that simply inherits) changes nothing; Edit needs a value
        if (keep === 'Yes') { left++; return; }
        err(name, n, 'Final Segment', 'Edit is chosen but the Final columns are empty (and there is no suggestion).');
        return;
      }
      keep === 'Yes' ? yesN++ : editN++;
      rows.push({ row: n, id, label, keep, set });
    });
    return rows;
  };

  const seenC = new Set();
  for (const r of readRows('Customers', ['Customer code', 'Code'], ['Customer', 'Customer name'])) {
    const rec = (r.id && db.customers.find((x) => norm(x.code) === norm(r.id))) || db.customers.find((x) => norm(x.name) === norm(r.label));
    if (!rec) { err('Customers', r.row, 'Customer code', `Customer "${r.id || r.label}" was not found.`); continue; }
    if (seenC.has(rec.code)) { err('Customers', r.row, 'Customer', `${rec.name} appears twice.`); continue; }
    seenC.add(rec.code);
    ops.push({ coll: 'customers', id: rec.id, code: rec.code, name: rec.name, row: r.row, keep: r.keep, set: r.set });
  }
  const seenS = new Set();
  for (const r of readRows('Sites', ['Site ID', 'Site id'], ['Site', 'Site name'])) {
    const rec = (r.id && db.sites.find((x) => x.id === r.id)) || (findSite ? findSite(r.label) : db.sites.find((x) => norm(x.name) === norm(r.label)));
    if (!rec) { err('Sites', r.row, 'Site ID', `Site "${r.id || r.label}" was not found.`); continue; }
    if (!inScope(rec.id)) { err('Sites', r.row, 'Site', `${rec.name} is not one of your sites.`); continue; }
    if (seenS.has(rec.id)) { err('Sites', r.row, 'Site', `${rec.name} appears twice.`); continue; }
    seenS.add(rec.id);
    ops.push({ coll: 'sites', id: rec.id, name: rec.name, row: r.row, keep: r.keep, set: r.set });
  }
  if (!ops.length && !errors.length) errors.push({ row: 0, column: 'Keep?', message: 'Nothing to apply: set Keep? to Yes or Edit on at least one row of the Customers or Sites sheet.' });
  return {
    ops,
    errors,
    summary: { classCustomers: ops.filter((o) => o.coll === 'customers').length, classSites: ops.filter((o) => o.coll === 'sites').length, keptYes: yesN, keptEdit: editN, leftAsIs: left },
  };
}

/**
 * Apply the plan: customers first, then sites. A site value equal to what it already shows (its own value or the
 * one it inherits from its customer) is not written, so sites keep inheriting. Changes are snapshotted for undo.
 */
export function applyReview(db, ops, snapshot) {
  let customers = 0;
  let sites = 0;
  for (const o of ops.filter((x) => x.coll === 'customers')) {
    const rec = db.customers.find((x) => x.id === o.id);
    if (!rec) continue;
    let changed = false;
    for (const [k, v] of Object.entries(o.set)) {
      if ((rec[k] || '') === v) continue;
      if (!changed) snapshot('customers', rec);
      rec[k] = v;
      changed = true;
    }
    if (changed) customers++;
  }
  const custByCode = new Map(db.customers.map((c) => [c.code, c]));
  for (const o of ops.filter((x) => x.coll === 'sites')) {
    const rec = db.sites.find((x) => x.id === o.id);
    if (!rec) continue;
    const eff = siteClass(db, rec, custByCode);
    let changed = false;
    for (const [k, v] of Object.entries(o.set)) {
      if (eff[k] === v) continue;
      if (!changed) snapshot('sites', rec);
      rec[k] = v;
      changed = true;
    }
    if (changed) sites++;
  }
  return { customers, sites };
}
