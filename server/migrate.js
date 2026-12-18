// Schema upgrades. v1 (schema 1) -> v2 (schema 2) -> v3 (schema 3) -> v4 (schema 4) -> v4.1 (schema 5) -> v4.3 (schema 6)
// -> v4.4 (schema 7).
// Upgrades the database in place: nothing is deleted, existing ids and movements are kept.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultRoles, V3_ROLE_MAP, ROLE, STOCK_PERMS } from './perms.js';
import { buildContractsFromSites, CLASS_FIELDS } from './contracts.js';
import { rateTableV440 } from './budgetcalc.js';

export const SCHEMA = 7;
const __dirname = path.dirname(fileURLToPath(import.meta.url));

let agCache;
export function antigravity() {
  if (!agCache) agCache = JSON.parse(fs.readFileSync(path.join(__dirname, 'seed', 'antigravity.json'), 'utf8'));
  return agCache;
}

// Antigravity catalog id -> our product (category, name, variant)
export const AG_PRODUCTS = {
  shirt_full: ['Shirts', 'Shirt', 'Full Sleeve'],
  shirt_half: ['Shirts', 'Shirt', 'Half Sleeve'],
  pant_blue: ['Pants', 'Pant', 'Blue'],
  pant_black: ['Pants', 'Pant', 'Black'],
  tshirt_blue: ['T-Shirts', 'T-Shirt', 'Blue'],
  tshirt_maroon: ['T-Shirts', 'T-Shirt', 'Maroon'],
  tshirt_green: ['T-Shirts', 'T-Shirt', 'Green'],
  coat_maroon: ['Coats', 'Coat', 'Maroon'],
  coat_green: ['Coats', 'Coat', 'Green'],
  chudithar: ['Chudithar', 'Chudithar', ''],
  shoe_dd: ['Safety Shoes', 'Safety Shoe', 'Double Density'],
  shoe_normal: ['Safety Shoes', 'Safety Shoe', 'Normal'],
  shoe_ladies_safety: ['Safety Shoes', 'Ladies Safety Shoe', 'Normal'],
  shoe_ladies_canvas: ['Safety Shoes', 'Ladies Shoe', 'Canvas'],
  helmet: ['Accessories', 'Helmet', ''],
  goggles: ['Accessories', 'Goggles', ''],
  id_pouch_cap: ['Accessories', 'ID Card Pouch + Head Cap', ''],
  gloves: ['Accessories', 'Gloves', ''],
  earplug: ['Accessories', 'Earplug', ''],
};
// products that share an Antigravity rate without being a separate Antigravity item
const RATE_ALIASES = { 'Coat|Grey with Pink': 'coat_maroon' };

export const BUDGET_PER_HEAD = 250;

export function contractMonthlyBudget(c, perHead = BUDGET_PER_HEAD) {
  if (!c || c.active === false) return 0;
  // v4.3.0: each contract carries its own rate per head (default the Settings value, 250)
  if (Number(c.approvedPoHeadcount) > 0) return Math.round(Number(c.approvedPoHeadcount) * (Number(c.ratePerHead) > 0 ? Number(c.ratePerHead) : perHead) * 100) / 100;
  return Number(c.monthlyBudget) || 0;
}
export const siteMonthlyBudget = (s, perHead) => (s.contracts || []).reduce((a, c) => a + contractMonthlyBudget(c, perHead), 0);

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const STOP = new Set(['apartment', 'apartments', 'owners', 'owner', 'welfare', 'association', 'flat', 'residents', 'private', 'pvt', 'ltd', 'limited', 'india', 'the', 'and', 'of']);
const tokens = (s) => new Set(norm(s).split(' ').filter((t) => t.length > 1 && !STOP.has(t)));
// share of the v1 name's words found in a set of words
function coverage(name, set) {
  const A = tokens(name);
  if (!A.size) return 0;
  let n = 0;
  for (const t of A) if (set.has(t)) n++;
  return n / A.size;
}
const union = (list) => new Set(list.flatMap((s) => [...tokens(s)]));

function nextNumericId(list, prefix, width) {
  let max = Math.max(0, ...list.map((x) => (String(x.id).startsWith(prefix) ? Number(String(x.id).slice(prefix.length)) || 0 : 0)));
  return () => `${prefix}${String(++max).padStart(width, '0')}`;
}

