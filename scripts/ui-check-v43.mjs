// v4.3.0 browser check (Playwright, installed Edge or Chrome). Starts a TEST server on a COPY of the data, adds one
// user per role, takes screenshots at 1366x768 and phone width (390x844) into docs/screenshots-v4.3.0 and, in "after"
// mode, checks the six v4.3.0 items:
//   1 Employees import: button for HR / Admin, template + upload, preview with a fuzzy site suggestion
//   2 Masters as tabs and the Contracts master
//   3 Segment / BU / Region filters on Reports (4 tabs), Dashboard, Budgets, Requests, Deliveries, Register; chips + Reset
//   4 Budgets filters: fiscal year, customer / site / contract, org, status chips, URL kept
//   5 Users access scope chips, role counts, Roles link, Preview as this user (read-only banner)
//   6 Stock chips toggle, cards toggle, selection bar + show selected only; filters not sticky from the sidebar, back
//     restores them (Stock, Employees, Requests)
//   node scripts/ui-check-v43.mjs before|after
// "before" runs the v4.2.0 copy in _backup_v4.2.0 on the pre-upgrade backup of the data.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import ExcelJS from 'exceljs';

const MODE = process.argv[2] === 'before' ? 'before' : 'after';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const appRoot = MODE === 'before' ? path.join(root, '_backup_v4.2.0') : root;
const OUT = path.join(root, 'docs', 'screenshots-v4.3.0');
fs.mkdirSync(OUT, { recursive: true });
const PORT = Number(process.env.UI_PORT || (MODE === 'before' ? 3097 : 3103)), BASE = `http://localhost:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const { hashPassword } = await import(pathToFileURL(path.join(appRoot, 'server', 'store.js')));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'uinv-ui43-'));
const srcDb = MODE === 'before' && fs.existsSync(path.join(root, 'data', 'backups', 'db-before-v4.3.0-2026-12-05.json'))
  ? path.join(root, 'data', 'backups', 'db-before-v4.3.0-2026-12-05.json') : path.join(root, 'data', 'db.json');
const db = JSON.parse(fs.readFileSync(srcDb, 'utf8'));
const PW = 'Shots@12345';
const adm = db.users.find((u) => u.email === 'admin');
Object.assign(adm, { password: hashPassword(PW), mustChangePassword: false, active: true });
fs.writeFileSync(path.join(tmp, 'db.json'), JSON.stringify(db));
const server = spawn(process.execPath, ['server/index.js'], { cwd: appRoot, env: { ...process.env, DATA_DIR: tmp, PORT: String(PORT), STORAGE: 'file', AUTH_MODE: 'local', MAIL_PROVIDER: 'outbox', LOG_FORMAT: 'text' }, stdio: 'ignore' });
let up = false;
for (let i = 0; i < 90 && !up; i++) { await sleep(500); up = await fetch(`${BASE}/api/health`).then((r) => r.ok).catch(() => false); }
if (!up) throw new Error('test server did not start');
const api = async (token, p, opts = {}) => fetch(`${BASE}/api${p}`, { method: opts.method || 'GET', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: opts.body ? JSON.stringify(opts.body) : undefined }).then((r) => r.json());
const login = async (email, password) => fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) }).then((r) => r.json());
const admin = (await login('admin', PW)).token;
const dcs = await api(admin, '/movements?type=Delivery');
const counts = {};
for (const m of dcs) counts[m.siteId] = (counts[m.siteId] || 0) + 1;
const busy = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0];
const sites = await api(admin, '/sites');
const busySite = sites.find((s) => s.id === busy);
for (const [name, email, role, extra] of [['Sam Stores', 'store.manager@example.com', 'Store Manager', {}], ['Hana Helpdesk', 'helpdesk@example.com', 'Help Desk', {}], ['Suresh Supervisor', 'supervisor@example.com', 'Shift Incharge / Supervisor', { siteIds: [busy] }], ['Hema HR', 'hr@example.com', 'HR Recruiter', { siteIds: [busy] }], ['Nila Nobody', 'nosites@example.com', 'Shift Incharge / Supervisor', { siteIds: [] }]])
  await api(admin, '/users', { method: 'POST', body: { name, email, role, password: PW, ...extra } });

const executablePath = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/opt/pw-browsers/chromium'].find((p) => fs.existsSync(p));
const browser = await chromium.launch({ executablePath, headless: true });
const failures = [];
const passes = [];
const notes = [];
const check = (ok, msg) => { (ok ? passes : failures).push(msg); };
const pageErrors = [];

async function session(email, viewport = { width: 1366, height: 768 }, mobile = false) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile, acceptDownloads: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => pageErrors.push(`${email} ${page.url()}: ${e.message}`));
  const token = (await login(email, PW)).token;
  if (!token) throw new Error(`login failed for ${email}`);
  await page.goto(`${BASE}/`);
  await page.evaluate((t) => { localStorage.setItem('uinv.token', t); sessionStorage.clear(); }, token);
  return { ctx, page };
}
const open = async (page, p, wait = 2500) => { await page.goto(`${BASE}${p}`); await page.waitForLoadState('networkidle').catch(() => {}); await sleep(wait); };
const shot = (page, name, full = false) => page.screenshot({ path: path.join(OUT, `${MODE}-${name}.png`), fullPage: full });
const q = (page, sel) => page.evaluate((s) => document.querySelectorAll(s).length, sel);
const urlHas = (page, re) => re.test(decodeURIComponent(page.url()));
const rows = (page) => page.evaluate(() => { const t = [...document.querySelectorAll('table')].find((x) => x.offsetParent && !x.closest('[role="dialog"]')); return t ? t.querySelectorAll('tbody tr').length : 0; });

// ---------------------------------------------------------------- shots that exist in both versions
const DESKTOP = [['stock', '/stock'], ['employees', '/employees'], ['customers', '/customers'], ['sites', '/sites'], ['budgets', '/budgets'], ['reports', '/reports'], ['dashboard', '/'], ['requests', '/requests?status=all'], ['deliveries', '/deliveries'], ['register', '/register'], ['users', '/users'], ['roles', '/roles']];
{
  const { ctx, page } = await session('admin');
  await page.evaluate(() => localStorage.setItem('uinv.stockView', 'list'));
  for (const [name, p] of DESKTOP) { await open(page, p, name === 'dashboard' ? 4000 : 2500); await shot(page, `admin-${name}`); }
  await ctx.close();
}
{
  const { ctx, page } = await session('admin', { width: 390, height: 844 }, true);
  await page.evaluate(() => localStorage.setItem('uinv.stockView', 'list'));
  for (const [name, p] of [['stock', '/stock'], ['employees', '/employees'], ['budgets', '/budgets'], ['customers', '/customers'], ['users', '/users']]) {
    await open(page, p, 3000);
    await shot(page, `phone-${name}`);
    if (MODE === 'after') {
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      check(overflow <= 2, `phone ${name}: no sideways scroll (${overflow}px)`);
    }
  }
  if (MODE === 'after') { await open(page, '/contracts', 3000); await shot(page, 'phone-contracts'); }
  await ctx.close();
}
{
  const { ctx, page } = await session('hr@example.com');
  await open(page, '/employees', 3000);
  await shot(page, 'hr-employees');
  await ctx.close();
}

if (MODE === 'after') {
  // ------------------------------------------------------------ 1. employees import
  const tplRes = await fetch(`${BASE}/api/import/template/employees`, { headers: { Authorization: `Bearer ${(await login('hr@example.com', PW)).token}` } });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(await tplRes.arrayBuffer()));
  const typo = busySite.name.slice(0, -1) + (busySite.name.slice(-1) === 'x' ? 'y' : 'x');
  wb.getWorksheet('Data').getRow(2).values = ['UI43A', 'Ui Check One', busySite.name, 'Housekeeper'];
  wb.getWorksheet('Data').getRow(3).values = ['UI43B', 'Ui Check Two', typo, 'Supervisor'];
  const xlsx = path.join(tmp, 'joiners.xlsx');
  await wb.xlsx.writeFile(xlsx);
  for (const who of ['hr@example.com', 'admin']) {
    const { ctx, page } = await session(who);
    await open(page, '/employees', 2500);
    const btn = page.getByRole('button', { name: /Import employees/i });
    check(await btn.count() > 0, `1 employees import: ${who} sees "Import employees"`);
    if (await btn.count()) {
      await btn.first().click();
      await sleep(800);
      check(await q(page, '[data-import-dialog="employees"]') > 0, `1 employees import: dialog opens for ${who}`);
      await page.locator('input[type=file]').last().setInputFiles(xlsx);
      await sleep(2500);
      const un = await q(page, '[data-unmatched]');
      check(un > 0, `1 employees import: preview offers a site match for the misspelt site (${who})`);
      await page.locator('[data-unmatched] input').first().click().catch(() => {});
      await sleep(700);
      const opts = await page.evaluate(() => [...document.querySelectorAll('[role="listbox"] [role="option"]')].filter((o) => o.offsetParent).map((o) => o.textContent));
      check(opts[0] === busySite.name, `1 employees import: first suggestion is the right site (${opts.slice(0, 3).join(', ')})`);
      if (who.startsWith('hr')) await shot(page, 'hr-1-employees-import-preview');
    }
    await ctx.close();
  }
  {
    const { ctx, page } = await session('helpdesk@example.com');
    await open(page, '/employees', 2500);
    check(await page.getByRole('button', { name: /Import employees/i }).count() === 0, '1 employees import: Help Desk has no import button');
    await ctx.close();
  }

  const { ctx, page } = await session('admin');
  // ------------------------------------------------------------ 2. masters tabs + contracts
  for (const p of ['/customers', '/sites', '/contracts', '/vendors', '/items']) {
    await open(page, p, 2000);
    check(await q(page, '[data-masters-tabs]') > 0, `2 masters: tab bar on ${p}`);
  }
  await open(page, '/contracts', 2500);
  const tabs = await page.evaluate(() => [...document.querySelectorAll('[data-masters-tabs] [role="tab"]')].map((t) => t.textContent));
  check(['Customers', 'Sites', 'Contracts', 'OP managers', 'Vendors', 'Items'].every((l) => tabs.some((t) => t.startsWith(l))), `2 masters: six tabs (${tabs.join(' | ')})`);
  check(await rows(page) > 0, `2 contracts: list has rows (${await rows(page)})`);
  const ctext = await page.evaluate(() => document.body.innerText);
  check(/Approved HC|headcount/i.test(ctext) && /Budget/i.test(ctext), '2 contracts: HC and budget shown');
  await shot(page, 'admin-2-contracts');
  await page.locator('table tbody tr').first().click();
  await sleep(1200);
  check(await q(page, '[role="dialog"]') > 0, '2 contracts: a row opens the contract');
  await shot(page, 'admin-2-contract-edit');
  await page.keyboard.press('Escape');
  await open(page, '/customers?tab=om', 2000);
  const omTab = await page.evaluate(() => document.querySelector('[data-masters-tabs] [aria-selected="true"]')?.textContent || '');
  check(/^OP managers/.test(omTab), `2 masters: OP managers tab selected (${omTab})`);
  await shot(page, 'admin-2-op-managers');
  await open(page, '/customers', 2500);
  const missCard = page.locator('[data-stat-card*="Missing"], [data-stat-card*="missing"], [data-stat-card*="Not set"]');
  check(await missCard.count() > 0, '3 data quality: a missing Segment / BU / Region card on Customers');
  if (await missCard.count()) {
    await missCard.first().click();
    await sleep(1500);
    check(await q(page, '[role="dialog"]') > 0, '3 data quality: the card opens the gaps list and helper');
    await shot(page, 'admin-3-classification-helper');
    await page.keyboard.press('Escape');
  }

  // ------------------------------------------------------------ 3. org filters on every listed page
  for (const [label, p] of [['dashboard', '/'], ['budgets', '/budgets'], ['requests', '/requests?status=all'], ['deliveries', '/deliveries'], ['register', '/register'], ['stock register', '/register'], ['reports sites', '/reports?tab=sites'], ['reports items', '/reports?tab=items'], ['reports months', '/reports?tab=months'], ['reports vendors', '/reports?tab=vendors']]) {
    await open(page, p, label === 'dashboard' ? 3500 : 2500);
    const f = await page.evaluate(() => ['seg', 'bu', 'region'].map((k) => !!document.querySelector(`[data-filter="${k}"]`)));
    check(f.every(Boolean), `3 org filters: Segment / BU / Region on ${label}`);
  }
  for (const [label, p] of [['budgets', '/budgets?region=__none'], ['requests', '/requests?status=all&region=__none'], ['deliveries', '/deliveries?region=__none'], ['register', '/register?region=__none'], ['reports', '/reports?tab=sites&region=__none']]) {
    await open(page, p, 2500);
    check(await q(page, '[data-chip="region"]') > 0, `3 chips: Region chip shows on ${label}`);
    const txt = await page.evaluate(() => document.querySelector('[data-chip="region"]')?.textContent || '');
    check(/Not set/.test(txt), `3 chips: "Not set" label on ${label} (${txt})`);
    if (label === 'reports') await shot(page, 'admin-3-reports-org-filter');
    await page.locator('[data-reset-filters]').first().click().catch(() => {});
    await sleep(900);
    check(!urlHas(page, /region=/), `3 Reset clears the filter on ${label}`);
  }
  await open(page, '/?region=__none', 3500);
  await shot(page, 'admin-3-dashboard-org-filter');

  // ------------------------------------------------------------ 4. budgets
  await open(page, '/budgets', 2500);
  const bt = await page.evaluate(() => document.body.innerText);
  check(/Fiscal year/.test(bt), '4 budgets: Fiscal year select');
  for (const lab of ['Customer', 'Site', 'Contract']) check(await page.getByLabel(new RegExp(`^${lab}`)).count() > 0 || bt.includes(lab), `4 budgets: ${lab} filter`);
  check(await q(page, '[data-quick-chips="Status"] [data-chip-value="Over"]') > 0, '4 budgets: Over / Near / Within chips');
  await page.locator('[data-quick-chips="Status"] [data-chip-value="Over"]').click();
  await sleep(1200);
  check(urlHas(page, /health=Over/), '4 budgets: status chip goes into the URL');
  check(await q(page, '[data-chip="health"]') > 0, '4 budgets: status chip shown in the active filters');
  await page.locator('[data-quick-chips="Status"] [data-chip-value="Over"]').click();
  await sleep(900);
  check(!urlHas(page, /health=/), '4 budgets: clicking the active chip clears it');
  const fyVal = await page.evaluate(() => { const y = new Date().getMonth() >= 3 ? new Date().getFullYear() : new Date().getFullYear() - 1; return String(y); });
  await open(page, `/budgets?from=${fyVal}-04&to=${Number(fyVal) + 1}-03&health=Over&region=__none`, 3000);
  check(await q(page, '[data-chip="from"], [data-chip="to"]') > 0 && await q(page, '[data-chip="health"]') > 0 && await q(page, '[data-chip="region"]') > 0, '4 budgets: filters restored from the URL (FY, status, region)');
  await shot(page, 'admin-4-budgets-filters');
  await page.reload(); await sleep(2500);
  check(urlHas(page, /health=Over/) && urlHas(page, /region=__none/), '4 budgets: filters survive a reload');

  // ------------------------------------------------------------ 5. roles and users
  await open(page, '/roles', 2500);
  check(await q(page, '[data-assign-sites-link]') > 0, '5 roles: "Assign sites to users" link');
  check(await q(page, '[data-role-users]') > 0, '5 roles: user counts link to the users list');
  await shot(page, 'admin-5-roles');
  await page.locator('[data-assign-sites-link]').first().click();
  await sleep(1500);
  check(urlHas(page, /\/users\?scope=assigned/), `5 roles: link opens Users filtered to assigned scope (${page.url()})`);
  await open(page, '/users', 2500);
  check(await q(page, '[data-scope-chip]') > 0, '5 users: "N sites" scope chip');
  check(await q(page, '[data-scope-warning]') > 0, '5 users: "No sites assigned: sees nothing" warning');
  check(await q(page, '[data-role-count]') > 0, '5 users: role user counts');
  await shot(page, 'admin-5-users');
  await page.locator('[data-role-count="HR Recruiter"]').click().catch(() => {});
  await sleep(1000);
  check(urlHas(page, /role=HR(\+| )Recruiter/) && await rows(page) >= 1, '5 users: a role count filters the list');
  await open(page, '/users', 2500);
  await page.getByText('Suresh Supervisor').first().click();
  await sleep(1500);
  check(await q(page, '[data-access-scope]') > 0, '5 users: Access scope section in the user form');
  const ut = await page.evaluate(() => document.querySelector('[role="dialog"]')?.textContent || '');
  check(/Segment/.test(ut) && /Region/.test(ut) && /OP manager|Operations manager/i.test(ut), '5 users: scope by sites, customers, Segment / BU / Region, OP manager');
  check(/All sites|Assigned sites/i.test(ut), '5 users: help text on All vs Assigned sites');
  await shot(page, 'admin-5-user-access-scope');
  const pv = page.getByRole('button', { name: /Preview as this user/ });
  check(await pv.count() > 0, '5 users: "Preview as this user" button');
  if (await pv.count()) {
    await pv.first().click();
    await sleep(3500);
    const banner = await page.evaluate(() => document.querySelector('[data-preview-banner]')?.textContent || '');
    check(/Previewing as Suresh Supervisor/.test(banner) && /read-only/.test(banner), `5 preview as user: banner (${banner.slice(0, 80)})`);
    await shot(page, 'admin-5-preview-as-user');
    const t = await page.evaluate(() => document.body.innerText);
    check(!/\bStk\b|On hand|Stock value/i.test(t), '5 preview as user: supervisor view shows no stock');
    await page.getByRole('button', { name: /Back to/ }).first().click().catch(() => {});
    await sleep(2500);
    check(await q(page, '[data-preview-banner]') === 0, '5 preview as user: back to admin');
  }
  await page.evaluate(() => sessionStorage.clear());
  await open(page, '/users?import=1', 1500);
  const imp = page.getByRole('button', { name: /user.site|Import/i });
  check(await imp.count() > 0, '5 users: bulk user-site import button');

  // ------------------------------------------------------------ 6. stock and lists
  await page.evaluate(() => localStorage.setItem('uinv.stockView', 'list'));
  await open(page, '/stock', 3000);
  check(await q(page, '[data-quick-chips="Status"] [data-chip-value]') >= 4, '6 stock: All / In stock / Low / Out chips');
  await page.locator('[data-quick-chips="Status"] [data-chip-value="Low"]').click();
  await sleep(900);
  check(urlHas(page, /status=Low/), '6 stock: Low chip filters');
  await page.locator('[data-quick-chips="Status"] [data-chip-value="Low"]').click();
  await sleep(900);
  check(!urlHas(page, /status=/), '6 stock: clicking Low again goes back to All (toggle)');
  await page.locator('[data-stat-card="Out of stock"]').click();
  await sleep(900);
  check(urlHas(page, /status=Out/), '6 stock: Out of stock card filters');
  await page.locator('[data-stat-card="Out of stock"]').click();
  await sleep(900);
  check(!urlHas(page, /status=/), '6 stock: clicking the card again clears it (toggle)');
  // selection
  const boxes = page.locator('table tbody tr input[type=checkbox]');
  check(await boxes.count() > 2, `6 stock: row checkboxes (${await boxes.count()})`);
  await boxes.nth(0).check(); await boxes.nth(2).check();
  await sleep(600);
  check(await q(page, '[data-selection-bar]') > 0, '6 stock: selection bar appears');
  const bar = await page.evaluate(() => document.querySelector('[data-selection-bar]')?.textContent || '');
  check(/Raise PO/.test(bar) && /Add to reorder/.test(bar) && /Export selected/.test(bar), '6 stock: Raise PO / Add to reorder / Export selected');
  await page.getByLabel(/Show selected only/).check({ force: true });
  await sleep(800);
  const selRows = await q(page, 'table tbody tr input[type=checkbox]');
  check(selRows === 2, `6 stock: "Show selected only" lists the 2 rows (${selRows})`);
  await shot(page, 'admin-6-stock-selection');
  const dl = page.waitForEvent('download', { timeout: 8000 }).catch(() => null);
  await page.locator('[data-selection-bar]').getByRole('button', { name: /Export selected/ }).click();
  check(!!(await dl), '6 stock: Export selected downloads a file');
  await page.locator('[data-selection-bar]').getByRole('button', { name: /Raise PO/ }).click();
  await sleep(2500);
  check(urlHas(page, /\/new\/Purchase\?items=/), `6 stock: Raise PO opens a purchase with the items (${page.url().slice(BASE.length)})`);
  const lines = await page.evaluate(() => document.body.innerText);
  await shot(page, 'admin-6-raise-po-prefilled');
  notes.push(`raise PO page has ${(lines.match(/\n/g) || []).length} lines`);
  // non-sticky filters: sidebar opens the page clean, Back restores
  for (const [p, filt, re] of [['/stock', '?status=Low', /status=Low/], ['/employees', '?status=all', /status=all/], ['/requests', '?status=all&region=__none', /region=__none/], ['/budgets', '?health=Over', /health=Over/]]) {
    await open(page, `${p}${filt}`, 2000);
    await open(page, '/reports', 1500);
    const link = page.locator(`a.nav-link[href="${p}"]`).first();
    if (!(await link.count())) { notes.push(`no sidebar link for ${p}`); continue; }
    await link.click();
    await sleep(1500);
    check(!urlHas(page, re), `6 not sticky: sidebar opens ${p} without the old filter (${page.url().slice(BASE.length)})`);
    await page.goBack(); await sleep(600); await page.goBack(); await sleep(1500);
    check(urlHas(page, re), `6 back: browser Back brings the ${p} filter back (${page.url().slice(BASE.length)})`);
  }
  // ledger drawer does not block the page
  await open(page, '/stock', 2500);
  await page.locator('table tbody tr').first().click();
  await sleep(1200);
  const overlay = await q(page, '.mantine-Drawer-overlay, .mantine-Overlay-root');
  check(overlay === 0, '6 stock: ledger drawer has no blocking overlay');
  await shot(page, 'admin-6-stock-ledger');
  await ctx.close();

  // ------------------------------------------------------------ stock hiding still holds
  const STOCK_WORDS = /\bStk\b|On hand|On-hand|Available|In stock|Reorder at|Reorder level|Stock value|Inventory budget|Not enough stock|On order/i;
  for (const [key, email] of [['helpdesk', 'helpdesk@example.com'], ['supervisor', 'supervisor@example.com'], ['hr', 'hr@example.com']]) {
    const s = await session(email);
    for (const p of ['/', '/requests', '/employees']) {
      await open(s.page, p, 2500);
      const m = (await s.page.evaluate(() => document.body.innerText)).match(STOCK_WORDS);
      check(!m, `stock hidden: ${key} ${p}${m ? ` shows "${m[0]}"` : ''}`);
    }
    for (const p of ['/stock', '/reorder', '/register', '/contracts']) { await open(s.page, p, 1200); check(!s.page.url().endsWith(p), `stock hidden: ${key} cannot open ${p}`); }
    await s.ctx.close();
  }
}

await browser.close();
server.kill();
fs.rmSync(tmp, { recursive: true, force: true });
const result = { mode: MODE, passed: passes.length, failed: failures.length, failures, passes, notes, pageErrors };
fs.writeFileSync(path.join(OUT, `${MODE}-check.json`), JSON.stringify(result, null, 1));
console.log(JSON.stringify({ mode: MODE, passed: passes.length, failures, pageErrors, notes }, null, 1));
process.exit(MODE === 'after' && (failures.length || pageErrors.length) ? 1 : 0);
