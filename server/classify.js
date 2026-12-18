// v4.3.0: one-time helper "Fill Segment / Business unit / Region".
// Neither the Antigravity seed nor the current data carry these fields. The Antigravity billing vs payroll workbooks do
// carry, per contract, a Verticals code (for example RESCOM-RES-TN 01, IND-TSS-TN 01, RESI-SOUTH-APEX-TN 1) and a
// Region (TN, MH, KA...), extracted once into seed/classification.json. This helper matches our sites to those
// contract names and SUGGESTS values; nothing is written until an admin / master editor applies the suggestions,
// as one batch that can be undone on the Data import page. Values can be edited afterwards on the masters.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CLASS_FIELDS, siteClass } from './contracts.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
let cache;
function source() {
  if (!cache) {
    try {
      cache = JSON.parse(fs.readFileSync(path.join(__dirname, 'seed', 'classification.json'), 'utf8')).rows || [];
    } catch {
      cache = [];
    }
  }
  return cache;
}

/** Verticals code -> segment and business unit (explicit, documented rule; shown next to every suggestion) */
export function fromVertical(v) {
  const u = String(v || '').toUpperCase();
  let segment = '';
  if (/^RESI|^RESCOM-RES/.test(u)) segment = 'Residential';
  else if (/RESCOM-COM|^IND-COM|^COM/.test(u)) segment = 'Commercial';
  else if (/^IND|^TSS|^IAM/.test(u)) segment = 'Industrial';
  let businessUnit = '';
  for (const bu of ['APEX', 'PINNACLE', 'RESCOM', 'TSS', 'IAM']) if (u.includes(bu)) { businessUnit = bu; break; }
  if (!businessUnit && /COM/.test(u)) businessUnit = 'COM';
  return { segment, businessUnit };
}
const REGIONS = { HYD: 'TS' };

const STOP = /\b(PVT|LTD|PRIVATE|LIMITED|THE|APARTMENT|APARTMENTS|OWNERS|OWNER|WELFARE|ASSOCIATION|ASSN|RES|IFM|PRGD)\b/g;
const key = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').replace(STOP, ' ').replace(/\s+/g, ' ').trim();

/** suggestions for every active site (and customer) that has a blank field */
export function suggest(db) {
  const rows = source().map((r) => ({ ...r, k: key(r.name) })).filter((r) => r.k.length >= 3);
  const custByCode = new Map(db.customers.map((c) => [c.code, c]));
  const sites = [];
  for (const s of db.sites) {
    if (s.active === false) continue;
    const cur = siteClass(db, s, custByCode);
    const names = [s.name, ...(s.aliases || []), s.customerName, ...(s.contracts || []).map((c) => c.name)].map(key).filter((x) => x.length >= 3);
    let m = rows.find((r) => names.includes(r.k));
    let how = 'exact name';
    if (!m) {
      m = rows.find((r) => names.some((n) => n.length >= 5 && r.k.length >= 5 && (r.k.startsWith(n) || n.startsWith(r.k))));
      how = 'name starts alike';
    }
    if (!m) { sites.push({ id: s.id, name: s.name, customerCode: s.customerCode || '', current: cur, match: null }); continue; }
    const v = fromVertical(m.vertical);
    const proposed = { segment: v.segment, businessUnit: v.businessUnit, region: REGIONS[m.region] || m.region };
    sites.push({ id: s.id, name: s.name, customerCode: s.customerCode || '', current: cur, proposed, match: { name: m.name, vertical: m.vertical, region: m.region, source: m.source, sheet: m.sheet, how } });
  }
  // a customer gets a value when all its matched sites agree; sites that differ keep their own value (override)
  const customers = [];
  for (const c of db.customers.filter((x) => x.active !== false)) {
    const mine = sites.filter((s) => s.customerCode === c.code && s.proposed);
    if (!mine.length) continue;
    const proposed = {};
    for (const [k] of CLASS_FIELDS) {
      const vals = [...new Set(mine.map((s) => s.proposed[k]).filter(Boolean))];
      proposed[k] = vals.length === 1 ? vals[0] : '';
    }
    customers.push({ code: c.code, name: c.name, current: Object.fromEntries(CLASS_FIELDS.map(([k]) => [k, c[k] || ''])), proposed, sites: mine.length });
  }
  return {
    rule: 'Segment from the Verticals prefix (RESI / RESCOM-RES = Residential, RESCOM-COM / IND-COM = Commercial, IND / TSS / IAM = Industrial); business unit = APEX, PINNACLE, RESCOM, TSS, IAM or COM found in the code; region as in the workbook (HYD shown as TS).',
    sourceRows: source().length,
    matched: sites.filter((s) => s.proposed).length,
    unmatched: sites.filter((s) => !s.proposed).length,
    sites,
    customers,
  };
}

/**
 * Apply: fills only blank fields (never overwrites a value someone typed) unless overwrite is true. Customers get the
 * common value of their sites; a site gets its own value only where it differs from its customer's. Recorded as an
 * import batch (kind "classification") so the whole fill can be undone from Data import.
 */
export function apply(db, { overwrite = false, siteIds = null } = {}, user, { nextId }) {
  const s = suggest(db);
  const pick = siteIds ? new Set(siteIds) : null;
  const batch = { id: nextId('IMP'), kind: 'classification', fileName: 'Antigravity billing workbooks', rows: 0, at: new Date().toISOString(), by: user.name, byId: user.id, created: {}, updated: [], undone: false, summary: {} };
  const snap = (coll, rec) => { if (!batch.updated.some((u) => u.collection === coll && u.id === rec.id)) batch.updated.push({ collection: coll, id: rec.id, before: JSON.parse(JSON.stringify(rec)) }); };
  let custN = 0, siteN = 0;
  for (const c of s.customers) {
    const rec = db.customers.find((x) => x.code === c.code);
    if (!rec) continue;
    if (pick && !s.sites.some((x) => x.customerCode === c.code && pick.has(x.id))) continue;
    let changed = false;
    for (const [k] of CLASS_FIELDS) if (c.proposed[k] && (overwrite || !rec[k])) { if (!changed) snap('customers', rec); rec[k] = c.proposed[k]; changed = true; }
    if (changed) custN++;
  }
  const custByCode = new Map(db.customers.map((c) => [c.code, c]));
  for (const x of s.sites) {
    if (!x.proposed || (pick && !pick.has(x.id))) continue;
    const rec = db.sites.find((y) => y.id === x.id);
    if (!rec) continue;
    const eff = siteClass(db, rec, custByCode);
    let changed = false;
    for (const [k] of CLASS_FIELDS) {
      const want = x.proposed[k];
      if (!want || eff[k] === want) continue;
      if (rec[k] && !overwrite) continue;
      if (!changed) snap('sites', rec);
      rec[k] = want; // override of the customer's value
      changed = true;
    }
    if (changed) siteN++;
  }
  batch.rows = custN + siteN;
  batch.summary = { customers: custN, sites: siteN, updated: batch.updated.length };
  db.importBatches ||= [];
  db.importBatches.unshift(batch);
  return batch;
}
