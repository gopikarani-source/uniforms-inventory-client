// Migration checks.
//  1. v1 -> v3: builds a v1 database full of transactions with the v1.0 code in _backup_v1.0, upgrades it and checks
//     every movement and every stock figure is unchanged.
//  2. v2 -> v3: same with the v2.0 code in _backup_v2.0 (sample data on data/db-before-v3.json), and checks requests
//     keep their status and get "approval not required".
// Parts whose backup folder or data file is missing (for example in CI) are skipped, not failed.
//   node scripts/migration-test.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let fail = 0, ran = 0;
const check = (c, msg) => { console.log(c ? '  PASS' : '  FAIL', msg); if (!c) fail++; };
const { migrate, SCHEMA } = await import(pathToFileURL(path.join(root, 'server', 'migrate.js')));
const v3calc = await import(pathToFileURL(path.join(root, 'server', 'stock.js')));
const v3req = await import(pathToFileURL(path.join(root, 'server', 'requests.js')));
const fakeCtx = { nextDocNo: (t, d) => `${t}-${d}-${Math.random().toString(36).slice(2, 6)}`, nextId: (p) => p + Math.random() };
const stockDiffs = (before, db) => {
  const after = new Map(v3calc.computeStock(db).map((s) => [s.itemId, s]));
  let n = 0;
  for (const [id, s1] of before) {
    const s2 = after.get(id);
    if (!s2 || s2.onHand !== s1.onHand || s2.committed !== s1.committed || s2.onOrder !== s1.onOrder) n++;
  }
  return n;
};
const sameMovements = (snap, db) => snap.every((m) => {
  const n = db.movements.find((x) => x.id === m.id);
  return n && n.docNo === m.docNo && n.date === m.date && n.status === m.status && n.siteId === m.siteId && JSON.stringify(n.lines) === JSON.stringify(m.lines);
});

// ---------- 1. v1 -> v3 ----------
const v1dir = path.join(root, '_backup_v1.0', 'server');
const v1data = path.join(root, 'data', 'db-before-v2.json');
if (fs.existsSync(v1dir) && fs.existsSync(v1data)) {
  console.log('v1 -> v3');
  ran++;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'uinv-mig1-'));
  fs.copyFileSync(v1data, path.join(tmp, 'db.json'));
  process.env.DATA_DIR = tmp;
  const v1store = await import(pathToFileURL(path.join(v1dir, 'store.js')));
  const v1demo = await import(pathToFileURL(path.join(v1dir, 'demo.js')));
  const v1calc = await import(pathToFileURL(path.join(v1dir, 'stock.js')));
  const db1 = v1store.load();
  v1demo.loadDemo(db1, { name: 'Test' });
  const stock1 = new Map(v1calc.computeStock(db1).map((s) => [s.itemId, s]));
  const snap = JSON.parse(JSON.stringify(db1.movements));
  const db = JSON.parse(JSON.stringify(db1));
  const report = migrate(db, fakeCtx);
  check(db.meta.schema === SCHEMA && SCHEMA === 7, `schema bumped to ${SCHEMA}`);
  check(db.movements.length === snap.length && snap.length > 100, `all ${snap.length} v1 movements kept`);
  check(sameMovements(snap, db), 'ids, numbers, dates, statuses, sites and lines identical');
  const used = new Set(snap.map((m) => m.siteId).filter(Boolean));
  check([...used].every((id) => db.sites.find((s) => s.id === id)?.active !== false), 'every site used by a movement still exists and is active');
  const d = stockDiffs(stock1, db);
  check(d === 0, `on hand / committed / on order identical for all ${stock1.size} v1 SKUs (${d} differences)`);
  check(db.movements.filter((m) => m.type === 'Purchase' && m.status === 'Received').every((m) => m.receipts?.length), 'received v1 purchases now carry a GRN');
  check(db.users.every((u) => u.role === 'Admin' && u.opManagerId === null) && Array.isArray(db.mails) && db.settings.approvalDefault === 'Optional', 'v3 fields added (roles, mails, approval default)');
  console.log('  report', JSON.stringify(report).slice(0, 300));
  fs.rmSync(tmp, { recursive: true, force: true });
} else console.log('v1 -> v3 skipped (no _backup_v1.0 or data/db-before-v2.json)');

