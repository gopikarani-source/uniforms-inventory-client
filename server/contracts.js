// v4.3.0: the Contracts master and the Segment / Business unit / Region classification.
//
// Contracts used to live only inside each site (site.contracts). From schema 6 they are their own master
// (db.contracts: customer, one or more sites, OP manager, start / end, approved PO headcount, rate per head, PO
// number, status). Every budget, request, DC, PDF and mail still reads site.contracts, so that list is kept as a
// projection of the master: syncSiteContracts() rebuilds it after every change. Older code paths that still write
// site.contracts directly (the "Customers, sites and contracts" import, the Antigravity import, the site editor of
// older clients) are picked up by absorbSiteContracts(), which runs before every save.
//
// Classification: customers and sites carry segment, businessUnit and region. A site inherits each value from its
// customer unless the site has its own (override). Filters everywhere use the effective value.
import crypto from 'node:crypto';
import { rateFor, budgetContext, rateAttrs, headcountFor, timelineIndex } from './budgetcalc.js';
import { localMonth } from './dates.js';

export const CLASS_FIELDS = [
  ['segment', 'Segment'],
  ['businessUnit', 'Business unit'],
  ['region', 'Region'],
];
export const NONE = '__none'; // filter value: "Not set"
export const CONTRACT_STATUSES = ['Active', 'On hold', 'Expired', 'Closed'];

const s = (v, n = 200) => String(v ?? '').trim().slice(0, n);
const norm = (v) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const perHeadOf = (db) => Number(db.settings?.budgetPerHead) || 250;

// ---------------- classification ----------------
/** effective segment / business unit / region of a site, and where each comes from */
export function siteClass(db, site, custByCode) {
  const cust = custByCode ? custByCode.get(site?.customerCode) : (db.customers || []).find((c) => c.code === site?.customerCode);
  const out = { inherited: {} };
  for (const [k] of CLASS_FIELDS) {
    const own = s(site?.[k], 60);
    out[k] = own || s(cust?.[k], 60);
    out.inherited[k] = !own && !!out[k];
  }
  return out;
}

const listParam = (v) => (Array.isArray(v) ? v : String(v ?? '').split(',')).map((x) => String(x).trim()).filter(Boolean);

/** the organisation filter in a query string (seg, bu, region, cust, site, contract), as lists */
export function orgQuery(q = {}) {
  return { seg: listParam(q.seg), bu: listParam(q.bu), region: listParam(q.region), cust: listParam(q.cust), site: listParam(q.site), contract: listParam(q.contract) };
}
export const hasOrg = (o) => !!(o.seg.length || o.bu.length || o.region.length || o.cust.length || o.site.length || o.contract.length);

/** ids of the sites matching the organisation filter of a query; null = no filter */
export function orgSites(db, q = {}) {
  const o = orgQuery(q);
  if (!hasOrg(o)) return null;
  const custByCode = new Map((db.customers || []).map((c) => [c.code, c]));
  const match = (list, v) => !list.length || list.includes(v || NONE);
  const contractCodes = new Set(o.contract.map((x) => x.toLowerCase()));
  const out = new Set();
  for (const site of db.sites || []) {
    const c = siteClass(db, site, custByCode);
    if (!match(o.seg, c.segment) || !match(o.bu, c.businessUnit) || !match(o.region, c.region)) continue;
    if (o.cust.length && !o.cust.includes(site.customerCode || NONE)) continue;
    if (o.site.length && !o.site.includes(site.id)) continue;
    if (contractCodes.size && !(site.contracts || []).some((k) => contractCodes.has(String(k.code).toLowerCase()))) continue;
    out.add(site.id);
  }
  return out;
}
/** contract codes of the filter (lower case), or null */
export const orgContracts = (q = {}) => {
  const l = orgQuery(q).contract;
  return l.length ? new Set(l.map((x) => x.toLowerCase())) : null;
};
/** intersection of two site sets (null = everything) */
export function andSites(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  return new Set([...a].filter((x) => b.has(x)));
}

