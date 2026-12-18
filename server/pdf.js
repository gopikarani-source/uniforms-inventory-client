// Server-side PDFs for the Purchase Order and the Delivery Challan (pdfkit).
// The whole layout is in this one module: LAYOUT holds sizes and positions, and the two builders at the bottom
// (purchaseOrderPdf, deliveryChallanPdf) decide what goes where. Header, address, GSTIN, logo, PO terms,
// DC declaration and signature labels come from Settings.
import PDFDocument from 'pdfkit';
import { fmtDate, istDateTime } from './dates.js';
import { movementTotals } from './stock.js';

const LAYOUT = {
  size: 'A4',
  margin: 40,
  font: 'Helvetica',
  bold: 'Helvetica-Bold',
  base: 9,
  title: 15,
  company: 14,
  logoMaxW: 90,
  logoMaxH: 50,
  rowH: 16,
  line: '#999999',
  head: '#eeeeee',
};

// Helvetica has no rupee sign, so amounts are printed as Rs. 1,234
const inr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2, minimumFractionDigits: 0 });
const rs = (v) => `Rs. ${inr.format(Number(v) || 0)}`;

function collect(doc) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}

function logoBuffer(dataUrl) {
  const m = /^data:image\/(png|jpe?g);base64,(.+)$/i.exec(dataUrl || '');
  return m ? Buffer.from(m[2], 'base64') : null;
}

function header(doc, s, title, docNo) {
  const L = LAYOUT;
  const x = L.margin;
  const w = doc.page.width - 2 * L.margin;
  let textX = x;
  const logo = logoBuffer(s.pdf?.logo);
  if (logo) {
    try {
      doc.image(logo, x, L.margin, { fit: [L.logoMaxW, L.logoMaxH] });
      textX = x + L.logoMaxW + 10;
    } catch {
      /* unreadable image: skip it */
    }
  }
  doc.font(L.bold).fontSize(L.company).text(s.companyName || 'Company name', textX, L.margin, { width: w - (textX - x) - 160 });
  doc.font(L.font).fontSize(L.base);
  if (s.companyAddress) doc.text(s.companyAddress, { width: w - (textX - x) - 160 });
  const contact = [s.companyPhone && `Phone ${s.companyPhone}`, s.companyEmail].filter(Boolean).join('   ');
  if (contact) doc.text(contact);
  if (s.companyGstin) doc.font(L.bold).text(`GSTIN: ${s.companyGstin}`).font(L.font);
  doc.font(L.bold).fontSize(L.title).text(title, x + w - 160, L.margin, { width: 160, align: 'right' });
  doc.font(L.font).fontSize(L.base + 1).text(docNo, x + w - 160, L.margin + 20, { width: 160, align: 'right' });
  const y = Math.max(doc.y, L.margin + L.logoMaxH) + 8;
  doc.moveTo(x, y).lineTo(x + w, y).strokeColor('#333333').lineWidth(1).stroke();
  doc.y = y + 8;
}

// two columns of label / value pairs
function infoBlock(doc, left, right) {
  const L = LAYOUT;
  const x = L.margin;
  const colW = (doc.page.width - 2 * L.margin) / 2;
  const startY = doc.y;
  const draw = (pairs, cx) => {
    let y = startY;
    for (const [k, v] of pairs) {
      if (!v) continue;
      doc.font(L.bold).fontSize(L.base).text(k, cx, y, { width: 95 });
      doc.font(L.font).text(String(v), cx + 95, y, { width: colW - 105 });
      y = Math.max(doc.y, y + 12) + 2;
    }
    return y;
  };
  const y1 = draw(left, x);
  const y2 = draw(right, x + colW);
  doc.y = Math.max(y1, y2) + 6;
}

