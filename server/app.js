// Uniforms Inventory API (Express). Used by the local Node server (server/index.js) and, unchanged, by the
// Azure Static Web Apps managed Functions (api/, through server/functions-adapter.js).
// Permissions are enforced here on every route (need / adminOnly, see auth.js and perms.js) and every list is cut to
// the user's site scope; the UI only hides what a role cannot use. Users without "amounts.view" never receive money
// fields (security.js redactAmounts).
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { config, publicConfig, ROOT, VERSION } from './config.js';
import { log } from './log.js';
import * as store from './store.js';
import * as calc from './stock.js';
import * as auth from './auth.js';
import { ROLE, need, adminOnly } from './auth.js';
import { PERMISSIONS, ADMIN_ONLY, ALL_PERMS, BUILT_IN_ROLES, ROLE_HELP, defaultRoles, rolesOf, roleNames, permsOf, permsOfRole } from './perms.js';
import { loadDemo, removeDemo } from './demo.js';
import { sendWorkbook } from './excel.js';
import { istParts, localDate, addDays } from './dates.js';
import { budgets, dashboard, categorySplit } from './analytics.js';
import { cleanRequest, validateRequest, withFulfilment, REQUEST_CHANNELS, REQUEST_KINDS, approvalRequired, isOpen, OPEN_FOR_STORE } from './requests.js';
import { importAntigravity, importStatus, removeAntigravity } from './importer.js';
import { contractMonthlyBudget, siteMonthlyBudget, MAIL_TYPES, sizeSort, DC_STATEMENT } from './migrate.js';
import * as mail from './mail.js';
import { pdfFor, pdfName, requestPdf, grnPdf } from './pdf.js';
import { reorderList, poSteps } from './rol.js';
import { inventoryBudget } from './invbudget.js';
import * as dataimport from './dataimport.js';
import { goLive } from './dataload.js';
import { track } from './bg.js';
import { securityHeaders, idempotency, redactAmounts, redactStock, isDate, isEmail, str } from './security.js';
import { requestLifecycle, movementLifecycle, note, slaOf, awaitingAck } from './lifecycle.js';
import * as reminders from './reminders.js';
import { docsOf, listDocuments, canSeeRef, auditFor, UPLOAD_TYPES, UPLOAD_MAX } from './documents.js';
import { employeesWithEntitlement, entitlementOf } from './employees.js';
import { orgSites, orgContracts, andSites, siteClass, classOptions, classGaps, cleanClass, CLASS_FIELDS, absorbSiteContracts, applySiteContracts, syncSiteContracts, contractOut, cleanContract, settleContract, CONTRACT_STATUSES } from './contracts.js';
import * as classify from './classify.js';
import * as billing from './billingimport.js';
import * as timelineio from './timelineio.js';
import { cleanRateTable, rateTableOf, budgetContext, contractTimeline, siteContractMonth, RATE_FIELDS, defaultRateTable } from './budgetcalc.js';
import { localMonth } from './dates.js';

// v4.3.0: site.contracts is kept in step with the Contracts master before every save
store.onBeforeSave((db) => absorbSiteContracts(db));

export const app = express();
app.set('trust proxy', true); // behind the App Service front end (HTTPS, client IP)
app.disable('x-powered-by');
app.use(securityHeaders);
app.use(express.json({ limit: '40mb' })); // v4.4.0: two billing workbooks (about 7 MB + 1 MB) in one upload

// errors thrown with .status become clean JSON answers
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const fail = (status, error, extra = {}) => Object.assign(new Error(error), { status, extra });

// request log (method, path, status, ms) without query strings
app.use((req, res, next) => {
  const t = Date.now();
  res.on('finish', () => {
    if (req.path.startsWith('/api/') && req.path !== '/api/badges') log.info('request', { m: req.method, p: req.path, s: res.statusCode, ms: Date.now() - t, u: req.user?.id });
  });
  next();
});

// ---------- public ----------
const health = (req, res) => {
  const s = store.storageStatus();
  res.json({ ok: !s.conflict, version: VERSION, schema: store.get().meta.schema, storage: s.driver, lastSavedAt: s.lastSavedAt, pendingWrite: s.pending, conflict: !!s.conflict, time: new Date().toISOString() });
};
app.get('/healthz', health);
app.get('/api/health', health);
app.get('/api/auth/config', (req, res) => {
  const db = store.get();
  res.json({
    authMode: config.authMode,
    version: VERSION,
    companyName: db?.settings?.companyName || 'Uniforms Inventory',
    roles: config.authMode === 'local' ? roleNames(db) : [],
  });
});

// v4.2.0: what each role may use, for the "Check role rights" panel on the sign-in page. Public on purpose: it is the
// live permission matrix (role names, scope, description, permission keys), with no user, site or business data.
app.get('/api/auth/role-rights', (req, res) => {
  const db = store.get();
  res.json({
    permissions: PERMISSIONS.map(([group, key, label]) => ({ group, key, label, adminOnly: ADMIN_ONLY.includes(key) })),
    roles: rolesOf(db).map((r) => ({ name: r.name, builtIn: !!r.builtIn, scope: r.name === ROLE.ADMIN ? 'all' : r.scope || 'assigned', help: r.help || '', perms: [...permsOfRole(db, r.name)] })),
  });
});

app.post('/api/auth/login', (req, res) => {
  if (config.authMode !== 'local') return res.status(400).json({ error: 'This app uses Microsoft sign-in.' });
  const r = auth.login(req.body?.email, req.body?.password, req.ip, req.body?.role);
  if (r?.blocked) return res.status(429).json({ error: `Too many failed sign-in attempts. Try again in ${r.blocked} minute${r.blocked > 1 ? 's' : ''}.`, code: 'RATE_LIMITED' });
  if (!r) return res.status(401).json({ error: 'Incorrect username or password.' });
  res.json({ token: r.token, viewAs: r.viewAs || null, roleIgnored: !!r.roleIgnored, user: { ...auth.publicUser(store.get(), r.user, r.viewAs), mustChangePassword: !!r.user.mustChangePassword } });
});

// Scheduled jobs (daily backup + 08:00 IST reorder check). Called by the GitHub Actions schedule in the cloud,
// protected by the JOB_KEY secret; the local server runs the same job from a timer.
app.post('/api/jobs/daily', wrap(async (req, res) => {
  const key = process.env.JOB_KEY || '';
  if (key.length < 16 || req.headers['x-job-key'] !== key) return res.status(401).json({ error: 'Not allowed.' });
  res.json(await dailyJob({ force: req.query.force === '1' }));
}));

app.use('/api', auth.authenticate, idempotency, redactAmounts, redactStock);
// v4.1: inventory routes need stock.view as well as their own permission (an admin could give a role register.view alone)
const stockOnly = need('stock.view');
// v4.3.0: Segment / Business unit / Region / customer / site / contract filter of list and report pages (GET only):
// req.org = ids of the matching sites (null = no filter), req.orgContracts = contract codes. Applied on top of the
// user's own site scope; it never widens what a user may see.
app.use('/api', (req, res, next) => {
  if (req.method === 'GET') {
    const db = store.get();
    req.org = orgSites(db, req.query);
    req.orgContracts = orgContracts(req.query);
  }
  next();
});
/** sites a list may show: the user's scope narrowed by the page filter (null = all) */
const viewSites = (req) => andSites(req.sites, req.org || null);

// ---------- me ----------
app.get('/api/auth/me', (req, res) => {
  const db = store.get();
  const me = { ...auth.publicUser(db, req.user, req.viewAs), authMode: config.authMode, mustChangePassword: !!req.user.mustChangePassword };
  // v4.3.0: previewing one user: their permissions and scope
  if (req.previewUser) Object.assign(me, { viewAs: req.previewUser.role, viewAsUser: { id: req.previewUser.id, name: req.previewUser.name, email: req.previewUser.email }, perms: [...req.perms].sort(), scope: 'assigned' === (rolesOf(db).find((r) => r.name === req.previewUser.role)?.scope || 'assigned') ? 'assigned' : 'all', siteIds: req.previewUser.siteIds || [], customerCodes: req.previewUser.customerCodes || [] });
  res.json(me);
});
app.post('/api/auth/logout', (req, res) => {
  if (req.token) auth.logout(req.token);
  res.json({ ok: true, redirect: config.authMode !== 'local' ? '/.auth/logout?post_logout_redirect_uri=/' : null });
});
const PASSWORD_MIN = 8;
app.post('/api/auth/password', (req, res) => {
  if (config.authMode !== 'local') return res.status(400).json({ error: 'Passwords are managed by Microsoft sign-in.' });
  const { current, next } = req.body || {};
  if (!store.verifyPassword(String(current || ''), req.user.password)) return res.status(400).json({ error: 'Current password is incorrect.' });
  if (!next || String(next).length < PASSWORD_MIN) return res.status(400).json({ error: `New password must be at least ${PASSWORD_MIN} characters.` });
  if (String(next) === String(current)) return res.status(400).json({ error: 'The new password must be different.' });
  req.user.password = store.hashPassword(String(next));
  delete req.user.mustChangePassword;
  // other sessions of this user end; this one stays
  auth.dropSessionsOf(req.user.id, req.token);
  store.audit(req.user, 'update', 'user', req.user.id, 'Changed password');
  store.save();
  res.json({ ok: true });
});

// ---------- roles and permission matrix (Admin) ----------
app.get('/api/roles', need('users.manage'), (req, res) => {
  const db = store.get();
  const counts = {};
  for (const u of db.users) counts[u.role] = (counts[u.role] || 0) + 1;
  res.json({
    permissions: PERMISSIONS.map(([group, key, label]) => ({ group, key, label, adminOnly: ADMIN_ONLY.includes(key) })),
    roles: rolesOf(db).map((r) => ({ ...r, perms: r.name === ROLE.ADMIN ? ALL_PERMS : r.perms, users: counts[r.name] || 0 })),
  });
});
function cleanRole(db, b, existing) {
  const name = str(b.name ?? existing?.name, 60);
  if (!name) return { error: 'Role name is required.' };
  if (!existing && rolesOf(db).some((r) => r.name.toLowerCase() === name.toLowerCase())) return { error: 'A role with this name already exists.' };
  const perms = (Array.isArray(b.perms) ? b.perms : existing?.perms || []).filter((p) => ALL_PERMS.includes(p) && !ADMIN_ONLY.includes(p));
  const scope = ['all', 'assigned'].includes(b.scope) ? b.scope : existing?.scope || 'assigned';
  return { role: { name, builtIn: !!existing?.builtIn, scope, help: str(b.help ?? existing?.help ?? '', 400), perms: [...new Set(perms)] } };
}
app.put('/api/roles', adminOnly, (req, res) => {
  const db = store.get();
  const list = Array.isArray(req.body?.roles) ? req.body.roles : null;
  if (!list) return res.status(400).json({ error: 'Send the roles.' });
  const out = [];
  for (const cur of rolesOf(db)) {
    if (cur.name === ROLE.ADMIN) { out.push({ ...cur, perms: ['*'], scope: 'all' }); continue; }
    const b = list.find((x) => x.name === cur.name);
    if (!b) { out.push(cur); continue; }
    const { role, error } = cleanRole(db, { ...b, name: cur.name }, cur);
    if (error) return res.status(400).json({ error });
    out.push(role);
  }
  const before = JSON.stringify(rolesOf(db).map((r) => [r.name, r.scope, r.perms]));
  db.settings.roles = out;
  const changed = out.filter((r) => JSON.stringify([r.name, r.scope, r.perms]) !== JSON.stringify(JSON.parse(before).find((x) => x[0] === r.name))).map((r) => r.name);
  store.audit(req.user, 'update', 'roles', '-', changed.length ? `Permission matrix changed: ${changed.join(', ')}` : 'Permission matrix saved (no change)');
  store.save();
  res.json({ roles: out });
});
app.post('/api/roles', adminOnly, (req, res) => {
  const db = store.get();
  const base = rolesOf(db).find((r) => r.name === req.body?.copyFrom);
  const { role, error } = cleanRole(db, { perms: base?.perms === undefined || base.name === ROLE.ADMIN ? [] : base.perms, scope: base?.scope, ...req.body });
  if (error) return res.status(400).json({ error });
  db.settings.roles = [...rolesOf(db), role];
  store.audit(req.user, 'create', 'roles', role.name, `New role ${role.name}${base ? ` (copy of ${base.name})` : ''}`);
  store.save();
  res.json(role);
});
app.delete('/api/roles/:name', adminOnly, (req, res) => {
  const db = store.get();
  const r = rolesOf(db).find((x) => x.name === req.params.name);
  if (!r) return res.status(404).json({ error: 'Role not found.' });
  if (r.builtIn) return res.status(400).json({ error: 'Built-in roles cannot be deleted. Change their permissions instead.' });
  if (db.users.some((u) => u.role === r.name)) return res.status(400).json({ error: 'Move the users of this role to another role first.' });
  db.settings.roles = rolesOf(db).filter((x) => x.name !== r.name);
  store.audit(req.user, 'delete', 'roles', r.name, `Deleted role ${r.name}`);
  store.save();
  res.json({ deleted: true });
});
app.post('/api/roles/reset', adminOnly, (req, res) => {
  const db = store.get();
  const custom = rolesOf(db).filter((r) => !r.builtIn);
  db.settings.roles = [...defaultRoles(), ...custom];
  store.audit(req.user, 'update', 'roles', '-', 'Built-in roles reset to the v4 defaults');
  store.save();
  res.json({ roles: db.settings.roles });
});

// ---------- users (Admin) ----------
const validEmail = isEmail;
function checkUser(db, body, existing) {
  const email = String(body.email ?? existing?.email ?? '').trim();
  if (!String(body.name ?? existing?.name ?? '').trim()) return 'Name is required.';
  if (!email) return 'E-mail (or username) is required.';
  if (config.authMode !== 'local' && !validEmail(email)) return 'With Microsoft sign-in the user must have their work e-mail address.';
  if (db.users.some((u) => u.id !== existing?.id && String(u.email).toLowerCase() === email.toLowerCase())) return 'A user with this e-mail already exists.';
  const role = body.role ?? existing?.role;
  if (!roleNames(db).includes(role)) return `Role must be one of: ${roleNames(db).join(', ')}.`;
  const omId = body.opManagerId !== undefined ? body.opManagerId : existing?.opManagerId;
  if (omId && !db.opManagers.some((o) => o.id === omId)) return 'The linked OP manager does not exist.';
  if (body.siteIds !== undefined && (!Array.isArray(body.siteIds) || body.siteIds.some((id) => !db.sites.some((s) => s.id === id)))) return 'One of the chosen sites does not exist.';
  if (body.customerCodes !== undefined && (!Array.isArray(body.customerCodes) || body.customerCodes.some((c) => !db.customers.some((x) => x.code === c)))) return 'One of the chosen customers does not exist.';
  for (const k of ['segments', 'businessUnits', 'regions']) if (body[k] !== undefined && (!Array.isArray(body[k]) || body[k].some((v) => typeof v !== 'string'))) return `${k} must be a list.`;
  return null;
}
const scopeFields = (b, u = {}) => ({
  opManagerId: b.opManagerId !== undefined ? b.opManagerId || null : u.opManagerId || null,
  siteIds: b.siteIds !== undefined ? [...new Set(b.siteIds)] : u.siteIds || [],
  customerCodes: b.customerCodes !== undefined ? [...new Set(b.customerCodes)] : u.customerCodes || [],
  segments: b.segments !== undefined ? [...new Set(b.segments.map((x) => str(x, 60)).filter(Boolean))] : u.segments || [],
  businessUnits: b.businessUnits !== undefined ? [...new Set(b.businessUnits.map((x) => str(x, 60)).filter(Boolean))] : u.businessUnits || [],
  regions: b.regions !== undefined ? [...new Set(b.regions.map((x) => str(x, 60)).filter(Boolean))] : u.regions || [],
  approver: b.approver !== undefined ? !!b.approver : !!u.approver,
  phone: b.phone !== undefined ? str(b.phone, 30) : u.phone || '',
});
app.get('/api/users', adminOnly, (req, res) => {
  const db = store.get();
  // v4.3.0: how many sites each user's access scope covers (the list shows "12 sites" or "No sites assigned")
  res.json(db.users.map((u) => {
    const p = auth.publicUser(db, u);
    const scope = auth.scopeSummary(db, u);
    return { ...p, scopeSites: scope.count, scopeAll: scope.all };
  }));
});
// v4.3.0: the sites a user's access scope covers, and why (site, customer, OP manager, segment / BU / region)
app.get('/api/users/:id/scope', adminOnly, (req, res) => {
  const db = store.get();
  const u = db.users.find((x) => x.id === req.params.id);
  if (!u) return res.status(404).json({ error: 'Not found' });
  res.json(auth.scopeSummary(db, u, { list: true }));
});
app.post('/api/users/scope-preview', adminOnly, (req, res) => {
  const db = store.get();
  const b = req.body || {};
  const err = checkUser(db, { ...b, name: 'x', email: 'preview@example.com', role: b.role || ROLE.SUPERVISOR });
  if (err && !/e-mail|exists/.test(err)) return res.status(400).json({ error: err });
  res.json(auth.scopeSummary(db, { id: '_preview', role: b.role || ROLE.SUPERVISOR, ...scopeFields(b) }, { list: true }));
});
app.post('/api/users', adminOnly, (req, res) => {
  const db = store.get();
  const b = req.body || {};
  const err = checkUser(db, b);
  if (err) return res.status(400).json({ error: err });
  if (b.password && String(b.password).length < PASSWORD_MIN) return res.status(400).json({ error: `Password must be at least ${PASSWORD_MIN} characters.` });
  const u = { id: store.nextId('U'), name: str(b.name, 100), email: str(b.email, 200), role: b.role, ...scopeFields(b), password: b.password ? store.hashPassword(String(b.password)) : '', active: true, createdAt: new Date().toISOString(), createdBy: req.user.name };
  db.users.push(u);
  store.audit(req.user, 'create', 'user', u.id, `${u.name} (${u.role}; ${u.siteIds.length} sites, ${u.customerCodes.length} customers${u.approver ? ', approver' : ''})`);
  store.save();
  res.json(auth.publicUser(db, u));
});
app.put('/api/users/:id', adminOnly, (req, res) => {
  const db = store.get();
  const u = db.users.find((x) => x.id === req.params.id);
  if (!u) return res.status(404).json({ error: 'Not found' });
  const b = req.body || {};
  if (u.id === req.user.id && (b.active === false || (b.role && b.role !== u.role))) return res.status(400).json({ error: 'You cannot deactivate yourself or change your own role.' });
  const err = checkUser(db, b, u);
  if (err) return res.status(400).json({ error: err });
  if (b.password && String(b.password).length < PASSWORD_MIN) return res.status(400).json({ error: `Password must be at least ${PASSWORD_MIN} characters.` });
  const before = `${u.role}, ${(u.siteIds || []).length} sites, ${(u.customerCodes || []).length} customers${u.approver ? ', approver' : ''}${u.active === false ? ', disabled' : ''}`;
  const roleChanged = b.role && b.role !== u.role;
  for (const k of ['name', 'email', 'role']) if (b[k] !== undefined) u[k] = str(b[k], 200);
  Object.assign(u, scopeFields(b, u));
  if (typeof b.active === 'boolean') u.active = b.active;
  if (b.password) u.password = store.hashPassword(String(b.password));
  if (u.active === false || roleChanged || b.password) auth.dropSessionsOf(u.id);
  const after = `${u.role}, ${u.siteIds.length} sites, ${u.customerCodes.length} customers${u.approver ? ', approver' : ''}${u.active === false ? ', disabled' : ''}`;
  store.audit(req.user, 'update', 'user', u.id, `${u.name}: ${before === after ? 'details edited' : `${before} -> ${after}`}`);
  store.save();
  res.json(auth.publicUser(db, u));
});

// ---------- master data ----------
// read: items, customers and OP managers for everyone signed in (prices are redacted without amounts.view);
// sites and employees cut to the user's site scope; vendors for purchasing / master roles.
// write: per collection permission (items.edit, sites.edit, vendors.edit, employees.edit).
const MASTERS = {
  items: { prefix: 'UNI-', required: ['category', 'name', 'size'], write: 'items.edit', label: (x) => `${x.name} ${x.variant || ''} ${x.size}` },
  sites: { prefix: 'S', required: ['name'], write: 'sites.edit', label: (x) => x.name },
  vendors: { prefix: 'V', required: ['name'], write: 'vendors.edit', label: (x) => x.name },
  employees: { prefix: 'E', required: ['name', 'siteId'], write: 'employees.edit', label: (x) => x.name },
  customers: { prefix: 'C', required: ['name'], write: 'sites.edit', label: (x) => x.name },
  opManagers: { prefix: 'OM', required: ['name'], write: 'sites.edit', label: (x) => x.name },
};
const COLL = 'items|sites|vendors|employees|customers|opManagers';
const writeGuard = (req, res, next) => (req.can(MASTERS[req.params.collection].write) ? next() : res.status(403).json({ error: 'You do not have permission to change this master.', code: 'FORBIDDEN' }));
const inScope = (req, siteId) => !req.sites || req.sites.has(siteId);

function isReferenced(db, collection, id) {
  if (collection === 'items') return db.movements.some((m) => m.lines.some((l) => l.itemId === id)) || db.requests.some((r) => r.lines.some((l) => l.itemId === id));
  if (collection === 'employees') return db.movements.some((m) => m.lines.some((l) => l.employeeId === id)) || db.requests.some((r) => r.lines.some((l) => l.employeeId === id));
  if (collection === 'sites') return db.employees.some((e) => e.siteId === id) || db.movements.some((m) => m.siteId === id) || db.requests.some((r) => r.siteId === id);
  if (collection === 'vendors') return db.movements.some((m) => m.vendorId === id) || db.items.some((i) => i.defaultVendorId === id);
  if (collection === 'customers') {
    const c = db.customers.find((x) => x.id === id);
    return db.sites.some((s) => s.customerCode === c?.code);
  }
  if (collection === 'opManagers') {
    const o = db.opManagers.find((x) => x.id === id);
    return db.sites.some((s) => s.opManager === o?.name || (s.contracts || []).some((c) => c.opManager === o?.name)) || db.movements.some((m) => m.opManager === o?.name) || db.users.some((u) => u.opManagerId === id);
  }
  if (collection === 'users') return db.requests.some((r) => r.createdByUserId === id);
  if (collection === 'contracts') {
    const k = (db.contracts || []).find((x) => x.id === id);
    return !!k && (db.movements.some((m) => m.contractCode === k.code) || db.requests.some((r) => r.contractCode === k.code));
  }
  return false;
}