/** option lists for the filters: every value used in the masters, sorted */
const STANDARD_CLASS = { segment: ['Industrial', 'Rescom'], businessUnit: ['TSS', 'Commercial', 'IAM', 'IAM West', 'Residential'] };
export function classOptions(db) {
  const out = {};
  for (const [k] of CLASS_FIELDS) {
    const vals = new Set();
    for (const c of db.customers || []) if (c.active !== false && s(c[k])) vals.add(s(c[k]));
    for (const x of db.sites || []) if (x.active !== false && s(x[k])) vals.add(s(x[k]));
    // v4.4.0: contracts carry their own values (billing workbook load), the rate table names values, and the
    // segments of the billing workbooks (Industrial, Rescom) are always offered
    for (const x of db.contracts || []) if (x.active !== false && s(x[k])) vals.add(s(x[k]));
    for (const r of db.settings?.rateTable?.rows || []) if (r.field === k && s(r.value)) vals.add(s(r.value));
    for (const v of STANDARD_CLASS[k] || []) vals.add(v);
    // one spelling per value (case-insensitive)
    const seen = new Map();
    for (const v of vals) if (!seen.has(v.toLowerCase())) seen.set(v.toLowerCase(), v);
    out[k] = [...seen.values()].sort((a, b) => a.localeCompare(b));
  }
  return out;
}

/** customers / sites with no segment, business unit or region (data-quality card) */
export function classGaps(db) {
  const custByCode = new Map((db.customers || []).map((c) => [c.code, c]));
  const missing = (rec) => CLASS_FIELDS.filter(([k]) => !s(rec[k])).map(([, l]) => l);
  const customers = (db.customers || []).filter((c) => c.active !== false && missing(c).length).map((c) => ({ code: c.code, name: c.name, missing: missing(c) }));
  const sites = (db.sites || []).filter((x) => x.active !== false).map((x) => ({ x, c: siteClass(db, x, custByCode) }))
    .filter(({ c }) => CLASS_FIELDS.some(([k]) => !c[k])).map(({ x, c }) => ({ id: x.id, name: x.name, missing: CLASS_FIELDS.filter(([k]) => !c[k]).map(([, l]) => l) }));
  return { customers, sites };
}

/** clean the classification fields of a customer or site body (only those sent) */
export function cleanClass(body) {
  const out = {};
  for (const [k] of CLASS_FIELDS) if (body[k] !== undefined) out[k] = s(body[k], 60);
  return out;
}

// ---------------- contracts ----------------
export function contractBudget(c, perHead = 250) {
  const rate = Number(c.ratePerHead) > 0 ? Number(c.ratePerHead) : perHead;
  const hc = Number(c.approvedPoHeadcount);
  return hc > 0 ? Math.round(hc * rate * 100) / 100 : Number(c.monthlyBudget) || 0;
}
export const contractLive = (c) => c.active !== false && (c.status || 'Active') === 'Active';

const fpOf = (e) => crypto.createHash('sha1').update(JSON.stringify([e.code, e.name, e.opManager || '', e.approvedPoHeadcount ?? null, Number(e.monthlyBudget) || 0, e.active !== false])).digest('hex').slice(0, 12);

/** headcount and baseline budget of a contract at one of its sites */
function shareOf(c, siteId) {
  const ids = c.siteIds || [];
  if (ids.length > 1 && c.allocation && c.allocation[siteId]) return { hc: c.allocation[siteId].hc ?? null, budget: Number(c.allocation[siteId].budget) || 0 };
  const first = ids[0] === siteId;
  if (ids.length > 1 && !first) return { hc: c.approvedPoHeadcount === null || c.approvedPoHeadcount === undefined ? null : 0, budget: 0 };
  return { hc: c.approvedPoHeadcount ?? null, budget: Number(c.monthlyBudget) || 0 };
}

