// v4.1 history load: the stores' own workbook "Uniform stock list.xlsx" becomes real documents.
//   Uniform Delivery Details (3)  every issue from 1 Apr 2026   -> Delivery (DC), status Delivered
//   Uniform Receipt Details       every receipt from 1 Apr 2026 -> Purchase with one GRN (a row from a site -> Return)
//   Stock in Inventory            physical count on 1 Dec 2026  -> opening stock on 31 Mar 2026, derived per SKU:
//                                   opening = physical - receipts (and returns) + issues
//                                 a negative result is posted as 0 opening plus a "Physical count" adjustment on 1 Dec.
// Sites, requesters, site managers and vendors are matched loosely; new items get the price of the nearest item and
// are flagged "price to confirm". Everything is one import batch: it shows on the Import page and can be undone.
// Reorder levels are recalculated from the Apr-Sep 2026 issues. Used by scripts/data-load-2026.mjs.
import ExcelJS from 'exceljs';
import { purchaseStatusFromReceipts } from './stock.js';

export const LOAD_KEY = 'history-2026-04';
export const FROM = '2026-04-01';
export const OPENING_DATE = '2026-03-31';
export const COUNT_DATE = '2026-12-01';
const ROL_FROM = '2026-04-01', ROL_TO = '2026-09-30', ROL_MONTHS = 6;
const BY = 'Data load v4.1';

// ---------------- text helpers ----------------
export function cellText(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    if (v.result !== undefined) return cellText(v.result);
    if (v.richText) return v.richText.map((r) => r.text).join('');
    if (v.text) return String(v.text);
    return '';
  }
  return String(v);
}
const num = (v) => {
  if (typeof v === 'number') return v;
  if (v && typeof v === 'object' && typeof v.result === 'number') return v.result;
  const s = cellText(v).replace(/,/g, '').trim();
  return s && !isNaN(Number(s)) ? Number(s) : null;
};
export const norm = (s) => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
const compact = (s) => norm(s).replace(/ /g, '');
const FIXES = [[/salcom\w*\s*(sm|st)\s*(\d)/g, 'salcomp spr $1ipl $2'], [/^re\b/g, 'royal enfield'], [/servam/g, 'sarvam'], [/appreals/g, 'apparels'], [/cummi/g, 'cumi'], [/caterpillar|cater pillar/g, 'caterpillar'], [/diamler/g, 'daimler'], [/attrium|atriam/g, 'atrium'], [/olyimpia|olympia/g, 'olympia'], [/partel/g, 'parcel'], [/appasawamy|appasamy/g, 'appaswamy'], [/techinical/g, 'technical']];
const fixed = (s) => FIXES.reduce((t, [re, to]) => t.replace(re, to), norm(s));
const grams = (s) => { const g = new Map(); for (let i = 0; i < s.length - 1; i++) { const k = s.slice(i, i + 2); g.set(k, (g.get(k) || 0) + 1); } return g; };
function dice(a, b) {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const ga = grams(a), gb = grams(b);
  let inter = 0;
  for (const [k, n] of ga) inter += Math.min(n, gb.get(k) || 0);
  return (2 * inter) / (a.length - 1 + b.length - 1);
}
export function similarity(x, y) {
  const a = fixed(x).replace(/ /g, ''), b = fixed(y).replace(/ /g, '');
  if (!a || !b) return 0;
  if (a === b) return 1;
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  if (s.length >= 4 && l.includes(s)) return Math.max(0.8 + (0.2 * s.length) / l.length, dice(a, b));
  return dice(a, b);
}
const title = (s) => String(s || '').trim().replace(/\s+/g, ' ').replace(/\b([a-z])/g, (m) => m.toUpperCase());

// dates: Excel dates, "18.11.2026", "21-08-2026", "21/08/2026"; impossible years (2028, 2029, 2062) -> 2026
export function sheetDate(v) {
  let iso = '';
  if (v instanceof Date) iso = v.toISOString().slice(0, 10);
  else if (typeof v === 'number' && v > 30000 && v < 80000) iso = new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 10);
  else {
    const m = cellText(v).trim().match(/^(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{4})$/);
    if (m) iso = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    else if (/^\d{4}-\d{2}-\d{2}/.test(cellText(v))) iso = cellText(v).slice(0, 10);
  }
  if (!iso) return { date: '', fixedYear: false };
  const y = Number(iso.slice(0, 4));
  if (y > 2026) return { date: `2026${iso.slice(4)}`, fixedYear: true, raw: iso };
  return { date: iso, fixedYear: false };
}

