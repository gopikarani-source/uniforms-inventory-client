// Reorder (ROL): which SKUs need ordering, grouped by vendor, and the PO progress strip.
// The quantity rule lives in stock.js (suggestedQty) and is the only one used.
import { computeStock, receivedQtyMap, PO_OPEN } from './stock.js';

export const PO_COVERING = ['Draft', 'Ordered', 'Partial'];

/** SKUs with pending quantity on an open (Draft / Ordered / Partial) PO -> [{ docNo, id, pending, status }] */
export function openPoCover(db) {
  const cover = new Map();
  for (const m of db.movements) {
    if (m.type !== 'Purchase' || !PO_COVERING.includes(m.status)) continue;
    const rec = receivedQtyMap(m);
    for (const l of m.lines) {
      const pending = Math.max(0, (Number(l.qty) || 0) - (rec.get(l.itemId) || 0));
      if (pending <= 0) continue;
      const list = cover.get(l.itemId) || [];
      list.push({ id: m.id, docNo: m.docNo, status: m.status, pending });
      cover.set(l.itemId, list);
    }
  }
  return cover;
}

/**
 * The reorder list. rows: SKUs at or below ROL that are NOT covered by an open PO.
 * covered: SKUs at ROL that already have an open PO (not re-triggered).
 */
export function reorderList(db) {
  const stock = computeStock(db);
  const cover = openPoCover(db);
  const vendors = new Map(db.vendors.map((v) => [v.id, v]));
  const rows = [];
  const covered = [];
  for (const s of stock) {
    if (!s.atRol) continue;
    const row = {
      itemId: s.id, sku: s.sku, category: s.category, name: s.name, variant: s.variant, size: s.size, unitPrice: s.unitPrice || 0,
      onHand: s.onHand, committed: s.committed, available: s.available, onOrder: s.onOrder, reorderLevel: s.reorderLevel, reorderQty: s.reorderQty,
      status: s.status, suggestedQty: s.suggestedOrder, estCost: s.suggestedOrder * (s.unitPrice || 0),
      vendorId: s.defaultVendorId && vendors.has(s.defaultVendorId) ? s.defaultVendorId : null,
      vendorName: vendors.get(s.defaultVendorId)?.name || '', openPos: cover.get(s.id) || [],
    };
    if (row.openPos.length) covered.push(row);
    else if (row.suggestedQty > 0) rows.push(row);
  }
  const groups = new Map();
  for (const r of rows) {
    const key = r.vendorId || '';
    const g = groups.get(key) || { vendorId: r.vendorId, vendorName: r.vendorName || 'No default vendor', vendorEmail: vendors.get(r.vendorId)?.email || '', lines: [], qty: 0, estCost: 0 };
    g.lines.push(r);
    g.qty += r.suggestedQty;
    g.estCost += r.estCost;
    groups.set(key, g);
  }
  const summary = {
    count: rows.length, stockouts: rows.filter((r) => r.onHand <= 0).length, low: rows.filter((r) => r.onHand > 0).length,
    covered: covered.length, noVendor: rows.filter((r) => !r.vendorId).length, qty: rows.reduce((a, r) => a + r.suggestedQty, 0),
    estCost: rows.reduce((a, r) => a + r.estCost, 0),
  };
  return { rows, covered, groups: [...groups.values()].sort((a, b) => (a.vendorId ? 0 : 1) - (b.vendorId ? 0 : 1) || b.estCost - a.estCost), summary };
}

/** 5-step progress of a purchase order */
export function poSteps(m) {
  const ordered = m.lines.reduce((a, l) => a + (Number(l.qty) || 0), 0);
  const rec = receivedQtyMap(m);
  const got = m.lines.reduce((a, l) => a + Math.min(Number(l.qty) || 0, rec.get(l.itemId) || 0), 0);
  const receipts = m.receipts || [];
  const mailed = !!m.mailedAt || PO_OPEN.includes(m.status) || m.status === 'Received';
  const cancelled = m.status === 'Cancelled';
  const step = (key, label, done, detail, at) => ({ key, label, done: !!done, detail: detail || '', at: at || null });
  return [
    step('rol', m.rol ? 'ROL triggered' : 'PO created', true, m.rol ? 'Raised from the reorder list' : 'Raised by hand', m.createdAt),
    step('mailed', 'Mailed to vendor', mailed, m.mailedAt ? 'PO sent' : mailed ? 'Marked ordered' : 'Not sent yet', m.mailedAt),
    step('receipt', 'Receipt', receipts.length > 0 || !!m.invoiceNo, m.invoiceNo ? `Vendor ref ${m.invoiceNo}` : receipts.length ? 'Goods arrived' : 'Waiting for goods', receipts[0]?.date),
    step('grn', 'GRN', receipts.length > 0, receipts.length ? `${receipts.length} GRN${receipts.length > 1 ? 's' : ''}, ${got} of ${ordered} pcs` : 'No GRN yet', receipts[receipts.length - 1]?.date),
    step('stock', 'Stock updated', got >= ordered && ordered > 0, got >= ordered ? 'All received into stock' : got > 0 ? `${got} of ${ordered} pcs in stock` : 'Nothing received', m.receivedOn),
  ].map((s) => ({ ...s, cancelled }));
}
