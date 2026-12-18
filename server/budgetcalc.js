// v4.4.0: monthly contract budgets.
//
//   budget of a contract in a month = approved headcount of that month x uniform rate per head of that month
//
// Approved headcount comes from the contract headcount timeline (db.contractMonths, one row per contract and month,
// loaded from the billing workbooks or typed in). A month without a row inherits the last earlier row ("carried
// forward"); a month before the first row uses the headcount on the contract itself ("contract"), as before v4.4.
//
// The rate comes from the RATE TABLE in Settings (settings.rateTable): rows of { field, value, rate, from }, where
// field is zone, businessUnit, segment, region or all. A row applies from its "from" month. For a month the most
// specific matching field wins (zone > business unit > segment > region > all) and, within that field, the latest
// "from" not after the month. The table ships with a row "all, from 2000-01, Rs 250" (the rule before FY 2026-27,
// so earlier months never change) and the FY 2026-27 rates from April 2026. A contract may carry its own rate
// (rateOverride) which beats the table. settings.rateMode = 'flat' switches everything back to the single legacy
// rate (settings.budgetPerHead, Rs 250).
import { addMonths, localMonth } from './dates.js';

export const LEGACY_RATE = 250;
export const RATE_FIELDS = [
  ['zone', 'Zone (Sub-vertical zone)'],
  ['businessUnit', 'Business unit'],
  ['segment', 'Segment'],
  ['region', 'Region'],
  ['all', 'Everything else'],
];
const PRIORITY = Object.fromEntries(RATE_FIELDS.map(([k], i) => [k, i]));
const key = (v) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');

/** the v4.4.0 table (Rs 250 from April 2026, IAM West Rs 225). The schema 7 upgrade still writes this one, so an
 *  upgrade never changes a budget; the Apr-May 2026 rows come with the billing workbook load (withSheetRates). */
export function rateTableV440() {
  const from = '2026-04';
  const note = 'FY 2026-27 rate (user decision, 5 Dec 2026)';
  return {
    rows: [
      { id: 'R1', field: 'all', value: '', rate: LEGACY_RATE, from: '2000-01', note: 'Rule before FY 2026-27: flat Rs 250 on the approved headcount (history unchanged)' },
      { id: 'R2', field: 'all', value: '', rate: 250, from, note: 'Default for anything not listed' },
      { id: 'R3', field: 'businessUnit', value: 'TSS', rate: 250, from, note },
      { id: 'R4', field: 'businessUnit', value: 'Commercial', rate: 250, from, note },
      { id: 'R5', field: 'businessUnit', value: 'IAM', rate: 250, from, note },
      { id: 'R6', field: 'businessUnit', value: 'IAM West', rate: 225, from, note },
      { id: 'R7', field: 'segment', value: 'Rescom', rate: 250, from, note: `${note}: Residential and Commercial (Rescom)` },
    ],
  };
}

// v4.4.1 (user decision, 6 Dec 2026): the rates of the billing workbooks. Every business unit is at Rs 225 in April
// and May 2026 and Rs 250 from June 2026; IAM West stays at Rs 225 all year.
export const SHEET_RATE_FROM = '2026-04';
export const SHEET_RATE_TO = '2026-06'; // the Rs 250 rows start here
export const SHEET_RATE = 225;
const SHEET_NOTE = 'Apr-May 2026 rate as in the billing workbooks (user decision, 6 Dec 2026)';

/**
 * The table with the Apr-May 2026 rows: every row "from 2026-04 at Rs 250" (Everything else, TSS, Commercial, IAM,
 * Rescom) moves to June 2026 and gets an Rs 225 row from April 2026 before it. Rows at another rate (IAM West Rs 225,
 * or a rate a user typed) are left alone, and a table that already has the June rows is returned unchanged.
 * Returns { table, changes: [{ field, value, from, rate, what }] }.
 */
