// Budgets & billing and the v2 dashboard.
//  v4.4.0: contract budget of a month = that month's approved headcount (contract headcount timeline, carried forward
//  when a month has no row) x that month's rate (rate table in Settings, or the contract's own rate); the baseline
//  estimate when there is no headcount. Site budget = sum of its contracts. Period budget = sum of the months.
//  Monthly budget shown = the budget of the last month of the period.
//  Actual = value of issued DCs (Dispatched/Delivered) in the period. Porter is shown separately; grand total = actual + porter.
import { addMonths, localMonth, monthEnd, monthLabel, monthRange } from './dates.js';
import { computeStock, issued, movementTotals, receiptsOf, PO_OPEN, lineAmount } from './stock.js';
import { budgetContext, siteContractMonth } from './budgetcalc.js';
import { siteClass } from './contracts.js';
import { withFulfilment, isOpen } from './requests.js';

export const UNASSIGNED = 'Unassigned';

export function budgetStatus(periodBudget, actual) {
  if (!periodBudget) return actual > 0 ? 'Over' : 'Within';
  const pct = (actual / periodBudget) * 100;
  return pct > 100 ? 'Over' : pct >= 85 ? 'Near' : 'Within';
}

export function normalisePeriod(db, q = {}) {
  let { from, to } = q;
  if (q.month) from = to = q.month;
  const now = localMonth();
  if (!to) to = now;
  // v4.4.0: the default period is the financial year so far (April to the current month)
  if (!from) from = `${Number(to.slice(5, 7)) >= 4 ? to.slice(0, 4) : Number(to.slice(0, 4)) - 1}-04`;
  if (from > to) [from, to] = [to, from];
  const months = monthRange(from, to);
  return { from, to, months, monthSpan: months.length, fromDate: `${from}-01`, toDate: monthEnd(to) };
}

function context(db) {
  const siteById = new Map(db.sites.map((s) => [s.id, s]));
  const items = new Map(db.items.map((i) => [i.id, i]));
  const perHead = Number(db.settings.budgetPerHead) || 250;
  const custByCode = new Map(db.customers.map((c) => [c.code, c]));
  const bctx = budgetContext(db, (id) => siteClass(db, siteById.get(id), custByCode));
  const contractOf = (site, code) => (site?.contracts || []).find((c) => c.code === code) || null;
  const omOf = (site, contract, m) => (m?.opManager || contract?.opManager || site?.opManager || UNASSIGNED);
  const dcRow = (m, category = '') => {
    const site = siteById.get(m.siteId);
    const contract = contractOf(site, m.contractCode);
    const catLines = category ? (m.lines || []).filter((l) => items.get(l.itemId)?.category === category) : (m.lines || []);
    const qty = catLines.reduce((a, l) => a + (Number(l.qty) || 0), 0);
    const amount = catLines.reduce((a, l) => a + lineAmount(l), 0); // same rule as movementTotals
    return {
      id: m.id, docNo: m.docNo, date: m.date, status: m.status, siteId: m.siteId, siteName: site?.name || 'Unknown',
      customerCode: site?.customerCode || m.customerCode || '', customerName: site?.customerName || '', contractCode: m.contractCode || '', contractName: contract?.name || '',
      opManager: omOf(site, contract, m), deliveryMode: m.deliveryMode || '', courierId: m.courierId || '', porterCost: category ? 0 : Number(m.porterCost) || 0,
      qty, amount, requesterName: m.requesterName || '', source: m.source || '',
      categories: [...new Set((m.lines || []).map((l) => items.get(l.itemId)?.category).filter(Boolean))],
    };
  };
  return { siteById, items, perHead, bctx, contractOf, omOf, dcRow };
}

