import { useMasters } from '../data';
import { date, dateTime, itemName, money, qty } from '../format';
import type { Movement } from '../types';

// Hidden on screen. printDocument() shows only this block on paper.
export function printDocument() {
  document.body.classList.add('printing-doc');
  const done = () => {
    document.body.classList.remove('printing-doc');
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  setTimeout(() => window.print(), 50);
}

const TITLES: Record<string, string> = { Delivery: 'DELIVERY CHALLAN', Purchase: 'PURCHASE ORDER', Return: 'RETURN NOTE', Adjustment: 'STOCK ADJUSTMENT' };
const SIGNS: Record<string, string[]> = {
  Delivery: ['Prepared by', 'Issued by (Stores)', 'Received by (Site)'],
  Purchase: ['Prepared by', 'Checked by', 'Authorised signatory'],
  Return: ['Returned by (Site)', 'Received by (Stores)', 'Verified by'],
  Adjustment: ['Prepared by', 'Checked by', 'Approved by'],
};
const STATES: Record<string, string> = { '29': 'Karnataka', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry', '36': 'Telangana', '37': 'Andhra Pradesh', '27': 'Maharashtra', '07': 'Delhi' };
const stateOf = (g?: string) => (g && STATES[g.slice(0, 2)] ? `${STATES[g.slice(0, 2)]} (${g.slice(0, 2)})` : '');

/**
 * Printable document. A delivery challan follows CGST Rule 55: consignor / consignee with GSTIN, place of supply,
 * HSN, quantity, UOM, taxable value (with value) and transport details. withValue=false prints the site copy.
 */
export default function PrintDoc({ m, withValue = true }: { m: Movement; withValue?: boolean }) {
  const { itemById, siteById, vendorById, employeeById, settings: s } = useMasters();
  const site = m.siteId ? siteById.get(m.siteId) : undefined;
  const vendor = m.vendorId ? vendorById.get(m.vendorId) : undefined;
  const contract = site?.contracts?.find((c) => c.code === m.contractCode);
  const lines = m.lines.map((l, i) => ({ ...l, n: i + 1, item: itemById.get(l.itemId) }));
  const porter = Number(m.porterCost) || 0;
  const isDC = m.type === 'Delivery';
  const value = withValue && m.totalAmount !== undefined;
  const threshold = s.dc?.ewayThreshold ?? 50000;

  const meta: [string, any][] = [[isDC ? 'DC No' : m.type === 'Purchase' ? 'PO No' : 'Doc No', m.docNo], ['Date', date(m.date)]];
  if (m.type === 'Purchase') {
    meta.push(['Expected by', date(m.expectedDate)], ['Status', m.status]);
  } else if (m.type !== 'Adjustment') {
    meta.push(['Customer', site?.customerName], ['Contract', contract ? `${contract.name} (${contract.code})` : ''], ['OP manager', m.opManager]);
    meta.push([m.type === 'Return' ? 'Returned by' : 'Requested by', [m.requesterName, m.requesterRole].filter(Boolean).join(' . ')]);
    if (isDC) {
      meta.push(['Delivery mode', [m.deliveryMode, m.courierId].filter(Boolean).join(' . ')], ['Transporter', m.transporter || s.dc?.defaultTransporter], ['Vehicle no', m.vehicleNo], ['Request ref', [...new Set([m.requestDocNo, m.requestSource, m.reference].filter(Boolean))].join(' . ')]);
      if (value) meta.push(['E-way bill', m.ewayBillNo || (m.totalAmount > threshold ? `Required (value above ${money(threshold)})` : '')]);
    }
  } else meta.push(['Reason', m.reason]);

  const signs = m.type === 'Purchase' && s.pdf?.poSignatures?.length ? s.pdf.poSignatures : isDC && s.pdf?.dcSignatures?.length ? s.pdf.dcSignatures : SIGNS[m.type];
  const statement = isDC ? (value ? s.dc?.statement || 'Not for sale. Issued free of charge to own site personnel. Value declared at cost for transport and accounting only.' : 'Not for sale. Issued free of charge to own site personnel. Site copy: rates and values are not shown.') : '';

  return (
    <div className="print-doc">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '2px solid #000', paddingBottom: 8, marginBottom: 10 }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
          {s.pdf?.logo && <img src={s.pdf.logo} alt="Logo" style={{ maxHeight: 48, maxWidth: 96, objectFit: 'contain' }} />}
          <div>
            <div style={{ fontSize: 18, fontWeight: 800 }}>{s.companyName || 'Uniforms Inventory'}</div>
            {s.companyAddress && <div style={{ whiteSpace: 'pre-line' }}>{s.companyAddress}</div>}
            {(s.companyPhone || s.companyEmail) && <div>{[s.companyPhone && `Phone ${s.companyPhone}`, s.companyEmail].filter(Boolean).join(' . ')}</div>}
            {s.companyGstin && <div>GSTIN: {s.companyGstin}</div>}
          </div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: 16, fontWeight: 800, letterSpacing: 1 }}>{TITLES[m.type]}</div>
          <div style={{ fontFamily: 'monospace', fontSize: 14 }}>{m.docNo}</div>
          {isDC && <div style={{ fontSize: 10 }}>{value ? 'Transport / audit copy' : 'Site copy'}</div>}
        </div>
      </div>

      <div style={{ display: 'flex', gap: 16, marginBottom: 10 }}>
        {m.type === 'Purchase' && (
          <div style={{ flex: 1, border: '1px solid #555', padding: 6 }}>
            <div style={{ fontWeight: 700 }}>To</div>
            <div>{vendor?.name}</div>
            {vendor?.contact && <div>{vendor.contact}</div>}
            {vendor?.phone && <div>{vendor.phone}</div>}
            {vendor?.gst && <div>GSTIN: {vendor.gst}</div>}
          </div>
        )}
        {(isDC || m.type === 'Return') && (
          <div style={{ flex: 1, border: '1px solid #555', padding: 6 }}>
            <div style={{ fontWeight: 700 }}>{isDC ? 'Consignee (deliver to)' : 'From site'}</div>
            <div>{site?.name}</div>
            {(site as any)?.address && <div style={{ whiteSpace: 'pre-line' }}>{(site as any).address}</div>}
            <div>GSTIN: {(site as any)?.gstin || 'Unregistered / own site'}</div>
            {isDC && <div>Place of supply: {m.placeOfSupply || (site as any)?.state || stateOf((site as any)?.gstin) || s.dc?.companyState || stateOf(s.companyGstin)}</div>}
          </div>
        )}
        <table style={{ flex: 1 }}>
          <tbody>
            {meta.filter(([, v]) => v).map(([l, v]) => (
              <tr key={l}>
                <td style={{ width: '32%', fontWeight: 600 }}>{l}</td>
                <td>{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <table>
        <thead>
          <tr>
            <th style={{ width: 28 }}>#</th>
            <th>Item (SKU)</th>
            {isDC && <th>HSN</th>}
            <th>Size</th>
            {(isDC || m.type === 'Return') && <th>Employee</th>}
            <th style={{ textAlign: 'right' }}>Qty</th>
            {isDC && <th>UOM</th>}
            {m.type === 'Purchase' && <th style={{ textAlign: 'right' }}>Received</th>}
            {value && <th style={{ textAlign: 'right' }}>Rate</th>}
            {value && <th style={{ textAlign: 'right' }}>{isDC ? 'Taxable value' : 'Amount'}</th>}
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.n}>
              <td>{l.n}</td>
              <td>{itemName(l.item)}{l.item?.sku ? ` (${l.item.sku})` : ''}</td>
              {isDC && <td>{[l.item?.hsn, l.item?.gstRate !== undefined ? `${l.item.gstRate}%` : ''].filter(Boolean).join(' / ')}</td>}
              <td>{l.item?.size}</td>
              {(isDC || m.type === 'Return') && <td>{l.employeeId ? employeeById.get(l.employeeId)?.name : ''}</td>}
              <td style={{ textAlign: 'right' }}>{qty(Number(l.qty))}</td>
              {isDC && <td>{l.item?.uom || 'Pcs'}</td>}
              {m.type === 'Purchase' && <td style={{ textAlign: 'right' }}>{qty(l.received || 0)}</td>}
              {value && <td style={{ textAlign: 'right' }}>{money(l.unitPrice)}</td>}
              {value && <td style={{ textAlign: 'right' }}>{money(Number(l.qty) * l.unitPrice)}</td>}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th colSpan={(isDC ? 5 : m.type === 'Return' ? 4 : 3)} style={{ textAlign: 'right' }}>Total</th>
            <th style={{ textAlign: 'right' }}>{qty(m.totalQty)}</th>
            {isDC && <th />}
            {m.type === 'Purchase' && <th style={{ textAlign: 'right' }}>{qty(m.receivedQty || 0)}</th>}
            {value && <th />}
            {value && <th style={{ textAlign: 'right' }}>{money(m.totalAmount)}</th>}
          </tr>
          {value && porter > 0 && (
            <tr>
              <td colSpan={isDC ? 8 : 7} style={{ textAlign: 'right' }}>Porter / logistics (not part of goods value)</td>
              <td style={{ textAlign: 'right' }}>{money(porter)}</td>
            </tr>
          )}
        </tfoot>
      </table>

      {statement && <div style={{ marginTop: 8 }}><b>Statement:</b> {statement}</div>}
      {m.remarks && <div style={{ marginTop: 8 }}><b>Remarks:</b> {m.remarks}</div>}
      {m.ack && <div style={{ marginTop: 8 }}><b>Acknowledged:</b> received at site on {date(m.ack.date)}{m.ack.receivedBy ? ` by ${m.ack.receivedBy}` : ''}; confirmed by {m.ack.by} on {dateTime(m.ack.at)}.</div>}
      {m.type === 'Purchase' && s.pdf?.poTerms && <div style={{ marginTop: 8, whiteSpace: 'pre-line' }}><b>Terms & Conditions:</b>{'\n'}{s.pdf.poTerms}</div>}
      {isDC && s.pdf?.dcDeclaration && <div style={{ marginTop: 8 }}><b>Declaration:</b> {s.pdf.dcDeclaration}</div>}

      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 24, marginTop: 64 }}>
        {signs.map((t: string) => (
          <div key={t} style={{ flex: 1, textAlign: 'center' }}>
            <div style={{ borderTop: '1px solid #000', paddingTop: 4 }}>{t}</div>
            <div style={{ fontSize: 10, color: '#444', marginTop: 2 }}>Name, signature and date</div>
          </div>
        ))}
      </div>
    </div>
  );
}