/** rebuild site.contracts of every site from the Contracts master */
export function syncSiteContracts(db) {
  if (!Array.isArray(db.contracts)) return;
  const month = localMonth();
  const custByCode = new Map((db.customers || []).map((x) => [x.code, x]));
  const siteById = new Map((db.sites || []).map((x) => [x.id, x]));
  const ctx = budgetContext(db, (id) => siteClass(db, siteById.get(id), custByCode));
  const bySite = new Map();
  for (const c of db.contracts) for (const id of c.siteIds || []) (bySite.get(id) || bySite.set(id, []).get(id)).push(c);
  for (const site of db.sites || []) {
    const list = bySite.get(site.id) || [];
    site.contracts = list.map((c) => {
      const sh = shareOf(c, site.id);
      const rate = rateFor(db, c, rateAttrs(ctx, c, site.id), month).rate;
      const hc = sh.hc === null || sh.hc === undefined || sh.hc === '' ? null : Number(sh.hc) || 0;
      const e = {
        code: c.code, name: c.name || c.code, opManager: c.opManager || '', approvedPoHeadcount: hc, ratePerHead: rate,
        monthlyBudget: hc > 0 ? Math.round(hc * rate * 100) / 100 : sh.budget, budgetSource: hc > 0 ? `Approved PO HC x ${rate}` : 'Baseline Estimate',
        active: contractLive(c), contractId: c.id, status: c.status || 'Active', poNumber: c.poNumber || '', startDate: c.startDate || '', endDate: c.endDate || '',
      };
      e._fp = fpOf(e);
      return e;
    });
  }
}

let seq = 0;
function newContractId(db) {
  db.meta ||= {};
  db.meta.counters ||= {};
  const max = Math.max(0, ...(db.contracts || []).map((c) => (/^CT\d+$/.test(c.id) ? Number(c.id.slice(2)) : 0)));
  db.meta.counters.CT = Math.max(db.meta.counters.CT || 0, max) + 1;
  seq++;
  return `CT${String(db.meta.counters.CT).padStart(4, '0')}`;
}

/** a new master contract from a site's embedded contract */
function fromEmbedded(db, site, e) {
  return {
    id: newContractId(db), code: s(e.code, 60) || `${site.siteCode || site.id}-C1`, name: s(e.name || e.code, 120), customerCode: site.customerCode || '', siteIds: [site.id],
    opManager: e.opManager || '', startDate: e.startDate || '', endDate: e.endDate || '', approvedPoHeadcount: e.approvedPoHeadcount === '' || e.approvedPoHeadcount === undefined ? null : e.approvedPoHeadcount,
    // v4.4.0: a rate other than the flat Settings rate is kept as the contract's own rate; else the rate table applies
    ...(Number(e.ratePerHead) > 0 && Number(e.ratePerHead) !== (Number(db.settings?.budgetPerHead) || 250) ? { ratePerHead: Number(e.ratePerHead), rateOverride: true } : { ratePerHead: null, rateOverride: false }),
    zone: '', segment: '', businessUnit: '', region: '', poNumber: e.poNumber || '', monthlyBudget: Number(e.monthlyBudget) && !(Number(e.approvedPoHeadcount) > 0) ? Number(e.monthlyBudget) : 0,
    budgetSource: e.budgetSource || '', status: e.active === false ? 'Closed' : 'Active', active: e.active !== false, createdAt: new Date().toISOString(), createdBy: 'system',
  };
}

