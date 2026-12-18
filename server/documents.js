// Documents: every document the app makes or holds, in one list (Documents page) and per record (document trail).
//   generated   request slip, delivery challan (with / without value), return note, purchase order, goods receipt (GRN)
//   mail        every mail about the record (Outbox / Email log)
//   attachment  files people upload: signed DC, photos, vendor invoices (stored through the storage driver:
//               data/documents locally, the SharePoint library's Documents folder in the cloud)
// Filtering follows the user's permissions and site scope, so a supervisor only sees their own sites' papers.
import { movementInScope, requestInScope } from './auth.js';
import { movementTotals } from './stock.js';

export const UPLOAD_TYPES = { 'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
export const UPLOAD_MAX = 8 * 1024 * 1024;

const canSeeMovement = (req, scope, m) => {
  if (m.type === 'Purchase') return req.can('purchases.view');
  if (m.type === 'Adjustment') return req.can('adjustments.view');
  if (m.type === 'Delivery') return req.can('deliveries.view') && movementInScope(scope, m);
  if (m.type === 'Return') return req.can('returns.view') && movementInScope(scope, m);
  return false;
};
export function canSeeRef(db, req, scope, kind, id) {
  if (kind === 'movement') {
    const m = db.movements.find((x) => x.id === id);
    return !!m && canSeeMovement(req, scope, m);
  }
  if (kind === 'request') {
    const r = db.requests.find((x) => x.id === id);
    return !!r && req.can('requests.view') && requestInScope(scope, r);
  }
  if (kind === 'employee') {
    const e = db.employees.find((x) => x.id === id);
    return !!e && req.can('employees.view') && (scope.kind === 'all' || scope.sites.has(e.siteId));
  }
  return false;
}

const mailVisible = (req, ml) => req.can('mails.manage') || (req.can('mails.view') && ([...(ml.to || []), ...(ml.cc || [])].includes(String(req.user.email).toLowerCase()) || ml.createdBy === req.user.name));

/** documents of one record (generated + attachments + mails) */
export function docsOf(db, req, kind, id) {
  const out = [];
  const amounts = req.can('amounts.view');
  if (kind === 'request') {
    const r = db.requests.find((x) => x.id === id);
    if (!r) return out;
    out.push({ key: `req:${r.id}`, kind: 'generated', type: 'Request', name: `Request ${r.docNo}`, docNo: r.docNo, date: r.date, refKind: 'request', refId: r.id, by: r.createdBy, at: r.createdAt, pdf: `/requests/${r.id}/pdf`, link: `/requests/${r.id}` });
    for (const m of db.movements.filter((x) => x.type === 'Delivery' && x.requestId === r.id)) out.push(...docsOf(db, req, 'movement', m.id));
  }
  if (kind === 'movement') {
    const m = db.movements.find((x) => x.id === id);
    if (!m) return out;
    const base = { refKind: 'movement', refId: m.id, docNo: m.docNo, date: m.date, by: m.createdBy, at: m.createdAt, link: `/movement/${m.id}`, status: m.status };
    if (m.type === 'Delivery') {
      if (amounts) out.push({ ...base, key: `dc:${m.id}:value`, kind: 'generated', type: 'Delivery challan', name: `DC ${m.docNo} (with value)`, pdf: `/movements/${m.id}/pdf?variant=value`, value: movementTotals(m).totalAmount });
      out.push({ ...base, key: `dc:${m.id}:site`, kind: 'generated', type: 'Delivery challan', name: `DC ${m.docNo} (site copy, without value)`, pdf: `/movements/${m.id}/pdf?variant=site` });
    } else if (m.type === 'Purchase') {
      out.push({ ...base, key: `po:${m.id}`, kind: 'generated', type: 'Purchase order', name: `PO ${m.docNo}`, pdf: `/movements/${m.id}/pdf` });
      for (const g of m.receipts || []) out.push({ ...base, key: `grn:${m.id}:${g.grnNo}`, kind: 'generated', type: 'Goods receipt', name: `GRN ${g.grnNo} against ${m.docNo}`, docNo: g.grnNo, date: g.date, by: g.by, at: g.createdAt || g.date, pdf: `/movements/${m.id}/grn/${encodeURIComponent(g.grnNo)}/pdf` });
    } else if (m.type === 'Return') {
      out.push({ ...base, key: `ret:${m.id}`, kind: 'generated', type: 'Return note', name: `Return ${m.docNo}`, pdf: `/movements/${m.id}/pdf` });
    }
  }
  for (const d of db.documents || []) {
    if (d.refKind !== kind || d.refId !== id || d.deletedAt) continue;
    out.push({ key: `att:${d.id}`, kind: 'attachment', type: d.label || 'Attachment', name: d.name, docNo: d.docNo, date: (d.at || '').slice(0, 10), refKind: d.refKind, refId: d.refId, by: d.by, at: d.at, file: `/documents/${d.id}/file`, size: d.size, mime: d.mime, id: d.id });
  }
  for (const ml of db.mails || []) {
    if (ml.ref?.kind !== kind || ml.ref?.id !== id || !mailVisible(req, ml)) continue;
    out.push({ key: `mail:${ml.id}`, kind: 'mail', type: 'Mail', name: ml.subject, docNo: ml.ref.docNo, date: (ml.createdAt || '').slice(0, 10), refKind: kind, refId: id, by: ml.createdBy, at: ml.sentAt || ml.createdAt, status: ml.status, mailId: ml.id, to: ml.to });
  }
  return out;
}

/** every document the user may see (Documents page) */
export function listDocuments(db, req, scope, q = {}) {
  const out = [];
  for (const r of db.requests) if (req.can('requests.view') && requestInScope(scope, r)) out.push({ key: `req:${r.id}`, kind: 'generated', type: 'Request', name: `Request ${r.docNo}`, docNo: r.docNo, date: r.date, refKind: 'request', refId: r.id, siteId: r.siteId, by: r.createdBy, at: r.createdAt, pdf: `/requests/${r.id}/pdf`, link: `/requests/${r.id}` });
  for (const m of db.movements) {
    if (m.type === 'Adjustment' || !canSeeMovement(req, scope, m)) continue;
    for (const d of docsOf(db, req, 'movement', m.id)) if (d.kind === 'generated') out.push({ ...d, siteId: m.siteId || null });
  }
  for (const d of db.documents || []) {
    if (d.deletedAt || !canSeeRef(db, req, scope, d.refKind, d.refId)) continue;
    out.push({ key: `att:${d.id}`, kind: 'attachment', type: d.label || 'Attachment', name: d.name, docNo: d.docNo, date: (d.at || '').slice(0, 10), refKind: d.refKind, refId: d.refId, by: d.by, at: d.at, file: `/documents/${d.id}/file`, size: d.size, mime: d.mime, id: d.id, link: d.refKind === 'request' ? `/requests/${d.refId}` : d.refKind === 'employee' ? `/employees/${d.refId}` : `/movement/${d.refId}` });
  }
  for (const ml of db.mails || []) {
    if (!mailVisible(req, ml) || !ml.ref) continue;
    if (ml.ref.kind === 'request' || ml.ref.kind === 'movement') if (!canSeeRef(db, req, scope, ml.ref.kind, ml.ref.id)) continue;
    out.push({ key: `mail:${ml.id}`, kind: 'mail', type: 'Mail', name: ml.subject, docNo: ml.ref.docNo, date: (ml.createdAt || '').slice(0, 10), refKind: ml.ref.kind, refId: ml.ref.id, by: ml.createdBy, at: ml.sentAt || ml.createdAt, status: ml.status, mailId: ml.id });
  }
  let list = out;
  if (q.kind) list = list.filter((d) => d.kind === q.kind);
  if (q.type) list = list.filter((d) => d.type === q.type);
  if (q.from) list = list.filter((d) => d.date >= q.from);
  if (q.to) list = list.filter((d) => d.date <= q.to);
  if (q.q) {
    const s = String(q.q).toLowerCase();
    list = list.filter((d) => [d.name, d.docNo, d.by, d.type].some((v) => String(v || '').toLowerCase().includes(s)));
  }
  return list.sort((a, b) => String(b.at || b.date).localeCompare(String(a.at || a.date)));
}

/** audit lines that mention a document number (who did what, when) */
export function auditFor(db, docNos) {
  const set = new Set(docNos.filter(Boolean));
  return (db.audit || []).filter((a) => set.has(a.entityId)).slice(0, 100);
}