function table(doc, cols, rows, totals) {
  const L = LAYOUT;
  const x0 = L.margin;
  const w = doc.page.width - 2 * L.margin;
  const widths = cols.map((c) => c.w * w);
  const drawRow = (cells, opts = {}) => {
    const y = doc.y;
    const h = Math.max(L.rowH, ...cells.map((c, i) => doc.font(opts.bold ? L.bold : L.font).fontSize(L.base).heightOfString(String(c ?? ''), { width: widths[i] - 8 }) + 6));
    if (y + h > doc.page.height - L.margin - 120) {
      doc.addPage();
      doc.y = L.margin;
      if (!opts.header) drawRow(cols.map((c) => c.label), { bold: true, fill: L.head, header: true });
      return drawRow(cells, opts);
    }
    if (opts.fill) doc.rect(x0, y, w, h).fill(opts.fill).fillColor('black');
    let x = x0;
    cells.forEach((c, i) => {
      doc.font(opts.bold ? L.bold : L.font).fontSize(L.base).fillColor('black').text(String(c ?? ''), x + 4, y + 3, { width: widths[i] - 8, align: cols[i].align || 'left' });
      x += widths[i];
    });
    doc.rect(x0, y, w, h).strokeColor(L.line).lineWidth(0.5).stroke();
    let gx = x0;
    for (const wi of widths.slice(0, -1)) {
      gx += wi;
      doc.moveTo(gx, y).lineTo(gx, y + h).stroke();
    }
    doc.y = y + h;
  };
  drawRow(cols.map((c) => c.label), { bold: true, fill: L.head, header: true });
  rows.forEach((r) => drawRow(r));
  if (Array.isArray(totals)) {
    const extra = Array.isArray(totals[0]) ? totals : [totals];
    for (const row of extra) drawRow(row, { bold: true });
  }
  doc.moveDown(0.8);
}

function paragraph(doc, heading, text) {
  if (!text) return;
  const L = LAYOUT;
  doc.font(L.bold).fontSize(L.base).text(heading, L.margin, doc.y, { width: doc.page.width - 2 * L.margin });
  doc.font(L.font).fontSize(L.base).text(text, { width: doc.page.width - 2 * L.margin });
  doc.moveDown(0.8);
}

function signatures(doc, labels) {
  const L = LAYOUT;
  const list = (labels || []).filter(Boolean);
  if (!list.length) return;
  const w = doc.page.width - 2 * L.margin;
  let y = Math.max(doc.y + 30, doc.page.height - L.margin - 70);
  if (doc.y + 70 > doc.page.height - L.margin) {
    doc.addPage();
    y = L.margin + 40;
  }
  const colW = w / list.length;
  list.forEach((label, i) => {
    const x = L.margin + i * colW;
    doc.moveTo(x + 10, y).lineTo(x + colW - 10, y).strokeColor('#333333').lineWidth(0.7).stroke();
    doc.font(L.font).fontSize(L.base).text(label, x + 10, y + 4, { width: colW - 20, align: 'center' });
  });
}

function footer(doc, note) {
  const L = LAYOUT;
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc.font(L.font).fontSize(7).fillColor('#666666').text(`${note}   Page ${i + 1} of ${range.count}`, L.margin, doc.page.height - L.margin + 10, { width: doc.page.width - 2 * L.margin, align: 'center', lineBreak: false });
    doc.fillColor('black');
  }
}

const itemText = (it) => (it ? `${it.name}${it.variant ? ` (${it.variant})` : ''}` : '');
const newDoc = (title) => new PDFDocument({ size: LAYOUT.size, margin: LAYOUT.margin, bufferPages: true, info: { Title: title, Producer: 'Uniforms Inventory' } });

