// Mail engine. Every mail the app produces is a record in db.mails (the Outbox and the Email log).
// Per mail type, Settings choose "draft" (default: waits in the Outbox for an admin to check and send) or "auto".
// Providers:
//   outbox  no sending from the server. The admin sends from the Outbox with Open in Outlook (mailto) or Copy,
//           then Mark as sent.
//   graph   POST /users/{MAIL_SENDER}/sendMail through Microsoft Graph (app-only, Mail.Send restricted to the shared
//           mailbox), with the PO / DC PDF attached. Retries on throttling; failures stay in the Outbox as Failed.
import { config } from './config.js';
import { graph } from './graph.js';
import { fmtDate, istDateTime } from './dates.js';
import { log } from './log.js';
import * as store from './store.js';
import { pdfFor, pdfName } from './pdf.js';
import { ROLE, permsOfRole, siteScope } from './perms.js';
import { track } from './bg.js';

export const MAIL_LABELS = {
  omApproval: 'Approval request to OP manager',
  storeRequest: 'Request to stores',
  dispatch: 'Dispatch notice with DC',
  vendorPo: 'Purchase order to vendor',
  approvalResult: 'Approval result to requester',
  rolDigest: 'Items reached reorder level (daily)',
  ackReminder: 'Reminder to acknowledge a DC',
  reminderDigest: 'Daily reminder digest',
};

const isEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s || '').trim());
const uniq = (list) => [...new Set(list.map((s) => String(s || '').trim().toLowerCase()).filter(isEmail))];
const itemText = (it) => (it ? `${it.name}${it.variant ? ` (${it.variant})` : ''} size ${it.size}` : 'Unknown item');
const appUrl = (db) => (db.settings.mail?.appUrl || config.appUrl || '').replace(/\/$/, '');
const link = (db, p) => (appUrl(db) ? `\n\nOpen in the app: ${appUrl(db)}${p}` : '');
const sign = (db) => `\n\nRegards,\n${db.settings.mail?.signature || 'Stores team'}\n${db.settings.companyName || ''}`;

// ---------- recipients from the masters ----------
export const omEmail = (db, name) => db.opManagers.find((o) => o.name === name)?.email || '';
export function requesterEmail(db, r) {
  if (!r) return '';
  if (isEmail(r.requesterEmail)) return r.requesterEmail;
  const u = db.users.find((x) => x.id === r.createdByUserId);
  return isEmail(u?.email) ? u.email : '';
}
// stores / help desk: the addresses in Settings plus every active non-admin user whose role processes requests
export const storekeeperEmails = (db) => uniq([...(db.settings.storekeeperEmails || []), ...db.users.filter((u) => u.active !== false && u.role !== ROLE.ADMIN && permsOfRole(db, u.role).has('requests.process')).map((u) => u.email)]);
// v4.1: mails that carry stock figures or prices (reorder digest, vendor PO) go only to people who may see stock:
// the addresses in Settings plus every active non-admin user whose role has stock.view (Store Manager by default)
export const stockEmails = (db) => uniq([...(db.settings.storekeeperEmails || []), ...db.users.filter((u) => u.active !== false && u.role !== ROLE.ADMIN && permsOfRole(db, u.role).has('stock.view')).map((u) => u.email)]);
const adminEmails = (db) => uniq(db.users.filter((u) => u.role === ROLE.ADMIN && u.active !== false).map((u) => u.email));
/** active non-admin users of a site who hold one of the permissions (approvers, supervisors who acknowledge) */
export function siteUsersWith(db, siteId, perm) {
  return uniq(db.users.filter((u) => {
    if (u.active === false || u.role === ROLE.ADMIN) return false;
    const p = permsOfRole(db, u.role);
    if (u.approver) p.add('requests.approve');
    if (!p.has(perm)) return false;
    const s = siteScope(db, u);
    return !s || s.has(siteId);
  }).map((u) => u.email));
}