function siteIsUsed(db, id) {
  return db.movements.some((m) => m.siteId === id) || db.employees.some((e) => e.siteId === id) || (db.requests || []).some((r) => r.siteId === id);
}

// ---------------- the migrations ----------------
export function migrate(db, ctx) {
  const from = db.meta?.schema || 1;
  const report = { from, to: SCHEMA };
  if (from >= SCHEMA) return report;
  if (from < 2) Object.assign(report, { v2: migrateTo2(db, ctx) });
  if (from < 3) Object.assign(report, { v3: migrateTo3(db) });
  if (from < 4) Object.assign(report, { v4: migrateTo4(db) });
  if (from < 5) Object.assign(report, { v41: migrateTo5(db) });
  if (from < 6) Object.assign(report, { v43: migrateTo6(db) });
  if (from < 7) Object.assign(report, { v44: migrateTo7(db) });
  db.meta.schema = SCHEMA;
  db.meta.migratedAt = new Date().toISOString();
  db.meta.migrations = [...(db.meta.migrations || []), { to: SCHEMA, at: db.meta.migratedAt, report }];
  return report;
}

// v2 (schema 2) -> v3 (schema 3): roles, approvals, mail, ROL, inventory budget. Adds fields only; nothing is removed.
export const V3_ROLES = ['Admin', 'Operations Manager', 'Storekeeper', 'Requester'];
export const MAIL_TYPES = ['omApproval', 'storeRequest', 'dispatch', 'vendorPo', 'approvalResult', 'rolDigest', 'ackReminder', 'reminderDigest'];
export function defaultSettings3() {
  return {
    approvalDefault: 'Optional',
    storekeeperEmails: [],
    companyPhone: '',
    companyEmail: '',
    mail: {
      types: Object.fromEntries(MAIL_TYPES.map((t) => [t, { mode: 'auto' }])),
      rolDigest: false,
      appUrl: '',
      signature: 'Stores team',
    },
    pdf: {
      logo: '',
      poTerms: '1. Please quote our PO number on your invoice and delivery challan.\n2. Deliver to our stores between 10:00 and 17:00 on working days.\n3. Goods must match the sizes and quantities ordered. Short or damaged supply will be returned.\n4. Payment as per agreed terms after receipt of goods and invoice.',
      dcDeclaration: 'Received the above items in good condition.',
      dcSignatures: ['Prepared by', 'Issued by (Stores)', 'Received by (Site)'],
      poSignatures: ['Prepared by', 'Authorised signatory'],
    },
    inventoryBudget: { targetStockUnit: 'days', targetStockDays: 60, targetMonths: 2, manualCap: null, note: '' },
  };
}
// Bootstrap admin defaults (configured via BOOTSTRAP_ADMIN_EMAILS env var), applied ONCE per database, marked in
// meta.defaults301 so later admin choices (removed users or draft-first mail modes) are kept.
export const defaultAdmins = () => String(process.env.BOOTSTRAP_ADMIN_EMAILS || '')
  .split(/[,;\s]+/)
  .map((s) => s.trim().toLowerCase())
  .filter((s) => s.includes('@'))
  .map((email) => ({ name: email.split('@')[0], email }));
export function applyDefaults301(db, nextId) {
  db.meta ||= {};
  if (db.meta.defaults301) return null;
  const r = { adminsAdded: [], mailAuto: true };
  db.users ||= [];
  const now = new Date().toISOString();
  for (const a of defaultAdmins()) {
    if (db.users.some((u) => String(u.email).toLowerCase() === a.email)) continue;
    db.users.push({ id: nextId('U'), name: a.name, email: a.email, role: 'Admin', opManagerId: null, password: '', active: true, createdAt: now, createdBy: 'bootstrap admins' });
    r.adminsAdded.push(a.email);
  }
  db.settings ||= {};
  db.settings.mail ||= {};
  db.settings.mail.types = Object.fromEntries(MAIL_TYPES.map((t) => [t, { ...(db.settings.mail.types?.[t] || {}), mode: 'auto' }]));
  db.meta.defaults301 = now;
  return r;
}