export async function purchaseOrderPdf(db, m) {
  const s = db.settings;
  const vendor = db.vendors.find((v) => v.id === m.vendorId) || {};
  const items = new Map(db.items.map((i) => [i.id, i]));
  const doc = newDoc(`Purchase Order ${m.docNo}`);
  header(doc, s, 'PURCHASE ORDER', m.docNo);
  infoBlock(
    doc,
    [['Vendor', vendor.name], ['Contact', vendor.contact], ['Phone', vendor.phone], ['Email', vendor.email], ['Vendor GSTIN', vendor.gst]],
    [['PO number', m.docNo], ['PO date', fmtDate(m.date)], ['Expected by', fmtDate(m.expectedDate)], ['Status', m.status], ['Reference', m.reference || m.externalNo]],
  );
  const t = movementTotals(m);
  table(
    doc,
    [{ label: '#', w: 0.05 }, { label: 'SKU', w: 0.11 }, { label: 'Item', w: 0.37 }, { label: 'Size', w: 0.09 }, { label: 'Qty', w: 0.1, align: 'right' }, { label: 'Rate', w: 0.13, align: 'right' }, { label: 'Amount', w: 0.15, align: 'right' }],
    m.lines.map((l, i) => {
      const it = items.get(l.itemId);
      return [i + 1, it?.sku || '', itemText(it), it?.size || '', l.qty, rs(l.unitPrice), rs((Number(l.qty) || 0) * (Number(l.unitPrice) || 0))];
    }),
    ['', '', 'Total', '', t.totalQty, '', rs(t.totalAmount)],
  );
  if (m.remarks) paragraph(doc, 'Remarks', m.remarks);
  paragraph(doc, 'Terms and conditions', s.pdf?.poTerms);
  signatures(doc, s.pdf?.poSignatures);
  footer(doc, `${s.companyName || ''} . Generated ${istDateTime()}`);
  return collect(doc);
}


// GST state codes (first two digits of a GSTIN) for the place of supply on the challan
const STATES = {
  '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan',
  '09': 'Uttar Pradesh', 10: 'Bihar', 11: 'Sikkim', 12: 'Arunachal Pradesh', 13: 'Nagaland', 14: 'Manipur', 15: 'Mizoram', 16: 'Tripura', 17: 'Meghalaya', 18: 'Assam',
  19: 'West Bengal', 20: 'Jharkhand', 21: 'Odisha', 22: 'Chhattisgarh', 23: 'Madhya Pradesh', 24: 'Gujarat', 26: 'Dadra and Nagar Haveli and Daman and Diu', 27: 'Maharashtra',
  29: 'Karnataka', 30: 'Goa', 31: 'Lakshadweep', 32: 'Kerala', 33: 'Tamil Nadu', 34: 'Puducherry', 35: 'Andaman and Nicobar Islands', 36: 'Telangana', 37: 'Andhra Pradesh', 38: 'Ladakh',
};
export const stateOfGstin = (g) => {
  const code = String(g || '').slice(0, 2);
  return STATES[code] || STATES[Number(code)] ? `${STATES[code] || STATES[Number(code)]} (${code})` : '';
};
export const placeOfSupply = (db, site, m) => m?.placeOfSupply || site?.state || stateOfGstin(site?.gstin) || db.settings.dc?.companyState || stateOfGstin(db.settings.companyGstin) || '';

/**
 * Delivery challan (CGST Rule 55): consignor and consignee with GSTIN, place of supply, number and date, HSN, quantity,
 * UOM, taxable value, transport details and signatures.
 *   variant 'value'  transport / audit copy with rate and value (the copy that travels with the goods)
 *   variant 'site'   site copy without rates and values
 */
