// Reminders: the notification bell, the Reminders page and the daily digest mail.
// generate() looks at the data and keeps db.reminders in step: one record per open condition (keyed, so it is never
// duplicated), closed automatically when the condition goes away. Each reminder names the permissions that may see
// it and, where it belongs to a site, the site (so a supervisor only sees their own sites). A user can snooze or
// dismiss a reminder for themselves. The 08:00 IST daily job also mails each user a digest of their open reminders,
// at most once per user per day.
import { localDate, localMonth, addDays, fmtDate } from './dates.js';
import { withFulfilment } from './requests.js';
import { requestLifecycle, movementLifecycle, slaOf, awaitingAck } from './lifecycle.js';
import { reorderList } from './rol.js';
import { budgets } from './analytics.js';
import { inventoryBudget } from './invbudget.js';
import { employeesWithEntitlement } from './employees.js';
import { permsOf, siteScope, can } from './perms.js';

const SEV_ORDER = { high: 0, medium: 1, low: 2 };

/** every open condition right now: [{ key, type, severity, title, detail, link, siteId, perms[], refKind, refId, docNo }] */
export function conditions(db) {
  const out = [];
  const sla = slaOf(db);
  const today = localDate();
  const siteName = new Map(db.sites.map((s) => [s.id, s.name]));
  const add = (r) => out.push(r);

  for (const r0 of db.requests) {
    if (r0.cancelled) continue;
    const f = withFulfilment(db, r0);
    const lc = requestLifecycle(db, f);
    const where = siteName.get(f.siteId) || '';
    const base = { refKind: 'request', refId: f.id, docNo: f.docNo, siteId: f.siteId, link: `/requests/${f.id}` };
    if (lc.stage === 'Awaiting approval' && lc.sla?.state === 'breach')
      add({ ...base, key: `approval:${f.id}`, type: 'Approval pending', severity: 'high', perms: ['requests.approve'], title: `${f.docNo} waiting for approval`, detail: `${where}. Raised ${fmtDate(f.date)}, over ${sla.approvalHours} h.` });
    if ((lc.stage === 'Raised' || lc.stage === 'Approved') && lc.sla?.state === 'breach')
      add({ ...base, key: `accept:${f.id}`, type: 'Not accepted', severity: 'medium', perms: ['requests.process'], title: `${f.docNo} not yet accepted by the stores`, detail: `${where}. Over the ${sla.acceptHours} h target.` });
    if (['Accepted', 'DC created', 'Partly issued'].includes(lc.stage) && lc.sla?.state === 'breach')
      add({ ...base, key: `dispatch:${f.id}`, type: 'Not dispatched', severity: 'high', perms: ['deliveries.create'], title: `${f.docNo} not dispatched within ${sla.dispatchDays} days`, detail: `${where}. ${f.remainingQty} pcs still to issue.` });
    if (f.kind === 'New joiner' && f.joiningDate && !['Dispatched', 'Delivered', 'Closed'].includes(lc.stage) && f.joiningDate <= addDays(today, sla.joinerLeadDays))
      add({ ...base, key: `joiner:${f.id}`, type: 'New joiner', severity: f.joiningDate <= today ? 'high' : 'medium', perms: ['requests.process', 'employees.edit'], title: `New-joiner kit ${f.docNo} due by ${fmtDate(f.joiningDate)}`, detail: `${where}. Joining ${fmtDate(f.joiningDate)}, stage: ${lc.stage}.` });
  }
  for (const m of db.movements) {
    if (m.status === 'Cancelled') continue;
    const lc = m.type === 'Delivery' || m.type === 'Return' || m.type === 'Purchase' ? movementLifecycle(db, m) : null;
    if (!lc?.sla || lc.sla.state !== 'breach') continue;
    const base = { refKind: 'movement', refId: m.id, docNo: m.docNo, siteId: m.siteId || null, link: `/movement/${m.id}` };
    const where = siteName.get(m.siteId) || '';
    if (m.type === 'Delivery' && m.status === 'Pending' && !m.requestId)
      add({ ...base, key: `dcdispatch:${m.id}`, type: 'Not dispatched', severity: 'medium', perms: ['deliveries.create'], title: `DC ${m.docNo} not dispatched`, detail: `${where}. Created ${fmtDate(m.date)}.` });
    if (awaitingAck(db, m))
      add({ ...base, key: `ack:${m.id}`, type: 'Awaiting acknowledgement', severity: 'medium', perms: ['deliveries.acknowledge', 'deliveries.create'], title: `DC ${m.docNo} not acknowledged by the site`, detail: `${where}. Dispatched ${fmtDate(m.date)}, over ${sla.ackDays} days.` });
    if (m.type === 'Return' && m.status === 'Pending')
      add({ ...base, key: `return:${m.id}`, type: 'Return pending', severity: 'medium', perms: ['returns.receive'], title: `Return ${m.docNo} not received in stores`, detail: `${where}. Raised ${fmtDate(m.date)}.` });
    if (m.type === 'Purchase')
      add({ ...base, key: `po:${m.id}`, type: 'PO overdue', severity: 'high', perms: ['purchases.create', 'purchases.receive'], title: `PO ${m.docNo} not received by ${fmtDate(m.expectedDate)}`, detail: `${db.vendors.find((v) => v.id === m.vendorId)?.name || ''}. Status ${m.status}.` });
  }
  // reorder level (one summary reminder)
  const rol = reorderList(db);
  if (rol.summary.count > 0)
    add({ key: `rol:${today}`, type: 'Reorder level', severity: rol.summary.stockouts ? 'high' : 'medium', perms: ['reorder.view'], needStock: true, refKind: 'reorder', refId: today, docNo: '', siteId: null, link: '/reorder', title: `${rol.summary.count} SKUs at reorder level`, detail: `${rol.summary.stockouts} out of stock, no open PO. Create POs from the Reorder page.` });
  // budgets: sites near / over this month; inventory budget
  try {
    const month = localMonth();
    const b = budgets(db, { from: month, to: month, groupBy: 'site' });
    const warn = Number(sla.budgetWarnPct) || 90;
    const over = b.rows.filter((r) => r.periodBudget > 0 && r.pct !== null && r.pct > 100);
    const near = b.rows.filter((r) => r.periodBudget > 0 && r.pct !== null && r.pct >= warn && r.pct <= 100);
    if (over.length || near.length)
      add({ key: `budget:${month}`, type: 'Budget', severity: over.length ? 'high' : 'low', perms: ['budgets.view'], refKind: 'budget', refId: month, docNo: '', siteId: null, link: '/budgets?health=Over', title: `${over.length} sites over budget, ${near.length} near (${warn}%+) this month`, detail: over.slice(0, 5).map((r) => `${r.label} ${Math.round(r.pct)}%`).join(', ') });
    const ib = inventoryBudget(db);
    if (ib.status === 'Out of Budget')
      add({ key: `invbudget:${month}`, type: 'Budget', severity: 'medium', perms: ['budgets.view', 'dashboard.view'], needStock: true, refKind: 'budget', refId: 'inventory', docNo: '', siteId: null, link: '/', title: `Inventory budget out of budget (${Math.round(ib.utilisation)}%)`, detail: `Stock value is above the ${ib.capSource} cap.` });
  } catch { /* budgets need masters; skip on a bare database */ }
  // employees: entitlement due, grouped by site
  const bySite = new Map();
  for (const e of employeesWithEntitlement(db, db.employees.filter((x) => x.active !== false && x.status !== 'Exited'))) {
    if (!e.overdueCount) continue;
    const g = bySite.get(e.siteId) || [];
    g.push(e);
    bySite.set(e.siteId, g);
  }
  for (const [siteId, list] of bySite)
    add({ key: `entitlement:${siteId}`, type: 'Entitlement due', severity: 'low', perms: ['employees.view', 'employees.edit'], refKind: 'site', refId: siteId, docNo: '', siteId, link: `/employees?site=${siteId}&due=1`, title: `${list.length} employee${list.length > 1 ? 's' : ''} due uniform replacement`, detail: `${siteName.get(siteId) || ''}: ${list.slice(0, 4).map((e) => e.name).join(', ')}${list.length > 4 ? ' ...' : ''}` });
  return out;
}