export function withSheetRates(table) {
  const rows = JSON.parse(JSON.stringify(table?.rows || []));
  const changes = [];
  const out = [];
  for (const r of rows) {
    const later = rows.some((x) => x !== r && x.field === r.field && key(x.value) === key(r.value) && x.from === SHEET_RATE_TO);
    if (r.from === SHEET_RATE_FROM && Number(r.rate) === LEGACY_RATE && !later) {
      out.push({ id: `${r.id}a`.slice(0, 12), field: r.field, value: r.value, rate: SHEET_RATE, from: SHEET_RATE_FROM, note: SHEET_NOTE });
      out.push({ ...r, from: SHEET_RATE_TO });
      changes.push({ field: r.field, value: r.value, from: SHEET_RATE_FROM, rate: SHEET_RATE, what: `Rs ${SHEET_RATE} for Apr-May 2026 added` });
      changes.push({ field: r.field, value: r.value, from: SHEET_RATE_TO, rate: Number(r.rate), what: `Rs ${r.rate} row now from Jun 2026 (was Apr 2026)` });
    } else out.push(r);
  }
  return { table: { ...(table || {}), rows: out }, changes };
}

/** the default table (Settings > Budget rates > Reset to default): v4.4.0 rates with the Apr-May 2026 rows */
export function defaultRateTable() {
  return withSheetRates(rateTableV440()).table;
}

/** check and clean a rate table sent by Settings */
export function cleanRateTable(t) {
  if (!t || !Array.isArray(t.rows)) return { error: 'The rate table needs a list of rows.' };
  const rows = [];
  let n = 0;
  for (const r of t.rows) {
    const field = RATE_FIELDS.some(([k]) => k === r.field) ? r.field : null;
    if (!field) return { error: `Row ${rows.length + 1}: choose what the rate applies to.` };
    const value = field === 'all' ? '' : String(r.value ?? '').trim().slice(0, 60);
    if (field !== 'all' && !value) return { error: `Row ${rows.length + 1}: enter the ${RATE_FIELDS.find(([k]) => k === field)[1].toLowerCase()} value.` };
    const rate = Number(r.rate);
    if (!(rate > 0) || rate > 100000) return { error: `Row ${rows.length + 1}: the rate must be more than 0.` };
    const from = String(r.from || '').slice(0, 7);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(from)) return { error: `Row ${rows.length + 1}: "effective from" must be a month (YYYY-MM).` };
    rows.push({ id: r.id && String(r.id).slice(0, 12) || `R${Date.now().toString(36)}${n++}`, field, value, rate, from, note: String(r.note ?? '').slice(0, 200) });
  }
  if (!rows.some((r) => r.field === 'all')) return { error: 'Keep at least one "Everything else" row, so every contract has a rate.' };
  const dup = rows.find((r, i) => rows.findIndex((x) => x.field === r.field && key(x.value) === key(r.value) && x.from === r.from) !== i);
  if (dup) return { error: `Two rows for ${dup.field} "${dup.value}" from ${dup.from}. Keep one.` };
  return { value: { rows } };
}

export const rateTableOf = (db) => (db.settings?.rateTable?.rows?.length ? db.settings.rateTable : rateTableV440());
export const flatRate = (db) => Number(db.settings?.budgetPerHead) || LEGACY_RATE;

function matches(row, attrs) {
  if (row.field === 'all') return true;
  const v = attrs[row.field];
  if (!v) return false;
  if (row.field === 'zone') return key(v).includes(key(row.value)); // "IAM WEST" matches "IND-IAM WEST-MH 01"
  return key(v) === key(row.value);
}

/**
 * Rate for a contract in a month. attrs = { segment, businessUnit, zone, region } (the contract's own values,
 * falling back to its site's). Returns { rate, source }.
 */