export async function deliveryChallanPdf(db, m, { variant } = {}) {
  const s = db.settings;
  const dc = s.dc || {};
  const withValue = (variant || (dc.showAmount === false ? 'site' : 'value')) === 'value';
  const site = db.sites.find((x) => x.id === m.siteId) || {};
  const contract = (site.contracts || []).find((c) => c.code === m.contractCode);
  const items = new Map(db.items.map((i) => [i.id, i]));
  const emp = new Map(db.employees.map((e) => [e.id, e]));
  const req = m.requestId ? db.requests.find((r) => r.id === m.requestId) : null;
  const t = movementTotals(m);
  const threshold = Number(dc.ewayThreshold) || 50000;
  const needsEway = t.totalAmount > threshold;
  const doc = newDoc(`Delivery Challan ${m.docNo}`);
  header(doc, s, 'DELIVERY CHALLAN', `${m.docNo}${withValue ? '' : '  (site copy)'}`);
  infoBlock(
    doc,
    [
      ['Consignor', s.companyName], ['Consignor GSTIN', s.companyGstin || 'Not set'],
      ['Consignee', site.name], ['Customer', site.customerName], ['Address', site.address || site.city], ['Consignee GSTIN', site.gstin || 'Unregistered / own site'],
      ['Place of supply', placeOfSupply(db, site, m)], ['Contract', contract ? `${contract.name} (${contract.code})` : m.contractCode],
    ],
    [
      ['DC number', m.docNo], ['DC date', fmtDate(m.date)], ['Request', req?.docNo], ['Requested by', [m.requesterName, m.requesterRole].filter(Boolean).join(', ')],
      ['Delivery mode', m.deliveryMode], ['Transporter', m.transporter || dc.defaultTransporter], ['Vehicle no', m.vehicleNo], ['Courier / AWB', m.courierId],
      ['E-way bill', m.ewayBillNo || (withValue && needsEway ? `Required: value above Rs. ${inr.format(threshold)}` : '')], ['OP manager', m.opManager],
    ],
  );
  const hsnOf = (it) => [it?.hsn, it?.gstRate !== undefined && it?.gstRate !== '' ? `${it.gstRate}%` : ''].filter(Boolean).join(' / ');
  const empText = (l) => {
    const e = l.employeeId ? emp.get(l.employeeId) : null;
    return e ? `${e.name}${e.employeeId ? ` (${e.employeeId})` : ''}` : '';
  };
  if (withValue) {
    const porter = Number(m.porterCost) || 0;
    const totalRows = [['', 'Total', '', '', '', t.totalQty, '', '', rs(t.totalAmount)]];
    if (porter > 0) totalRows.push(['', 'Porter / logistics (not part of goods value)', '', '', '', '', '', '', rs(porter)]);
    table(
      doc,
      [{ label: '#', w: 0.04 }, { label: 'Item (SKU)', w: 0.24 }, { label: 'HSN / GST', w: 0.1 }, { label: 'Size', w: 0.06 }, { label: 'Employee', w: 0.17 }, { label: 'Qty', w: 0.06, align: 'right' }, { label: 'UOM', w: 0.06 }, { label: 'Rate', w: 0.11, align: 'right' }, { label: 'Taxable value', w: 0.16, align: 'right' }],
      m.lines.map((l, i) => {
        const it = items.get(l.itemId);
        return [i + 1, `${itemText(it)}${it?.sku ? ` (${it.sku})` : ''}`, hsnOf(it), it?.size || '', empText(l), l.qty, it?.uom || 'Pcs', rs(l.unitPrice), rs((Number(l.qty) || 0) * (Number(l.unitPrice) || 0))];
      }),
      totalRows,
    );
    doc.font(LAYOUT.bold).fontSize(LAYOUT.base).text(`Total value in words: ${words(Math.round(t.totalAmount))} rupees only`, LAYOUT.margin, doc.y, { width: doc.page.width - 2 * LAYOUT.margin });
    doc.moveDown(0.6);
  } else {
    table(
      doc,
      [{ label: '#', w: 0.05 }, { label: 'Item (SKU)', w: 0.36 }, { label: 'HSN', w: 0.1 }, { label: 'Size', w: 0.08 }, { label: 'Employee', w: 0.23 }, { label: 'Qty', w: 0.09, align: 'right' }, { label: 'UOM', w: 0.09 }],
      m.lines.map((l, i) => {
        const it = items.get(l.itemId);
        return [i + 1, `${itemText(it)}${it?.sku ? ` (${it.sku})` : ''}`, it?.hsn || '', it?.size || '', empText(l), l.qty, it?.uom || 'Pcs'];
      }),
      ['', 'Total', '', '', '', t.totalQty, ''],
    );
  }
  paragraph(doc, 'Statement', withValue ? dc.statement || 'Not for sale. Issued free of charge to own site personnel. Value declared at cost for transport and accounting only.' : 'Not for sale. Issued free of charge to own site personnel. Site copy: rates and values are not shown.');
  if (m.remarks) paragraph(doc, 'Remarks', m.remarks);
  if (m.ack) paragraph(doc, 'Acknowledged', `Received at site on ${fmtDate(m.ack.date)}${m.ack.receivedBy ? ` by ${m.ack.receivedBy}` : ''}; confirmed in the app by ${m.ack.by} on ${istDateTime(m.ack.at)}.${m.ack.remarks ? ` ${m.ack.remarks}` : ''}`);
  paragraph(doc, 'Declaration', s.pdf?.dcDeclaration);
  signatures(doc, s.pdf?.dcSignatures);
  footer(doc, `${s.companyName || ''} . ${withValue ? 'Transport / audit copy' : 'Site copy'} . Generated ${istDateTime()}`);
  return collect(doc);
}