function migrateTo3(db) {
  const r = { usersUpdated: 0, requestsUpdated: 0 };
  db.settings ||= {};
  const d = defaultSettings3();
  for (const [k, v] of Object.entries(d)) {
    if (db.settings[k] === undefined) db.settings[k] = v;
    else if (v && typeof v === 'object' && !Array.isArray(v)) db.settings[k] = { ...v, ...db.settings[k] };
  }
  db.settings.mail.types = { ...d.mail.types, ...(db.settings.mail.types || {}) };
  for (const u of db.users || []) {
    if (!V3_ROLES.includes(u.role)) u.role = 'Admin';
    u.opManagerId ??= null;
    r.usersUpdated++;
  }
  for (const o of db.opManagers || []) {
    o.email ??= '';
    o.phone ??= '';
  }
  for (const c of db.customers || []) c.approvalMode ??= 'Inherit';
  for (const it of db.items || []) it.defaultVendorId ??= null;
  for (const req of db.requests || []) {
    // requests raised before v3 never needed approval
    req.approval ??= { required: false, state: 'NotRequired' };
    req.requesterEmail ??= '';
    r.requestsUpdated++;
  }
  db.mails ||= [];
  db.importBatches ||= [];
  return r;
}

// ---------------- v3 (schema 3) -> v4 (schema 4) ----------------
// New roles and a permission matrix in the data, DC (challan) settings, SLA targets, reminders, configurable item
// categories / size sets / entitlements, request life cycle and documents. Adds only; nothing is removed.
const CATEGORY_DEFAULTS = {
  Shirts: { hsn: '6205', gstRate: 5 }, Pants: { hsn: '6203', gstRate: 5 }, 'T-Shirts': { hsn: '6109', gstRate: 5 },
  Coats: { hsn: '6203', gstRate: 5 }, Chudithar: { hsn: '6204', gstRate: 5 }, 'Safety Shoes': { hsn: '6403', gstRate: 5 },
  Accessories: { hsn: '', gstRate: 18 },
};
const ALPHA_SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', '3XL', '4XL', '5XL', 'Free'];
export const sizeSort = (a, b) => {
  const na = Number(a), nb = Number(b);
  if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
  if (!Number.isNaN(na)) return -1;
  if (!Number.isNaN(nb)) return 1;
  return ALPHA_SIZES.indexOf(a) - ALPHA_SIZES.indexOf(b);
};
export const DC_STATEMENT = 'Not for sale. Issued free of charge to own site personnel. Value declared at cost for transport and accounting only.';
export function defaultSettings4(db) {
  const cats = [...new Set((db.items || []).map((i) => i.category).filter(Boolean))];
  const sizeSets = cats.map((c) => ({ name: `${c} sizes`, sizes: [...new Set(db.items.filter((i) => i.category === c).map((i) => String(i.size)))].sort(sizeSort) }));
  return {
    dc: {
      showAmount: true, // CGST Rule 55: a challan carries the taxable value; a "without value" copy is printed for the site
      ewayThreshold: 50000,
      statement: DC_STATEMENT,
      defaultTransporter: 'Own vehicle',
      companyState: '',
    },
    sla: { approvalHours: 24, acceptHours: 24, dispatchDays: 2, ackDays: 3, returnDays: 3, poGraceDays: 0, joinerLeadDays: 7, budgetWarnPct: 90 },
    reminders: { digest: true, digestRoles: ['Admin', 'Store Manager', 'Help Desk', 'Shift Incharge / Supervisor', 'HR Recruiter'], lastRun: null },
    categories: cats.map((c) => ({ name: c, hsn: CATEGORY_DEFAULTS[c]?.hsn ?? '', gstRate: CATEGORY_DEFAULTS[c]?.gstRate ?? 5, uom: c === 'Safety Shoes' ? 'Pair' : 'Pcs', sizeSet: `${c} sizes` })),
    sizeSets: [...sizeSets, { name: 'One size', sizes: ['Free'] }].filter((s, i, a) => a.findIndex((x) => x.name === s.name) === i),
    entitlements: [
      { category: 'Shirts', qty: 3, months: 12 }, { category: 'Pants', qty: 3, months: 12 }, { category: 'T-Shirts', qty: 3, months: 12 },
      { category: 'Safety Shoes', qty: 1, months: 12 }, { category: 'Coats', qty: 1, months: 24 }, { category: 'Chudithar', qty: 2, months: 12 },
    ].filter((e) => cats.includes(e.category)),
  };
}

