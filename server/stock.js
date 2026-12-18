// Stock and report calculations. Stock is never stored; it is derived from movements.
//
// Rules (v2)
//  Purchase   each goods receipt (GRN) line   -> +qty on the GRN date (ordered qty alone adds nothing)
//  Delivery   status Dispatched/Delivered     -> -qty   (Pending = committed, Cancelled = ignored)
//  Return     status Received, Reusable       -> +qty   (Damaged = logged only; Pending = raised by the site, not in yet)
//  Adjustment                                 -> +/-qty (signed)
import { localDate } from './dates.js';

export const DELIVERY_OUT = ['Dispatched', 'Delivered'];
export const PO_OPEN = ['Ordered', 'Partial'];

// THE reorder rule, used by the Stock page, the Reorder page, the dashboard and the mails.
//   an SKU reaches ROL when available + on order <= reorder level
//   suggested qty = reorder level + reorder qty - available - on order, rounded up to a multiple of 5, never below 0
export const atReorderLevel = (it, available, onOrder) => available + onOrder <= (Number(it.reorderLevel) || 0);
export function suggestedQty(it, available, onOrder) {
  const raw = (Number(it.reorderLevel) || 0) + (Number(it.reorderQty) || 0) - available - onOrder;
  return raw > 0 ? Math.ceil(raw / 5) * 5 : 0;
}

// Goods receipts of a purchase. v1 purchases marked Received without GRNs count as one full receipt.
export function receiptsOf(m) {
  if (m.type !== 'Purchase' || m.status === 'Cancelled') return [];
  if (m.receipts?.length) return m.receipts;
  if (m.status === 'Received') return [{ grnNo: m.docNo, date: m.receivedOn || m.date, lines: m.lines }];
  return [];
}

export function receivedQtyMap(m) {
  const r = new Map();
  for (const g of receiptsOf(m)) for (const l of g.lines) r.set(l.itemId, (r.get(l.itemId) || 0) + (Number(l.qty) || 0));
  return r;
}

// Every stock-relevant line of a movement: { itemId, qty (signed change), date, kind, ref, unitPrice }
export function lineEffects(m) {
  if (m.status === 'Cancelled') return [];
  const out = [];
  const price = new Map((m.lines || []).map((l) => [l.itemId, Number(l.unitPrice) || 0]));
  switch (m.type) {
    case 'Purchase':
      for (const g of receiptsOf(m))
        for (const l of g.lines) out.push({ itemId: l.itemId, qty: Number(l.qty) || 0, date: g.date, kind: 'Receipt', ref: g.grnNo, unitPrice: price.get(l.itemId) || 0 });
      break;
    case 'Delivery':
      if (DELIVERY_OUT.includes(m.status))
        for (const l of m.lines) out.push({ itemId: l.itemId, qty: -(Number(l.qty) || 0), date: m.date, kind: 'Issue', ref: m.docNo, unitPrice: Number(l.unitPrice) || 0 });
      break;
    case 'Return':
      if (m.status && m.status !== 'Received') break;
      for (const l of m.lines)
        out.push({ itemId: l.itemId, qty: m.condition === 'Damaged' ? 0 : Number(l.qty) || 0, logged: Number(l.qty) || 0, date: m.date, kind: m.condition === 'Damaged' ? 'Return (damaged)' : 'Return', ref: m.docNo, unitPrice: Number(l.unitPrice) || 0 });
      break;
    case 'Adjustment':
      for (const l of m.lines)
        out.push({ itemId: l.itemId, qty: Number(l.qty) || 0, date: m.date, kind: m.reason === 'Opening stock' ? 'Opening' : 'Adjustment', ref: m.docNo, unitPrice: Number(l.unitPrice) || 0 });
      break;
    default:
  }
  return out;
}

export function onHandAtDate(db, date) {
  const bal = new Map();
  let futureMovements = 0;
  for (const m of db.movements) {
    if (m.status !== 'Cancelled' && m.date > date) futureMovements++;
    for (const e of lineEffects(m)) {
      if (e.date <= date) bal.set(e.itemId, (bal.get(e.itemId) || 0) + e.qty);
    }
  }
  return { onHand: Object.fromEntries(bal), futureMovements };
}