// ---------------- products ----------------
const SIZE_RE = /^(\d{1,2}|S|M|L|XL|XXL|2XL|3XL|4XL|5XL)$/i;
// name / variant in the item master; `base` = the product whose price and category a new item takes
export function productOf(label) {
  const s = norm(label);
  if (!s) return null;
  if (/grey/.test(s) && /shirt/.test(s) && !/pink/.test(s)) return { name: 'Shirt', variant: 'Half Sleeve Grey (L&T)', base: ['Shirt', 'Half Sleeve'] };
  if (/secur\w* shirt/.test(s)) return { name: 'Shirt', variant: 'Security', base: ['Shirt', 'Full Sleeve'] };
  if (/salwar/.test(s)) return { name: 'Salwar', variant: 'Ladies Security', base: ['Chudithar', ''] };
  if (/esd/.test(s)) return { name: 'Safety Shoe', variant: 'Double Density ESD (Flex)', base: ['Safety Shoe', 'Double Density'] };
  if (/esr/.test(s)) return { name: 'Safety Shoe', variant: 'Double Density ESR (Sona)', base: ['Safety Shoe', 'Double Density'] };
  if (/t ?shirt/.test(s) && /blue/.test(s)) return { name: 'T-Shirt', variant: 'Blue' };
  if (/t ?shirt/.test(s) && /meroon|maroon|merron/.test(s)) return { name: 'T-Shirt', variant: 'Maroon' };
  if (/t ?shirt/.test(s) && /green/.test(s)) return { name: 'T-Shirt', variant: 'Green' };
  if (/shirt/.test(s) && /full/.test(s)) return { name: 'Shirt', variant: 'Full Sleeve' };
  if (/shirt/.test(s) && /half/.test(s)) return { name: 'Shirt', variant: 'Half Sleeve' };
  if (/pant/.test(s) && /blue/.test(s)) return { name: 'Pant', variant: 'Blue' };
  if (/pant/.test(s) && /bl[ao]ck/.test(s)) return { name: 'Pant', variant: 'Black' };
  if (/pink/.test(s) && /grey/.test(s)) return { name: 'Coat', variant: 'Grey with Pink' };
  if (/coat/.test(s) && /green/.test(s)) return { name: 'Coat', variant: 'Green' };
  if (/coat/.test(s) && /maroon|meroon/.test(s)) return { name: 'Coat', variant: 'Maroon' };
  if (/chud/.test(s)) return { name: 'Chudithar', variant: '' };
  if (/ladies/.test(s) && /canvas|cannvas/.test(s)) return { name: 'Ladies Shoe', variant: 'Canvas' };
  if (/ladies/.test(s) && /safety/.test(s)) return { name: 'Ladies Safety Shoe', variant: 'Normal' };
  if (/double density/.test(s)) return { name: 'Safety Shoe', variant: 'Double Density' };
  if (/single density|safety shoe normal|shoe normal/.test(s)) return { name: 'Safety Shoe', variant: 'Normal' };
  if (/helmet/.test(s)) return { name: 'Helmet', variant: '', size: 'Free' };
  if (/goggle/.test(s)) return { name: 'Goggles', variant: '', size: 'Free' };
  if (/pouch|head cap/.test(s)) return { name: 'ID Card Pouch + Head Cap', variant: '', size: 'Free' };
  if (/glove/.test(s)) return { name: 'Gloves', variant: '', size: 'Free' };
  if (/ear ?pl/.test(s)) return { name: 'Earplug', variant: '', size: 'Free' };
  return null;
}
const sizeKey = (z) => String(z || '').trim().toUpperCase();

// Columns of a sheet with products: product name on `nameRow` (merged, carried to the right), size on `sizeRow`.
// A column whose size cell is not a size (Helmet, Gloves, Earplag) is a one-size product.
function productColumns(ws, nameRow, sizeRow, firstCol) {
  const cols = [];
  let current = '';
  for (let c = firstCol; c <= ws.columnCount; c++) {
    const name = cellText(ws.getRow(nameRow).getCell(c).value).trim();
    const size = cellText(ws.getRow(sizeRow).getCell(c).value).trim();
    if (/delivery|amount|remark|status/i.test(size) || /delivery date|delivery status/i.test(name)) break;
    if (name) current = name;
    if (!size && !name) continue;
    if (size && !SIZE_RE.test(size)) cols.push({ col: c, label: size, size: 'Free' });
    else if (size) cols.push({ col: c, label: current, size: sizeKey(size) });
  }
  return cols;
}