// Sites carry their contracts. Budget = approved PO headcount x 250 when a headcount is given.
function normaliseSite(db, rec) {
  const perHead = Number(db.settings.budgetPerHead) || 250;
  rec.aliases = Array.isArray(rec.aliases) ? rec.aliases.map((a) => String(a).trim()).filter(Boolean) : String(rec.aliases || '').split(',').map((a) => a.trim()).filter(Boolean);
  rec.contracts = (rec.contracts || []).filter((c) => c && (c.code || c.name)).map((c, i) => {
    const hc = c.approvedPoHeadcount === '' || c.approvedPoHeadcount === null || c.approvedPoHeadcount === undefined ? null : Number(c.approvedPoHeadcount) || 0;
    const out = { code: String(c.code || `${rec.siteCode || rec.id}-C${i + 1}`).trim(), name: String(c.name || c.code).trim(), opManager: c.opManager || '', approvedPoHeadcount: hc, active: c.active !== false };
    out.budgetSource = hc > 0 ? `Approved PO HC x ${perHead}` : 'Baseline Estimate';
    out.monthlyBudget = hc > 0 ? hc * perHead : Number(c.monthlyBudget) || 0;
    return out;
  });
  const cust = db.customers.find((c) => c.code === rec.customerCode);
  rec.customerName = cust?.name || rec.customerName || '';
  if (rec.gstin !== undefined) rec.gstin = String(rec.gstin || '').trim().toUpperCase();
  return rec;
}
// v4.4.0: one budget context per request (cached for a second: lists call siteOut for every site)
let siteCtxCache = null;
function siteCtx(db, custByCode) {
  if (siteCtxCache && siteCtxCache.db === db && Date.now() - siteCtxCache.at < 1000 && siteCtxCache.n === (db.contractMonths || []).length) return siteCtxCache.ctx;
  const cust = custByCode || new Map(db.customers.map((c) => [c.code, c]));
  const siteById = new Map(db.sites.map((x) => [x.id, x]));
  const ctx = budgetContext(db, (id) => siteClass(db, siteById.get(id), cust));
  siteCtxCache = { db, at: Date.now(), n: (db.contractMonths || []).length, ctx };
  return ctx;
}
const siteOut = (db, s, custByCode) => {
  const k = siteClass(db, s, custByCode);
  const month = localMonth();
  const ctx = siteCtx(db, custByCode);
  const monthlyBudget = (s.contracts || []).reduce((a, e) => a + siteContractMonth(ctx, s, e, month).budget, 0);
  return { ...s, monthlyBudget, effSegment: k.segment, effBusinessUnit: k.businessUnit, effRegion: k.region, classInherited: k.inherited };
};
const validateSiteContracts = (contracts = []) => {
  const seen = new Set();
  for (const c of contracts) {
    if (!c || (!c.code && !c.name)) continue;
    const code = String(c.code || '').trim().toLowerCase();
    if (!code) continue;
    if (seen.has(code)) return `Duplicate contract code "${c.code}" on this site.`;
    seen.add(code);
  }
  return null;
};
const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/;
function validateMaster(db, collection, body, existing, req) {
  const v = { ...(existing || {}), ...body };
  if ((collection === 'opManagers' || collection === 'vendors') && body.email && !validEmail(body.email)) return 'Not a valid e-mail.';
  if (collection === 'customers' && body.approvalMode && !['Inherit', 'Mandatory', 'Optional'].includes(body.approvalMode)) return 'Approval must be Inherit, Mandatory or Optional.';
  if (collection === 'customers' || collection === 'sites') for (const [k, l] of CLASS_FIELDS) if (body[k] !== undefined && String(body[k] ?? '').length > 60) return `${l} is at most 60 characters.`;
  if (collection === 'sites') {
    const cerr = validateSiteContracts(body.contracts);
    if (cerr) return cerr;
    if (body.gstin && !GSTIN_RE.test(String(body.gstin).trim().toUpperCase())) return 'Site GSTIN is not in the 15-character GSTIN format.';
  }
  if (collection === 'vendors' && body.gst && !GSTIN_RE.test(String(body.gst).trim().toUpperCase())) return 'Vendor GSTIN is not in the 15-character GSTIN format.';
  if (collection === 'items') {
    for (const k of ['unitPrice', 'reorderLevel', 'reorderQty', 'gstRate']) if (body[k] !== undefined && body[k] !== '' && !(Number(body[k]) >= 0)) return `${k} must be a number, 0 or more.`;
    if (body.gstRate !== undefined && body.gstRate !== '' && ![0, 0.25, 3, 5, 12, 18, 28, 40].includes(Number(body.gstRate))) return 'GST rate must be one of 0, 0.25, 3, 5, 12, 18, 28 or 40%.';
    if (body.hsn && !/^\d{4,8}$/.test(String(body.hsn))) return 'HSN code is 4 to 8 digits.';
  }
  if (collection === 'employees') {
    if (!db.sites.some((s) => s.id === v.siteId)) return 'Choose a valid site.';
    if (!inScope(req, v.siteId)) return 'You can only add employees to your own sites.';
    if (body.joiningDate && !isDate(body.joiningDate)) return 'Joining date is not a valid date.';
    if (body.status && !['Joining', 'Active', 'Exited'].includes(body.status)) return 'Status must be Joining, Active or Exited.';
    if (body.employeeId && db.employees.some((e) => e.id !== existing?.id && e.employeeId && String(e.employeeId).toLowerCase() === String(body.employeeId).trim().toLowerCase())) return 'Another employee already has this employee ID.';
  }
  return null;
}
// what changed, for the audit log ("unitPrice 300 -> 336")
function diffText(before, after, keys) {
  const out = [];
  for (const k of keys) {
    const a = JSON.stringify(before?.[k] ?? ''), b = JSON.stringify(after?.[k] ?? '');
    if (a !== b) out.push(`${k} ${a.length > 40 ? '...' : a} -> ${b.length > 40 ? '...' : b}`);
  }
  return out.join('; ');
}

app.get(`/api/:collection(${COLL})`, (req, res) => {
  const db = store.get();
  const { collection } = req.params;
  let list = db[collection] || [];
  if (collection === 'vendors' && !req.can('vendors.view', 'purchases.view', 'items.edit', 'vendors.edit')) return res.json([]);
  if (collection === 'employees') {
    if (!req.can('employees.view', 'deliveries.create', 'requests.create', 'returns.create')) return res.json([]);
    list = list.filter((e) => inScope(req, e.siteId));
  }
  if (collection === 'sites') {
    list = list.filter((s) => inScope(req, s.id));
    if (!req.can('sites.view', 'sites.edit', 'budgets.view')) list = list.map(({ contracts = [], ...s }) => ({ ...s, contracts: contracts.map(({ code, name, opManager, active }) => ({ code, name, opManager, active })) }));
    const custByCode = new Map(db.customers.map((c) => [c.code, c]));
    return res.json(list.map((s) => siteOut(db, s, custByCode)));
  }
  res.json(list);
});

app.post(`/api/:collection(${COLL})`, writeGuard, (req, res) => {
  const db = store.get();
  const { collection } = req.params;
  const cfg = MASTERS[collection];
  const body = { ...(req.body || {}) };
  delete body.id;
  for (const f of cfg.required) if (body[f] === undefined || body[f] === '') return res.status(400).json({ error: `${f} is required.` });
  const verr = validateMaster(db, collection, body, null, req);
  if (verr) return res.status(400).json({ error: verr });
  if (collection === 'items' && !req.can('items.price')) delete body.unitPrice;
  let id;
  if (collection === 'items') {
    if (db.items.some((i) => i.name === body.name && (i.variant || '') === (body.variant || '') && i.size === body.size)) return res.status(400).json({ error: 'This item and size already exists.' });
    id = nextItemId(db);
  } else if (collection === 'customers') {
    const code = String(body.code || '').trim() || store.nextId('CUST');
    if (db.customers.some((c) => c.code === code)) return res.status(400).json({ error: 'A customer with this code already exists.' });
    id = code;
    body.code = code;
    body.approvalMode ||= 'Inherit';
  } else if (collection === 'opManagers') {
    if (db.opManagers.some((o) => o.name.toLowerCase() === String(body.name).trim().toLowerCase())) return res.status(400).json({ error: 'This OP manager already exists.' });
    id = store.nextId('OM');
  } else id = store.nextId(cfg.prefix);
  let rec = { ...body, id, active: body.active !== false };
  if (collection === 'items') {
    const cat = (db.settings.categories || []).find((c) => c.name === rec.category) || {};
    Object.assign(rec, { sku: id, defaultVendorId: rec.defaultVendorId || null, unitPrice: Number(rec.unitPrice) || 0, uom: rec.uom || cat.uom || 'Pcs', hsn: rec.hsn ?? cat.hsn ?? '', gstRate: rec.gstRate === undefined || rec.gstRate === '' ? cat.gstRate ?? 5 : Number(rec.gstRate), reorderLevel: Number(rec.reorderLevel) || 0, reorderQty: Number(rec.reorderQty) || 0, createdAt: new Date().toISOString(), createdBy: req.user.name });
    ensureCategory(db, rec.category, rec);
  }
  if (collection === 'employees') Object.assign(rec, { status: rec.status || (rec.joiningDate && rec.joiningDate > localDate() ? 'Joining' : 'Active'), sizes: rec.sizes || {}, createdAt: new Date().toISOString(), createdBy: req.user.name });
  if (collection === 'sites' || collection === 'customers') Object.assign(rec, cleanClass(rec));
  if (collection === 'sites') rec = normaliseSite(db, rec);
  db[collection].push(rec);
  if (collection === 'sites' && Array.isArray(body.contracts) && body.contracts.length) applySiteContracts(db, rec, rec.contracts);
  store.audit(req.user, 'create', collection, id, cfg.label(rec));
  store.save();
  res.json(collection === 'sites' ? siteOut(db, rec) : rec);
});

// item ids from a server counter seeded with the highest existing number, so concurrent creates never clash
function nextItemId(db) {
  const c = db.meta.counters;
  const max = Math.max(0, ...db.items.map((i) => Number(String(i.id).replace(/\D/g, '')) || 0));
  c['UNI-'] = Math.max(c['UNI-'] || 0, max) + 1;
  return `UNI-${String(c['UNI-']).padStart(3, '0')}`;
}
// a new category typed on an item becomes a configured category (with its own size set when sizes are given)
function ensureCategory(db, name, sample = {}, sizes = []) {
  if (!name) return;
  db.settings.categories ||= [];
  db.settings.sizeSets ||= [];
  if (!db.settings.categories.some((c) => c.name === name)) {
    const setName = sizes.length ? `${name} sizes` : 'One size';
    if (sizes.length && !db.settings.sizeSets.some((s) => s.name === setName)) db.settings.sizeSets.push({ name: setName, sizes: [...sizes].sort(sizeSort) });
    db.settings.categories.push({ name, hsn: sample.hsn || '', gstRate: Number(sample.gstRate ?? 5), uom: sample.uom || 'Pcs', sizeSet: setName });
  }
}

// v4 add-item wizard: one product (category, name, colour / variant) in several sizes, with optional opening stock
app.post('/api/items/wizard', need('items.edit'), (req, res) => {
  const db = store.get();
  const b = req.body || {};
  const name = str(b.name, 80), category = str(b.category, 60), variant = str(b.variant, 60);
  const sizes = b.oneSize ? ['Free'] : [...new Set((b.sizes || []).map((s) => str(s, 12)).filter(Boolean))];
  if (!category || !name || !sizes.length) return res.status(400).json({ error: 'Category, item name and at least one size (or one size) are required.' });
  const verr = validateMaster(db, 'items', { unitPrice: b.unitPrice, reorderLevel: b.reorderLevel, reorderQty: b.reorderQty, gstRate: b.gstRate, hsn: b.hsn }, null, req);
  if (verr) return res.status(400).json({ error: verr });
  if (b.defaultVendorId && !db.vendors.some((v) => v.id === b.defaultVendorId)) return res.status(400).json({ error: 'Vendor not found.' });
  const opening = b.openingStock || {};
  for (const [, q] of Object.entries(opening)) if (q !== '' && q !== null && !(Number.isInteger(Number(q)) && Number(q) >= 0)) return res.status(400).json({ error: 'Opening stock must be whole numbers, 0 or more.' });
  const dup = sizes.filter((size) => db.items.some((i) => i.name === name && (i.variant || '') === variant && i.size === size));
  if (dup.length === sizes.length) return res.status(400).json({ error: `${name}${variant ? ` (${variant})` : ''} already exists in ${dup.length > 1 ? 'all these sizes' : 'this size'}.` });
  const cat = (db.settings.categories || []).find((c) => c.name === category) || {};
  const now = new Date().toISOString();
  const created = [];
  for (const size of sizes) {
    if (dup.includes(size)) continue;
    const id = nextItemId(db);
    const rec = {
      id, sku: id, category, name, variant, size, description: str(b.description, 300),
      uom: str(b.uom, 12) || cat.uom || 'Pcs', hsn: str(b.hsn ?? cat.hsn ?? '', 8), gstRate: b.gstRate === undefined || b.gstRate === '' ? cat.gstRate ?? 5 : Number(b.gstRate),
      unitPrice: req.can('items.price') ? Number(b.unitPrice) || 0 : 0, reorderLevel: Number(b.reorderLevel) || 0, reorderQty: Number(b.reorderQty) || 0,
      reorderLocked: !!b.reorderLocked, defaultVendorId: b.defaultVendorId || null, active: b.active !== false, createdAt: now, createdBy: req.user.name,
    };
    db.items.push(rec);
    created.push(rec);
  }
  ensureCategory(db, category, { hsn: b.hsn, gstRate: b.gstRate, uom: b.uom }, b.oneSize ? [] : sizes);
  let adjustment = null;
  const lines = created.filter((it) => Number(opening[it.size]) > 0).map((it) => ({ itemId: it.id, qty: Number(opening[it.size]), unitPrice: it.unitPrice, employeeId: null }));
  if (lines.length) {
    const d = isDate(b.openingDate) && b.openingDate <= localDate() ? b.openingDate : localDate();
    adjustment = { id: store.nextId('M'), docNo: store.nextDocNo('Adjustment', d), type: 'Adjustment', date: d, status: 'Posted', reason: 'Opening stock', remarks: `Opening stock for new item ${name}${variant ? ` (${variant})` : ''}`, lines, createdBy: req.user.name, createdAt: now, updatedAt: now };
    db.movements.push(adjustment);
    store.audit(req.user, 'create', 'movement', adjustment.docNo, `Opening stock for ${created.length} new SKUs`);
  }
  store.audit(req.user, 'create', 'items', created.map((i) => i.id).join(','), `${name}${variant ? ` (${variant})` : ''}: ${created.length} sizes (${created.map((i) => i.size).join(', ')})${dup.length ? `; skipped existing ${dup.join(', ')}` : ''}`);
  store.save();
  res.json({ created, skipped: dup, adjustment: adjustment && { id: adjustment.id, docNo: adjustment.docNo } });
});

// v3 bulk endpoint kept for older clients
app.post('/api/items/bulk', need('items.edit'), (req, res) => {
  const db = store.get();
  const { category, name, variant = '', sizes = [], unitPrice = 0, reorderLevel = 5, reorderQty = 10, defaultVendorId = null } = req.body || {};
  if (!category || !name || !sizes.length) return res.status(400).json({ error: 'Category, item name and at least one size are required.' });
  const cat = (db.settings.categories || []).find((c) => c.name === category) || {};
  const created = [];
  for (const size of sizes) {
    if (db.items.some((i) => i.name === name && (i.variant || '') === variant && i.size === size)) continue;
    const id = nextItemId(db);
    const rec = { id, sku: id, category, name, variant, size, unitPrice: req.can('items.price') ? Number(unitPrice) || 0 : 0, reorderLevel, reorderQty, defaultVendorId, uom: cat.uom || 'Pcs', hsn: cat.hsn || '', gstRate: cat.gstRate ?? 5, active: true };
    db.items.push(rec);
    created.push(rec);
  }
  ensureCategory(db, category, {}, sizes);
  store.audit(req.user, 'create', 'items', '-', `${name} ${variant}: ${created.length} sizes`);
  store.save();
  res.json(created);
});

// categories and size sets (Masters > Items > Categories)
app.put('/api/catalog', need('items.edit'), (req, res) => {
  const db = store.get();
  const b = req.body || {};
  if (b.sizeSets !== undefined) {
    if (!Array.isArray(b.sizeSets)) return res.status(400).json({ error: 'Size sets must be a list.' });
    const sets = b.sizeSets.map((s) => ({ name: str(s.name, 60), sizes: [...new Set((s.sizes || []).map((x) => str(x, 12)).filter(Boolean))] })).filter((s) => s.name && s.sizes.length);
    if (new Set(sets.map((s) => s.name.toLowerCase())).size !== sets.length) return res.status(400).json({ error: 'Two size sets have the same name.' });
    db.settings.sizeSets = sets;
  }
  if (b.categories !== undefined) {
    if (!Array.isArray(b.categories)) return res.status(400).json({ error: 'Categories must be a list.' });
    const cats = [];
    for (const c of b.categories) {
      const name = str(c.name, 60);
      if (!name) continue;
      if (c.hsn && !/^\d{4,8}$/.test(String(c.hsn))) return res.status(400).json({ error: `HSN for ${name} must be 4 to 8 digits.` });
      cats.push({ name, hsn: str(c.hsn, 8), gstRate: Number(c.gstRate ?? 5) || 0, uom: str(c.uom, 12) || 'Pcs', sizeSet: str(c.sizeSet, 60) });
    }
    if (new Set(cats.map((c) => c.name.toLowerCase())).size !== cats.length) return res.status(400).json({ error: 'Two categories have the same name.' });
    const used = [...new Set(db.items.map((i) => i.category))].filter((u) => !cats.some((c) => c.name === u));
    if (used.length) return res.status(400).json({ error: `Categories in use cannot be removed: ${used.join(', ')}. Deactivate or move their items first.` });
    db.settings.categories = cats;
  }
  store.audit(req.user, 'update', 'items', '-', `Catalogue: ${(db.settings.categories || []).length} categories, ${(db.settings.sizeSets || []).length} size sets`);
  store.save();
  res.json({ categories: db.settings.categories, sizeSets: db.settings.sizeSets });
});

// bulk assign a default vendor (used by the reorder list)
app.post('/api/items/assign-vendor', need('items.edit', 'reorder.create'), (req, res) => {
  const db = store.get();
  const { itemIds = [], vendorId = null } = req.body || {};
  if (vendorId && !db.vendors.some((v) => v.id === vendorId)) return res.status(400).json({ error: 'Vendor not found.' });
  const ids = new Set(itemIds);
  let n = 0;
  for (const it of db.items) if (ids.has(it.id)) { it.defaultVendorId = vendorId; n++; }
  store.audit(req.user, 'update', 'items', '-', `Default vendor ${vendorId || 'cleared'} on ${n} SKUs`);
  store.save();
  res.json({ updated: n });
});

app.put(`/api/:collection(${COLL})/:id`, writeGuard, (req, res) => {
  const db = store.get();
  const { collection, id } = req.params;
  const rec = db[collection].find((x) => x.id === id);
  if (!rec) return res.status(404).json({ error: 'Not found' });
  if (collection === 'employees' && !inScope(req, rec.siteId)) return res.status(403).json({ error: 'This employee is not at one of your sites.', code: 'FORBIDDEN' });
  const { id: _ignore, sku: _s, monthlyBudget: _mb, createdAt: _c, createdBy: _cb, ...rest } = req.body || {};
  const verr = validateMaster(db, collection, rest, rec, req);
  if (verr) return res.status(400).json({ error: verr });
  if (collection === 'items') {
    if (!req.can('items.price')) delete rest.unitPrice;
    const levelChanged =
      ('reorderLevel' in rest && Number(rest.reorderLevel) !== Number(rec.reorderLevel)) ||
      ('reorderQty' in rest && Number(rest.reorderQty) !== Number(rec.reorderQty));
    if (levelChanged && rest.reorderLocked === undefined) rest.reorderLocked = true;
    // the product key (name / variant / size) of an item that is already used stays as it is: history must read the same
    if (isReferenced(db, 'items', id)) for (const k of ['name', 'variant', 'size']) if (k in rest && rest[k] !== rec[k]) return res.status(400).json({ error: `This item is used on documents, so its ${k} cannot change. Deactivate it and add a new item instead.` });
    for (const k of ['unitPrice', 'reorderLevel', 'reorderQty', 'gstRate']) if (k in rest && rest[k] !== '') rest[k] = Number(rest[k]) || 0;
    if (rest.category) ensureCategory(db, rest.category, rest);
  }
  if (collection === 'customers' && rest.code && rest.code !== rec.code) delete rest.code; // codes are keys, keep them stable
  const before = { ...rec };
  const oldName = rec.name;
  Object.assign(rec, rest, { updatedAt: new Date().toISOString(), updatedBy: req.user.name });
  if (collection === 'sites' || collection === 'customers') Object.assign(rec, cleanClass(rec));
  if (collection === 'sites') {
    normaliseSite(db, rec);
    // an older client sends the site's contracts: they go through the Contracts master (added, updated, unlinked)
    if (Array.isArray(rest.contracts)) applySiteContracts(db, rec, rec.contracts);
  }
  if (collection === 'customers') for (const s of db.sites) if (s.customerCode === rec.code) s.customerName = rec.name;
  if (collection === 'opManagers' && oldName !== rec.name) {
    for (const s of db.sites) {
      if (s.opManager === oldName) s.opManager = rec.name;
      for (const c of s.contracts || []) if (c.opManager === oldName) c.opManager = rec.name;
    }
    for (const m of db.movements) if (m.opManager === oldName) m.opManager = rec.name;
    for (const r of db.requests) if (r.opManager === oldName) r.opManager = rec.name;
    for (const k of db.contracts || []) if (k.opManager === oldName) k.opManager = rec.name;
    syncSiteContracts(db);
  }
  const changed = diffText(before, rec, Object.keys(rest).filter((k) => !['contracts', 'aliases', 'sizes'].includes(k)));
  store.audit(req.user, 'update', collection, id, `${MASTERS[collection].label(rec)}${changed ? `: ${changed}` : ''}`);
  store.save();
  res.json(collection === 'sites' ? siteOut(db, rec) : rec);
});

