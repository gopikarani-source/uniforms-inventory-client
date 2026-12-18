// v4.1 checks, run from api-test.mjs (same server, same data copy):
//  - stock visibility: every GET answer of the API is scanned, per role, for stock fields (on hand, available,
//    on order, reserved, reorder levels, stock value ...). Only Admin and Store Manager (stock.view) may get them.
//  - Excel exports leave out stock columns, the shortage error is one fixed sentence, stock mails are hidden
//  - sign-in: the role picker is an Admin preview only; the sessions file holds no raw tokens
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ExcelJS from 'exceljs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { STOCK_KEYS, STOCK_SHORT_MESSAGE } = await import(pathToFileURL(path.join(root, 'server', 'security.js')));

// GET routes of the API, read from the server source so a route added later is scanned too
function getRoutes() {
  const src = fs.readFileSync(path.join(root, 'server', 'app.js'), 'utf8');
  const out = new Set();
  for (const m of src.matchAll(/app\.get\('\/api(\/[^']*)'/g)) out.add(m[1]);
  return [...out];
}
// skip: binary downloads (checked separately), the server-sent events stream, health/config (no session)
const SKIP = /^\/(export|pdf|documents\/[^/]+\/file|events|health|auth\/config|auth\/microsoft|jobs)/;
// text that would reveal stock in a sentence (mail bodies, reminder text, errors)
const STOCK_TEXT = /\b(on hand|in stock|available \d|stock value|reorder level \d|on order \d)/i;
// descriptions of permissions and roles may name stock; they carry no figures
const TEXT_OK = /\.(label|help|roleHelp|description|hint)$/;

function findStock(body, at = '') {
  const hits = [];
  const walk = (v, p) => {
    if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${p}[${i}]`));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { if (STOCK_KEYS.has(k)) hits.push(`${p}.${k}`); walk(x, `${p}.${k}`); }
    else if (typeof v === 'string' && !TEXT_OK.test(p) && STOCK_TEXT.test(v)) hits.push(`${p} = "${v.slice(0, 80)}"`);
  };
  walk(body, at);
  return hits;
}

export async function run(ctx) {
  const { api, call, login, ok, today, site, contract, a, tStore, tHd, tReq, tOm, BASE } = ctx;
  const f = async (t, p, o) => (await call(t, p, o)).status;

  console.log('\nv4.1: stock fields in every API answer, per role');
  // the v4 HR test account is locked by the rate-limit test: a second HR user
  await api('/users', { method: 'POST', body: { name: 'Hari HR', email: 'hr2.test@example.com', role: 'HR Recruiter', password: 'secret123', siteIds: [site.id] } });
  const tHr = await login('hr2.test@example.com', 'secret123');
  const tAdmin = await login('admin', 'admin123');
  // ids for the :param routes
  const dc = (await api('/movements?type=Delivery')).body?.find((m) => m.siteId === site.id) || (await api('/movements?type=Delivery')).body?.[0];
  const po = (await api('/movements?type=Purchase')).body?.[0];
  const rq = (await api('/requests')).body?.find((r) => r.siteId === site.id);
  const mail = (await api('/mails')).body?.[0];
  const emp = (await api('/employees')).body?.find((e) => e.siteId === site.id);
  const ids = { id: dc?.id, itemId: a.id, siteId: site.id };
  const fill = (route) => {
    if (route.startsWith('/movements/:id')) return dc && route.replace(':id', dc.id);
    if (route.startsWith('/requests/:id')) return rq && route.replace(':id', rq.id);
    if (route.startsWith('/mails/:id')) return mail && route.replace(':id', mail.id);
    if (route.startsWith('/employees/:id')) return emp && route.replace(':id', emp.id);
    if (route.startsWith('/stock/:itemId')) return route.replace(':itemId', a.id);
    if (route.startsWith('/items/:id')) return route.replace(':id', a.id);
    if (route.startsWith('/sites/:id')) return route.replace(':id', site.id);
    if (route.startsWith('/purchases/:id') || route.startsWith('/po/:id')) return po && route.replace(':id', po.id);
    if (/:/.test(route)) return route.replace(/:(\w+)/g, (_, k) => ids[k] || 'X');
    return route;
  };
  const queries = { '/search': '?q=shirt', '/stock/as-of': `?date=${today}`, '/dashboard': '', '/analytics': '' };
  const routes = getRoutes().filter((r) => !SKIP.test(r)).map((r) => fill(r)).filter(Boolean).map((r) => r + (queries[r] ?? ''));
  ok(routes.length > 30, `${routes.length} GET routes found in server/app.js`);

  const roles = [
    { name: 'Help Desk', t: tHd, stock: false },
    { name: 'Shift Incharge / Supervisor', t: tReq, stock: false },
    { name: 'Supervisor (approver)', t: tOm, stock: false },
    { name: 'HR Recruiter', t: tHr, stock: false },
    { name: 'Store Manager', t: tStore, stock: true },
  ];
  for (const r of roles) {
    let answered = 0;
    const leaks = [];
    for (const route of routes) {
      const res = await call(r.t, route);
      if (res.status !== 200 || !res.type.includes('json')) continue;
      answered++;
      if (!r.stock) for (const h of findStock(res.body)) leaks.push(`${route} ${h}`);
    }
    if (r.stock) {
      const st = (await call(r.t, '/stock')).body;
      ok(Array.isArray(st) && st.length && st[0].onHand !== undefined && st[0].available !== undefined && st[0].reorderLevel !== undefined, `${r.name}: sees on hand, available and reorder levels (${answered} answers)`);
    } else {
      ok(answered > 10 && leaks.length === 0, `${r.name}: no stock field in any of ${answered} answers`, leaks.slice(0, 12));
    }
  }
  // Admin previewing a role gets that role's view
  const prev = await call('', '/auth/login', { method: 'POST', body: { email: 'admin', password: 'admin123', role: 'Help Desk' } });
  const tPrev = prev.body?.token;
  ok(prev.body?.viewAs === 'Help Desk', 'admin can sign in previewing Help Desk');
  // the client sends the previewed role with every call (x-view-as)
  const pv = (p) => fetch(`${BASE}/api${p}`, { headers: { Authorization: `Bearer ${tPrev}`, 'x-view-as': prev.body.viewAs } });
  const prevItems = findStock(await (await pv('/items')).json());
  const prevStock = (await pv('/stock')).status;
  ok(prevItems.length === 0 && prevStock === 403, 'the Help Desk preview hides stock too', { leaks: prevItems.slice(0, 5), stock: prevStock });

  console.log('\nv4.1: request form, DC and errors without stock.view');
  const items = (await call(tHd, '/items')).body;
  ok(items.length > 10 && items.every((i) => i.reorderLevel === undefined && i.reorderQty === undefined && i.unitPrice === undefined && i.openingStock === undefined), 'item master for Help Desk: no reorder levels, no prices');
  const big = await call(tHd, '/movements', { method: 'POST', body: { type: 'Delivery', date: today, status: 'Pending', siteId: site.id, contractCode: contract.code, lines: [{ itemId: a.id, qty: 99999 }] } });
  ok(big.status === 400 && big.body.error === STOCK_SHORT_MESSAGE && big.body.details === undefined && Object.keys(big.body).sort().join() === 'code,error', `Help Desk shortage error is exactly "${STOCK_SHORT_MESSAGE}"`, big.body);
  const bigSm = await call(tStore, '/movements', { method: 'POST', body: { type: 'Delivery', date: today, status: 'Pending', siteId: site.id, contractCode: contract.code, lines: [{ itemId: a.id, qty: 99999 }] } });
  ok(bigSm.status === 400 && Array.isArray(bigSm.body.details) && bigSm.body.error !== STOCK_SHORT_MESSAGE, 'Store Manager gets the detailed shortage (item, available, needed)', bigSm.body);
  const okDc = await call(tHd, '/movements', { method: 'POST', body: { type: 'Delivery', date: today, status: 'Pending', siteId: site.id, contractCode: contract.code, lines: [{ itemId: a.id, qty: 1 }] } });
  ok(okDc.status === 200 && findStock(okDc.body).length === 0 && okDc.body.lines[0].unitPrice === undefined, 'Help Desk creates a DC: the answer has no stock and no price', okDc.body);
  if (okDc.status === 200) await api(`/movements/${okDc.body.id}/status`, { method: 'PATCH', body: { status: 'Cancelled', reason: 'test' } });
  const hdReq = await call(tHd, '/requests', { method: 'POST', body: { date: today, siteId: site.id, contractCode: contract.code, lines: [{ itemId: a.id, qty: 50000 }] } });
  ok(hdReq.status === 200 && findStock(hdReq.body).length === 0, 'a request larger than the stock is accepted (size boxes only, the Store Manager reviews it)', hdReq.body);

  console.log('\nv4.1: menus, exports, mails and reminders');
  const badges = (await call(tHd, '/badges')).body;
  ok(badges && (badges.reorder === undefined || badges.reorder === 0), 'no reorder badge for Help Desk', badges);
  const mails = (await call(tHd, '/mails')).body || [];
  ok(!mails.some((m) => ['rolDigest', 'vendorPo'].includes(m.type)), 'reorder digest and vendor PO mails are not listed for Help Desk');
  const rem = (await call(tHd, '/reminders')).body || [];
  ok(!rem.some((r) => r.type === 'Reorder level' || r.refId === 'inventory'), 'no reorder or inventory budget reminders for Help Desk');
  ok((await f(tHd, '/export/stock')) === 403 && (await f(tHd, '/export/register')) === 403, 'stock and register exports refused for Help Desk');
  for (const [who, t, stock] of [['Help Desk', tHd, false], ['Store Manager', tStore, true], ['Admin', tAdmin, true]]) {
    const r = await fetch(`${BASE}/api/export/items-master`, { headers: { Authorization: `Bearer ${t}` } });
    if (r.status !== 200) { ok(!stock, `${who}: items export not allowed`); continue; }
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(await r.arrayBuffer()));
    const head = wb.worksheets[0].getRow(1).values.filter(Boolean).map(String);
    const hasRol = head.some((h) => /reorder/i.test(h));
    ok(stock ? hasRol : !hasRol && !head.some((h) => /price|amount|value/i.test(h)), `${who}: items-master export ${stock ? 'has' : 'has no'} reorder columns`, head);
  }
  const dcXls = await fetch(`${BASE}/api/export/movements?type=Delivery`, { headers: { Authorization: `Bearer ${tHd}` } });
  if (dcXls.status === 200) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(await dcXls.arrayBuffer()));
    const head = wb.worksheets.flatMap((ws) => ws.getRow(1).values.filter(Boolean).map(String));
    ok(!head.some((h) => /on hand|available|reorder|stock value/i.test(h)), 'Help Desk DC export: no stock columns', head);
  }

  console.log('\nv4.1: sign-in and sessions');
  const hdAsAdmin = await call('', '/auth/login', { method: 'POST', body: { email: 'hd.test@example.com', password: 'secret123', role: 'Admin' } });
  const meHd = (await call(hdAsAdmin.body.token, '/auth/me')).body;
  ok(hdAsAdmin.status === 200 && hdAsAdmin.body.roleIgnored === true && !hdAsAdmin.body.viewAs && meHd.role === 'Help Desk' && !meHd.perms.includes('users.manage'), 'a non-admin who picks Admin on the sign-in page signs in as their own role', { login: hdAsAdmin.body.roleIgnored, role: meHd.role });
  const hdAsSm = await call('', '/auth/login', { method: 'POST', body: { email: 'hd.test@example.com', password: 'secret123', role: 'Store Manager' } });
  ok((await f(hdAsSm.body.token, '/stock')) === 403, 'picking Store Manager does not give Help Desk the stock');
  const dir = process.env.TEST_DATA_DIR;
  if (dir && fs.existsSync(path.join(dir, '.sessions.json'))) {
    const raw = fs.readFileSync(path.join(dir, '.sessions.json'), 'utf8');
    const j = JSON.parse(raw);
    const tokens = [tHd, tStore, tReq, tAdmin, hdAsAdmin.body.token].filter(Boolean);
    ok(j.v === 2 && j.alg === 'HMAC-SHA256' && tokens.every((t) => !raw.includes(t)), `sessions file is keyed by HMAC; none of ${tokens.length} live tokens is stored`);
    ok(Object.keys(j.sessions || {}).every((k) => /^[0-9a-f]{64}$/.test(k)), 'every session key is a 64-character HMAC');
  } else ok(true, 'sessions file check skipped (no TEST_DATA_DIR)');
  await call(hdAsAdmin.body.token, '/auth/logout', { method: 'POST' });
  ok((await f(hdAsAdmin.body.token, '/auth/me')) === 401, 'sign-out ends the session');
}