function dcsInPeriod(db, ctx, p, filters = {}) {
  const { opManager = '', customerCode = '', siteId = '', category = '', siteIds = null } = filters;
  return db.movements
    .filter((m) => issued(m) && m.date >= p.fromDate && m.date <= p.toDate)
    .map((m) => ({ m, row: ctx.dcRow(m, category) }))
    .filter(({ row }) => (!siteIds || siteIds.has(row.siteId))
      && (!opManager || row.opManager === opManager)
      && (!customerCode || row.customerCode === customerCode)
      && (!siteId || row.siteId === siteId)
      && (!category || row.qty > 0 || row.categories.includes(category)));
}

// ---------------- budgets & billing ----------------
export function budgets(db, q = {}) {
  const p = normalisePeriod(db, q);
  const groupBy = ['contract', 'site', 'customer', 'opManager'].includes(q.groupBy) ? q.groupBy : 'site';
  const opManager = q.opManager || '';
  const customerCode = q.customerCode || '';
  const siteId = q.siteId || '';
  const category = q.category || '';
  const siteIds = q.siteIds || null;
  // v4.3.0: contract filter (codes, lower case)
  const contractCodes = q.contractCodes || null;
  const ctx = context(db);
  const split = category ? categorySplit(db).split : null;
  const budgetFactor = category ? (split[category] || 0) / 100 : 1;
  const groups = new Map();

  const keyOf = (site, contract, om) => {
    switch (groupBy) {
      case 'contract': return { key: `${site.id}|${contract?.code || ''}`, label: contract ? contract.name : `${site.name} (no contract)`, code: contract?.code || '', siteId: site.id, siteName: site.name, customerName: site.customerName || '', opManager: om };
      case 'customer': return { key: site.customerCode || '_none', label: site.customerName || 'No customer', code: site.customerCode || '', customerName: site.customerName || '' };
      case 'opManager': return { key: om, label: om };
      default: return { key: site.id, label: site.name, code: site.siteCode || '', siteId: site.id, siteName: site.name, customerName: site.customerName || '', opManager: site.opManager || UNASSIGNED };
    }
  };
  const ensure = (info) => {
    let g = groups.get(info.key);
    if (!g) {
      g = { ...info, contracts: 0, headcount: 0, monthlyBudget: 0, periodBudget: 0, byMonth: {}, carried: 0, dcs: 0, units: 0, actual: 0, porter: 0, dcList: [], _sites: new Set() };
      groups.set(info.key, g);
    }
    return g;
  };

  // seed every in-scope contract so monthly budget x months always equals the period budget, spend or not
  for (const site of db.sites) {
    if (site.active === false) continue;
    if (siteIds && !siteIds.has(site.id)) continue;
    if (customerCode && site.customerCode !== customerCode) continue;
    if (siteId && site.id !== siteId) continue;
    for (const c of site.contracts || []) {
      if (c.active === false) continue;
      if (contractCodes && !contractCodes.has(String(c.code).toLowerCase())) continue;
      const om = ctx.omOf(site, c, null);
      if (opManager && om !== opManager) continue;
      const g = ensure(keyOf(site, c, om));
      g.contracts += 1;
      let carried = false;
      for (const month of p.months) {
        const x = siteContractMonth(ctx.bctx, site, c, month);
        const mb = Math.round(x.budget * budgetFactor);
        g.byMonth[month] = (g.byMonth[month] || 0) + mb;
        g.periodBudget += mb;
        if (month === p.to) { g.monthlyBudget += mb; g.headcount += Number(x.hc) || 0; }
        if (x.basis === 'carried') carried = true;
      }
      if (carried) g.carried += 1;
      g._sites.add(site.id);
    }
  }
  for (const { m, row } of dcsInPeriod(db, ctx, p, { opManager, customerCode, siteId, category, siteIds })) {
    if (contractCodes && !contractCodes.has(String(m.contractCode || '').toLowerCase())) continue;
    const site = ctx.siteById.get(m.siteId) || { id: m.siteId, name: 'Unknown', contracts: [] };
    const contract = ctx.contractOf(site, m.contractCode);
    const g = ensure(keyOf(site, contract, row.opManager));
    g.dcs += 1;
    g.units += row.qty;
    g.actual += row.amount;
    g.porter += row.porterCost;
    g._sites.add(site.id);
    g.dcList.push(row);
  }
  const rows = [...groups.values()].map(({ _sites, ...g }) => {
    const pct = g.periodBudget ? (g.actual / g.periodBudget) * 100 : g.actual > 0 ? null : 0;
    return {
      ...g, sites: _sites.size, pct, status: budgetStatus(g.periodBudget, g.actual),
      monthlyAmortised: g.actual / 12, grandTotal: g.actual + g.porter, balance: g.periodBudget - g.actual,
      dcList: g.dcList.sort((a, b) => b.date.localeCompare(a.date)),
    };
  });
  rows.sort((a, b) => b.actual - a.actual || b.periodBudget - a.periodBudget || a.label.localeCompare(b.label));
  const totals = rows.reduce(
    (t, r) => ({ dcs: t.dcs + r.dcs, units: t.units + r.units, monthlyBudget: t.monthlyBudget + r.monthlyBudget, periodBudget: t.periodBudget + r.periodBudget, actual: t.actual + r.actual, porter: t.porter + r.porter, monthlyAmortised: t.monthlyAmortised + r.monthlyAmortised, grandTotal: t.grandTotal + r.grandTotal }),
    { dcs: 0, units: 0, monthlyBudget: 0, periodBudget: 0, actual: 0, porter: 0, monthlyAmortised: 0, grandTotal: 0 },
  );
  totals.byMonth = Object.fromEntries(p.months.map((m) => [m, rows.reduce((a, r) => a + (r.byMonth[m] || 0), 0)]));
  totals.headcount = rows.reduce((a, r) => a + (r.headcount || 0), 0);
  totals.carried = rows.reduce((a, r) => a + (r.carried || 0), 0);
  totals.pct = totals.periodBudget ? (totals.actual / totals.periodBudget) * 100 : 0;
  totals.status = budgetStatus(totals.periodBudget, totals.actual);
  const health = { Over: rows.filter((r) => r.status === 'Over').length, Near: rows.filter((r) => r.status === 'Near').length, Within: rows.filter((r) => r.status === 'Within').length };
  return { period: p, groupBy, opManager, rows, totals, health, perHead: ctx.perHead };
}