// ---------- v4.3.0: Contracts master ----------
// A contract: customer, one or more sites, OP manager, start / end, approved PO headcount, rate per head (default the
// Settings value, 250), PO number, status. Budget = headcount x rate (or the baseline when there is no headcount).
// Read: sites.view / sites.edit / budgets.view, cut to the user's sites. Write: sites.edit.
const contractMaps = (db) => ({ siteById: new Map(db.sites.map((s) => [s.id, s])), custByCode: new Map(db.customers.map((c) => [c.code, c])) });
app.get('/api/contracts', need('sites.view', 'sites.edit', 'budgets.view'), (req, res) => {
  const db = store.get();
  const maps = contractMaps(db);
  const scope = viewSites(req);
  let list = (db.contracts || []).filter((c) => !scope || (c.siteIds || []).some((id) => scope.has(id)));
  if (req.orgContracts) list = list.filter((c) => req.orgContracts.has(String(c.code).toLowerCase()));
  maps.month = localMonth();
  maps.ctx = budgetContext(db, (id) => siteClass(db, maps.siteById.get(id), maps.custByCode));
  res.json(list.map((c) => contractOut(db, c, maps)));
});
app.post('/api/contracts', need('sites.edit'), (req, res) => {
  const db = store.get();
  const { value, error } = cleanContract(db, req.body, null);
  if (error) return res.status(400).json({ error });
  const rec = { id: store.nextId('CT'), opManager: '', startDate: '', endDate: '', approvedPoHeadcount: null, ratePerHead: null, rateOverride: false, zone: '', segment: '', businessUnit: '', region: '', poNumber: '', monthlyBudget: 0, status: 'Active', active: true, ...value, createdAt: new Date().toISOString(), createdBy: req.user.name };
  settleContract(db, rec);
  db.contracts.push(rec);
  syncSiteContracts(db);
  store.audit(req.user, 'create', 'contracts', rec.id, `${rec.code} ${rec.name} (${rec.siteIds.length} site${rec.siteIds.length > 1 ? 's' : ''})`);
  store.save();
  res.json(contractOut(db, rec));
});
app.put('/api/contracts/:id', need('sites.edit'), (req, res) => {
  const db = store.get();
  const rec = (db.contracts || []).find((c) => c.id === req.params.id);
  if (!rec) return res.status(404).json({ error: 'Not found' });
  const { value, error } = cleanContract(db, req.body, rec);
  if (error) return res.status(400).json({ error });
  if (value.code && value.code !== rec.code && db.movements.some((m) => m.contractCode === rec.code)) return res.status(400).json({ error: `Contract ${rec.code} is used on documents, so its code cannot change.` });
  if (value.siteIds && !value.siteIds.length) return res.status(400).json({ error: 'A contract needs at least one site. Close it instead.' });
  const before = { ...rec };
  Object.assign(rec, value, { updatedAt: new Date().toISOString(), updatedBy: req.user.name });
  if (value.status === 'Active') rec.active = true;
  settleContract(db, rec);
  syncSiteContracts(db);
  const changed = diffText(before, rec, Object.keys(value).filter((k) => k !== 'allocation'));
  store.audit(req.user, 'update', 'contracts', rec.id, `${rec.code}${changed ? `: ${changed}` : ''}`);
  store.save();
  res.json(contractOut(db, rec));
});
app.delete('/api/contracts/:id', need('sites.edit'), (req, res) => {
  const db = store.get();
  const i = (db.contracts || []).findIndex((c) => c.id === req.params.id);
  if (i < 0) return res.status(404).json({ error: 'Not found' });
  const rec = db.contracts[i];
  const used = db.movements.some((m) => m.contractCode === rec.code) || db.requests.some((r) => r.contractCode === rec.code);
  if (used || req.query.mode === 'deactivate') {
    rec.status = 'Closed';
    rec.active = false;
    syncSiteContracts(db);
    store.audit(req.user, 'deactivate', 'contracts', rec.id, rec.code);
    store.save();
    return res.json({ deactivated: true });
  }
  db.contracts.splice(i, 1);
  syncSiteContracts(db);
  store.audit(req.user, 'delete', 'contracts', rec.id, rec.code);
  store.save();
  res.json({ deleted: true });
});