export function computeStock(db) {
  const map = new Map();
  for (const it of db.items) map.set(it.id, { itemId: it.id, onHand: 0, committed: 0, onOrder: 0, issued90: 0, lastMovement: null });
  const since90 = localDate(new Date(Date.now() - 90 * 864e5));
  for (const m of db.movements) {
    for (const e of lineEffects(m)) {
      const s = map.get(e.itemId);
      if (!s) continue;
      s.onHand += e.qty;
      if (e.kind === 'Issue' && e.date >= since90) s.issued90 += -e.qty;
      if (e.qty !== 0 && (!s.lastMovement || e.date > s.lastMovement)) s.lastMovement = e.date;
    }
    if (m.type === 'Delivery' && m.status === 'Pending') for (const l of m.lines) { const s = map.get(l.itemId); if (s) s.committed += Number(l.qty) || 0; }
    if (m.type === 'Purchase' && PO_OPEN.includes(m.status)) {
      const rec = receivedQtyMap(m);
      for (const l of m.lines) { const s = map.get(l.itemId); if (s) s.onOrder += Math.max(0, (Number(l.qty) || 0) - (rec.get(l.itemId) || 0)); }
    }
  }
  const rows = [];
  for (const it of db.items) {
    const s = map.get(it.id);
    const available = s.onHand - s.committed;
    let status = 'OK';
    if (s.onHand <= 0) status = 'Out';
    else if (available <= (it.reorderLevel || 0)) status = 'Low';
    const monthly = s.issued90 / 3;
    rows.push({
      ...it,
      ...s,
      available,
      value: s.onHand * (it.unitPrice || 0),
      status,
      monthsCover: monthly > 0 ? +(s.onHand / monthly).toFixed(1) : null,
      atRol: it.active !== false && atReorderLevel(it, available, s.onOrder),
      suggestedOrder: it.active !== false && atReorderLevel(it, available, s.onOrder) ? suggestedQty(it, available, s.onOrder) : 0,
    });
  }
  return rows;
}

export const inRange = (d, from, to) => (!from || d >= from) && (!to || d <= to);
export const issued = (m) => m.type === 'Delivery' && DELIVERY_OUT.includes(m.status);
export const returnedIn = (m) => m.type === 'Return' && (!m.status || m.status === 'Received');

export function lineAmount(l) {
  return (Number(l.qty) || 0) * (Number(l.unitPrice) || 0);
}

export function movementTotals(m) {
  const qty = (m.lines || []).reduce((a, l) => a + (Number(l.qty) || 0), 0);
  const amount = (m.lines || []).reduce((a, l) => a + lineAmount(l), 0);
  const out = { totalQty: qty, totalAmount: amount };
  if (m.type === 'Purchase') {
    const rec = receivedQtyMap(m);
    out.receivedQty = [...rec.values()].reduce((a, b) => a + b, 0);
    out.receivedAmount = (m.lines || []).reduce((a, l) => a + (rec.get(l.itemId) || 0) * (Number(l.unitPrice) || 0), 0);
  }
  return out;
}

// Purchase status from what has been received (Draft and Cancelled are set by the user).
export function purchaseStatusFromReceipts(m) {
  if (m.status === 'Cancelled' || m.status === 'Draft') return m.status;
  const rec = receivedQtyMap(m);
  const ordered = m.lines.reduce((a, l) => a + (Number(l.qty) || 0), 0);
  const got = m.lines.reduce((a, l) => a + Math.min(Number(l.qty) || 0, rec.get(l.itemId) || 0), 0);
  if (got <= 0) return 'Ordered';
  return got >= ordered ? 'Received' : 'Partial';
}

