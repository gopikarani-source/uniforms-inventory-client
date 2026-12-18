// v4.4.0 browser check (Playwright, installed Edge or Chrome). Starts a TEST server on a COPY of data/db.json,
// applies the billing workbooks of data/source to THAT COPY through the API (the live data is never touched), then:
//   1 Contracts > a loaded contract > Timeline tab: months with headcount, rate, budget, basis (month / carried)
//   2 edit one month in the Timeline tab and save
//   3 Budgets with the Rescom filter: FY 2026-27 by default, only Rescom rows, the chip shown
//   4 Masters > Billing workbook page and Settings > Budget rates (IAM West Rs 225 from April 2026)
// Screenshots in docs/screenshots-v<version>.   node scripts/ui-check-v44.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// v4.4.1: screenshots in docs/screenshots-v<package version>
const OUT = path.join(root, 'docs', `screenshots-v${JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version}`);
fs.mkdirSync(OUT, { recursive: true });
const PORT = Number(process.env.UI_PORT || 3104), BASE = `http://localhost:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const { hashPassword } = await import(pathToFileURL(path.join(root, 'server', 'store.js')));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'uinv-ui44-'));
const db = JSON.parse(fs.readFileSync(path.join(root, 'data', 'db.json'), 'utf8'));
const PW = 'Shots@12345';
Object.assign(db.users.find((u) => u.email === 'admin'), { password: hashPassword(PW), mustChangePassword: false, active: true });
fs.writeFileSync(path.join(tmp, 'db.json'), JSON.stringify(db));
const server = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, DATA_DIR: tmp, PORT: String(PORT), STORAGE: 'file', AUTH_MODE: 'local', MAIL_PROVIDER: 'outbox', LOG_FORMAT: 'text' }, stdio: 'ignore' });
let up = false;
for (let i = 0; i < 90 && !up; i++) { await sleep(500); up = await fetch(`${BASE}/api/health`).then((r) => r.ok).catch(() => false); }
if (!up) throw new Error('test server did not start');
const api = async (token, p, opts = {}) => fetch(`${BASE}/api${p}`, { method: opts.method || 'GET', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: opts.body ? JSON.stringify(opts.body) : undefined }).then((r) => r.json());
const admin = (await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'admin', password: PW }) }).then((r) => r.json())).token;

const passes = [], failures = [], pageErrors = [], notes = [];
const check = (ok, msg) => (ok ? passes : failures).push(msg);

// the billing workbooks applied to the COPY
const src = path.join(root, 'data', 'source');
const files = fs.readdirSync(src).filter((f) => /billing.*\.xlsx$/i.test(f)).map((f) => ({ name: f, file: fs.readFileSync(path.join(src, f)).toString('base64') }));
const pv = await api(admin, '/billing-import/preview', { method: 'POST', body: { files } });
const ap = await api(admin, '/billing-import/commit', { method: 'POST', body: { token: pv.token } });
check(ap.kind === 'billing', `billing workbooks applied to the test copy (${JSON.stringify(ap.summary)})`);
const contracts = await api(admin, '/contracts');
const target = contracts.filter((c) => c.timelineMonths >= 6 && c.status === 'Active' && c.siteIds.length === 1 && c.segment === 'Rescom').sort((a, b) => b.timelineMonths - a.timelineMonths)[0];
const industrial = contracts.find((c) => c.timelineMonths >= 6 && c.segment === 'Industrial');
notes.push(`timeline contract: ${target?.code} ${target?.name} (${target?.timelineMonths} months)`);

const executablePath = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/opt/pw-browsers/chromium'].find((p) => fs.existsSync(p));
const browser = await chromium.launch({ executablePath, headless: true });
const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1, acceptDownloads: true });
const page = await ctx.newPage();
page.on('pageerror', (e) => pageErrors.push(`${page.url()}: ${e.message}`));
await page.goto(`${BASE}/`);
await page.evaluate((t) => { localStorage.setItem('uinv.token', t); sessionStorage.clear(); }, admin);
const open = async (p, wait = 2500) => { await page.goto(`${BASE}${p}`); await page.waitForLoadState('networkidle').catch(() => {}); await sleep(wait); };
const shot = (name, full = false) => page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: full });

// 1 + 2: Contracts > Timeline tab
await open('/contracts');
await page.getByPlaceholder('Search code, name, customer, site, PO').fill(target.code);
await sleep(800);
await page.getByText(target.code, { exact: true }).first().click();
await sleep(800);
await page.getByRole('tab', { name: /Timeline/ }).click();
await page.waitForSelector(`[data-contract-timeline="${target.code}"] tr[data-month]`, { timeout: 15000 }).catch(() => {});
await sleep(800);
const rows = await page.$$eval(`[data-contract-timeline="${target.code}"] tr[data-month]`, (trs) => trs.map((tr) => ({ month: tr.getAttribute('data-month'), basis: tr.getAttribute('data-basis'), text: tr.innerText })));
check(rows.length >= 6, `Timeline tab lists the months (${rows.length})`);
check(rows.some((r) => r.basis === 'month') && rows.some((r) => /month data/i.test(r.text)), 'months with stored data are marked "Month data"');
check(rows.some((r) => /₹/.test(r.text)), 'rate and budget shown per month');
check(rows.filter((r) => r.month < '2026-04').every((r) => r.basis === 'before timeline' || r.basis === 'not started'), 'months before April 2026 follow the old rule');
await shot('contracts-timeline-tab');
// edit the latest stored month
const lastStored = rows.filter((r) => r.basis === 'month').pop();
if (lastStored) {
  const input = page.getByLabel(`Approved headcount ${lastStored.month}`);
  await input.fill('');
  await input.fill('99');
  await page.getByRole('button', { name: 'Save months' }).click();
  await sleep(1500);
  const after = await api(admin, `/contracts/${target.id}/timeline?from=${lastStored.month}&to=${lastStored.month}`);
  check(after.months?.[0]?.hc === 99 && (after.months[0].flags || []).includes('typed in'), `a month edited in the Timeline tab is saved (${lastStored.month} = 99)`);
  await shot('contracts-timeline-edited');
}
await page.keyboard.press('Escape');
await sleep(500);

// 3: Budgets with the Rescom filter (FY 2026-27 by default)
await open('/budgets?groupBy=contract&seg=Rescom', 3500);
const text = await page.evaluate(() => document.body.innerText);
check(/Apr 2026/.test(text), 'Budgets: period starts April 2026 (FY 2026-27) by default');
check(/Rescom/.test(text), 'Budgets: the Rescom filter chip is shown');
const bud = await api(admin, '/budgets?groupBy=contract&seg=Rescom&from=2026-04&to=2026-10');
const indCode = industrial?.code;
check((bud.rows || []).length > 0 && !(bud.rows || []).some((r) => JSON.stringify(r).includes(`"${indCode}"`)), `Budgets with Rescom: ${bud.rows?.length} Rescom rows, no Industrial contract`);
check((bud.rows || []).some((r) => text.includes(String(r.name || r.label || r.code || '').slice(0, 12))), 'Budgets: Rescom rows listed on the page');
await shot('budgets-rescom', true);

// 4: Billing workbook page, rate table
await open('/billing-import', 1500);
check(await page.getByRole('button', { name: 'Choose workbooks' }).isVisible(), 'Masters > Billing workbook page opens');
check(await page.getByText('Recent billing workbook loads').isVisible(), 'the applied load is listed with Undo');
await shot('billing-import');
await open('/settings', 2500);
const rate = await page.$$eval('[data-rate-table] tr[data-rate-row]', (trs) => trs.map((tr) => tr.getAttribute('data-rate-row')));
check(rate.includes('businessUnit:IAM West:2026-04') && rate.includes('all::2000-01'), 'Settings > Budget rates: IAM West from 2026-04 and the legacy row');
check(rate.includes('businessUnit:TSS:2026-04') && rate.includes('businessUnit:TSS:2026-06') && rate.includes('segment:Rescom:2026-06'), 'v4.4.1: after the load the table has the Apr-May 2026 rows and Rs 250 from June 2026');
check((ap.summary?.contractsClosed || 0) > 0 && (ap.summary?.rateRowsChanged || 0) === 10, `v4.4.1: the load closed ${ap.summary?.contractsClosed} contracts and changed 10 rate rows (on the test copy)`);
await page.locator('[data-rate-table]').screenshot({ path: path.join(OUT, 'settings-rate-table.png') });

await browser.close();
server.kill();
fs.rmSync(tmp, { recursive: true, force: true });
const result = { passed: passes.length, failed: failures.length, failures, passes, notes, pageErrors };
fs.writeFileSync(path.join(OUT, 'check.json'), JSON.stringify(result, null, 1));
console.log(JSON.stringify(result, null, 1));
process.exit(failures.length || pageErrors.length ? 1 : 0);