// ---------- v4.4.0: contract headcount timeline (approved headcount per month) ----------
const canSeeContract = (req, c) => { const scope = req.sites; return !scope || (c.siteIds || []).some((id) => scope.has(id)); };
const timelineCtx = (db) => { const cust = new Map(db.customers.map((x) => [x.code, x])); const sb = new Map(db.sites.map((x) => [x.id, x])); return budgetContext(db, (id) => siteClass(db, sb.get(id), cust)); };
app.get('/api/contracts/:id/timeline', need('sites.view', 'sites.edit', 'budgets.view'), (req, res) => {
  const db = store.get();
  const c = (db.contracts || []).find((x) => x.id === req.params.id);
  if (!c || !canSeeContract(req, c)) return res.status(404).json({ error: 'Not found' });
  const rows = (db.contractMonths || []).filter((r) => r.contractId === c.id).map((r) => r.month).sort();
  const from = /^\d{4}-\d{2}$/.test(req.query.from || '') ? req.query.from : rows[0] && rows[0] < '2026-04' ? rows[0] : '2026-04';
  const to = /^\d{4}-\d{2}$/.test(req.query.to || '') ? req.query.to : [localMonth(), rows[rows.length - 1] || ''].sort().pop();
  res.json({ contract: { id: c.id, code: c.code, name: c.name, rateOverride: !!c.rateOverride, ratePerHead: c.ratePerHead, approvedPoHeadcount: c.approvedPoHeadcount, segment: c.segment || '', businessUnit: c.businessUnit || '', zone: c.zone || '', region: c.region || '' }, from, to, months: contractTimeline(timelineCtx(db), c, from, to) });
});
// edit the timeline by hand: rows [{ month, hc, note }] set those months; remove [month] deletes stored months
app.put('/api/contracts/:id/timeline', need('sites.edit'), (req, res) => {
  const db = store.get();
  const c = (db.contracts || []).find((x) => x.id === req.params.id);
  if (!c || !canSeeContract(req, c)) return res.status(404).json({ error: 'Not found' });
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
  const remove = Array.isArray(req.body?.remove) ? req.body.remove : [];
  for (const r of rows) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(r.month || ''))) return res.status(400).json({ error: `"${r.month}" is not a month (YYYY-MM).` });
    if (!(Number(r.hc) >= 0) || r.hc === '' || r.hc === null) return res.status(400).json({ error: `${r.month}: approved headcount must be a number, 0 or more.` });
  }
  db.contractMonths ||= [];
  const now = new Date().toISOString();
  const changes = [];
  for (const r of rows) {
    const cur = db.contractMonths.find((x) => x.contractId === c.id && x.month === r.month);
    const note = str(r.note ?? '', 200);
    if (cur) {
      if (Number(cur.hc) === Number(r.hc) && (cur.note || '') === note) continue;
      changes.push(`${r.month} ${cur.hc} -> ${Number(r.hc)}`);
      Object.assign(cur, { hc: Number(r.hc), note, updatedAt: now, updatedBy: req.user.name, flags: [...new Set([...(cur.flags || []).filter((x) => x !== 'typed in'), 'typed in'])] });
    } else {
      db.contractMonths.push({ id: store.nextId('CM'), contractId: c.id, month: r.month, hc: Number(r.hc), poHc: null, file: '', sheet: '', sheetRow: null, flags: ['typed in'], note, createdAt: now, createdBy: req.user.name });
      changes.push(`${r.month} new ${Number(r.hc)}`);
    }
  }
  for (const m of remove) {
    const i = db.contractMonths.findIndex((x) => x.contractId === c.id && x.month === m);
    if (i >= 0) { changes.push(`${m} removed (${db.contractMonths[i].hc})`); db.contractMonths.splice(i, 1); }
  }
  // the contract's headcount follows its latest stored month up to now
  const mine = db.contractMonths.filter((x) => x.contractId === c.id && x.month <= localMonth()).sort((a, b) => a.month.localeCompare(b.month));
  if (mine.length && Number(c.approvedPoHeadcount) !== Number(mine[mine.length - 1].hc)) { c.approvedPoHeadcount = Number(mine[mine.length - 1].hc); settleContract(db, c); }
  syncSiteContracts(db);
  if (changes.length) store.audit(req.user, 'update', 'contractTimeline', c.id, `${c.code}: ${changes.join('; ')}`.slice(0, 1000));
  store.save();
  res.json({ changed: changes.length, months: contractTimeline(timelineCtx(db), c, req.body?.from, req.body?.to) });
});
app.get('/api/export/contract-timeline', need('sites.view', 'sites.edit', 'budgets.view'), wrap(async (req, res) => {
  const db = store.get();
  const scope = viewSites(req);
  let list = (db.contracts || []).filter((c) => !scope || (c.siteIds || []).some((id) => scope.has(id)));
  if (req.query.id) list = list.filter((c) => c.id === req.query.id);
  if (req.orgContracts) list = list.filter((c) => req.orgContracts.has(String(c.code).toLowerCase()));
  const from = /^\d{4}-\d{2}$/.test(req.query.from || '') ? req.query.from : '2026-04';
  const to = /^\d{4}-\d{2}$/.test(req.query.to || '') ? req.query.to : localMonth();
  const wb = await timelineio.exportWorkbook(timelineCtx(db), list, from, to);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="contract-timeline-${from}-to-${to}.xlsx"`);
  await wb.xlsx.write(res);
  res.end();
}));
app.post('/api/contracts/timeline/import/preview', need('sites.edit'), wrap(async (req, res) => {
  if (!req.body?.file) return res.status(400).json({ error: 'Choose a file to upload.' });
  res.json(await timelineio.preview(store.get(), req.body, req.user));
}));
app.post('/api/contracts/timeline/import/commit', need('sites.edit'), (req, res) => {
  const db = store.get();
  const b = timelineio.commit(db, req.body?.token, req.user, { nextId: store.nextId });
  syncSiteContracts(db);
  store.audit(req.user, 'import', 'timeline', b.id, `${b.fileName}: ${JSON.stringify(b.summary)}`);
  store.save();
  res.json(b);
});

// ---------- v4.4.0: Masters > Import from billing workbook ----------
// Preview runs on a copy of the data (nothing is saved). Apply = one import batch of kind "billing", undone from
// Recent imports / Settings > Data import.
app.post('/api/billing-import/preview', need('sites.edit'), wrap(async (req, res) => {
  res.json(await billing.preview(store.get(), req.body || {}, req.user));
}));
app.post('/api/billing-import/repreview', need('sites.edit'), (req, res) => {
  res.json(billing.repreview(store.get(), req.body?.token, req.body?.mappings || {}, req.user));
});
app.post('/api/billing-import/commit', need('sites.edit'), (req, res) => {
  if (req.viewAs) return res.status(403).json({ error: 'Preview-as-user is read-only.' });
  const db = store.get();
  const b = billing.commit(db, req.body?.token, req.body?.mappings || {}, req.user, { nextId: store.nextId });
  store.audit(req.user, 'import', 'billing', b.id, `${b.fileName}: ${JSON.stringify(b.summary)}`);
  store.save();
  res.json(b);
});
app.get('/api/rate-table', need('sites.view', 'sites.edit', 'budgets.view'), (req, res) => {
  const db = store.get();
  res.json({ ...rateTableOf(db), mode: db.settings.rateMode || 'table', flatRate: Number(db.settings.budgetPerHead) || 250, fields: RATE_FIELDS.map(([key, label]) => ({ key, label })) });
});

// ---------- v4.3.0: Segment / Business unit / Region ----------// option lists for the filters (values used in the masters) and the data-quality counts; for every signed-in user
app.get('/api/org/options', (req, res) => {
  const db = store.get();
  const gaps = classGaps(db);
  const scope = req.sites;
  res.json({ ...classOptions(db), gaps: { customers: gaps.customers.length, sites: gaps.sites.filter((s) => !scope || scope.has(s.id)).length }, contractStatuses: CONTRACT_STATUSES });
});
app.get('/api/org/gaps', need('sites.view', 'sites.edit'), (req, res) => res.json(classGaps(store.get())));
// one-time helper: suggest Segment / BU / Region from the Antigravity billing workbooks, then apply as one undoable batch
app.get('/api/org/classify/suggest', need('sites.edit'), (req, res) => res.json(classify.suggest(store.get())));
app.post('/api/org/classify/apply', need('sites.edit'), (req, res) => {
  const db = store.get();
  const b = classify.apply(db, req.body || {}, req.user, { nextId: store.nextId });
  store.audit(req.user, 'import', 'classification', b.id, `Segment / BU / Region filled: ${JSON.stringify(b.summary)}`);
  store.save();
  res.json(b);
});

// delete = deactivate when the record is used anywhere (never lose history); items are never deleted once used
app.delete(`/api/:collection(${COLL})/:id`, writeGuard, (req, res) => {
  const db = store.get();
  const { collection, id } = req.params;
  const idx = db[collection].findIndex((x) => x.id === id);
  if (idx < 0) return res.status(404).json({ error: 'Not found' });
  const rec = db[collection][idx];
  if (collection === 'employees' && !inScope(req, rec.siteId)) return res.status(403).json({ error: 'This employee is not at one of your sites.', code: 'FORBIDDEN' });
  if (isReferenced(db, collection, id) || req.query.mode === 'deactivate') {
    rec.active = false;
    if (collection === 'employees') rec.status = 'Exited';
    store.audit(req.user, 'deactivate', collection, id, MASTERS[collection].label(rec));
    store.save();
    return res.json({ deactivated: true });
  }
  db[collection].splice(idx, 1);
  store.audit(req.user, 'delete', collection, id, MASTERS[collection].label(rec));
  store.save();
  res.json({ deleted: true });
});
// ---------- movements ----------
const TYPES = ['Delivery', 'Return', 'Purchase', 'Adjustment'];
const STATUSES = {
  Delivery: ['Pending', 'Dispatched', 'Delivered', 'Cancelled'],
  Return: ['Pending', 'Received', 'Cancelled'],
  Purchase: ['Draft', 'Ordered', 'Partial', 'Received', 'Cancelled'],
  Adjustment: ['Posted', 'Cancelled'],
};
const VIEW_PERM = { Delivery: 'deliveries.view', Return: 'returns.view', Purchase: 'purchases.view', Adjustment: 'adjustments.view' };
// who may create / edit each type
const canWriteType = (req, type) =>
  type === 'Delivery' ? req.can('deliveries.create') : type === 'Return' ? req.can('returns.create', 'returns.receive') : type === 'Purchase' ? req.can('purchases.create') : type === 'Adjustment' ? req.can('adjustments.create') : false;
const canViewType = (req, type) => req.can(VIEW_PERM[type]) || (type === 'Delivery' && req.can('deliveries.acknowledge'));

function mailsFor(db, kind, id) {
  return (db.mails || []).filter((x) => x.ref?.kind === kind && x.ref?.id === id).map((x) => ({ id: x.id, type: x.type, status: x.status, subject: x.subject, to: x.to, createdAt: x.createdAt, sentAt: x.sentAt || null }));
}

function withTotals(db, m) {
  const out = { ...m, ...calc.movementTotals(m) };
  if (m.type === 'Purchase') {
    const rec = calc.receivedQtyMap(m);
    out.lines = m.lines.map((l) => ({ ...l, received: rec.get(l.itemId) || 0, pending: Math.max(0, (Number(l.qty) || 0) - (rec.get(l.itemId) || 0)) }));
    out.receipts = m.receipts || [];
    out.steps = poSteps(m);
  }
  if (m.requestId) {
    const r = db.requests.find((x) => x.id === m.requestId);
    if (r) out.requestDocNo = r.docNo;
  }
  out.mails = mailsFor(db, 'movement', m.id);
  out.lifecycle = movementLifecycle(db, m);
  out.attachments = (db.documents || []).filter((d) => d.refKind === 'movement' && d.refId === m.id && !d.deletedAt).length;
  return out;
}

function validateMovement(db, body, existing) {
  if (!TYPES.includes(body.type)) return 'Unknown movement type.';
  if (!isDate(body.date)) return 'Date is required.';
  if (body.date > addDays(localDate(), 1)) return 'The document date cannot be in the future.';
  if (!STATUSES[body.type].includes(body.status)) return 'Invalid status.';
  if ((body.type === 'Delivery' || body.type === 'Return') && !body.siteId) return 'Please choose a site.';
  if (body.type === 'Purchase' && !body.vendorId) return 'Please choose a vendor.';
  if (body.type === 'Purchase' && !db.vendors.some((v) => v.id === body.vendorId)) return 'The chosen vendor no longer exists.';
  if (body.siteId && (body.type === 'Delivery' || body.type === 'Return')) {
    const site = db.sites.find((s) => s.id === body.siteId);
    if (!site) return 'The chosen site no longer exists.';
    if (body.contractCode && !(site.contracts || []).some((c) => c.code === body.contractCode)) return 'The chosen contract does not belong to this site.';
  }
  if (body.expectedDate && !isDate(body.expectedDate)) return 'Expected date is not a valid date.';
  if (body.requestId) {
    const r = db.requests.find((x) => x.id === body.requestId);
    if (!r) return 'The linked request no longer exists.';
    if (r.cancelled && body.status !== 'Cancelled') return 'The linked request is cancelled.';
    if (body.type === 'Delivery' && body.status !== 'Cancelled' && !existing) {
      if (r.approval?.state === 'Pending') return `Request ${r.docNo} is waiting for approval. A DC can be issued once it is approved.`;
      if (r.approval?.state === 'Rejected') return `Request ${r.docNo} was rejected.`;
    }
  }
  const lines = (body.lines || []).filter((l) => l.itemId && Number(l.qty));
  if (!lines.length) return 'Add at least one item with a quantity.';
  if (lines.length > 500) return 'A document can have at most 500 lines.';
  const itemIds = new Set(db.items.map((i) => i.id));
  const empIds = new Set(db.employees.map((e) => e.id));
  for (const l of lines) {
    if (!itemIds.has(l.itemId)) return 'One of the items no longer exists.';
    if (!Number.isFinite(Number(l.qty)) || !Number.isInteger(Number(l.qty))) return 'Quantities must be whole numbers.';
    if (body.type !== 'Adjustment' && Number(l.qty) < 0) return 'Quantities must be positive.';
    if (Number(l.unitPrice) < 0) return 'Rates cannot be negative.';
    if (l.employeeId && !empIds.has(l.employeeId)) return 'One of the employees no longer exists.';
  }
  if (body.type === 'Purchase' && existing) {
    const rec = calc.receivedQtyMap(existing);
    const qty = new Map();
    for (const l of lines) qty.set(l.itemId, (qty.get(l.itemId) || 0) + Number(l.qty));
    for (const [itemId, got] of rec) if ((qty.get(itemId) || 0) < got) return 'You cannot order less than what has already been received.';
  }
  if (db.settings.allowNegativeStock) return null;
  // stock check for outgoing deliveries: blocks over-issue
  if (body.type === 'Delivery' && calc.DELIVERY_OUT.concat('Pending').includes(body.status)) {
    const others = { ...db, movements: db.movements.filter((m) => m.id !== existing?.id) };
    const stock = new Map(calc.computeStock(others).map((s) => [s.itemId, s]));
    const need_ = new Map();
    for (const l of lines) need_.set(l.itemId, (need_.get(l.itemId) || 0) + Number(l.qty));
    const short = [];
    for (const [itemId, q] of need_) {
      const s = stock.get(itemId);
      if (q > s.available) short.push(`${s.name}${s.variant ? ' ' + s.variant : ''} size ${s.size}: need ${q}, available ${s.available}`);
    }
    if (short.length) return { error: 'Not enough stock for some items.', details: short, code: 'INSUFFICIENT_STOCK' };
  }
  // no negative stock from an adjustment (a count or a write-off cannot take more than is on hand)
  if (body.type === 'Adjustment' && body.status === 'Posted') {
    const others = { ...db, movements: db.movements.filter((m) => m.id !== existing?.id) };
    const stock = new Map(calc.computeStock(others).map((s) => [s.itemId, s]));
    const change = new Map();
    for (const l of lines) change.set(l.itemId, (change.get(l.itemId) || 0) + Number(l.qty));
    const short = [];
    for (const [itemId, q] of change) {
      const s = stock.get(itemId);
      if (q < 0 && s.onHand + q < 0) short.push(`${s.name}${s.variant ? ' ' + s.variant : ''} size ${s.size}: on hand ${s.onHand}, taking out ${-q}`);
    }
    if (short.length) return { error: 'This adjustment would make stock negative.', details: short, code: 'INSUFFICIENT_STOCK' };
  }
  return null;
}

const MOVEMENT_FIELDS = [
  'type', 'date', 'status', 'siteId', 'vendorId', 'customerCode', 'contractCode', 'opManager', 'requestId', 'requesterName', 'requesterRole', 'requesterEmail', 'siteManager',
  'requestSource', 'deliveryMode', 'courierId', 'porterCost', 'invoiceNo', 'expectedDate', 'deliveredOn', 'receivedOn', 'condition', 'reason', 'remarks', 'reference',
  'vehicleNo', 'transporter', 'ewayBillNo', 'placeOfSupply',
];
function cleanMovement(db, body, req) {
  const items = new Map(db.items.map((i) => [i.id, i]));
  // without items.price the rate always comes from the item master, whatever the client sent
  const priceOk = req?.can('items.price');
  const lines = (body.lines || [])
    .filter((l) => l.itemId && Number(l.qty))
    .map((l) => ({ itemId: l.itemId, qty: Number(l.qty), unitPrice: priceOk && l.unitPrice !== undefined && l.unitPrice !== '' ? Number(l.unitPrice) || 0 : Number(items.get(l.itemId)?.unitPrice) || 0, employeeId: l.employeeId || null }));
  const out = {};
  for (const k of MOVEMENT_FIELDS) if (body[k] !== undefined) out[k] = typeof body[k] === 'string' ? body[k].slice(0, 1000) : body[k];
  if (out.porterCost !== undefined) out.porterCost = Number(out.porterCost) || 0;
  if (out.vehicleNo) out.vehicleNo = String(out.vehicleNo).toUpperCase().replace(/\s+/g, '');
  if (out.siteId && (out.type === 'Delivery' || out.type === 'Return')) {
    const site = db.sites.find((s) => s.id === out.siteId);
    if (site) {
      out.customerCode = site.customerCode || '';
      const c = (site.contracts || []).find((x) => x.code === out.contractCode);
      if (!out.opManager) out.opManager = c?.opManager || site.opManager || '';
    }
  }
  out.lines = lines;
  return out;
}

function movementList(db, q, scope, req) {
  const { type, status, siteId, vendorId, from, to, opManager, contractCode, customerCode, requestId, source, ack } = q;
  const site = new Map(db.sites.map((s) => [s.id, s]));
  const vendor = new Map(db.vendors.map((s) => [s.id, s.name]));
  let list = db.movements;
  if (req) list = list.filter((m) => canViewType(req, m.type));
  if (type) list = list.filter((m) => m.type === type);
  // v4.2.0: a comma list of statuses, or 'open' (not yet closed: Draft, Ordered, Partial, Pending, Dispatched)
  if (status) { const want = new Set(status === 'open' ? ['Draft', 'Ordered', 'Partial', 'Pending', 'Dispatched'] : String(status).split(',')); list = list.filter((m) => want.has(m.status)); }
  if (siteId) list = list.filter((m) => m.siteId === siteId);
  // v4.3.0: Segment / BU / Region / customer / site / contract filter (documents without a site drop out)
  if (req?.org) list = list.filter((m) => m.siteId && req.org.has(m.siteId));
  if (req?.orgContracts) list = list.filter((m) => req.orgContracts.has(String(m.contractCode || '').toLowerCase()));
  if (vendorId) list = list.filter((m) => m.vendorId === vendorId);
  if (from) list = list.filter((m) => m.date >= from);
  if (to) list = list.filter((m) => m.date <= to);
  if (contractCode) list = list.filter((m) => m.contractCode === contractCode);
  if (customerCode) list = list.filter((m) => (m.customerCode || site.get(m.siteId)?.customerCode) === customerCode);
  if (requestId) list = list.filter((m) => m.requestId === requestId);
  if (source) list = list.filter((m) => (m.source || 'app') === source);
  if (ack === 'pending') list = list.filter((m) => awaitingAck(db, m));
  if (ack === 'done') list = list.filter((m) => !!m.ack);
  if (scope) list = list.filter((m) => auth.movementInScope(scope, m));
  list = list.map((m) => {
    const s = site.get(m.siteId);
    const c = (s?.contracts || []).find((x) => x.code === m.contractCode);
    const lc = movementLifecycle(db, m);
    return {
      ...m, ...calc.movementTotals(m), siteName: s?.name || '', customerName: s?.customerName || '', contractName: c?.name || '',
      opManager: m.opManager || c?.opManager || s?.opManager || '', vendorName: vendor.get(m.vendorId) || '', lineCount: m.lines.length,
      stage: lc.stage, sla: lc.sla, ageDays: lc.ageDays, acknowledged: !!m.ack, history: undefined,
    };
  });
  if (opManager) list = list.filter((m) => m.opManager === opManager);
  if (q.q) {
    const s = String(q.q).toLowerCase();
    list = list.filter((m) => [m.docNo, m.siteName, m.vendorName, m.requesterName, m.invoiceNo, m.courierId, m.remarks, m.contractName, m.customerName, m.opManager, m.externalNo, m.vehicleNo, m.ewayBillNo].some((v) => String(v || '').toLowerCase().includes(s)));
  }
  list.sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || '').localeCompare(a.createdAt || '') || b.docNo.localeCompare(a.docNo));
  return list;
}

function findMovement(req, res, { write = false } = {}) {
  const db = store.get();
  const m = db.movements.find((x) => x.id === req.params.id);
  if (!m) {
    res.status(404).json({ error: 'Not found' });
    return null;
  }
  const scope = auth.scopeOf(db, req.user, req);
  if (!canViewType(req, m.type) || !auth.movementInScope(scope, { ...m, opManager: m.opManager })) {
    res.status(write ? 403 : 403).json({ error: 'You do not have access to this document.', code: 'FORBIDDEN' });
    return null;
  }
  return m;
}

// paging: ?limit=&offset= (X-Total-Count header); without them the whole list, as before
const page = (req, res, list) => {
  const limit = Math.min(1000, Number(req.query.limit) || 0);
  if (!limit) return list;
  res.setHeader('X-Total-Count', String(list.length));
  const offset = Math.max(0, Number(req.query.offset) || 0);
  return list.slice(offset, offset + limit);
};

app.get('/api/movements', need('deliveries.view', 'returns.view', 'purchases.view', 'adjustments.view', 'deliveries.acknowledge'), (req, res) => {
  const db = store.get();
  res.json(page(req, res, movementList(db, req.query, auth.scopeOf(db, req.user, req), req).map(({ lines, receipts, ...m }) => m)));
});

app.get('/api/movements/:id', (req, res) => {
  const m = findMovement(req, res);
  if (m) res.json(withTotals(store.get(), m));
});

app.get('/api/movements/:id/pdf', wrap(async (req, res) => {
  const m = findMovement(req, res);
  if (!m) return;
  if (m.type === 'Adjustment') return res.status(400).json({ error: 'PDFs exist for purchase orders, delivery challans and returns.' });
  // without amounts.view only the site copy (no values) is available
  const variant = m.type === 'Delivery' ? (req.can('amounts.view') ? (req.query.variant === 'site' ? 'site' : req.query.variant === 'value' ? 'value' : undefined) : 'site') : undefined;
  const buf = await pdfFor(store.get(), m, { variant, withValue: req.can('amounts.view') });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="${pdfName(m, variant)}"`);
  res.end(buf);
}));
app.get('/api/movements/:id/grn/:grnNo/pdf', need('purchases.view'), wrap(async (req, res) => {
  const m = findMovement(req, res);
  if (!m) return;
  if (m.type !== 'Purchase') return res.status(400).json({ error: 'Not a purchase order.' });
  const buf = await grnPdf(store.get(), m, req.params.grnNo, { withValue: req.can('amounts.view') });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="GRN-${req.params.grnNo}.pdf"`);
  res.end(buf);
}));

// receipt for everything not yet received (only real GRNs are counted here)
const fullReceipt = (m, date, user) => {
  const got = calc.receivedQtyMap({ ...m, status: 'Ordered', receipts: m.receipts || [] });
  return {
    grnNo: store.nextDocNo('GRN', date), date, by: user?.name || '', createdAt: new Date().toISOString(),
    lines: m.lines.map((l) => ({ itemId: l.itemId, qty: Math.max(0, (Number(l.qty) || 0) - (got.get(l.itemId) || 0)) })).filter((l) => l.qty > 0),
  };
};

// a delivery leaving the store for the first time: dispatch notice to requester, OM and site supervisors, DC attached
function onDispatch(db, m, user) {
  if (m.type !== 'Delivery' || !calc.DELIVERY_OUT.includes(m.status) || m.dispatchedAt || m.source === 'import' || m.source === 'antigravity' || m.demo) return;
  m.dispatchedAt = new Date().toISOString();
  m.dispatchedBy = user?.name || '';
  note(m, user, 'Dispatched', [m.deliveryMode, m.vehicleNo, m.courierId].filter(Boolean).join(' . '));
  const ml = mail.createMail(db, 'dispatch', { movement: m }, { kind: 'movement', id: m.id, docNo: m.docNo }, user);
  m.dispatchMailId = ml.id;
  // the transport copy (with value) is always kept in Documents; deliver() keeps the mailed site copy
  track(pdfFor(db, m, { variant: 'value' }).then((buf) => store.saveDocument(pdfName(m), buf)));
  // a DC against a request means the stores accepted it
  if (m.requestId) {
    const r = db.requests.find((x) => x.id === m.requestId);
    if (r && !r.accepted) r.accepted = { by: user?.name || '', at: m.dispatchedAt, auto: true };
  }
}

app.post('/api/movements', (req, res) => {
  const db = store.get();
  const body = cleanMovement(db, req.body || {}, req);
  if (!canWriteType(req, body.type)) return res.status(403).json({ error: 'You do not have permission to create this document.', code: 'FORBIDDEN' });
  if ((body.type === 'Delivery' || body.type === 'Return') && body.siteId && !inScope(req, body.siteId)) return res.status(403).json({ error: 'This site is not one of your sites.', code: 'FORBIDDEN' });
  // a site raises a return; only the stores receive it into stock
  if (body.type === 'Return' && !req.can('returns.receive')) body.status = 'Pending';
  if (body.type === 'Return' && !body.status) body.status = 'Received';
  if (body.type === 'Purchase' && body.status === 'Partial') body.status = 'Ordered';
  if (body.requestId) {
    const r = db.requests.find((x) => x.id === body.requestId);
    if (r && !auth.requestInScope(auth.scopeOf(db, req.user, req), r)) return res.status(403).json({ error: 'You do not have access to this request.', code: 'FORBIDDEN' });
  }
  const err = validateMovement(db, body);
  if (err) return res.status(400).json(typeof err === 'string' ? { error: err } : err);
  const now = new Date().toISOString();
  const m = { id: store.nextId('M'), docNo: store.nextDocNo(body.type, body.date), ...body, createdBy: req.user.name, createdByUserId: req.user.id, createdAt: now, updatedAt: now, history: [] };
  note(m, req.user, 'Created', `${body.status}`);
  if (m.type === 'Purchase') {
    m.receipts = [];
    if (m.status === 'Received') {
      m.receivedOn ||= localDate();
      m.receipts.push(fullReceipt(m, m.receivedOn, req.user));
    }
  }
  if (m.type === 'Return' && m.status === 'Received') Object.assign(m, { receivedAt: now, receivedBy: req.user.name, condition: m.condition || 'Reusable' });
  if (m.type === 'Delivery' && m.status === 'Delivered') Object.assign(m, { deliveredOn: m.deliveredOn || m.date, deliveredBy: req.user.name });
  if (m.type === 'Delivery' && m.requestId) {
    const r = db.requests.find((x) => x.id === m.requestId);
    if (r && !r.accepted) {
      r.accepted = { by: req.user.name, at: now, auto: true };
      note(r, req.user, 'Accepted by stores', `DC ${m.docNo} created`);
    }
    if (r) note(r, req.user, 'DC created', m.docNo);
  }
  db.movements.push(m);
  onDispatch(db, m, req.user);
  store.audit(req.user, 'create', 'movement', m.docNo, `${m.type} ${calc.movementTotals(m).totalQty} pcs (${m.status})`);
  store.save();
  res.json(withTotals(db, m));
});

app.put('/api/movements/:id', (req, res) => {
  const db = store.get();
  const m = findMovement(req, res);
  if (!m) return;
  if (!canWriteType(req, m.type)) return res.status(403).json({ error: 'You do not have permission to edit this document.', code: 'FORBIDDEN' });
  if (m.type === 'Return' && !req.can('returns.receive') && (m.status !== 'Pending' || m.createdByUserId !== req.user.id)) return res.status(403).json({ error: 'Only the stores can change a return once it is received.', code: 'FORBIDDEN' });
  if (m.ack) return res.status(400).json({ error: 'This DC is acknowledged by the site and can no longer be edited.' });
  const body = cleanMovement(db, { ...m, ...req.body, type: m.type, lines: req.body?.lines ?? m.lines }, req);
  if (m.type === 'Return' && !req.can('returns.receive')) body.status = 'Pending';
  if (body.siteId && !inScope(req, body.siteId)) return res.status(403).json({ error: 'This site is not one of your sites.', code: 'FORBIDDEN' });
  if (m.type === 'Purchase' && m.receipts?.length && body.status !== 'Cancelled') body.status = calc.purchaseStatusFromReceipts({ ...m, ...body, status: 'Ordered' });
  else if (m.type === 'Purchase' && body.status === 'Partial') body.status = 'Ordered';
  const err = validateMovement(db, body, m);
  if (err) return res.status(400).json(typeof err === 'string' ? { error: err } : err);
  const before = m.status;
  Object.assign(m, body, { updatedAt: new Date().toISOString(), updatedBy: req.user.name });
  if (m.type === 'Purchase' && m.status === 'Received' && !(m.receipts || []).length) {
    m.receivedOn ||= localDate();
    m.receipts = [...(m.receipts || []), fullReceipt(m, m.receivedOn, req.user)];
  }
  note(m, req.user, before !== m.status ? `Status ${before} to ${m.status}` : 'Edited');
  onDispatch(db, m, req.user);
  store.audit(req.user, 'update', 'movement', m.docNo, before !== m.status ? `Status ${before} to ${m.status}` : 'Edited');
  store.save();
  res.json(withTotals(db, m));
});

app.patch('/api/movements/:id/status', (req, res) => {
  const db = store.get();
  const m = findMovement(req, res);
  if (!m) return;
  const status = req.body?.status;
  let okRole = false;
  if (m.type === 'Delivery') okRole = req.can('deliveries.create');
  else if (m.type === 'Purchase') okRole = status === 'Received' ? req.can('purchases.receive') : req.can('purchases.create');
  else if (m.type === 'Return') okRole = req.can('returns.receive') || (status === 'Cancelled' && m.status === 'Pending' && m.createdByUserId === req.user.id);
  else okRole = req.can('adjustments.create');
  if (!okRole) return res.status(403).json({ error: 'You do not have permission to do this.', code: 'FORBIDDEN' });
  if (m.ack && status !== m.status) return res.status(400).json({ error: 'This DC is acknowledged by the site; its status cannot change.' });
  const body = { ...m, status };
  if (status === 'Delivered' && !m.deliveredOn) body.deliveredOn = localDate();
  if (m.type === 'Purchase' && status === 'Partial') return res.status(400).json({ error: 'Use Receive (GRN) to record a partial receipt.' });
  const err = validateMovement(db, body, m);
  if (err) return res.status(400).json(typeof err === 'string' ? { error: err } : err);
  const before = m.status;
  if (m.type === 'Purchase' && status === 'Received') {
    if (m.status === 'Draft') return res.status(400).json({ error: 'Send or mark the order as ordered first.' });
    const g = fullReceipt(m, localDate(), req.user);
    if (g.lines.length) m.receipts = [...(m.receipts || []), g];
    m.receivedOn = localDate();
  }
  if (m.type === 'Purchase' && status === 'Ordered' && m.receipts?.length) return res.status(400).json({ error: 'This order already has goods receipts.' });
  const now = new Date().toISOString();
  Object.assign(m, { status, deliveredOn: body.deliveredOn, updatedAt: now, updatedBy: req.user.name });
  if (status === 'Delivered' && before !== 'Delivered') m.deliveredBy = req.user.name;
  if (status === 'Cancelled') Object.assign(m, { cancelledAt: now, cancelledBy: req.user.name });
  if (m.type === 'Return' && status === 'Received') Object.assign(m, { receivedAt: now, receivedBy: req.user.name, condition: req.body?.condition || m.condition || 'Reusable' });
  if (m.type === 'Purchase' && status === 'Ordered' && before === 'Draft') m.orderedAt = now;
  note(m, req.user, `${before} to ${status}`);
  onDispatch(db, m, req.user);
  store.audit(req.user, 'status', 'movement', m.docNo, `${before} to ${status}`);
  store.save();
  res.json(withTotals(db, m));
});

// the site confirms it received the DC (date, receiver, remarks, optional signed copy uploaded first)
app.post('/api/movements/:id/acknowledge', need('deliveries.acknowledge', 'deliveries.create'), (req, res) => {
  const db = store.get();
  const m = findMovement(req, res);
  if (!m) return;
  if (m.type !== 'Delivery') return res.status(400).json({ error: 'Only a delivery challan can be acknowledged.' });
  if (!calc.DELIVERY_OUT.includes(m.status)) return res.status(400).json({ error: m.status === 'Pending' ? 'This DC has not been dispatched yet.' : 'This DC is cancelled.' });
  if (m.ack) return res.status(400).json({ error: `Already acknowledged by ${m.ack.by} on ${m.ack.date}.` });
  const b = req.body || {};
  const date = b.date || localDate();
  if (!isDate(date) || date > localDate()) return res.status(400).json({ error: 'Enter the date the goods were received (not in the future).' });
  if (date < m.date) return res.status(400).json({ error: 'The receipt date cannot be before the DC date.' });
  const docIds = (Array.isArray(b.documentIds) ? b.documentIds : []).filter((id) => (db.documents || []).some((d) => d.id === id && d.refKind === 'movement' && d.refId === m.id));
  const now = new Date().toISOString();
  m.ack = { date, at: now, by: req.user.name, byUserId: req.user.id, receivedBy: str(b.receivedBy, 100), remarks: str(b.remarks, 500), shortage: !!b.shortage, documentIds: docIds, onBehalf: !req.can('deliveries.acknowledge') };
  if (m.status === 'Dispatched') Object.assign(m, { status: 'Delivered', deliveredOn: date, deliveredBy: req.user.name });
  note(m, req.user, 'Acknowledged by site', `Received ${date}${m.ack.receivedBy ? ` by ${m.ack.receivedBy}` : ''}${m.ack.shortage ? ' (with remarks on shortage / damage)' : ''}`);
  if (m.requestId) {
    const r = db.requests.find((x) => x.id === m.requestId);
    if (r) note(r, req.user, 'DC acknowledged', m.docNo);
  }
  store.audit(req.user, 'acknowledge', 'movement', m.docNo, `Received ${date}${m.ack.remarks ? `: ${m.ack.remarks}` : ''}`);
  store.save();
  res.json(withTotals(db, m));
});
app.post('/api/movements/:id/remind-ack', need('deliveries.create'), (req, res) => {
  const db = store.get();
  const m = findMovement(req, res);
  if (!m) return;
  if (m.type !== 'Delivery' || !calc.DELIVERY_OUT.includes(m.status) || m.ack) return res.status(400).json({ error: 'Only a dispatched, unacknowledged DC can be chased.' });
  const ml = mail.createMail(db, 'ackReminder', { movement: m }, { kind: 'movement', id: m.id, docNo: m.docNo }, req.user);
  note(m, req.user, 'Acknowledgement reminder sent', ml.to.join(', '));
  store.save();
  res.json(ml);
});

// goods receipt (GRN) against a purchase order; only received quantities add stock
app.post('/api/movements/:id/receive', need('purchases.receive'), (req, res) => {
  const db = store.get();
  const m = db.movements.find((x) => x.id === req.params.id);
  if (!m || m.type !== 'Purchase') return res.status(404).json({ error: 'Purchase order not found' });
  if (m.status === 'Cancelled' || m.status === 'Draft') return res.status(400).json({ error: `A ${m.status.toLowerCase()} order cannot be received. ${m.status === 'Draft' ? 'Send it to the vendor or mark it Ordered first.' : ''}` });
  const { date = localDate(), lines = [], remarks = '', invoiceNo } = req.body || {};
  if (!isDate(date)) return res.status(400).json({ error: 'Enter a valid GRN date.' });
  if (date > localDate()) return res.status(400).json({ error: 'The GRN date cannot be in the future.' });
  if (date < m.date) return res.status(400).json({ error: 'The GRN date cannot be before the PO date.' });
  const rec = calc.receivedQtyMap(m);
  const ordered = new Map(m.lines.map((l) => [l.itemId, Number(l.qty) || 0]));
  const clean = [];
  const errors = [];
  for (const l of lines) {
    const q = Number(l.qty) || 0;
    if (q <= 0) continue;
    if (!Number.isInteger(q)) { errors.push('Quantities must be whole numbers.'); continue; }
    if (!ordered.has(l.itemId)) { errors.push('An item is not on this order.'); continue; }
    const pend = ordered.get(l.itemId) - (rec.get(l.itemId) || 0);
    const it = db.items.find((i) => i.id === l.itemId);
    if (q > pend) errors.push(`${it?.name} ${it?.variant || ''} size ${it?.size}: pending ${pend}, receiving ${q}`);
    clean.push({ itemId: l.itemId, qty: q });
  }
  if (errors.length) return res.status(400).json({ error: 'Received quantity is more than pending.', details: errors });
  if (!clean.length) return res.status(400).json({ error: 'Enter the quantity received for at least one item.' });
  const g = { grnNo: store.nextDocNo('GRN', date), date, lines: clean, remarks: str(remarks, 500), by: req.user.name, createdAt: new Date().toISOString() };
  m.receipts = [...(m.receipts || []), g];
  m.status = calc.purchaseStatusFromReceipts({ ...m, status: 'Ordered' });
  if (m.status === 'Received') m.receivedOn = date;
  if (invoiceNo) m.invoiceNo = str(invoiceNo, 60);
  m.updatedAt = new Date().toISOString();
  m.updatedBy = req.user.name;
  note(m, req.user, `GRN ${g.grnNo}`, `${clean.reduce((a, l) => a + l.qty, 0)} pcs`);
  store.audit(req.user, 'receive', 'movement', m.docNo, `${g.grnNo}: ${clean.reduce((a, l) => a + l.qty, 0)} pcs`);
  store.save();
  res.json(withTotals(db, m));
});

app.delete('/api/movements/:id/receipts/:grnNo', need('purchases.receive'), (req, res) => {
  const db = store.get();
  const m = db.movements.find((x) => x.id === req.params.id);
  if (!m || m.type !== 'Purchase') return res.status(404).json({ error: 'Not found' });
  const kept = (m.receipts || []).filter((g) => g.grnNo !== req.params.grnNo);
  if (kept.length === (m.receipts || []).length) return res.status(404).json({ error: 'Receipt not found' });
  const trial = { ...m, receipts: kept, status: kept.length ? m.status : 'Ordered' };
  const others = { ...db, movements: db.movements.filter((x) => x.id !== m.id).concat([trial]) };
  const negative = calc.computeStock(others).filter((s) => s.onHand < 0 && m.lines.some((l) => l.itemId === s.itemId));
  if (negative.length && !db.settings.allowNegativeStock) return res.status(400).json({ error: 'Removing this receipt would make stock negative (the goods were already issued).' });
  m.receipts = kept;
  if (m.status !== 'Cancelled') m.status = calc.purchaseStatusFromReceipts({ ...m, status: 'Ordered' });
  note(m, req.user, `Removed GRN ${req.params.grnNo}`);
  store.audit(req.user, 'update', 'movement', m.docNo, `Removed receipt ${req.params.grnNo}`);
  store.save();
  res.json(withTotals(db, m));
});

// mail the PO to the vendor (draft in the Outbox, or sent at once when that mail type is on auto)
app.post('/api/movements/:id/mail-vendor', need('purchases.create'), (req, res) => {
  const db = store.get();
  const m = db.movements.find((x) => x.id === req.params.id);
  if (!m || m.type !== 'Purchase') return res.status(404).json({ error: 'Purchase order not found' });
  if (m.status === 'Cancelled') return res.status(400).json({ error: 'This order is cancelled.' });
  const open = (db.mails || []).find((x) => x.type === 'vendorPo' && x.ref?.id === m.id && ['Draft', 'Queued', 'Failed'].includes(x.status));
  if (open) {
    if (!open.manuallyEdited && open.status !== 'Queued') {
      const t = mail.TEMPLATES.vendorPo(db, { movement: m });
      open.to = [...new Set((t.to || []).map((s) => String(s || '').trim().toLowerCase()).filter(validEmail))];
      open.cc = [...new Set((t.cc || []).map((s) => String(s || '').trim().toLowerCase()).filter(validEmail))].filter((x) => !open.to.includes(x));
      open.subject = t.subject;
      open.body = t.body;
      open.warning = t.missing || '';
      store.save();
    }
    return res.json(open);
  }
  const ml = mail.createMail(db, 'vendorPo', { movement: m }, { kind: 'movement', id: m.id, docNo: m.docNo }, req.user);
  store.audit(req.user, 'mail', 'movement', m.docNo, `Vendor PO mail ${ml.id} (${ml.status})`);
  store.save();
  res.json(ml);
});

// what happens when a mail is sent (by Graph or marked sent)
mail.setOnSent((db, ml, user) => {
  if (ml.type === 'vendorPo' && ml.ref?.id) {
    const m = db.movements.find((x) => x.id === ml.ref.id);
    if (m) {
      m.mailedAt = ml.sentAt;
      if (m.status === 'Draft') {
        m.status = 'Ordered';
        m.orderedAt = ml.sentAt;
      }
      note(m, user, 'PO mailed to vendor', ml.method);
      store.audit(user, 'mail', 'movement', m.docNo, `PO mailed to vendor (${ml.method})`);
    }
  }
});
// ---------- requests ----------
const requestOut = (db, r, { full = false } = {}) => {
  const out = withFulfilment(db, r);
  const s = db.sites.find((x) => x.id === r.siteId);
  const c = (s?.contracts || []).find((x) => x.code === r.contractCode);
  const lc = requestLifecycle(db, out);
  const base = { ...out, siteName: s?.name || '', customerName: s?.customerName || '', contractName: c?.name || '', stage: lc.stage, sla: lc.sla, ageDays: lc.ageDays, waitingOn: lc.waitingOn, closedAt: lc.closedAt };
  if (!full) return { ...base, history: undefined };
  return { ...base, steps: lc.steps, mails: mailsFor(db, 'request', r.id), attachments: (db.documents || []).filter((d) => d.refKind === 'request' && d.refId === r.id && !d.deletedAt).length, deliveries: out.deliveries.map((d) => ({ ...d, ack: db.movements.find((m) => m.id === d.id)?.ack || null })) };
};
function findRequest(req, res) {
  const db = store.get();
  const r = db.requests.find((x) => x.id === req.params.id);
  if (!r) {
    res.status(404).json({ error: 'Not found' });
    return null;
  }
  if (!auth.requestInScope(auth.scopeOf(db, req.user, req), r)) {
    res.status(403).json({ error: 'You do not have access to this request.', code: 'FORBIDDEN' });
    return null;
  }
  return r;
}
app.get('/api/requests', need('requests.view'), (req, res) => {
  const db = store.get();
  const scope = auth.scopeOf(db, req.user, req);
  let list = db.requests.filter((r) => auth.requestInScope(scope, r)).map((r) => requestOut(db, r));
  const { status, siteId, opManager, from, to, stage, kind, mine, sla } = req.query;
  if (status === 'open') list = list.filter((r) => isOpen(r.status) || ['Dispatched', 'Delivered'].includes(r.stage));
  else if (status === 'store') list = list.filter((r) => OPEN_FOR_STORE.includes(r.status));
  else if (status && status !== 'all') list = list.filter((r) => r.status === status);
  if (stage) list = list.filter((r) => r.stage === stage);
  if (kind) list = list.filter((r) => r.kind === kind);
  if (sla === 'breach') list = list.filter((r) => r.sla?.state === 'breach');
  if (mine) list = list.filter((r) => r.createdByUserId === req.user.id);
  if (siteId) list = list.filter((r) => r.siteId === siteId);
  if (req.org) list = list.filter((r) => req.org.has(r.siteId));
  if (req.orgContracts) list = list.filter((r) => req.orgContracts.has(String(r.contractCode || '').toLowerCase()));
  if (opManager) list = list.filter((r) => r.opManager === opManager);
  if (from) list = list.filter((r) => r.date >= from);
  if (to) list = list.filter((r) => r.date <= to);
  list.sort((a, b) => b.date.localeCompare(a.date) || b.docNo.localeCompare(a.docNo));
  res.json(page(req, res, list.map(({ lines, ...r }) => r)));
});
app.get('/api/requests/:id', need('requests.view'), (req, res) => {
  const r = findRequest(req, res);
  if (r) res.json(requestOut(store.get(), r, { full: true }));
});
app.get('/api/requests/:id/pdf', need('requests.view'), wrap(async (req, res) => {
  const r = findRequest(req, res);
  if (!r) return;
  const db = store.get();
  const buf = await requestPdf(db, r, { stage: requestOut(db, r).stage, withValue: req.can('amounts.view') });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="REQ-${r.docNo}.pdf"`);
  res.end(buf);
}));
function fillRequestHierarchy(db, body) {
  const site = db.sites.find((s) => s.id === body.siteId);
  if (site) {
    body.customerCode = site.customerCode || '';
    const c = (site.contracts || []).find((x) => x.code === body.contractCode);
    if (body.contractCode && !c) return 'The chosen contract does not belong to this site.';
    if (!body.opManager) body.opManager = c?.opManager || site.opManager || '';
  }
  return null;
}
const ref = (r) => ({ kind: 'request', id: r.id, docNo: r.docNo });
// may this user approve this request? approve permission (or approver flag) and the request in their scope
const canApproveReq = (db, req, r) => req.can('requests.approve') && auth.requestInScope(auth.scopeOf(db, req.user, req), r);