export function siteConsumption(db, from, to) {
  const out = new Map();
  for (const m of db.movements) {
    if (!inRange(m.date, from, to)) continue;
    if (!(issued(m) || returnedIn(m))) continue;
    const t = out.get(m.siteId) || { siteId: m.siteId, deliveries: 0, issuedQty: 0, issuedAmount: 0, returnedQty: 0, returnedAmount: 0 };
    const { totalQty, totalAmount } = movementTotals(m);
    if (m.type === 'Delivery') {
      t.deliveries += 1;
      t.issuedQty += totalQty;
      t.issuedAmount += totalAmount;
    } else {
      t.returnedQty += totalQty;
      t.returnedAmount += totalAmount;
    }
    out.set(m.siteId, t);
  }
  const site = new Map(db.sites.map((s) => [s.id, s]));
  return [...out.values()]
    .map((t) => ({ ...t, name: site.get(t.siteId)?.name || 'Unknown', siteManager: site.get(t.siteId)?.siteManager || '', opManager: site.get(t.siteId)?.opManager || '', customerName: site.get(t.siteId)?.customerName || '', netAmount: t.issuedAmount - t.returnedAmount }))
    .sort((a, b) => b.issuedAmount - a.issuedAmount);
}

export function monthly(db, from, to, siteIds = null) {
  const out = new Map();
  const row = (key) => out.get(key) || { month: key, issuedQty: 0, issuedAmount: 0, returnedQty: 0, purchasedQty: 0, purchasedAmount: 0 };
  for (const m of db.movements) {
    if (m.status === 'Cancelled') continue;
    if (m.type === 'Purchase') {
      for (const g of receiptsOf(m)) {
        if (!inRange(g.date, from, to)) continue;
        const t = row(g.date.slice(0, 7));
        const price = new Map(m.lines.map((l) => [l.itemId, Number(l.unitPrice) || 0]));
        for (const l of g.lines) {
          t.purchasedQty += Number(l.qty) || 0;
          t.purchasedAmount += (Number(l.qty) || 0) * (price.get(l.itemId) || 0);
        }
        out.set(t.month, t);
      }
      continue;
    }
    if (!inRange(m.date, from, to)) continue;
    if (siteIds && !siteIds.has(m.siteId)) continue; // v4.3.0: Segment / BU / Region / site filter (purchases are company-wide)
    const t = row(m.date.slice(0, 7));
    const { totalQty, totalAmount } = movementTotals(m);
    if (issued(m)) {
      t.issuedQty += totalQty;
      t.issuedAmount += totalAmount;
    } else if (returnedIn(m)) t.returnedQty += totalQty;
    out.set(t.month, t);
  }
  return [...out.values()].sort((a, b) => a.month.localeCompare(b.month));
}

export function vendorPurchases(db, from, to) {
  const out = new Map();
  for (const m of db.movements) {
    if (m.type !== 'Purchase' || m.status === 'Cancelled' || m.status === 'Draft' || !inRange(m.date, from, to)) continue;
    const t = out.get(m.vendorId) || { vendorId: m.vendorId, orders: 0, qty: 0, amount: 0, pending: 0, receivedQty: 0 };
    const tot = movementTotals(m);
    t.orders += 1;
    t.qty += tot.totalQty;
    t.amount += tot.totalAmount;
    t.receivedQty += tot.receivedQty;
    if (PO_OPEN.includes(m.status)) t.pending += 1;
    out.set(m.vendorId, t);
  }
  const v = new Map(db.vendors.map((x) => [x.id, x.name]));
  return [...out.values()].map((t) => ({ ...t, name: v.get(t.vendorId) || 'Unknown' })).sort((a, b) => b.amount - a.amount);
}

export function itemConsumption(db, from, to, siteIds = null) {
  const out = new Map();
  for (const m of db.movements) {
    if (!issued(m) || !inRange(m.date, from, to)) continue;
    if (siteIds && !siteIds.has(m.siteId)) continue;
    for (const l of m.lines) {
      const t = out.get(l.itemId) || { itemId: l.itemId, qty: 0, amount: 0 };
      t.qty += Number(l.qty) || 0;
      t.amount += lineAmount(l);
      out.set(l.itemId, t);
    }
  }
  const items = new Map(db.items.map((i) => [i.id, i]));
  return [...out.values()].map((t) => ({ ...items.get(t.itemId), ...t })).sort((a, b) => b.qty - a.qty);
}

