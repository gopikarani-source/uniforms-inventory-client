// End-to-end API checks (v2 flows kept, v3 flows added). Run with `npm run test:api`, which starts a server
// on a COPY of the data. Or by hand: node scripts/api-test.mjs http://localhost:3099
import ExcelJS from 'exceljs';

const BASE = process.argv[2] || 'http://localhost:3099';
let pass = 0, fail = 0;
const ok = (cond, msg, extra) => {
  if (cond) { pass++; console.log('  PASS', msg); } else { fail++; console.log('  FAIL', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 600) : ''); }
};
let admin = '';
async function call(token, path, { method = 'GET', body } = {}) {
  const r = await fetch(BASE + '/api' + path, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
  const ct = r.headers.get('content-type') || '';
  const j = ct.includes('json') ? await r.json().catch(() => null) : Buffer.from(await r.arrayBuffer());
  return { status: r.status, body: j, type: ct };
}
const api = (path, opts) => call(admin, path, opts);
const ist = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Calcutta', year: 'numeric', month: '2-digit', day: '2-digit' });
const today = ist.format(new Date());
const month = today.slice(0, 7);
const addM = (ym, n) => { const [y, m] = ym.split('-').map(Number); const t = y * 12 + m - 1 + n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`; };
const ceil5 = (n) => (n > 0 ? Math.ceil(n / 5) * 5 : 0);
const login = async (email, password) => (await call('', '/auth/login', { method: 'POST', body: { email, password } })).body?.token;

admin = await login('admin', 'admin123');
ok(!!admin, 'admin login');

const items = (await api('/items')).body;
const sites = (await api('/sites')).body;
const settings = (await api('/settings')).body;
console.log('\nMigration');
ok(settings.schema === 7, 'schema is 7', settings.schema);
ok(settings.approvalDefault === 'Optional' && settings.inventoryBudget?.targetMonths === 2 && Object.values(settings.mail?.types || {}).length === 8 && Object.values(settings.mail.types).every((t) => t.mode === 'auto'), 'settings defaults (Optional approval, all 8 mail types Auto-send)');
ok(settings.dc?.showAmount === true && settings.dc.ewayThreshold === 50000 && settings.sla?.ackDays === 3 && settings.roles?.length === 5 && settings.categories?.length >= 7, 'v4 defaults: DC with value, e-way threshold 50,000, SLA, 5 roles, categories', { dc: settings.dc, roles: settings.roles });
ok((await api('/customers')).body.length >= 134, 'customers loaded');
ok(sites.some((s) => s.contracts?.length), 'sites have contracts');
const shirt = items.find((i) => i.agSku === 'shirt_full__40');
ok(shirt && shirt.unitPrice === 336, 'Antigravity formula rate on Shirt Full 40 = 336', shirt?.unitPrice);

const site = sites.find((s) => s.active !== false && s.contracts.length >= 2 && s.contracts.every((c) => c.approvedPoHeadcount > 0));
const contract = site.contracts[0];
const [a, b] = [items.find((i) => i.agSku === 'pant_blue__34'), items.find((i) => i.agSku === 'tshirt_blue__L')];

console.log('\nOpening stock + over-issue block');
const adj = await api('/movements', { method: 'POST', body: { type: 'Adjustment', date: today, status: 'Posted', reason: 'Opening stock', lines: [{ itemId: a.id, qty: 10, unitPrice: a.unitPrice }, { itemId: b.id, qty: 4, unitPrice: b.unitPrice }] } });
ok(adj.status === 200, 'opening stock posted', adj.body);
const over = await api('/movements', { method: 'POST', body: { type: 'Delivery', date: today, status: 'Delivered', siteId: site.id, contractCode: contract.code, lines: [{ itemId: b.id, qty: 5, unitPrice: b.unitPrice }] } });
ok(over.status === 400 && /Not enough stock/.test(over.body.error), 'delivery of 5 with 4 available is blocked', over.body);

console.log('\nRequest -> partial DC -> fulfil -> cancel DC reverses');
const req = await api('/requests', { method: 'POST', body: { date: today, siteId: site.id, contractCode: contract.code, requesterName: 'Test FM', requesterRole: 'FM', channel: 'WhatsApp', lines: [{ itemId: a.id, qty: 6 }, { itemId: b.id, qty: 2 }] } });
ok(req.status === 200 && req.body.status === 'Pending', 'request created Pending (optional approval, with store)', req.body);
ok(req.body.opManager === (contract.opManager || site.opManager || ''), 'OP manager auto-filled from contract', req.body.opManager);
const dc1 = await api('/movements', { method: 'POST', body: { type: 'Delivery', date: today, status: 'Delivered', siteId: site.id, contractCode: contract.code, requestId: req.body.id, lines: [{ itemId: a.id, qty: 4, unitPrice: a.unitPrice }] } });
ok(dc1.status === 200, 'partial DC issued', dc1.body);
let r = (await api(`/requests/${req.body.id}`)).body;
ok(r.status === 'Partial' && r.fulfilledQty === 4 && r.remainingQty === 4, 'request now Partial 4/8', { s: r.status, f: r.fulfilledQty });
const remaining = r.lines.filter((l) => l.remaining > 0).map((l) => ({ itemId: l.itemId, qty: l.remaining, unitPrice: l.unitPrice }));
const dc2 = await api('/movements', { method: 'POST', body: { type: 'Delivery', date: today, status: 'Pending', siteId: site.id, contractCode: contract.code, requestId: req.body.id, lines: remaining } });
ok(dc2.status === 200, 'second DC with remaining qty', dc2.body);
r = (await api(`/requests/${req.body.id}`)).body;
ok(r.status === 'Fulfilled', 'request Fulfilled', r.status);
await api(`/movements/${dc2.body.id}/status`, { method: 'PATCH', body: { status: 'Cancelled' } });
r = (await api(`/requests/${req.body.id}`)).body;
ok(r.status === 'Partial' && r.fulfilledQty === 4, 'cancelling the DC reverses fulfilment', { s: r.status, f: r.fulfilledQty });

console.log('\nPO -> partial GRN -> receive');
const vendor = (await api('/vendors')).body[0];
const po = await api('/movements', { method: 'POST', body: { type: 'Purchase', date: today, status: 'Ordered', vendorId: vendor.id, expectedDate: today, lines: [{ itemId: a.id, qty: 20, unitPrice: a.unitPrice }, { itemId: b.id, qty: 10, unitPrice: b.unitPrice }] } });
ok(po.status === 200 && po.body.status === 'Ordered', 'PO ordered', po.body);
const stockOf = async (id) => (await api('/stock')).body.find((s) => s.id === id);
const a0 = await stockOf(a.id);
const g1 = await api(`/movements/${po.body.id}/receive`, { method: 'POST', body: { date: today, lines: [{ itemId: a.id, qty: 8 }] } });
ok(g1.status === 200 && g1.body.status === 'Partial' && /^GRN-/.test(g1.body.receipts[0].grnNo), 'partial GRN -> Partial with GRN number', g1.body.status);
const a1 = await stockOf(a.id);
ok(a1.onHand === a0.onHand + 8 && a1.onOrder === a0.onOrder - 8, 'only received qty (8) added to stock', { before: a0.onHand, after: a1.onHand });
const gx = await api(`/movements/${po.body.id}/receive`, { method: 'POST', body: { date: today, lines: [{ itemId: a.id, qty: 13 }] } });
ok(gx.status === 400, 'over-receipt is blocked', gx.body);
const g2 = await api(`/movements/${po.body.id}/status`, { method: 'PATCH', body: { status: 'Received' } });
ok(g2.status === 200 && g2.body.status === 'Received' && g2.body.receipts.length === 2, 'receive rest -> Received with 2 GRNs', g2.body.status);
const draft = await api('/movements', { method: 'POST', body: { type: 'Purchase', date: today, status: 'Draft', vendorId: vendor.id, lines: [{ itemId: a.id, qty: 5, unitPrice: a.unitPrice }] } });
ok((await api(`/movements/${draft.body.id}/receive`, { method: 'POST', body: { lines: [{ itemId: a.id, qty: 5 }] } })).status === 400, 'draft PO receive blocked');
await api(`/movements/${draft.body.id}/status`, { method: 'PATCH', body: { status: 'Cancelled' } });

console.log('\nBudgets vs hand calculation (one site, current month)');
const bud = (await api(`/budgets?from=${month}&to=${month}&groupBy=site`)).body;
const row = bud.rows.find((x) => x.siteId === site.id);
const handMonthly = site.contracts.filter((c) => c.active !== false).reduce((s, c) => s + (c.approvedPoHeadcount > 0 ? c.approvedPoHeadcount * bud.perHead : c.monthlyBudget), 0);
ok(row && row.monthlyBudget === handMonthly && row.actual === 4 * a.unitPrice, 'site budget and actual match the hand calculation', row && { mb: row.monthlyBudget, actual: row.actual });

// ======================= v3 =======================
console.log('\nUsers and roles (v4.1: Admin, Store Manager, Help Desk, Shift Incharge / Supervisor, HR Recruiter)');
const SUP = 'Shift Incharge / Supervisor', HD = 'Help Desk', HR = 'HR Recruiter', SM = 'Store Manager';
const omName = req.body.opManager;
let omRec = (await api('/opManagers')).body.find((o) => o.name === omName);
if (!omRec) omRec = (await api('/opManagers', { method: 'POST', body: { name: omName } })).body;
await api(`/opManagers/${omRec.id}`, { method: 'PUT', body: { email: 'om.test@example.com' } });
const otherOm = (await api('/opManagers', { method: 'POST', body: { name: 'Other OM Test', email: 'other.om@example.com' } })).body;
const mk = async (name, email, role, extra = {}) => (await api('/users', { method: 'POST', body: { name, email, role, password: 'secret123', ...extra } }));
// an approving supervisor linked to the OP manager (what a v3 Operations Manager becomes)
const uOm = await mk('Olivia OM', 'om.test@example.com', SUP, { opManagerId: omRec.id, approver: true });
ok(uOm.status === 200 && uOm.body.role === SUP && uOm.body.opManagerName === omName && uOm.body.approver && uOm.body.perms.includes('requests.approve'), 'approver supervisor linked to OP manager', uOm.body);
ok((await mk('Bad Site', 'bad.site@example.com', SUP, { siteIds: ['S-NOPE'] })).status === 400, 'a user linked to an unknown site is refused');
ok((await mk('Bad Role', 'bad.role@example.com', 'Storekeeper')).status === 400, 'v3 role names are no longer accepted');
ok((await mk('Short Pw', 'short@example.com', HD, { password: 'abc12' })).status === 400, 'passwords shorter than 8 characters are refused');
await mk('Sam Store', 'store.test@example.com', SM);
await mk('Hana Helpdesk', 'hd.test@example.com', HD);
const uReq = await mk('Rita Requester', 'req.test@example.com', SUP, { siteIds: [site.id] });
ok(uReq.body.siteIds?.[0] === site.id && !uReq.body.perms.includes('stock.view') && !uReq.body.perms.includes('amounts.view'), 'supervisor: own site, no stock, no amounts', uReq.body.perms);
await mk('Oscar Other', 'other.om@example.com', SUP, { opManagerId: otherOm.id, approver: true });
const tOm = await login('om.test@example.com', 'secret123');
const tStore = await login('store.test@example.com', 'secret123');
const tHd = await login('hd.test@example.com', 'secret123');
const tReq = await login('req.test@example.com', 'secret123');
const tOther = await login('other.om@example.com', 'secret123');
ok(tOm && tStore && tHd && tReq && tOther, 'all users can sign in');

console.log('\nServer-side 403s');
const f = async (t, path, opts) => (await call(t, path, opts)).status;
ok((await call(tReq, '/movements?type=Purchase')).body.length === 0, 'supervisor sees no purchase orders');
ok((await f(tReq, '/movements', { method: 'POST', body: { type: 'Delivery' } })) === 403, 'supervisor cannot create a DC');
ok((await f(tReq, '/users')) === 403, 'supervisor cannot list users');
ok((await f(tReq, '/settings', { method: 'PUT', body: { companyName: 'x' } })) === 403, 'supervisor cannot change settings');
ok((await f(tReq, '/stock')) === 403 && (await f(tReq, '/dashboard')) === 403 && (await f(tReq, '/reorder')) === 403, 'supervisor: no stock, dashboard or reorder');
ok((await f(tHd, '/movements', { method: 'POST', body: { type: 'Purchase', date: today, status: 'Ordered', vendorId: vendor.id, lines: [{ itemId: a.id, qty: 1 }] } })) === 403, 'help desk cannot create a PO');
ok((await f(tHd, `/movements/${po.body.id}/status`, { method: 'PATCH', body: { status: 'Cancelled' } })) === 403, 'help desk cannot cancel a PO');
ok((await f(tHd, '/items', { method: 'POST', body: { category: 'x', name: 'x', size: 'x' } })) === 403 && (await f(tStore, '/items', { method: 'POST', body: { category: 'x', name: 'x', size: 'x' } })) === 403, 'help desk and store manager cannot add items');
ok((await f(tHd, `/requests/${req.body.id}/approve`, { method: 'POST' })) === 403 && (await f(tStore, `/requests/${req.body.id}/approve`, { method: 'POST' })) === 403, 'help desk and store manager cannot approve');
ok((await f(tHd, '/mails/ML0001', { method: 'PUT', body: { subject: 'x' } })) === 403, 'help desk cannot edit mails in the outbox');
ok((await f(tHd, '/budgets')) === 403 && (await f(tHd, '/import/batches')) === 403 && (await f(tStore, '/budgets')) === 403 && (await f(tStore, '/import/batches')) === 403 && (await f(tStore, '/users')) === 403, 'help desk and store manager: no budgets, imports or users');
ok((await f(tOm, '/users')) === 403, 'supervisor (approver) cannot list users');
ok((await f(tOm, '/import/batches')) === 403, 'supervisor cannot import');
ok((await f(tOther, `/requests/${req.body.id}`)) === 403, 'a supervisor cannot open another site\'s request');
ok((await call(tOther, '/requests')).body.every((x) => x.opManager === 'Other OM Test'), 'request list is limited to own scope');
ok((await call(tOm, `/movements/${dc1.body.id}`)).status === 200 && (await f(tOther, `/movements/${dc1.body.id}`)) === 403, 'own site DC visible, another site\'s DC refused');
ok((await f(tOm, `/movements/${po.body.id}`)) === 403, 'supervisor cannot open purchase orders');
ok((await f('', '/stock')) === 401, 'no session -> 401');
ok((await f(tStore, '/stock')) === 200 && (await f(tStore, '/reorder')) === 200 && (await f(tStore, '/register')) === 200, 'store manager can see stock, reorder and the register');
ok((await f(tHd, '/stock')) === 403 && (await f(tHd, '/reorder')) === 403 && (await f(tHd, '/register')) === 403 && (await f(tHd, '/inventory-budget')) === 403 && (await f(tHd, '/stock/count', { method: 'POST', body: {} })) === 403, 'help desk: no stock, reorder, register, inventory budget or count');
const supDc = (await call(tOm, `/movements/${dc1.body.id}`)).body;
ok(supDc.lines?.length && supDc.lines.every((l) => l.unitPrice === undefined) && supDc.totalAmount === undefined, 'amounts are removed from every answer for a role without "see amounts"', supDc.lines?.[0]);
ok((await call(tOm, '/items')).body.every((i) => i.unitPrice === undefined), 'item prices hidden from supervisors');
console.log('\nApproval: mandatory per customer');
await api('/settings', { method: 'PUT', body: { storekeeperEmails: ['stores@example.com'] } });
const cust = (await api('/customers')).body.find((c) => c.code === site.customerCode);
await api(`/customers/${cust.id}`, { method: 'PUT', body: { approvalMode: 'Mandatory' } });
const rq = await call(tReq, '/requests', { method: 'POST', body: { date: today, siteId: site.id, contractCode: contract.code, lines: [{ itemId: a.id, qty: 2 }] } });
ok(rq.status === 200 && rq.body.status === 'Pending OM Approval' && rq.body.stage === 'Awaiting approval' && rq.body.approval.source.startsWith('customer'), 'supervisor request waits for approval (customer Mandatory)', rq.body?.status);
ok(rq.body.requesterEmail === 'req.test@example.com' && rq.body.requesterName === 'Rita Requester', 'requester name and e-mail filled from the signed-in user');
let mails = (await api('/mails')).body;
const mApproval = mails.find((m) => m.type === 'omApproval' && m.ref?.id === rq.body.id);
ok(mApproval && mApproval.to.includes('om.test@example.com') && mApproval.status === 'Draft', 'draft approval mail to the approver (OM e-mail)', mApproval);
const mFull = (await api(`/mails/${mApproval.id}`)).body;
ok(mFull.subject.includes(rq.body.docNo) && /Items:\n  - Pant \(Blue\) size 34: 2/.test(mFull.body), 'approval mail names the request and lists the items', mFull.body);
const blocked = await call(tStore, '/movements', { method: 'POST', body: { type: 'Delivery', date: today, status: 'Pending', siteId: site.id, contractCode: contract.code, requestId: rq.body.id, lines: [{ itemId: a.id, qty: 2, unitPrice: a.unitPrice }] } });
ok(blocked.status === 400 && /waiting for approval/.test(blocked.body.error), 'DC cannot be issued before approval', blocked.body);
ok((await call(tReq, '/approvals')).status === 403, 'requester has no approvals inbox');
const inbox = (await call(tOm, '/approvals')).body;
ok(inbox.some((x) => x.id === rq.body.id), 'request is in the OM approvals inbox');
ok((await call(tOther, `/requests/${rq.body.id}/approve`, { method: 'POST' })).status === 403, 'another OM cannot approve it');
const ap = await call(tOm, `/requests/${rq.body.id}/approve`, { method: 'POST', body: { remark: 'OK for new joiners' } });
ok(ap.status === 200 && ap.body.status === 'Approved' && ap.body.approval.by === 'Olivia OM', 'OM approves -> Approved', ap.body?.status);
mails = (await api('/mails')).body;
const mResult = mails.find((m) => m.type === 'approvalResult' && m.ref?.id === rq.body.id);
const mStore = mails.find((m) => m.type === 'storeRequest' && m.ref?.id === rq.body.id);
ok(mResult && mResult.to.includes('req.test@example.com') && mResult.cc.includes('om.test@example.com'), 'approval result mail to requester, cc OM', mResult);
ok(mStore && mStore.to.includes('stores@example.com') && mStore.to.includes('store.test@example.com'), 'store request mail to the stores (settings + users who process requests)', mStore);
const dcOk = await call(tStore, '/movements', { method: 'POST', body: { type: 'Delivery', date: today, status: 'Pending', siteId: site.id, contractCode: contract.code, requestId: rq.body.id, lines: [{ itemId: a.id, qty: 2, unitPrice: a.unitPrice }] } });
ok(dcOk.status === 200, 'help desk issues the DC after approval', dcOk.body);

console.log('\nDispatch mail with DC attached');
const disp = await call(tStore, `/movements/${dcOk.body.id}/status`, { method: 'PATCH', body: { status: 'Dispatched' } });
ok(disp.status === 200 && disp.body.dispatchedAt, 'DC dispatched');
const mDisp = (await api('/mails')).body.find((m) => m.type === 'dispatch' && m.ref?.id === dcOk.body.id);
ok(mDisp && mDisp.to.includes('req.test@example.com') && mDisp.to.includes('om.test@example.com') && mDisp.attachments[0]?.name.startsWith('DC-') && mDisp.attachments[0].variant === 'site', 'dispatch notice to requester, OM and site with the site copy of the DC', mDisp);
const pdf = await api(`/mails/${mDisp.id}/attachment/0`);
ok(pdf.status === 200 && pdf.type.includes('pdf') && pdf.body.subarray(0, 4).toString() === '%PDF', 'attachment is a real PDF');
await call(tStore, `/movements/${dcOk.body.id}/status`, { method: 'PATCH', body: { status: 'Delivered' } });
ok((await api('/mails')).body.filter((m) => m.type === 'dispatch' && m.ref?.id === dcOk.body.id).length === 1, 'Dispatched -> Delivered does not send a second notice');
const poPdf = await api(`/movements/${po.body.id}/pdf`);
ok(poPdf.status === 200 && poPdf.body.subarray(0, 4).toString() === '%PDF', 'PO PDF renders');

console.log('\nReject needs a reason; optional customer override');
const rq2 = await call(tReq, '/requests', { method: 'POST', body: { date: today, siteId: site.id, contractCode: contract.code, lines: [{ itemId: b.id, qty: 1 }] } });
ok((await call(tOm, `/requests/${rq2.body.id}/reject`, { method: 'POST', body: { reason: '' } })).status === 400, 'reject without a reason is refused');
const rj = await call(tOm, `/requests/${rq2.body.id}/reject`, { method: 'POST', body: { reason: 'Already issued last week' } });
ok(rj.status === 200 && rj.body.status === 'Rejected', 'reject with a reason -> Rejected');
ok((await call(tStore, '/movements', { method: 'POST', body: { type: 'Delivery', date: today, status: 'Pending', siteId: site.id, requestId: rq2.body.id, lines: [{ itemId: b.id, qty: 1, unitPrice: 1 }] } })).status === 400, 'no DC against a rejected request');
await api('/settings', { method: 'PUT', body: { approvalDefault: 'Mandatory' } });
await api(`/customers/${cust.id}`, { method: 'PUT', body: { approvalMode: 'Optional' } });
const rq3 = await call(tReq, '/requests', { method: 'POST', body: { date: today, siteId: site.id, lines: [{ itemId: b.id, qty: 1 }] } });
ok(rq3.body.status === 'Pending' && !rq3.body.approval.required, 'customer Optional overrides a Mandatory default: straight to the store', rq3.body?.status);
ok((await api('/mails')).body.some((m) => m.type === 'storeRequest' && m.ref?.id === rq3.body.id), 'optional request mails the stores directly');
await api(`/customers/${cust.id}`, { method: 'PUT', body: { approvalMode: 'Inherit' } });
const rq4 = await call(tReq, '/requests', { method: 'POST', body: { date: today, siteId: site.id, lines: [{ itemId: b.id, qty: 1 }] } });
ok(rq4.body.status === 'Pending OM Approval' && rq4.body.approval.source === 'global default', 'Inherit follows the Mandatory global default');
const rq5 = await call(tOm, '/requests', { method: 'POST', body: { date: today, siteId: site.id, lines: [{ itemId: b.id, qty: 1 }] } });
ok(rq5.body.status === 'Approved', 'a request raised by an approver is approved at once');
await api('/settings', { method: 'PUT', body: { approvalDefault: 'Optional' } });

console.log('\nOutbox actions');
const edited = await api(`/mails/${mResult.id}`, { method: 'PUT', body: { subject: 'Edited subject', to: ['x@example.com', 'not-an-email'] } });
ok(edited.status === 400, 'invalid recipient refused');
const edited2 = await api(`/mails/${mResult.id}`, { method: 'PUT', body: { subject: 'Edited subject' } });
ok(edited2.body.subject === 'Edited subject', 'draft subject edited');
ok((await api(`/mails/${mResult.id}/send`, { method: 'POST' })).status === 400, 'Send is refused in outbox mode (no mail provider)');
const marked = await api(`/mails/${mResult.id}/mark-sent`, { method: 'POST', body: { method: 'Outlook (mailto)' } });
ok(marked.body.status === 'Sent' && marked.body.method === 'Outlook (mailto)', 'mark as sent records the method');
ok((await api(`/mails/${mResult.id}/discard`, { method: 'POST' })).status === 400, 'a sent mail cannot be discarded');

console.log('\nROL -> PO -> mail -> partial GRN -> stock');
const c = items.find((i) => i.agSku === 'shirt_half__38') || items.find((i) => i.active !== false && ![a.id, b.id].includes(i.id));
await api(`/vendors/${vendor.id}`, { method: 'PUT', body: { email: 'vendor.test@example.com' } });
await api(`/items/${c.id}`, { method: 'PUT', body: { reorderLevel: 7, reorderQty: 11 } });
await api('/movements', { method: 'POST', body: { type: 'Adjustment', date: today, status: 'Posted', reason: 'Found', lines: [{ itemId: c.id, qty: 3, unitPrice: c.unitPrice }] } });
let rol = (await api('/reorder')).body;
let rc = rol.rows.find((x) => x.itemId === c.id);
const cs = await stockOf(c.id);
ok(rc && rc.suggestedQty === ceil5(7 + 11 - cs.available - cs.onOrder) && rc.suggestedQty === 15, `suggested qty = ceil5(7 + 11 - ${cs.available} - ${cs.onOrder}) = 15`, rc);
ok(cs.suggestedOrder === rc.suggestedQty, 'Stock page uses the same suggested quantity', { stock: cs.suggestedOrder, rol: rc?.suggestedQty });
ok(rol.groups.some((g) => !g.vendorId && g.lines.some((l) => l.itemId === c.id)), 'SKU without a default vendor is in the "no vendor" group');
ok((await api('/reorder/create-pos', { method: 'POST', body: { lines: [{ itemId: c.id, qty: 15 }] } })).status === 400, 'creating a PO without a vendor is refused');
await api('/items/assign-vendor', { method: 'POST', body: { itemIds: [c.id], vendorId: vendor.id } });
rol = (await api('/reorder')).body;
ok(rol.groups.find((g) => g.vendorId === vendor.id)?.lines.some((l) => l.itemId === c.id), 'after assigning, the SKU is grouped under its vendor');
const created = await api('/reorder/create-pos', { method: 'POST', body: { lines: [{ itemId: c.id, qty: 15 }] } });
const rolPo = created.body[0];
ok(created.status === 200 && created.body.length === 1 && rolPo.status === 'Draft' && rolPo.rol && rolPo.steps[0].label === 'ROL triggered', 'one Draft PO per vendor, flagged ROL', rolPo);
rol = (await api('/reorder')).body;
ok(!rol.rows.some((x) => x.itemId === c.id) && rol.covered.some((x) => x.itemId === c.id), 'SKU on an open PO is not re-triggered');
ok((await api('/reorder/create-pos', { method: 'POST', body: { lines: [{ itemId: c.id, qty: 15 }] } })).status === 400, 'a second PO for the same SKU is refused');
const dash = (await api('/dashboard')).body;
ok(dash.kpis.rol && dash.kpis.rol.count === rol.summary.count && dash.kpis.rol.estCost === rol.summary.estCost, 'dashboard ROL card uses the same list', dash.kpis.rol);
const pm = await api(`/movements/${rolPo.id}/mail-vendor`, { method: 'POST' });
ok(pm.status === 200 && pm.body.type === 'vendorPo' && pm.body.to.includes('vendor.test@example.com') && pm.body.attachments[0].name.startsWith('PO-'), 'vendor PO mail drafted with the PO attached', pm.body);
ok((await api(`/movements/${rolPo.id}/mail-vendor`, { method: 'POST' })).body.id === pm.body.id, 'a second click reuses the open draft');
await api(`/mails/${pm.body.id}/mark-sent`, { method: 'POST' });
let p = (await api(`/movements/${rolPo.id}`)).body;
ok(p.status === 'Ordered' && p.mailedAt && p.steps[1].done && !p.steps[3].done, 'PO is Ordered after the mail is marked sent; step 2 done', p.steps);
const c0 = await stockOf(c.id);
ok((await call(tStore, `/movements/${rolPo.id}/receive`, { method: 'POST', body: { date: today, invoiceNo: 'INV-77', lines: [{ itemId: c.id, qty: 6 }] } })).status === 200, 'storekeeper records a partial GRN');
const c1 = await stockOf(c.id);
p = (await api(`/movements/${rolPo.id}`)).body;
ok(c1.onHand === c0.onHand + 6 && c1.onOrder === c0.onOrder - 6, 'partial GRN adds only the 6 received', { before: c0, after: c1 });
ok(p.status === 'Partial' && p.steps[2].done && p.steps[3].done && !p.steps[4].done, 'steps: receipt and GRN done, stock not yet complete', p.steps.map((s) => s.done));
await call(tStore, `/movements/${rolPo.id}/receive`, { method: 'POST', body: { date: today, lines: [{ itemId: c.id, qty: 9 }] } });
p = (await api(`/movements/${rolPo.id}`)).body;
ok(p.status === 'Received' && p.steps.every((s) => s.done) && (await stockOf(c.id)).onHand === c0.onHand + 15, 'all 15 received: every step done');
const job = await call('', '/jobs/daily?force=1', { method: 'POST' });
ok(job.status === 401, 'daily job without the key is refused');
const job2 = await fetch(`${BASE}/api/jobs/daily?force=1`, { method: 'POST', headers: { 'x-job-key': 'test-job-key-1234567890' } }).then((x) => x.json());
ok(job2.rol && typeof job2.rol.count === 'number', 'daily job with the key runs the ROL check', job2);

console.log('\nAntigravity import');
const imp = await api('/admin/antigravity', { method: 'POST' });
ok(imp.status === 200 && imp.body.created.Delivery === 249 && imp.body.created.Purchase === 25 && imp.body.created.Return === 2, 'imported 249 DCs, 25 POs, 2 returns', imp.body.created);
const mv = (await api('/movements?source=antigravity')).body;
ok(new Set(mv.map((m) => m.docNo)).size === mv.length, 'imported documents have unique numbers');
ok(!(await api('/mails')).body.some((m) => m.type === 'dispatch' && mv.some((x) => x.id === m.ref?.id)), 'imported DCs do not create dispatch mails');
const del = await api('/admin/antigravity', { method: 'DELETE' });
ok(del.body.removed === 276, 'remove in one click', del.body);

console.log('\nInventory budget vs hand calculation');
// one DC dated last month so the trailing 3 complete months have issue value
const lastMonthDay = `${addM(month, -1)}-15`;
await api('/movements', { method: 'POST', body: { type: 'Adjustment', date: lastMonthDay, status: 'Posted', reason: 'Found', lines: [{ itemId: a.id, qty: 30, unitPrice: a.unitPrice }] } });
const past = await api('/movements', { method: 'POST', body: { type: 'Delivery', date: lastMonthDay, status: 'Delivered', siteId: site.id, contractCode: contract.code, lines: [{ itemId: a.id, qty: 12, unitPrice: a.unitPrice }] } });
ok(past.status === 200, 'DC dated last month');
const allDc = (await api('/movements?type=Delivery')).body.filter((m) => ['Dispatched', 'Delivered'].includes(m.status));
const window3 = [addM(month, -3), addM(month, -2), addM(month, -1)];
const firstIssue = allDc.map((m) => m.date).sort()[0];
// v3.0.2: average over the ACTIVE complete months since the first issue (at most 3, or 6 with older history)
const maxWin = firstIssue < `${addM(month, -6)}-01` ? 6 : 3;
const allComplete = [];
for (let ym = firstIssue.slice(0, 7); ym < month; ym = addM(ym, 1)) allComplete.push(ym);
const win = allComplete.slice(-maxWin);
const months = win.length;
void window3;
const handAvg = allDc.filter((m) => win.includes(m.date.slice(0, 7))).reduce((s, m) => s + m.totalAmount, 0) / months;
const stockNow = (await api('/stock')).body.filter((s) => s.active !== false);
const handValue = stockNow.reduce((s, x) => s + Math.max(0, x.onHand) * (x.unitPrice || 0), 0);
let ib = (await api('/inventory-budget')).body;
ok(ib.windowMonths === months && Math.abs(ib.avgMonthlyIssue - handAvg) < 0.01, `average monthly issue = ${handAvg.toFixed(2)} over ${months} months`, { api: ib.avgMonthlyIssue, hand: handAvg });
ok(Math.abs(ib.stockValue - handValue) < 0.01, `stock value = ${handValue}`, { api: ib.stockValue });
ok(Math.abs(ib.cap - 2 * handAvg) <= 0.5 && Math.abs(ib.utilisation - +((handValue / ib.cap) * 100).toFixed(1)) < 1e-6, 'cap = 60 days x average daily issue, utilisation = stock / cap', { cap: ib.cap, u: ib.utilisation });
const expect = (u) => (u > 100 ? 'Out of Budget' : 'Within Budget');
ok(ib.status === expect(ib.utilisation), `status ${ib.status} matches utilisation ${ib.utilisation.toFixed(1)}%`);
ok(ib.reasons.length === 5 && ib.reasons.some((x) => x.key === 'overstock') && ib.topExcess.length <= 15, 'five reasons and at most 15 excess SKUs');
await api('/settings', { method: 'PUT', body: { inventoryBudget: { manualCap: Math.round(handValue / 0.9), targetMonths: 3 } } });
ib = (await api('/inventory-budget')).body;
ok(ib.cap === Math.round(handValue / 0.9) && ib.status === 'Within Budget' && ib.capSource === 'Manual cap', 'manual cap overrides the formula: 90% -> Within Budget', { cap: ib.cap, s: ib.status });
await api('/settings', { method: 'PUT', body: { inventoryBudget: { manualCap: null, targetMonths: 2 } } });
ok((await call(tStore, '/settings', { method: 'PUT', body: { inventoryBudget: { targetMonths: 9 } } })).status === 403, 'only admins edit the target');

console.log('\nData import: validation, mapping, commit, undo');
const tpl = await api('/import/template/stock');
ok(tpl.status === 200 && tpl.type.includes('spreadsheet'), 'blank stock template downloads');
const wb = new ExcelJS.Workbook();
await wb.xlsx.load(tpl.body);
const ws = wb.getWorksheet('Data');
ok(ws.getRow(1).getCell(3).value === 'Item' && wb.getWorksheet('Notes') && wb.getWorksheet('Items'), 'template has header, notes and item list');
const itemLabel = (i) => `${i.name}${i.variant ? ` (${i.variant})` : ''}`;
const sA = await stockOf(a.id);
const sheet = async (rows) => {
  const w = new ExcelJS.Workbook();
  await w.xlsx.load(tpl.body);
  rows.forEach((v, i) => (w.getWorksheet('Data').getRow(i + 2).values = v));
  return Buffer.from(await w.xlsx.writeBuffer()).toString('base64');
};
const typo = itemLabel(b).replace('Blue', 'Bleu'); // e.g. "T-Shirt (Bleu)"
const file = await sheet([[today, '', itemLabel(a), a.size, sA.onHand + 5], [today, '', typo, b.size, 3], [today, '', itemLabel(c), c.size, -2], ['2099-01-01', '', itemLabel(c), c.size, 1]]);
let pv = (await api('/import/stock/preview', { method: 'POST', body: { file, fileName: 'count.xlsx' } })).body;
ok(!pv.ok && pv.errors.some((e) => e.row === 4 && e.column === 'Qty') && pv.errors.some((e) => e.row === 5 && /future/.test(e.message)), 'row-numbered errors: negative qty (row 4), future date (row 5)', pv.errors);
const un = pv.unmatched.find((u) => u.row === 3);
ok(un && un.suggestions[0]?.id === b.id, `unmatched "${typo}" suggests ${itemLabel(b)} first`, un);
const file2 = await sheet([[today, '', itemLabel(a), a.size, sA.onHand + 5], [today, '', typo, b.size, 3]]);
pv = (await api('/import/stock/preview', { method: 'POST', body: { file: file2, fileName: 'count.xlsx', mappings: { [un.key]: b.id } } })).body;
ok(pv.ok && pv.token && pv.summary.adjustments === 1 && pv.summary.skus === 2, 'after fixing the rows and choosing the suggestion, the preview is ready', pv);
const pantBlue34 = b.id;
const pb0 = await stockOf(pantBlue34);
const batch = (await api('/import/commit', { method: 'POST', body: { token: pv.token } })).body;
ok(batch.id && batch.summary.movements === 1, 'commit creates one batch with one adjustment', batch);
const sA2 = await stockOf(a.id);
ok(sA2.onHand === sA.onHand + 5 && (await stockOf(b.id)).onHand === 3, 'counted quantities become the stock (difference posted)', { before: sA.onHand, after: sA2.onHand });
const adjMv = (await api('/movements?type=Adjustment&source=import')).body[0];
ok(adjMv && adjMv.date === today && ['Physical count', 'Opening stock'].includes(adjMv.reason), 'posted as an adjustment dated the stock date', adjMv);
ok((await api('/import/commit', { method: 'POST', body: { token: pv.token } })).status === 400, 'a preview can be committed only once');
const und = await api(`/import/batches/${batch.id}/undo`, { method: 'POST' });
ok(und.status === 200 && und.body.undone, 'undo the whole import');
ok((await stockOf(a.id)).onHand === sA.onHand && (await stockOf(pantBlue34)).onHand === pb0.onHand, 'stock is back to before the import');
ok((await api(`/import/batches/${batch.id}/undo`, { method: 'POST' })).status === 400, 'undo twice is refused');
// vendors import + undo removes created vendors
const vt = new ExcelJS.Workbook();
await vt.xlsx.load((await api('/import/template/vendors')).body);
vt.getWorksheet('Data').getRow(2).values = ['Brand New Vendor Ltd', 'Asha', '9000000000', 'asha@example.com', ''];
vt.getWorksheet('Data').getRow(3).values = [vendor.name, '', '', 'vendor.updated@example.com', ''];
const vpv = (await api('/import/vendors/preview', { method: 'POST', body: { file: Buffer.from(await vt.xlsx.writeBuffer()).toString('base64'), fileName: 'vendors.xlsx' } })).body;
ok(vpv.ok && vpv.summary.new === 1 && vpv.summary.updated === 1, 'vendors preview: 1 new, 1 updated', vpv.summary);
const vb = (await api('/import/commit', { method: 'POST', body: { token: vpv.token } })).body;
let vs = (await api('/vendors')).body;
ok(vs.some((v) => v.name === 'Brand New Vendor Ltd') && vs.find((v) => v.id === vendor.id).email === 'vendor.updated@example.com', 'vendor created and e-mail updated');
await api(`/import/batches/${vb.id}/undo`, { method: 'POST' });
vs = (await api('/vendors')).body;
ok(!vs.some((v) => v.name === 'Brand New Vendor Ltd') && vs.find((v) => v.id === vendor.id).email === 'vendor.test@example.com', 'undo removes the new vendor and restores the old e-mail');

console.log('\nConcurrent creates get unique ids and numbers');
const many = await Promise.all(Array.from({ length: 25 }, () => call(tReq, '/requests', { method: 'POST', body: { date: today, siteId: site.id, lines: [{ itemId: b.id, qty: 1 }] } })));
ok(many.every((x) => x.status === 200), '25 requests created at the same moment');
ok(new Set(many.map((x) => x.body.id)).size === 25 && new Set(many.map((x) => x.body.docNo)).size === 25, 'all 25 ids and request numbers are different');
const advs = await Promise.all(Array.from({ length: 10 }, () => api('/movements', { method: 'POST', body: { type: 'Adjustment', date: today, status: 'Posted', reason: 'Found', lines: [{ itemId: b.id, qty: 1, unitPrice: 1 }] } })));
ok(new Set(advs.map((x) => x.body.docNo)).size === 10, '10 concurrent adjustments: unique document numbers');
const newItems = await Promise.all(['T1', 'T2', 'T3', 'T4'].map((s) => api('/items', { method: 'POST', body: { category: 'Accessories', name: 'Test Item', size: s } })));
ok(new Set(newItems.map((x) => x.body.id)).size === 4, 'concurrent item creates get unique SKUs');

// ======================= v4 =======================
await (await import('./api-test-v4.mjs')).run({ api, call, login, ok, today, site, contract, a, b, c, vendor, tOm, tStore, tHd, tReq, tOther, omRec, BASE });
// v4.1: stock visibility per role (every JSON answer, exports, errors) and sessions
await (await import('./api-test-v41.mjs')).run({ api, call, login, ok, today, site, contract, a, b, c, vendor, tOm, tStore, tHd, tReq, tOther, BASE });
// v4.2.0: role rights matrix, register balances and filters, sign-in role choice
await (await import('./api-test-v42.mjs')).run({ api, call, login, ok, today, site, contract, a, b, c, vendor, tOm, tStore, tHd, tReq, tOther, BASE });

// v4.3.0: contracts master, Segment / BU / Region, employees import, imports per kind, user access scope
await (await import('./api-test-v43.mjs')).run({ api, call, login, ok, today, site, contract, a, b, c, vendor, tOm, tStore, tHd, tReq, tOther, BASE, adminToken: admin });

// v4.3.1: reviewed Segment / BU / Region suggestions file uploaded back through the Customers / Sites import
await (await import('./api-test-v431.mjs')).run({ api, call, ok, tHd, BASE });

// v4.4.0: rate table, contract timeline (edit, export, import, undo), billing workbook import (preview, apply, undo)
await (await import('./api-test-v44.mjs')).run({ api, call, ok, tReq, BASE });

console.log('\nGo-live reset');
ok((await api('/admin/go-live', { method: 'POST', body: { date: '2026-11-30', confirm: 'yes' } })).status === 400, 'go-live needs the typed confirmation');
const gl = await api('/admin/go-live', { method: 'POST', body: { date: '2026-11-30', confirm: 'GO LIVE' } });
ok(gl.status === 200 && gl.body.backup && gl.body.archived.movements > 0, 'go-live archives the transactions to a backup', gl.body);
const after = (await api('/settings')).body;
ok(after.counts.movements === 0 && after.counts.requests === 0 && after.goLive.date === '2026-11-30' && after.counts.items > 100, 'starts clean on 30 Nov 2026, masters kept');
const nextAdj = await api('/movements', { method: 'POST', body: { type: 'Adjustment', date: '2026-11-30', status: 'Posted', reason: 'Opening stock', lines: [{ itemId: a.id, qty: 1, unitPrice: 1 }] } });
ok(!advs.some((x) => x.body.docNo === nextAdj.body.docNo), 'document numbers are not reused after the reset');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