// ---------- 2. v2 -> v3 ----------
const v2dir = path.join(root, '_backup_v2.0', 'server');
const v2data = path.join(root, 'data', 'db-before-v3.json');
if (fs.existsSync(v2dir) && fs.existsSync(v2data)) {
  console.log('v2 -> v3');
  ran++;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'uinv-mig2-'));
  fs.copyFileSync(v2data, path.join(tmp, 'db.json'));
  process.env.DATA_DIR = tmp;
  const v2store = await import(pathToFileURL(path.join(v2dir, 'store.js')));
  const v2demo = await import(pathToFileURL(path.join(v2dir, 'demo.js')));
  const v2calc = await import(pathToFileURL(path.join(v2dir, 'stock.js')));
  const v2req = await import(pathToFileURL(path.join(v2dir, 'requests.js')));
  const db2 = v2store.load();
  check((db2.meta.schema || 1) === 2, 'source database is schema 2');
  v2demo.loadDemo(db2, { name: 'Test' });
  const stock2 = new Map(v2calc.computeStock(db2).map((s) => [s.itemId, s]));
  const snap = JSON.parse(JSON.stringify(db2.movements));
  const reqStatus = new Map(db2.requests.map((r) => [r.id, v2req.withFulfilment(db2, r).status]));
  const settingsBefore = JSON.stringify({ c: db2.settings.companyName, b: db2.settings.budgetPerHead, s: db2.settings.categorySplit });
  const db = JSON.parse(JSON.stringify(db2));
  const report = migrate(db, fakeCtx);
  check(db.meta.schema === 7 && report.from === 2 && !report.v2 && report.v3 && report.v4 && report.v44, 'schema 2 -> 3 -> 4 -> 5 -> 6 -> 7 (the v2 step is not run again)');
  check(db.movements.length === snap.length && snap.length > 100 && sameMovements(snap, db), `all ${snap.length} v2 movements kept unchanged`);
  const d = stockDiffs(stock2, db);
  check(d === 0, `stock identical for all ${stock2.size} SKUs (${d} differences)`);
  check(db.requests.length === reqStatus.size && reqStatus.size > 0 && db.requests.every((r) => r.approval?.state === 'NotRequired' && v3req.withFulfilment(db, r).status === reqStatus.get(r.id)), `${reqStatus.size} requests keep their status, approval not required`);
  check(JSON.stringify({ c: db.settings.companyName, b: db.settings.budgetPerHead, s: db.settings.categorySplit }) === settingsBefore, 'existing settings unchanged');
  check(db.customers.every((c) => c.approvalMode === 'Inherit') && db.items.every((i) => i.defaultVendorId === null) && db.opManagers.every((o) => o.email === ''), 'new master fields added with neutral defaults');
  check(db.settings.inventoryBudget.targetMonths === 2 && db.settings.mail.types.dispatch.mode === 'auto' && db.settings.pdf.dcSignatures.length === 3, 'new settings defaults added');
  const again = JSON.stringify(db);
  migrate(db, fakeCtx);
  check(JSON.stringify(db) === again, 'running the migration again changes nothing');
  fs.rmSync(tmp, { recursive: true, force: true });
} else console.log('v2 -> v3 skipped (no _backup_v2.0 or data/db-before-v3.json)');