const partyOf = (db) => {
  const site = new Map(db.sites.map((s) => [s.id, s.name]));
  const vendor = new Map(db.vendors.map((s) => [s.id, s.name]));
  return (m) => (m.type === 'Purchase' ? vendor.get(m.vendorId) : site.get(m.siteId) || m.reason || '') || '';
};

// Stock register: every stock line in date order, with a running balance per SKU.
export function register(db) {
  const party = partyOf(db);
  const items = new Map(db.items.map((i) => [i.id, i]));
  const rows = [];
  for (const m of db.movements) {
    for (const e of lineEffects(m)) {
      const it = items.get(e.itemId);
      if (!it) continue;
      rows.push({
        movementId: m.id, docNo: m.docNo, ref: e.ref, date: e.date, kind: e.kind, type: m.type, party: party(m), siteId: m.siteId || '', createdAt: m.createdAt || '',
        itemId: it.id, sku: it.sku, item: `${it.name}${it.variant ? ' (' + it.variant + ')' : ''}`, size: it.size, category: it.category,
        qtyIn: e.qty > 0 ? e.qty : 0, qtyOut: e.qty < 0 ? -e.qty : 0, change: e.qty, logged: e.logged ?? Math.abs(e.qty),
        unitPrice: e.unitPrice || it.unitPrice || 0, value: Math.abs(e.logged ?? e.qty) * (e.unitPrice || it.unitPrice || 0),
      });
    }
  }
  rows.sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt) || a.docNo.localeCompare(b.docNo));
  const bal = new Map();
  rows.forEach((r, i) => {
    const b = (bal.get(r.itemId) || 0) + r.change;
    bal.set(r.itemId, b);
    r.balance = b;
    r.seq = i + 1;
  });
  return rows;
}

// Running ledger for one SKU (newest first).
export function itemLedger(db, itemId) {
  return register(db)
    .filter((r) => r.itemId === itemId)
    .map((r) => ({ movementId: r.movementId, docNo: r.ref || r.docNo, date: r.date, type: r.type, kind: r.kind, status: '', party: r.party, qty: r.logged, change: r.change, balance: r.balance }))
    .reverse();
}

export function employeeHistory(db, employeeId) {
  const rows = [];
  const items = new Map(db.items.map((i) => [i.id, i]));
  const site = new Map(db.sites.map((s) => [s.id, s.name]));
  for (const m of db.movements) {
    if (m.status === 'Cancelled' || !(m.type === 'Delivery' || m.type === 'Return')) continue;
    for (const l of m.lines) {
      if (l.employeeId !== employeeId) continue;
      const it = items.get(l.itemId);
      rows.push({
        _k: `${m.id}:${rows.length}`, movementId: m.id, docNo: m.docNo, date: m.date, type: m.type, status: m.status, site: site.get(m.siteId),
        item: it ? `${it.name}${it.variant ? ' ' + it.variant : ''}` : l.itemId, size: it?.size, qty: Number(l.qty) || 0, amount: lineAmount(l),
      });
    }
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date));
}

// Recalculate reorder levels from the last 12 months of issues.
export function recalcReorder(db) {
  const since = localDate(new Date(Date.now() - 365 * 864e5));
  const firstIssue = db.movements.filter(issued).map((m) => m.date).sort()[0];
  if (!firstIssue) return { updated: 0, months: 0 };
  const months = Math.max(1, Math.min(12, (Date.now() - new Date(firstIssue > since ? firstIssue : since).getTime()) / (30.4 * 864e5)));
  const q = new Map();
  for (const m of db.movements) {
    if (!issued(m) || m.date < since) continue;
    for (const l of m.lines) q.set(l.itemId, (q.get(l.itemId) || 0) + (Number(l.qty) || 0));
  }
  let updated = 0;
  for (const it of db.items) {
    if (it.reorderLocked) continue;
    const total = q.get(it.id) || 0;
    if (total <= 0) {
      it.reorderLevel = 0;
      it.reorderQty = 0;
    } else {
      const avg = total / months;
      it.reorderLevel = Math.max(5, Math.ceil((avg * 1.5) / 5) * 5);
      it.reorderQty = Math.max(10, Math.ceil((avg * 2) / 10) * 10);
    }
    updated++;
  }
  return { updated, months: +months.toFixed(1) };
}
