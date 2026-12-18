// In-browser API for the offline demo. The real server code (server/app.js and everything it uses:
// store, auth, perms, stock, budgets, contracts, documents, ...) runs here against the snapshot that is
// embedded in the page, in memory only. Every request the web app makes to /api is answered by it, so
// permissions, "View as role", site scope and the amount / stock redaction behave as on the real server.
// Nothing is stored: any change (save, import, delete, apply, mail) is refused with "Demo, read only".
import * as store from '../server/store.js';
import { dispatch } from './shims/express.js';

export const READ_ONLY_MESSAGE = 'Demo, read only. Changes are not saved in this copy.';
// requests that change nothing and are needed to use the demo
const ALLOWED_WRITES = [/^\/api\/auth\/login$/, /^\/api\/auth\/logout$/, /^\/api\/users\/scope-preview$/];
const DEMO_PASSWORD = 'demo';

let app = null;
let demoUser = null;
export const meta = { snapshotAt: '', snapshotLabel: '' };

function readEmbedded(id) {
  const el = document.getElementById(id);
  if (!el) throw new Error(`The demo data (${id}) is missing from this page.`);
  return el.textContent;
}

const memoryDriver = (json) => ({
  name: 'demo',
  location: '',
  async load() { return { json, etag: null }; },
  async write() { return null; },
  writeSync() {},
  async backup() { return ''; },
  async hasBackup() { return true; },
  async pruneBackups() {},
  async saveDocument() { return ''; },
  async readDocument() { return null; },
});

export async function boot() {
  Object.assign(meta, JSON.parse(readEmbedded('demo-meta')));
  const raw = JSON.parse(readEmbedded('demo-db'));
  // no password hash of a real account travels in the demo file
  for (const u of raw.users || []) delete u.password;
  await store.init(memoryDriver(JSON.stringify(raw)), { serverless: true });
  const db = store.get();
  demoUser = db.users.find((u) => u.role === 'Admin' && u.active !== false) || db.users[0];
  demoUser.password = store.hashPassword(DEMO_PASSWORD);
  delete demoUser.mustChangePassword;
  app = (await import('../server/app.js')).app;
  // open directly as Admin: a fresh session for this page
  const auth = await import('../server/auth.js');
  const r = auth.login(demoUser.email, DEMO_PASSWORD, 'demo');
  try {
    localStorage.setItem('uinv.token', r.token);
  } catch {
    /* storage blocked: the sign-in page still works (any password) */
  }
  installFetch();
}

let toastTimer = null;
export function readOnlyToast(text = READ_ONLY_MESSAGE) {
  let el = document.getElementById('demo-toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'demo-toast';
    el.setAttribute('role', 'status');
    document.body.appendChild(el);
  }
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 4500);
}

function headerObject(h) {
  const out = {};
  if (!h) return out;
  if (typeof h.forEach === 'function' && !Array.isArray(h)) h.forEach((v, k) => (out[k.toLowerCase()] = v));
  else if (Array.isArray(h)) h.forEach(([k, v]) => (out[k.toLowerCase()] = v));
  else Object.entries(h).forEach(([k, v]) => (out[k.toLowerCase()] = String(v)));
  return out;
}

async function handle(url, init) {
  const method = String(init.method || 'GET').toUpperCase();
  const headers = headerObject(init.headers);
  let body = {};
  if (init.body != null) {
    try { body = JSON.parse(typeof init.body === 'string' ? init.body : await new Response(init.body).text()); } catch { body = {}; }
  }
  const path = new URL(url, 'http://demo.local').pathname;
  if (!['GET', 'HEAD'].includes(method) && !ALLOWED_WRITES.some((re) => re.test(path))) {
    readOnlyToast();
    return { status: 403, headers: { 'content-type': 'application/json' }, body: new TextEncoder().encode(JSON.stringify({ error: READ_ONLY_MESSAGE, code: 'DEMO_READ_ONLY' })) };
  }
  // the sign-in page of the demo takes any password and signs in as the demo Admin
  if (path === '/api/auth/login') body = { email: demoUser.email, password: DEMO_PASSWORD, role: body?.role || '' };
  const r = await dispatch(app, { method, url, headers, body });
  // whatever a request did to the in-memory copy is never written anywhere
  store.discard();
  return r;
}

function installFetch() {
  const realFetch = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    let p = url;
    try {
      const u = new URL(url, 'http://demo.local');
      if (u.protocol === 'file:' || u.host === 'demo.local' || u.origin === window.location.origin) p = u.pathname.replace(/^.*?(\/api\/)/, '$1') + u.search;
    } catch { /* keep */ }
    if (!/^\/api(\/|$)/.test(p)) return realFetch(input, init);
    if (typeof input !== 'string' && !(input instanceof URL)) init = { method: input.method, headers: input.headers, ...init };
    const r = await handle(p, init);
    const noBody = [204, 205, 304].includes(r.status) || String(init.method || 'GET').toUpperCase() === 'HEAD';
    const h = new Headers();
    for (const [k, v] of Object.entries(r.headers)) h.set(k, Array.isArray(v) ? v.join(', ') : String(v));
    return new Response(noBody ? null : r.body, { status: r.status, headers: h });
  };
}
