// Sign-in, sessions, permissions and data scope. The server is the authority: every API route checks a permission
// here (need / adminOnly); the UI only hides what a role cannot use.
//   AUTH_MODE=local     username + password, bearer session token (local mode, Start Uniforms.bat)
//   AUTH_MODE=easyauth  Azure App Service Authentication (Entra ID) passes the e-mail in X-MS-CLIENT-PRINCIPAL-NAME.
//   AUTH_MODE=swa       Azure Static Web Apps passes x-ms-client-principal to its managed Functions.
// The platform headers are trusted ONLY in those modes (the platform strips them from incoming requests).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import * as store from './store.js';
import { ROLE, permsOf, can as hasPerm, siteScope, roleNames, effectiveRole, ROLE_HELP, roleDef } from './perms.js';
import { siteClass } from './contracts.js';

export { ROLE };

// Sessions (local sign-in). The map and the persisted file are keyed by HMAC-SHA256(server secret, token): the raw
// bearer token exists only in the browser, never on disk. Persisted to DATA_DIR/.sessions.json (file storage, local
// mode) so a server restart does not sign everyone out; the secret is SESSION_SECRET or DATA_DIR/.session-secret
// (32 random bytes, created once). Without the secret the file cannot be turned back into usable tokens.
const sessions = new Map(); // HMAC(token) -> { userId, expires, created }
const SESSION_IDLE_MS = 12 * 3600e3;
const SESSION_MAX_MS = 7 * 24 * 3600e3;
let sessionsLoaded = false;
let secret = null;

function sessionFilePath() {
  if (config.authMode !== 'local' || store.driverName() !== 'file' || store.isServerless()) return null;
  const dir = store.DATA_DIR();
  return dir ? path.join(dir, '.sessions.json') : null;
}
function sessionSecret() {
  if (secret) return secret;
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) return (secret = process.env.SESSION_SECRET);
  const dir = sessionFilePath() ? store.DATA_DIR() : null;
  if (dir) {
    const f = path.join(dir, '.session-secret');
    try {
      if (fs.existsSync(f)) secret = fs.readFileSync(f, 'utf8').trim();
      if (!secret || secret.length < 32) {
        secret = crypto.randomBytes(32).toString('hex');
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(f, secret, { mode: 0o600 });
      }
      return secret;
    } catch {
      /* fall through to a per-process secret */
    }
  }
  return (secret = crypto.randomBytes(32).toString('hex'));
}
/** the key a session is stored under: never the token itself */
export const sessionKey = (token) => crypto.createHmac('sha256', sessionSecret()).update(String(token)).digest('hex');
const alive = (s, now = Date.now()) => s && s.userId && s.expires > now && s.created + SESSION_MAX_MS > now;

function loadSessions() {
  if (sessionsLoaded) return;
  sessionsLoaded = true;
  const file = sessionFilePath();
  if (!file || !fs.existsSync(file)) return;
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    // v4.1 format { v: 2, sessions: { hmac: s } }; an older file holding raw tokens is ignored (and overwritten)
    if (raw?.v !== 2 || !raw.sessions) return;
    for (const [key, s] of Object.entries(raw.sessions)) if (/^[0-9a-f]{64}$/.test(key) && alive(s)) sessions.set(key, s);
  } catch {
    /* ignore an unreadable session file */
  }
}

function saveSessions() {
  const file = sessionFilePath();
  if (!file) return;
  try {
    const now = Date.now();
    const out = {};
    for (const [key, s] of sessions) if (alive(s, now)) out[key] = { userId: s.userId, expires: s.expires, created: s.created };
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ v: 2, alg: 'HMAC-SHA256', sessions: out }), { mode: 0o600 });
  } catch {
    /* ignore a transient file lock */
  }
}
// idle-time refreshes are written at most once a minute
let touchTimer = null;
function saveSoon() {
  if (touchTimer) return;
  touchTimer = setTimeout(() => { touchTimer = null; saveSessions(); }, 60e3);
  touchTimer.unref?.();
}
export function omOf(db, user) {
  if (!user?.opManagerId) return null;
  return db.opManagers.find((o) => o.id === user.opManagerId) || null;
}