export function rateFor(db, contract, attrs, month) {
  if (contract && contract.rateOverride && Number(contract.ratePerHead) > 0) return { rate: Number(contract.ratePerHead), source: 'Contract rate' };
  // a v4.3 master contract not migrated yet (no rateOverride flag): its rate per head as it was
  if (contract?.id && contract.rateOverride === undefined && Number(contract.ratePerHead) > 0) return { rate: Number(contract.ratePerHead), source: 'Contract rate (v4.3)' };
  if (db.settings?.rateMode === 'flat') return { rate: flatRate(db), source: `Flat rate (Settings) Rs ${flatRate(db)}` };
  const rows = rateTableOf(db).rows.filter((r) => !month || r.from <= month).filter((r) => matches(r, attrs || {}));
  if (!rows.length) return { rate: flatRate(db), source: `Flat rate Rs ${flatRate(db)} (no rate row yet)` };
  rows.sort((a, b) => PRIORITY[a.field] - PRIORITY[b.field] || b.from.localeCompare(a.from));
  const r = rows[0];
  const label = RATE_FIELDS.find(([k]) => k === r.field)[1];
  return { rate: Number(r.rate), source: r.field === 'all' ? `${label} from ${r.from}` : `${label} ${r.value} from ${r.from}`, rowId: r.id };
}

// ---------------- the headcount timeline ----------------
/** index of the timeline: contractId -> rows sorted by month */
export function timelineIndex(db) {
  const idx = new Map();
  for (const r of db.contractMonths || []) {
    if (!r || !r.contractId || !/^\d{4}-\d{2}$/.test(r.month || '')) continue;
    (idx.get(r.contractId) || idx.set(r.contractId, []).get(r.contractId)).push(r);
  }
  for (const list of idx.values()) list.sort((a, b) => a.month.localeCompare(b.month));
  return idx;
}

/**
 * approved headcount of a contract in a month: { hc, basis: 'month' | 'carried' | 'contract' | 'not started' | 'ended', from, row }
 */
export const TIMELINE_FROM = '2026-04';
export const timelineFrom = (db) => (/^\d{4}-\d{2}$/.test(db?.settings?.timelineFrom || '') ? db.settings.timelineFrom : TIMELINE_FROM);

export function headcountFor(contract, rows, month, from = TIMELINE_FROM) {
  // before the timeline starts (April 2026) the rule of v4.3 holds: the headcount the contract had before the
  // timeline was loaded, every month the same, so earlier budgets never change. Timeline rows of those months are
  // kept for information only.
  if (month < from) {
    if (contract.addedByTimeline) return { hc: 0, basis: 'not started' }; // created by a workbook load: not in earlier budgets
    const hc = contract.hcBeforeTimeline !== undefined ? contract.hcBeforeTimeline : contract.approvedPoHeadcount;
    return { hc: hc === null || hc === undefined || hc === '' ? null : Number(hc) || 0, basis: 'before timeline' };
  }
  if (contract.startDate && month < contract.startDate.slice(0, 7)) return { hc: 0, basis: 'not started' };
  if (contract.endDate && month > contract.endDate.slice(0, 7)) return { hc: 0, basis: 'ended' };
  let last = null;
  for (const r of rows || []) {
    if (r.month > month) break;
    last = r;
  }
  if (last && last.month === month) return { hc: Number(last.hc) || 0, basis: 'month', from: last.month, row: last };
  if (last) return { hc: Number(last.hc) || 0, basis: 'carried', from: last.month, row: last };
  const hc = contract.approvedPoHeadcount;
  return { hc: hc === null || hc === undefined || hc === '' ? null : Number(hc) || 0, basis: 'contract' };
}

/** context for many budget lookups: contracts by id, timeline, class of each site, customers */
export function budgetContext(db, siteClassOf) {
  return { db, from: timelineFrom(db), idx: timelineIndex(db), byId: new Map((db.contracts || []).map((c) => [c.id, c])), siteClassOf };
}

/** attributes used to find the rate: the contract's own, else its (first) site's effective classification */
export function rateAttrs(ctx, contract, siteId) {
  const sc = siteId && ctx.siteClassOf ? ctx.siteClassOf(siteId) : {};
  return {
    zone: contract?.zone || '',
    businessUnit: contract?.businessUnit || sc.businessUnit || '',
    segment: contract?.segment || sc.segment || '',
    region: contract?.region || sc.region || '',
  };
}