// ---------- 3. fresh database ----------
console.log('fresh database');
{
  const fresh = { meta: { schema: 1, counters: {} }, settings: {}, users: [{ id: 'U001', role: 'Admin' }], items: [], sites: [], vendors: [], employees: [], movements: [], audit: [] };
  migrate(fresh, fakeCtx);
  check(fresh.meta.schema === 7 && Array.isArray(fresh.contractMonths) && fresh.settings.rateTable?.rows?.length && fresh.customers.length > 100 && fresh.mails && fresh.importBatches && fresh.documents && fresh.reminders && fresh.settings.roles.length === 5, 'a new database is built up to schema 7 (timeline and rate table)');
  const rp = (n) => new Set(fresh.settings.roles.find((r) => r.name === n)?.perms || []);
  check(fresh.settings.roles.map((r) => r.name).join('|') === 'Admin|Store Manager|Help Desk|Shift Incharge / Supervisor|HR Recruiter', 'five built-in roles in order');
  check(rp('Store Manager').has('stock.view') && !['Help Desk', 'Shift Incharge / Supervisor', 'HR Recruiter'].some((n) => rp(n).has('stock.view')), 'stock.view only for Store Manager (Admin has everything)');
}

// ---------- 4. v3.0.1 defaults: admins + auto-send, once ----------
console.log('v3.0.1 defaults');
{
  process.env.BOOTSTRAP_ADMIN_EMAILS = 'admin.che@upsfm.com, yoganandan.p@upsfm.com';
  const { applyDefaults301, defaultAdmins, MAIL_TYPES } = await import(pathToFileURL(path.join(root, 'server', 'migrate.js')));
  let n = 0;
  const nid = (p) => `${p}T${++n}`;
  const db = { meta: {}, settings: { mail: { types: Object.fromEntries(MAIL_TYPES.map((t) => [t, { mode: 'draft' }])) } }, users: [{ id: 'U001', email: 'YOGANANDAN.P@upsfm.com', role: 'Storekeeper' }] };
  const r = applyDefaults301(db, nid);
  check(r.adminsAdded.length === 1 && r.adminsAdded[0] === 'admin.che@upsfm.com' && db.users.length === 2, 'adds only the missing default admin (e-mail match ignores case)');
  check(db.users.find((u) => u.email === 'admin.che@upsfm.com')?.role === 'Admin' && defaultAdmins().length === 2, 'default admin has the Admin role (from BOOTSTRAP_ADMIN_EMAILS)');
  check(MAIL_TYPES.every((t) => db.settings.mail.types[t].mode === 'auto'), `all ${MAIL_TYPES.length} mail types set to Auto-send`);
  db.settings.mail.types.vendorPo.mode = 'draft';
  db.users = db.users.filter((u) => u.email !== 'admin.che@upsfm.com');
  check(applyDefaults301(db, nid) === null && db.settings.mail.types.vendorPo.mode === 'draft' && db.users.length === 1, 'runs once: later admin choices (Draft first, removed user) are kept');
}