/** put a site's figures for a contract back into the master (allocation for a multi-site contract) */
function applyEmbedded(c, siteId, e) {
  c.name = s(e.name || c.name, 120);
  c.opManager = e.opManager || '';
  const hc = e.approvedPoHeadcount === '' || e.approvedPoHeadcount === undefined ? null : e.approvedPoHeadcount === null ? null : Number(e.approvedPoHeadcount) || 0;
  const budget = hc > 0 ? 0 : Number(e.monthlyBudget) || 0;
  if ((c.siteIds || []).length > 1) {
    c.allocation ||= {};
    c.allocation[siteId] = { hc, budget };
    const vals = Object.values(c.allocation);
    c.approvedPoHeadcount = vals.some((v) => v.hc !== null && v.hc !== undefined) ? vals.reduce((a, v) => a + (Number(v.hc) || 0), 0) : null;
    c.monthlyBudget = vals.reduce((a, v) => a + (Number(v.budget) || 0), 0);
  } else {
    c.approvedPoHeadcount = hc;
    c.monthlyBudget = budget;
  }
  if (e.active === false && c.status === 'Active') c.status = 'Closed';
  if (e.active !== false && c.status === 'Closed') c.status = 'Active';
  c.active = c.status !== 'Closed';
}

/**
 * Pick up contracts written straight into site.contracts (older code paths) into the master, then rebuild every
 * site's list. hooks.created(id) / hooks.snapshot(contract) let an import batch record what it changed (undo).
 * Returns the number of master contracts created or changed.
 */
export function absorbSiteContracts(db, hooks = {}) {
  if (!Array.isArray(db.contracts)) return 0;
  let changed = 0;
  const byId = new Map(db.contracts.map((c) => [c.id, c]));
  const byCode = new Map();
  for (const c of db.contracts) byCode.set(String(c.code).toLowerCase(), c);
  for (const site of db.sites || []) {
    for (const e of site.contracts || []) {
      if (!e || (!e.code && !e.name)) continue;
      const fresh = !e.contractId || !byId.has(e.contractId);
      if (!fresh && e._fp && e._fp === fpOf(e)) continue; // untouched projection
      let c = !fresh ? byId.get(e.contractId) : byCode.get(String(e.code || '').toLowerCase());
      if (!c) {
        c = fromEmbedded(db, site, e);
        db.contracts.push(c);
        byId.set(c.id, c);
        byCode.set(String(c.code).toLowerCase(), c);
        hooks.created?.(c.id);
        changed++;
        continue;
      }
      hooks.snapshot?.(c);
      if (!(c.siteIds || []).includes(site.id)) {
        // the same contract code on another site: it becomes a multi-site contract, each site keeps its own figures
        const first = c.siteIds[0];
        c.allocation ||= first ? { [first]: { hc: c.approvedPoHeadcount ?? null, budget: Number(c.monthlyBudget) || 0 } } : {};
        c.siteIds = [...(c.siteIds || []), site.id];
      }
      applyEmbedded(c, site.id, e);
      c.updatedAt = new Date().toISOString();
      changed++;
    }
  }
  syncSiteContracts(db);
  return changed;
}

/** the site editor sent a full list of contracts for one site (older clients): add, update and unlink */
export function applySiteContracts(db, site, list) {
  const keep = new Set();
  for (const e of list || []) {
    if (!e || (!e.code && !e.name)) continue;
    let c = (e.contractId && db.contracts.find((x) => x.id === e.contractId)) || db.contracts.find((x) => String(x.code).toLowerCase() === String(e.code || '').toLowerCase());
    if (!c) {
      c = fromEmbedded(db, site, e);
      db.contracts.push(c);
    } else {
      if (!c.siteIds.includes(site.id)) {
        const first = c.siteIds[0];
        c.allocation ||= first ? { [first]: { hc: c.approvedPoHeadcount ?? null, budget: Number(c.monthlyBudget) || 0 } } : {};
        c.siteIds.push(site.id);
      }
      applyEmbedded(c, site.id, e);
    }
    keep.add(c.id);
  }
  for (const c of db.contracts) {
    if (keep.has(c.id) || !(c.siteIds || []).includes(site.id)) continue;
    c.siteIds = c.siteIds.filter((x) => x !== site.id);
    if (c.allocation) delete c.allocation[site.id];
    if (!c.siteIds.length) { c.status = 'Closed'; c.active = false; }
  }
  syncSiteContracts(db);
}

