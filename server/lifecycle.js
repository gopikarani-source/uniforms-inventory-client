// Life cycle of requests, DCs, returns and POs: one ordered list of steps per record (who, when, status),
// the current stage, ageing and the SLA state against the targets in Settings > SLA.
//
// Request:  Raised -> (Approved) -> Accepted by stores -> DC created -> Dispatched -> Delivered -> Acknowledged -> Closed
// DC:       Created -> Dispatched -> Delivered -> Acknowledged by site
// Return:   Raised by site -> Received in stores
// PO:       Created -> Ordered / mailed -> GRN(s) -> Fully received
import { localDate, daysBetween } from './dates.js';
import { DELIVERY_OUT } from './stock.js';

const HOUR = 3600e3;
export const slaOf = (db) => ({ approvalHours: 24, acceptHours: 24, dispatchDays: 2, ackDays: 3, returnDays: 3, poGraceDays: 0, joinerLeadDays: 7, budgetWarnPct: 90, ...(db.settings.sla || {}) });

const ts = (x) => (x ? new Date(x.length === 10 ? `${x}T12:00:00+05:30` : x).getTime() : null);
/** SLA state for a deadline: ok | soon (last quarter of the window) | breach */
function slaState(startIso, hours, now = Date.now()) {
  const start = ts(startIso);
  if (!start || !(hours >= 0)) return null;
  const due = start + hours * HOUR;
  const state = now > due ? 'breach' : now > due - hours * HOUR * 0.25 ? 'soon' : 'ok';
  return { state, dueAt: new Date(due).toISOString(), overdueHours: now > due ? Math.round((now - due) / HOUR) : 0 };
}

/**
 * does this DC wait for the site to acknowledge it? Only DCs made in v4 or later: history from before v4, imports and
 * sample data are taken as received (they were never asked for an acknowledgement).
 */
export function awaitingAck(db, m) {
  if (m.type !== 'Delivery' || !DELIVERY_OUT.includes(m.status) || m.ack) return false;
  if (m.demo || m.source === 'import' || m.source === 'antigravity' || m.source === 'history') return false;
  const since = db.meta?.v4Since;
  return !since || String(m.createdAt || m.date) >= since;
}
const ackDone = (db, m) => !!m.ack || (DELIVERY_OUT.includes(m.status) && !awaitingAck(db, m));

const step = (key, label, done, at, by, detail = '', extra = {}) => ({ key, label, done: !!done, at: at || null, by: by || '', detail, ...extra });

/** DCs of a request, with their acknowledgement state */
function dcsOf(db, r) {
  return db.movements.filter((m) => m.type === 'Delivery' && m.requestId === r.id && m.status !== 'Cancelled');
}

/**
 * stage, steps and SLA of a request. `f` is the request with fulfilment (requests.withFulfilment).
 */
export function requestLifecycle(db, f) {
  const sla = slaOf(db);
  const dcs = dcsOf(db, f);
  const ap = f.approval || { state: 'NotRequired' };
  const dispatched = dcs.filter((m) => DELIVERY_OUT.includes(m.status));
  const delivered = dcs.filter((m) => m.status === 'Delivered');
  const acked = dcs.filter((m) => ackDone(db, m));
  const full = f.requestedQty > 0 && f.fulfilledQty >= f.requestedQty;
  const first = (list, key) => list.map((m) => m[key]).filter(Boolean).sort()[0] || null;
  const last = (list, key) => list.map((m) => m[key]).filter(Boolean).sort().slice(-1)[0] || null;
  const allAcked = full && dcs.length > 0 && acked.length === dcs.length;
  const steps = [step('raised', 'Raised', true, f.createdAt, f.createdBy, f.kind && f.kind !== 'Replenishment' ? f.kind : '')];
  if (ap.required) steps.push(step('approved', ap.state === 'Rejected' ? 'Rejected' : 'Approved', ap.state === 'Approved', ap.at, ap.by, ap.state === 'Rejected' ? ap.reason : ap.remark || '', { failed: ap.state === 'Rejected' }));
  steps.push(
    step('accepted', 'Accepted by stores', !!f.accepted || dcs.length > 0, f.accepted?.at || first(dcs, 'createdAt'), f.accepted?.by || dcs[0]?.createdBy, f.accepted?.remark || ''),
    step('dc', 'DC created', dcs.length > 0, first(dcs, 'createdAt'), dcs[0]?.createdBy, dcs.map((m) => m.docNo).join(', ')),
    step('dispatched', 'Dispatched', full ? dispatched.length === dcs.length && dcs.length > 0 : false, last(dispatched, 'dispatchedAt') || first(dispatched, 'date'), dispatched[0]?.dispatchedBy || '', dispatched.length ? `${dispatched.length} of ${dcs.length} DC` : '', { partial: dispatched.length > 0 && !(full && dispatched.length === dcs.length) }),
    step('delivered', 'Delivered', full && delivered.length === dcs.length && dcs.length > 0, last(delivered, 'deliveredOn'), '', delivered.length ? `${delivered.length} of ${dcs.length} DC` : '', { partial: delivered.length > 0 && !(full && delivered.length === dcs.length) }),
    step('acknowledged', 'Acknowledged by site', allAcked, last(acked.map((m) => m.ack || { at: m.deliveredOn || m.date }), 'at'), acked[acked.length - 1]?.ack?.by || '', acked.length ? `${acked.length} of ${dcs.length} DC` : '', { partial: acked.length > 0 && !allAcked }),
    step('closed', 'Closed', allAcked, allAcked ? last(acked.map((m) => m.ack || { at: m.deliveredOn || m.date }), 'at') : null, ''),
  );
  let stage;
  if (f.cancelled) stage = 'Cancelled';
  else if (ap.state === 'Rejected') stage = 'Rejected';
  else if (ap.state === 'Pending') stage = 'Awaiting approval';
  else if (allAcked) stage = 'Closed';
  else if (full && delivered.length === dcs.length && dcs.length) stage = 'Delivered';
  else if (full && dispatched.length === dcs.length && dcs.length) stage = 'Dispatched';
  else if (dcs.length) stage = f.fulfilledQty < f.requestedQty ? 'Partly issued' : 'DC created';
  else if (f.accepted) stage = 'Accepted';
  else stage = ap.state === 'Approved' ? 'Approved' : 'Raised';

  // SLA for the step that is waiting
  let sla_ = null;
  let waitingOn = '';
  if (stage === 'Awaiting approval') { sla_ = slaState(f.createdAt, sla.approvalHours); waitingOn = 'Approver'; }
  else if (stage === 'Raised' || stage === 'Approved') { sla_ = slaState(ap.at || f.createdAt, sla.acceptHours); waitingOn = 'Stores'; }
  else if (stage === 'Accepted' || stage === 'DC created' || stage === 'Partly issued') { sla_ = slaState(f.accepted?.at || f.createdAt, sla.dispatchDays * 24); waitingOn = 'Stores'; }
  else if (stage === 'Dispatched' || stage === 'Delivered') { sla_ = slaState(last(dispatched, 'dispatchedAt') || last(dispatched, 'date'), sla.ackDays * 24); waitingOn = 'Site'; }
  const open = !['Cancelled', 'Rejected', 'Closed'].includes(stage);
  const ageDays = daysBetween(String(f.date || localDate()).slice(0, 10), localDate());
  return { stage, steps, sla: open ? sla_ : null, waitingOn: open ? waitingOn : '', ageDays: open ? ageDays : null, closedAt: allAcked ? last(acked.map((m) => m.ack || { at: m.deliveredOn || m.date }), 'at') : null };
}

