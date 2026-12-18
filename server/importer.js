// Optional import of Antigravity transaction history (June 2026 onward) as real transactions.
// Every record is flagged source:'antigravity' with sourceRef = the Antigravity id, so re-running skips
// duplicates and "remove" deletes exactly what was imported. Not run by default.
import { antigravity } from './migrate.js';
import { purchaseStatusFromReceipts } from './stock.js';

export const IMPORT_FROM = '2026-06-01';

export function importStatus(db) {
  const list = db.movements.filter((m) => m.source === 'antigravity');
  const by = (t) => list.filter((m) => m.type === t).length;
  return { imported: list.length, deliveries: by('Delivery'), purchases: by('Purchase'), returns: by('Return') };
}

export function importAntigravity(db, { nextDocNo, nextId }, user) {
  const ag = antigravity();
  const h = ag.history;
  const done = new Set(db.movements.filter((m) => m.source === 'antigravity').map((m) => m.sourceRef));
  const itemBySku = new Map(db.items.filter((i) => i.agSku).map((i) => [i.agSku, i]));
  const siteByAg = new Map(db.sites.filter((s) => s.agId).map((s) => [s.agId, s]));
  const siteByName = new Map(db.sites.map((s) => [s.name.toLowerCase(), s]));
  const vendorByName = new Map(db.vendors.map((v) => [v.name.toLowerCase(), v]));
  const now = new Date().toISOString();
  const by = user?.name || 'Import';
  const skipped = { duplicate: 0, beforeStart: 0, noSite: 0, noVendor: 0, unknownSku: 0, noItems: [] };
  const created = { Delivery: 0, Purchase: 0, Return: 0 };

  const toLines = (items, rateFallback = true) => {
    const lines = [];
    for (const [sku, q] of Object.entries(items || {})) {
      const it = itemBySku.get(sku);
      if (!it) { skipped.unknownSku++; continue; }
      if (!(Number(q) > 0)) continue;
      lines.push({ itemId: it.id, qty: Number(q), unitPrice: rateFallback ? it.unitPrice || 0 : 0, employeeId: null });
    }
    return lines;
  };
  const findSite = (agId, name) => siteByAg.get(agId) || siteByName.get(String(name || '').toLowerCase());

  // chronological so our document numbers follow the real order
  const jobs = [
    ...h.purchaseOrders.map((x) => ({ kind: 'po', date: x.date, x })),
    ...h.issues.map((x) => ({ kind: 'issue', date: x.deliveryDate || x.requestDate, x })),
    ...h.returns.map((x) => ({ kind: 'return', date: x.date, x })),
  ].sort((a, b) => a.date.localeCompare(b.date) || String(a.x.id).localeCompare(String(b.x.id)));

  for (const { kind, date, x } of jobs) {
    if (done.has(x.id)) { skipped.duplicate++; continue; }
    if (!date || date < IMPORT_FROM) { skipped.beforeStart++; continue; }
    const base = { id: nextId('M'), date, source: 'antigravity', sourceRef: x.id, createdBy: by, createdAt: now, updatedAt: now };

    if (kind === 'po') {
      const v = vendorByName.get(String(x.vendor || '').toLowerCase());
      if (!v) { skipped.noVendor++; continue; }
      const lines = toLines(x.items);
      if (!lines.length) { skipped.noItems.push(x.dcNumber || x.id); continue; }
      const receipts = h.receipts
        .filter((g) => g.poId === x.id)
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((g) => ({ grnNo: nextDocNo('GRN', g.date), externalNo: g.id, date: g.date, by: g.receivedBy || by, remarks: g.remark || '', lines: toLines(g.items).map(({ itemId, qty }) => ({ itemId, qty })) }));
      const m = { ...base, type: 'Purchase', docNo: nextDocNo('Purchase', date), vendorId: v.id, expectedDate: x.expectedDate || '', externalNo: x.id, invoiceNo: '', remarks: [x.remark, x.createdBy ? `Raised by ${x.createdBy}` : ''].filter(Boolean).join(' · '), status: 'Ordered', lines, receipts };
      m.status = purchaseStatusFromReceipts(m);
      if (m.status === 'Received') m.receivedOn = receipts[receipts.length - 1]?.date;
      db.movements.push(m);
      created.Purchase++;
    } else if (kind === 'issue') {
      const s = findSite(x.siteId, x.siteName);
      if (!s) { skipped.noSite++; continue; }
      const lines = toLines(x.items);
      if (!lines.length) { skipped.noItems.push(x.dcNumber || x.id); continue; }
      const m = {
        ...base, type: 'Delivery', docNo: nextDocNo('Delivery', date), status: 'Delivered', deliveredOn: x.deliveryDate || date,
        siteId: s.id, customerCode: x.customerCode || s.customerCode || '', contractCode: x.contractCode || '', opManager: x.opManager && x.opManager !== 'Unassigned' ? x.opManager : s.opManager || '',
        requesterName: x.requester || '', requesterRole: x.requesterRole || '', requestSource: x.reference || '', deliveryMode: x.mode || '',
        courierId: x.courierId || '', porterCost: Number(x.porterCost) || 0, siteManager: s.siteManager || '', externalNo: x.dcNumber || x.id,
        reference: x.dcNumber || '', remarks: [x.remark, x.status === 'Partial' ? 'Antigravity: request partly fulfilled' : '', x.requestDate && x.requestDate !== date ? `Requested ${x.requestDate}` : ''].filter(Boolean).join(' · '),
        lines,
      };
      db.movements.push(m);
      created.Delivery++;
    } else {
      const s = findSite(x.siteId, x.siteName);
      if (!s) { skipped.noSite++; continue; }
      const lines = toLines(x.items);
      if (!lines.length) { skipped.noItems.push(x.dcNumber || x.id); continue; }
      db.movements.push({
        ...base, type: 'Return', docNo: nextDocNo('Return', date), status: 'Received', siteId: s.id, customerCode: s.customerCode || '', opManager: x.opManager && x.opManager !== 'Unassigned' ? x.opManager : s.opManager || '',
        requesterName: x.returnedBy || '', condition: x.condition === 'Damaged' ? 'Damaged' : 'Reusable', reason: 'Other', externalNo: x.id, remarks: x.remark ? `Ref ${x.remark}` : '', lines,
      });
      created.Return++;
    }
  }
  return { created, skipped };
}

export function removeAntigravity(db) {
  const before = db.movements.length;
  db.movements = db.movements.filter((m) => m.source !== 'antigravity');
  return { removed: before - db.movements.length };
}