/** schema 6: build the master from the contracts inside the sites (nothing is lost: same codes, figures, OMs) */
export function buildContractsFromSites(db) {
  db.contracts ||= [];
  const before = db.contracts.length;
  // embedded entries have no contractId yet, so every one is absorbed
  for (const site of db.sites || []) for (const e of site.contracts || []) { delete e.contractId; delete e._fp; }
  absorbSiteContracts(db);
  return { contracts: db.contracts.length - before, multiSite: db.contracts.filter((c) => c.siteIds.length > 1).map((c) => c.code) };
}

/** a contract for the API: with its customer, sites, budget and links */
export function contractOut(db, c, maps) {
  const site = maps?.siteById || new Map((db.sites || []).map((x) => [x.id, x]));
  const cust = maps?.custByCode || new Map((db.customers || []).map((x) => [x.code, x]));
  const sites = (c.siteIds || []).map((id) => site.get(id)).filter(Boolean);
  const first = sites[0];
  const cls = first ? siteClass(db, first, cust) : { segment: '', businessUnit: '', region: '' };
  const today = new Date().toISOString().slice(0, 10);
  // v4.4.0: this month's approved headcount (timeline) x this month's rate (rate table or the contract's own)
  const month = maps?.month || localMonth();
  const ctx = maps?.ctx || budgetContext(db, (id) => siteClass(db, site.get(id), cust));
  const rows = ctx.idx.get(c.id) || [];
  const h = headcountFor(c, rows, month, ctx.from);
  const r = rateFor(db, c, rateAttrs(ctx, c, c.siteIds?.[0]), month);
  const budget = !contractLive(c) ? 0 : h.hc > 0 ? Math.round(h.hc * r.rate * 100) / 100 : h.basis === 'contract' && !(Number(c.approvedPoHeadcount) > 0) ? Number(c.monthlyBudget) || 0 : 0;
  return {
    ...c, ratePerHead: r.rate, rateOverride: !!c.rateOverride, rateSource: r.source, customerName: cust.get(c.customerCode)?.name || '',
    sites: sites.map((x) => ({ id: x.id, name: x.name, siteCode: x.siteCode || '' })), siteNames: sites.map((x) => x.name).join(', '),
    budget, budgetMonth: month, monthHeadcount: h.hc, headcountBasis: h.basis, carriedFrom: h.basis === 'carried' ? h.from : '', timelineMonths: rows.length,
    segment: c.segment || cls.segment || '', businessUnit: c.businessUnit || cls.businessUnit || '', region: c.region || cls.region || '', zone: c.zone || '',
    expired: !!c.endDate && c.endDate < today,
  };
}

