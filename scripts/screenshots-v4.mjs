// Browser check per role on a TEST server: signs in as each role, records the menu it sees, opens its pages and
// saves screenshots to docs/screenshots-v4. Uses Edge or Chrome in headless mode through the DevTools protocol.
//   node scripts/screenshots-v4.mjs http://localhost:3101
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const BASE = process.argv[2] || 'http://localhost:3101';
const OUT = path.resolve('docs/screenshots-v4');
fs.mkdirSync(OUT, { recursive: true });
const browserPath = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/opt/pw-browsers/chromium'].find((p) => fs.existsSync(p));
if (!browserPath) throw new Error('No Edge or Chrome found');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'uinv-cdp-'));
const proc = spawn(browserPath, ['--headless=new', '--remote-debugging-port=9333', `--user-data-dir=${profile}`, '--window-size=1440,1000', '--no-first-run', '--disable-gpu', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ver;
for (let i = 0; i < 40 && !ver; i++) {
  await sleep(250);
  ver = await fetch('http://127.0.0.1:9333/json/version').then((r) => r.json()).catch(() => null);
}
const targets = await fetch('http://127.0.0.1:9333/json/list').then((r) => r.json());
const page = targets.find((t) => t.type === 'page');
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
const go = async (url, wait = 2500) => { await send('Page.navigate', { url }); await sleep(wait); };
const shot = async (name) => {
  const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(r.result.data, 'base64'));
};
const viewport = (w, h, mobile = false) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile });
const login = async (email, password) => (await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) }).then((r) => r.json())).token;

const ROLES = [
  { key: 'admin', email: 'admin', pw: 'admin123', pages: ['/', '/requests', '/deliveries', '/roles', '/users', '/items', '/documents', '/reminders', '/settings', '/audit'] },
  { key: 'helpdesk', email: 'helpdesk@example.com', pw: 'Demo@1234', pages: ['/', '/requests', '/deliveries', '/stock', '/returns', '/reminders'] },
  { key: 'supervisor', email: 'supervisor@example.com', pw: 'Demo@1234', pages: ['/', '/requests', '/deliveries', '/documents', '/employees'], mobile: true },
  { key: 'hr', email: 'hr@example.com', pw: 'Demo@1234', pages: ['/', '/employees', '/requests'], mobile: true },
];
const menus = {};
await viewport(1440, 1000);
for (const r of ROLES) {
  const token = await login(r.email, r.pw);
  if (!token) throw new Error(`login failed for ${r.email}`);
  await go(`${BASE}/`, 800);
  await evalJs(`localStorage.setItem('uinv.token', ${JSON.stringify(token)}); sessionStorage.clear(); localStorage.removeItem('uinv.scheme'); true`);
  await go(`${BASE}/`, 3500);
  menus[r.key] = await evalJs(`[...document.querySelectorAll('.nav-link')].map((a) => a.textContent.replace(/\\d+$/, '').trim())`);
  for (const p of r.pages) {
    await go(`${BASE}${p}`, 3000);
    await shot(`${r.key}${p === '/' ? '-home' : p.replace(/\//g, '-')}`);
  }
  // deep link to a page outside the role: must land on home
  await go(`${BASE}/settings`, 2500);
  menus[`${r.key}:deepLinkSettings`] = await evalJs('location.pathname');
  // first document pages of the role
  const firstReq = await fetch(`${BASE}/api/requests?status=all`, { headers: { Authorization: `Bearer ${token}` } }).then((x) => x.json()).catch(() => []);
  if (Array.isArray(firstReq) && firstReq[0]) {
    await go(`${BASE}/requests/${firstReq.find((x) => x.stage === 'Closed')?.id || firstReq[0].id}`, 3500);
    await shot(`${r.key}-request-view`);
  }
  if (r.mobile) {
    await viewport(390, 844, true);
    await go(`${BASE}/`, 3000);
    await shot(`${r.key}-mobile-home`);
    await viewport(1440, 1000);
  }
}
// a DC as admin (with value) and the global search
const admin = await login('admin', 'admin123');
const dcs = await fetch(`${BASE}/api/movements?type=Delivery&ack=done`, { headers: { Authorization: `Bearer ${admin}` } }).then((x) => x.json());
await go(`${BASE}/`, 800);
await evalJs(`localStorage.setItem('uinv.token', ${JSON.stringify(admin)}); true`);
if (dcs[0]) {
  await go(`${BASE}/movement/${dcs[0].id}`, 3500);
  await shot('admin-dc-acknowledged');
}
await go(`${BASE}/`, 3000);
await evalJs(`document.querySelector('.search-trigger').click(); true`);
await sleep(500);
await send('Input.insertText', { text: 'DEL' });
await sleep(1500);
await shot('admin-global-search');
await evalJs(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); true`);
await go(`${BASE}/items?wizard=1`, 3000);
await shot('admin-item-wizard');
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
await evalJs(`localStorage.setItem('uinv.scheme', 'dark'); true`);
await go(`${BASE}/`, 3500);
await shot('admin-dashboard-dark');
await evalJs(`localStorage.removeItem('uinv.scheme'); true`);
fs.writeFileSync(path.join(OUT, 'menus.json'), JSON.stringify({ menus, pageErrors: errors }, null, 1));
console.log(JSON.stringify({ menus, pageErrors: errors.slice(0, 10), files: fs.readdirSync(OUT).length }, null, 1));
ws.close();
proc.kill();