function linesText(db, lines, field = 'qty') {
  const items = new Map(db.items.map((i) => [i.id, i]));
  return lines.map((l) => `  - ${itemText(items.get(l.itemId))}: ${l[field] ?? l.qty}`).join('\n');
}
const siteText = (db, x) => {
  const s = db.sites.find((y) => y.id === x.siteId);
  const c = (s?.contracts || []).find((y) => y.code === x.contractCode);
  return { site: s?.name || '', customer: s?.customerName || '', contract: c ? `${c.name} (${c.code})` : x.contractCode || '' };
};

// ---------- templates ----------
export const TEMPLATES = {
  omApproval(db, { request: r }) {
    const t = siteText(db, r);
    const approvers = uniq([omEmail(db, r.opManager), ...siteUsersWith(db, r.siteId, 'requests.approve')]);
    return {
      to: approvers.length ? approvers : adminEmails(db), cc: [],
      missing: !approvers.length ? `No approver e-mail for this site (OP manager "${r.opManager || 'not set'}" has none and no approver user is linked to the site), so it goes to the admins.` : '',
      subject: `Approval needed: uniform request ${r.docNo} for ${t.site}`,
      body: `Dear ${r.opManager || 'approver'},\n\nA uniform request needs your approval before the stores can issue it.\n\nRequest: ${r.docNo}\nDate: ${fmtDate(r.date)}\nSite: ${t.site}\nCustomer: ${t.customer}\nContract: ${t.contract}\nRequested by: ${[r.requesterName, r.requesterRole].filter(Boolean).join(', ')}\n\nItems:\n${linesText(db, r.lines)}\n\nPlease approve or reject it in the app (Approvals).${link(db, `/approvals`)}${sign(db)}`,
    };
  },
  storeRequest(db, { request: r }) {
    const t = siteText(db, r);
    const approved = r.approval?.state === 'Approved';
    return {
      to: storekeeperEmails(db), cc: approved ? [omEmail(db, r.opManager)] : [],
      missing: !storekeeperEmails(db).length ? 'No storekeeper e-mail. Add it in Settings > Mail.' : '',
      subject: `Uniform request ${r.docNo} for ${t.site}${approved ? ' (approved)' : ''}`,
      body: `Dear Stores team,\n\nPlease issue the uniforms below.${approved ? `\nApproved by ${r.approval.by} on ${istDateTime(r.approval.at)}.${r.approval.remark ? ` Remark: ${r.approval.remark}` : ''}` : ''}\n\nRequest: ${r.docNo}\nDate: ${fmtDate(r.date)}\nSite: ${t.site}\nCustomer: ${t.customer}\nContract: ${t.contract}\nOP manager: ${r.opManager || ''}\nRequested by: ${[r.requesterName, r.requesterRole].filter(Boolean).join(', ')}\n\nItems:\n${linesText(db, r.lines)}${r.remarks ? `\n\nRemarks: ${r.remarks}` : ''}${link(db, `/requests/${r.id}`)}${sign(db)}`,
    };
  },
  approvalResult(db, { request: r }) {
    const t = siteText(db, r);
    const ok = r.approval?.state === 'Approved';
    const to = requesterEmail(db, r);
    return {
      to: [to], cc: [omEmail(db, r.opManager)],
      missing: !to ? 'No requester e-mail on this request.' : '',
      subject: `Uniform request ${r.docNo} ${ok ? 'approved' : 'rejected'}`,
      body: `Dear ${r.requesterName || 'colleague'},\n\nYour uniform request ${r.docNo} for ${t.site} was ${ok ? 'approved' : 'rejected'} by ${r.approval?.by} on ${istDateTime(r.approval?.at)}.\n${ok ? (r.approval?.remark ? `Remark: ${r.approval.remark}\n` : '') + 'The stores team will issue it and you will get a dispatch notice with the delivery challan.' : `Reason: ${r.approval?.reason || ''}`}${link(db, `/requests/${r.id}`)}${sign(db)}`,
    };
  },
  dispatch(db, { movement: m }) {
    const t = siteText(db, m);
    const r = m.requestId ? db.requests.find((x) => x.id === m.requestId) : null;
    const req = requesterEmail(db, r) || (isEmail(m.requesterEmail) ? m.requesterEmail : '');
    const om = omEmail(db, m.opManager);
    const site = siteUsersWith(db, m.siteId, 'deliveries.acknowledge');
    return {
      to: uniq([req, om, ...site]), cc: storekeeperEmails(db),
      missing: !req && !om && !site.length ? 'No requester, OP manager or site supervisor e-mail for this delivery.' : '',
      subject: `Dispatched: DC ${m.docNo} for ${t.site}`,
      body: `Dear ${m.requesterName || 'colleague'},\n\nThe uniforms below were dispatched today. The delivery challan ${m.docNo} is attached.\n\nDC: ${m.docNo}\nDC date: ${fmtDate(m.date)}\nSite: ${t.site}\nContract: ${t.contract}\n${r ? `Request: ${r.docNo}\n` : ''}Delivery mode: ${m.deliveryMode || ''}${m.courierId ? `\nCourier / AWB: ${m.courierId}` : ''}\n\nItems:\n${linesText(db, m.lines)}\n\nOn receipt, please acknowledge the DC in the app (Deliveries > ${m.docNo} > Acknowledge receipt) and attach the signed copy.${link(db, `/movement/${m.id}`)}${sign(db)}`,
      // the site gets the copy without values; the transport copy with values travels with the goods
      attachments: [{ kind: 'movement', refId: m.id, name: pdfName(m, 'site'), variant: 'site' }],
    };
  },
  vendorPo(db, { movement: m }) {
    const v = db.vendors.find((x) => x.id === m.vendorId) || {};
    return {
      to: [v.email], cc: stockEmails(db),
      missing: !isEmail(v.email) ? `No e-mail for vendor "${v.name || ''}". Add it in Vendors.` : '',
      subject: `Purchase order ${m.docNo} from ${db.settings.companyName || 'us'}`,
      body: `Dear ${v.contact || v.name || 'Sir / Madam'},\n\nPlease find our purchase order ${m.docNo} attached.\n\nPO date: ${fmtDate(m.date)}${m.expectedDate ? `\nRequired by: ${fmtDate(m.expectedDate)}` : ''}\n\nItems:\n${linesText(db, m.lines)}\n\nPlease confirm the order and the delivery date, and quote the PO number on your invoice and delivery challan.${sign(db)}`,
      attachments: [{ kind: 'movement', refId: m.id, name: pdfName(m) }],
    };
  },
  ackReminder(db, { movement: m }) {
    const t = siteText(db, m);
    const to = uniq([...siteUsersWith(db, m.siteId, 'deliveries.acknowledge'), omEmail(db, m.opManager)]);
    return {
      to, cc: storekeeperEmails(db),
      missing: !to.length ? 'No site supervisor or OP manager e-mail for this site.' : '',
      subject: `Please acknowledge DC ${m.docNo} for ${t.site}`,
      body: `Dear colleague,\n\nDC ${m.docNo} dated ${fmtDate(m.date)} for ${t.site} was dispatched and is not yet acknowledged.\n\nItems:\n${linesText(db, m.lines)}\n\nPlease confirm receipt in the app and attach the signed challan.${link(db, `/movement/${m.id}`)}${sign(db)}`,
    };
  },
  reminderDigest(db, { user, digest }) {
    return {
      to: [user.email], cc: [],
      missing: !isEmail(user.email) ? `User ${user.name} has no e-mail address.` : '',
      subject: `Uniforms: ${digest.count} open reminder${digest.count > 1 ? 's' : ''}${digest.high ? ` (${digest.high} urgent)` : ''}`,
      body: `Good morning ${user.name},\n\nThese need your attention today:\n\n${digest.body}\n\nOpen the Reminders page to act, snooze or dismiss.${link(db, '/reminders')}${sign(db)}`,
    };
  },
  rolDigest(db, { list }) {
    const rows = list.rows;
    const s = list.summary;
    const body = rows.length
      ? list.groups.map((g) => `${g.vendorName}:\n${g.lines.map((r) => `  - ${r.name}${r.variant ? ` (${r.variant})` : ''} size ${r.size}: available ${r.available}, on order ${r.onOrder}, reorder level ${r.reorderLevel}, suggested ${r.suggestedQty}`).join('\n')}`).join('\n\n')
      : 'No item is at or below its reorder level.';
    return {
      to: uniq([...adminEmails(db), ...stockEmails(db)]), cc: [],
      missing: !adminEmails(db).length && !stockEmails(db).length ? 'No admin or Store Manager e-mail.' : '',
      subject: `Items reached reorder level: ${s.count} SKUs (${s.stockouts} out of stock)`,
      body: `Good morning,\n\n${s.count} SKUs are at or below their reorder level and have no open purchase order. ${s.stockouts} are out of stock. ${s.covered} more already have an open PO.\n\n${body}\n\nCreate the draft POs from the Reorder page.${link(db, '/reorder')}${sign(db)}`,
    };
  },
};

