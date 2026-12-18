// SharePoint storage and Graph mail against a local MOCK Graph server (scripts/mock-graph.mjs). No Microsoft 365 needed.
//  Part 1: the long-running server (node server/index.js, STORAGE=sharepoint): first start creates the file,
//          debounced writes, an outside change gives a 412 -> newer copy reloaded, conflict shown, our copy kept in
//          Backups; restart reloads from SharePoint; auto-send mail through Graph with the DC PDF attached.
//  Part 2: the Static Web Apps Functions adapter (in this process): SWA sign-in header, access denied, write per
//          request, ETag conflict -> reload and run again (both changes kept), an auto mail sent exactly once.
//   node scripts/sharepoint-test.mjs
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startMockGraph } from './mock-graph.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0;
const ok = (c, msg, extra) => {
  if (c) { pass++; console.log('  PASS', msg); } else { fail++; console.log('  FAIL', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 500) : ''); }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DATA = 'Data/uniforms-db.json';
const ist = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Calcutta', year: 'numeric', month: '2-digit', day: '2-digit' });
const today = ist.format(new Date());

const mock = await startMockGraph();
const spEnv = {
  STORAGE: 'sharepoint', SP_HOST: 'contoso.sharepoint.com', SP_SITE_PATH: '/sites/Uniforms', SP_LIBRARY: 'Uniforms Data',
  GRAPH_BASE: mock.base, GRAPH_TEST_TOKEN: 'test-token', SP_WRITE_DEBOUNCE_MS: '150', MAIL_PROVIDER: 'graph', MAIL_SENDER: 'stores@contoso.com', LOG_FORMAT: 'text',
};