// ---------- 5. v3 -> v4: roles, approvers, life cycle, catalogue ----------
console.log('v3 -> v4');
{
  ran++;
  const { migrateTo4 } = await import(pathToFileURL(path.join(root, 'server', 'migrate.js')));
  const base = fs.existsSync(path.join(root, 'data', 'db.json')) ? JSON.parse(fs.readFileSync(path.join(root, 'data', 'db.json'), 'utf8')) : null;
  const db = base && base.meta?.schema === 3 ? base : { meta: { schema: 3, counters: {} }, settings: { mail: { types: {} } }, users: [], items: [{ id: 'UNI-001', category: 'Shirts', name: 'Shirt', size: '40', unitPrice: 300 }], sites: [{ id: 'S001', name: 'Site', contracts: [] }], vendors: [], employees: [], customers: [], opManagers: [], movements: [], requests: [], mails: [], audit: [] };
  const counts = { items: db.items.length, sites: db.sites.length, users: db.users.length, movements: db.movements.length };
  db.users.push(
    { id: 'UX1', name: 'Om', email: 'om@x.com', role: 'Operations Manager', opManagerId: 'OM001', active: true },
    { id: 'UX2', name: 'Store', email: 'st@x.com', role: 'Storekeeper', active: true },
    { id: 'UX3', name: 'Req', email: 'rq@x.com', role: 'Requester', active: true },
  );
  const site = db.sites[0];
  const it = db.items[0];
  db.requests.push({ id: 'RX1', docNo: 'REQ-T-1', date: '2026-11-20', siteId: site.id, lines: [{ itemId: it.id, qty: 1 }], approval: { required: false, state: 'NotRequired' }, createdAt: '2026-11-20T05:00:00Z' });
  db.movements.push({ id: 'MX1', docNo: 'DEL-T-1', type: 'Delivery', date: '2026-11-21', status: 'Delivered', siteId: site.id, requestId: 'RX1', lines: [{ itemId: it.id, qty: 1, unitPrice: 1 }], createdBy: 'Store', createdAt: '2026-11-21T05:00:00Z' });
  const before = new Map(v3calc.computeStock(db).map((s) => [s.itemId, s]));
  const r = migrateTo4(db);
  const by = (id) => db.users.find((u) => u.id === id);
  check(by('UX1').role === 'Shift Incharge / Supervisor' && by('UX1').approver === true && by('UX1').opManagerId === 'OM001', 'Operations Manager -> Supervisor, keeps approving its OP manager\'s sites');
  check(by('UX2').role === 'Store Manager' && by('UX3').role === 'Shift Incharge / Supervisor' && !by('UX3').approver, 'Storekeeper -> Store Manager, Requester -> Supervisor (not an approver)');
  check(db.users.filter((u) => u.v3Role === undefined).every((u) => u.role === 'Admin' || !['Operations Manager', 'Storekeeper', 'Requester'].includes(u.role)), 'no v3 role names left');
  check(db.settings.roles.length === 5 && db.settings.dc.showAmount === true && db.settings.sla.ackDays === 3 && db.settings.categories.length >= 1 && Array.isArray(db.documents) && Array.isArray(db.reminders), 'roles, DC, SLA, catalogue, documents and reminders added');
  check(db.items.every((i) => i.uom && i.hsn !== undefined && i.gstRate !== undefined), 'every item has UOM, HSN and GST rate');
  check(db.requests.find((x) => x.id === 'RX1').accepted?.auto === true && db.requests.find((x) => x.id === 'RX1').kind === 'Replenishment', 'a request with a DC is marked accepted; kind Replenishment');
  check(stockDiffs(before, db) === 0, 'stock unchanged');
  check(db.items.length === counts.items && db.sites.length === counts.sites && db.movements.length === counts.movements + 1 && db.users.length === counts.users + 3, 'nothing removed');
  const again = JSON.stringify(db);
  migrateTo4(db);
  check(JSON.stringify(db) === again, 'running the v4 step again changes nothing');
  console.log('  report', JSON.stringify(r).slice(0, 300));
}

// ---------- 6. v4.0 -> v4.1: Store Manager, stock visibility ----------
console.log('v4.0 -> v4.1');
{
  ran++;
  const { migrateTo5, migrateTo4 } = await import(pathToFileURL(path.join(root, 'server', 'migrate.js')));
  // a v4.0 database: four roles, Help Desk with the stores permissions, a custom role that was given stock rights
  const db = { meta: { schema: 3, counters: {} }, settings: { mail: { types: {} } }, users: [{ id: 'U1', role: 'Admin', email: 'a@x.com', active: true }, { id: 'U2', role: 'Help Desk', email: 'h@x.com', active: true }], items: [], sites: [], vendors: [], employees: [], customers: [], opManagers: [], movements: [], requests: [], mails: [], audit: [] };
  migrateTo4(db);
  db.settings.roles = db.settings.roles.filter((r) => r.name !== 'Store Manager');
  db.settings.roles.find((r) => r.name === 'Help Desk').perms.push('stock.view', 'reorder.view', 'register.view', 'adjustments.create');
  db.settings.roles.push({ name: 'Auditor', builtIn: false, perms: ['stock.view', 'register.view', 'reports.view'], scope: 'all' });
  db.settings.reminders = { digest: true, digestRoles: ['Admin', 'Help Desk'] };
  db.meta.schema = 4;
  const r = migrateTo5(db);
  const role = (n) => db.settings.roles.find((x) => x.name === n);
  check(r.storeManagerAdded && db.settings.roles[1].name === 'Store Manager' && role('Store Manager').perms.includes('stock.view') && role('Store Manager').perms.includes('purchases.create'), 'Store Manager added after Admin with stock, PO and reorder rights');
  check(!role('Help Desk').perms.some((p) => ['stock.view', 'reorder.view', 'register.view', 'adjustments.create', 'stock.export'].includes(p)) && role('Help Desk').perms.includes('requests.process') && role('Help Desk').perms.includes('deliveries.create'), 'Help Desk keeps requests and DCs, loses every stock right');
  check(!role('Auditor').perms.includes('stock.view') && role('Auditor').perms.includes('reports.view'), 'stock rights removed from custom roles (an admin can grant them again)');
  check(db.settings.reminders.digestRoles.includes('Store Manager'), 'Store Manager gets the reminder digest');
  check(db.users.find((u) => u.id === 'U2').role === 'Help Desk', 'users keep their role');
  const again = JSON.stringify(db);
  const r2 = migrateTo5(db);
  check(!r2.storeManagerAdded && role('Store Manager') && db.settings.roles.filter((x) => x.name === 'Store Manager').length === 1, 'running the v4.1 step again adds nothing');
  console.log('  report', JSON.stringify(r));
}