// ---------- queue / send ----------
let onSentHook = () => {};
export const setOnSent = (fn) => (onSentHook = fn);

/** create a mail of a type from its template; auto-sends if that type is set to auto and Graph is configured */
export function createMail(db, type, ctx, ref, user) {
  const t = TEMPLATES[type](db, ctx);
  // Auto-send is the default; only a type an admin set to Draft first waits in the Outbox
  const mode = db.settings.mail?.types?.[type]?.mode === 'draft' ? 'draft' : 'auto';
  const now = new Date().toISOString();
  // idempotent: the same mail for the same document within 2 minutes (a double click, a retried request) is not made twice
  const twoMin = new Date(Date.now() - 120e3).toISOString();
  const dup = (db.mails || []).find((x) => x.type === type && x.ref?.id === ref?.id && x.ref?.kind === ref?.kind && x.subject === t.subject && x.body === t.body && x.status !== 'Discarded' && x.createdAt > twoMin);
  if (dup) return dup;
  const mail = {
    id: store.nextId('ML'), type, status: 'Draft', mode,
    to: uniq(t.to), cc: uniq(t.cc).filter((x) => !uniq(t.to).includes(x)), subject: t.subject, body: t.body, attachments: t.attachments || [],
    ref: ref || null, warning: t.missing || '', createdAt: now, createdBy: user?.name || 'system', attempts: 0, history: [{ at: now, by: user?.name || 'system', what: 'Created' }],
  };
  db.mails ||= [];
  db.mails.unshift(mail);
  if (db.mails.length > 3000) db.mails.length = 3000;
  if (mode === 'auto') {
    if (config.mailProvider !== 'graph') mail.warning = [mail.warning, 'Auto-send is on, but this server has no mail provider (MAIL_PROVIDER=outbox), so it waits here.'].filter(Boolean).join(' ');
    else if (!mail.to.length) mail.warning ||= 'No recipient, so it was not sent.';
    else {
      mail.status = 'Queued';
      mail.queuedBy = user?.name || '';
      if (store.isServerless()) afterCommit.push(mail.id);
      else track(new Promise((res) => setImmediate(res)).then(() => sendMail(store.get(), mail.id, user || null)));
    }
  }
  return mail;
}

