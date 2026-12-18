// v4.2.0 checks, run from api-test.mjs (same server, same data copy):
//  - GET /api/auth/role-rights: public, read-only role x permission matrix, no business data
//  - GET /api/register/balances: opening + net movement in the period = closing, per SKU filter; stock roles only
//  - register filters (SKU, doc no, site / vendor) and movement status "open" / comma lists
//  - the role chosen on the sign-in page is still ignored for a non-admin account
export async function run(ctx) {
  const { api, call, login, ok, today, a, tStore, tHd, tReq } = ctx;

  console.log('\nv4.2.0: role rights matrix (sign-in page)');
  const rr = await call('', '/auth/role-rights');
  ok(rr.status === 200, 'role rights answer without a session', rr.status);
  const rolesList = rr.body?.roles || [];
  ok(rolesList.length >= 5 && rolesList.every((r) => Array.isArray(r.perms) && typeof r.name === 'string'), 'every role comes with its permissions', rolesList.map((r) => r.name));
  ok((rr.body?.permissions || []).length > 20 && rr.body.permissions.every((p) => p.key && p.label && p.group), 'every permission has a key, label and group');
  const admin = rolesList.find((r) => r.name === 'Admin');
  ok(admin && rr.body.permissions.every((p) => admin.perms.includes(p.key)), 'Admin has every permission in the matrix');
  const hd = rolesList.find((r) => r.name === 'Help Desk');
  ok(hd && !hd.perms.includes('stock.view'), 'Help Desk shows no stock.view in the matrix');
  const allowedKeys = new Set(['permissions', 'roles']);
  ok(Object.keys(rr.body || {}).every((k) => allowedKeys.has(k)), 'role rights carry no other data', Object.keys(rr.body || {}));
  const roleKeys = new Set(['name', 'builtIn', 'scope', 'help', 'perms']);
  ok(rolesList.every((r) => Object.keys(r).every((k) => roleKeys.has(k))), 'no user names, counts or site lists in the roles', Object.keys(rolesList[0] || {}));

  console.log('\nv4.2.0: stock register balances');
  const sku = a.sku;
  const all = (await api(`/register?sku=${encodeURIComponent(sku)}&limit=5000`)).body || [];
  ok(all.length > 0 && all.every((r) => r.sku === sku), 'register SKU filter returns only that SKU', all.length);
  const dates = [...new Set(all.map((r) => r.date))].sort();
  const from = dates.length > 1 ? dates[1] : dates[0];
  const inRange = all.filter((r) => r.date >= from && r.date <= today);
  const bal = (await api(`/register/balances?sku=${encodeURIComponent(sku)}&from=${from}&to=${today}`)).body;
  const net = inRange.reduce((s, r) => s + (Number(r.change) || 0), 0);
  ok(bal && bal.opening + net === bal.closing, 'opening + in - out = closing for the SKU', { bal, net });
  const stockRow = (await api('/stock')).body.find((s) => s.id === a.id);
  ok(bal && stockRow && bal.closing === stockRow.onHand, 'closing balance today = on hand on the Stock page', { closing: bal?.closing, onHand: stockRow?.onHand });
  const catBal = (await api(`/register/balances?category=${encodeURIComponent(a.category)}`)).body;
  ok(catBal && catBal.skus >= 1 && catBal.opening === 0, 'category balances without a from date: opening 0', catBal);
  ok((await call(tHd, '/register/balances')).status === 403, 'Help Desk cannot read register balances');
  ok((await call(tReq, '/register/balances')).status === 403, 'Requester cannot read register balances');
  ok((await call(tStore, '/register/balances')).status === 200, 'Store Manager reads register balances');

  console.log('\nv4.2.0: register and movement filters');
  const doc = all.find((r) => r.docNo)?.docNo;
  if (doc) {
    const byDoc = (await api(`/register?doc=${encodeURIComponent(doc)}&limit=5000`)).body || [];
    ok(byDoc.length > 0 && byDoc.every((r) => `${r.docNo} ${r.ref || ''}`.includes(doc)), 'register doc no filter', byDoc.length);
  }
  const party = all.find((r) => r.party)?.party;
  if (party) {
    const byParty = (await api(`/register?party=${encodeURIComponent(party.slice(0, 6))}&limit=5000`)).body || [];
    ok(byParty.length > 0 && byParty.every((r) => String(r.party).toLowerCase().includes(party.slice(0, 6).toLowerCase())), 'register site / vendor filter', byParty.length);
  }
  const openPo = (await api('/movements?type=Purchase&status=open')).body || [];
  ok(openPo.every((m) => ['Draft', 'Ordered', 'Partial'].includes(m.status)), 'POs status=open: draft, ordered or partial only', [...new Set(openPo.map((m) => m.status))]);
  const two = (await api('/movements?type=Delivery&status=Pending,Dispatched')).body || [];
  ok(two.every((m) => ['Pending', 'Dispatched'].includes(m.status)), 'DCs status list (Pending,Dispatched)', [...new Set(two.map((m) => m.status))]);

  console.log('\nv4.2.0: sign-in role choice stays an Admin-only preview');
  await api('/users', { method: 'POST', body: { name: 'Preview Tester', email: 'preview.v42@example.com', role: 'Help Desk', password: 'secret123' } });
  const asAdmin = await call('', '/auth/login', { method: 'POST', body: { email: 'preview.v42@example.com', password: 'secret123', role: 'Admin' } });
  ok(asAdmin.status === 200 && asAdmin.body?.user?.role === 'Help Desk', 'a Help Desk user asking for Admin signs in as Help Desk', asAdmin.body?.user?.role);
  const me = await call(asAdmin.body?.token, '/stock');
  ok(me.status === 403, 'and still cannot read stock', me.status);
  const tAdmin = await login('admin', 'admin123');
  ok(!!tAdmin, 'admin login for the preview check');
}