app.post('/api/requests', need('requests.create'), (req, res) => {
  const db = store.get();
  const body = cleanRequest(db, req.body || {});
  const err = validateRequest(db, body) || fillRequestHierarchy(db, body);
  if (err) return res.status(400).json({ error: err });
  if (body.requesterEmail && !validEmail(body.requesterEmail)) return res.status(400).json({ error: 'Requester e-mail is not valid.' });
  if (!inScope(req, body.siteId)) return res.status(403).json({ error: 'This site is not one of your sites.', code: 'FORBIDDEN' });
  if (body.date > localDate()) return res.status(400).json({ error: 'The request date cannot be in the future.' });
  // employees on the lines must belong to the request's site
  const empSite = new Map(db.employees.map((e) => [e.id, e.siteId]));
  if (body.lines.some((l) => l.employeeId && empSite.get(l.employeeId) !== body.siteId)) return res.status(400).json({ error: 'Every employee on the request must belong to the chosen site.' });
  // site users raise for themselves; the help desk raises on behalf of a site
  if (!req.can('requests.process')) {
    body.requesterName ||= req.user.name;
    body.requesterEmail ||= validEmail(req.user.email) ? req.user.email : '';
    body.requesterRole ||= req.user.role;
    body.channel ||= 'App';
  } else body.channel ||= 'Mail';
  const now = new Date().toISOString();
  const need_ = approvalRequired(db, body.siteId);
  const r = { id: store.nextId('R'), docNo: store.nextDocNo('Request', body.date), ...body, createdBy: req.user.name, createdByUserId: req.user.id, createdByRole: req.user.role, createdAt: now, updatedAt: now, history: [] };
  const selfApprove = need_.required && canApproveReq(db, req, r);
  if (!need_.required) r.approval = { required: false, state: 'NotRequired', mode: need_.mode, source: need_.source };
  else if (selfApprove) r.approval = { required: true, state: 'Approved', by: req.user.name, byUserId: req.user.id, at: now, remark: 'Raised by an approver', mode: need_.mode, source: need_.source };
  else r.approval = { required: true, state: 'Pending', mode: need_.mode, source: need_.source };
  // raised by the stores themselves: accepted at once
  if (req.can('requests.process') && req.user.role !== ROLE.ADMIN && r.approval.state !== 'Pending') r.accepted = { by: req.user.name, at: now, remark: 'Raised by the stores' };
  note(r, req.user, 'Raised', `${r.kind}${r.joiningDate ? `, joining ${r.joiningDate}` : ''}`);
  db.requests.push(r);
  if (r.approval.state === 'Pending') mail.createMail(db, 'omApproval', { request: r }, ref(r), req.user);
  else mail.createMail(db, 'storeRequest', { request: r }, ref(r), req.user);
  store.audit(req.user, 'create', 'request', r.docNo, `${r.kind}: ${r.lines.reduce((a, l) => a + l.qty, 0)} pcs, approval ${r.approval.state}`);
  store.save();
  res.json(requestOut(db, r, { full: true }));
});
app.put('/api/requests/:id', need('requests.create', 'requests.process'), (req, res) => {
  const db = store.get();
  const r = findRequest(req, res);
  if (!r) return;
  const cur = withFulfilment(db, r);
  if (r.cancelled) return res.status(400).json({ error: 'A cancelled request cannot be edited.' });
  if (cur.status === 'Rejected') return res.status(400).json({ error: 'A rejected request cannot be edited. Raise a new request.' });
  if (!req.can('requests.process') && cur.deliveries.some((d) => d.status !== 'Cancelled')) return res.status(400).json({ error: 'The stores have already issued against this request. Ask the stores to change it.' });
  const body = cleanRequest(db, { ...r, ...req.body });
  if (req.body?.siteId && req.body.siteId !== r.siteId && !req.body?.opManager) body.opManager = '';
  const err = validateRequest(db, body) || fillRequestHierarchy(db, body);
  if (err) return res.status(400).json({ error: err });
  if (!inScope(req, body.siteId)) return res.status(403).json({ error: 'This site is not one of your sites.', code: 'FORBIDDEN' });
  const linesChanged = JSON.stringify(body.lines) !== JSON.stringify(r.lines) || body.siteId !== r.siteId;
  Object.assign(r, body, { updatedAt: new Date().toISOString(), updatedBy: req.user.name });
  // an approved request that changes needs approving again (unless an approver changed it)
  if (r.approval?.required && r.approval.state === 'Approved' && linesChanged && !canApproveReq(db, req, r)) {
    r.approval = { ...r.approval, state: 'Pending', previous: { by: r.approval.by, at: r.approval.at }, by: undefined, at: undefined, remark: undefined };
    mail.createMail(db, 'omApproval', { request: r }, ref(r), req.user);
  }
  note(r, req.user, 'Edited', linesChanged ? 'Items changed' : '');
  store.audit(req.user, 'update', 'request', r.docNo, linesChanged ? 'Edited (items changed)' : 'Edited');
  store.save();
  res.json(requestOut(db, r, { full: true }));
});

app.post('/api/requests/:id/approve', need('requests.approve'), (req, res) => {
  const db = store.get();
  const r = findRequest(req, res);
  if (!r) return;
  if (r.cancelled || r.approval?.state !== 'Pending') return res.status(400).json({ error: `Only a request waiting for approval can be approved (this one is ${withFulfilment(db, r).status}).` });
  r.approval = { ...r.approval, state: 'Approved', by: req.user.name, byUserId: req.user.id, at: new Date().toISOString(), remark: str(req.body?.remark, 500) };
  note(r, req.user, 'Approved', r.approval.remark);
  mail.createMail(db, 'approvalResult', { request: r }, ref(r), req.user);
  mail.createMail(db, 'storeRequest', { request: r }, ref(r), req.user);
  store.audit(req.user, 'approve', 'request', r.docNo, r.approval.remark);
  store.save();
  res.json(requestOut(db, r, { full: true }));
});
app.post('/api/requests/:id/reject', need('requests.approve'), (req, res) => {
  const db = store.get();
  const r = findRequest(req, res);
  if (!r) return;
  const reason = str(req.body?.reason, 500);
  if (reason.length < 3) return res.status(400).json({ error: 'Please give a reason for rejecting.' });
  if (r.cancelled || r.approval?.state !== 'Pending') return res.status(400).json({ error: 'Only a request waiting for approval can be rejected.' });
  r.approval = { ...r.approval, state: 'Rejected', by: req.user.name, byUserId: req.user.id, at: new Date().toISOString(), reason };
  note(r, req.user, 'Rejected', reason);
  mail.createMail(db, 'approvalResult', { request: r }, ref(r), req.user);
  store.audit(req.user, 'reject', 'request', r.docNo, reason);
  store.save();
  res.json(requestOut(db, r, { full: true }));
});
// the stores / help desk take the request on (starts the dispatch SLA)
app.post('/api/requests/:id/accept', need('requests.process'), (req, res) => {
  const db = store.get();
  const r = findRequest(req, res);
  if (!r) return;
  const f = withFulfilment(db, r);
  if (r.cancelled || f.status === 'Rejected') return res.status(400).json({ error: 'This request is closed.' });
  if (r.approval?.state === 'Pending') return res.status(400).json({ error: 'The request is still waiting for approval.' });
  if (r.accepted) return res.status(400).json({ error: `Already accepted by ${r.accepted.by}.` });
  r.accepted = { by: req.user.name, byUserId: req.user.id, at: new Date().toISOString(), remark: str(req.body?.remark, 300), expectedDispatch: isDate(req.body?.expectedDispatch) ? req.body.expectedDispatch : null };
  note(r, req.user, 'Accepted by stores', r.accepted.remark);
  store.audit(req.user, 'accept', 'request', r.docNo, r.accepted.remark);
  store.save();
  res.json(requestOut(db, r, { full: true }));
});
app.post('/api/requests/:id/cancel', need('requests.create', 'requests.process'), (req, res) => {
  const db = store.get();
  const r = findRequest(req, res);
  if (!r) return;
  if (r.cancelled) return res.status(400).json({ error: 'Already cancelled.' });
  const cur = withFulfilment(db, r);
  if (!req.can('requests.process') && cur.deliveries.some((d) => d.status !== 'Cancelled')) return res.status(400).json({ error: 'The stores have already issued against this request.' });
  r.cancelled = true;
  r.cancelledAt = new Date().toISOString();
  r.cancelledBy = req.user.name;
  r.cancelReason = str(req.body?.reason, 500);
  note(r, req.user, 'Cancelled', r.cancelReason);
  store.audit(req.user, 'status', 'request', r.docNo, `Cancelled${r.cancelReason ? ': ' + r.cancelReason : ''}`);
  store.save();
  res.json(requestOut(db, r, { full: true }));
});
app.post('/api/requests/:id/reopen', need('requests.process'), (req, res) => {
  const db = store.get();
  const r = findRequest(req, res);
  if (!r) return;
  r.cancelled = false;
  note(r, req.user, 'Reopened');
  store.audit(req.user, 'status', 'request', r.docNo, 'Reopened');
  store.save();
  res.json(requestOut(db, r, { full: true }));
});

// approvals inbox
app.get('/api/approvals', need('requests.approve'), (req, res) => {
  const db = store.get();
  const scope = auth.scopeOf(db, req.user, req);
  const state = req.query.state || 'Pending';
  let list = db.requests.filter((r) => r.approval?.required && auth.requestInScope(scope, r));
  if (state !== 'all') list = list.filter((r) => !r.cancelled && r.approval.state === state);
  res.json(list.map((r) => requestOut(db, r)).sort((a, b) => (a.approval.state === 'Pending' ? a.createdAt.localeCompare(b.createdAt) : b.createdAt.localeCompare(a.createdAt))));
});
// ---------- mail outbox and log ----------
// mails.manage: every mail (the Outbox). mails.view: the user's own mails (they sent or receive them), read-only.
const mailMine = (req, m) => [...(m.to || []), ...(m.cc || [])].includes(String(req.user.email).toLowerCase()) || m.createdBy === req.user.name || m.queuedBy === req.user.name;
// v4.1: mails that carry stock figures (reorder digest) or PO prices are never shown to a role without stock.view
const STOCK_MAILS = ['rolDigest', 'vendorPo'];
const mailVisible = (req, m) => (!STOCK_MAILS.includes(m.type) || req.can('stock.view')) && (req.can('mails.manage') || (req.can('mails.view') && mailMine(req, m)));
app.get('/api/mails', need('mails.manage', 'mails.view'), (req, res) => {
  let list = (store.get().mails || []).filter((m) => mailVisible(req, m));
  const { status, type, q } = req.query;
  if (status === 'outbox') list = list.filter((m) => ['Draft', 'Queued', 'Sending', 'Failed'].includes(m.status));
  else if (status) list = list.filter((m) => m.status === status);
  if (type) list = list.filter((m) => m.type === type);
  if (q) {
    const s = String(q).toLowerCase();
    list = list.filter((m) => [m.subject, m.ref?.docNo, ...m.to, ...m.cc].some((v) => String(v || '').toLowerCase().includes(s)));
  }
  res.json(page(req, res, list.map(({ body, history, ...m }) => ({ ...m, label: mail.MAIL_LABELS[m.type] || m.type }))));
});
app.get('/api/mails/:id', need('mails.manage', 'mails.view'), (req, res) => {
  const m = (store.get().mails || []).find((x) => x.id === req.params.id);
  if (!m || !mailVisible(req, m)) return res.status(404).json({ error: 'Not found' });
  res.json({ ...m, label: mail.MAIL_LABELS[m.type] || m.type, canSend: config.mailProvider === 'graph' && req.can('mails.manage'), canManage: req.can('mails.manage') });
});
app.put('/api/mails/:id', need('mails.manage'), (req, res) => {
  const db = store.get();
  const m = (db.mails || []).find((x) => x.id === req.params.id);
  if (!m) return res.status(404).json({ error: 'Not found' });
  if (!['Draft', 'Failed'].includes(m.status)) return res.status(400).json({ error: 'Only drafts and failed mails can be edited.' });
  const list = (v) => (Array.isArray(v) ? v : String(v || '').split(/[,;\s]+/)).map((s) => String(s).trim()).filter(Boolean);
  const b = req.body || {};
  const to = b.to !== undefined ? list(b.to) : m.to;
  const cc = b.cc !== undefined ? list(b.cc) : m.cc;
  const bad = [...to, ...cc].filter((x) => !validEmail(x));
  if (bad.length) return res.status(400).json({ error: `Not valid e-mail: ${bad.join(', ')}` });
  if (to.length + cc.length > 50) return res.status(400).json({ error: 'At most 50 recipients.' });
  m.to = to;
  m.cc = cc;
  if (b.subject !== undefined) m.subject = str(b.subject, 300);
  if (b.body !== undefined) m.body = String(b.body).slice(0, 50000);
  m.manuallyEdited = true;
  m.history.push({ at: new Date().toISOString(), by: req.user.name, what: 'Edited' });
  store.save();
  res.json(m);
});
app.post('/api/mails/:id/send', need('mails.manage'), wrap(async (req, res) => {
  const db = store.get();
  const m = (db.mails || []).find((x) => x.id === req.params.id);
  if (!m) return res.status(404).json({ error: 'Not found' });
  if (m.status === 'Sent') return res.status(400).json({ error: 'Already sent.' });
  if (store.isServerless()) {
    // sent by the adapter once this request's data is written (never twice)
    if (config.mailProvider !== 'graph') return res.status(400).json({ error: 'This server cannot send mail (MAIL_PROVIDER=outbox).' });
    if (!m.to.length) return res.status(400).json({ error: 'Add at least one recipient.' });
    m.status = 'Queued';
    m.queuedBy = req.user.name;
    mail.queueAfterCommit(m.id);
    store.save();
    return res.json(m);
  }
  await mail.sendMail(db, m.id, req.user);
  res.json(m);
}));
app.post('/api/mails/:id/mark-sent', need('mails.manage'), (req, res) => {
  const db = store.get();
  const method = ['Outlook (mailto)', 'Copied', 'Marked as sent'].includes(req.body?.method) ? req.body.method : 'Marked as sent';
  try {
    const m = mail.markSent(db, req.params.id, req.user, method);
    store.save();
    res.json(m);
  } catch (e) {
    res.status(e.status || 400).json({ error: e.message });
  }
});
app.post('/api/mails/:id/discard', need('mails.manage'), (req, res) => {
  const db = store.get();
  const m = (db.mails || []).find((x) => x.id === req.params.id);
  if (!m) return res.status(404).json({ error: 'Not found' });
  if (m.status === 'Sent') return res.status(400).json({ error: 'A sent mail cannot be discarded.' });
  m.status = 'Discarded';
  m.history.push({ at: new Date().toISOString(), by: req.user.name, what: 'Discarded' });
  store.save();
  res.json(m);
});
app.get('/api/mails/:id/attachment/:n', need('mails.manage', 'mails.view'), wrap(async (req, res) => {
  const db = store.get();
  const ml = (db.mails || []).find((x) => x.id === req.params.id);
  if (!ml || !mailVisible(req, ml)) return res.status(404).json({ error: 'Attachment not found' });
  const a = ml.attachments?.[Number(req.params.n)];
  const m = a && db.movements.find((x) => x.id === a.refId);
  if (!m) return res.status(404).json({ error: 'Attachment not found' });
  const variant = req.can('amounts.view') ? a.variant : 'site';
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${pdfName(m, variant)}"`);
  res.end(await pdfFor(db, m, { variant, withValue: req.can('amounts.view') }));
}));