async function attachmentsFor(db, mail) {
  const out = [];
  for (const a of mail.attachments || []) {
    if (a.kind !== 'movement') continue;
    const m = db.movements.find((x) => x.id === a.refId);
    if (!m) continue;
    const buf = await pdfFor(db, m, { variant: a.variant });
    out.push({ name: a.name || pdfName(m, a.variant), buffer: buf });
  }
  return out;
}

// In serverless mode an auto mail is sent only after the request's data is safely written, so a request
// that is run again after an ETag conflict never sends a mail twice. The Functions adapter takes this list.
let afterCommit = [];
export const queueAfterCommit = (id) => afterCommit.push(id);
export const takeQueued = () => {
  const l = afterCommit;
  afterCommit = [];
  return l;
};

/** send through Graph; returns { ok, error } and does not change the database */
export async function deliver(db, mail) {
  if (config.mailProvider !== 'graph') throw Object.assign(new Error('This server cannot send mail (MAIL_PROVIDER=outbox). Use Open in Outlook or Copy, then Mark as sent.'), { status: 400 });
  if (!config.mailSender) throw Object.assign(new Error('MAIL_SENDER (the shared mailbox) is not set.'), { status: 400 });
  if (!mail.to.length) throw Object.assign(new Error('Add at least one recipient.'), { status: 400 });
  try {
    const files = await attachmentsFor(db, mail);
    await graph(`/users/${encodeURIComponent(config.mailSender)}/sendMail`, {
      method: 'POST',
      body: {
        message: {
          subject: mail.subject,
          body: { contentType: 'Text', content: mail.body },
          toRecipients: mail.to.map((a) => ({ emailAddress: { address: a } })),
          ccRecipients: mail.cc.map((a) => ({ emailAddress: { address: a } })),
          attachments: files.map((f) => ({ '@odata.type': '#microsoft.graph.fileAttachment', name: f.name, contentType: 'application/pdf', contentBytes: f.buffer.toString('base64') })),
        },
        saveToSentItems: true,
      },
    });
    for (const f of files) track(store.saveDocument(f.name, f.buffer));
    log.info('mail sent', { id: mail.id, type: mail.type, to: mail.to.length });
    return { ok: true };
  } catch (e) {
    const error = String(e.message || e).slice(0, 500);
    log.error('mail send failed', { id: mail.id, error });
    return { ok: false, error };
  }
}