export function migrateTo4(db) {
  const r = { users: {}, items: 0, requests: 0 };
  db.settings ||= {};
  const d4 = defaultSettings4(db);
  for (const [k, v] of Object.entries(d4)) {
    if (db.settings[k] === undefined) db.settings[k] = v;
    else if (v && typeof v === 'object' && !Array.isArray(v)) db.settings[k] = { ...v, ...db.settings[k] };
  }
  if (!db.settings.roles?.length) db.settings.roles = defaultRoles();
  db.settings.mail ||= { types: {} };
  db.settings.mail.types ||= {};
  for (const t of MAIL_TYPES) db.settings.mail.types[t] ||= { mode: 'auto' };
  // users: v3 role -> v4 role. OP managers keep approving their own sites (approver flag + linked OP manager).
  for (const u of db.users || []) {
    const from = u.role;
    if (V3_ROLE_MAP[from]) u.role = V3_ROLE_MAP[from];
    if (from === 'Operations Manager') u.approver = true;
    if (from && from !== u.role) u.v3Role = from;
    u.siteIds ||= [];
    u.customerCodes ||= [];
    u.approver ??= false;
    r.users[`${from} -> ${u.role}`] = (r.users[`${from} -> ${u.role}`] || 0) + 1;
  }
  const catDef = new Map(db.settings.categories.map((c) => [c.name, c]));
  for (const it of db.items || []) {
    const c = catDef.get(it.category) || {};
    it.uom ??= c.uom || 'Pcs';
    it.hsn ??= c.hsn || '';
    it.gstRate ??= c.gstRate ?? 5;
    it.description ??= '';
    r.items++;
  }
  for (const s of db.sites || []) {
    s.gstin ??= '';
    s.address ??= s.city || '';
    s.state ??= '';
  }
  for (const e of db.employees || []) {
    e.status ??= e.active === false ? 'Exited' : 'Active';
    e.joiningDate ??= '';
    e.sizes ??= {};
  }
  for (const req of db.requests || []) {
    req.kind ??= 'Replenishment';
    req.history ??= [];
    // requests that already have a DC were accepted by the stores when the first DC was made
    if (!req.accepted) {
      const first = (db.movements || []).filter((m) => m.type === 'Delivery' && m.requestId === req.id).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))[0];
      if (first) req.accepted = { by: first.createdBy || 'migration', at: first.createdAt || first.date, auto: true };
    }
    r.requests++;
  }
  for (const m of db.movements || []) {
    if (m.type === 'Delivery') {
      m.vehicleNo ??= '';
      m.transporter ??= '';
      m.ewayBillNo ??= '';
    }
  }
  db.documents ||= [];
  db.reminders ||= [];
  // DCs made before v4 were never asked for a site acknowledgement: only newer ones wait for one
  db.meta ||= {};
  db.meta.v4Since ||= new Date().toISOString();
  return r;
}

// ---------------- v4.0 (schema 4) -> v4.1 (schema 5) ----------------
// New built-in role Store Manager (the stores permissions Help Desk had in v4.0, plus PO, reorder, outbox and
// reports). Inventory becomes visible only to roles holding stock.view: Help Desk keeps request handling and DC
// creation but loses every stock permission and money; Supervisor / HR lose any stock permission an admin gave them.
// Users keep their role: an admin moves the storekeeper(s) to Store Manager on the Users page.
export function migrateTo5(db) {
  const r = { storeManagerAdded: false, helpDeskReset: false, stockPermsRemoved: {} };
  db.settings ||= {};
  const defs = defaultRoles();
  const def = (name) => defs.find((x) => x.name === name);
  let roles = db.settings.roles?.length ? db.settings.roles : defs;
  if (!roles.some((x) => x.name === ROLE.STORE)) {
    const at = Math.max(1, roles.findIndex((x) => x.name === ROLE.ADMIN) + 1);
    roles = [...roles.slice(0, at), { ...def(ROLE.STORE) }, ...roles.slice(at)];
    r.storeManagerAdded = true;
  }
  roles = roles.map((x) => {
    if (x.name === ROLE.HELPDESK && x.builtIn) {
      r.helpDeskReset = true;
      return { ...x, help: def(ROLE.HELPDESK).help, perms: [...def(ROLE.HELPDESK).perms] };
    }
    if (x.name === ROLE.ADMIN || x.name === ROLE.STORE) return x;
    const removed = (x.perms || []).filter((p) => STOCK_PERMS.includes(p));
    if (!removed.length) return x;
    r.stockPermsRemoved[x.name] = removed;
    return { ...x, perms: x.perms.filter((p) => !STOCK_PERMS.includes(p)) };
  });
  db.settings.roles = roles;
  const rem = db.settings.reminders;
  if (rem?.digestRoles && !rem.digestRoles.includes(ROLE.STORE)) rem.digestRoles = [...rem.digestRoles, ROLE.STORE];
  return r;
}