// ---------------- dashboard v2 ----------------
function regression(values) {
  const n = values.length;
  if (n < 2) return values.map((v) => v);
  const xs = values.map((_, i) => i);
  const mx = (n - 1) / 2;
  const my = values.reduce((a, b) => a + b, 0) / n;
  let num = 0, den = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i] - mx) * (values[i] - my);
    den += (xs[i] - mx) ** 2;
  }
  const slope = den ? num / den : 0;
  return xs.map((x) => Math.max(0, Math.round(my + slope * (x - mx))));
}

export function categorySplit(db) {
  const categories = [...new Set(db.items.map((i) => i.category))];
  const saved = db.settings.categorySplit;
  if (saved && typeof saved === 'object' && Object.keys(saved).length) {
    return { source: 'custom', split: Object.fromEntries(categories.map((c) => [c, Number(saved[c]) || 0])) };
  }
  // default: share of procurement value (ordered purchases) by category
  const items = new Map(db.items.map((i) => [i.id, i]));
  const val = Object.fromEntries(categories.map((c) => [c, 0]));
  for (const m of db.movements) {
    if (m.type !== 'Purchase' || m.status === 'Cancelled' || m.status === 'Draft') continue;
    for (const l of m.lines) {
      const it = items.get(l.itemId);
      if (it) val[it.category] += (Number(l.qty) || 0) * (Number(l.unitPrice) || 0);
    }
  }
  const total = Object.values(val).reduce((a, b) => a + b, 0);
  const split = {};
  for (const c of categories) split[c] = total ? +((val[c] / total) * 100).toFixed(1) : +(100 / categories.length).toFixed(1);
  return { source: total ? 'procurement' : 'equal', split };
}

