// v4.4.3 browser check (Playwright, installed Edge AND Chrome). Starts a TEST server on a COPY of data/db.json and, on
// Masters > Billing workbook, checks that BOTH billing workbooks of data/source can be chosen:
//   1 both picked at once in the file dialog (multiple)            -> two files listed, one preview with both
//   2 one picked, then the other added with "Add workbooks"         -> two files listed, preview with both
//   3 remove one with its X button                                   -> one file listed, warning shown
//   4 both dropped on the drop zone at once                          -> two files listed, preview with both
// The preview numbers must equal the v4.4.1 report. Apply is NEVER clicked; the live data/db.json is never touched.
// Screenshots in docs/screenshots-v<version>.   node scripts/ui-check-v443.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(root, 'docs', `screenshots-v${JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version}`);
fs.mkdirSync(OUT, { recursive: true });
const PORT = Number(process.env.UI_PORT || 3105), BASE = `http://localhost:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const { hashPassword } = await import(pathToFileURL(path.join(root, 'server', 'store.js')));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'uinv-ui443-'));
const db = JSON.parse(fs.readFileSync(path.join(root, 'data', 'db.json'), 'utf8'));
const PW = 'Shots@12345';
Object.assign(db.users.find((u) => u.email === 'admin'), { password: hashPassword(PW), mustChangePassword: false, active: true });
fs.writeFileSync(path.join(tmp, 'db.json'), JSON.stringify(db));
const server = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, DATA_DIR: tmp, PORT: String(PORT), STORAGE: 'file', AUTH_MODE: 'local', MAIL_PROVIDER: 'outbox', LOG_FORMAT: 'text' }, stdio: 'ignore' });
let up = false;
for (let i = 0; i < 90 && !up; i++) { await sleep(500); up = await fetch(`${BASE}/api/health`).then((r) => r.ok).catch(() => false); }
if (!up) throw new Error('test server did not start');
const admin = (await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'admin', password: PW }) }).then((r) => r.json())).token;

const src = path.join(root, 'data', 'source');
const ind = path.join(src, fs.readdirSync(src).find((f) => /^industrial billing.*\.xlsx$/i.test(f)));
const res = path.join(src, fs.readdirSync(src).find((f) => /^residential billing.*\.xlsx$/i.test(f)));
const passes = [], failures = [], pageErrors = [], notes = [];
const check = (ok, msg) => (ok ? passes : failures).push(msg);
// the v4.4.1 report (docs/billing-workbook-load-report-2026-12.md)
const EXPECT = { new: 5, updated: 184, closed: 36, rates: 10, apr: 827550, oct: 901300 };
const verify = (tag, p) => {
  const c = p.counts.contracts;
  const b = (m) => p.budget.find((x) => x.month === m)?.after;
  const got = { new: c.new, updated: c.updated, closed: c.closed || 0, rates: (p.rateChanges || []).length, apr: b('2026-04'), oct: b('2026-10') };
  notes.push(`${tag}: ${JSON.stringify(got)}`);
  check(JSON.stringify(got) === JSON.stringify(EXPECT), `${tag}: preview equals the v4.4.1 report (${c.new + c.updated} contracts: ${got.new} new, ${got.updated} updated, ${got.closed} closed, ${got.rates} rate changes, Apr-26 ${got.apr}, Oct-26 ${got.oct})`);
};

const browsers = [['Edge', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'], ['Chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe']].filter(([, p]) => fs.existsSync(p));
check(browsers.length === 2, `both browsers found (${browsers.map((b) => b[0]).join(', ')})`);
for (const [name, executablePath] of browsers) {
  const browser = await chromium.launch({ executablePath, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => pageErrors.push(`${name} ${page.url()}: ${e.message}`));
  await page.goto(`${BASE}/`);
  await page.evaluate((t) => { localStorage.setItem('uinv.token', t); sessionStorage.clear(); }, admin);
  const listed = () => page.$$eval('[data-testid="billing-files"] > div', (ds) => ds.map((d) => d.innerText.replace(/\s+/g, ' ').trim()));
  const preview = () => page.waitForResponse((r) => r.url().includes('/billing-import/preview') && r.request().method() === 'POST', { timeout: 180000 });
  const lastPreviewBody = async (resp) => { const body = JSON.parse(resp.request().postData() || '{}'); return { names: (body.files || []).map((f) => f.name), json: await resp.json() }; };
  const fresh = async () => { await page.goto(`${BASE}/billing-import`); await page.waitForLoadState('networkidle').catch(() => {}); await sleep(1200); };

  // 1: both at once in the file dialog
  await fresh();
  const multiple = await page.$eval('input[type="file"]', (i) => i.multiple);
  check(multiple, `${name}: the file input accepts several files (multiple)`);
  let wait = preview();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose workbooks' }).click();
  const fc = await chooser;
  check(fc.isMultiple(), `${name}: the file dialog allows several files`);
  await fc.setFiles([ind, res]);
  let r = await lastPreviewBody(await wait);
  await sleep(1500);
  check(r.names.length === 2, `${name} 1: both files sent in one preview (${r.names.join(' + ')})`);
  check((await listed()).length === 2, `${name} 1: both files listed with a remove button`);
  verify(`${name} 1 (both at once)`, r.json);
  await page.screenshot({ path: path.join(OUT, `billing-two-files-${name.toLowerCase()}.png`) });

  // 3: remove one
  wait = preview();
  await page.getByRole('button', { name: `Remove ${path.basename(res)}` }).click();
  r = await lastPreviewBody(await wait);
  await sleep(1000);
  check((await listed()).length === 1 && r.names.length === 1, `${name} 3: X removes one file, preview re-run with the other`);
  check(await page.getByText('One workbook chosen').isVisible(), `${name} 3: "One workbook chosen. Add the other one" shown`);
  check(!(r.json.counts.contracts.closed > 0) && !!r.json.closeSkipped, `${name} 3: with one workbook nothing would be closed`);

  // 2: add the other one afterwards
  wait = preview();
  const chooser2 = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Add workbooks' }).click();
  await (await chooser2).setFiles([res]);
  r = await lastPreviewBody(await wait);
  await sleep(1500);
  check(r.names.length === 2 && (await listed()).length === 2, `${name} 2: a second file added after the first keeps both (${r.names.join(' + ')})`);
  verify(`${name} 2 (one after the other)`, r.json);
  // adding the same file again does not duplicate it
  wait = preview();
  const chooser3 = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Add workbooks' }).click();
  await (await chooser3).setFiles([res]);
  r = await lastPreviewBody(await wait);
  await sleep(1000);
  check(r.names.length === 2 && (await listed()).length === 2, `${name} 2: the same file chosen again replaces it, no duplicate`);

  // 4: drag and drop of both
  await fresh();
  wait = preview();
  const payload = [ind, res].map((f) => ({ name: path.basename(f), b64: fs.readFileSync(f).toString('base64') }));
  const dt = await page.evaluateHandle((fs2) => {
    const d = new DataTransfer();
    for (const f of fs2) { const bin = atob(f.b64); const a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); d.items.add(new File([a], f.name, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })); }
    return d;
  }, payload);
  const zone = page.locator('[data-testid="billing-drop"]');
  await zone.dispatchEvent('dragover', { dataTransfer: dt });
  await zone.dispatchEvent('drop', { dataTransfer: dt });
  r = await lastPreviewBody(await wait);
  await sleep(1500);
  check(r.names.length === 2 && (await listed()).length === 2, `${name} 4: both files dropped at once are listed and previewed together`);
  verify(`${name} 4 (drag and drop)`, r.json);
  check(await page.getByRole('button', { name: 'Apply as one import' }).isEnabled(), `${name}: Apply as one import is ready (not clicked)`);
  await page.screenshot({ path: path.join(OUT, `billing-preview-${name.toLowerCase()}.png`), fullPage: true });
  await browser.close();
}

// nothing was applied, even to the copy
const batches = await fetch(`${BASE}/api/import/batches?kind=billing`, { headers: { Authorization: `Bearer ${admin}` } }).then((x) => x.json());
check(batches.length === (db.importBatches || []).filter((b) => b.kind === 'billing').length, 'no billing import was applied (even on the test copy)');
server.kill();
fs.rmSync(tmp, { recursive: true, force: true });
const result = { passed: passes.length, failed: failures.length, failures, passes, notes, pageErrors };
fs.writeFileSync(path.join(OUT, 'check-v443.json'), JSON.stringify(result, null, 1));
console.log(JSON.stringify(result, null, 1));
process.exit(failures.length || pageErrors.length ? 1 : 0);
