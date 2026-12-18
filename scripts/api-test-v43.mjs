// v4.3.0 checks, run from api-test.mjs (same server, same data copy):
//  - Contracts master: list, create (budget = HC x rate), site projection, code unique, deactivate, read-only roles
//  - Segment / Business unit / Region: customer value inherited by its sites, site override, options, org filters
//  - Employees import from the Employees page (employees.import): template, preview, skip / update duplicates, undo
//  - imports per kind: HR Recruiter may import employees but not customers / contracts / user-site mapping
//  - user access scope: by region, summary count, empty-scope warning, "preview as this user" is read-only
//  - no stock field leaks to Help Desk / HR from the new endpoints
import ExcelJS from 'exceljs';

const STOCK_KEYS = ['onHand', 'available', 'onOrder', 'committed', 'reorderLevel', 'reorderQty', 'stockValue', 'suggestedOrder'];
const leaks = (x) => JSON.stringify(x || '').match(new RegExp(`"(${STOCK_KEYS.join('|')})":`, 'g')) || [];

export async function run(ctx) {
  const siteById = async (id) => ((await ctx.api('/sites')).body || []).find((s) => s.id === id) || {};
  const { api, call, login, ok, today, site, tStore, tHd, tReq, BASE } = ctx;
  const SUP = 'Shift Incharge / Supervisor', HR = 'HR Recruiter';

  console.log('\nv4.3.0: contracts master');
  const list = (await api('/contracts')).body || [];
  ok(Array.isArray(list) && list.length > 0 && list.every((c) => c.id && c.code && Array.isArray(c.siteIds) && c.ratePerHead > 0), 'contracts list with code, sites and rate per head', list.length);
  const mine = list.find((c) => c.siteIds.includes(site.id));
  ok(mine && mine.customerName !== undefined && mine.sites?.[0]?.name, 'a contract shows its customer and sites', mine && { c: mine.customerName, s: mine.siteNames });
  const sites = (await api('/sites')).body;
  const other = sites.find((s) => s.active !== false && s.id !== site.id && s.customerCode === site.customerCode) || sites.find((s) => s.active !== false && s.id !== site.id);
  const code = `T43-${Date.now() % 100000}`;
  const created = await api('/contracts', { method: 'POST', body: { code, name: 'v4.3 test contract', siteIds: [site.id, other.id], approvedPoHeadcount: 30, ratePerHead: 300, poNumber: 'PO-T43', startDate: '2026-04-01', endDate: '2027-03-31', status: 'Active', allocation: { [site.id]: { hc: 20 }, [other.id]: { hc: 10 } } } });
  ok(created.status === 200 && created.body.budget === 9000 && created.body.siteIds.length === 2, 'create: budget = 30 x 300 = 9,000 over two sites', created.body);
  const dup = await api('/contracts', { method: 'POST', body: { code: code.toLowerCase(), siteIds: [site.id] } });
  ok(dup.status === 400, 'contract code must be unique (case ignored)', dup.body);
  ok((await api('/contracts', { method: 'POST', body: { code: code + 'X', siteIds: [] } })).status === 400, 'a contract needs at least one site');
  const s1 = (await siteById(site.id));
  const proj = (s1.contracts || []).find((c) => c.code === code);
  ok(proj && proj.approvedPoHeadcount === 20 && proj.ratePerHead === 300 && proj.monthlyBudget === 6000, 'site shows its share: 20 x 300 = 6,000', proj);
  const upd = await api(`/contracts/${created.body.id}`, { method: 'PUT', body: { ratePerHead: 250 } });
  ok(upd.status === 200 && upd.body.budget === 7500, 'rate change recalculates the budget (30 x 250)', upd.body?.budget);
  ok((await call(tHd, '/contracts', { method: 'POST', body: { code: 'NOPE', siteIds: [site.id] } })).status === 403, 'Help Desk cannot create contracts');
  const hdList = await call(tHd, '/contracts');
  ok(hdList.status === 200 && leaks(hdList.body).length === 0, 'Help Desk reads contracts, no stock fields', leaks(hdList.body));
  const reqList = (await call(tReq, '/contracts')).body;
  ok(reqList === undefined || !Array.isArray(reqList) || reqList.every((c) => c.siteIds.some((id) => id === site.id)), 'supervisor sees only contracts of own sites (or none)');
  const off = await api(`/contracts/${created.body.id}?mode=deactivate`, { method: 'DELETE' });
  ok(off.status === 200 && off.body.deactivated, 'deactivate a contract');
  const s2 = (await siteById(site.id));
  ok((s2.contracts || []).find((c) => c.code === code)?.active === false, 'the site shows it inactive (budget no longer counted)');

  console.log('\nv4.3.0: Segment / Business unit / Region');
  const cust = (await api('/customers')).body.find((c) => c.code === site.customerCode);
  ok(cust && cust.segment !== undefined, 'customers carry segment, business unit and region', cust && Object.keys(cust));
  const put = await api(`/customers/${cust.id}`, { method: 'PUT', body: { segment: 'Residential', businessUnit: 'RESCOM', region: 'TN' } });
  ok(put.status === 200, 'set Segment / BU / Region on the customer', put.body);
  let sx = (await siteById(site.id));
  ok(sx.effSegment === 'Residential' && sx.effRegion === 'TN' && sx.classInherited?.segment !== false, 'the site inherits them', { seg: sx.effSegment, reg: sx.effRegion, inh: sx.classInherited });
  await api(`/sites/${site.id}`, { method: 'PUT', body: { region: 'KA' } });
  sx = (await siteById(site.id));
  ok(sx.effRegion === 'KA' && sx.effSegment === 'Residential', 'a site override wins for that field only', { reg: sx.effRegion, seg: sx.effSegment });
  const opts = (await api('/org/options')).body;
  ok(opts.segment?.includes('Residential') && opts.region?.includes('KA') && typeof opts.gaps?.sites === 'number', 'filter options come from master values, with gap counts', opts);
  const bAll = (await api('/budgets')).body;
  const bSeg = (await api('/budgets?seg=Residential')).body;
  const rowsOf = (b) => b?.sites || b?.rows || [];
  ok(rowsOf(bSeg).length > 0 && rowsOf(bSeg).length <= rowsOf(bAll).length && rowsOf(bSeg).every((r) => !r.siteId || r.siteId === site.id || sites.some((s) => s.id === r.siteId)), 'budgets filtered by segment', { all: rowsOf(bAll).length, seg: rowsOf(bSeg).length });
  const rqSeg = (await api('/requests?region=KA')).body || [];
  ok(rqSeg.every((r) => r.siteId === site.id), 'requests filtered by region (site override)', rqSeg.map((r) => r.siteId).slice(0, 5));
  const dcNone = (await api('/movements?type=Delivery&region=__none')).body || [];
  ok(dcNone.every((m) => m.siteId !== site.id), '"Not set" filter excludes classified sites');
  ok((await api('/org/classify/suggest')).status === 200, 'Segment / BU / Region helper: suggestions answer');
  ok((await call(tHd, '/org/classify/apply', { method: 'POST', body: {} })).status === 403, 'Help Desk cannot apply the helper');

  console.log('\nv4.3.0: employees import (Employees page)');
  await api('/users', { method: 'POST', body: { name: 'Hari HR', email: 'hr.v43@example.com', role: HR, password: 'secret123', siteIds: [site.id] } });
  const tHr = await login('hr.v43@example.com', 'secret123');
  ok(!!tHr, 'HR Recruiter signs in');
  const me = (await call(tHr, '/auth/me')).body;
  ok(me?.perms?.includes('employees.import') || me?.user?.perms?.includes('employees.import'), 'HR Recruiter has employees.import', me?.perms || me?.user?.perms);
  const tpl = await call(tHr, '/import/template/employees');
  ok(tpl.status === 200 && tpl.type.includes('spreadsheet'), 'HR downloads the employees template');
  ok((await call(tHr, '/import/template/customers')).status === 403 && (await call(tHr, '/import/template/usersites')).status === 403, 'HR cannot use the customers or user-site templates');
  ok((await call(tHd, '/import/template/employees')).status === 403, 'Help Desk cannot import employees');
  const sheet = async (rows) => {
    const w = new ExcelJS.Workbook();
    await w.xlsx.load(tpl.body);
    rows.forEach((v, i) => (w.getWorksheet('Data').getRow(i + 2).values = v));
    return Buffer.from(await w.xlsx.writeBuffer()).toString('base64');
  };
  const e1 = `E43${Date.now() % 100000}`;
  const typo = site.name.slice(0, -1) + (site.name.slice(-1) === 'x' ? 'y' : 'x');
  let file = await sheet([[e1, 'Anu Test', site.name, 'Housekeeper'], [e1 + 'B', 'Bala Test', typo, 'Supervisor'], [e1 + 'C', 'Out Of Scope', other.name, '']]);
  let pv = (await call(tHr, '/import/employees/preview', { method: 'POST', body: { file, fileName: 'joiners.xlsx' } })).body;
  const un = pv.unmatched?.find((u) => u.row === 3);
  ok(!pv.ok && un && un.suggestions?.[0]?.id === site.id, 'fuzzy site match: a typo suggests the right site', un);
  ok(other.id === site.id || pv.errors?.some((e) => e.row === 4 && /not one of your sites/.test(e.message)) || pv.unmatched?.some((u) => u.row === 4), 'a site outside HR\'s scope is refused (row 4)', pv.errors);
  file = await sheet([[e1, 'Anu Test', site.name, 'Housekeeper'], [e1 + 'B', 'Bala Test', typo, 'Supervisor']]);
  pv = (await call(tHr, '/import/employees/preview', { method: 'POST', body: { file, fileName: 'joiners.xlsx', mappings: { [un.key]: site.id } } })).body;
  ok(pv.ok && pv.token && pv.summary.new === 2, 'preview ready: 2 new employees', pv.summary || pv.errors);
  const b1 = (await call(tHr, '/import/commit', { method: 'POST', body: { token: pv.token } })).body;
  ok(b1?.id && b1.kind === 'employees', 'one import batch', b1);
  const emps = (await call(tHr, '/employees')).body || [];
  ok(emps.some((e) => e.employeeId === e1) && emps.some((e) => e.employeeId === e1 + 'B'), 'employees created');
  file = await sheet([[e1, 'Anu Renamed', site.name, 'Housekeeper']]);
  pv = (await call(tHr, '/import/employees/preview', { method: 'POST', body: { file, fileName: 'again.xlsx', options: { duplicates: 'skip' } } })).body;
  ok(pv.ok && pv.summary.skipped === 1 && pv.summary.new === 0, 'duplicate Emp ID skipped when "skip" is chosen', pv.summary);
  pv = (await call(tHr, '/import/employees/preview', { method: 'POST', body: { file, fileName: 'again.xlsx', options: { duplicates: 'update' } } })).body;
  ok(pv.ok && pv.summary.updated === 1, 'duplicate Emp ID updated when "update" is chosen', pv.summary);
  const b2 = (await call(tHr, '/import/commit', { method: 'POST', body: { token: pv.token } })).body;
  ok(((await call(tHr, '/employees')).body || []).find((e) => e.employeeId === e1)?.name === 'Anu Renamed', 'employee updated by Emp ID');
  const hrBatches = (await call(tHr, '/import/batches?kind=employees')).body || [];
  ok(hrBatches.length === 2 && hrBatches.every((b) => b.kind === 'employees'), 'HR sees own employee batches only', hrBatches.map((b) => b.kind));
  ok((await call(tHr, `/import/batches/${b2.id}/undo`, { method: 'POST' })).status === 200, 'HR undoes the update');
  ok(((await call(tHr, '/employees')).body || []).find((e) => e.employeeId === e1)?.name === 'Anu Test', 'name back to before');
  ok((await call(tHr, `/import/batches/${b1.id}/undo`, { method: 'POST' })).status === 200, 'HR undoes the first import');
  ok(!((await call(tHr, '/employees')).body || []).some((e) => e.employeeId === e1), 'imported employees removed');

  console.log('\nv4.3.0: contracts and customers import (Masters)');
  const ctpl = await api('/import/template/contracts');
  const cw = new ExcelJS.Workbook();
  await cw.xlsx.load(ctpl.body);
  const hdr = cw.getWorksheet('Data').getRow(1).values.filter(Boolean);
  ok(['Contract code', 'Sites', 'Approved PO headcount', 'Rate per head', 'PO number', 'Status'].every((h) => hdr.includes(h)), 'contracts template columns', hdr);
  const c2 = `T43I-${Date.now() % 100000}`;
  cw.getWorksheet('Data').getRow(2).values = [c2, 'Imported contract', '', site.name, '', '2026-04-01', '2027-03-31', 12, '', 'PO-I', '', 'Active'];
  const cfile = Buffer.from(await cw.xlsx.writeBuffer()).toString('base64');
  const cpv = (await api('/import/contracts/preview', { method: 'POST', body: { file: cfile, fileName: 'contracts.xlsx' } })).body;
  ok(cpv.ok && cpv.token, 'contracts preview ready', cpv.errors || cpv.unmatched);
  const cb = (await api('/import/commit', { method: 'POST', body: { token: cpv.token } })).body;
  const imported = ((await api('/contracts')).body || []).find((c) => c.code === c2);
  ok(imported && imported.budget === 12 * imported.ratePerHead, 'imported contract: budget = 12 x default rate', imported);
  await api(`/import/batches/${cb.id}/undo`, { method: 'POST' });
  ok(!((await api('/contracts')).body || []).some((c) => c.code === c2) && !((await siteById(site.id)).contracts || []).some((c) => c.code === c2), 'undo removes the contract from the master and the site');
  const custTpl = await api('/import/template/customers');
  const kw = new ExcelJS.Workbook();
  await kw.xlsx.load(custTpl.body);
  ok(['Segment', 'Business unit', 'Region'].every((h) => kw.getWorksheet('Data').getRow(1).values.includes(h)), 'customers template has Segment / Business unit / Region');

  console.log('\nv4.3.0: user access scope');
  const uR = (await api('/users', { method: 'POST', body: { name: 'Region Sup', email: 'region.v43@example.com', role: SUP, password: 'secret123', regions: ['KA'] } })).body;
  ok(uR.regions?.[0] === 'KA', 'a supervisor scoped by Region KA', uR);
  const users = (await api('/users')).body;
  const ur = users.find((u) => u.id === uR.id);
  ok(ur && ur.scopeSites >= 1 && ur.scopeAll === false, 'users list shows how many sites the scope covers', ur && { n: ur.scopeSites });
  const scope = (await api(`/users/${uR.id}/scope`)).body;
  ok(scope.sites?.some((s) => s.id === site.id && s.via?.length), 'scope lists the site and why', scope.sites?.slice(0, 2));
  const tR = await login('region.v43@example.com', 'secret123');
  const rq = (await call(tR, '/requests')).body || [];
  ok(rq.every((r) => r.siteId === site.id || scope.sites.some((s) => s.id === r.siteId)), 'region user sees only requests of KA sites');
  const empty = (await api('/users', { method: 'POST', body: { name: 'Empty Sup', email: 'empty.v43@example.com', role: SUP, password: 'secret123' } })).body;
  const ue = (await api('/users')).body.find((u) => u.id === empty.id);
  ok(ue && ue.scopeSites === 0 && ue.scopeAll === false, '"No sites assigned" is visible on the users list', ue && { n: ue.scopeSites });
  const sp = (await api('/users/scope-preview', { method: 'POST', body: { role: SUP, customerCodes: [cust.code] } })).body;
  ok(sp.count >= 1 && sp.sites.every((s) => s.via.length), 'scope preview before saving', sp.count);
  ok((await call(tR, '/users/scope-preview', { method: 'POST', body: {} })).status === 403, 'only an admin previews scopes');
  // preview as this user: admin sees the user's data, read-only
  const r1 = await fetch(BASE + '/api/requests', { headers: { Authorization: `Bearer ${ctx.adminToken}`, 'X-View-As-User': uR.id } });
  const asUser = await r1.json();
  ok(r1.status === 200 && Array.isArray(asUser) && asUser.length === rq.length, 'preview as this user shows exactly the user\'s requests', { preview: asUser.length, user: rq.length });
  const meAs = await (await fetch(BASE + '/api/auth/me', { headers: { Authorization: `Bearer ${ctx.adminToken}`, 'X-View-As-User': uR.id } })).json();
  ok(meAs?.viewAsUser?.id === uR.id || meAs?.user?.viewAsUser?.id === uR.id, 'auth/me reports the previewed user', meAs?.viewAsUser || meAs?.user?.viewAsUser);
  const w = await fetch(BASE + '/api/requests', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ctx.adminToken}`, 'X-View-As-User': uR.id }, body: JSON.stringify({ siteId: site.id, lines: [] }) });
  ok(w.status === 403, 'preview as a user is read-only', w.status);
  const um = await api('/import/template/usersites');
  ok(um.status === 200, 'admin downloads the user-site mapping template');
  ok((await call(tStore, '/import/template/usersites')).status === 403, 'Store Manager cannot import user-site mapping');

  console.log('\nv4.3.0: no stock fields leak to roles without stock.view');
  for (const [t, who] of [[tHd, 'Help Desk'], [tHr, 'HR Recruiter']]) {
    const found = [];
    for (const p of ['/contracts', '/org/options', '/sites', '/customers', '/requests?seg=Residential', '/auth/me']) {
      const r = await call(t, p);
      if (r.status === 200) found.push(...leaks(r.body).map((k) => `${p} ${k}`));
    }
    ok(found.length === 0, `${who}: no stock fields in contracts, org options, sites, customers, requests`, found.slice(0, 5));
  }
  // leave the data as it was for later checks
  await api(`/sites/${site.id}`, { method: 'PUT', body: { region: '' } });
}