// ---------- reorder (ROL) ----------
app.get('/api/reorder', stockOnly, need('reorder.view'), (req, res) => res.json(reorderList(store.get())));
app.post('/api/reorder/create-pos', stockOnly, need('reorder.create'), (req, res) => {
  const db = store.get();
  const lines = (req.body?.lines || []).filter((l) => l.itemId && Number(l.qty) > 0);
  if (!lines.length) return res.status(400).json({ error: 'Choose at least one item with a quantity.' });
  const list = reorderList(db);
  const coveredIds = new Set(list.covered.map((r) => r.itemId));
  const errors = [];
  const byVendor = new Map();
  for (const l of lines) {
    const it = db.items.find((i) => i.id === l.itemId);
    if (!it) { errors.push('An item no longer exists.'); continue; }
    if (coveredIds.has(it.id)) { errors.push(`${it.name} ${it.variant || ''} size ${it.size} already has an open PO.`); continue; }
    if (!Number.isInteger(Number(l.qty))) { errors.push(`${it.name} size ${it.size}: quantity must be a whole number.`); continue; }
    const vendorId = l.vendorId || it.defaultVendorId;
    if (!vendorId || !db.vendors.some((v) => v.id === vendorId)) { errors.push(`${it.name} ${it.variant || ''} size ${it.size} has no vendor. Assign a default vendor first.`); continue; }
    const price = req.can('items.price') && l.unitPrice !== undefined && l.unitPrice !== '' && Number(l.unitPrice) >= 0 ? Number(l.unitPrice) : Number(it.unitPrice) || 0;
    const g = byVendor.get(vendorId) || [];
    g.push({ itemId: it.id, qty: Number(l.qty), unitPrice: price, employeeId: null });
    byVendor.set(vendorId, g);
  }
  if (errors.length) return res.status(400).json({ error: 'Some lines cannot be ordered.', details: errors });
  const now = new Date().toISOString();
  const today = localDate();
  const mailNow = !!req.body?.mailNow && req.can('purchases.create');
  const created = [];
  for (const [vendorId, ls] of byVendor) {
    const m = { id: store.nextId('M'), docNo: store.nextDocNo('Purchase', today), type: 'Purchase', date: today, status: 'Draft', vendorId, rol: true, rolTriggeredAt: now, receipts: [], lines: ls, remarks: 'Raised from the reorder list', createdBy: req.user.name, createdByUserId: req.user.id, createdAt: now, updatedAt: now, history: [] };
    note(m, req.user, 'Raised from reorder list', `${ls.length} SKUs`);
    db.movements.push(m);
    const ml = mailNow ? mail.createMail(db, 'vendorPo', { movement: m }, { kind: 'movement', id: m.id, docNo: m.docNo }, req.user) : null;
    created.push({ ...withTotals(db, m), ...(ml ? { mail: { id: ml.id, poId: m.id, docNo: m.docNo, status: ml.status, warning: ml.warning || '', to: ml.to, subject: ml.subject } } : {}) });
    store.audit(req.user, 'create', 'movement', m.docNo, `ROL draft PO, ${ls.length} SKUs`);
  }
  store.save();
  res.json(created);
});
app.post('/api/reorder/mail-pos', need('purchases.create'), (req, res) => {
  const db = store.get();
  const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
  if (!ids.length) return res.status(400).json({ error: 'Select at least one purchase order.' });
  const mails = [];
  for (const id of ids) {
    const m = db.movements.find((x) => x.id === id && x.type === 'Purchase' && x.status !== 'Cancelled');
    if (!m) continue;
    let ml = (db.mails || []).find((x) => x.type === 'vendorPo' && x.ref?.id === m.id && ['Draft', 'Queued', 'Failed'].includes(x.status));
    if (!ml) ml = mail.createMail(db, 'vendorPo', { movement: m }, { kind: 'movement', id: m.id, docNo: m.docNo }, req.user);
    mails.push({ id: ml.id, poId: m.id, docNo: m.docNo, status: ml.status, warning: ml.warning || '', to: ml.to, subject: ml.subject });
  }
  if (mails.length) {
    store.audit(req.user, 'mail', 'movement', '-', `Prepared vendor mails for ${mails.length} PO(s)`);
    store.save();
  }
  res.json({ mails });
});
function runRolCheck(db, user = null) {
  const list = reorderList(db);
  const today = localDate();
  db.meta.rolCheck = { date: today, at: new Date().toISOString(), count: list.summary.count, stockouts: list.summary.stockouts, estCost: list.summary.estCost };
  let ml = null;
  if (db.settings.mail?.rolDigest && list.summary.count > 0) ml = mail.createMail(db, 'rolDigest', { list }, { kind: 'reorder', id: today, docNo: `ROL ${today}` }, user);
  store.audit(user, 'rol', 'system', '-', `Daily ROL check: ${list.summary.count} SKUs${ml ? `, digest ${ml.id}` : ''}`);
  store.save();
  return { ...db.meta.rolCheck, mail: ml && { id: ml.id, status: ml.status } };
}
app.post('/api/reorder/run-check', adminOnly, (req, res) => res.json(runRolCheck(store.get(), req.user)));

// ---------- inventory budget ----------
app.get('/api/inventory-budget', stockOnly, need('dashboard.view', 'budgets.view'), (req, res) => res.json(inventoryBudget(store.get())));

// ---------- badges (menu counts), stock & reports ----------
app.get('/api/badges', (req, res) => {
  const db = store.get();
  const scope = auth.scopeOf(db, req.user, req);
  const reqs = req.can('requests.view') ? db.requests.filter((r) => auth.requestInScope(scope, r)).map((r) => withFulfilment(db, r)) : [];
  const mv = db.movements.filter((m) => auth.movementInScope(scope, m));
  const out = {
    pendingRequests: req.can('requests.process') ? reqs.filter((r) => OPEN_FOR_STORE.includes(r.status)).length : reqs.filter((r) => isOpen(r.status)).length,
    pendingApprovals: req.can('requests.approve') ? reqs.filter((r) => r.status === 'Pending OM Approval').length : 0,
    openPOs: req.can('purchases.view') ? db.movements.filter((m) => m.type === 'Purchase' && (calc.PO_OPEN.includes(m.status) || m.status === 'Draft')).length : 0,
    pendingDeliveries: req.can('deliveries.create') ? db.movements.filter((m) => m.type === 'Delivery' && m.status === 'Pending').length : 0,
    ackPending: req.can('deliveries.acknowledge', 'deliveries.create') ? mv.filter((m) => awaitingAck(db, m)).length : 0,
    returnsPending: req.can('returns.receive', 'returns.view') ? mv.filter((m) => m.type === 'Return' && m.status === 'Pending').length : 0,
    outbox: req.can('mails.manage') ? (db.mails || []).filter((m) => ['Draft', 'Failed', 'Queued'].includes(m.status)).length : 0,
    reorder: req.can('reorder.view') && req.can('stock.view') ? reorderList(db).summary.count : 0,
    reminders: reminders.forUser(db, req.user, req.viewAs).filter((r) => r.state === 'active').length,
  };
  const st = store.storageStatus();
  if (req.user.role === ROLE.ADMIN && (st.conflict || st.lastError)) out.storage = { conflict: st.conflict, lastError: st.lastError };
  res.json(out);
});
app.get('/api/stock', stockOnly, (req, res) => res.json(calc.computeStock(store.get())));
app.get('/api/stock/as-of', stockOnly, need('adjustments.create'), (req, res) => {
  const date = String(req.query.date || localDate());
  if (!isDate(date)) return res.status(400).json({ error: 'Enter a valid date.' });
  res.json(calc.onHandAtDate(store.get(), date));
});
app.get('/api/stock/:itemId/ledger', stockOnly, (req, res) => res.json(calc.itemLedger(store.get(), req.params.itemId)));
app.get('/api/dashboard', need('dashboard.view'), (req, res) => {
  const db = store.get();
  const d = dashboard(db, { ...req.query, siteIds: viewSites(req) });
  const rol = reorderList(db);
  const rolRows = d.category ? rol.rows.filter((r) => r.category === d.category) : rol.rows;
  d.kpis.rol = d.category
    ? {
        count: rolRows.length,
        stockouts: rolRows.filter((r) => r.onHand <= 0).length,
        low: rolRows.filter((r) => r.onHand > 0).length,
        covered: rol.covered.filter((r) => r.category === d.category).length,
        noVendor: rolRows.filter((r) => !r.vendorId).length,
        qty: rolRows.reduce((a, r) => a + r.suggestedQty, 0),
        estCost: rolRows.reduce((a, r) => a + r.estCost, 0),
        top: rolRows.slice(0, 8),
      }
    : { ...rol.summary, top: rol.rows.slice(0, 8) };
  const scope = auth.scopeOf(db, req.user, req);
  const siteMap = new Map(db.sites.map((s) => [s.id, s]));
  const matchesSiteDim = (rec) => {
    const s = siteMap.get(rec.siteId);
    if (d.customerCode && (rec.customerCode || s?.customerCode) !== d.customerCode) return false;
    if (d.siteId && rec.siteId !== d.siteId) return false;
    if (req.org && !req.org.has(rec.siteId)) return false;
    const om = rec.opManager || s?.opManager || '';
    if (d.opManager && om !== d.opManager) return false;
    return true;
  };
  const reqs = db.requests.filter((r) => auth.requestInScope(scope, r) && matchesSiteDim(r)).map((r) => requestOut(db, r));
  const fromDate = d.period.fromDate, toDate = d.period.toDate;
  d.kpis.approvals = {
    pendingApproval: reqs.filter((r) => r.status === 'Pending OM Approval').length,
    withStore: reqs.filter((r) => OPEN_FOR_STORE.includes(r.status)).length,
    rejected: reqs.filter((r) => r.status === 'Rejected' && r.date >= fromDate && r.date <= toDate).length,
    approved: reqs.filter((r) => r.approval?.state === 'Approved' && r.date >= fromDate && r.date <= toDate).length,
    oldestPending: reqs.filter((r) => r.status === 'Pending OM Approval').map((r) => r.date).sort()[0] || null,
    slaBreaches: reqs.filter((r) => r.sla?.state === 'breach').length,
    list: reqs.filter((r) => isOpen(r.status)).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 50).map((r) => ({ id: r.id, docNo: r.docNo, date: r.date, siteName: r.siteName, opManager: r.opManager, requesterName: r.requesterName, status: r.status, stage: r.stage, sla: r.sla, requestedQty: r.requestedQty, remainingQty: r.remainingQty })),
  };
  const ackPend = db.movements.filter((m) => awaitingAck(db, m) && auth.movementInScope(scope, m) && matchesSiteDim(m));
  d.kpis.lifecycle = {
    ackPending: ackPend.length,
    ackOverdue: ackPend.filter((m) => movementLifecycle(db, m).sla?.state === 'breach').length,
    returnsPending: db.movements.filter((m) => m.type === 'Return' && m.status === 'Pending' && auth.movementInScope(scope, m) && matchesSiteDim(m)).length,
  };
  const ib = inventoryBudget(db);
  d.kpis.inventoryBudget = {
    stockValue: ib.stockValue, cap: ib.cap, utilisation: ib.utilisation, status: ib.status,
    targetStockUnit: ib.targetStockUnit, targetStockDays: ib.targetStockDays, targetMonths: ib.targetMonths,
    daysCover: ib.daysCover, monthsCover: ib.monthsCover, manualCap: ib.manualCap,
    avgMonthlyIssue: ib.avgMonthlyIssue, avgDailyIssue: ib.avgDailyIssue, basis: ib.basis,
    flagged: ib.reasons.filter((x) => x.flag).length,
  };
  // v4.1: without stock.view the dashboard carries no inventory at all (cards, low / out counts, reorder, stock value)
  if (!req.can('stock.view')) {
    delete d.kpis.stock;
    delete d.kpis.rol;
    delete d.kpis.inventoryBudget;
    if (d.kpis.alerts) { delete d.kpis.alerts.low; delete d.kpis.alerts.out; }
    delete d.stockByCategory;
    delete d.lowStock;
  }
  res.json(d);
});
app.get('/api/budgets', need('budgets.view'), (req, res) => {
  res.json(budgets(store.get(), { ...req.query, siteIds: viewSites(req), contractCodes: req.orgContracts }));
});
app.get('/api/reports/sites', need('reports.view'), (req, res) => {
  const scope = viewSites(req);
  res.json(calc.siteConsumption(store.get(), req.query.from, req.query.to).filter((r) => !scope || scope.has(r.siteId)));
});
app.get('/api/reports/monthly', need('reports.view'), (req, res) => res.json(calc.monthly(store.get(), req.query.from, req.query.to, viewSites(req))));
app.get('/api/reports/vendors', need('reports.view'), (req, res) => res.json(calc.vendorPurchases(store.get(), req.query.from, req.query.to)));
app.get('/api/reports/items', need('reports.view'), (req, res) => res.json(calc.itemConsumption(store.get(), req.query.from, req.query.to, viewSites(req))));
const findEmployee = (req, res) => {
  const e = store.get().employees.find((x) => x.id === req.params.id);
  if (!e) { res.status(404).json({ error: 'Not found' }); return null; }
  if (!inScope(req, e.siteId)) { res.status(403).json({ error: 'This employee is not at one of your sites.', code: 'FORBIDDEN' }); return null; }
  return e;
};
app.get('/api/employees/:id/history', need('employees.view'), (req, res) => {
  if (findEmployee(req, res)) res.json(calc.employeeHistory(store.get(), req.params.id));
});
app.get('/api/employees/:id/entitlement', need('employees.view'), (req, res) => {
  const e = findEmployee(req, res);
  if (e) res.json(entitlementOf(store.get(), e));
});
// employees with entitlement summary (Employees page, HR home)
app.get('/api/people', need('employees.view'), (req, res) => {
  const db = store.get();
  let list = db.employees.filter((e) => inScope(req, e.siteId));
  if (req.query.siteId) list = list.filter((e) => e.siteId === req.query.siteId);
  const site = new Map(db.sites.map((s) => [s.id, s.name]));
  res.json(employeesWithEntitlement(db, list).map((e) => ({ ...e, siteName: site.get(e.siteId) || '' })));
});

// ---------- audit log ----------
app.get('/api/audit', need('audit.view'), (req, res) => {
  let list = store.get().audit;
  const { q, entity, user, action, from, to } = req.query;
  if (entity) list = list.filter((a) => a.entity === entity);
  if (user) list = list.filter((a) => a.user === user);
  if (action) list = list.filter((a) => a.action === action);
  if (from) list = list.filter((a) => a.at.slice(0, 10) >= from);
  if (to) list = list.filter((a) => a.at.slice(0, 10) <= to);
  if (q) {
    const s = String(q).toLowerCase();
    list = list.filter((a) => [a.user, a.action, a.entity, a.entityId, a.detail].some((v) => String(v || '').toLowerCase().includes(s)));
  }
  res.setHeader('X-Total-Count', String(list.length));
  res.json(list.slice(Number(req.query.offset) || 0, (Number(req.query.offset) || 0) + Math.min(2000, Number(req.query.limit) || 500)));
});

function registerRows(db, q) {
  let rows = calc.register(db);
  const { kind, category, from, to } = q;
  if (kind) rows = rows.filter((r) => (kind === 'Return' ? r.kind.startsWith('Return') : kind === 'Opening' ? r.kind === 'Opening' : r.kind === kind));
  rows = rows.filter(registerSkuMatch(q));
  if (from) rows = rows.filter((r) => r.date >= from);
  if (to) rows = rows.filter((r) => r.date <= to);
  // v4.2.0: document number and site / vendor filters
  if (q.doc) { const d = String(q.doc).toLowerCase(); rows = rows.filter((r) => `${r.docNo} ${r.ref || ''}`.toLowerCase().includes(d)); }
  if (q.party) { const p = String(q.party).toLowerCase(); rows = rows.filter((r) => String(r.party || '').toLowerCase().includes(p)); }
  // v4.3.0: Segment / BU / Region / customer / site filter: only the lines of those sites (issues and returns)
  if (q._org) rows = rows.filter((r) => r.siteId && q._org.has(r.siteId));
  if (q.q) {
    const s = String(q.q).toLowerCase();
    rows = rows.filter((r) => [r.docNo, r.ref, r.party, r.item, r.sku, r.size].some((v) => String(v || '').toLowerCase().includes(s)));
  }
  return rows;
}
app.get('/api/register', stockOnly, need('register.view'), (req, res) => res.json(page(req, res, registerRows(store.get(), { ...req.query, _org: req.org }))));
/** v4.2.0: SKU filters of the register (category, SKU, item, size) */
function registerSkuMatch(q) {
  return (r) => (!q.category || r.category === q.category) && (!q.sku || r.sku === q.sku) && (!q.itemId || r.itemId === q.itemId)
    && (!q.item || r.item === q.item) && (!q.size || String(r.size) === String(q.size));
}
// v4.2.0: opening and closing stock of the SKUs in the register filter (sum of each SKU's running balance on the day
// before "from" and on "to"), so the page can show opening + in - out = closing.
app.get('/api/register/balances', stockOnly, need('register.view'), (req, res) => {
  const db = store.get();
  const q = req.query;
  const match = registerSkuMatch(q);
  const price = new Map(db.items.map((i) => [i.id, Number(i.unitPrice) || 0]));
  const open = new Map(), close = new Map();
  for (const r of calc.register(db)) {
    if (!match(r)) continue;
    if (q.from && r.date < q.from) open.set(r.itemId, r.balance);
    if (!q.to || r.date <= q.to) close.set(r.itemId, r.balance);
  }
  const sum = (m) => [...m.values()].reduce((a, b) => a + b, 0);
  const val = (m) => [...m.entries()].reduce((a, [id, b]) => a + Math.max(0, b) * (price.get(id) || 0), 0);
  res.json({ opening: q.from ? sum(open) : 0, closing: sum(close), openingValue: q.from ? val(open) : 0, closingValue: val(close), skus: new Set([...open.keys(), ...close.keys()]).size });
});

