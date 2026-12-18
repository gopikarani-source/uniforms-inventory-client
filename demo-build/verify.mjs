// Opens the demo from a file:// URL and checks it (node demo-build/verify.mjs [shotsDir]).
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const FILE = path.join(here, '..', 'Uniforms-Inventory-v4.4.2-DEMO.html');
const SHOTS = process.argv[2] || path.join(here, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
const url = pathToFileURL(FILE).href;

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'msedge' });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const consoleErrors = [];
const network = [];
const fileReqs = [];
page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
page.on('request', (r) => {
  const u = r.url();
  if (u.startsWith('data:') || u.startsWith('blob:')) return;
  if (u.startsWith('file:')) { if (u.split('#')[0] !== url) fileReqs.push(u); return; }
  network.push(u);
});
const results = [];
const check = (name, ok, extra = '') => { results.push({ name, ok: !!ok, extra }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`); };
const shot = (n) => page.screenshot({ path: path.join(SHOTS, `${n}.png`) });
const go = async (hash) => {
  await page.evaluate((h) => (window.location.hash = h), hash);
  await page.waitForTimeout(1800);
};

const t0 = Date.now();
await page.goto(url);
await page.waitForSelector('nav, [aria-label="Main menu"]', { timeout: 60000 });
await page.waitForTimeout(2500);
check('opens signed in as Admin (no password screen)', !(await page.locator('input[type=password]').count()), `${Date.now() - t0} ms`);
const banner = await page.locator('#demo-banner').textContent();
check('demo banner visible', (await page.locator('#demo-banner').isVisible()) && /Demo copy, snapshot dated .+, changes are not saved/.test(banner), banner);
const body1 = await page.locator('body').innerText();
check('dashboard shows', /Dashboard/.test(body1));
check('version 4.4.2-demo shown', /4\.4\.2-demo/.test(body1));
await shot('01-dashboard');

await go('/stock');
const stockText = await page.locator('main').innerText();
check('stock page with SKUs', /On hand|on hand/i.test(stockText) && /UNI-|Shirt|Trouser|T-Shirt/i.test(stockText));
await shot('02-stock');

await go('/contracts');
const ct = await page.locator('main').innerText();
check('contracts page lists contracts', /Contracts/.test(ct) && ct.length > 500);
await shot('03-contracts');

await go('/budgets');
await page.waitForTimeout(1500);
const bt = await page.locator('main').innerText();
check('budgets page', /Budget/i.test(bt) && bt.length > 300);
await shot('04-budgets');

await go('/requests');
const rq = await page.locator('main').innerText();
check('requests page', /Request/i.test(rq));
await shot('05-requests');

// a save attempt through the UI: Settings > Save
await go('/settings');
const card = page.locator('main .mantine-Card-root').filter({ has: page.locator('button', { hasText: /^Save$/ }) }).first();
const firstText = card.locator('input:not([type=checkbox]):not([type=hidden])').nth(1);
await firstText.click();
await firstText.press('End');
await firstText.type(' Demo');
await page.waitForTimeout(400);
const saveBtn = card.locator('button:not([disabled])').filter({ hasText: /^Save$/ }).first();
let uiSave = false;
if (await saveBtn.count()) {
  await saveBtn.click();
  await page.waitForTimeout(800);
  uiSave = (await page.locator('#demo-toast.show').count()) > 0 && /Demo, read only/.test(await page.locator('#demo-toast').textContent());
  await shot('06-save-read-only');
}
check('save attempt shows "Demo, read only"', uiSave);
const api = await page.evaluate(async () => {
  const r = await fetch('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('uinv.token')}` }, body: JSON.stringify({ companyName: 'X' }) });
  const after = await (await fetch('/api/auth/config')).json();
  const del = await fetch('/api/contracts/CT0001', { method: 'DELETE', headers: { Authorization: `Bearer ${localStorage.getItem('uinv.token')}` } });
  return { status: r.status, body: await r.json(), companyName: after.companyName, del: del.status };
});
check('API refuses writes (PUT settings, DELETE contract)', api.status === 403 && api.body.code === 'DEMO_READ_ONLY' && api.del === 403 && api.companyName !== 'X', JSON.stringify(api));

// view as Help Desk
await go('/');
const sel = page.getByRole('textbox', { name: /View as role/ }).or(page.locator('input[aria-label*="View as"]')).first();
await page.locator('text=View as role (preview)').scrollIntoViewIfNeeded();
const input = page.locator('nav input:not([type=hidden])').last();
await input.click();
await page.getByRole('option', { name: 'Help Desk', exact: true }).click();
await page.waitForTimeout(2000);
const nav = await page.locator('[aria-label="Main menu"]').innerText();
check('view as Help Desk: Stock hidden from the menu', !/\bStock\b/.test(nav.replace(/Stock count|Stock register/g, '')), nav.split('\n').filter(Boolean).slice(0, 20).join(' | '));
await shot('07-view-as-help-desk');
const asHD = await page.evaluate(async () => {
  const h = { Authorization: `Bearer ${localStorage.getItem('uinv.token')}`, 'X-View-As': 'Help Desk' };
  const s = await fetch('/api/stock', { headers: h });
  const me = await (await fetch('/api/auth/me', { headers: h })).json();
  return { stock: s.status, stockView: me.perms.includes('stock.view'), role: me.viewAs };
});
check('view as Help Desk: server refuses stock', asHD.stock === 403 && !asHD.stockView, JSON.stringify(asHD));
await go('/stock');
check('view as Help Desk: /stock does not show stock', !/On hand/i.test(await page.locator('main').innerText()));

check('no network requests', network.length === 0, network.slice(0, 5).join(', '));
check('no other files loaded', fileReqs.length === 0, fileReqs.slice(0, 5).join(', '));
check('no console errors', consoleErrors.length === 0, consoleErrors.slice(0, 5).join(' || '));
await browser.close();
fs.writeFileSync(path.join(SHOTS, 'results.json'), JSON.stringify({ results, consoleErrors, network, fileReqs }, null, 1));
process.exit(results.every((r) => r.ok) ? 0 : 1);