/**
 * Budget of one site's share of a contract in a month. entry = the site.contracts projection (has contractId,
 * approvedPoHeadcount = this site's headcount, monthlyBudget = baseline when no headcount).
 */
export function siteContractMonth(ctx, site, entry, month) {
  if (!entry || entry.active === false) return { budget: 0, hc: 0, rate: 0, basis: 'inactive' };
  const c = entry.contractId ? ctx.byId.get(entry.contractId) : null;
  const master = c || entry;
  const rows = c ? ctx.idx.get(c.id) : null;
  const h = headcountFor(master, rows, month, ctx.from);
  // a multi-site contract: this site's share of the month's headcount
  let hc = h.hc;
  if (c && (c.siteIds || []).length > 1 && hc !== null) {
    const total = Number(c.approvedPoHeadcount) || 0;
    const mine = Number(entry.approvedPoHeadcount) || 0;
    if (h.row?.siteHc && h.row.siteHc[site.id] !== undefined) hc = Number(h.row.siteHc[site.id]) || 0;
    else hc = total > 0 ? (hc * mine) / total : c.siteIds[0] === site.id ? hc : 0;
  }
  if (hc === null || ((h.basis === 'contract' || h.basis === 'before timeline') && !(hc > 0))) {
    // no headcount at all: the baseline estimate, as before
    // the baseline estimate of the master (this site's part of it for a multi-site contract)
    const base = c ? Number((c.siteIds || []).length > 1 ? c.allocation?.[site.id]?.budget : c.monthlyBudget) || 0 : Number(entry.monthlyBudget) || 0;
    return { budget: h.basis === 'contract' || h.basis === 'before timeline' ? base : 0, hc: 0, rate: 0, basis: 'baseline' };
  }
  const { rate, source } = rateFor(ctx.db, master, rateAttrs(ctx, master, site.id), month);
  return { budget: Math.round(hc * rate * 100) / 100, hc, rate, rateSource: source, basis: h.basis, from: h.from };
}

/** the months between two YYYY-MM (inclusive) */
export function monthsBetween(from, to) {
  const out = [];
  for (let m = from; m <= to && out.length < 240; m = addMonths(m, 1)) out.push(m);
  return out;
}

/** a contract's timeline for the UI: one line per month in [from, to] with headcount, rate, budget, source, flag */
export function contractTimeline(ctx, contract, from, to) {
  const rows = ctx.idx.get(contract.id) || [];
  const first = rows[0]?.month;
  const start = from || first || addMonths(localMonth(), -6);
  const end = to || localMonth();
  return monthsBetween(start, end).map((month) => {
    const h = headcountFor(contract, rows, month, ctx.from);
    const stored = rows.find((r) => r.month === month);
    const { rate, source } = rateFor(ctx.db, contract, rateAttrs(ctx, contract, contract.siteIds?.[0]), month);
    const hc = h.hc;
    return {
      month, hc, rate, rateSource: source, budget: hc > 0 ? Math.round(hc * rate * 100) / 100 : (h.basis === 'contract' || h.basis === 'before timeline') && hc === null ? Number(contract.monthlyBudget) || 0 : 0,
      basis: h.basis, storedHc: h.basis === 'before timeline' && stored ? stored.hc : null, carriedFrom: h.basis === 'carried' ? h.from : '', id: h.row && h.basis === 'month' ? h.row.id : null,
      source: h.row ? [h.row.file, h.row.sheet, h.row.sheetRow ? `row ${h.row.sheetRow}` : ''].filter(Boolean).join(' / ') : '',
      poHc: h.basis === 'month' ? h.row?.poHc ?? null : null, note: h.basis === 'month' ? h.row?.note || '' : '', flags: h.basis === 'month' ? h.row?.flags || [] : [],
      batchId: h.basis === 'month' ? h.row?.batchId || '' : '',
    };
  });
}