// ---------- stock count (creates one adjustment for the differences) ----------
app.post('/api/stock/count', stockOnly, need('adjustments.create'), (req, res) => {
  const db = store.get();
  const { counts = {}, date = localDate(), reason = 'Physical count', remarks = '' } = req.body || {};
  const d = date || localDate();
  if (!isDate(d) || d > localDate()) {
    return res.status(400).json({ error: 'Enter a valid count date (not in the future).' });
  }
  const { onHand } = calc.onHandAtDate(db, d);
  const items = new Map(db.items.map((i) => [i.id, i]));
  const lines = [];
  for (const [itemId, counted] of Object.entries(counts)) {
    if (counted === '' || counted === null || counted === undefined) continue;
    const n = Number(counted);
    if (!Number.isInteger(n) || n < 0) return res.status(400).json({ error: 'Counted quantities must be whole numbers (0 or more).' });
    const it = items.get(itemId);
    if (!it) continue;
    const diff = n - (onHand[itemId] || 0);
    if (diff) lines.push({ itemId, qty: diff, unitPrice: it.unitPrice || 0, employeeId: null });
  }
  if (!lines.length) return res.status(400).json({ error: 'No differences to post. Counted quantities match the system on that date.' });
  const now = new Date().toISOString();
  const m = { id: store.nextId('M'), docNo: store.nextDocNo('Adjustment', d), type: 'Adjustment', date: d, status: 'Posted', reason: str(reason, 100), remarks: str(remarks, 500), lines, createdBy: req.user.name, createdByUserId: req.user.id, createdAt: now, updatedAt: now, history: [] };
  note(m, req.user, 'Posted', `${reason} on ${d}`);
  db.movements.push(m);
  store.audit(req.user, 'create', 'movement', m.docNo, `${reason} (${d}): ${lines.length} items adjusted`);
  store.save();
  res.json(withTotals(db, m));
});
// ---------- settings ----------
// everyone gets what the UI needs to work (company name, DC rules, SLA, catalogue, request channels, roles);
// admins get everything.
const PUBLIC_SETTINGS = ['companyName', 'companyAddress', 'companyGstin', 'companyPhone', 'companyEmail', 'pdf', 'approvalDefault', 'allowNegativeStock', 'budgetPerHead', 'rateTable', 'rateMode', 'categories', 'sizeSets', 'entitlements', 'sla'];
app.get('/api/settings', (req, res) => {
  const db = store.get();
  const base = { ...publicConfig(), schema: db.meta.schema, requestChannels: REQUEST_CHANNELS, requestKinds: REQUEST_KINDS, roles: roleNames(db), dc: { ...(db.settings.dc || {}), statementDefault: DC_STATEMENT } };
  if (req.user.role !== ROLE.ADMIN || req.viewAs) return res.json({ ...Object.fromEntries(PUBLIC_SETTINGS.map((k) => [k, db.settings[k]])), ...base, sla: slaOf(db) });
  res.json({
    ...db.settings, ...base, sla: slaOf(db), dataDir: store.DATA_DIR(), storageStatus: store.storageStatus(), mailLabels: mail.MAIL_LABELS,
    counts: { items: db.items.length, sites: db.sites.length, customers: db.customers.length, vendors: db.vendors.length, employees: db.employees.length, users: db.users.length, requests: db.requests.length, movements: db.movements.length, mails: (db.mails || []).length, documents: (db.documents || []).length, reminders: (db.reminders || []).filter((r) => !r.resolvedAt).length },
    hasDemo: db.movements.some((m) => m.demo), antigravity: importStatus(db), categorySplitInfo: categorySplit(db),
    migration: (db.meta.migrations || []).slice(-1)[0] || null, goLive: db.meta.goLive || null, rolCheck: db.meta.rolCheck || null,
  });
});
app.put('/api/settings', adminOnly, (req, res) => {
  const db = store.get();
  const s = db.settings;
  const b = req.body || {};
  for (const k of ['companyName', 'companyAddress', 'companyPhone', 'companyEmail']) if (b[k] !== undefined) s[k] = str(b[k], 300);
  if (b.companyGstin !== undefined) {
    const g = str(b.companyGstin, 15).toUpperCase();
    if (g && !GSTIN_RE.test(g)) return res.status(400).json({ error: 'Company GSTIN is not in the 15-character GSTIN format.' });
    s.companyGstin = g;
  }
  if (b.allowNegativeStock !== undefined) s.allowNegativeStock = !!b.allowNegativeStock;
  if (b.approvalDefault !== undefined) {
    if (!['Mandatory', 'Optional'].includes(b.approvalDefault)) return res.status(400).json({ error: 'Approval must be Mandatory or Optional.' });
    s.approvalDefault = b.approvalDefault;
  }
  if (b.storekeeperEmails !== undefined) {
    const list = (Array.isArray(b.storekeeperEmails) ? b.storekeeperEmails : String(b.storekeeperEmails).split(/[,;\s]+/)).map((x) => String(x).trim()).filter(Boolean);
    const bad = list.filter((x) => !validEmail(x));
    if (bad.length) return res.status(400).json({ error: `Not valid e-mail: ${bad.join(', ')}` });
    s.storekeeperEmails = list;
  }
  if (b.mail) {
    s.mail ||= {};
    if (b.mail.types) for (const [t, v] of Object.entries(b.mail.types)) if (MAIL_TYPES.includes(t)) s.mail.types[t] = { mode: v?.mode === 'auto' ? 'auto' : 'draft' };
    if (b.mail.rolDigest !== undefined) s.mail.rolDigest = !!b.mail.rolDigest;
    if (b.mail.appUrl !== undefined) {
      const u = str(b.mail.appUrl, 300);
      if (u && !/^https?:\/\/[^\s]+$/.test(u)) return res.status(400).json({ error: 'App address must start with https://' });
      s.mail.appUrl = u;
    }
    if (b.mail.signature !== undefined) s.mail.signature = str(b.mail.signature, 500);
  }
  if (b.pdf) {
    s.pdf ||= {};
    if (b.pdf.logo !== undefined) {
      if (b.pdf.logo && !/^data:image\/(png|jpe?g);base64,/i.test(b.pdf.logo)) return res.status(400).json({ error: 'The logo must be a PNG or JPG image.' });
      if (String(b.pdf.logo).length > 700000) return res.status(400).json({ error: 'The logo is too large. Use an image under 500 KB.' });
      s.pdf.logo = b.pdf.logo || '';
    }
    for (const k of ['poTerms', 'dcDeclaration']) if (b.pdf[k] !== undefined) s.pdf[k] = String(b.pdf[k]).slice(0, 4000);
    for (const k of ['dcSignatures', 'poSignatures']) if (b.pdf[k] !== undefined) s.pdf[k] = (Array.isArray(b.pdf[k]) ? b.pdf[k] : String(b.pdf[k]).split('\n')).map((x) => String(x).trim()).filter(Boolean).slice(0, 4);
  }
  if (b.dc) {
    s.dc ||= {};
    if (b.dc.showAmount !== undefined) s.dc.showAmount = !!b.dc.showAmount;
    if (b.dc.ewayThreshold !== undefined) {
      if (!(Number(b.dc.ewayThreshold) >= 0)) return res.status(400).json({ error: 'E-way bill threshold must be a number.' });
      s.dc.ewayThreshold = Number(b.dc.ewayThreshold);
    }
    if (b.dc.statement !== undefined) s.dc.statement = str(b.dc.statement, 600) || DC_STATEMENT;
    if (b.dc.defaultTransporter !== undefined) s.dc.defaultTransporter = str(b.dc.defaultTransporter, 100);
    if (b.dc.companyState !== undefined) s.dc.companyState = str(b.dc.companyState, 60);
  }
  if (b.sla) {
    s.sla = { ...slaOf(db) };
    for (const [k, max] of Object.entries({ approvalHours: 720, acceptHours: 720, dispatchDays: 60, ackDays: 60, returnDays: 60, poGraceDays: 60, joinerLeadDays: 60, budgetWarnPct: 100 })) {
      if (b.sla[k] === undefined) continue;
      const v = Number(b.sla[k]);
      if (!(v >= 0 && v <= max)) return res.status(400).json({ error: `SLA ${k} must be between 0 and ${max}.` });
      s.sla[k] = v;
    }
  }
  if (b.reminders) {
    s.reminders ||= {};
    if (b.reminders.digest !== undefined) s.reminders.digest = !!b.reminders.digest;
    if (b.reminders.digestRoles !== undefined) s.reminders.digestRoles = (b.reminders.digestRoles || []).filter((r) => roleNames(db).includes(r));
  }
  if (b.entitlements !== undefined) {
    if (!Array.isArray(b.entitlements)) return res.status(400).json({ error: 'Entitlements must be a list.' });
    const out = [];
    for (const e of b.entitlements) {
      if (!e?.category) continue;
      if (!(Number(e.qty) > 0 && Number(e.months) > 0 && Number(e.months) <= 60)) return res.status(400).json({ error: `Entitlement for ${e.category}: quantity above 0 and a cycle of 1 to 60 months.` });
      out.push({ category: str(e.category, 60), qty: Math.round(Number(e.qty)), months: Math.round(Number(e.months)) });
    }
    s.entitlements = out;
  }
  if (b.inventoryBudget) {
    const ib = b.inventoryBudget;
    s.inventoryBudget ||= { targetStockUnit: 'days', targetStockDays: 60, targetMonths: 2, manualCap: null, note: '' };
    if (ib.targetStockUnit !== undefined) {
      if (!['days', 'months'].includes(ib.targetStockUnit)) return res.status(400).json({ error: 'Target unit must be days or months.' });
      s.inventoryBudget.targetStockUnit = ib.targetStockUnit;
    }
    if (ib.targetStockDays !== undefined) {
      if (!(Number(ib.targetStockDays) >= 1 && Number(ib.targetStockDays) <= 730)) return res.status(400).json({ error: 'Target cover must be between 1 and 730 days.' });
      s.inventoryBudget.targetStockDays = Math.round(Number(ib.targetStockDays));
      if (ib.targetMonths === undefined) s.inventoryBudget.targetMonths = +(s.inventoryBudget.targetStockDays / 30).toFixed(2);
    }
    if (ib.targetMonths !== undefined) {
      if (!(Number(ib.targetMonths) > 0 && Number(ib.targetMonths) <= 24)) return res.status(400).json({ error: 'Target cover must be between 0 and 24 months.' });
      s.inventoryBudget.targetMonths = Number(ib.targetMonths);
      if (ib.targetStockDays === undefined) s.inventoryBudget.targetStockDays = Math.max(1, Math.round(s.inventoryBudget.targetMonths * 30));
    }
    if (ib.manualCap !== undefined) s.inventoryBudget.manualCap = ib.manualCap === null || ib.manualCap === '' || Number(ib.manualCap) <= 0 ? null : Number(ib.manualCap);
    if (ib.note !== undefined) s.inventoryBudget.note = String(ib.note).slice(0, 1000);
  }
  if (b.budgetPerHead !== undefined && Number(b.budgetPerHead) > 0) {
    s.budgetPerHead = Number(b.budgetPerHead);
    for (const site of db.sites) normaliseSite(db, site);
  }
  // v4.4.0: the uniform rate table (effective-dated rows) and the switch to the single legacy rate
  if (b.rateTable !== undefined) {
    const t = b.rateTable === null ? { value: defaultRateTable() } : cleanRateTable(b.rateTable);
    if (t.error) return res.status(400).json({ error: t.error });
    s.rateTable = t.value;
  }
  if (b.rateMode !== undefined) {
    if (!['table', 'flat'].includes(b.rateMode)) return res.status(400).json({ error: 'Rate mode must be table or flat.' });
    s.rateMode = b.rateMode;
  }
  if (b.categorySplit !== undefined) {
    if (b.categorySplit === null) s.categorySplit = null;
    else {
      const total = Object.values(b.categorySplit).reduce((a, x) => a + (Number(x) || 0), 0);
      if (Math.abs(total - 100) > 0.5) return res.status(400).json({ error: `Category split must add up to 100% (now ${total.toFixed(1)}%).` });
      s.categorySplit = Object.fromEntries(Object.entries(b.categorySplit).map(([k, v]) => [k, Number(v) || 0]));
    }
  }
  store.audit(req.user, 'update', 'settings', '-', Object.keys(b).join(', '));
  store.save();
  res.json(s);
});
// ---------- admin ----------
app.post('/api/admin/demo', adminOnly, (req, res) => {
  const db = store.get();
  if (db.movements.some((m) => m.demo)) return res.status(400).json({ error: 'Sample data is already loaded.' });
  loadDemo(db, req.user);
  store.audit(req.user, 'demo', 'system', '-', 'Loaded sample data');
  store.save();
  res.json({ ok: true });
});
app.delete('/api/admin/demo', adminOnly, (req, res) => {
  removeDemo(store.get());
  store.audit(req.user, 'demo', 'system', '-', 'Removed sample data');
  store.save();
  res.json({ ok: true });
});
app.post('/api/admin/antigravity', adminOnly, (req, res) => {
  const db = store.get();
  const r = importAntigravity(db, { nextDocNo: store.nextDocNo, nextId: store.nextId }, req.user);
  const negative = calc.computeStock(db).filter((s) => s.onHand < 0).length;
  store.audit(req.user, 'import', 'system', '-', `Antigravity history: ${r.created.Delivery} DCs, ${r.created.Purchase} POs, ${r.created.Return} returns`);
  store.save();
  res.json({ ...r, negativeSkus: negative });
});
app.delete('/api/admin/antigravity', adminOnly, (req, res) => {
  const r = removeAntigravity(store.get());
  store.audit(req.user, 'import', 'system', '-', `Removed Antigravity history (${r.removed})`);
  store.save();
  res.json(r);
});
app.post('/api/admin/reset-transactions', adminOnly, wrap(async (req, res) => {
  if (req.body?.confirm !== 'RESET') return res.status(400).json({ error: 'Type RESET to confirm.' });
  const name = `before-reset-${localDate()}-${Date.now()}.json`;
  await store.backupNamed(name);
  store.resetTransactions();
  store.audit(req.user, 'reset', 'system', '-', `Cleared all transactions (copy kept as ${name})`);
  store.save();
  res.json({ ok: true, backup: name });
}));
// Go-live: archive everything transactional into a backup file and start clean on the cutover date
app.post('/api/admin/go-live', adminOnly, wrap(async (req, res) => {
  const db = store.get();
  const { date, confirm } = req.body || {};
  if (confirm !== 'GO LIVE') return res.status(400).json({ error: 'Type GO LIVE to confirm.' });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return res.status(400).json({ error: 'Choose the cutover date.' });
  // shared with the v4.1 history load (scripts/data-load-2026.mjs)
  const r = await goLive(db, store, date, req.user);
  store.save();
  res.json(r);
}));
app.post('/api/admin/recalc-reorder', adminOnly, (req, res) => {
  const out = calc.recalcReorder(store.get());
  store.audit(req.user, 'update', 'items', '-', `Recalculated reorder levels (${out.updated})`);
  store.save();
  res.json(out);
});
app.get('/api/admin/backup', adminOnly, (req, res) => {
  res.setHeader('Content-Disposition', `attachment; filename="uniforms-backup-${localDate()}.json"`);
  res.json(store.get());
});
app.get('/api/admin/storage', adminOnly, (req, res) => res.json(store.storageStatus()));
app.post('/api/admin/storage/clear-conflict', adminOnly, (req, res) => {
  store.clearConflict();
  res.json(store.storageStatus());
});