// ---------------- the load ----------------
// run(db, { workbookPath, fileName, ctx: { nextId, nextDocNo }, today }) mutates db (pass a copy for a dry run)
// and returns { batch, report }.
export async function run(db, { workbookPath, fileName, ctx, today }) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(workbookPath);
  const wsD = wb.worksheets.find((w) => /delivery details/i.test(w.name));
  const wsR = wb.worksheets.find((w) => /receipt details/i.test(w.name));
  const wsP = wb.worksheets.find((w) => /stock in inventory/i.test(w.name));
  if (!wsD || !wsR || !wsP) throw new Error('The workbook needs the sheets "Uniform Delivery Details", "Uniform Receipt Details" and "Stock in Inventory".');

  const now = new Date().toISOString();
  const { nextId, nextDocNo } = ctx;
  const batch = { id: nextId('IMP'), kind: 'history', loadKey: LOAD_KEY, fileName, rows: 0, at: now, by: BY, created: {}, updated: [], undone: false, summary: {} };
  const created = (coll, id) => (batch.created[coll] ||= []).push(id);
  const snapshot = (coll, rec) => { if (!batch.updated.some((u) => u.collection === coll && u.id === rec.id)) batch.updated.push({ collection: coll, id: rec.id, before: JSON.parse(JSON.stringify(rec)) }); };
  const R = { flagged: [], newItems: [], newSites: [], siteMatches: [], vendors: [], receiptAmounts: [], remaps: [], people: [], recon: [], reorder: [], counts: {}, notes: [] };
  const flag = (sheet, row, issue, loaded = true) => R.flagged.push({ sheet, row, issue, loaded: loaded ? 'Loaded' : 'Not loaded' });

  // ---- items ----
  const itemKey = (n, v, z) => `${norm(n)}|${norm(v)}|${sizeKey(z)}`;
  const byKey = new Map(db.items.map((i) => [itemKey(i.name, i.variant, i.size), i]));
  const priceOf = (name, variant) => {
    const ps = db.items.filter((i) => norm(i.name) === norm(name) && norm(i.variant) === norm(variant) && Number(i.unitPrice) > 0).map((i) => Number(i.unitPrice)).sort((a, b) => a - b);
    return ps.length ? ps[Math.floor(ps.length / 2)] : 0;
  };
  function item(p, size, why) {
    const z = sizeKey(p.size || size);
    const alt = { XXL: '2XL', '2XL': 'XXL' }[z];
    const hit = byKey.get(itemKey(p.name, p.variant, z)) || (alt && byKey.get(itemKey(p.name, p.variant, alt)));
    if (hit) return hit;
    // new SKU: same product in another size, else the base product, gives price, category, HSN and vendor
    const same = db.items.find((i) => norm(i.name) === norm(p.name) && norm(i.variant) === norm(p.variant));
    const base = same || (p.base && db.items.find((i) => norm(i.name) === norm(p.base[0]) && norm(i.variant) === norm(p.base[1])));
    const price = same ? priceOf(p.name, p.variant) : base ? priceOf(base.name, base.variant) : 0;
    const c = (db.meta.counters ||= {});
    const max = Math.max(0, ...db.items.map((i) => Number(String(i.id).replace(/\D/g, '')) || 0));
    c['UNI-'] = Math.max(c['UNI-'] || 0, max) + 1;
    const id = `UNI-${String(c['UNI-']).padStart(3, '0')}`;
    const rec = {
      id, sku: id, category: base?.category || 'Accessories', name: p.name, variant: p.variant, size: z, uom: base?.uom || 'Pcs', hsn: base?.hsn || '', gstRate: base?.gstRate ?? 5,
      unitPrice: price, rateSource: 'Price to confirm', priceToConfirm: true, reorderLevel: 0, reorderQty: 0, defaultVendorId: base?.defaultVendorId || null, description: `Added by the v4.1 data load (${why})`,
      active: true, createdAt: now, createdBy: BY,
    };
    db.items.push(rec);
    byKey.set(itemKey(rec.name, rec.variant, rec.size), rec);
    created('items', id);
    R.newItems.push({ sku: id, item: `${rec.name}${rec.variant ? ` (${rec.variant})` : ''}`, size: z, category: rec.category, price, priceFrom: same ? `${same.name} ${same.variant || ''} other sizes`.trim() : base ? `${base.name} ${base.variant || ''}`.trim() : 'none', why });
    return rec;
  }
  const label = (i) => `${i.name}${i.variant ? ` (${i.variant})` : ''} ${i.size}`;

  // ---- sites ----
  const siteKeys = [];
  for (const s of db.sites) for (const k of [s.name, s.siteCode, ...(s.aliases || [])].filter(Boolean)) siteKeys.push({ s, k });
  const exactSite = new Map();
  for (const { s, k } of siteKeys) {
    const key = compact(fixed(k));
    const prev = exactSite.get(key);
    if (!prev || (prev.active === false && s.active !== false)) exactSite.set(key, s);
  }
  const siteMemo = new Map();
  function site(raw, sheet, row) {
    const t = String(raw || '').trim().replace(/\s+/g, ' ');
    if (!t) return null;
    const key = compact(fixed(t));
    if (siteMemo.has(key)) return siteMemo.get(key);
    // "MRV (CUMI)": the part before the brackets names the site
    const head = t.includes('(') ? compact(fixed(t.split('(')[0])) : '';
    let s = exactSite.get(key) || (head && exactSite.get(head));
    let how = exactSite.get(key) ? 'exact name / alias' : 'exact (text before brackets)', score = 1;
    if (s && how !== 'exact name / alias') { snapshot('sites', s); s.aliases = [...new Set([...(s.aliases || []), t])]; }
    if (!s) {
      const best = new Map();
      for (const { s: cand, k } of siteKeys) {
        const sc = similarity(t, k) - (cand.active === false ? 0.05 : 0);
        if (sc > (best.get(cand.id)?.sc || 0)) best.set(cand.id, { s: cand, sc, k });
      }
      const ranked = [...best.values()].sort((a, b) => b.sc - a.sc);
      const [b1, b2] = ranked;
      if (b1 && b1.sc >= 0.74 && (!b2 || b1.sc - b2.sc >= 0.05)) {
        s = b1.s;
        how = `similar to "${b1.k}"`;
        score = +b1.sc.toFixed(2);
        snapshot('sites', s);
        s.aliases = [...new Set([...(s.aliases || []), t])];
        if (s.active === false) R.notes.push(`Site "${s.name}" is inactive but matched "${t}"; it was kept inactive.`);
      } else {
        s = { id: nextId('S'), name: t, siteCode: '', customerCode: '', customerName: '', opManager: '', siteManager: '', city: '', contact: '', aliases: [], contracts: [], active: true, needsReview: true, createdAt: now, createdBy: BY };
        db.sites.push(s);
        created('sites', s.id);
        how = 'new site';
        score = b1 ? +b1.sc.toFixed(2) : 0;
        R.newSites.push({ site: t, id: s.id, firstRow: `${sheet} row ${row}`, closest: b1 ? `${b1.s.name} (${b1.sc.toFixed(2)})` : '' });
      }
    }
    siteMemo.set(key, s);
    R.siteMatches.push({ sheetText: t, site: s.name, siteId: s.id, customer: s.customerName || '', how, score });
    return s;
  }

  // ---- people: requesters and site managers, spellings grouped ----
  function people(list, kind) {
    const groups = [];
    for (const raw of list) {
      const t = String(raw || '').trim().replace(/\s+/g, ' ');
      if (!t) continue;
      const g = groups.find((x) => similarity(x.key, t) >= 0.86);
      if (g) { g.names.set(t, (g.names.get(t) || 0) + 1); } else groups.push({ key: t, names: new Map([[t, 1]]) });
    }
    const map = new Map();
    for (const g of groups) {
      const canon = title([...g.names.entries()].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)[0][0]);
      for (const n of g.names.keys()) map.set(n, canon);
      if (g.names.size > 1) R.people.push({ kind, name: canon, spellings: [...g.names.keys()].join(' / ') });
    }
    return (t) => map.get(String(t || '').trim().replace(/\s+/g, ' ')) || '';
  }

  // ---- vendors ----
  const vendorMemo = new Map();
  function vendor(raw, row) {
    const t = String(raw || '').trim();
    if (vendorMemo.has(norm(t))) return vendorMemo.get(norm(t));
    // "Servam Safety" against "Sarvam Safety Equipments": compare with as many words of the vendor name too
    const words = norm(t).split(' ').length;
    const ranked = db.vendors.map((v) => ({ v, sc: Math.max(similarity(t, v.name), similarity(t, v.name.split(/\s+/).slice(0, words).join(' '))) })).sort((a, b) => b.sc - a.sc);
    let v = ranked[0]?.sc >= 0.7 ? ranked[0].v : null;
    if (!v) {
      v = { id: nextId('V'), name: title(t), contact: '', phone: '', email: '', gst: '', active: true, createdAt: now, createdBy: BY };
      db.vendors.push(v);
      created('vendors', v.id);
    }
    vendorMemo.set(norm(t), v);
    R.vendors.push({ sheetText: t, vendor: v.name, id: v.id, how: ranked[0]?.sc >= 0.7 ? (ranked[0].sc === 1 ? 'exact' : `similar (${ranked[0].sc.toFixed(2)})`) : 'new vendor', firstRow: row });
    return v;
  }

  // ================= deliveries =================
  const dCols = productColumns(wsD, 2, 3, 7);
  const colOf = (ws, re) => { for (let c = 1; c <= ws.columnCount; c++) for (const r of [1, 2, 3]) if (re.test(cellText(ws.getRow(r).getCell(c).value))) return c; return 0; };
  const D = { date: colOf(wsD, /^delivery date/i), mode: colOf(wsD, /mode of delivery/i), status: colOf(wsD, /delivery status/i), amount: colOf(wsD, /^amount/i), remark: colOf(wsD, /^remark/i), courier: colOf(wsD, /courier id/i), porter: colOf(wsD, /porter cost/i) };
  // the FY 2026-27 part starts after the "April'26" marker row
  let start = 5;
  for (let r = 5; r <= wsD.rowCount; r++) if (/^april.?.?26$/i.test(cellText(wsD.getRow(r).getCell(4).value).trim())) { start = r + 1; break; }
  const dRows = [];
  for (let r = start; r <= wsD.rowCount; r++) {
    const row = wsD.getRow(r);
    const g = (c) => (c ? cellText(row.getCell(c).value).replace(/\s+/g, ' ').trim() : '');
    const lines = [];
    for (const pc of dCols) {
      const q = num(row.getCell(pc.col).value);
      if (q && q > 0) lines.push({ pc, qty: q });
    }
    const rawDate = row.getCell(2).value;
    if (!cellText(rawDate) && !lines.length) continue;
    if (/^[a-z]+.?.?\d\d$/i.test(g(4)) && !lines.length) continue; // month marker
    dRows.push({ r, row, g, lines, d: sheetDate(rawDate) });
  }
  const reqName = people(dRows.map((x) => x.g(3)), 'Requester');
  const smName = people(dRows.map((x) => x.g(5)), 'Site manager');
  const MODES = [[/porter/i, 'Porter'], [/courier/i, 'Courier'], [/hand/i, 'By Hand'], [/direct/i, 'Direct'], [/parcel|partel/i, 'Parcel'], [/regist/i, 'Registered post']];
  const CHANNELS = [[/mail/i, 'Mail'], [/what|wath/i, 'WhatsApp'], [/direct/i, 'Direct']];
  const sNoCount = new Map();
  for (const x of dRows) { const s = num(x.row.getCell(1).value); if (s) sNoCount.set(s, (sNoCount.get(s) || 0) + 1); }
  const dcs = [];
  for (const x of dRows) {
    const { r, g, d } = x;
    if (!d.date) { flag('Delivery', r, `No date; ${x.lines.length} item lines not loaded`, false); continue; }
    // rows after the April'26 marker belong to 2026-27: an earlier year is a typing slip (2025-05-29 between May rows)
    if (d.date < FROM) {
      const fixedDate = `2026${d.date.slice(4)}`;
      if (fixedDate < FROM) { flag('Delivery', r, `Dated ${d.date}, before 1 Apr 2026`, false); continue; }
      flag('Delivery', r, `Date year corrected ${d.date} -> ${fixedDate} (row is in the 2026-27 part of the sheet)`);
      d.date = fixedDate;
    }
    const remark = g(D.remark);
    if (!x.lines.length) { flag('Delivery', r, `No uniform quantities (${g(4)}${remark ? `; remark: ${remark}` : ''})`, false); continue; }
    if (d.fixedYear) flag('Delivery', r, `Date year corrected ${d.raw} -> ${d.date}`);
    let st = site(g(4), 'Delivery', r);
    if (!st) {
      st = site('Site not given (history load)', 'Delivery', r);
      flag('Delivery', r, 'No site in the sheet: loaded against "Site not given (history load)"');
    }
    // remarks that name a special item move those lines to it
    const merged = new Map();
    for (const { pc, qty } of x.lines) {
      let p = productOf(pc.label);
      if (!p) { flag('Delivery', r, `Column "${pc.label}" not understood; ${qty} not loaded`); continue; }
      let why = '';
      if (/grey/i.test(remark) && p.name === 'Shirt' && p.variant === 'Half Sleeve') { p = productOf('Shirt Half grey'); why = `remark "${remark}"`; }
      else if (/esr/i.test(remark) && p.name === 'Safety Shoe' && p.variant === 'Double Density') { p = productOf('ESR shoe'); why = `remark "${remark}"`; }
      else if (/security shirt/i.test(remark) && p.name === 'Shirt' && p.variant === 'Full Sleeve') { p = productOf('Security Shirt'); why = `remark "${remark}"`; }
      const it = item(p, pc.size, `delivery row ${r}`);
      if (why) R.remaps.push({ sheet: 'Delivery', row: r, from: `${pc.label} ${pc.size}`, to: label(it), qty, why });
      merged.set(it.id, (merged.get(it.id) || 0) + qty);
    }
    if (!merged.size) continue;
    const statusRaw = g(D.status);
    if (!statusRaw) flag('Delivery', r, 'No delivery status in the sheet (loaded as Delivered)');
    if (/pending|not/i.test(remark)) flag('Delivery', r, `Remark: ${remark}`);
    else if (remark && /coat|id card|time card|form|stationary|cup|track pant|era plug|safare/i.test(remark)) flag('Delivery', r, `Remark names items that are not in the item master (not loaded): ${remark}`);
    const modeRaw = g(D.mode);
    const mode = (MODES.find(([re]) => re.test(modeRaw)) || [null, modeRaw ? title(modeRaw) : ''])[1];
    const chRaw = g(6);
    const channel = (CHANNELS.find(([re]) => re.test(chRaw)) || [null, chRaw ? title(chRaw) : ''])[1];
    const delivered = sheetDate(x.row.getCell(D.date).value).date || (/^\d/.test(statusRaw) ? sheetDate(statusRaw).date : '') || d.date;
    const sNo = num(x.row.getCell(1).value);
    const docNo = sNo && sNoCount.get(sNo) === 1 ? `DEL-SNO-${String(sNo).padStart(4, '0')}` : nextDocNo('Delivery', d.date);
    const contract = (st.contracts || []).find((c) => c.active !== false);
    const porter = num(x.row.getCell(D.porter).value);
    const m = {
      id: nextId('M'), docNo, type: 'Delivery', date: d.date, status: 'Delivered', deliveredOn: delivered < d.date ? d.date : delivered, siteId: st.id, customerCode: st.customerCode || '', contractCode: contract?.code || '', opManager: st.opManager || '',
      requesterName: reqName(g(3)), requesterRole: '', siteManager: smName(g(5)) || st.siteManager || '', requestChannel: channel, deliveryMode: mode, courierId: g(D.courier), porterCost: porter || 0,
      externalNo: sNo ? `S.No ${sNo}` : `Row ${r}`, reference: sNo ? `Delivery sheet S.No ${sNo}` : `Delivery sheet row ${r}`,
      sheetStatus: statusRaw, sheetAmount: num(x.row.getCell(D.amount).value),
      remarks: [channel ? `Requested by ${channel}` : '', remark, `Loaded from ${fileName} (Delivery row ${r})`].filter(Boolean).join(' . '),
      lines: [...merged].map(([itemId, qty]) => ({ itemId, qty, unitPrice: Number(db.items.find((i) => i.id === itemId)?.unitPrice) || 0, employeeId: null })),
      source: 'history', importBatch: batch.id, createdBy: BY, createdAt: now, updatedAt: now,
    };
    dcs.push(m);
  }

  // ================= receipts =================
  const rCols = productColumns(wsR, 2, 3, 5);
  const RC = { status: colOf(wsR, /delivery status/i), amount: colOf(wsR, /^amount/i), remark: colOf(wsR, /^remark/i) };
  const rRows = [];
  for (let r = 4; r <= wsR.rowCount; r++) {
    const row = wsR.getRow(r);
    const d = sheetDate(row.getCell(2).value);
    if (!d.date || d.date < FROM) continue;
    const lines = [];
    for (const pc of rCols) { const q = num(row.getCell(pc.col).value); if (q && q > 0) lines.push({ pc, qty: q }); }
    rRows.push({ r, row, d, lines, g: (c) => (c ? cellText(row.getCell(c).value).replace(/\s+/g, ' ').trim() : '') });
  }
  const rsNo = new Map();
  for (const x of rRows) { const s = num(x.row.getCell(1).value); if (s) rsNo.set(s, (rsNo.get(s) || 0) + 1); }
  const pos = [], returns = [];
  for (const x of rRows) {
    const { r, d, g } = x;
    if (!x.lines.length) { flag('Receipt', r, 'No quantities', false); continue; }
    if (d.fixedYear) flag('Receipt', r, `Date year corrected ${d.raw} -> ${d.date}`);
    const merged = new Map();
    for (const { pc, qty } of x.lines) {
      const p = productOf(pc.label);
      if (!p) { flag('Receipt', r, `Column "${pc.label}" not understood; ${qty} not loaded`); continue; }
      const it = item(p, pc.size, `receipt row ${r}`);
      merged.set(it.id, (merged.get(it.id) || 0) + qty);
    }
    const lines = [...merged].map(([itemId, qty]) => ({ itemId, qty, unitPrice: Number(db.items.find((i) => i.id === itemId)?.unitPrice) || 0, employeeId: null }));
    const remark = g(RC.remark);
    // "Return" in the requester column: goods coming back from a site, not a vendor receipt
    if (/^return/i.test(g(3))) {
      const st = site(g(4), 'Receipt', r);
      returns.push({
        id: nextId('M'), docNo: nextDocNo('Return', d.date), type: 'Return', date: d.date, status: 'Received', condition: 'Reusable', siteId: st.id, customerCode: st.customerCode || '', receivedOn: d.date,
        remarks: [remark, `Loaded from ${fileName} (Receipt row ${r}: a return from ${g(4)})`].filter(Boolean).join(' . '), lines, source: 'history', importBatch: batch.id, createdBy: BY, createdAt: now, updatedAt: now,
      });
      flag('Receipt', r, `"Return" from ${g(4)}: loaded as a site return (Received, reusable), not a purchase`);
      continue;
    }
    const v = vendor(g(4), r);
    const sNo = num(x.row.getCell(1).value);
    const docNo = sNo && rsNo.get(sNo) === 1 ? `PUR-SNO-${String(sNo).padStart(4, '0')}` : nextDocNo('Purchase', d.date);
    const m = {
      id: nextId('M'), docNo, type: 'Purchase', date: d.date, vendorId: v.id, status: 'Ordered', externalNo: sNo ? `S.No ${sNo}` : `Row ${r}`, reference: sNo ? `Receipt sheet S.No ${sNo}` : `Receipt sheet row ${r}`,
      requesterName: title(g(3)), remarks: [remark, `Loaded from ${fileName} (Receipt row ${r})`].filter(Boolean).join(' . '), lines, source: 'history', importBatch: batch.id, createdBy: BY, createdAt: now, updatedAt: now,
    };
    m.receipts = [{ grnNo: nextDocNo('GRN', d.date), externalNo: m.externalNo, date: d.date, by: BY, remarks: 'Goods received (history load)', lines: lines.map((l) => ({ itemId: l.itemId, qty: l.qty })) }];
    m.status = purchaseStatusFromReceipts(m);
    if (m.status === 'Received') m.receivedOn = d.date;
    const total = lines.reduce((a, l) => a + l.qty * l.unitPrice, 0);
    const gst = lines.reduce((a, l) => a + l.qty * l.unitPrice * ((Number(db.items.find((i) => i.id === l.itemId)?.gstRate) || 0) / 100), 0);
    const sheet = num(x.row.getCell(RC.amount).value);
    const diff = sheet === null ? null : Math.round(sheet - total);
    R.receiptAmounts.push({
      row: r, docNo, date: d.date, vendor: v.name, qty: lines.reduce((a, l) => a + l.qty, 0), masterValue: Math.round(total), masterValueInclGst: Math.round(total + gst), sheetAmount: sheet,
      check: sheet === null ? 'No amount in the sheet' : Math.abs(diff) <= 1 ? 'Matches' : Math.abs(sheet - (total + gst)) <= Math.max(2, sheet * 0.002) ? 'Matches incl. GST' : `Differs by ${diff.toLocaleString('en-IN')}`,
    });
    pos.push(m);
  }

  // ================= physical stock 1 Dec =================
  const physical = new Map();
  let physTotal = 0;
  for (let r = 1; r <= wsP.rowCount; r++) {
    if (!/^sizes$/i.test(cellText(wsP.getRow(r).getCell(1).value).trim())) continue;
    for (let c = 2; c <= wsP.columnCount; c++) {
      const lab = cellText(wsP.getRow(r - 1).getCell(c).value).trim();
      const z = cellText(wsP.getRow(r).getCell(c).value).trim();
      if (!lab || !z) continue;
      const q = num(wsP.getRow(r + 1).getCell(c).value) || 0;
      physTotal += q;
      const p = productOf(lab);
      if (!p) { flag('Stock in Inventory', r + 1, `"${lab}" not understood; ${q} not loaded`); continue; }
      const z2 = sizeKey(z), alt = { XXL: '2XL', '2XL': 'XXL' }[z2];
      const exists = byKey.get(itemKey(p.name, p.variant, z2)) || (alt && byKey.get(itemKey(p.name, p.variant, alt)));
      if (!exists && q === 0) continue; // no SKU and nothing counted
      const it = item(p, z2, `physical stock "${lab}"`);
      physical.set(it.id, (physical.get(it.id) || 0) + q);
    }
  }
  const onSheet = new Set(physical.keys());

  // ================= opening stock =================
  const inQ = new Map(), outQ = new Map(), retQ = new Map(), afterCount = new Map();
  const add = (m, k, q) => m.set(k, (m.get(k) || 0) + q);
  for (const m of pos) for (const g of m.receipts) for (const l of g.lines) (g.date <= COUNT_DATE ? add(inQ, l.itemId, l.qty) : add(afterCount, l.itemId, l.qty));
  for (const m of returns) for (const l of m.lines) (m.date <= COUNT_DATE ? add(retQ, l.itemId, l.qty) : add(afterCount, l.itemId, l.qty));
  for (const m of dcs) for (const l of m.lines) (m.date <= COUNT_DATE ? add(outQ, l.itemId, l.qty) : add(afterCount, l.itemId, -l.qty));
  const opening = [], countAdj = [];
  const skus = new Set([...physical.keys(), ...inQ.keys(), ...outQ.keys(), ...retQ.keys()]);
  const itemsById = new Map(db.items.map((i) => [i.id, i]));
  for (const id of [...skus].sort()) {
    const it = itemsById.get(id) || db.items.find((i) => i.id === id);
    const P = physical.get(id) || 0, Rc = (inQ.get(id) || 0) + (retQ.get(id) || 0), I = outQ.get(id) || 0;
    const derived = P - Rc + I;
    const notes = [];
    if (!onSheet.has(id)) notes.push('Not on the physical stock sheet: physical taken as 0');
    if (retQ.get(id)) notes.push(`Receipts include ${retQ.get(id)} returned from a site`);
    if (it.priceToConfirm) notes.push('New item, price to confirm');
    let adj = 0;
    if (derived > 0) opening.push({ itemId: id, qty: derived, unitPrice: Number(it.unitPrice) || 0, employeeId: null });
    if (derived < 0) {
      adj = derived;
      countAdj.push({ itemId: id, qty: derived, unitPrice: Number(it.unitPrice) || 0, employeeId: null });
      notes.unshift(`Negative opening: posted 0 opening and a physical count adjustment of ${derived} on 1 Dec 2026`);
    }
    // the running balance can still dip below zero when the sheet records an issue before its receipt
    const ev = [];
    if (derived > 0) ev.push([OPENING_DATE, derived]);
    for (const m of pos) for (const g of m.receipts) for (const l of g.lines) if (l.itemId === id) ev.push([g.date, l.qty]);
    for (const m of returns) for (const l of m.lines) if (l.itemId === id) ev.push([m.date, l.qty]);
    for (const m of dcs) for (const l of m.lines) if (l.itemId === id) ev.push([m.date, -l.qty]);
    if (adj) ev.push([COUNT_DATE, adj]);
    ev.sort((a, b) => a[0].localeCompare(b[0]) || b[1] - a[1]);
    let bal = 0, low = 0, lowAt = '';
    for (const [dt, q] of ev) { bal += q; if (bal < low) { low = bal; lowAt = dt; } }
    if (low < 0 && !adj) notes.push(`Balance goes to ${low} on ${lowAt} (issue recorded before its receipt)`);
    R.recon.push({ sku: id, item: `${it.name}${it.variant ? ` (${it.variant})` : ''}`, size: it.size, physical: P, receipts: Rc, issues: I, derivedOpening: derived, openingPosted: Math.max(0, derived), adjustment: adj, note: notes.join('; ') });
  }
  const adjBase = (date, reason, lines, remarks) => ({ id: nextId('M'), docNo: nextDocNo('Adjustment', date), type: 'Adjustment', date, status: 'Posted', reason, remarks, lines, source: 'history', importBatch: batch.id, createdBy: BY, createdAt: now, updatedAt: now });
  const openingMov = opening.length ? adjBase(OPENING_DATE, 'Opening stock', opening, `Opening stock as on 31 Mar 2026, derived from the physical stock on 1 Dec 2026 (sheet "Stock in Inventory") less receipts plus issues from 1 Apr. Loaded from ${fileName}.`) : null;
  const countMov = countAdj.length ? adjBase(COUNT_DATE, 'Physical count', countAdj, `Physical count 1 Dec 2026: SKUs whose derived opening was negative (issues recorded without a matching receipt). Loaded from ${fileName}.`) : null;

  // ================= post =================
  for (const m of [openingMov, ...pos, ...returns, ...dcs, countMov].filter(Boolean)) { db.movements.push(m); created('movements', m.id); }

  // ================= reorder levels from Apr-Sep issues =================
  const used = new Map();
  for (const m of dcs) if (m.date >= ROL_FROM && m.date <= ROL_TO) for (const l of m.lines) add(used, l.itemId, l.qty);
  for (const it of db.items) {
    if (it.active === false) continue;
    const total = used.get(it.id) || 0;
    const avg = total / ROL_MONTHS;
    const nl = total > 0 ? Math.max(5, Math.ceil((avg * 1.5) / 5) * 5) : 0;
    const nq = total > 0 ? Math.max(10, Math.ceil((avg * 2) / 10) * 10) : 0;
    const row = { sku: it.id, item: `${it.name}${it.variant ? ` (${it.variant})` : ''}`, size: it.size, issuedAprSep: total, avgPerMonth: +avg.toFixed(1), oldLevel: Number(it.reorderLevel) || 0, newLevel: nl, oldQty: Number(it.reorderQty) || 0, newQty: nq, note: '' };
    if (it.reorderLocked) { row.newLevel = row.oldLevel; row.newQty = row.oldQty; row.note = `Kept: manual reorder level (formula gives ${nl} / ${nq})`; }
    else if (nl !== row.oldLevel || nq !== row.oldQty) {
      if (!(batch.created.items || []).includes(it.id)) snapshot('items', it);
      it.reorderLevel = nl;
      it.reorderQty = nq;
    }
    R.reorder.push(row);
  }

  // ================= summary =================
  const sum = (arr, f) => arr.reduce((a, x) => a + f(x), 0);
  R.counts = {
    deliveryRowsRead: dRows.length, dcs: dcs.length, dcPieces: sum(dcs, (m) => sum(m.lines, (l) => l.qty)),
    receiptRowsRead: rRows.length, purchases: pos.length, receiptPieces: sum(pos, (m) => sum(m.lines, (l) => l.qty)), returns: returns.length, returnPieces: sum(returns, (m) => sum(m.lines, (l) => l.qty)),
    physicalPieces: physTotal, openingSkus: opening.length, openingPieces: sum(opening, (l) => l.qty), negativeOpenings: countAdj.length, negativePieces: sum(countAdj, (l) => l.qty),
    newItems: R.newItems.length, newSites: R.newSites.length, newVendors: (batch.created.vendors || []).length, sitesMatched: R.siteMatches.filter((s) => s.how !== 'new site').length,
    flaggedRows: R.flagged.length, noStatusRows: R.flagged.filter((f) => /no delivery status/i.test(f.issue)).length, notLoadedRows: R.flagged.filter((f) => f.loaded === 'Not loaded').length,
    reorderChanged: R.reorder.filter((x) => x.oldLevel !== x.newLevel || x.oldQty !== x.newQty).length,
  };
  // check: stock on 1 Dec equals the physical count for every SKU on the sheet
  const bal = new Map();
  for (const m of [openingMov, ...pos, ...returns, ...dcs, countMov].filter(Boolean)) {
    if (m.type === 'Purchase') { for (const g of m.receipts) if (g.date <= COUNT_DATE) for (const l of g.lines) add(bal, l.itemId, l.qty); continue; }
    if (m.date > COUNT_DATE) continue;
    for (const l of m.lines) add(bal, l.itemId, m.type === 'Delivery' ? -l.qty : l.qty);
  }
  R.counts.skusMatchingPhysical = [...physical].filter(([id, q]) => (bal.get(id) || 0) === q).length;
  R.counts.skusOnPhysicalSheet = physical.size;
  R.counts.movementsAfterCount = afterCount.size;
  batch.rows = dRows.length + rRows.length;
  batch.summary = Object.fromEntries(Object.entries(batch.created).map(([k, v]) => [k, v.length]));
  batch.summary.updated = batch.updated.length;
  batch.counts = R.counts;
  db.importBatches ||= [];
  db.importBatches.unshift(batch);
  return { batch, report: R };
}