/** record the outcome of deliver() on the mail (re-applied after a reload if the write conflicts) */
export function applyResult(db, id, result, user) {
  const mail = db.mails.find((x) => x.id === id);
  if (!mail || mail.status === 'Sent') return mail;
  mail.attempts = (mail.attempts || 0) + 1;
  if (result.ok) markDone(db, mail, user, 'Microsoft Graph');
  else {
    mail.status = 'Failed';
    mail.error = result.error;
    mail.history.push({ at: new Date().toISOString(), by: user?.name || 'system', what: `Send failed: ${result.error}` });
  }
  store.save();
  return mail;
}

export async function sendMail(db, id, user) {
  const mail = db.mails.find((x) => x.id === id);
  if (!mail) throw Object.assign(new Error('Mail not found'), { status: 404 });
  const result = await deliver(db, mail);
  applyResult(db, id, result, user);
  if (!result.ok) throw Object.assign(new Error(`Could not send: ${result.error}`), { status: 502 });
  return mail;
}

function markDone(db, mail, user, method) {
  const now = new Date().toISOString();
  mail.status = 'Sent';
  mail.method = method;
  mail.sentAt = now;
  mail.sentBy = user?.name || 'system';
  mail.error = '';
  mail.history.push({ at: now, by: mail.sentBy, what: `Sent (${method})` });
  onSentHook(db, mail, user);
}

/** sent outside the app (Outlook via mailto, or copied) */
export function markSent(db, id, user, method = 'Marked as sent') {
  const mail = db.mails.find((x) => x.id === id);
  if (!mail) throw Object.assign(new Error('Mail not found'), { status: 404 });
  if (mail.status === 'Sent') throw Object.assign(new Error('This mail is already sent.'), { status: 400 });
  markDone(db, mail, user, method);
  return mail;
}