/** bring db.reminders in step with the data; returns { opened, closed } */
export function generate(db) {
  db.reminders ||= [];
  const now = new Date().toISOString();
  const open = new Map(conditions(db).map((c) => [c.key, c]));
  let opened = 0, closed = 0;
  const byKey = new Map(db.reminders.filter((r) => !r.resolvedAt).map((r) => [r.key, r]));
  for (const [key, c] of open) {
    const cur = byKey.get(key);
    if (cur) Object.assign(cur, { ...c, updatedAt: now });
    else {
      db.reminders.unshift({ id: `RM${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, ...c, createdAt: now, updatedAt: now, resolvedAt: null, states: {} });
      opened++;
    }
  }
  for (const r of db.reminders) if (!r.resolvedAt && !open.has(r.key)) { r.resolvedAt = now; closed++; }
  // keep 60 days of closed reminders
  const cutoff = new Date(Date.now() - 60 * 864e5).toISOString();
  db.reminders = db.reminders.filter((r) => !r.resolvedAt || r.resolvedAt > cutoff);
  db.settings.reminders ||= {};
  db.settings.reminders.lastRun = now;
  return { opened, closed, open: open.size };
}

/** may this user see this reminder? */
export function visibleTo(db, user, r, viewAs) {
  const perms = permsOf(db, user, viewAs);
  if (!can(perms, ...(r.perms || []))) return false;
  // v4.1: reorder and inventory-budget reminders talk about stock: only for roles with stock.view
  if ((r.needStock || r.type === 'Reorder level' || r.refId === 'inventory') && !can(perms, 'stock.view')) return false;
  const sites = siteScope(db, user, viewAs);
  return !sites || !r.siteId || sites.has(r.siteId);
}

/** the user's reminders: { active, snoozed, dismissed, resolved } with state flags */
export function forUser(db, user, viewAs, { includeClosed = false } = {}) {
  const now = new Date().toISOString();
  const list = (db.reminders || []).filter((r) => (includeClosed || !r.resolvedAt) && visibleTo(db, user, r, viewAs)).map((r) => {
    const st = r.states?.[user.id] || {};
    const state = r.resolvedAt ? 'resolved' : st.dismissedAt ? 'dismissed' : st.snoozeUntil && st.snoozeUntil > now ? 'snoozed' : 'active';
    const { states, perms, ...rest } = r;
    return { ...rest, state, snoozeUntil: st.snoozeUntil || null, read: !!st.readAt };
  });
  return list.sort((a, b) => (SEV_ORDER[a.severity] ?? 3) - (SEV_ORDER[b.severity] ?? 3) || b.updatedAt.localeCompare(a.updatedAt));
}

export function setState(db, user, id, patch) {
  const r = (db.reminders || []).find((x) => x.id === id);
  if (!r) throw Object.assign(new Error('Reminder not found'), { status: 404 });
  if (!visibleTo(db, user, r)) throw Object.assign(new Error('Not your reminder'), { status: 403 });
  r.states ||= {};
  r.states[user.id] = { ...(r.states[user.id] || {}), ...patch };
  return r;
}

/** digest text for one user, or null when they have nothing open */
export function digestFor(db, user) {
  const list = forUser(db, user).filter((r) => r.state === 'active');
  if (!list.length) return null;
  const groups = new Map();
  for (const r of list) groups.set(r.type, [...(groups.get(r.type) || []), r]);
  const body = [...groups.entries()].map(([t, rs]) => `${t} (${rs.length}):\n${rs.slice(0, 15).map((r) => `  - ${r.title}${r.detail ? `. ${r.detail}` : ''}`).join('\n')}${rs.length > 15 ? `\n  ... and ${rs.length - 15} more` : ''}`).join('\n\n');
  return { count: list.length, high: list.filter((r) => r.severity === 'high').length, body };
}