// Go-live: archive every transaction into a backup and start clean on the cutover date (also used by the route)
export async function goLive(db, store, date, user) {
  const name = `golive-archive-${date}-${Date.now()}.json`;
  await store.backupNamed(name);
  const archived = { movements: db.movements.length, requests: db.requests.length, mails: (db.mails || []).length, employees: db.employees.filter((e) => e.demo).length };
  db.movements = [];
  db.requests = [];
  db.mails = [];
  db.employees = db.employees.filter((e) => !e.demo);
  db.importBatches = [];
  db.meta.goLive = { date, at: new Date().toISOString(), by: user?.name || BY, backup: name, archived };
  store.audit(user || { name: BY }, 'reset', 'system', '-', `Go-live on ${date}: archived ${archived.movements} transactions and ${archived.requests} requests to ${name}`);
  return db.meta.goLive;
}

// ---------------- report ----------------
export async function writeReport(report, batch, { xlsxPath, mdPath, fileName, goLiveResult, dryRun }) {
  const R = report, C = R.counts;
  const wb = new ExcelJS.Workbook();
  const sheet = (name, columns, rows) => {
    const ws = wb.addWorksheet(name);
    ws.columns = columns.map(([header, key, width]) => ({ header, key, width: width || Math.max(10, header.length + 2) }));
    ws.getRow(1).font = { bold: true };
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    rows.forEach((r) => ws.addRow(r));
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
  };
  sheet('Summary', [['Measure', 'k', 44], ['Value', 'v', 18]], [
    { k: 'Source workbook', v: fileName }, { k: dryRun ? 'Mode' : 'Import batch', v: dryRun ? 'Preview (nothing saved)' : batch.id },
    { k: 'Go-live reset', v: goLiveResult ? `${goLiveResult.date}: archived ${goLiveResult.archived.movements} movements, ${goLiveResult.archived.requests} requests (${goLiveResult.backup})` : 'not run' },
    ...Object.entries(C).map(([k, v]) => ({ k, v })),
  ]);
  sheet('Reconciliation', [['SKU', 'sku'], ['Item', 'item', 34], ['Size', 'size', 8], ['Physical 1 Dec', 'physical'], ['Receipts', 'receipts'], ['Issues', 'issues'], ['Derived opening', 'derivedOpening'], ['Opening posted 31 Mar', 'openingPosted'], ['Adjustment 1 Dec', 'adjustment'], ['Note', 'note', 80]], R.recon);
  sheet('Negative openings', [['SKU', 'sku'], ['Item', 'item', 34], ['Size', 'size', 8], ['Physical', 'physical'], ['Receipts', 'receipts'], ['Issues', 'issues'], ['Derived opening', 'derivedOpening'], ['Adjustment 1 Dec', 'adjustment']], R.recon.filter((x) => x.adjustment < 0));
  sheet('Reorder levels', [['SKU', 'sku'], ['Item', 'item', 34], ['Size', 'size', 8], ['Issued Apr-Sep', 'issuedAprSep'], ['Avg / month', 'avgPerMonth'], ['Old level', 'oldLevel'], ['New level', 'newLevel'], ['Old qty', 'oldQty'], ['New qty', 'newQty'], ['Note', 'note', 40]], R.reorder);
  sheet('Flagged rows', [['Sheet', 'sheet', 20], ['Row', 'row', 8], ['Loaded', 'loaded', 12], ['Issue', 'issue', 100]], R.flagged);
  sheet('New items', [['SKU', 'sku'], ['Item', 'item', 36], ['Size', 'size'], ['Category', 'category', 14], ['Price used', 'price'], ['Price taken from', 'priceFrom', 30], ['Why added', 'why', 40]], R.newItems);
  sheet('New sites', [['Site (as in the sheet)', 'site', 50], ['New id', 'id'], ['First seen', 'firstRow', 22], ['Closest existing site', 'closest', 50]], R.newSites);
  sheet('Site matching', [['Sheet text', 'sheetText', 40], ['Matched site', 'site', 40], ['Site id', 'siteId'], ['Customer', 'customer', 40], ['How', 'how', 40], ['Score', 'score']], R.siteMatches);
  sheet('Vendors', [['Sheet text', 'sheetText', 26], ['Vendor', 'vendor', 30], ['Id', 'id'], ['How', 'how', 18], ['First row', 'firstRow']], R.vendors);
  sheet('Receipt amounts', [['Row', 'row'], ['PO', 'docNo', 16], ['Date', 'date', 12], ['Vendor', 'vendor', 24], ['Pieces', 'qty'], ['Value at master price', 'masterValue'], ['incl. GST', 'masterValueInclGst'], ['Sheet amount', 'sheetAmount'], ['Check', 'check', 26]], R.receiptAmounts);
  sheet('People', [['Kind', 'kind', 14], ['Name used', 'name', 24], ['Spellings in the sheet', 'spellings', 60]], R.people);
  sheet('Remapped by remark', [['Sheet', 'sheet'], ['Row', 'row'], ['Column', 'from', 26], ['Loaded as', 'to', 40], ['Qty', 'qty'], ['Why', 'why', 50]], R.remaps);
  await wb.xlsx.writeFile(xlsxPath);

  const t = (rows, cols) => [`| ${cols.map((c) => c[0]).join(' | ')} |`, `|${cols.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${cols.map((c) => String(r[c[1]] ?? '').replace(/\|/g, '/')).join(' | ')} |`)].join('\n');
  const md = [
    `# Data load 2026: reconciliation report`,
    ``,
    `Source: \`data/source/${fileName}\`. ${dryRun ? 'Preview only, nothing saved.' : `Import batch **${batch.id}** (Import page, can be undone).`}`,
    ``,
    `## Go-live reset`,
    goLiveResult ? `Cutover **${goLiveResult.date}**: archived ${goLiveResult.archived.movements} movements, ${goLiveResult.archived.requests} requests and ${goLiveResult.archived.mails} mails to \`${goLiveResult.backup}\`.` : 'Not run.',
    ``,
    `## Counts`,
    t(Object.entries(C).map(([k, v]) => ({ k, v })), [['Measure', 'k'], ['Value', 'v']]),
    ``,
    `Opening stock is posted on 31 Mar 2026 as one adjustment: for each SKU, physical stock on 1 Dec 2026 less receipts plus issues from 1 Apr. ${C.skusMatchingPhysical} of ${C.skusOnPhysicalSheet} SKUs on the physical sheet show exactly the counted stock on 1 Dec.`,
    ``,
    `## Negative openings (${R.recon.filter((x) => x.adjustment < 0).length})`,
    `Posted as 0 opening plus a "Physical count" adjustment on 1 Dec 2026.`,
    ``,
    t(R.recon.filter((x) => x.adjustment < 0), [['SKU', 'sku'], ['Item', 'item'], ['Size', 'size'], ['Physical', 'physical'], ['Receipts', 'receipts'], ['Issues', 'issues'], ['Derived', 'derivedOpening'], ['Adjustment', 'adjustment']]),
    ``,
    `## New items (${R.newItems.length}, price to confirm)`,
    t(R.newItems, [['SKU', 'sku'], ['Item', 'item'], ['Size', 'size'], ['Price', 'price'], ['From', 'priceFrom'], ['Why', 'why']]),
    ``,
    `## New sites (${R.newSites.length})`,
    t(R.newSites, [['Sheet text', 'site'], ['Id', 'id'], ['First seen', 'firstRow'], ['Closest existing', 'closest']]),
    ``,
    `## Vendors`,
    t(R.vendors, [['Sheet text', 'sheetText'], ['Vendor', 'vendor'], ['How', 'how']]),
    ``,
    `## Receipt amounts vs item master`,
    t(R.receiptAmounts.filter((x) => !/^Matches/.test(x.check)), [['Row', 'row'], ['PO', 'docNo'], ['Vendor', 'vendor'], ['Pieces', 'qty'], ['Master value', 'masterValue'], ['incl. GST', 'masterValueInclGst'], ['Sheet', 'sheetAmount'], ['Check', 'check']]),
    ``,
    `## Flagged rows (${R.flagged.length})`,
    t(R.flagged, [['Sheet', 'sheet'], ['Row', 'row'], ['Loaded', 'loaded'], ['Issue', 'issue']]),
    ``,
    `## Remapped by remark`,
    t(R.remaps, [['Row', 'row'], ['Column', 'from'], ['Loaded as', 'to'], ['Qty', 'qty'], ['Why', 'why']]),
    ``,
    `## Reorder levels changed (${R.reorder.filter((x) => x.oldLevel !== x.newLevel || x.oldQty !== x.newQty).length})`,
    `From the issues of Apr-Sep 2026: level = 1.5 x monthly average (min 5, multiple of 5), quantity = 2 x monthly average (min 10, multiple of 10).`,
    ``,
    t(R.reorder.filter((x) => x.oldLevel !== x.newLevel || x.oldQty !== x.newQty), [['SKU', 'sku'], ['Item', 'item'], ['Size', 'size'], ['Issued Apr-Sep', 'issuedAprSep'], ['Old level', 'oldLevel'], ['New level', 'newLevel'], ['Old qty', 'oldQty'], ['New qty', 'newQty']]),
    ``,
    `## Requesters and site managers (spellings merged)`,
    t(R.people, [['Kind', 'kind'], ['Name', 'name'], ['Spellings', 'spellings']]),
    ``,
    ...(R.notes.length ? ['## Notes', ...R.notes.map((n) => `- ${n}`), ''] : []),
    `The full per-SKU reconciliation (all SKUs, physical, receipts, issues, derived opening, adjustment, note) is in \`docs/data-load-2026-12-report.xlsx\`.`,
  ].join('\n');
  const fs = await import('node:fs');
  fs.writeFileSync(mdPath, md);
}