// ---------------- v4.2 (schema 5) -> v4.3 (schema 6) ----------------
// Contracts become a master of their own (built from the contracts inside the sites: same codes, headcounts, budgets
// and OP managers; a code found on two sites becomes one contract with both sites, each keeping its own figures).
// Customers and sites get Segment, Business unit and Region (blank until filled). Users get the matching scope
// lists. HR Recruiter and Store Manager get the new employees.import permission.
export function migrateTo6(db) {
  const r = { contracts: 0, multiSite: [], classFields: 0, employeesImport: [] };
  db.contracts ||= [];
  if (!db.contracts.length) Object.assign(r, buildContractsFromSites(db));
  for (const rec of [...(db.customers || []), ...(db.sites || [])]) for (const [k] of CLASS_FIELDS) if (rec[k] === undefined) { rec[k] = ''; r.classFields++; }
  for (const u of db.users || []) { u.segments ||= []; u.businessUnits ||= []; u.regions ||= []; }
  db.settings ||= {};
  if (db.settings.roles?.length) {
    db.settings.roles = db.settings.roles.map((x) => {
      if (![ROLE.HR, ROLE.STORE].includes(x.name) || (x.perms || []).includes('employees.import')) return x;
      r.employeesImport.push(x.name);
      return { ...x, perms: [...(x.perms || []), 'employees.import'] };
    });
  }
  return r;
}

// ---------------- v4.3 (schema 6) -> v4.4 (schema 7) ----------------
// The contract headcount timeline (db.contractMonths: approved headcount per contract and month) and the rate table
// (settings.rateTable, effective-dated). Contracts get zone / segment / business unit / region of their own (blank:
// the site's values are used) and rateOverride: a contract keeps its own rate only when it differs from the old
// Settings rate, otherwise it follows the rate table. Budgets do not change at the upgrade: the table's rule before
// April 2026 is the old flat rate, and from April 2026 every contract without a business unit / segment gets the
// default (Rs 250), which is the old rate.
export function migrateTo7(db) {
  const r = { contractMonths: 0, rateTable: false, ownRates: [], followTable: 0 };
  db.contractMonths ||= [];
  r.contractMonths = db.contractMonths.length;
  db.settings ||= {};
  if (!db.settings.rateTable?.rows?.length) { db.settings.rateTable = rateTableV440(); r.rateTable = true; } // v4.4.1: the v4.4.0 table, so the upgrade changes no budget
  db.settings.rateMode ||= 'table';
  db.settings.timelineFrom ||= '2026-04';
  const flat = Number(db.settings.budgetPerHead) || BUDGET_PER_HEAD;
  for (const c of db.contracts || []) {
    for (const k of ['zone', 'segment', 'businessUnit', 'region']) c[k] ??= '';
    // the headcount every month before the timeline uses (history before April 2026 stays as it was)
    if (c.hcBeforeTimeline === undefined) c.hcBeforeTimeline = c.approvedPoHeadcount ?? null;
    if (c.rateOverride === undefined) {
      c.rateOverride = Number(c.ratePerHead) > 0 && Number(c.ratePerHead) !== flat;
      if (c.rateOverride) r.ownRates.push(`${c.code} ${c.ratePerHead}`);
      else { c.ratePerHead = null; r.followTable++; }
    }
  }
  return r;
}

