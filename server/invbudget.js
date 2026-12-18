// Inventory budget: is the money sitting in stock in line with how fast we issue it?
//
//   average monthly issue value = value of issued DCs (Dispatched/Delivered) in active complete calendar months / N
//                                 N = active complete months in the last 3-month (or 6-month if older history exists) window.
//                                 With no complete month of issues yet, the current month's run rate is used.
//   cap          = manual cap if set, else (targetStockDays / 30) x average monthly issue value
//   utilisation  = stock value on hand / cap
//   status       = Within Budget (<= 100%), Out of Budget (> 100%), No baseline (cap is 0)
import { addMonths, daysAgo, localDate, localMonth, monthLabel, monthRange } from './dates.js';
import { computeStock, issued, receiptsOf, PO_OPEN, receivedQtyMap } from './stock.js';

export const budgetHealth = (pct) => (pct === null ? 'No baseline' : pct > 100 ? 'Out of Budget' : 'Within Budget');

export function inventoryBudget(db, today = localDate()) {
  const cfg = db.settings.inventoryBudget || {};
  const targetStockUnit = cfg.targetStockUnit === 'months' ? 'months' : 'days';
  const rawMonths = Number(cfg.targetMonths) > 0 ? Number(cfg.targetMonths) : 2;
  const targetStockDays = Number(cfg.targetStockDays) > 0 ? Math.round(Number(cfg.targetStockDays)) : Math.max(1, Math.round(rawMonths * 30));
  const targetMonths = targetStockUnit === 'months' ? rawMonths : +(targetStockDays / 30).toFixed(2);
  const manualCap = Number(cfg.manualCap) > 0 ? Number(cfg.manualCap) : null;
  const cur = today.slice(0, 7);
  const items = new Map(db.items.map((i) => [i.id, i]));

  // issue value per month and per SKU
  const byMonth = new Map();
  const skuQty = new Map(); // itemId -> Map(month -> qty)
  let firstIssue = null;
  for (const m of db.movements) {
    if (!issued(m)) continue;
    if (!firstIssue || m.date < firstIssue) firstIssue = m.date;
    const ym = m.date.slice(0, 7);
    for (const l of m.lines) {
      const v = (Number(l.qty) || 0) * (Number(l.unitPrice) || 0);
      byMonth.set(ym, (byMonth.get(ym) || 0) + v);
      const sm = skuQty.get(l.itemId) || new Map();
      sm.set(ym, (sm.get(ym) || 0) + (Number(l.qty) || 0));
      skuQty.set(l.itemId, sm);
    }
  }
  const firstMonth = firstIssue ? firstIssue.slice(0, 7) : null;
  const allComplete = firstMonth && firstMonth < cur ? monthRange(firstMonth, addMonths(cur, -1)) : [];
  const maxWin = firstIssue && firstIssue < `${addMonths(cur, -6)}-01` ? 6 : 3;
  const window = allComplete.slice(-maxWin);
  const activeMonths = window.length;
  const prevEnd = window.length ? addMonths(window[0], -1) : addMonths(cur, -maxWin - 1);
  const prevStart = firstMonth && firstMonth <= prevEnd ? (allComplete.slice(-2 * maxWin, -maxWin)[0] || firstMonth) : null;
  const prevWindow = prevStart && prevStart <= prevEnd ? monthRange(prevStart, prevEnd) : [];
  const sumOf = (months) => months.reduce((a, ym) => a + (byMonth.get(ym) || 0), 0);
  let avgMonthlyIssue = activeMonths ? sumOf(window) / activeMonths : 0;
  let basis = activeMonths
    ? `Average of ${activeMonths} active complete month${activeMonths > 1 ? 's' : ''} (${monthLabel(window[0])} to ${monthLabel(window[window.length - 1])})`
    : 'No complete month of issues yet';
  let runRate = false;
  if (avgMonthlyIssue === 0 && (byMonth.get(cur) || 0) > 0) {
    const day = Math.max(1, Number(today.slice(8, 10)));
    avgMonthlyIssue = ((byMonth.get(cur) || 0) / day) * 30.4;
    basis = `Run rate of ${monthLabel(cur)} so far (${day} days), no complete month of issues yet`;
    runRate = true;
  }
  const prevAvg = prevWindow.length ? sumOf(prevWindow) / prevWindow.length : 0;
  const burnChangePct = prevAvg > 0 && !runRate ? ((avgMonthlyIssue - prevAvg) / prevAvg) * 100 : null;

  const stock = computeStock(db).filter((s) => s.active !== false);
  const value = (s) => Math.max(0, s.onHand) * (Number(s.unitPrice) || 0);
  const stockValue = stock.reduce((a, s) => a + value(s), 0);
  const avgDailyIssue = avgMonthlyIssue / 30;
  const cap = manualCap ?? Math.round(avgDailyIssue * targetStockDays);
  const utilisation = cap > 0 ? +((stockValue / cap) * 100).toFixed(1) : null;
  const daysCover = avgDailyIssue > 0 ? Math.round(stockValue / avgDailyIssue) : null;
  const monthsCover = avgMonthlyIssue > 0 ? +(stockValue / avgMonthlyIssue).toFixed(1) : null;
  const status = budgetHealth(utilisation);

  // per SKU: average monthly issue qty over the same active complete-month window
  const skuAvgQty = (id) => {
    const sm = skuQty.get(id);
    if (!sm) return 0;
    if (runRate) return ((sm.get(cur) || 0) / Math.max(1, Number(today.slice(8, 10)))) * 30.4;
    if (!activeMonths) return 0;
    return window.reduce((a, ym) => a + (sm.get(ym) || 0), 0) / activeMonths;
  };
  const skuRows = stock.map((s) => {
    const avgQty = skuAvgQty(s.id);
    const excessQty = Math.max(0, s.onHand - (targetStockDays / 30) * avgQty);
    return { itemId: s.id, sku: s.sku, category: s.category, name: s.name, variant: s.variant, size: s.size, onHand: s.onHand, unitPrice: s.unitPrice || 0, value: value(s), avgMonthlyQty: +avgQty.toFixed(2), excessQty: Math.round(excessQty), excessValue: Math.round(excessQty) * (s.unitPrice || 0), reorderLevel: s.reorderLevel, issued90: s.issued90 };
  });

  // category table
  const cats = new Map();
  for (const r of skuRows) {
    const c = cats.get(r.category) || { category: r.category, skus: 0, stockValue: 0, avgMonthlyIssue: 0, excessValue: 0 };
    c.skus += 1;
    c.stockValue += r.value;
    c.avgMonthlyIssue += r.avgMonthlyQty * r.unitPrice;
    c.excessValue += r.excessValue;
    cats.set(r.category, c);
  }
  const categories = [...cats.values()].map((c) => ({
    ...c,
    monthsCover: c.avgMonthlyIssue > 0 ? +(c.stockValue / c.avgMonthlyIssue).toFixed(1) : null,
    daysCover: c.avgMonthlyIssue > 0 ? Math.round(c.stockValue / (c.avgMonthlyIssue / 30)) : null,
    share: stockValue ? (c.stockValue / stockValue) * 100 : 0,
  })).sort((a, b) => b.stockValue - a.stockValue);

  // reasons
  const over2x = skuRows.filter((r) => Number(r.reorderLevel) > 0 && r.onHand > 2 * r.reorderLevel);
  const over2xValue = over2x.reduce((a, r) => a + (r.onHand - 2 * r.reorderLevel) * r.unitPrice, 0);
  const slow = skuRows.filter((r) => r.onHand > 0 && r.issued90 === 0);
  const slowValue = slow.reduce((a, r) => a + r.value, 0);
  const since30 = daysAgo(30, today);
  let receipts30 = 0;
  let openPoValue = 0;
  let draftPoValue = 0;
  for (const m of db.movements) {
    if (m.type !== 'Purchase' || m.status === 'Cancelled') continue;
    const price = new Map(m.lines.map((l) => [l.itemId, Number(l.unitPrice) || items.get(l.itemId)?.unitPrice || 0]));
    for (const g of receiptsOf(m)) if (g.date >= since30 && g.date <= today) for (const l of g.lines) receipts30 += (Number(l.qty) || 0) * (price.get(l.itemId) || 0);
    if (PO_OPEN.includes(m.status) || m.status === 'Draft') {
      const rec = receivedQtyMap(m);
      const pending = m.lines.reduce((a, l) => a + Math.max(0, (Number(l.qty) || 0) - (rec.get(l.itemId) || 0)) * (price.get(l.itemId) || 0), 0);
      if (m.status === 'Draft') draftPoValue += pending;
      else openPoValue += pending;
    }
  }
  let issue30 = 0;
  for (const m of db.movements) if (issued(m) && m.date >= since30 && m.date <= today) for (const l of m.lines) issue30 += (Number(l.qty) || 0) * (Number(l.unitPrice) || 0);

  const reasons = [
    {
      key: 'overstock', title: 'Overstocked SKUs (more than 2x reorder level)', value: over2xValue, count: over2x.length, flag: over2x.length > 0,
      detail: over2x.length ? `${over2x.length} SKUs hold stock above twice their reorder level. The part above 2x ROL is worth the value shown.` : 'No SKU is above twice its reorder level.',
    },
    {
      key: 'slow', title: 'No issue in the last 90 days', value: slowValue, count: slow.length, flag: slow.length > 0,
      detail: slow.length ? `${slow.length} SKUs in stock have not been issued for 90 days.` : 'Every SKU in stock was issued in the last 90 days.',
    },
    {
      key: 'receipts', title: 'Receipts in the last 30 days vs issues', value: receipts30, compare: issue30, flag: receipts30 > 0 && receipts30 > issue30 * 1.5,
      detail: `Received ${Math.round(receipts30)} vs issued ${Math.round(issue30)} (value) in the last 30 days.${receipts30 > issue30 * 1.5 && receipts30 > 0 ? ' Receipts are well above issues, so stock is building up.' : ''}`,
    },
    {
      key: 'openpo', title: 'Open purchase orders still to arrive', value: openPoValue, compare: draftPoValue, flag: openPoValue > 0,
      detail: openPoValue || draftPoValue ? `Ordered and not yet received: ${Math.round(openPoValue)}. Draft POs not yet sent: ${Math.round(draftPoValue)}. This will add to stock value when received.` : 'No open purchase orders.',
    },
    {
      key: 'burn', title: 'Change in issue rate vs previous period', value: avgMonthlyIssue, compare: prevAvg, pct: burnChangePct, flag: burnChangePct !== null && burnChangePct < -15,
      detail: burnChangePct === null ? 'Not enough history to compare with a previous period.' : `Average monthly issue is ${burnChangePct >= 0 ? 'up' : 'down'} ${Math.abs(burnChangePct).toFixed(0)}% on the previous ${prevWindow.length} month${prevWindow.length === 1 ? '' : 's'}.${burnChangePct < -15 ? ' Slower issue means the same stock covers more months.' : ''}`,
    },
  ].sort((a, b) => Number(b.flag) - Number(a.flag));

  return {
    asOf: today, currentMonth: localMonth(), targetStockUnit, targetStockDays, targetMonths, manualCap, note: cfg.note || '',
    stockValue, avgMonthlyIssue, avgDailyIssue, prevAvgMonthlyIssue: prevAvg, burnChangePct, windowMonths: activeMonths, window, basis, runRate,
    cap, capSource: manualCap ? 'Manual cap' : targetStockUnit === 'days' ? `${targetStockDays} days x avg daily issue` : `${targetMonths} months x avg monthly issue`,
    utilisation, status, daysCover, monthsCover,
    categories, reasons, topExcess: skuRows.filter((r) => r.excessValue > 0).sort((a, b) => b.excessValue - a.excessValue).slice(0, 15),
  };
}