// ---------- data import ----------
// Data import page: import.manage. v4.3.0: the same tooling is used from the Employees page (employees.import),
// the Masters tabs (customers, sites, contracts: sites.edit) and the Users page (user-site mapping: admin).
const importGuard = (req, res, next) => {
  const kind = req.params.kind || dataimport.pendingKind(req.body?.token) || timelineio.pendingKind(req.body?.token) || req.query.kind;
  if (req.can('import.manage') || (kind && dataimport.kindAllowed(kind, req))) return next();
  res.status(403).json({ error: 'You do not have permission to import this.', code: 'FORBIDDEN' });
};
app.get('/api/import/template/:kind', importGuard, wrap(async (req, res) => {
  const wb = await dataimport.templateWorkbook(store.get(), req.params.kind);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="uniforms-template-${req.params.kind}.xlsx"`);
  await wb.xlsx.write(res);
  res.end();
}));
app.post('/api/import/:kind/preview', importGuard, wrap(async (req, res) => {
  if (!req.body?.file) return res.status(400).json({ error: 'Choose a file to upload.' });
  res.json(await dataimport.preview(store.get(), req.params.kind, req.body, req.user, { sites: req.sites, isAdmin: req.user.role === ROLE.ADMIN && !req.viewAs }));
}));
app.post('/api/import/commit', importGuard, (req, res) => {
  const db = store.get();
  const b = dataimport.commit(db, req.body?.token, req.user, { nextId: store.nextId, nextDocNo: store.nextDocNo, normaliseSite, absorbSiteContracts, syncSiteContracts });
  store.audit(req.user, 'import', b.kind, b.id, `${b.fileName}: ${JSON.stringify(b.summary)}`);
  store.save();
  res.json(b);
});
app.get('/api/import/batches', importGuard, (req, res) => {
  const kinds = String(req.query.kind || '').split(',').filter(Boolean);
  let list = store.get().importBatches || [];
  if (kinds.length) list = list.filter((b) => kinds.includes(b.kind));
  // without import.manage a user sees only the batches of the kinds they may import, and only their own
  if (!req.can('import.manage')) list = list.filter((b) => dataimport.kindAllowed(b.kind, req) && b.byId === req.user.id);
  res.json(list.slice(0, 50).map(({ updated, ...b }) => ({ ...b, updatedCount: updated.length })));
});
app.post('/api/import/batches/:id/undo', (req, res, next) => {
  const b = (store.get().importBatches || []).find((x) => x.id === req.params.id);
  if (req.can('import.manage') || (b && dataimport.kindAllowed(b.kind, req) && b.byId === req.user.id)) return next();
  res.status(403).json({ error: 'You do not have permission to undo this import.', code: 'FORBIDDEN' });
}, (req, res) => {
  const db = store.get();
  const b = dataimport.undo(db, req.params.id, { isReferenced, syncSiteContracts });
  store.audit(req.user, 'undo', 'import', b.id, `${b.kind} ${b.fileName}`);
  store.save();
  res.json(b);
});

// ---------- excel exports ----------
const itemLabel = (i) => `${i.name}${i.variant ? ' (' + i.variant + ')' : ''}`;
app.get('/api/export/stock', stockOnly, need('stock.export'), wrap(async (req, res) => {
  const rows = calc.computeStock(store.get()).map((s) => ({ ...s, item: itemLabel(s) }));
  await sendWorkbook(res, `stock-${localDate()}.xlsx`, [{
    name: 'Stock',
    columns: [
      { header: 'SKU', key: 'sku', width: 10 }, { header: 'Category', key: 'category', width: 14 }, { header: 'Item', key: 'item', width: 30 },
      { header: 'Size', key: 'size', width: 8 }, { header: 'On hand', key: 'onHand' }, { header: 'Committed', key: 'committed' },
      { header: 'Available', key: 'available' }, { header: 'On order', key: 'onOrder' }, { header: 'Reorder level', key: 'reorderLevel' },
      { header: 'Suggested order', key: 'suggestedOrder' }, { header: 'Status', key: 'status' }, { header: 'Unit price', key: 'unitPrice', money: true }, { header: 'Stock value', key: 'value', money: true, width: 14 },
    ],
    rows,
  }]);
}));
app.get('/api/export/movements', need('deliveries.export', 'purchases.view', 'returns.view', 'adjustments.view'), wrap(async (req, res) => {
  const db = store.get();
  if (req.query.type === 'Delivery' && !req.can('deliveries.export')) return res.status(403).json({ error: 'You do not have permission to export DCs.', code: 'FORBIDDEN' });
  const list = movementList(db, req.query, auth.scopeOf(db, req.user, req), req).sort((a, b) => a.date.localeCompare(b.date));
  const items = new Map(db.items.map((i) => [i.id, i]));
  const emp = new Map(db.employees.map((e) => [e.id, e.name]));
  const party = (m) => (m.type === 'Purchase' ? m.vendorName : m.siteName || m.reason);
  const header = list.map((m) => ({ ...m, party: party(m) }));
  const lines = list.flatMap((m) => m.lines.map((l) => {
    const it = items.get(l.itemId) || {};
    return { docNo: m.docNo, date: m.date, type: m.type, status: m.status, party: party(m), contract: m.contractName, opManager: m.opManager, sku: it.sku, item: itemLabel(it), size: it.size, employee: emp.get(l.employeeId) || '', qty: l.qty, unitPrice: l.unitPrice, amount: calc.lineAmount(l) };
  }));
  const sheets = [
    {
      name: 'Summary',
      columns: [
        { header: 'Doc no', key: 'docNo', width: 16 }, { header: 'Date', key: 'date' }, { header: 'Type', key: 'type' }, { header: 'Status', key: 'status' },
        { header: 'Site / Vendor', key: 'party', width: 36 }, { header: 'Customer', key: 'customerName', width: 30 }, { header: 'Contract', key: 'contractName', width: 30 },
        { header: 'OP manager', key: 'opManager', width: 24 }, { header: 'Requester', key: 'requesterName' }, { header: 'Role', key: 'requesterRole' },
        { header: 'Request via', key: 'requestSource' }, { header: 'Delivery mode', key: 'deliveryMode' }, { header: 'Courier ID', key: 'courierId' },
        { header: 'Porter cost', key: 'porterCost', money: true }, { header: 'Invoice no', key: 'invoiceNo' }, { header: 'Total qty', key: 'totalQty' },
        { header: 'Amount', key: 'totalAmount', money: true }, { header: 'Received qty', key: 'receivedQty' }, { header: 'Source', key: 'source' }, { header: 'Ext. no', key: 'externalNo' }, { header: 'Remarks', key: 'remarks', width: 30 },
      ],
      rows: header,
    },
    {
      name: 'Lines',
      columns: [
        { header: 'Doc no', key: 'docNo', width: 16 }, { header: 'Date', key: 'date' }, { header: 'Type', key: 'type' }, { header: 'Status', key: 'status' },
        { header: 'Site / Vendor', key: 'party', width: 36 }, { header: 'Contract', key: 'contract', width: 30 }, { header: 'OP manager', key: 'opManager', width: 24 },
        { header: 'SKU', key: 'sku' }, { header: 'Item', key: 'item', width: 30 }, { header: 'Size', key: 'size' },
        { header: 'Employee', key: 'employee', width: 20 }, { header: 'Qty', key: 'qty' }, { header: 'Unit price', key: 'unitPrice', money: true }, { header: 'Amount', key: 'amount', money: true },
      ],
      rows: lines,
    },
  ];
  if (req.query.type === 'Purchase') {
    sheets.push({
      name: 'Goods receipts',
      columns: [{ header: 'PO no', key: 'docNo', width: 16 }, { header: 'GRN no', key: 'grnNo', width: 16 }, { header: 'GRN date', key: 'date' }, { header: 'Vendor', key: 'vendor', width: 28 }, { header: 'SKU', key: 'sku' }, { header: 'Item', key: 'item', width: 30 }, { header: 'Size', key: 'size' }, { header: 'Qty', key: 'qty' }],
      rows: list.flatMap((m) => calc.receiptsOf(m).flatMap((g) => g.lines.map((l) => { const it = items.get(l.itemId) || {}; return { docNo: m.docNo, grnNo: g.grnNo, date: g.date, vendor: m.vendorName, sku: it.sku, item: itemLabel(it), size: it.size, qty: l.qty }; }))),
    });
  }
  await sendWorkbook(res, `${(req.query.type || 'transactions').toLowerCase()}-${localDate()}.xlsx`, sheets);
}));
app.get('/api/export/requests', need('requests.export'), wrap(async (req, res) => {
  const db = store.get();
  const scope = auth.scopeOf(db, req.user, req);
  const items = new Map(db.items.map((i) => [i.id, i]));
  const list = db.requests.filter((r) => auth.requestInScope(scope, r) && (!req.org || req.org.has(r.siteId)) && (!req.query.status || req.query.status === 'all' || (req.query.status === 'open' ? isOpen(r.status) : r.status === req.query.status))).map((r) => requestOut(db, r)).sort((a, b) => a.date.localeCompare(b.date)).map((r) => ({ ...r, approvalState: r.approval?.state || '', approvedBy: r.approval?.by || '' }));
  await sendWorkbook(res, `requests-${localDate()}.xlsx`, [
    { name: 'Requests', columns: [{ header: 'Request no', key: 'docNo', width: 16 }, { header: 'Date', key: 'date' }, { header: 'Site', key: 'siteName', width: 32 }, { header: 'Customer', key: 'customerName', width: 30 }, { header: 'Contract', key: 'contractName', width: 30 }, { header: 'OP manager', key: 'opManager', width: 22 }, { header: 'Requester', key: 'requesterName' }, { header: 'Role', key: 'requesterRole' }, { header: 'Channel', key: 'channel' }, { header: 'Approval', key: 'approvalState' }, { header: 'Approved / rejected by', key: 'approvedBy', width: 20 }, { header: 'Requested', key: 'requestedQty' }, { header: 'Fulfilled', key: 'fulfilledQty' }, { header: 'Remaining', key: 'remainingQty' }, { header: 'Status', key: 'status', width: 18 }], rows: list },
    { name: 'Lines', columns: [{ header: 'Request no', key: 'docNo', width: 16 }, { header: 'Site', key: 'siteName', width: 32 }, { header: 'SKU', key: 'sku' }, { header: 'Item', key: 'item', width: 30 }, { header: 'Size', key: 'size' }, { header: 'Requested', key: 'qty' }, { header: 'Fulfilled', key: 'fulfilled' }, { header: 'Remaining', key: 'remaining' }], rows: list.flatMap((r) => r.lines.map((l) => { const it = items.get(l.itemId) || {}; return { docNo: r.docNo, siteName: r.siteName, sku: it.sku, item: itemLabel(it), size: it.size, qty: l.qty, fulfilled: l.fulfilled, remaining: l.remaining }; })) },
  ]);
}));
app.get('/api/export/register', stockOnly, need('register.view'), wrap(async (req, res) => {
  const rows = registerRows(store.get(), { ...req.query, _org: req.org });
  await sendWorkbook(res, `stock-register-${localDate()}.xlsx`, [{
    name: 'Stock register',
    columns: [
      { header: '#', key: 'seq', width: 6 }, { header: 'Date', key: 'date' }, { header: 'Type', key: 'kind', width: 16 }, { header: 'Document', key: 'docNo', width: 16 }, { header: 'GRN / ref', key: 'ref', width: 16 },
      { header: 'Site / Vendor', key: 'party', width: 32 }, { header: 'SKU', key: 'sku' }, { header: 'Category', key: 'category', width: 14 }, { header: 'Item', key: 'item', width: 28 }, { header: 'Size', key: 'size' },
      { header: 'In', key: 'qtyIn' }, { header: 'Out', key: 'qtyOut' }, { header: 'Balance', key: 'balance' }, { header: 'Rate', key: 'unitPrice', money: true }, { header: 'Value', key: 'value', money: true },
    ],
    rows,
  }]);
}));
app.get('/api/export/budgets', need('budgets.view'), wrap(async (req, res) => {
  const b = budgets(store.get(), { ...req.query, siteIds: viewSites(req), contractCodes: req.orgContracts });
  const rows = b.rows.filter((r) => !req.query.health || r.status === req.query.health).map((r) => ({ ...r, pct: r.pct === null ? '' : +r.pct.toFixed(1) }));
  await sendWorkbook(res, `budgets-${b.groupBy}-${b.period.from}-to-${b.period.to}.xlsx`, [
    {
      name: `Budget by ${b.groupBy}`,
      columns: [
        { header: b.groupBy === 'opManager' ? 'OP manager' : b.groupBy[0].toUpperCase() + b.groupBy.slice(1), key: 'label', width: 36 }, { header: 'Code', key: 'code', width: 16 },
        { header: 'Site', key: 'siteName', width: 28 }, { header: 'Customer', key: 'customerName', width: 30 }, { header: 'OP manager', key: 'opManager', width: 24 },
        { header: 'DCs', key: 'dcs' }, { header: 'Units', key: 'units' }, { header: 'Monthly budget', key: 'monthlyBudget', money: true, width: 15 },
        { header: `Period budget (${b.period.monthSpan} mo)`, key: 'periodBudget', money: true, width: 18 }, { header: 'Actual', key: 'actual', money: true, width: 14 },
        { header: '% used', key: 'pct' }, { header: 'Status', key: 'status' }, { header: 'Monthly amortised (/12)', key: 'monthlyAmortised', money: true, width: 20 },
        { header: 'Porter', key: 'porter', money: true }, { header: 'Grand total', key: 'grandTotal', money: true, width: 14 },
      ],
      rows,
    },
    {
      name: 'DCs',
      columns: [{ header: 'Group', key: 'group', width: 32 }, { header: 'DC no', key: 'docNo', width: 16 }, { header: 'Date', key: 'date' }, { header: 'Site', key: 'siteName', width: 28 }, { header: 'Contract', key: 'contractName', width: 30 }, { header: 'OP manager', key: 'opManager', width: 22 }, { header: 'Qty', key: 'qty' }, { header: 'Amount', key: 'amount', money: true }, { header: 'Porter', key: 'porterCost', money: true }],
      rows: rows.flatMap((r) => r.dcList.map((d) => ({ ...d, group: r.label }))),
    },
  ]);
}));
app.get('/api/export/items-master', need('items.view'), wrap(async (req, res) => {
  const db = store.get();
  const vendors = new Map(db.vendors.map((v) => [v.id, v.name]));
  await sendWorkbook(res, 'items-master.xlsx', [{
    name: 'Items',
    columns: [
      { header: 'SKU', key: 'sku' }, { header: 'Category', key: 'category', width: 14 }, { header: 'Item', key: 'name', width: 24 }, { header: 'Variant', key: 'variant', width: 16 },
      { header: 'Size', key: 'size' }, { header: 'Unit price', key: 'unitPrice', money: true }, { header: 'Rate source', key: 'rateSource', width: 14 }, { header: 'Reorder level', key: 'reorderLevel' }, { header: 'Reorder qty', key: 'reorderQty' }, { header: 'Default vendor', key: 'vendor', width: 24 }, { header: 'Active', key: 'active' },
    ],
    rows: db.items.map((i) => ({ ...i, vendor: vendors.get(i.defaultVendorId) || '' })),
  }]);
}));
app.get('/api/export/sites', need('sites.edit', 'reports.view'), wrap(async (req, res) => {
  const db = store.get();
  if (req.query.kind === 'master') {
    const custByCode = new Map(db.customers.map((c) => [c.code, c]));
    const rows = db.sites.flatMap((s) => { const k = siteClass(db, s, custByCode); return ((s.contracts || []).length ? s.contracts : [{}]).map((c) => ({ id: s.id, siteCode: s.siteCode, name: s.name, customerName: s.customerName, segment: k.segment, businessUnit: k.businessUnit, region: k.region, opManager: s.opManager, active: s.active !== false, contractCode: c.code, contractName: c.name, contractOm: c.opManager, hc: c.approvedPoHeadcount, rate: c.ratePerHead, monthlyBudget: contractMonthlyBudget(c, db.settings.budgetPerHead), budgetSource: c.budgetSource, poNumber: c.poNumber, startDate: c.startDate, endDate: c.endDate, status: c.status })); });
    return sendWorkbook(res, 'sites-contracts.xlsx', [{ name: 'Sites & contracts', columns: [{ header: 'Site id', key: 'id' }, { header: 'Site code', key: 'siteCode' }, { header: 'Site', key: 'name', width: 32 }, { header: 'Customer', key: 'customerName', width: 32 }, { header: 'Segment', key: 'segment', width: 14 }, { header: 'Business unit', key: 'businessUnit', width: 18 }, { header: 'Region', key: 'region' }, { header: 'Site OP manager', key: 'opManager', width: 24 }, { header: 'Active', key: 'active' }, { header: 'Contract code', key: 'contractCode', width: 16 }, { header: 'Contract', key: 'contractName', width: 32 }, { header: 'Contract OP manager', key: 'contractOm', width: 24 }, { header: 'Approved PO HC', key: 'hc' }, { header: 'Rate per head', key: 'rate', money: true }, { header: 'Monthly budget', key: 'monthlyBudget', money: true }, { header: 'Budget source', key: 'budgetSource', width: 20 }, { header: 'PO number', key: 'poNumber', width: 16 }, { header: 'Start', key: 'startDate' }, { header: 'End', key: 'endDate' }, { header: 'Status', key: 'status' }], rows }]);
  }
  const scope = viewSites(req);
  const custByCode = new Map(db.customers.map((c) => [c.code, c]));
  const siteById = new Map(db.sites.map((s) => [s.id, s]));
  const rows = calc.siteConsumption(db, req.query.from, req.query.to).filter((r) => !scope || scope.has(r.siteId)).map((r) => {
    const k = siteById.get(r.siteId) ? siteClass(db, siteById.get(r.siteId), custByCode) : {};
    return { ...r, segment: k.segment || '', businessUnit: k.businessUnit || '', region: k.region || '' };
  });
  await sendWorkbook(res, 'site-consumption.xlsx', [{
    name: 'Site consumption',
    columns: [
      { header: 'Site', key: 'name', width: 40 }, { header: 'Customer', key: 'customerName', width: 30 }, { header: 'Segment', key: 'segment', width: 14 }, { header: 'Business unit', key: 'businessUnit', width: 18 }, { header: 'Region', key: 'region' }, { header: 'OP manager', key: 'opManager', width: 22 }, { header: 'Site manager', key: 'siteManager', width: 16 }, { header: 'Deliveries', key: 'deliveries' },
      { header: 'Issued qty', key: 'issuedQty' }, { header: 'Issued value', key: 'issuedAmount', money: true }, { header: 'Returned qty', key: 'returnedQty' },
      { header: 'Returned value', key: 'returnedAmount', money: true }, { header: 'Net value', key: 'netAmount', money: true },
    ],
    rows,
  }]);
}));

// ---------- v4: role home, global search, documents, document trail, reminders ----------

// work queues for the role home pages (Help Desk work queue, Supervisor "my site", HR "my joiners")
app.get('/api/home', (req, res) => {
  const db = store.get();
  const scope = auth.scopeOf(db, req.user, req);
  const out = { role: req.viewAs || req.user.role, counts: {} };
  const reqs = req.can('requests.view') ? db.requests.filter((r) => auth.requestInScope(scope, r)).map((r) => requestOut(db, r)) : [];
  const slim = (r) => ({ id: r.id, docNo: r.docNo, date: r.date, siteName: r.siteName, kind: r.kind, stage: r.stage, status: r.status, sla: r.sla, ageDays: r.ageDays, requestedQty: r.requestedQty, remainingQty: r.remainingQty, joiningDate: r.joiningDate || null, requesterName: r.requesterName, waitingOn: r.waitingOn });
  const mv = movementList(db, {}, scope, req).map(({ lines, receipts, ...m }) => m);
  if (req.can('requests.process')) {
    out.toAccept = reqs.filter((r) => ['Raised', 'Approved'].includes(r.stage)).map(slim);
    out.toIssue = reqs.filter((r) => ['Accepted', 'Partly issued'].includes(r.stage)).map(slim);
  }
  if (req.can('requests.approve')) out.toApprove = reqs.filter((r) => r.stage === 'Awaiting approval').map(slim);
  if (req.can('deliveries.create')) out.toDispatch = mv.filter((m) => m.type === 'Delivery' && m.status === 'Pending');
  if (req.can('deliveries.acknowledge', 'deliveries.create')) out.awaitingAck = mv.filter((m) => awaitingAck(db, m));
  if (req.can('returns.receive', 'returns.view')) out.returnsPending = mv.filter((m) => m.type === 'Return' && m.status === 'Pending');
  out.myRequests = reqs.filter((r) => r.createdByUserId === req.user.id || !req.can('requests.process')).filter((r) => !['Closed', 'Cancelled', 'Rejected'].includes(r.stage)).slice(0, 50).map(slim);
  out.recentIssues = mv.filter((m) => m.type === 'Delivery' && m.status !== 'Cancelled').slice(0, 10);
  if (req.can('employees.view')) {
    const emps = employeesWithEntitlement(db, db.employees.filter((e) => inScope(req, e.siteId) && e.active !== false));
    const site = new Map(db.sites.map((s) => [s.id, s.name]));
    out.joiners = emps.filter((e) => e.status === 'Joining').sort((a, b) => String(a.joiningDate).localeCompare(String(b.joiningDate))).map((e) => {
      const r = reqs.find((x) => x.kind === 'New joiner' && db.requests.find((y) => y.id === x.id)?.lines.some((l) => l.employeeId === e.id));
      return { id: e.id, name: e.name, employeeId: e.employeeId, siteName: site.get(e.siteId) || '', joiningDate: e.joiningDate, designation: e.designation, request: r ? { id: r.id, docNo: r.docNo, stage: r.stage } : null };
    });
    out.entitlementDue = emps.filter((e) => e.overdueCount > 0).slice(0, 50).map((e) => ({ id: e.id, name: e.name, employeeId: e.employeeId, siteName: site.get(e.siteId) || '', overdue: e.entitlement.filter((x) => x.state === 'overdue').map((x) => x.category) }));
    out.counts.employees = emps.length;
  }
  if (req.can('reorder.view') && req.can('stock.view')) out.counts.reorder = reorderList(db).summary.count;
  out.reminders = reminders.forUser(db, req.user, req.viewAs).filter((r) => r.state === 'active').slice(0, 8);
  out.counts.slaBreaches = reqs.filter((r) => r.sla?.state === 'breach').length;
  out.counts.openRequests = reqs.filter((r) => !['Closed', 'Cancelled', 'Rejected'].includes(r.stage)).length;
  if (req.sites) out.sites = db.sites.filter((s) => req.sites.has(s.id)).map((s) => ({ id: s.id, name: s.name }));
  res.json(out);
});

// one search box for requests, DCs, POs, returns, employees, items and sites (cut to permissions and scope)
app.get('/api/search', (req, res) => {
  const db = store.get();
  const s = str(req.query.q, 80).toLowerCase();
  if (s.length < 2) return res.json([]);
  const scope = auth.scopeOf(db, req.user, req);
  const hit = (...v) => v.some((x) => String(x || '').toLowerCase().includes(s));
  const site = new Map(db.sites.map((x) => [x.id, x.name]));
  const out = [];
  if (req.can('requests.view'))
    for (const r of db.requests) if (auth.requestInScope(scope, r) && hit(r.docNo, site.get(r.siteId), r.requesterName, r.reference)) out.push({ kind: 'Request', id: r.id, title: r.docNo, subtitle: `${site.get(r.siteId) || ''} . ${r.date}`, link: `/requests/${r.id}` });
  for (const m of db.movements) {
    if (!canViewType(req, m.type) || !auth.movementInScope(scope, m)) continue;
    if (hit(m.docNo, m.externalNo, m.invoiceNo, m.courierId, m.vehicleNo, m.ewayBillNo, site.get(m.siteId), ...(m.receipts || []).map((g) => g.grnNo)))
      out.push({ kind: { Delivery: 'DC', Purchase: 'PO', Return: 'Return', Adjustment: 'Adjustment' }[m.type], id: m.id, title: m.docNo, subtitle: `${m.type === 'Purchase' ? db.vendors.find((v) => v.id === m.vendorId)?.name || '' : site.get(m.siteId) || m.reason || ''} . ${m.status} . ${m.date}`, link: `/movement/${m.id}` });
  }
  if (req.can('employees.view'))
    for (const e of db.employees) if (inScope(req, e.siteId) && hit(e.name, e.employeeId, e.phone)) out.push({ kind: 'Employee', id: e.id, title: e.name, subtitle: `${e.employeeId || ''} . ${site.get(e.siteId) || ''}`, link: `/employees/${e.id}` });
  if (req.can('items.view', 'stock.view'))
    for (const i of db.items) if (hit(i.sku, `${i.name} ${i.variant || ''}`, i.name, i.variant, i.category, i.hsn)) out.push({ kind: 'Item', id: i.id, title: `${i.name}${i.variant ? ` (${i.variant})` : ''} ${i.size}`, subtitle: `${i.sku} . ${i.category}${i.active === false ? ' . inactive' : ''}`, link: req.can('stock.view') ? `/stock?item=${i.id}` : '/items' });
  if (req.can('sites.view', 'sites.edit') || req.sites)
    for (const x of db.sites) if (inScope(req, x.id) && hit(x.name, x.siteCode, x.customerName, ...(x.aliases || []))) out.push({ kind: 'Site', id: x.id, title: x.name, subtitle: x.customerName || '', link: req.can('sites.edit') ? `/sites?site=${x.id}` : `/requests?siteId=${x.id}` });
  const exact = (o) => (o.title.toLowerCase() === s ? 0 : o.title.toLowerCase().startsWith(s) ? 1 : 2);
  res.json(out.sort((a, b) => exact(a) - exact(b)).slice(0, 40));
});

// documents: the Documents page, uploads and downloads
app.get('/api/documents', need('documents.view'), (req, res) => {
  const db = store.get();
  res.json(page(req, res, listDocuments(db, req, auth.scopeOf(db, req.user, req), req.query)));
});
app.post('/api/documents', need('documents.upload'), wrap(async (req, res) => {
  const db = store.get();
  const b = req.body || {};
  const scope = auth.scopeOf(db, req.user, req);
  if (!['movement', 'request', 'employee'].includes(b.refKind) || !canSeeRef(db, req, scope, b.refKind, b.refId)) return res.status(403).json({ error: 'You cannot attach files to this record.', code: 'FORBIDDEN' });
  const ext = UPLOAD_TYPES[b.mime];
  if (!ext) return res.status(400).json({ error: 'Upload a PDF, PNG, JPG or WebP file.' });
  const buf = Buffer.from(String(b.data || ''), 'base64');
  if (!buf.length) return res.status(400).json({ error: 'The file is empty.' });
  if (buf.length > UPLOAD_MAX) return res.status(413).json({ error: 'The file is larger than 8 MB.' });
  // check the file really is what it claims to be (magic bytes)
  const magic = { pdf: buf.subarray(0, 4).toString() === '%PDF', png: buf[0] === 0x89 && buf[1] === 0x50, jpg: buf[0] === 0xff && buf[1] === 0xd8, webp: buf.subarray(8, 12).toString() === 'WEBP' };
  if (!magic[ext]) return res.status(400).json({ error: 'The file content does not match its type.' });
  const rec = b.refKind === 'movement' ? db.movements.find((m) => m.id === b.refId) : b.refKind === 'request' ? db.requests.find((r) => r.id === b.refId) : db.employees.find((e) => e.id === b.refId);
  const id = store.nextId('DOC');
  const name = `${str(b.name, 120).replace(/[^\w.\- ()]/g, '_') || `file.${ext}`}`;
  const storageName = `att-${id}-${(rec.docNo || rec.employeeId || rec.id || '').replace(/[^\w-]/g, '_')}.${ext}`;
  await store.saveDocument(storageName, buf);
  const d = { id, refKind: b.refKind, refId: b.refId, docNo: rec.docNo || rec.name || '', label: str(b.label, 60) || 'Attachment', name, mime: b.mime, size: buf.length, storageName, by: req.user.name, byUserId: req.user.id, at: new Date().toISOString() };
  db.documents ||= [];
  db.documents.push(d);
  if (rec.history || b.refKind !== 'employee') note(rec, req.user, `Attached ${d.label}`, d.name);
  store.audit(req.user, 'upload', b.refKind, d.docNo, `${d.label}: ${d.name} (${Math.round(d.size / 1024)} KB)`);
  store.save();
  res.json(d);
}));
const findDoc = (req, res) => {
  const db = store.get();
  const d = (db.documents || []).find((x) => x.id === req.params.id && !x.deletedAt);
  if (!d || !canSeeRef(db, req, auth.scopeOf(db, req.user, req), d.refKind, d.refId)) {
    res.status(404).json({ error: 'Document not found' });
    return null;
  }
  return d;
};
app.get('/api/documents/:id/file', need('documents.view'), wrap(async (req, res) => {
  const d = findDoc(req, res);
  if (!d) return;
  const buf = await store.readDocument(d.storageName);
  if (!buf) return res.status(404).json({ error: 'The file is no longer in storage.' });
  res.setHeader('Content-Type', d.mime);
  res.setHeader('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="${d.name.replace(/"/g, '')}"`);
  res.end(buf);
}));
app.delete('/api/documents/:id', need('documents.upload'), (req, res) => {
  const db = store.get();
  const d = findDoc(req, res);
  if (!d) return;
  if (d.byUserId !== req.user.id && req.user.role !== ROLE.ADMIN) return res.status(403).json({ error: 'Only the person who uploaded it or an admin can remove it.', code: 'FORBIDDEN' });
  const ack = db.movements.find((m) => m.ack?.documentIds?.includes(d.id));
  if (ack) return res.status(400).json({ error: `This file is the signed copy for the acknowledgement of ${ack.docNo} and is kept.` });
  d.deletedAt = new Date().toISOString();
  d.deletedBy = req.user.name;
  store.audit(req.user, 'delete', d.refKind, d.docNo, `Removed attachment ${d.name}`);
  store.save();
  res.json({ deleted: true });
});

// document trail of one record: life cycle steps, every document and mail, the record's own history and the audit lines
app.get('/api/trail/:kind(request|movement)/:id', (req, res) => {
  const db = store.get();
  const scope = auth.scopeOf(db, req.user, req);
  const { kind, id } = req.params;
  if (!canSeeRef(db, req, scope, kind, id)) return res.status(404).json({ error: 'Not found' });
  const rec = kind === 'request' ? db.requests.find((r) => r.id === id) : db.movements.find((m) => m.id === id);
  const lc = kind === 'request' ? requestLifecycle(db, withFulfilment(db, rec)) : movementLifecycle(db, rec);
  const docs = req.can('documents.view') ? docsOf(db, req, kind, id) : [];
  const related = kind === 'request' ? db.movements.filter((m) => m.requestId === id) : rec.requestId ? [db.requests.find((r) => r.id === rec.requestId)].filter(Boolean) : [];
  const events = [
    ...(rec.history || []).map((h) => ({ ...h, docNo: rec.docNo })),
    ...related.flatMap((x) => (x.history || []).map((h) => ({ ...h, docNo: x.docNo }))),
  ].sort((a, b) => String(b.at).localeCompare(String(a.at)));
  res.json({ stage: lc.stage, steps: lc.steps, sla: lc.sla, documents: docs, events, audit: req.can('audit.view') ? auditFor(db, [rec.docNo, ...related.map((x) => x.docNo)]) : [] });
});

// reminders (bell and Reminders page)
let lastGen = 0;
function freshReminders(db) {
  // keep the list current without writing on every read (at most every 10 minutes)
  if (Date.now() - lastGen > 10 * 60e3 || !(db.reminders || []).length) {
    lastGen = Date.now();
    const r = reminders.generate(db);
    if (r.opened || r.closed) store.save();
  }
}
app.get('/api/reminders', (req, res) => {
  const db = store.get();
  freshReminders(db);
  res.json(reminders.forUser(db, req.user, req.viewAs, { includeClosed: req.query.all === '1' }));
});
app.post('/api/reminders/run', adminOnly, (req, res) => {
  const db = store.get();
  lastGen = Date.now();
  const r = reminders.generate(db);
  store.save();
  res.json(r);
});
app.post('/api/reminders/:id/:action(snooze|dismiss|restore|read)', (req, res) => {
  const db = store.get();
  const { action } = req.params;
  const patch = action === 'snooze' ? { snoozeUntil: new Date(Date.now() + Math.min(24 * 14, Math.max(1, Number(req.body?.hours) || 24)) * 3600e3).toISOString(), dismissedAt: null }
    : action === 'dismiss' ? { dismissedAt: new Date().toISOString() }
      : action === 'restore' ? { dismissedAt: null, snoozeUntil: null }
        : { readAt: new Date().toISOString() };
  try {
    reminders.setState(db, req.user, req.params.id, patch);
  } catch (e) {
    return res.status(e.status || 400).json({ error: e.message });
  }
  store.save();
  res.json({ ok: true });
});

// role help and the permission catalogue for the Users page
app.get('/api/permissions', (req, res) => res.json({ permissions: PERMISSIONS.map(([group, key, label]) => ({ group, key, label })), roles: rolesOf(store.get()).map((r) => ({ name: r.name, help: r.help || ROLE_HELP[r.name] || '', scope: r.scope })) }));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// ---------- static frontend ----------
const dist = path.join(ROOT, 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist, { index: false, maxAge: '1h', setHeaders: (res, p) => p.endsWith('.html') && res.setHeader('Cache-Control', 'no-cache') }));
  app.get('*', (req, res) => res.setHeader('Cache-Control', 'no-cache').sendFile(path.join(dist, 'index.html')));
}

app.use((err, req, res, _next) => {
  if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message, ...(err.extra || {}) });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'The upload is too large.' });
  if (err.status === 502) return res.status(502).json({ error: err.message });
  log.error('unhandled error', { path: req.path, error: String(err.stack || err.message || err) });
  res.status(500).json({ error: 'Something went wrong on the server.' });
});

// ---------- daily job: backup, and at 08:00 IST (once per IST day) the reorder check, reminders and digests ----------
function runReminderJob(db) {
  const r = reminders.generate(db);
  lastGen = Date.now();
  const cfg = db.settings.reminders || {};
  const today = localDate();
  let digests = 0;
  if (cfg.digest !== false) {
    const roles = new Set(cfg.digestRoles || roleNames(db));
    for (const u of db.users) {
      if (u.active === false || !roles.has(u.role) || !isEmail(u.email)) continue;
      // one digest per user per day, never twice (also across retries and restarts)
      if ((db.mails || []).some((m) => m.type === 'reminderDigest' && m.ref?.id === `${u.id}:${today}`)) continue;
      const digest = reminders.digestFor(db, u);
      if (!digest) continue;
      mail.createMail(db, 'reminderDigest', { user: u, digest }, { kind: 'digest', id: `${u.id}:${today}`, docNo: `Digest ${today}` }, null);
      digests++;
    }
  }
  store.audit(null, 'reminders', 'system', '-', `Daily reminders: ${r.open} open (${r.opened} new, ${r.closed} closed), ${digests} digest mails`);
  store.save();
  return { ...r, digests };
}
export async function dailyJob({ force = false } = {}) {
  await store.dailyBackup();
  const db = store.get();
  const p = istParts();
  if (force || (p.hh >= 8 && db.meta.rolCheck?.date !== localDate())) {
    const out = { backup: true };
    try {
      out.rol = runRolCheck(db, null);
    } catch (e) {
      log.error('daily ROL check failed', { error: String(e.message || e) });
      out.rolError = String(e.message || e);
    }
    try {
      out.reminders = runReminderJob(db);
    } catch (e) {
      log.error('daily reminders failed', { error: String(e.message || e) });
      out.remindersError = String(e.message || e);
    }
    return out;
  }
  return { backup: true, rol: 'not due', last: db.meta.rolCheck || null };
}