export function publicUser(db, u, viewAs) {
  if (!u) return null;
  const om = omOf(db, u);
  const role = effectiveRole(u, viewAs);
  const perms = [...permsOf(db, u, viewAs)].sort();
  return {
    id: u.id, name: u.name, email: u.email, role: u.role, viewAs: role !== u.role ? role : null,
    opManagerId: u.opManagerId || null, opManagerName: om?.name || '', siteIds: u.siteIds || [], customerCodes: u.customerCodes || [],
    segments: u.segments || [], businessUnits: u.businessUnits || [], regions: u.regions || [],
    approver: !!u.approver, phone: u.phone || '', active: u.active !== false, lastLogin: u.lastLogin || null, hasPassword: !!u.password,
    perms, scope: roleDef(db, role)?.scope || 'assigned', roleHelp: roleDef(db, u.role)?.help || ROLE_HELP[u.role] || '',
  };
}

/**
 * v4.3.0: what a user's access scope covers. all = the role sees every site. Otherwise count (and with list, every
 * site with the reasons it is included: picked site, customer, OP manager, segment / business unit / region).
 */
export function scopeSummary(db, u, { list = false } = {}) {
  const def = roleDef(db, u.role);
  const active = db.sites.filter((s) => s.active !== false);
  if (u.role === ROLE.ADMIN || (def?.scope || 'assigned') === 'all') return { all: true, scope: 'all', count: active.length, sites: [] };
  const ids = siteScope(db, { ...u, role: u.role }) || new Set();
  const out = { all: false, scope: 'assigned', count: active.filter((s) => ids.has(s.id)).length, empty: !ids.size };
  if (!list) return out;
  const om = u.opManagerId ? db.opManagers.find((o) => o.id === u.opManagerId)?.name : null;
  const custByCode = new Map(db.customers.map((c) => [c.code, c]));
  const picked = new Set(u.siteIds || []), custs = new Set(u.customerCodes || []);
  out.sites = db.sites.filter((s) => ids.has(s.id)).map((s) => {
    const k = siteClass(db, s, custByCode);
    const via = [];
    if (picked.has(s.id)) via.push('Site');
    if (custs.has(s.customerCode)) via.push(`Customer ${s.customerName || s.customerCode}`);
    if (om && (s.opManager === om || (s.contracts || []).some((c) => c.opManager === om))) via.push(`OP manager ${om}`);
    if ((u.segments || []).length || (u.businessUnits || []).length || (u.regions || []).length) {
      const ok = (!(u.segments || []).length || u.segments.includes(k.segment)) && (!(u.businessUnits || []).length || u.businessUnits.includes(k.businessUnit)) && (!(u.regions || []).length || u.regions.includes(k.region));
      if (ok) via.push([k.segment, k.businessUnit, k.region].filter(Boolean).join(' / ') || 'Segment / BU / Region');
    }
    return { id: s.id, name: s.name, customerName: s.customerName || '', active: s.active !== false, segment: k.segment, businessUnit: k.businessUnit, region: k.region, via };
  }).sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

// ---------- login rate limiting (per e-mail and per client address) ----------
const attempts = new Map(); // key -> { n, first, lockedUntil }
// 5 wrong passwords for one account, or 30 from one address (an office shares one address), lock for 15 minutes
const WINDOW = 15 * 60e3, LOCK = 15 * 60e3;
const maxFails = (k) => (k.startsWith('ip:') ? 30 : 5);
export function loginBlocked(keys) {
  const now = Date.now();
  for (const k of keys) {
    const a = attempts.get(k);
    if (a?.lockedUntil > now) return Math.ceil((a.lockedUntil - now) / 60e3);
  }
  return 0;
}
function noteFail(keys) {
  const now = Date.now();
  for (const k of keys) {
    const a = attempts.get(k) && attempts.get(k).first + WINDOW > now ? attempts.get(k) : { n: 0, first: now, lockedUntil: 0 };
    a.n++;
    if (a.n >= maxFails(k)) a.lockedUntil = now + LOCK;
    attempts.set(k, a);
  }
  if (attempts.size > 5000) for (const [k, a] of attempts) if (a.first + WINDOW < now && a.lockedUntil < now) attempts.delete(k);
}
export const resetLoginLimits = () => attempts.clear();

export function login(email, password, ip = '', requestedRole = '') {
  loadSessions();
  const db = store.get();
  const e = String(email || '').trim().toLowerCase();
  const keys = [`e:${e}`, `ip:${ip}`];
  const wait = loginBlocked(keys);
  if (wait) return { blocked: wait };
  const u = db.users.find((x) => x.active !== false && String(x.email).toLowerCase() === e);
  if (!u || !u.password || !store.verifyPassword(String(password || ''), u.password)) {
    noteFail(keys);
    return null;
  }
  // Role on the sign-in page is an Admin preview only: an Admin who picks another role signs in previewing it
  // (read-only). Anyone else signs in with their own account role; a role they picked is ignored.
  const roleReq = String(requestedRole || '').trim();
  const viewAs = u.role === ROLE.ADMIN && roleReq && roleReq !== ROLE.ADMIN && roleNames(db).includes(roleReq) ? roleReq : null;
  attempts.delete(`e:${e}`);
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(sessionKey(token), { userId: u.id, expires: Date.now() + SESSION_IDLE_MS, created: Date.now() });
  u.lastLogin = new Date().toISOString();
  store.save();
  saveSessions();
  return { token, user: u, viewAs, roleIgnored: !!roleReq && u.role !== ROLE.ADMIN && roleReq !== u.role };
}
export const logout = (token) => {
  loadSessions();
  const ok = sessions.delete(sessionKey(token));
  if (ok) saveSessions();
  return ok;
};
/** number of open sessions of a user */
export const sessionsOf = (userId) => {
  loadSessions();
  return [...sessions.values()].filter((s) => s.userId === userId).length;
};
/** ends every session of the user except the one of keepToken (if given) */
export const dropSessionsOf = (userId, keepToken = null) => {
  loadSessions();
  const keep = keepToken ? sessionKey(keepToken) : null;
  let changed = false;
  for (const [k, s] of sessions) if (s.userId === userId && k !== keep) { sessions.delete(k); changed = true; }
  if (changed) saveSessions();
};

const lastSeen = new Map();
function touch(u) {
  // record the sign-in time at most every 10 minutes
  const now = Date.now();
  if ((lastSeen.get(u.id) || 0) + 600e3 > now) return;
  lastSeen.set(u.id, now);
  u.lastLogin = new Date().toISOString();
  store.save();
}

/** e-mail of the signed-in Microsoft user, from the platform headers (trusted only in swa / easyauth mode) */
export function principalEmail(req) {
  if (config.authMode === 'swa') {
    try {
      const p = JSON.parse(Buffer.from(String(req.headers['x-ms-client-principal'] || ''), 'base64').toString('utf8'));
      return String(p.userDetails || '').trim().toLowerCase();
    } catch {
      return '';
    }
  }
  return String(req.headers['x-ms-client-principal-name'] || '').trim().toLowerCase();
}

/** Express middleware: sets req.user, req.perms, req.scope or answers 401/403 */
export function authenticate(req, res, next) {
  const db = store.get();
  let u;
  if (config.authMode === 'easyauth' || config.authMode === 'swa') {
    const email = principalEmail(req);
    if (!email) return res.status(401).json({ error: 'Not signed in. Please sign in with your Microsoft account.', code: 'NO_PRINCIPAL' });
    u = db.users.find((x) => String(x.email).toLowerCase() === email);
    // first sign-in of an admin listed in BOOTSTRAP_ADMIN_EMAILS creates the Admin user
    const boot = String(process.env.BOOTSTRAP_ADMIN_EMAILS || '').toLowerCase().split(/[,;\s]+/).filter(Boolean);
    if (!u && boot.includes(email)) {
      u = { id: store.nextId('U'), name: email.split('@')[0], email, role: ROLE.ADMIN, opManagerId: null, siteIds: [], customerCodes: [], active: true, createdAt: new Date().toISOString(), createdBy: 'bootstrap' };
      db.users.push(u);
      store.audit(u, 'create', 'user', u.id, 'Bootstrap admin on first sign-in');
      store.save();
    }
    if (!u || u.active === false) return res.status(403).json({ error: `Access denied. ${email} is not set up as a user of this app. Ask the administrator to add you.`, code: 'ACCESS_DENIED', email });
    touch(u);
  } else {
    loadSessions();
    // bearer token only: tokens in URLs leak into logs and browser history
    const token = (req.headers.authorization || '').replace(/^Bearer /, '');
    const key = token ? sessionKey(token) : '';
    const s = key && sessions.get(key);
    if (!s || s.expires < Date.now() || s.created + SESSION_MAX_MS < Date.now()) {
      if (s) { sessions.delete(key); saveSessions(); }
      return res.status(401).json({ error: 'Session expired. Please sign in again.' });
    }
    s.expires = Date.now() + SESSION_IDLE_MS;
    saveSoon();
    u = db.users.find((x) => x.id === s.userId);
    if (!u || u.active === false) return res.status(401).json({ error: 'User not found or disabled.' });
    req.token = token;
  }
  req.user = u;
  // "View as" preview for admins: read-only, the preview role's menus and permissions
  const viewAs = u.role === ROLE.ADMIN ? String(req.headers['x-view-as'] || '') : '';
  req.viewAs = viewAs && viewAs !== ROLE.ADMIN && roleNames(db).includes(viewAs) ? viewAs : '';
  // v4.3.0: "Preview as this user" (admins): that user's role, permissions and site scope, read-only like a role preview
  const asUser = u.role === ROLE.ADMIN ? String(req.headers['x-view-as-user'] || '') : '';
  const target = asUser ? db.users.find((x) => x.id === asUser && x.role !== ROLE.ADMIN && x.active !== false) : null;
  if (target) {
    req.viewAs = target.role;
    req.previewUser = target;
  }
  if (req.viewAs && !['GET', 'HEAD'].includes(req.method) && !/^\/(auth|reminders)\//.test(req.path)) {
    return res.status(403).json({ error: `Preview as ${req.viewAs} is read-only. Leave the preview to make changes.`, code: 'PREVIEW_READ_ONLY' });
  }
  req.perms = req.previewUser ? permsOf(db, req.previewUser) : permsOf(db, u, req.viewAs);
  req.can = (...keys) => hasPerm(req.perms, ...keys);
  req.sites = req.previewUser ? siteScope(db, req.previewUser) : siteScope(db, u, req.viewAs); // null = all sites
  next();
}

/** route guard: passes when the user has ANY of the permissions */
export const need = (...keys) => (req, res, next) => {
  if (req.user && req.can(...keys)) return next();
  res.status(403).json({ error: 'You do not have permission to do this.', code: 'FORBIDDEN' });
};
export const adminOnly = (req, res, next) => {
  if (req.user?.role === ROLE.ADMIN && !req.viewAs) return next();
  res.status(403).json({ error: 'Only an administrator can do this.', code: 'FORBIDDEN' });
};

// ---------- data scope ----------
/** scope object used by the list filters: { all } or { sites:Set, userId, email, om } */
export function scopeOf(db, user, req) {
  const sites = req ? req.sites : siteScope(db, user);
  if (!sites) return { kind: 'all' };
  const who = req?.previewUser || user;
  return { kind: 'sites', sites, userId: who.id, email: String(who.email || '').toLowerCase(), om: omOf(db, who)?.name || null };
}
export function siteInScope(scope, siteId) {
  return scope.kind === 'all' || scope.sites.has(siteId);
}
export function requestInScope(scope, r) {
  if (scope.kind === 'all') return true;
  return scope.sites.has(r.siteId) || r.createdByUserId === scope.userId || (!!r.requesterEmail && r.requesterEmail.toLowerCase() === scope.email) || (!!scope.om && r.opManager === scope.om);
}
export function movementInScope(scope, m) {
  if (scope.kind === 'all') return true;
  return (m.type === 'Delivery' || m.type === 'Return') && (scope.sites.has(m.siteId) || (!!scope.om && m.opManager === scope.om) || m.createdByUserId === scope.userId);
}