// ---------------- part 1: long-running server ----------------
console.log('Part 1: server with SharePoint storage');
const PORT = '3097';
const base = `http://localhost:${PORT}`;
let child = null;
let childLog = '';
async function startServer() {
  child = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, ...spEnv, PORT, AUTH_MODE: 'local' }, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', (d) => (childLog += d));
  child.stderr.on('data', (d) => (childLog += d));
  for (let i = 0; i < 60; i++) {
    await sleep(500);
    if (await fetch(`${base}/api/health`).then((r) => r.ok || r.status === 200).catch(() => false)) return true;
  }
  return false;
}
const stopServer = async () => {
  child.kill();
  await sleep(500);
};
let token = '';
const api = async (p, { method = 'GET', body } = {}) => {
  const r = await fetch(base + '/api' + p, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const waitWrite = async () => {
  for (let i = 0; i < 40; i++) {
    await sleep(100);
    const h = (await api('/health')).body;
    if (!h.pendingWrite) return h;
  }
  return (await api('/health')).body;
};

try {
  ok(await startServer(), 'server starts with STORAGE=sharepoint', childLog.slice(-800));
  const created = mock.read(DATA);
  ok(created && created.meta.schema === 7 && created.items.length > 100, 'first start creates Data/uniforms-db.json (schema 7) in the library');
  token = (await api('/auth/login', { method: 'POST', body: { email: 'admin', password: 'admin123' } })).body.token;
  ok(!!token, 'admin login');
  const om = await api('/opManagers', { method: 'POST', body: { name: 'SP Test OM', email: 'sp.om@contoso.com' } });
  ok(om.status === 200, 'OP manager created');
  const h1 = await waitWrite();
  ok(mock.read(DATA).opManagers.some((o) => o.name === 'SP Test OM') && h1.storage === 'sharepoint' && !h1.conflict, 'debounced write reaches SharePoint');
  const putsBefore = mock.calls.filter((c) => c === `PUT /drives/drive-1/root:/${DATA}:/content`).length;
  await Promise.all(['A', 'B', 'C', 'D'].map((n) => api('/opManagers', { method: 'POST', body: { name: `Burst ${n}` } })));
  await waitWrite();
  const putsAfter = mock.calls.filter((c) => c === `PUT /drives/drive-1/root:/${DATA}:/content`).length;
  ok(putsAfter - putsBefore <= 2 && mock.read(DATA).opManagers.filter((o) => o.name.startsWith('Burst')).length === 4, `4 quick changes written in ${putsAfter - putsBefore} write(s), all kept`);

  // someone changes the file outside the app
  mock.edit(DATA, (db) => db.vendors.push({ id: 'VEXT', name: 'External Vendor', email: '', active: true }));
  await api('/opManagers', { method: 'POST', body: { name: 'Lost Change OM' } });
  const h2 = await waitWrite();
  const remote = mock.read(DATA);
  ok(remote.vendors.some((v) => v.id === 'VEXT'), 'the outside change is NOT overwritten (If-Match gave 412)');
  ok(h2.conflict === true, 'the conflict is shown in /api/health', h2);
  const conflictFile = [...mock.files.keys()].find((k) => k.startsWith('Backups/conflict-'));
  ok(conflictFile && JSON.parse(mock.files.get(conflictFile).body.toString()).opManagers.some((o) => o.name === 'Lost Change OM'), 'our unsaved copy is kept in Backups/conflict-*.json', conflictFile);
  ok((await api('/vendors')).body.some((v) => v.id === 'VEXT'), 'the app now serves the newer copy');
  const badges = (await api('/badges')).body;
  ok(badges.storage?.conflict?.message, 'admins see the conflict banner');
  ok((await api('/admin/storage/clear-conflict', { method: 'POST' })).status === 200, 'admin acknowledges the conflict');

  // restart: load from SharePoint
  await stopServer();
  mock.edit(DATA, (db) => db.vendors.push({ id: 'VEXT2', name: 'Added While Stopped', email: '', active: true }));
  ok(await startServer(), 'server restarts');
  token = (await api('/auth/login', { method: 'POST', body: { email: 'admin', password: 'admin123' } })).body.token;
  const vs = (await api('/vendors')).body;
  ok(vs.some((v) => v.id === 'VEXT2') && vs.some((v) => v.id === 'VEXT'), 'restart reloads the data from SharePoint');

  // auto-send dispatch mail through Graph
  const items = (await api('/items')).body;
  const sites = (await api('/sites')).body;
  const it = items.find((i) => i.active !== false && i.unitPrice > 0);
  const site = sites.find((s) => s.active !== false && s.contracts?.length);
  await api('/settings', { method: 'PUT', body: { mail: { types: { dispatch: { mode: 'auto' } } } } });
  await api('/movements', { method: 'POST', body: { type: 'Adjustment', date: today, status: 'Posted', reason: 'Opening stock', lines: [{ itemId: it.id, qty: 5, unitPrice: it.unitPrice }] } });
  const rq = await api('/requests', { method: 'POST', body: { date: today, siteId: site.id, requesterEmail: 'fm@contoso.com', lines: [{ itemId: it.id, qty: 2 }] } });
  const dc = await api('/movements', { method: 'POST', body: { type: 'Delivery', date: today, status: 'Dispatched', siteId: site.id, requestId: rq.body.id, lines: [{ itemId: it.id, qty: 2, unitPrice: it.unitPrice }] } });
  ok(dc.status === 200, 'DC created as Dispatched', dc.body);
  await sleep(1500);
  const sent = mock.sent.find((s) => s.message.subject.includes(dc.body.docNo));
  ok(sent && sent.from === 'stores@contoso.com' && sent.message.toRecipients.some((x) => x.emailAddress.address === 'fm@contoso.com'), 'dispatch mail sent by Graph from the shared mailbox to the requester', sent && sent.message.toRecipients);
  ok(sent && Buffer.from(sent.message.attachments[0].contentBytes, 'base64').subarray(0, 4).toString() === '%PDF', 'with the DC PDF attached');
  const ml = (await api('/mails?type=dispatch')).body.find((m) => m.ref?.id === dc.body.id);
  ok(ml?.status === 'Sent' && ml.method === 'Microsoft Graph', 'mail log shows Sent via Microsoft Graph', ml);
  await waitWrite();
  ok([...mock.files.keys()].some((k) => k === `Documents/DC-${dc.body.docNo}.pdf`), 'a PDF copy of the DC is saved in Documents');
  ok([...mock.files.keys()].some((k) => /^Backups\/db-\d{4}-\d{2}-\d{2}\.json$/.test(k)), 'daily backup written to Backups');
} finally {
  if (child) await stopServer();
}

// ---------------- part 2: Static Web Apps Functions adapter ----------------
console.log('\nPart 2: Static Web Apps Functions adapter (serverless)');
const mock2 = await startMockGraph();
Object.assign(process.env, spEnv, { GRAPH_BASE: mock2.base, AUTH_MODE: 'swa', BOOTSTRAP_ADMIN_EMAILS: 'boss@contoso.com', JOB_KEY: 'swa-job-key-0123456789' });
const { handleRequest } = await import('../server/functions-adapter.js');
const principal = (email) => Buffer.from(JSON.stringify({ identityProvider: 'aad', userId: 'x', userDetails: email, userRoles: ['anonymous', 'authenticated'] })).toString('base64');
const call = async (method, p, { email, body, headers = {} } = {}) => {
  const r = await handleRequest({ method, path: '/api' + p, headers: { 'content-type': 'application/json', ...(email ? { 'x-ms-client-principal': principal(email) } : {}), ...headers }, body: body ? Buffer.from(JSON.stringify(body)) : null });
  const text = r.body.toString();
  let j = null;
  try { j = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, body: j, raw: r.body, headers: r.headers };
};
const boss = 'boss@contoso.com';
ok((await call('GET', '/auth/me')).status === 401, 'no SWA principal -> 401');
const denied = await call('GET', '/auth/me', { email: 'stranger@contoso.com' });
ok(denied.status === 403 && denied.body.code === 'ACCESS_DENIED', 'unknown e-mail -> access denied', denied.body);
const me = await call('GET', '/auth/me', { email: boss });
ok(me.status === 200 && me.body.role === 'Admin' && me.body.authMode === 'swa', 'bootstrap admin signs in through the SWA header', me.body);
ok(mock2.read(DATA)?.users.some((u) => u.email === boss), 'the new admin user is written at the end of that request');
const v1 = await call('POST', '/vendors', { email: boss, body: { name: 'Vendor From A', email: 'a@v.com' } });
ok(v1.status === 200 && mock2.read(DATA).vendors.some((v) => v.name === 'Vendor From A'), 'each changing request is written before it answers');

// another instance writes between our read and our write
mock2.hooks.beforePut = ({ files, put }) => {
  const db = JSON.parse(files.get(DATA).body.toString());
  db.vendors.push({ id: 'V-OTHER', name: 'Vendor From Instance B', email: '', active: true });
  db.meta.counters.V = (db.meta.counters.V || 0) + 1; // B used the next counter value too
  put(DATA, JSON.stringify(db));
};
const v2 = await call('POST', '/vendors', { email: boss, body: { name: 'Vendor From A2' } });
const after = mock2.read(DATA);
ok(v2.status === 200 && after.vendors.some((v) => v.name === 'Vendor From A2') && after.vendors.some((v) => v.id === 'V-OTHER'), 'ETag conflict: reloaded, ran again, both instances\' changes kept');
ok(new Set(after.vendors.map((v) => v.id)).size === after.vendors.length, 'ids stay unique across instances (counter re-read after the reload)');

// auto mail is sent once even when the request had to run twice
await call('PUT', '/settings', { email: boss, body: { mail: { types: { storeRequest: { mode: 'auto' } } }, storekeeperEmails: ['stores@contoso.com'] } });
const sites2 = (await call('GET', '/sites', { email: boss })).body;
const items2 = (await call('GET', '/items', { email: boss })).body;
const s2 = sites2.find((s) => s.active !== false);
mock2.hooks.beforePut = ({ files, put }) => {
  const db = JSON.parse(files.get(DATA).body.toString());
  db.audit.unshift({ at: new Date().toISOString(), user: 'B', action: 'touch', entity: 'x', entityId: '-', detail: '' });
  put(DATA, JSON.stringify(db));
};
const before = mock2.sent.length;
const rq2 = await call('POST', '/requests', { email: boss, body: { date: today, siteId: s2.id, lines: [{ itemId: items2[0].id, qty: 1 }] } });
ok(rq2.status === 200 && rq2.body.status === 'Pending', 'request created after a conflict retry');
const storeMails = mock2.sent.slice(before).filter((m) => m.message.subject.includes(rq2.body.docNo));
ok(storeMails.length === 1, `store request mail sent exactly once (sent ${storeMails.length})`);
const logged = mock2.read(DATA).mails.find((m) => m.type === 'storeRequest' && m.ref?.id === rq2.body.id);
ok(logged?.status === 'Sent', 'and recorded as Sent in the saved data', logged?.status);
ok(mock2.read(DATA).requests.filter((r) => r.docNo === rq2.body.docNo).length === 1, 'the retried request exists once');

// the scheduled job endpoint
ok((await call('POST', '/jobs/daily')).status === 401, 'job endpoint refuses a missing key');
const job = await call('POST', '/jobs/daily?force=1', { headers: { 'x-job-key': 'swa-job-key-0123456789' } });
ok(job.status === 200 && job.body.rol && mock2.read(DATA).meta.rolCheck?.date === today, 'GitHub schedule call runs the ROL check and saves it', job.body);
const pdf = await call('GET', `/import/template/stock`, { email: boss });
ok(pdf.status === 200 && pdf.raw.subarray(0, 2).toString() === 'PK', 'binary responses (xlsx) pass through the adapter');

await mock.close();
await mock2.close();
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) console.log('\nServer log (last 2500 chars):\n' + childLog.slice(-2500));
process.exit(fail ? 1 : 0);
