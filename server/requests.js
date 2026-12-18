// Uniform requests from sites. Fulfilment is derived from the deliveries (DCs) linked to the request,
// so cancelling a delivery automatically reverses its fulfilment.
import { movementTotals } from './stock.js';

export const REQUEST_CHANNELS = ['Mail', 'WhatsApp', 'Direct', 'Phone', 'App'];
export const REQUEST_KINDS = ['Replenishment', 'New joiner', 'Replacement'];
// statuses that are waiting for the store (a DC can be issued)
export const OPEN_FOR_STORE = ['Pending', 'Approved', 'Partial'];
export const isOpen = (status) => OPEN_FOR_STORE.includes(status) || status === 'Pending OM Approval';

/** does a request for this site need OM approval? per-customer override, else the global default */
export function approvalRequired(db, siteId) {
  const site = db.sites.find((s) => s.id === siteId);
  const cust = site && db.customers.find((c) => c.code === site.customerCode);
  const mode = cust?.approvalMode && cust.approvalMode !== 'Inherit' ? cust.approvalMode : db.settings.approvalDefault || 'Optional';
  return { required: mode === 'Mandatory', mode, source: cust?.approvalMode && cust.approvalMode !== 'Inherit' ? `customer ${cust.name}` : 'global default' };
}

export function linkedDeliveries(db, requestId) {
  return db.movements.filter((m) => m.type === 'Delivery' && m.requestId === requestId);
}

export function withFulfilment(db, r) {
  const dcs = linkedDeliveries(db, r.id);
  const done = new Map();
  for (const m of dcs) {
    if (m.status === 'Cancelled') continue;
    for (const l of m.lines) done.set(l.itemId, (done.get(l.itemId) || 0) + (Number(l.qty) || 0));
  }
  // issued quantity of an item is shared out over the request lines of that item in order (one line per employee)
  const left = new Map(done);
  const lines = r.lines.map((l) => {
    const fulfilled = Math.min(Number(l.qty) || 0, left.get(l.itemId) || 0);
    left.set(l.itemId, (left.get(l.itemId) || 0) - fulfilled);
    return { ...l, fulfilled, remaining: Math.max(0, (Number(l.qty) || 0) - fulfilled) };
  });
  const requestedQty = lines.reduce((a, l) => a + (Number(l.qty) || 0), 0);
  const fulfilledQty = lines.reduce((a, l) => a + l.fulfilled, 0);
  const ap = r.approval || { state: 'NotRequired' };
  let status = 'Pending';
  if (r.cancelled) status = 'Cancelled';
  else if (fulfilledQty >= requestedQty && requestedQty > 0) status = 'Fulfilled';
  else if (fulfilledQty > 0) status = 'Partial';
  else if (ap.state === 'Pending') status = 'Pending OM Approval';
  else if (ap.state === 'Rejected') status = 'Rejected';
  else if (ap.state === 'Approved') status = 'Approved';
  const amount = lines.reduce((a, l) => a + (Number(l.qty) || 0) * (Number(l.unitPrice) || 0), 0);
  return {
    ...r, lines, status, requestedQty, fulfilledQty, remainingQty: requestedQty - fulfilledQty, amount,
    deliveries: dcs.map((m) => ({ id: m.id, docNo: m.docNo, date: m.date, status: m.status, ...movementTotals(m) })),
  };
}

export function validateRequest(db, body) {
  if (!body.date) return 'Date is required.';
  if (!body.siteId || !db.sites.some((s) => s.id === body.siteId)) return 'Please choose a site.';
  if (body.channel && !REQUEST_CHANNELS.includes(body.channel)) return 'Unknown request channel.';
  if (body.kind && !REQUEST_KINDS.includes(body.kind)) return 'Unknown request type.';
  if (body.joiningDate && !/^\d{4}-\d{2}-\d{2}$/.test(body.joiningDate)) return 'Joining date is not a valid date.';
  if (body.kind === 'New joiner' && !body.joiningDate) return 'Enter the joining date for a new-joiner request.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(body.date))) return 'Date is not a valid date.';
  if ((body.lines || []).some((l) => Number(l.qty) > 0 && !Number.isInteger(Number(l.qty)))) return 'Quantities must be whole numbers.';
  const emps = new Set(db.employees.map((e) => e.id));
  if ((body.lines || []).some((l) => l.employeeId && !emps.has(l.employeeId))) return 'One of the employees no longer exists.';
  const lines = (body.lines || []).filter((l) => l.itemId && Number(l.qty) > 0);
  if (!lines.length) return 'Add at least one item with a quantity.';
  const ids = new Set(db.items.map((i) => i.id));
  if (lines.some((l) => !ids.has(l.itemId))) return 'One of the items no longer exists.';
  return null;
}

export function cleanRequest(db, body) {
  const items = new Map(db.items.map((i) => [i.id, i]));
  const merged = new Map();
  for (const l of body.lines || []) {
    if (!l.itemId || !(Number(l.qty) > 0)) continue;
    const key = `${l.itemId}|${l.employeeId || ''}`;
    const cur = merged.get(key);
    if (cur) cur.qty += Number(l.qty);
    // the rate is always the item master rate at the time of the request
    else merged.set(key, { itemId: l.itemId, qty: Number(l.qty), unitPrice: Number(items.get(l.itemId)?.unitPrice) || 0, ...(l.employeeId ? { employeeId: l.employeeId } : {}) });
  }
  const keep = ['date', 'siteId', 'customerCode', 'contractCode', 'opManager', 'requesterName', 'requesterRole', 'requesterEmail', 'channel', 'reference', 'remarks', 'kind', 'joiningDate', 'neededBy'];
  const out = {};
  for (const k of keep) if (body[k] !== undefined) out[k] = typeof body[k] === 'string' ? body[k].slice(0, 1000) : body[k];
  out.kind ||= 'Replenishment';
  out.lines = [...merged.values()];
  return out;
}
