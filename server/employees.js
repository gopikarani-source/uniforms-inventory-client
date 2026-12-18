// Employees: uniform entitlement (Settings > Entitlements: per category, N pieces every M months) and issue history.
//   due on   = last issue in that category + cycle months (never issued: the joining date, else today)
//   state    = overdue (due date passed), soon (within 30 days), ok
import { localDate, addDays, daysBetween } from './dates.js';
import { DELIVERY_OUT } from './stock.js';

const addMonthsDate = (ymd, n) => {
  const [y, m, d] = ymd.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, d));
  return t.toISOString().slice(0, 10);
};

/** issues per employee per category: Map(employeeId -> Map(category -> [{date, qty, docNo}])) */
export function issuesByEmployee(db) {
  const items = new Map(db.items.map((i) => [i.id, i]));
  const out = new Map();
  for (const m of db.movements) {
    if (m.type !== 'Delivery' || !DELIVERY_OUT.includes(m.status)) continue;
    for (const l of m.lines) {
      if (!l.employeeId) continue;
      const cat = items.get(l.itemId)?.category || 'Other';
      const e = out.get(l.employeeId) || new Map();
      const list = e.get(cat) || [];
      list.push({ date: m.date, qty: Number(l.qty) || 0, docNo: m.docNo, movementId: m.id });
      e.set(cat, list);
      out.set(l.employeeId, e);
    }
  }
  return out;
}

export function entitlementOf(db, emp, issues = issuesByEmployee(db)) {
  const today = localDate();
  const mine = issues.get(emp.id) || new Map();
  return (db.settings.entitlements || []).map((ent) => {
    const list = (mine.get(ent.category) || []).sort((a, b) => a.date.localeCompare(b.date));
    const windowStart = addMonthsDate(today, -ent.months);
    const inCycle = list.filter((x) => x.date > windowStart).reduce((a, x) => a + x.qty, 0);
    const lastIssue = list.length ? list[list.length - 1].date : null;
    const dueOn = lastIssue ? addMonthsDate(lastIssue, ent.months) : emp.joiningDate || today;
    const days = daysBetween(today, dueOn);
    const state = emp.status === 'Exited' ? 'n/a' : days < 0 || (!lastIssue && days <= 0) ? 'overdue' : days <= 30 ? 'soon' : 'ok';
    return { category: ent.category, entitled: ent.qty, months: ent.months, issuedInCycle: inCycle, balance: Math.max(0, ent.qty - inCycle), lastIssue, dueOn, daysToDue: days, state };
  });
}

/** employees with their entitlement summary (for lists, reminders and the HR home) */
export function employeesWithEntitlement(db, list = db.employees) {
  const issues = issuesByEmployee(db);
  return list.map((e) => {
    const ent = entitlementOf(db, e, issues);
    const due = ent.filter((x) => x.state === 'overdue' || x.state === 'soon');
    return { ...e, entitlement: ent, dueCount: due.length, overdueCount: ent.filter((x) => x.state === 'overdue').length, nextDue: ent.map((x) => x.dueOn).filter(Boolean).sort()[0] || null };
  });
}

export const joiningSoon = (e, days = 7) => e.status === 'Joining' && e.joiningDate && e.joiningDate <= addDays(localDate(), days);