/** Request slip: what the site asked for, approval and stage */
export async function requestPdf(db, r, { stage = '', withValue = false } = {}) {
  const s = db.settings;
  const site = db.sites.find((x) => x.id === r.siteId) || {};
  const items = new Map(db.items.map((i) => [i.id, i]));
  const emp = new Map(db.employees.map((e) => [e.id, e]));
  const doc = newDoc(`Request ${r.docNo}`);
  header(doc, s, 'UNIFORM REQUEST', r.docNo);
  infoBlock(
    doc,
    [['Site', site.name], ['Customer', site.customerName], ['Requested by', [r.requesterName, r.requesterRole].filter(Boolean).join(', ')], ['Type', r.kind], ['Joining date', r.joiningDate ? fmtDate(r.joiningDate) : '']],
    [['Request no', r.docNo], ['Date', fmtDate(r.date)], ['Channel', r.channel], ['Approval', r.approval?.required ? `${r.approval.state}${r.approval.by ? ` by ${r.approval.by}` : ''}` : 'Not required'], ['Stage', stage]],
  );
  const cols = [{ label: '#', w: 0.06 }, { label: 'Item', w: withValue ? 0.34 : 0.44 }, { label: 'Size', w: 0.1 }, { label: 'Employee', w: 0.22 }, { label: 'Qty', w: 0.1, align: 'right' }];
  if (withValue) cols.push({ label: 'Value', w: 0.18, align: 'right' });
  table(
    doc,
    cols,
    r.lines.map((l, i) => {
      const it = items.get(l.itemId);
      const e = l.employeeId ? emp.get(l.employeeId) : null;
      const row = [i + 1, itemText(it), it?.size || '', e?.name || '', l.qty];
      if (withValue) row.push(rs((Number(l.qty) || 0) * (Number(l.unitPrice) || 0)));
      return row;
    }),
    withValue ? ['', 'Total', '', '', r.lines.reduce((a, l) => a + (Number(l.qty) || 0), 0), rs(r.lines.reduce((a, l) => a + (Number(l.qty) || 0) * (Number(l.unitPrice) || 0), 0))] : ['', 'Total', '', '', r.lines.reduce((a, l) => a + (Number(l.qty) || 0), 0)],
  );
  if (r.remarks) paragraph(doc, 'Remarks', r.remarks);
  footer(doc, `${s.companyName || ''} . Generated ${istDateTime()}`);
  return collect(doc);
}

/** Goods receipt note for one GRN of a purchase order */
export async function grnPdf(db, m, grnNo, { withValue = true } = {}) {
  const s = db.settings;
  const g = (m.receipts || []).find((x) => x.grnNo === grnNo);
  if (!g) throw Object.assign(new Error('Receipt not found'), { status: 404 });
  const vendor = db.vendors.find((v) => v.id === m.vendorId) || {};
  const items = new Map(db.items.map((i) => [i.id, i]));
  const price = new Map(m.lines.map((l) => [l.itemId, Number(l.unitPrice) || 0]));
  const doc = newDoc(`GRN ${grnNo}`);
  header(doc, s, 'GOODS RECEIPT NOTE', grnNo);
  infoBlock(doc, [['Vendor', vendor.name], ['Vendor GSTIN', vendor.gst], ['Vendor invoice / DC', m.invoiceNo]], [['GRN no', grnNo], ['GRN date', fmtDate(g.date)], ['Against PO', m.docNo], ['Received by', g.by]]);
  const cols = [{ label: '#', w: 0.06 }, { label: 'SKU', w: 0.12 }, { label: 'Item', w: withValue ? 0.34 : 0.5 }, { label: 'Size', w: 0.1 }, { label: 'Qty', w: 0.1, align: 'right' }];
  if (withValue) cols.push({ label: 'Rate', w: 0.12, align: 'right' }, { label: 'Value', w: 0.16, align: 'right' });
  const qty = g.lines.reduce((a, l) => a + (Number(l.qty) || 0), 0);
  const val = g.lines.reduce((a, l) => a + (Number(l.qty) || 0) * (price.get(l.itemId) || 0), 0);
  table(
    doc,
    cols,
    g.lines.map((l, i) => {
      const it = items.get(l.itemId);
      const row = [i + 1, it?.sku || '', itemText(it), it?.size || '', l.qty];
      if (withValue) row.push(rs(price.get(l.itemId)), rs((Number(l.qty) || 0) * (price.get(l.itemId) || 0)));
      return row;
    }),
    withValue ? ['', '', 'Total', '', qty, '', rs(val)] : ['', '', 'Total', '', qty],
  );
  if (g.remarks) paragraph(doc, 'Remarks', g.remarks);
  signatures(doc, ['Received by (Stores)', 'Checked by']);
  footer(doc, `${s.companyName || ''} . Generated ${istDateTime()}`);
  return collect(doc);
}

