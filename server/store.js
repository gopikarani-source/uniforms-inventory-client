// The data store. The server is the single writer: the whole database lives in memory and is written
// as one JSON document through a driver:
//   file        data/db.json on this computer (local mode), written immediately
//   sharepoint  a JSON file in a SharePoint library through Microsoft Graph, debounced, written with If-Match.
//               If the file changed outside the app, the newer copy is reloaded, our unsaved copy is kept in
//               Backups/conflict-*.json and the conflict is shown to admins. Nothing is silently overwritten.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { localDate } from './dates.js';
import { migrate, applyDefaults301, SCHEMA } from './migrate.js';
import { fileDriver } from './drivers/file.js';
import { log } from './log.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const readSeed = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, 'seed', name), 'utf8'));

export function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}
export function verifyPassword(password, stored) {
  const [salt, hash] = String(stored || '').split(':');
  if (!salt || !hash) return false;
  const test = crypto.scryptSync(password, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(test, 'hex'));
}

function freshDb() {
  const now = new Date().toISOString();
  return {
    meta: { schema: 1, createdAt: now, counters: {} },
    settings: { companyName: 'Uniforms Inventory', lowStockDays: 45 },
    users: [{ id: 'U001', name: 'Administrator', email: 'admin', role: 'Admin', password: hashPassword('admin123'), mustChangePassword: true, active: true, createdAt: now }],
    items: readSeed('items.json'),
    sites: readSeed('sites.json'),
    vendors: readSeed('vendors.json'),
    employees: [],
    movements: [],
    audit: [],
  };
}

let db;
let driver;
let etag = null;
let timer = null;
let writing = null; // promise of the write in flight
let dirty = false;
let serverless = false; // Azure Functions: refresh before each request, write with If-Match after it
const status = { lastSavedAt: null, lastError: null, conflict: null, loadedAt: null };

export async function init(d, opts = {}) {
  serverless = !!opts.serverless;
  if (d) driver = d;
  else if (config.storage === 'sharepoint') {
    const { sharepointDriver } = await import('./drivers/sharepoint.js');
    driver = sharepointDriver();
  } else driver = fileDriver();
  return load();
}
export const DATA_DIR = () => driver?.location || '';
export const driverName = () => driver?.name || 'file';

export async function load() {
  const r = await driver.load();
  etag = r.etag;
  if (!r.json) {
    db = freshDb();
    migrate(db, { nextDocNo, nextId });
    await writeNow();
    log.info('created a new database', { driver: driver.name });
  } else {
    db = JSON.parse(r.json);
    if ((db.meta?.schema || 1) < SCHEMA) {
      // keep an untouched copy before upgrading
      const name = `db-before-schema${SCHEMA}-${localDate()}.json`;
      if (!(await driver.hasBackup(name))) await driver.backup(name, r.json);
      const report = migrate(db, { nextDocNo, nextId });
      log.info(`upgraded data to schema ${SCHEMA}`, report);
      await writeNow();
    }
  }
  const d301 = applyDefaults301(db, nextId);
  if (d301) {
    log.info('applied v3.0.1 defaults (admin users, mail auto-send)', d301);
    await writeNow();
  }
  status.loadedAt = new Date().toISOString();
  return db;
}

export const get = () => db;

const serialiseDb = () => (driver?.name === 'sharepoint' || serverless ? JSON.stringify(db) : JSON.stringify(db, null, 1));

async function writeNow() {
  const json = serialiseDb();
  dirty = false;
  try {
    etag = await driver.write(json, etag);
    status.lastSavedAt = new Date().toISOString();
    status.lastError = null;
  } catch (e) {
    if (e.conflict) return onConflict(json);
    dirty = true;
    status.lastError = { at: new Date().toISOString(), message: String(e.message || e) };
    log.error('could not save data, will retry', { error: status.lastError.message });
    schedule(10000);
  }
}

async function onConflict(localJson) {
  const at = new Date().toISOString();
  const name = `conflict-${at.replace(/[:.]/g, '-')}.json`;
  try {
    await driver.backup(name, localJson);
  } catch (e) {
    log.error('could not keep the conflict copy', { error: String(e.message || e) });
  }
  const lost = (JSON.parse(localJson).audit || []).filter((a) => !status.loadedAt || a.at > status.loadedAt).slice(0, 20);
  await load(); // newer copy from SharePoint
  status.conflict = {
    at, backup: name, lost,
    message: 'The data file in SharePoint was changed outside the app. The newer copy was loaded. Changes made here since the last load were not saved; a copy is kept in Backups/' + name + '.',
  };
  log.error('storage conflict: reloaded newer copy', { backup: name, lostChanges: lost.length });
}

function schedule(ms) {
  clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    if (writing) return schedule(200);
    writing = writeNow().finally(() => (writing = null));
  }, ms);
  timer.unref?.();
}

