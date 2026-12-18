// v4.1 browser check per role. Starts a TEST server on a COPY of data/db.json (the loaded 2026 history), adds one
// user per role, signs in as each, records the menu, opens its pages, checks that roles without stock.view see no
// stock words on any page, and saves screenshots to docs/screenshots-v4.1. Uses Edge or Chrome headless (DevTools).
//   node scripts/screenshots-v41.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(root, 'docs', 'screenshots-v4.1');
fs.mkdirSync(OUT, { recursive: true });
const PORT = 3101, BASE = `http://localhost:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- test data: copy of the live data, admin password known ----
const { hashPassword } = await import(pathToFileURL(path.join(root, 'server', 'store.js')));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'uinv-shots-'));
const db = JSON.parse(fs.readFileSync(path.join(root, 'data', 'db.json'), 'utf8'));
const adm = db.users.find((u) => u.email === 'admin');
Object.assign(adm, { password: hashPassword('Shots@12345'), mustChangePassword: false, active: true });
fs.writeFileSync(path.join(tmp, 'db.json'), JSON.stringify(db));
const server = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, DATA_DIR: tmp, PORT: String(PORT), STORAGE: 'file', AUTH_MODE: 'local', MAIL_PROVIDER: 'outbox', LOG_FORMAT: 'text' }, stdio: 'ignore' });
let up = false;
for (let i = 0; i < 60 && !up; i++) { await sleep(500); up = await fetch(`${BASE}/api/health`).then((r) => r.ok).catch(() => false); }
if (!up) throw new Error('test server did not start');
const api = async (token, p, opts = {}) => fetch(`${BASE}/api${p}`, { method: opts.method || 'GET', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: opts.body ? JSON.stringify(opts.body) : undefined }).then((r) => r.json());
const login = async (email, password, role) => (await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password, role }) }).then((r) => r.json()));
const admin = (await login('admin', 'Shots@12345')).token;
// a busy site for the site roles
const dcs = await api(admin, '/movements?type=Delivery');
const counts = {};
for (const m of dcs) counts[m.siteId] = (counts[m.siteId] || 0) + 1;
const busy = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
const PW = 'Shots@12345';
for (const [name, email, role, extra] of [['Sam Stores', 'store.manager@example.com', 'Store Manager', {}], ['Hana Helpdesk', 'helpdesk@example.com', 'Help Desk', {}], ['Suresh Supervisor', 'supervisor@example.com', 'Shift Incharge / Supervisor', { siteIds: [busy] }], ['Hema HR', 'hr@example.com', 'HR Recruiter', { siteIds: [busy] }]])
  await api(admin, '/users', { method: 'POST', body: { name, email, role, password: PW, ...extra } });

// ---- browser ----
const browserPath = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/opt/pw-browsers/chromium'].find((p) => fs.existsSync(p));
if (!browserPath) throw new Error('No Edge or Chrome found');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'uinv-cdp-'));
const proc = spawn(browserPath, ['--headless=new', '--remote-debugging-port=9334', `--user-data-dir=${profile}`, '--window-size=1440,1000', '--no-first-run', '--disable-gpu', 'about:blank'], { stdio: 'ignore' });
let ver;
for (let i = 0; i < 40 && !ver; i++) { await sleep(250); ver = await fetch('http://127.0.0.1:9334/json/version').then((r) => r.json()).catch(() => null); }
const page = (await fetch('http://127.0.0.1:9334/json/list').then((r) => r.json())).find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let seq = 0;
const pending = new Map();
const errors = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text);
});
const send = (method, params = {}) => new Promise((res) => { const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params })); });
await send('Page.enable');
await send('Runtime.enable');
const evalJs = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;
const go = async (url, wait = 3000) => { await send('Page.navigate', { url }); await sleep(wait); };
const shot = async (name) => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(r.result.data, 'base64')); };
const viewport = (w, h, mobile = false) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile });
await viewport(1440, 1000);

// sign-in page: role list folded away, then the admin preview opened
await go(`${BASE}/`, 2500);
await evalJs(`localStorage.clear(); sessionStorage.clear(); true`);
await go(`${BASE}/`, 2500);
await shot('login');
const loginText = await evalJs('document.body.innerText');
await evalJs(`[...document.querySelectorAll('button')].find((b) => /preview a role/i.test(b.textContent))?.click(); true`);
await sleep(700);
await shot('login-admin-preview-open');

const STOCK_WORDS = /\bStk\b|On hand|On-hand|Available|In stock|Reorder at|Reorder level|Stock value|Inventory budget|Not enough stock|On order/i;
const ROLES = [
  { key: 'admin', email: 'admin', stock: true, pages: ['/', '/stock', '/reorder', '/import', '/roles'] },
  { key: 'store-manager', email: 'store.manager@example.com', stock: true, pages: ['/', '/stock', '/reorder', '/register', '/requests/new', '/new/Delivery'] },
  { key: 'helpdesk', email: 'helpdesk@example.com', stock: false, pages: ['/', '/requests', '/requests/new', '/deliveries', '/new/Delivery', '/reminders'] },
  { key: 'supervisor', email: 'supervisor@example.com', stock: false, pages: ['/', '/requests', '/requests/new', '/deliveries'], mobile: true },
  { key: 'hr', email: 'hr@example.com', stock: false, pages: ['/', '/employees', '/requests/new'], mobile: true },
];
const result = { menus: {}, stockWordsSeen: {}, deepLinks: {}, pageErrors: errors };
for (const r of ROLES) {
  const token = (await login(r.email, r.email === 'admin' ? 'Shots@12345' : PW)).token;
  if (!token) throw new Error(`login failed for ${r.email}`);
  await go(`${BASE}/`, 800);
  await evalJs(`localStorage.setItem('uinv.token', ${JSON.stringify(token)}); sessionStorage.clear(); true`);
  await go(`${BASE}/`, 4000);
  result.menus[r.key] = await evalJs(`[...document.querySelectorAll('.nav-link')].map((a) => a.textContent.replace(/\\d+$/, '').trim())`);
  for (const p of r.pages) {
    await go(`${BASE}${p}`, 3500);
    // on the request form pick the first site so the size boxes show
    if (p === '/requests/new' || p === '/new/Delivery') {
      await evalJs(`(() => { const i = [...document.querySelectorAll('input')].find((x) => /site/i.test(x.closest('.mantine-InputWrapper-root')?.innerText || '')); if (i) { i.click(); i.focus(); } return !!i; })()`);
      await sleep(600);
      await evalJs(`(() => { const o = document.querySelector('[role="option"]'); if (o) o.click(); return !!o; })()`);
      await sleep(1500);
    }
    const text = await evalJs('document.body.innerText') || '';
    const m = text.match(STOCK_WORDS);
    if (m && !r.stock) (result.stockWordsSeen[r.key] ||= []).push(`${p}: "${m[0]}"`);
    await shot(`${r.key}${p === '/' ? '-home' : p.replace(/\//g, '-')}`);
  }
  if (!r.stock) {
    for (const p of ['/stock', '/reorder', '/register', '/stock/count', '/new/Adjustment']) { await go(`${BASE}${p}`, 2000); result.deepLinks[`${r.key} ${p}`] = await evalJs('location.pathname'); }
  }
  if (r.mobile) { await viewport(390, 844, true); await go(`${BASE}/requests/new`, 3500); await shot(`${r.key}-mobile-request`); await viewport(1440, 1000); }
}
result.loginShowsRoleListBeforePreview = /Preview as role/.test(loginText);
fs.writeFileSync(path.join(OUT, 'check.json'), JSON.stringify(result, null, 1));
console.log(JSON.stringify(result, null, 1));
ws.close();
proc.kill();
server.kill();
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(0);