/** Return note: goods coming back from a site */
export async function returnPdf(db, m, { withValue = false } = {}) {
  const s = db.settings;
  const site = db.sites.find((x) => x.id === m.siteId) || {};
  const items = new Map(db.items.map((i) => [i.id, i]));
  const emp = new Map(db.employees.map((e) => [e.id, e]));
  const doc = newDoc(`Return ${m.docNo}`);
  header(doc, s, 'RETURN NOTE', m.docNo);
  infoBlock(doc, [['From site', site.name], ['Customer', site.customerName], ['Returned by', [m.requesterName, m.requesterRole].filter(Boolean).join(', ')]], [['Return no', m.docNo], ['Date', fmtDate(m.date)], ['Status', m.status], ['Condition', m.condition], ['Reason', m.reason]]);
  const cols = [{ label: '#', w: 0.06 }, { label: 'Item', w: withValue ? 0.36 : 0.48 }, { label: 'Size', w: 0.1 }, { label: 'Employee', w: 0.24 }, { label: 'Qty', w: 0.12, align: 'right' }];
  if (withValue) cols.push({ label: 'Value', w: 0.12, align: 'right' });
  table(
    doc,
    cols,
    m.lines.map((l, i) => {
      const it = items.get(l.itemId);
      const e = l.employeeId ? emp.get(l.employeeId) : null;
      const row = [i + 1, itemText(it), it?.size || '', e?.name || '', l.qty];
      if (withValue) row.push(rs((Number(l.qty) || 0) * (Number(l.unitPrice) || 0)));
      return row;
    }),
    null,
  );
  if (m.remarks) paragraph(doc, 'Remarks', m.remarks);
  signatures(doc, ['Returned by (Site)', 'Received by (Stores)']);
  footer(doc, `${s.companyName || ''} . Generated ${istDateTime()}`);
  return collect(doc);
}

// amount in words, Indian system (lakh, crore)
const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
function two(n) {
  return n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? `-${ONES[n % 10]}` : ''}`;
}
function three(n) {
  const h = Math.floor(n / 100), r = n % 100;
  return [h ? `${ONES[h]} hundred` : '', r ? two(r) : ''].filter(Boolean).join(' and ');
}
export function words(n) {
  n = Math.floor(Math.abs(Number(n) || 0));
  if (!n) return 'Zero';
  const parts = [];
  const crore = Math.floor(n / 1e7); n %= 1e7;
  const lakh = Math.floor(n / 1e5); n %= 1e5;
  const thousand = Math.floor(n / 1e3); n %= 1e3;
  if (crore) parts.push(`${words(crore).toLowerCase()} crore`);
  if (lakh) parts.push(`${two(lakh)} lakh`);
  if (thousand) parts.push(`${two(thousand)} thousand`);
  if (n) parts.push(three(n));
  const s = parts.join(' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export const pdfFor = (db, m, opts = {}) => (m.type === 'Purchase' ? purchaseOrderPdf(db, m) : m.type === 'Return' ? returnPdf(db, m, opts) : deliveryChallanPdf(db, m, opts));
export const pdfName = (m, variant) => `${m.type === 'Purchase' ? 'PO' : m.type === 'Return' ? 'RET' : 'DC'}-${m.docNo}${variant === 'site' ? '-site-copy' : ''}.pdf`;