console.log('v4.2 -> v4.3 (contracts master, Segment / BU / Region)');
{
  const { migrateTo6 } = await import(pathToFileURL(path.join(root, 'server', 'migrate.js')));
  const ct = await import(pathToFileURL(path.join(root, 'server', 'contracts.js')));
  const saved = path.join(root, 'data', 'backups', 'db-before-v4.3.0-2026-12-05.json');
  const live = fs.existsSync(saved) ? saved : path.join(root, 'data', 'db.json');
  const src = fs.existsSync(live) ? JSON.parse(fs.readFileSync(live, 'utf8')) : null;
  if (!src || (src.meta?.schema || 0) !== 5) console.log('  skipped: data/db.json is not a schema 5 database');
  else {
    ran++;
    const db = JSON.parse(JSON.stringify(src));
    const before = new Map();
    for (const s of db.sites) for (const c of s.contracts || []) before.set(s.id + '|' + c.code, { hc: Number(c.approvedPoHeadcount) || 0, om: c.opManager || '', budget: Number(c.monthlyBudget) || 0 });
    const codes = new Set([...before.keys()].map((k) => k.split('|')[1].toLowerCase()));
    const r = migrateTo6(db);
    check(db.contracts.length === codes.size, `one master contract per contract code (${db.contracts.length} of ${codes.size})`);
    ct.syncSiteContracts(db);
    let diff = 0, budgetDiff = 0;
    for (const s of db.sites) for (const c of s.contracts || []) {
      const b = before.get(s.id + '|' + c.code);
      if (!b) { diff++; continue; }
      if ((Number(c.approvedPoHeadcount) || 0) !== b.hc || (c.opManager || '') !== b.om) diff++;
      if (Math.abs((Number(c.monthlyBudget) || 0) - b.budget) > 0.01) budgetDiff++;
    }
    const after = db.sites.reduce((n, s) => n + (s.contracts || []).length, 0);
    check(after === before.size && diff === 0, `every site contract kept with its headcount and OP manager (${after} of ${before.size}, ${diff} differences)`);
    check(budgetDiff === 0, `monthly budgets unchanged (${budgetDiff} differences)`);
    check(db.contracts.every((c) => (c.ratePerHead === null ? c.rateOverride === false : c.ratePerHead > 0) && c.contractId === undefined && Array.isArray(c.siteIds) && c.siteIds.length), 'every contract follows the rate table (or keeps its own rate) and has its sites');
    check(db.customers.every((c) => c.segment === '' && c.region === '') && db.sites.every((s) => s.businessUnit === ''), 'Segment / BU / Region added blank (nothing guessed)');
    check(db.movements.length === src.movements.length && db.items.length === src.items.length, 'movements and items untouched');
    const again = JSON.stringify(db.contracts);
    migrateTo6(db);
    check(JSON.stringify(db.contracts) === again, 'running the v4.3 step again changes nothing');
    console.log('  report', JSON.stringify({ ...r, multiSite: r.multiSite?.length ?? r.multiSite }));
  }
}
console.log('v4.3 -> v4.4 (schema 6 -> 7: monthly headcount timeline, rate table)');
{
  const { migrateTo7 } = await import(pathToFileURL(path.join(root, 'server', 'migrate.js')));
  const bc = await import(pathToFileURL(path.join(root, 'server', 'budgetcalc.js')));
  const ct = await import(pathToFileURL(path.join(root, 'server', 'contracts.js')));
  const ctxOf = (d) => { const cu = new Map((d.customers || []).map((c) => [c.code, c])); const sb = new Map(d.sites.map((s) => [s.id, s])); return bc.budgetContext(d, (id) => ct.siteClass(d, sb.get(id), cu)); };
  const budgetsOf = (d, months) => { const cx = ctxOf(d); const m = {}; for (const s of d.sites) for (const e of s.contracts || []) for (const mo of months) m[`${s.id}|${e.code}|${mo}`] = bc.siteContractMonth(cx, s, e, mo).budget; return m; };
  const MONTHS = ['2026-02', '2026-03', '2026-04', '2026-10', '2026-12', '2027-03'];

  // path 1: the real schema 6 data (the copy kept before v4.4.0, else data/db.json)
  const saved = path.join(root, 'data', 'backups', 'db-before-v4.4.0-2026-12-05.json');
  const live = [saved, path.join(root, 'data', 'db.json')].find((f) => fs.existsSync(f) && JSON.parse(fs.readFileSync(f, 'utf8')).meta?.schema === 6);
  if (!live) console.log('  skipped (path 1): no schema 6 database');
  else {
    ran++;
    const src = JSON.parse(fs.readFileSync(live, 'utf8'));
    const db = JSON.parse(JSON.stringify(src));
    const before = {};
    for (const s of db.sites) for (const e of s.contracts || []) for (const mo of MONTHS) before[`${s.id}|${e.code}|${mo}`] = e.active === false ? 0 : Number(e.monthlyBudget) || 0;
    const r = migrateTo7(db);
    ct.syncSiteContracts(db);
    const after = budgetsOf(db, MONTHS);
    const diffs = Object.keys(before).filter((k) => Math.abs((after[k] || 0) - before[k]) > 0.01);
    check(diffs.length === 0, `real data: every site contract budget unchanged in ${MONTHS.join(', ')} (${diffs.length} differences${diffs.length ? `: ${diffs.slice(0, 3).join(', ')}` : ''})`);
    check(db.contracts.every((c) => c.hcBeforeTimeline === (src.contracts.find((x) => x.id === c.id).approvedPoHeadcount ?? null)), 'real data: the headcount before the timeline is kept on every contract');
    check(JSON.stringify(db.settings.rateTable) === JSON.stringify(bc.rateTableV440()) && db.settings.rateMode === 'table' && db.settings.timelineFrom === '2026-04', 'rate table (FY 2026-27), mode "table" and timeline from April 2026 added');
    check(db.movements.length === src.movements.length && JSON.stringify(db.items) === JSON.stringify(src.items) && JSON.stringify(db.requests) === JSON.stringify(src.requests), 'movements, items and requests untouched');
    console.log('  report', JSON.stringify({ ...r, ownRates: r.ownRates.length }));
  }

  // synthetic schema 6 databases: the other paths
  const base = () => ({
    meta: { schema: 6, counters: {} }, settings: { budgetPerHead: 250 }, customers: [{ code: 'C1', name: 'Cust', segment: '', businessUnit: '', region: '' }],
    sites: [{ id: 'S1', name: 'Site 1', customerCode: 'C1', contracts: [] }, { id: 'S2', name: 'Site 2', customerCode: 'C1', contracts: [] }],
    contracts: [
      { id: 'CT1', code: 'A/1', name: 'A', customerCode: 'C1', siteIds: ['S1'], approvedPoHeadcount: 10, ratePerHead: 250, monthlyBudget: 0, status: 'Active', active: true },
      { id: 'CT2', code: 'B/1', name: 'B', customerCode: 'C1', siteIds: ['S1'], approvedPoHeadcount: 4, ratePerHead: 300, monthlyBudget: 0, status: 'Active', active: true },
      { id: 'CT3', code: 'C/1', name: 'C', customerCode: 'C1', siteIds: ['S2'], approvedPoHeadcount: null, ratePerHead: 250, monthlyBudget: 15000, status: 'Active', active: true },
      { id: 'CT4', code: 'D/1', name: 'D', customerCode: 'C1', siteIds: ['S1', 'S2'], approvedPoHeadcount: 9, ratePerHead: 250, monthlyBudget: 0, status: 'Active', active: true, allocation: { S1: { hc: 6 }, S2: { hc: 3 } } },
    ],
    movements: [], items: [], requests: [],
  });
  const prep = (db) => { ct.syncSiteContracts(db); return db; };
  {
    ran++;
    const db = prep(base());
    // the v4.3 budget of each site contract (stored on the site, the same every month)
    const pre = {};
    for (const s of db.sites) for (const e of s.contracts || []) for (const mo of MONTHS) pre[`${s.id}|${e.code}|${mo}`] = Number(e.monthlyBudget) || 0;
    migrateTo7(db);
    ct.syncSiteContracts(db);
    const post = budgetsOf(db, MONTHS);
    check(JSON.stringify(pre) === JSON.stringify(post), 'synthetic: every month budget the same before and after (flat, own rate, baseline, multi-site)');
    const c = Object.fromEntries(db.contracts.map((x) => [x.id, x]));
    check(c.CT1.rateOverride === false && c.CT1.ratePerHead === null, 'path 2: rate equal to the flat Rs 250 -> follows the rate table');
    check(c.CT2.rateOverride === true && c.CT2.ratePerHead === 300 && post['S1|B/1|2026-10'] === 1200, 'path 3: own rate Rs 300 kept as an override (4 x 300 in Oct 2026)');
    check(post['S2|C/1|2026-03'] === 15000 && post['S2|C/1|2026-10'] === 15000, 'path 4: contract without headcount keeps its baseline budget every month');
    check(post['S1|D/1|2026-10'] === 1500 && post['S2|D/1|2026-10'] === 750, 'path 5: multi-site contract split by site headcount (6 and 3 of 9)');
    const again = JSON.stringify(db);
    migrateTo7(db);
    check(JSON.stringify(db) === again, 'path 6: running the v4.4 step again changes nothing');
  }
  {
    ran++;
    const db = prep(base());
    db.settings.rateTable = { rows: [{ id: 'X', field: 'all', value: '', rate: 260, from: '2000-01' }] };
    db.contractMonths = [{ id: 'CM1', contractId: 'CT1', month: '2026-05', hc: 12 }];
    db.settings.timelineFrom = '2026-05';
    migrateTo7(db);
    check(db.settings.rateTable.rows.length === 1 && db.settings.rateTable.rows[0].rate === 260 && db.settings.timelineFrom === '2026-05' && db.contractMonths.length === 1, 'path 7: a rate table, timeline start and timeline rows already there are kept');
  }
  {
    ran++;
    const db = prep(base());
    db.settings.budgetPerHead = 300; // a flat rate other than 250: contracts at 300 follow the table, the one at 250 keeps its rate
    migrateTo7(db);
    const c = Object.fromEntries(db.contracts.map((x) => [x.id, x]));
    check(c.CT2.rateOverride === false && c.CT1.rateOverride === true && c.CT1.ratePerHead === 250, 'path 8: own rate judged against the Settings flat rate, not a fixed 250');
  }
  {
    ran++;
    const { migrate: full, SCHEMA: S } = await import(pathToFileURL(path.join(root, 'server', 'migrate.js')));
    const db = prep(base());
    const rep = full(db, fakeCtx);
    check(S === 7 && db.meta.schema === 7 && rep.v44 && db.meta.migrations.at(-1).to === 7, 'path 9: migrate() from schema 6 runs only the v4.4 step and records it');
  }
}
console.log(`\n${ran} upgrade path(s) run, ${fail} failed`);
process.exit(fail ? 1 : 0);
