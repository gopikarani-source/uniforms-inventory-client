// v4.2.0 browser check (Playwright, installed Edge or Chrome). Starts a TEST server on a COPY of data/db.json, adds
// one user per role, takes screenshots at 1366x768 and phone width (390x844) into docs/screenshots-v4.2.0 and, in
// "after" mode, asserts the v4.2.0 UI rules:
//   - every StatCard has a tooltip and a drill-down (href or click handler) and is keyboard focusable
//   - no size or status badge is cut off (no ellipsis, label fits)
//   - table headers are position: sticky and stay visible after scrolling
//   - roles without stock.view see no stock words and no stock KPI cards
//   - the sign-in page shows the role rights matrix without signing in
//   node scripts/ui-check-v42.mjs before|after
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const MODE = process.argv[2] === 'before' ? 'before' : 'after';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(root, 'docs', 'screenshots-v4.2.0');
fs.mkdirSync(OUT, { recursive: true });
const PORT = Number(process.env.UI_PORT || 3102), BASE = `http://localhost:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const { hashPassword } = await import(pathToFileURL(path.join(root, 'server', 'store.js')));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'uinv-ui42-'));
const db = JSON.parse(fs.readFileSync(path.join(root, 'data', 'db.json'), 'utf8'));
const PW = 'Shots@12345';
const adm = db.users.find((u) => u.email === 'admin');
Object.assign(adm, { password: hashPassword(PW), mustChangePassword: false, active: true });
fs.writeFileSync(path.join(tmp, 'db.json'), JSON.stringify(db));
const server = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, DATA_DIR: tmp, PORT: String(PORT), STORAGE: 'file', AUTH_MODE: 'local', MAIL_PROVIDER: 'outbox', LOG_FORMAT: 'text' }, stdio: 'ignore' });
let up = false;
for (let i = 0; i < 60 && !up; i++) { await sleep(500); up = await fetch(`${BASE}/api/health`).then((r) => r.ok).catch(() => false); }
if (!up) throw new Error('test server did not start');
const api = async (token, p, opts = {}) => fetch(`${BASE}/api${p}`, { method: opts.method || 'GET', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: opts.body ? JSON.stringify(opts.body) : undefined }).then((r) => r.json());
const login = async (email, password, role) => fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password, role }) }).then((r) => r.json());
const admin = (await login('admin', PW)).token;
const dcs = await api(admin, '/movements?type=Delivery');
const counts = {};
for (const m of dcs) counts[m.siteId] = (counts[m.siteId] || 0) + 1;
const busy = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0];
for (const [name, email, role, extra] of [['Sam Stores', 'store.manager@example.com', 'Store Manager', {}], ['Hana Helpdesk', 'helpdesk@example.com', 'Help Desk', {}], ['Suresh Supervisor', 'supervisor@example.com', 'Shift Incharge / Supervisor', { siteIds: [busy] }], ['Hema HR', 'hr@example.com', 'HR Recruiter', { siteIds: [busy] }]])
  await api(admin, '/users', { method: 'POST', body: { name, email, role, password: PW, ...extra } });

const executablePath = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/opt/pw-browsers/chromium'].find((p) => fs.existsSync(p));
const browser = await chromium.launch({ executablePath, headless: true });
const failures = [];
const notes = [];
const check = (ok, msg) => { if (!ok) failures.push(msg); };
const pageErrors = [];

async function session(email, viewport = { width: 1366, height: 768 }, mobile = false) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => pageErrors.push(`${email} ${page.url()}: ${e.message}`));
  if (email) {
    const token = (await login(email, PW)).token;
    if (!token) throw new Error(`login failed for ${email}`);
    await page.goto(`${BASE}/`);
    await page.evaluate((t) => { localStorage.setItem('uinv.token', t); sessionStorage.clear(); }, token);
  }
  return { ctx, page };
}
const open = async (page, p, wait = 2500) => { await page.goto(`${BASE}${p}`); await page.waitForLoadState('networkidle').catch(() => {}); await sleep(wait); };
const shot = (page, name, full = false) => page.screenshot({ path: path.join(OUT, `${MODE}-${name}.png`), fullPage: full });

// ---- page rules (after mode) ----
async function auditPage(page, label) {
  const r = await page.evaluate(() => {
    const out = { cards: [], badges: [], theads: [] };
    for (const c of document.querySelectorAll('[data-stat-card]')) {
      out.cards.push({ label: c.getAttribute('data-stat-card'), tip: c.getAttribute('data-tooltip') === '1', drill: c.getAttribute('data-drill') === '1', focus: c.tabIndex >= 0 });
    }
    for (const b of document.querySelectorAll('.size-chip, .status-chip')) {
      const lab = b.querySelector('.mantine-Badge-label') || b;
      const cs = getComputedStyle(lab);
      out.badges.push({ text: b.textContent, cut: lab.scrollWidth > lab.clientWidth + 1 || /…|\.\.\.$/.test(b.textContent || ''), ellipsis: cs.textOverflow === 'ellipsis' && lab.scrollWidth > lab.clientWidth + 1 });
    }
    for (const t of document.querySelectorAll('table thead')) {
      if (t.closest('[role="dialog"]') || t.closest('.no-sticky')) continue;
      const th = t.querySelector('th');
      if (!th || !t.offsetParent) continue;
      out.theads.push({ pos: getComputedStyle(t).position, thPos: getComputedStyle(th).position });
    }
    return out;
  });
  for (const c of r.cards) {
    check(c.tip, `${label}: card "${c.label}" has no tooltip`);
    check(c.drill, `${label}: card "${c.label}" has no drill-down`);
    check(c.focus, `${label}: card "${c.label}" is not keyboard focusable`);
  }
  for (const b of r.badges) check(!b.cut && !b.ellipsis, `${label}: badge "${b.text}" is cut off`);
  for (const t of r.theads) check(t.pos === 'sticky' || t.thPos === 'sticky', `${label}: table header is not sticky (${t.pos}/${t.thPos})`);
  notes.push(`${label}: ${r.cards.length} cards, ${r.badges.length} size/status chips, ${r.theads.length} tables`);
  return r;
}
/** scroll down and confirm the first data table header is still on screen below the top bar */
async function stickyAfterScroll(page, label) {
  const res = await page.evaluate(async () => {
    const t = [...document.querySelectorAll('table thead')].find((x) => x.offsetParent && !x.closest('[role="dialog"]') && x.closest('table').querySelectorAll('tbody tr').length > 12);
    if (!t) return { skip: true };
    const table = t.closest('table');
    const sc = t.closest('.dt-scroll');
    if (sc && sc.scrollHeight > sc.clientHeight + 10) { window.scrollTo(0, sc.getBoundingClientRect().top + window.scrollY - 80); sc.scrollTop = 400; }
    else window.scrollTo(0, table.getBoundingClientRect().top + window.scrollY + 400);
    await new Promise((r) => setTimeout(r, 300));
    const box = t.getBoundingClientRect();
    return { top: Math.round(box.top), bottom: Math.round(box.bottom), vh: window.innerHeight };
  });
  if (res.skip) return notes.push(`${label}: no long table to scroll`);
  check(res.top >= 50 && res.bottom <= res.vh, `${label}: header not visible after scroll (top ${res.top})`);
  notes.push(`${label}: header top after scroll ${res.top}px`);
}

const STOCK_WORDS = /\bStk\b|On hand|On-hand|Available|In stock|Reorder at|Reorder level|Stock value|Inventory budget|Not enough stock|On order/i;

// ---- sign-in page ----
{
  const { ctx, page } = await session(null);
  await open(page, '/', 2000);
  await shot(page, 'login');
  if (MODE === 'after') {
    const txt = await page.evaluate(() => document.body.innerText);
    check(/Check role rights/i.test(txt), 'login: no "Check role rights" section');
    await page.getByRole('button', { name: /Check role rights/i }).first().click().catch(() => failures.push('login: cannot open role rights'));
    await sleep(1200);
    const m = await page.evaluate(() => document.querySelectorAll('[data-role-matrix] tbody tr').length);
    check(m > 5, `login: role rights matrix has ${m} rows`);
    await shot(page, 'login-role-rights');
    const sel = await page.evaluate(() => !!document.querySelector('[data-preview-role]'));
    check(sel, 'login: preview role dropdown is not visible');
    await page.keyboard.press('Escape');
  }
  // phone
  const ph = await session(null, { width: 390, height: 844 }, true);
  await open(ph.page, '/', 2000);
  await shot(ph.page, 'login-phone', true);
  await ph.ctx.close();
  await ctx.close();
}

// ---- admin pages ----
{
  const { ctx, page } = await session('admin');
  const pages = [['dashboard', '/'], ['reorder', '/reorder'], ['stock-list', '/stock?view=list'], ['stock-grid', '/stock?view=matrix'], ['register', '/register'], ['requests', '/requests?status=all'], ['budgets', '/budgets'], ['deliveries', '/deliveries'], ['purchases', '/purchases'], ['returns', '/returns'], ['reports', '/reports'], ['employees', '/employees'], ['roles', '/roles'], ['approvals', '/approvals'], ['reminders', '/reminders'], ['sites', '/sites'], ['customers', '/customers'], ['users', '/users']];
  for (const [name, p] of pages) {
    await open(page, p, name === 'dashboard' ? 4000 : 2500);
    if (name === 'stock-list' || name === 'stock-grid') {
      await page.evaluate((v) => localStorage.setItem('uinv.stockView', v), name === 'stock-list' ? 'list' : 'matrix');
      await open(page, '/stock', 2500);
    }
    const keyShots = ['dashboard', 'reorder', 'stock-list', 'stock-grid', 'register', 'requests', 'budgets', 'roles'];
    if (keyShots.includes(name)) await shot(page, `admin-${name}`);
    if (MODE === 'after') {
      await auditPage(page, `admin ${name}`);
      if (['reorder', 'stock-list', 'register', 'requests', 'deliveries'].includes(name)) {
        await stickyAfterScroll(page, `admin ${name}`);
        if (keyShots.includes(name)) await shot(page, `admin-${name}-scrolled`);
      }
    } else if (['reorder', 'stock-list', 'register'].includes(name)) {
      await page.mouse.wheel(0, 900);
      await sleep(500);
      await shot(page, `admin-${name}-scrolled`);
    }
  }
  if (MODE === 'after') {
    // hover a KPI card on the reorder page and the stock page: tooltip shows; click drills
    await open(page, '/reorder', 2500);
    const card = page.locator('[data-stat-card]').first();
    await card.hover();
    await sleep(900);
    await shot(page, 'admin-reorder-kpi-tooltip');
    const tipShown = await page.evaluate(() => !!document.querySelector('.mantine-Tooltip-tooltip'));
    check(tipShown, 'reorder: KPI tooltip does not show on hover');
    await open(page, '/stock', 2500);
    await page.locator('[data-stat-card="Low stock"]').click().catch(() => failures.push('stock: cannot click Low stock card'));
    await sleep(1200);
    check(/status=Low/.test(page.url()), `stock: Low stock card did not filter (url ${page.url()})`);
    // dashboard charts: legend + labels
    await open(page, '/', 4000);
    const dash = await page.evaluate(() => ({
      legends: [...document.querySelectorAll('[data-chart-legend]')].map((l) => l.getAttribute('data-chart-legend')),
      catLabels: document.querySelectorAll('[data-chart="category"] .recharts-label-list text, [data-chart="category"] .recharts-label').length,
      catTicks: document.querySelectorAll('[data-chart="category"] .recharts-xAxis .recharts-cartesian-axis-tick, [data-chart="category"] .recharts-yAxis .recharts-cartesian-axis-tick').length,
      donutLabels: document.querySelectorAll('[data-chart="stock-donut"] .recharts-pie-labels text, [data-chart="stock-donut"] .recharts-pie-label-text').length,
    }));
    check(dash.legends.includes('sites'), 'dashboard: sites chart has no status legend');
    check(dash.catLabels > 0, 'dashboard: category chart has no data labels');
    check(dash.catTicks > 0, 'dashboard: category chart has no category axis labels');
    check(dash.donutLabels > 0, 'dashboard: stock donut has no slice labels');
    notes.push(`dashboard charts: ${JSON.stringify(dash)}`);
    const siteChart = page.locator('[data-chart="sites"]');
    await siteChart.scrollIntoViewIfNeeded();
    await shot(page, 'admin-dashboard-charts', true);
    // preview banner via the sidebar switch
    await open(page, '/roles', 2500);
    await shot(page, 'admin-roles');
  }
  await ctx.close();
}

// ---- admin preview from the sign-in page ----
if (MODE === 'after') {
  const { ctx, page } = await session(null);
  await open(page, '/', 2000);
  await page.getByLabel(/Username or e-mail/i).fill('admin');
  await page.getByLabel(/^Password/i).fill(PW);
  await page.locator('[data-preview-role]').first().click();
  await sleep(400);
  await page.getByRole('option', { name: /Help Desk/ }).click();
  await page.getByRole('button', { name: /^Sign in/ }).click();
  await sleep(3500);
  const banner = await page.evaluate(() => document.body.innerText);
  check(/Previewing as Help Desk, read-only/i.test(banner), 'preview: banner "Previewing as Help Desk, read-only" missing');
  await shot(page, 'admin-preview-helpdesk');
  await ctx.close();
}

// ---- other roles: stock hiding still holds, cards still have tooltips ----
for (const [key, email, stock] of [['store-manager', 'store.manager@example.com', true], ['helpdesk', 'helpdesk@example.com', false], ['supervisor', 'supervisor@example.com', false], ['hr', 'hr@example.com', false]]) {
  const { ctx, page } = await session(email);
  for (const p of ['/', '/requests']) {
    await open(page, p, 3000);
    const text = await page.evaluate(() => document.body.innerText);
    const m = text.match(STOCK_WORDS);
    if (!stock) check(!m, `${key} ${p}: shows stock word "${m?.[0]}"`);
    if (MODE === 'after') await auditPage(page, `${key} ${p}`);
    await shot(page, `${key}${p === '/' ? '-home' : p.replace(/\//g, '-')}`);
  }
  if (!stock) for (const p of ['/stock', '/reorder', '/register']) { await open(page, p, 1500); check(!page.url().endsWith(p), `${key}: ${p} opened`); }
  await ctx.close();
}

// ---- phone width ----
{
  const { ctx, page } = await session('admin', { width: 390, height: 844 }, true);
  for (const [name, p] of [['dashboard', '/'], ['reorder', '/reorder'], ['stock', '/stock'], ['register', '/register'], ['requests', '/requests']]) {
    await open(page, p, 3000);
    await shot(page, `phone-${name}`);
    if (MODE === 'after') {
      await auditPage(page, `phone ${name}`);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      check(overflow <= 2, `phone ${name}: page scrolls sideways by ${overflow}px`);
    }
  }
  await page.evaluate(() => localStorage.setItem('uinv.stockView', 'matrix'));
  await open(page, '/stock', 3000);
  await shot(page, 'phone-stock-grid');
  await ctx.close();
}

await browser.close();
server.kill();
fs.rmSync(tmp, { recursive: true, force: true });
const result = { mode: MODE, failures, notes, pageErrors };
fs.writeFileSync(path.join(OUT, `${MODE}-check.json`), JSON.stringify(result, null, 1));
console.log(JSON.stringify(result, null, 1));
process.exit(MODE === 'after' && (failures.length || pageErrors.length) ? 1 : 0);