/** steps of a movement (DC / Return / PO / Adjustment) */
export function movementLifecycle(db, m) {
  const sla = slaOf(db);
  const steps = [];
  let s = null;
  let stage = m.status;
  if (m.type === 'Delivery') {
    const out = DELIVERY_OUT.includes(m.status);
    steps.push(
      step('created', 'DC created', true, m.createdAt, m.createdBy),
      step('dispatched', 'Dispatched', out, m.dispatchedAt || (out ? m.date : null), m.dispatchedBy || '', [m.deliveryMode, m.vehicleNo, m.courierId].filter(Boolean).join(' . ')),
      step('delivered', 'Delivered', m.status === 'Delivered', m.deliveredOn, m.deliveredBy || ''),
      step('acknowledged', 'Acknowledged by site', !!m.ack, m.ack?.at, m.ack?.by, m.ack ? `Received ${m.ack.date || ''}${m.ack.receivedBy ? ` by ${m.ack.receivedBy}` : ''}` : ''),
    );
    if (m.status === 'Cancelled') stage = 'Cancelled';
    else if (m.ack) stage = 'Acknowledged';
    if (m.status === 'Pending') s = slaState(m.createdAt, sla.dispatchDays * 24);
    else if (awaitingAck(db, m)) s = slaState(m.dispatchedAt || m.date, sla.ackDays * 24);
  } else if (m.type === 'Return') {
    steps.push(
      step('raised', m.status === 'Pending' ? 'Raised by site' : 'Return recorded', true, m.createdAt, m.createdBy, m.reason || ''),
      step('received', 'Received in stores', m.status === 'Received', m.receivedAt || (m.status === 'Received' ? m.date : null), m.receivedBy || '', m.condition || ''),
    );
    if (m.status === 'Pending') s = slaState(m.createdAt, sla.returnDays * 24);
  } else if (m.type === 'Purchase') {
    const recs = m.receipts || [];
    steps.push(
      step('created', m.rol ? 'Raised from reorder list' : 'PO created', true, m.createdAt, m.createdBy),
      step('ordered', 'Ordered / mailed', ['Ordered', 'Partial', 'Received'].includes(m.status), m.mailedAt || m.orderedAt, ''),
      ...recs.map((g) => step(`grn-${g.grnNo}`, `GRN ${g.grnNo}`, true, g.createdAt || g.date, g.by, `${g.lines.reduce((a, l) => a + (Number(l.qty) || 0), 0)} pcs`)),
      step('received', 'Fully received', m.status === 'Received', m.receivedOn, ''),
    );
    if (['Ordered', 'Partial'].includes(m.status) && m.expectedDate) s = slaState(m.expectedDate, (sla.poGraceDays + 1) * 24);
  } else {
    steps.push(step('posted', 'Posted', m.status !== 'Cancelled', m.createdAt, m.createdBy, m.reason || ''));
  }
  if (m.status === 'Cancelled') steps.push(step('cancelled', 'Cancelled', true, m.cancelledAt || m.updatedAt, m.cancelledBy || m.updatedBy || '', '', { failed: true }));
  const open = m.status !== 'Cancelled' && !(m.type === 'Delivery' && (m.ack || (DELIVERY_OUT.includes(m.status) && !awaitingAck(db, m)))) && !(m.type === 'Return' && m.status === 'Received') && !(m.type === 'Purchase' && m.status === 'Received') && m.type !== 'Adjustment';
  return { stage, steps, sla: open ? s : null, ageDays: open ? daysBetween(m.date, localDate()) : null };
}

/** append to a record's own history (shown in the document trail) */
export function note(rec, user, what, detail = '') {
  rec.history ||= [];
  rec.history.push({ at: new Date().toISOString(), by: user?.name || 'system', what, ...(detail ? { detail } : {}) });
  if (rec.history.length > 200) rec.history.splice(0, rec.history.length - 200);
}