function migrateTo2(db, { nextDocNo }) {
  const report = {};
  const ag = antigravity();

  db.customers ||= [];
  db.opManagers ||= [];
  db.requests ||= [];
  db.settings ||= {};
  db.settings.budgetPerHead ??= BUDGET_PER_HEAD;
  db.settings.companyAddress ??= '';
  db.settings.companyGstin ??= '';
  db.settings.categorySplit ??= null; // null = follow procurement value mix

  // ---- items: Antigravity formula rates, keep our SKU ids, add missing sizes ----
  const newItemId = nextNumericId(db.items, 'UNI-', 3);
  const byProduct = new Map();
  for (const it of db.items) byProduct.set(`${it.name}|${it.variant || ''}|${it.size}`, it);
  let ratesSet = 0, itemsAdded = 0;
  const rateOf = new Map(ag.catalog.map((c) => [c.id, c.rate]));
  for (const sku of ag.skus) {
    const p = AG_PRODUCTS[sku.itemId];
    if (!p) continue;
    const size = sku.size === 'STD' ? 'Free' : sku.size;
    let it = byProduct.get(`${p[1]}|${p[2]}|${size}`);
    if (!it) {
      const id = newItemId();
      it = { id, sku: id, category: p[0], name: p[1], variant: p[2], size, unitPrice: 0, reorderLevel: sku.reorderLevel || 5, reorderQty: 10, active: true, addedIn: 'v2' };
      db.items.push(it);
      byProduct.set(`${p[1]}|${p[2]}|${size}`, it);
      itemsAdded++;
    }
    it.agSku = sku.id;
    it.unitPrice = rateOf.get(sku.itemId) ?? sku.unitRate ?? it.unitPrice;
    it.rateSource = 'Formula Rate';
    ratesSet++;
  }
  for (const it of db.items) {
    const alias = RATE_ALIASES[`${it.name}|${it.variant || ''}`];
    if (alias && rateOf.has(alias)) {
      it.unitPrice = rateOf.get(alias);
      it.rateSource = 'Formula Rate';
    }
  }
  report.itemRates = ratesSet;
  report.itemsAdded = itemsAdded;

  // ---- customers & OP managers ----
  const custByCode = new Map(db.customers.map((c) => [c.code, c]));
  for (const c of ag.customers) if (!custByCode.has(c.code)) {
    const rec = { id: c.code, code: c.code, name: c.name, active: true };
    db.customers.push(rec);
    custByCode.set(c.code, rec);
  }
  for (const s of ag.sites) if (s.customerCode && !custByCode.has(s.customerCode)) {
    const rec = { id: s.customerCode, code: s.customerCode, name: s.customerName || s.customerCode, active: true };
    db.customers.push(rec);
    custByCode.set(s.customerCode, rec);
  }
  const omNames = new Set(db.opManagers.map((o) => o.name));
  const newOmId = nextNumericId(db.opManagers, 'OM', 3);
  for (const name of ag.opManagers) if (name && !omNames.has(name)) {
    db.opManagers.push({ id: newOmId(), name, active: true });
    omNames.add(name);
  }
  report.customers = db.customers.length;
  report.opManagers = db.opManagers.length;

  // ---- sites: match v1 sites to the Antigravity site master ----
  // 1) exact name / alias / customer-name match, 2) most words of the v1 name found in the master site
  // (name, aliases, customer, contracts) with at least one word in the site's own name or aliases.
  // Each Antigravity site is matched to at most one v1 site, best scores first.
  const agWords = ag.sites.map((a) => ({
    own: union([a.name, ...(a.aliases || [])]),
    all: union([a.name, ...(a.aliases || []), a.customerName, ...(a.contracts || []).map((c) => c.name)]),
  }));
  const pairs = [];
  for (const v of db.sites) {
    ag.sites.forEach((a, i) => {
      const names = [a.name, ...(a.aliases || [])];
      let sc = 0;
      if (names.some((n) => norm(n) === norm(v.name))) sc = 3;
      else if (norm(a.customerName) === norm(v.name)) sc = 2.5;
      else {
        const own = coverage(v.name, agWords[i].own);
        const all = coverage(v.name, agWords[i].all);
        if (own > 0 && all >= 0.66) sc = all + own * 0.5;
        // short master name fully inside the v1 name, e.g. GOODWOOD in "Goodwood Residency - Teynampet"
        const aName = [...tokens(a.name)];
        const vt = tokens(v.name);
        if (!sc && aName.length && aName.every((t) => vt.has(t)) && aName.join('').length >= 4) sc = 0.9;
      }
      if (sc > 0) pairs.push({ v, a, sc });
    });
  }
  pairs.sort((x, y) => y.sc - x.sc);
  const usedV = new Set(), usedA = new Set();
  const matched = new Map(); // ag site id -> v1 site
  for (const p of pairs) {
    if (usedV.has(p.v.id) || usedA.has(p.a.id)) continue;
    usedV.add(p.v.id);
    usedA.add(p.a.id);
    matched.set(p.a.id, p.v);
  }

  const newSiteId = nextNumericId(db.sites, 'S', 3);
  const applyAg = (site, a) => {
    site.agId = a.id;
    site.siteCode = a.siteCode;
    site.customerCode = a.customerCode;
    site.customerName = custByCode.get(a.customerCode)?.name || a.customerName;
    site.opManager = a.opManager && a.opManager !== 'Unassigned' ? a.opManager : site.opManager || '';
    const aliases = new Set([...(site.aliases || []), ...(a.aliases || [])]);
    if (norm(a.name) !== norm(site.name)) aliases.add(a.name);
    aliases.delete(site.name);
    site.aliases = [...aliases];
    const existing = new Map((site.contracts || []).map((c) => [c.code, c]));
    for (const c of a.contracts || []) {
      if (existing.has(c.code)) continue;
      existing.set(c.code, {
        code: c.code, name: c.name, opManager: c.opManager && c.opManager !== 'Unassigned' ? c.opManager : '',
        approvedPoHeadcount: c.approvedPoHeadcount ?? null, monthlyBudget: Number(c.monthlyBudget) || 0, budgetSource: c.budgetSource || 'Baseline Estimate', active: true,
      });
    }
    site.contracts = [...existing.values()];
  };

  let sitesMatched = 0, sitesAdded = 0;
  for (const a of ag.sites) {
    const v = matched.get(a.id);
    if (v) {
      applyAg(v, a);
      sitesMatched++;
    } else {
      const s = { id: newSiteId(), name: a.name, siteManager: '', city: '', contact: '', active: true, addedIn: 'v2' };
      applyAg(s, a);
      db.sites.push(s);
      sitesAdded++;
    }
  }
  // v1 sites with no match in the new master: kept. If nothing uses them they are set inactive (can be reactivated).
  let sitesRetired = 0, sitesKept = 0;
  for (const s of db.sites) {
    if (s.agId || s.addedIn === 'v2') continue;
    s.contracts ||= [];
    s.aliases ||= [];
    s.customerCode ||= '';
    s.opManager ||= '';
    if (s.name === 'Head Office') continue;
    if (siteIsUsed(db, s.id)) sitesKept++;
    else if (s.active !== false) {
      s.active = false;
      s.retiredBy = 'v2 migration (no match in site master)';
      sitesRetired++;
    }
  }
  report.sitesMatched = sitesMatched;
  report.sitesAdded = sitesAdded;
  report.v1SitesInactivated = sitesRetired;
  report.v1SitesKeptInUse = sitesKept;

  // ---- vendors ----
  const vByName = new Map(db.vendors.map((v) => [norm(v.name), v]));
  const newVendorId = nextNumericId(db.vendors, 'V', 2);
  for (const name of ag.vendors) if (!vByName.has(norm(name))) {
    const v = { id: newVendorId(), name, contact: '', phone: '', email: '', gst: '', active: true };
    db.vendors.push(v);
    vByName.set(norm(name), v);
  }

  // ---- movements: purchases get goods receipts, deliveries get hierarchy fields ----
  const siteById = new Map(db.sites.map((s) => [s.id, s]));
  let grns = 0;
  for (const m of db.movements) {
    if (m.type === 'Purchase') {
      m.receipts ||= [];
      if (m.status === 'Received' && !m.receipts.length) {
        const d = m.receivedOn || m.date;
        m.receipts.push({ grnNo: nextDocNo('GRN', d), date: d, lines: m.lines.map((l) => ({ itemId: l.itemId, qty: Number(l.qty) || 0 })), by: m.updatedBy || m.createdBy || 'migration' });
        grns++;
      }
    }
    if ((m.type === 'Delivery' || m.type === 'Return') && m.siteId) {
      const s = siteById.get(m.siteId);
      if (s) {
        m.customerCode ??= s.customerCode || '';
        m.opManager ??= s.opManager || '';
        if (m.contractCode === undefined && s.contracts?.length === 1) m.contractCode = s.contracts[0].code;
      }
    }
  }
  report.grnsCreated = grns;
  report.movementsKept = db.movements.length;
  db.meta.schema = 2;
  return report;
}