// ---------- serverless (Azure Static Web Apps Functions) ----------
// Many short-lived instances may run at once, so there is no long-lived in-memory copy to trust:
// before each request the copy is refreshed if the file's ETag changed, and after a changing request the
// whole file is written with If-Match. A 412 means another instance wrote first: the caller reloads and
// runs the request again on the newer data (functions-adapter.js), so no change is ever overwritten.
export const isServerless = () => serverless;
export async function refresh() {
  if (!driver.peek) return;
  const remote = await driver.peek();
  if (remote !== etag || !db) await load();
}
export async function commitStrict() {
  if (!dirty) return false;
  const json = serialiseDb();
  etag = await driver.write(json, etag); // throws { conflict: true } on 412
  dirty = false;
  status.lastSavedAt = new Date().toISOString();
  return true;
}
export function discard() {
  dirty = false;
}

/** mark the database changed; written immediately (file), after a short debounce (SharePoint server),
 *  or at the end of the request (serverless) */
// v4.3.0: work done on the data just before it is saved (keeps site.contracts in step with the Contracts master)
const beforeSave = [];
export const onBeforeSave = (fn) => beforeSave.push(fn);
function runBeforeSave() {
  for (const fn of beforeSave) {
    try {
      fn(db);
    } catch (e) {
      log.error('before-save step failed', { error: String(e?.message || e) });
    }
  }
}

export function save() {
  runBeforeSave();
  if (serverless) {
    dirty = true;
    return;
  }
  if (driver.sync) {
    driver.writeSync(JSON.stringify(db, null, 1));
    status.lastSavedAt = new Date().toISOString();
    return;
  }
  dirty = true;
  schedule(config.spWriteDebounceMs);
}

/** write anything pending now (graceful shutdown, tests) */
export async function flush() {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (writing) await writing;
  if (dirty) await writeNow();
}

export function storageStatus() {
  return { driver: driver.name, location: driver.location, pending: dirty || !!writing, ...status };
}
export function clearConflict() {
  status.conflict = null;
}

// Daily snapshot (once per IST day), keeps the last 30.
let lastBackupDay = '';
export async function dailyBackup() {
  const day = localDate();
  if (day === lastBackupDay) return;
  const name = `db-${day}.json`;
  try {
    if (!(await driver.hasBackup(name))) await driver.backup(name, JSON.stringify(db));
    await driver.pruneBackups(30);
    lastBackupDay = day;
  } catch (e) {
    log.warn('daily backup failed', { error: String(e.message || e) });
  }
}
export const backupNamed = (name) => driver.backup(name, JSON.stringify(db, null, 1));
export const saveDocument = (name, buffer) => driver.saveDocument(name, buffer);
export const readDocument = (name) => (driver.readDocument ? driver.readDocument(name) : null);

// ---------- ids: from server counters (seeded from existing records), so ids never clash or repeat ----------
const PREFIX_COLLECTION = {
  'UNI-': 'items',
  S: 'sites',
  V: 'vendors',
  E: 'employees',
  CUST: 'customers',
  OM: 'opManagers',
  U: 'users',
  M: 'movements',
  R: 'requests',
  ML: 'mails',
  IMP: 'importBatches',
  DOC: 'documents',
  CT: 'contracts',
  CM: 'contractMonths',
};
export function nextId(prefix) {
  db.meta ||= {};
  db.meta.counters ||= {};
  const c = db.meta.counters;
  const coll = PREFIX_COLLECTION[prefix];
  let max = 0;
  if (coll && Array.isArray(db[coll])) {
    for (const r of db[coll]) {
      const id = String(r?.id || '');
      if (!id.startsWith(prefix)) continue;
      const tail = id.slice(prefix.length);
      if (/^\d+$/.test(tail)) max = Math.max(max, Number(tail));
    }
  }
  c[prefix] = Math.max(c[prefix] || 0, max) + 1;
  return `${prefix}${String(c[prefix]).padStart(4, '0')}`;
}

export const DOC_PREFIX = { Delivery: 'DEL', Return: 'RET', Purchase: 'PUR', Adjustment: 'ADJ', Request: 'REQ', GRN: 'GRN', Mail: 'ML', Document: 'DOC' };

// Document numbers like DEL-2611-0003 (year+month of the IST document date), from our counters so they never repeat.
export function nextDocNo(type, date) {
  const prefix = DOC_PREFIX[type] || 'MOV';
  const s = typeof date === 'string' && /^\d{4}-\d{2}/.test(date) ? date : localDate(date ? new Date(date) : new Date());
  const key = `${prefix}-${s.slice(2, 4)}${s.slice(5, 7)}`;
  const c = db.meta.counters;
  c[key] = (c[key] || 0) + 1;
  return `${key}-${String(c[key]).padStart(4, '0')}`;
}

export function audit(user, action, entity, entityId, detail = '') {
  db.audit.unshift({ at: new Date().toISOString(), user: user?.name || 'system', action, entity, entityId, detail });
  if (db.audit.length > 10000) db.audit.length = 10000;
}

// Deletes transactions. Document counters are kept on purpose, so numbers are never reused.
export function resetTransactions() {
  db.movements = [];
  db.requests = [];
}
