// Fills a TEST server (never the real data) with v4 sample users and flows for screenshots and manual checks:
// one user per role linked to a site, a new joiner with a kit request, a request taken through accept -> DC ->
// dispatch -> acknowledge (with a signed copy), a pending return and fresh reminders.
//   node scripts/demo-v4.mjs http://localhost:3101
const BASE = process.argv[2] || 'http://localhost:3101';
const call = async (token, path, { method = 'GET', body } = {}) => {
  const r = await fetch(`${BASE}/api${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${j?.error || ''}`);
  return j;
};
const login = async (email, password) => (await call('', '/auth/login', { method: 'POST', body: { email, password } })).token;
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Calcutta' }).format(new Date());
const addDays = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Calcutta' }).format(new Date(Date.now() + n * 864e5));

const admin = await login('admin', 'admin123');
const settings = await call(admin, '/settings');
if (!settings.hasDemo) await call(admin, '/admin/demo', { method: 'POST' }).catch(() => {});
const sites = await call(admin, '/sites');
const site = sites.find((s) => s.active !== false && s.contracts?.length >= 1 && s.opManager) || sites[0];
const items = await call(admin, '/items');
const it = (sku) => items.find((i) => i.agSku === sku) || items.find((i) => i.active !== false);
const a = it('shirt_full__40'), b = it('pant_blue__34'), c = it('tshirt_blue__L');
await call(admin, '/settings', { method: 'PUT', body: { companyName: 'UPSPL Integrated Services', companyGstin: '33AABCU1234F1Z5', companyAddress: 'Chennai, Tamil Nadu', storekeeperEmails: ['stores@example.com'] } });
const users = [
  ['Hari Helpdesk', 'helpdesk@example.com', 'Help Desk', {}],
  ['Siva Supervisor', 'supervisor@example.com', 'Shift Incharge / Supervisor', { siteIds: [site.id] }],
  ['Hema HR', 'hr@example.com', 'HR Recruiter', { siteIds: [site.id] }],
];
const existing = await call(admin, '/users');
for (const [name, email, role, extra] of users) if (!existing.some((u) => u.email === email)) await call(admin, '/users', { method: 'POST', body: { name, email, role, password: 'Demo@1234', ...extra } });
const hd = await login('helpdesk@example.com', 'Demo@1234');
const sup = await login('supervisor@example.com', 'Demo@1234');
const hr = await login('hr@example.com', 'Demo@1234');

// stock to issue from
await call(admin, '/movements', { method: 'POST', body: { type: 'Adjustment', date: today, status: 'Posted', reason: 'Found', lines: [a, b, c].map((x) => ({ itemId: x.id, qty: 40, unitPrice: x.unitPrice })) } });
// HR: new joiner with a kit request
const emp = await call(hr, '/employees', { method: 'POST', body: { name: 'Priya Selvam', employeeId: 'E10234', siteId: site.id, designation: 'Housekeeping', gender: 'Female', phone: '9800000001', joiningDate: addDays(5), sizes: { shirt: '40', pant: '34', tshirt: 'L', shoe: '6' } } });
await call(hr, '/employees', { method: 'POST', body: { name: 'Karthik R', employeeId: 'E10235', siteId: site.id, designation: 'Security', gender: 'Male', joiningDate: addDays(12), sizes: { shirt: '42', pant: '36' } } });
const nj = await call(hr, '/requests', { method: 'POST', body: { date: today, siteId: site.id, kind: 'New joiner', joiningDate: addDays(5), lines: [{ itemId: a.id, qty: 2, employeeId: emp.id }, { itemId: b.id, qty: 2, employeeId: emp.id }] } });
// supervisor raises; help desk accepts, issues, dispatches; supervisor acknowledges with a signed copy
const r1 = await call(sup, '/requests', { method: 'POST', body: { date: today, siteId: site.id, contractCode: site.contracts?.[0]?.code, lines: [{ itemId: c.id, qty: 4 }, { itemId: b.id, qty: 2 }] } });
if (r1.stage === 'Awaiting approval') await call(admin, `/requests/${r1.id}/approve`, { method: 'POST', body: { remark: 'OK' } });
await call(hd, `/requests/${r1.id}/accept`, { method: 'POST', body: { remark: 'Will dispatch tomorrow' } });
const dc = await call(hd, '/movements', { method: 'POST', body: { type: 'Delivery', date: today, status: 'Pending', siteId: site.id, contractCode: site.contracts?.[0]?.code, requestId: r1.id, vehicleNo: 'TN09AB1234', transporter: 'Own vehicle', deliveryMode: 'By Hand', lines: [{ itemId: c.id, qty: 4 }, { itemId: b.id, qty: 2 }] } });
await call(hd, `/movements/${dc.id}/status`, { method: 'PATCH', body: { status: 'Dispatched' } });
const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF').toString('base64');
const doc = await call(sup, '/documents', { method: 'POST', body: { refKind: 'movement', refId: dc.id, name: 'signed-dc.pdf', label: 'Signed DC', mime: 'application/pdf', data: pdf } });
await call(sup, `/movements/${dc.id}/acknowledge`, { method: 'POST', body: { date: today, receivedBy: 'Siva', remarks: 'Received in good condition', documentIds: [doc.id] } });
// a second request accepted and dispatched, not yet acknowledged
const r2 = await call(sup, '/requests', { method: 'POST', body: { date: today, siteId: site.id, lines: [{ itemId: a.id, qty: 3 }] } });
if (r2.stage === 'Awaiting approval') await call(admin, `/requests/${r2.id}/approve`, { method: 'POST', body: {} });
const dc2 = await call(hd, '/movements', { method: 'POST', body: { type: 'Delivery', date: today, status: 'Dispatched', siteId: site.id, requestId: r2.id, vehicleNo: 'TN10CD5678', lines: [{ itemId: a.id, qty: 3 }] } });
// a third request just raised (help desk queue)
await call(sup, '/requests', { method: 'POST', body: { date: today, siteId: site.id, lines: [{ itemId: b.id, qty: 5 }] } });
// a pending return from the site
await call(sup, '/movements', { method: 'POST', body: { type: 'Return', date: today, siteId: site.id, reason: 'Wrong size', condition: 'Reusable', lines: [{ itemId: b.id, qty: 1 }] } });
// reminders
await call(admin, '/settings', { method: 'PUT', body: { sla: { ackDays: 0, acceptHours: 0 } } });
await call(admin, '/reminders/run', { method: 'POST' });
await call(admin, '/settings', { method: 'PUT', body: { sla: { ackDays: 3, acceptHours: 24 } } });
console.log(JSON.stringify({ site: site.name, newJoinerRequest: nj.docNo, request: r1.docNo, dc: dc.docNo, dc2: dc2.docNo, users: users.map((u) => u[1]), password: 'Demo@1234' }, null, 1));