/** validate and clean a contract body (create or update) */
export function cleanContract(db, body, existing) {
  const b = body || {};
  const out = {};
  if (b.code !== undefined || !existing) {
    out.code = s(b.code, 60);
    if (!out.code) return { error: 'Contract code is required.' };
    if (db.contracts.some((c) => c.id !== existing?.id && String(c.code).toLowerCase() === out.code.toLowerCase())) return { error: `Contract code ${out.code} already exists.` };
  }
  if (b.name !== undefined || !existing) out.name = s(b.name || b.code || existing?.code, 120);
  if (b.customerCode !== undefined) {
    out.customerCode = s(b.customerCode, 60);
    if (out.customerCode && !db.customers.some((c) => c.code === out.customerCode)) return { error: 'Choose a valid customer.' };
  }
  if (b.siteIds !== undefined) {
    if (!Array.isArray(b.siteIds)) return { error: 'Sites must be a list.' };
    out.siteIds = [...new Set(b.siteIds.map(String))];
    if (out.siteIds.some((id) => !db.sites.some((x) => x.id === id))) return { error: 'One of the chosen sites does not exist.' };
  }
  if (!existing && !(out.siteIds || []).length) return { error: 'Choose at least one site.' };
  if (b.opManager !== undefined) out.opManager = s(b.opManager, 100);
  for (const k of ['startDate', 'endDate']) if (b[k] !== undefined) {
    out[k] = s(b[k], 10);
    if (out[k] && !/^\d{4}-\d{2}-\d{2}$/.test(out[k])) return { error: `${k === 'startDate' ? 'Start' : 'End'} date is not a valid date.` };
  }
  const start = out.startDate ?? existing?.startDate, end = out.endDate ?? existing?.endDate;
  if (start && end && end < start) return { error: 'End date is before the start date.' };
  if (b.approvedPoHeadcount !== undefined) {
    out.approvedPoHeadcount = b.approvedPoHeadcount === '' || b.approvedPoHeadcount === null ? null : Number(b.approvedPoHeadcount);
    if (out.approvedPoHeadcount !== null && !(out.approvedPoHeadcount >= 0)) return { error: 'Approved PO headcount must be a number, 0 or more.' };
  }
  // v4.4.0: a contract follows the rate table unless it has its own rate (rateOverride)
  if (b.rateOverride === false) { out.rateOverride = false; out.ratePerHead = null; }
  else if (b.ratePerHead !== undefined) {
    if (b.ratePerHead === '' || b.ratePerHead === null) { out.ratePerHead = null; out.rateOverride = false; }
    else {
      out.ratePerHead = Number(b.ratePerHead);
      if (!(out.ratePerHead > 0)) return { error: 'Rate per head must be more than 0.' };
      out.rateOverride = true;
    }
  }
  for (const k of ['zone', 'segment', 'businessUnit', 'region']) if (b[k] !== undefined) out[k] = s(b[k], 60);
  if (b.monthlyBudget !== undefined) {
    out.monthlyBudget = Number(b.monthlyBudget) || 0;
    if (out.monthlyBudget < 0) return { error: 'Baseline budget cannot be negative.' };
  }
  if (b.poNumber !== undefined) out.poNumber = s(b.poNumber, 60);
  if (b.status !== undefined) {
    out.status = CONTRACT_STATUSES.find((x) => norm(x) === norm(b.status));
    if (!out.status) return { error: `Status must be one of ${CONTRACT_STATUSES.join(', ')}.` };
  }
  if (b.allocation !== undefined && b.allocation && typeof b.allocation === 'object') {
    out.allocation = {};
    for (const [id, v] of Object.entries(b.allocation)) out.allocation[id] = { hc: v?.hc === '' || v?.hc === null || v?.hc === undefined ? null : Number(v.hc) || 0, budget: Number(v?.budget) || 0 };
  }
  if (typeof b.active === 'boolean') out.active = b.active;
  return { value: out };
}

/** after an edit: keep the multi-site allocation in step with the site list and the totals */
export function settleContract(db, c) {
  c.siteIds ||= [];
  if (c.siteIds.length > 1) {
    c.allocation ||= {};
    for (const id of Object.keys(c.allocation)) if (!c.siteIds.includes(id)) delete c.allocation[id];
    for (const id of c.siteIds) c.allocation[id] ||= { hc: id === c.siteIds[0] ? c.approvedPoHeadcount ?? null : null, budget: id === c.siteIds[0] ? Number(c.monthlyBudget) || 0 : 0 };
    const vals = Object.values(c.allocation);
    if (vals.some((v) => v.hc !== null && v.hc !== undefined)) c.approvedPoHeadcount = vals.reduce((a, v) => a + (Number(v.hc) || 0), 0);
    c.monthlyBudget = vals.reduce((a, v) => a + (Number(v.budget) || 0), 0);
  } else delete c.allocation;
  if (!c.customerCode && c.siteIds.length) c.customerCode = db.sites.find((x) => x.id === c.siteIds[0])?.customerCode || '';
  c.status ||= 'Active';
  if (c.status === 'Closed') c.active = false;
  else if (c.active === false && c.status === 'Active') c.status = 'Closed';
  c.budgetSource = Number(c.approvedPoHeadcount) > 0 ? (c.rateOverride ? `Approved HC x contract rate ${c.ratePerHead}` : 'Approved HC (monthly timeline) x rate table') : 'Baseline Estimate';
}