export function dashboard(db, q = {}) {
  const p = normalisePeriod(db, q);
  const opManager = q.opManager || '';
  const customerCode = q.customerCode || '';
  const siteId = q.siteId || '';
  const category = q.category || '';
  const siteIds = q.siteIds || null;
  const ctx = context(db);
  const stock = computeStock(db);
  const sum = (arr, f) => arr.reduce((a, x) => a + f(x), 0);
  const dcs = dcsInPeriod(db, ctx, p, { opManager, customerCode, siteId, category, siteIds });
  const dcsNoCat = category ? dcsInPeriod(db, ctx, p, { opManager, customerCode, siteId, siteIds }) : dcs;
  const site = budgets(db, { from: p.from, to: p.to, groupBy: 'site', opManager, customerCode, siteId, category, siteIds });
  const siteAllCat = category ? budgets(db, { from: p.from, to: p.to, groupBy: 'site', opManager, customerCode, siteId, siteIds }) : site;
  const contract = budgets(db, { from: p.from, to: p.to, groupBy: 'contract', opManager, customerCode, siteId, category, siteIds });
  const monthlyBudget = site.totals.monthlyBudget;
  const budgetOfMonth = (m) => site.rows.reduce((a, r) => a + (r.byMonth?.[m] || 0), 0);

  // monthly composite: every month in range, zero-spend months included
  const byMonth = new Map(p.months.map((m) => [m, { month: m, label: monthLabel(m), budget: budgetOfMonth(m), actual: 0, porter: 0, dcs: 0, units: 0 }]));
  for (const { row } of dcs) {
    const b = byMonth.get(row.date.slice(0, 7));
    if (!b) continue;
    b.actual += row.amount;
    b.porter += row.porterCost;
    b.dcs += 1;
    b.units += row.qty;
  }
  const monthsArr = [...byMonth.values()];
  const trend = regression(monthsArr.map((m) => m.actual));
  monthsArr.forEach((m, i) => {
    m.spend = m.actual + m.porter;
    m.trend = trend[i];
    m.over = m.budget > 0 ? m.actual > m.budget : m.actual > 0;
    m.pct = m.budget ? (m.actual / m.budget) * 100 : null;
  });

  // categories
  const items = ctx.items;
  const categories = [...new Set(db.items.map((i) => i.category))];
  const catActual = Object.fromEntries(categories.map((c) => [c, { category: c, actual: 0, units: 0 }]));
  for (const { m } of dcsNoCat) for (const l of m.lines) {
    const it = items.get(l.itemId);
    if (!it) continue;
    catActual[it.category].actual += (Number(l.qty) || 0) * (Number(l.unitPrice) || 0);
    catActual[it.category].units += Number(l.qty) || 0;
  }
  const split = categorySplit(db);
  const categoryChart = categories.map((c) => ({ ...catActual[c], pct: split.split[c] || 0, budget: Math.round((siteAllCat.totals.periodBudget * (split.split[c] || 0)) / 100) }));

  // purchases & receipts in period (filter lines to category if selected)
  const vendor = new Map(db.vendors.map((v) => [v.id, v.name]));
  const catLineFilter = (l) => !category || items.get(l.itemId)?.category === category;
  const pos = db.movements.filter((m) => m.type === 'Purchase' && m.status !== 'Cancelled' && m.date >= p.fromDate && m.date <= p.toDate && (!category || (m.lines || []).some(catLineFilter)));
  const poRows = pos.map((m) => {
    const ls = category ? m.lines.filter(catLineFilter) : m.lines;
    const t = category ? movementTotals({ ...m, lines: ls }) : movementTotals(m);
    return { id: m.id, docNo: m.docNo, date: m.date, vendorName: vendor.get(m.vendorId) || '', status: m.status, expectedDate: m.expectedDate || '', ...t };
  }).sort((a, b) => b.date.localeCompare(a.date));
  const grns = [];
  for (const m of db.movements) for (const g of receiptsOf(m)) if (g.date >= p.fromDate && g.date <= p.toDate) {
    const gl = g.lines.filter(catLineFilter);
    if (category && !gl.length) continue;
    const price = new Map(m.lines.map((l) => [l.itemId, Number(l.unitPrice) || 0]));
    grns.push({ movementId: m.id, poNo: m.docNo, grnNo: g.grnNo, date: g.date, vendorName: vendor.get(m.vendorId) || '', qty: sum(gl, (l) => Number(l.qty) || 0), amount: sum(gl, (l) => (Number(l.qty) || 0) * (price.get(l.itemId) || 0)) });
  }
  const openPOs = db.movements.filter((m) => m.type === 'Purchase' && (PO_OPEN.includes(m.status) || m.status === 'Draft') && (!category || (m.lines || []).some(catLineFilter))).length;

  // stock
  const activeAll = stock.filter((s) => s.active !== false);
  const active = category ? activeAll.filter((s) => s.category === category) : activeAll;
  const stockByCategory = categories.map((c) => ({
    category: c,
    units: sum(activeAll.filter((s) => s.category === c), (s) => Math.max(0, s.onHand)),
    value: sum(activeAll.filter((s) => s.category === c), (s) => Math.max(0, s.value)),
    skus: activeAll.filter((s) => s.category === c).length,
    low: activeAll.filter((s) => s.category === c && s.status === 'Low').length,
    out: activeAll.filter((s) => s.category === c && s.status === 'Out').length,
  }));
  const lowList = active.filter((s) => s.status !== 'OK').sort((a, b) => a.available - (a.reorderLevel || 0) - (b.available - (b.reorderLevel || 0)));

  // requests & returns
  const siteInScope = (id) => (!siteIds || siteIds.has(id)) && (!customerCode || ctx.siteById.get(id)?.customerCode === customerCode) && (!siteId || id === siteId);
  const openRequests = (db.requests || []).map((r) => withFulfilment(db, r)).filter((r) => isOpen(r.status) && siteInScope(r.siteId) && (!opManager || r.opManager === opManager) && (!category || (r.lines || []).some(catLineFilter)));
  const returns = db.movements
    .filter((m) => m.type === 'Return' && m.status !== 'Cancelled' && m.date >= p.fromDate && m.date <= p.toDate && siteInScope(m.siteId))
    .map((m) => ({ ...ctx.dcRow(m, category), condition: m.condition || 'Reusable' }))
    .filter((r) => (!opManager || r.opManager === opManager) && (!category || r.qty > 0 || r.categories.includes(category)));

  // logistics
  const modes = {};
  for (const { row } of dcs) {
    const k = row.deliveryMode || 'Not set';
    modes[k] ||= { mode: k, dcs: 0, porter: 0 };
    modes[k].dcs += 1;
    modes[k].porter += row.porterCost;
  }
  const dcRows = dcs.map((x) => x.row).sort((a, b) => b.date.localeCompare(a.date) || b.docNo.localeCompare(a.docNo));
  const dcCategory = (category ? categoryChart.filter((c) => c.category === category) : categoryChart).filter((c) => c.units > 0).map((c) => ({ category: c.category, units: c.units, amount: c.actual }));

  const sitesChart = site.rows.filter((r) => r.periodBudget > 0 || r.actual > 0).map((r) => ({ siteId: r.siteId, name: r.label, budget: r.periodBudget, actual: r.actual, pct: r.pct, status: r.status, dcs: r.dcs }));
  const overSites = site.rows.filter((r) => r.status === 'Over' && (r.actual > 0 || r.periodBudget > 0));
  const nearSites = site.rows.filter((r) => r.status === 'Near');

  // available months + scoped filter option lists for Purchase-app-style filter bar
  const monthSet = new Set([localMonth()]);
  for (const m of db.movements) {
    if (m.status === 'Cancelled' || !m.date) continue;
    if (m.date >= '2025-01-01') monthSet.add(m.date.slice(0, 7));
  }
  const availableMonths = [...monthSet].sort().reverse().map((ym, i) => ({ value: ym, label: i === 0 ? `${monthLabel(ym)} (latest)` : monthLabel(ym) }));
  const scopedSites = db.sites.filter((s) => s.active !== false && (!siteIds || siteIds.has(s.id)));
  const custCodesInScope = new Set(scopedSites.map((s) => s.customerCode).filter(Boolean));
  const customers = db.customers.filter((c) => c.active !== false && custCodesInScope.has(c.code)).map((c) => ({ code: c.code, name: c.name })).sort((a, b) => a.name.localeCompare(b.name));
  const sitesList = scopedSites.map((s) => ({ id: s.id, name: s.name, customerCode: s.customerCode || '', opManager: s.opManager || '' })).sort((a, b) => a.name.localeCompare(b.name));

  return {
    period: p, opManager, customerCode, siteId, category,
    availableMonths, categories, customers, sitesList,
    kpis: {
      stock: { units: sum(active, (s) => Math.max(0, s.onHand)), value: sum(active, (s) => Math.max(0, s.value)), skus: active.length, byCategory: stockByCategory },
      purchases: { count: pos.length, orderedQty: sum(poRows, (r) => r.totalQty), orderedValue: sum(poRows, (r) => r.totalAmount), receivedQty: sum(grns, (g) => g.qty), receivedValue: sum(grns, (g) => g.amount), grns: grns.length, open: openPOs, list: poRows, grnList: grns.sort((a, b) => b.date.localeCompare(a.date)) },
      issues: { dcs: dcs.length, units: sum(dcRows, (r) => r.qty), value: sum(dcRows, (r) => r.amount), byCategory: dcCategory, list: dcRows },
      budget: { monthlyBudget, periodBudget: site.totals.periodBudget, actual: site.totals.actual, pct: site.totals.pct, status: site.totals.status, contracts: contract.rows.filter((r) => r.periodBudget > 0 || r.actual > 0).slice(0, 50) },
      overBudget: { count: overSites.length, near: nearSites.length, within: site.health.Within, list: [...overSites, ...nearSites].map((r) => ({ siteId: r.siteId, name: r.label, opManager: r.opManager, periodBudget: r.periodBudget, actual: r.actual, pct: r.pct, status: r.status, dcs: r.dcs })) },
      alerts: { low: active.filter((s) => s.status === 'Low').length, out: active.filter((s) => s.status === 'Out').length, pendingRequests: openRequests.length, returns: returns.length, returnsQty: sum(returns, (r) => r.qty), lowList: lowList.slice(0, 100), requestList: openRequests.map((r) => ({ id: r.id, docNo: r.docNo, date: r.date, siteName: ctx.siteById.get(r.siteId)?.name || '', requesterName: r.requesterName || '', status: r.status, requestedQty: r.requestedQty, remainingQty: r.remainingQty })), returnList: returns },
      logistics: { porter: sum(dcRows, (r) => r.porterCost), porterDcs: dcRows.filter((r) => r.porterCost > 0).length, courierDcs: dcRows.filter((r) => r.deliveryMode === 'Courier').length, byMode: Object.values(modes).sort((a, b) => b.dcs - a.dcs), list: dcRows.filter((r) => r.porterCost > 0 || r.deliveryMode === 'Courier' || r.deliveryMode === 'Porter') },
    },
    charts: { months: monthsArr, sites: sitesChart, categories: categoryChart, categorySplitSource: split.source },
    stockByCategory,
    lowStock: lowList.slice(0, 8),
    recentIssues: dcRows.slice(0, 10),
    opManagers: [...new Set([...db.opManagers.filter((o) => o.active !== false).map((o) => o.name), ...db.sites.map((s) => s.opManager).filter(Boolean)])].sort(),
  };
}
