// Settings > Data import. Blank .xlsx templates, then upload -> parse -> validate -> preview (row-numbered errors,
// unmatched names with suggestions, optional mapping) -> commit as ONE batch -> undo the whole batch.
import crypto from 'node:crypto';
import ExcelJS from 'exceljs';
import { localDate } from './dates.js';
import { computeStock, purchaseStatusFromReceipts, lineEffects } from './stock.js';
import { roleNames, ROLE } from './perms.js';
import { sizeSort } from './migrate.js';
import { CLASS_FIELDS, CONTRACT_STATUSES, settleContract } from './contracts.js';
import { reviewSheets, planReview, applyReview } from './classreview.js';

// v4.3.0: who may use a kind outside the Data import page (Data import itself needs import.manage for every kind)
export const KIND_PERMS = { employees: ['employees.import'], customers: ['sites.edit'], sites: ['sites.edit'], contracts: ['sites.edit'], usersites: ['users.manage'], billing: ['sites.edit'], timeline: ['sites.edit'] };
export const kindAllowed = (kind, req) => (KIND_PERMS[kind] || []).some((p) => req.can(p)) && (kind !== 'usersites' || (req.user.role === 'Admin' && !req.viewAs));
const CLASS_COLS = [['Segment', 'Optional, for example Residential, Commercial or Industrial.'], ['Business unit', 'Optional, for example RESCOM, TSS or IAM.'], ['Region', 'Optional, for example TN, KA or MH.']];

// ---------- templates ----------
export const KINDS = {
  master: {
    title: 'Customers, sites and contracts',
    columns: [
      ['Customer', 'Customer (client) name. Created if new.', true],
      ['Site', 'Site name. Matched to an existing site by name, alias or site code; created if new.', true],
      ['Site code', 'Optional. Your site code.'],
      ['Contract code', 'Contract code, unique within the site. Created or updated.', true],
      ['Contract name', 'Optional. Defaults to the contract code.'],
      ['OP manager', 'Operations manager name. Created if new.', true],
      ['OM email', 'OP manager e-mail, used for approval mails.'],
      ['Approved PO headcount', 'Optional. Budget = headcount x budget per head (Settings).'],
      ['Monthly budget', 'Optional. Used only when there is no headcount.'],
      ['Site manager', 'Optional.'],
      ...CLASS_COLS.map(([h, d]) => [h, `${d} Set on the customer (blank: left as it is).`]),
    ],
    example: ['Green Meadows Owners Association', 'Green Meadows', 'GM01', 'GM01-HK', 'Green Meadows Housekeeping', 'Ravi Kumar', 'ravi.kumar@example.com', 40, '', 'Suresh', 'Residential', 'RESCOM', 'TN'],
  },
  // v4.3.0: one template per master (Masters > Customers / Sites / Contracts), user-site mapping (Users)
  customers: {
    title: 'Customers',
    columns: [
      ['Customer code', 'Optional. Matches an existing customer; a new customer gets a code when blank.'],
      ['Customer name', 'Customer (client) name. Matched by code, then by name.', true],
      ...CLASS_COLS,
      ['OP manager approval', 'Default, Mandatory or Optional. Blank: Default.'],
      ['Active', 'Yes or No. Blank: Yes.'],
    ],
    example: ['', 'Green Meadows Owners Association', 'Residential', 'RESCOM', 'TN', 'Default', 'Yes'],
  },
  sites: {
    title: 'Sites',
    columns: [
      ['Site name', 'Matched to an existing site by site code, then by name or alias; created if new.', true],
      ['Site code', 'Optional. Your site code.'],
      ['Customer', 'Customer name or code (must exist; import customers first).', true],
      ['OP manager', 'Optional. Site OP manager (must exist).'],
      ['Site manager', 'Optional.'], ['City', 'Optional.'],
      ...CLASS_COLS.map(([h, d]) => [h, `${d} Blank: inherited from the customer.`]),
      ['Active', 'Yes or No. Blank: Yes.'],
    ],
    example: ['Green Meadows', 'GM01', 'Green Meadows Owners Association', 'Ravi Kumar', 'Suresh', 'Chennai', '', '', '', 'Yes'],
  },
  contracts: {
    title: 'Contracts',
    columns: [
      ['Contract code', 'Unique. Matches an existing contract; created if new.', true],
      ['Contract name', 'Optional. Defaults to the code.'],
      ['Customer', 'Optional. Customer name or code. Default: the customer of the first site.'],
      ['Sites', 'One or more site names or site codes, separated by commas.', true],
      ['OP manager', 'Optional. Contract OP manager (must exist).'],
      ['Start date', 'Optional. YYYY-MM-DD or a date cell.'], ['End date', 'Optional.'],
      ['Approved PO headcount', 'Optional. Budget = headcount x rate per head.'],
      ['Rate per head', 'Optional. Rupees per head per month. Blank: Settings value (250).'],
      ['PO number', 'Optional. Customer PO number.'],
      ['Baseline monthly budget', 'Optional. Used only when there is no headcount.'],
      ['Status', `Optional. ${CONTRACT_STATUSES.join(', ')}. Blank: Active.`],
    ],
    example: ['GM01-HK', 'Green Meadows Housekeeping', 'Green Meadows Owners Association', 'Green Meadows', 'Ravi Kumar', '2026-04-01', '2027-03-31', 40, 250, 'PO-4500123', '', 'Active'],
  },
  usersites: {
    title: 'User-site mapping (access scope)',
    columns: [
      ['User email', 'E-mail (or username) of an existing user.', true],
      ['Sites', 'Site names or codes, separated by commas.'],
      ['Customers', 'Customer names or codes: all their sites, now and in future.'],
      ['Segments', 'Segment values, separated by commas: every site of that segment.'],
      ['Business units', 'Business unit values, separated by commas.'],
      ['Regions', 'Region values, separated by commas.'],
      ['OP manager', 'Optional. Every site of that OP manager.'],
      ['Mode', 'Add (default): adds to what the user has. Replace: the row becomes the user\'s whole scope.'],
    ],
    example: ['ravi.kumar@example.com', 'Green Meadows, GM02', '', '', '', '', '', 'Add'],
  },
  vendors: {
    title: 'Vendors',
    columns: [['Vendor', 'Vendor name. Matched by name; created or updated.', true], ['Contact person', ''], ['Phone', ''], ['Email', 'Purchase orders are mailed here.'], ['GSTIN', '']],
    example: ['Sample Garments', 'Anand', '9800000000', 'orders@example.com', '33ABCDE1234F1Z5'],
  },
  users: {
    title: 'Users and roles',
    columns: [
      ['Name', 'Full name.', true],
      ['Email', 'Work e-mail. With Microsoft sign-in this must be the sign-in address.', true],
      ['Role', 'Admin, Store Manager, Help Desk, Shift Incharge / Supervisor, HR Recruiter (or a role added in Roles and permissions).', true],
      ['Sites', 'Sites this user looks after, separated by commas (site name or site code). Needed for Supervisor and HR roles.'],
      ['Customers', 'Optional. Customers (all their sites), separated by commas.'],
      ['OP manager', 'Optional. Link to an OP manager: the user then also sees every site of that OP manager.'],
      ['Approver', 'Yes if this user approves requests for their sites.'],
    ],
    example: ['Ravi Kumar', 'ravi.kumar@example.com', 'Shift Incharge / Supervisor', 'Green Meadows', '', '', 'No'],
  },
  items: {
    title: 'Items (item master)',
    columns: [
      ['Category', 'Category, for example Shirts. Created if new.', true], ['Item', 'Item name, for example Shirt.', true], ['Variant / colour', 'Optional, for example Full Sleeve or Blue.'],
      ['Size', 'One size per row. Use Free for one-size items.', true], ['UOM', 'Pcs, Pair or Set. Default from the category.'], ['HSN', '4 to 8 digits. Default from the category.'],
      ['GST %', 'Default from the category.'], ['Rate', 'Unit rate (cost).'], ['Reorder level', ''], ['Reorder qty', ''], ['Default vendor', 'Vendor name as in Vendors.'], ['Opening stock', 'Optional quantity on hand today.'],
    ],
    example: ['Shirts', 'Shirt', 'Half Sleeve Blue', '40', 'Pcs', '6205', 5, 320, 5, 10, 'Sample Garments', 12],
  },
  employees: {
    title: 'Employees and new joiners',
    columns: [
      ['Employee ID', 'Your employee code. Matched to update an existing employee.'], ['Name', 'Full name.', true], ['Site', 'Site name or site code.', true], ['Designation', ''], ['Gender', ''], ['Phone', ''],
      ['Joining date', 'For new joiners: the date they start (YYYY-MM-DD).'], ['Status', 'Joining, Active or Exited. Default Active (Joining when the joining date is later than today).'],
      ['Shirt size', ''], ['Pant size', ''], ['T-shirt size', ''], ['Shoe size', ''],
    ],
    example: ['E10234', 'Priya S', 'Green Meadows', 'Housekeeping', 'F', '9800000000', '2026-12-15', 'Joining', '38', '32', 'M', '6'],
  },
  stock: {
    title: 'Opening or physical stock',
    columns: [
      ['Stock date', 'Date the stock was counted (YYYY-MM-DD or a date cell). Posted as an adjustment on that date.', true],
      ['SKU', 'Optional. If given, it is used to find the item.'],
      ['Item', 'Item name as in the Items master, for example "Shirt (Full Sleeve)". See the Items sheet.', true],
      ['Size', 'Size as in the Items master.', true],
      ['Qty', 'Counted quantity on hand. The app posts the difference to what it holds on that date.', true],
    ],
    example: ['2026-11-30', '', 'Shirt (Full Sleeve)', '40', 25],
  },
  receipts: {
    title: 'Receipts (purchases with GRN)',
    columns: [
      ['Date', 'Receipt (GRN) date.', true], ['Vendor', 'Vendor name as in Vendors.', true], ['PO no', 'Your PO number. Rows with the same vendor and PO no become one purchase order.', true],
      ['GRN / invoice no', 'Rows with the same number become one goods receipt.', true], ['Item', '', true], ['Size', '', true], ['Qty', 'Quantity received.', true], ['Rate', 'Unit rate. Defaults to the item price.'],
    ],
    example: ['2026-11-30', 'Sample Garments', 'PO-1001', 'INV-555', 'Shirt (Full Sleeve)', '40', 20, 336],
  },
  issues: {
    title: 'Issues (delivery challans)',
    columns: [
      ['DC no', 'Your DC number. Rows with the same DC no become one delivery challan.', true], ['Request date', ''], ['Delivery date', 'Issue date (stock goes out on this date).', true],
      ['Customer', 'Optional, for checking.'], ['Site', 'Site name as in Sites.', true], ['Contract', 'Contract code or name of that site.'], ['OM', 'Optional. Defaults to the contract OP manager.'],
      ['Requester', ''], ['Requester role', ''], ['Item', '', true], ['Size', '', true], ['Qty', '', true], ['Mode', 'Courier, Porter, By Hand, Direct or Portal.'], ['Courier id', ''], ['Porter cost', 'Per DC (first row of the DC is used).'],
    ],
    example: ['DC-5001', '2026-11-28', '2026-11-30', 'Green Meadows Owners Association', 'Green Meadows', 'GM01-HK', 'Ravi Kumar', 'Suresh', 'FM', 'Shirt (Full Sleeve)', '40', 2, 'By Hand', '', 0],
  },
};

export async function templateWorkbook(db, kind) {
  const k = KINDS[kind];
  if (!k) throw Object.assign(new Error('Unknown template'), { status: 404 });
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Uniforms Inventory';
  const ws = wb.addWorksheet('Data');
  ws.columns = k.columns.map(([h]) => ({ header: h, width: Math.max(14, h.length + 4) }));
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F2A44' } };
  const ex = ws.addRow(k.example);
  ex.font = { italic: true, color: { argb: 'FF888888' } };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  const notes = wb.addWorksheet('Notes');
  notes.columns = [{ header: 'Column', width: 26 }, { header: 'Required', width: 10 }, { header: 'What to enter', width: 90 }];
  notes.getRow(1).font = { bold: true };
  for (const [h, d, req] of k.columns) notes.addRow([h, req ? 'Yes' : '', d]);
  notes.addRow([]);
  for (const t of [
    `Template: ${k.title}. Fill the Data sheet, one row per line, from row 2.`,
    'Row 2 is an example. Overwrite or delete it; if it is left unchanged it is ignored.',
    'Do not rename or reorder the columns in row 1.',
    'Dates: YYYY-MM-DD, DD-MM-YYYY, DD/MM/YYYY or an Excel date cell. Dates are India time (IST).',
    'Upload it with the Import button on the page (or Settings > Data import). You see a preview with every problem by row number before anything is saved, and you can undo a whole import.',
  ]) notes.addRow(['', '', t]);
  if (['stock', 'receipts', 'issues'].includes(kind)) {
    const it = wb.addWorksheet('Items');
    it.columns = [{ header: 'SKU', width: 12 }, { header: 'Item', width: 34 }, { header: 'Size', width: 8 }, { header: 'Category', width: 16 }];
    it.getRow(1).font = { bold: true };
    for (const i of db.items.filter((x) => x.active !== false)) it.addRow([i.sku, label(i), i.size, i.category]);
  }
  if (kind === 'issues') {
    const st = wb.addWorksheet('Sites');
    st.columns = [{ header: 'Site', width: 40 }, { header: 'Customer', width: 40 }, { header: 'Contract codes', width: 50 }];
    st.getRow(1).font = { bold: true };
    for (const s of db.sites.filter((x) => x.active !== false)) st.addRow([s.name, s.customerName || '', (s.contracts || []).map((c) => c.code).join(', ')]);
  }
  return wb;
}

// ---------- parsing helpers ----------
const label = (i) => `${i.name}${i.variant ? ` (${i.variant})` : ''}`;
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
function cellText(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    if ('result' in v) return cellText(v.result);
    if ('richText' in v) return v.richText.map((x) => x.text).join('');
    if ('text' in v) return String(v.text);
  }
  return typeof v === 'string' ? v.trim() : v;
}
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
export function parseDate(v) {
  const pad = (n) => String(n).padStart(2, '0');
  if (v instanceof Date && !Number.isNaN(v.getTime())) return `${v.getUTCFullYear()}-${pad(v.getUTCMonth() + 1)}-${pad(v.getUTCDate())}`;
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + v * 864e5);
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }
  const s = String(v || '').trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) return valid(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s);
  if (m) return valid(+m[3], +m[2], +m[1]);
  m = /^(\d{1,2})[-\s/]([A-Za-z]{3})[A-Za-z]*[-\s/,]+(\d{4})$/.exec(s);
  if (m && MONTHS[m[2].toLowerCase()]) return valid(+m[3], MONTHS[m[2].toLowerCase()], +m[1]);
  return null;
  function valid(y, mo, d) {
    const t = new Date(Date.UTC(y, mo - 1, d));
    return t.getUTCMonth() === mo - 1 && t.getUTCDate() === d ? `${y}-${pad(mo)}-${pad(d)}` : null;
  }
}
const num = (v) => (v === '' || v === null || v === undefined ? null : Number(String(v).replace(/,/g, '')));

function bigrams(s) {
  const t = ` ${norm(s)} `;
  const out = new Map();
  for (let i = 0; i < t.length - 1; i++) out.set(t.slice(i, i + 2), (out.get(t.slice(i, i + 2)) || 0) + 1);
  return out;
}
function similarity(a, b) {
  const A = bigrams(a), B = bigrams(b);
  let inter = 0, total = 0;
  for (const [k, n] of A) { inter += Math.min(n, B.get(k) || 0); total += n; }
  for (const n of B.values()) total += n;
  return total ? (2 * inter) / total : 0;
}
const suggest = (value, options, n = 3) =>
  options.map((o) => ({ ...o, score: similarity(value, o.label) })).filter((o) => o.score > 0.3).sort((a, b) => b.score - a.score).slice(0, n).map(({ id, label: l }) => ({ id, label: l }));

export async function readRows(base64, kind) {
  const k = KINDS[kind];
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(Buffer.from(base64, 'base64'));
  } catch {
    throw Object.assign(new Error('This is not a readable .xlsx file. Use the template from this page.'), { status: 400 });
  }
  const ws = wb.getWorksheet('Data') || wb.worksheets[0];
  if (!ws) throw Object.assign(new Error('The workbook has no sheets.'), { status: 400 });
  const header = (ws.getRow(1).values || []).slice(1).map((v) => norm(cellText(v)));
  const idx = {};
  const missing = [];
  for (const [h] of k.columns) {
    const i = header.indexOf(norm(h));
    if (i < 0) missing.push(h);
    else idx[h] = i + 1;
  }
  const required = k.columns.filter((c) => c[2]).map((c) => c[0]);
  if (missing.some((h) => required.includes(h))) throw Object.assign(new Error(`Missing columns in row 1: ${missing.filter((h) => required.includes(h)).join(', ')}. Use the template from this page.`), { status: 400 });
  const rows = [];
  const exampleKey = JSON.stringify(k.example.map((v) => norm(v)));
  ws.eachRow({ includeEmpty: false }, (row, n) => {
    if (n === 1) return;
    const rec = { _row: n };
    let any = false;
    for (const [h] of k.columns) {
      const v = idx[h] ? cellText(row.getCell(idx[h]).value) : '';
      rec[h] = v;
      if (v !== '' && v !== null) any = true;
    }
    if (!any) return;
    const asText = JSON.stringify(k.columns.map(([h]) => norm(rec[h] instanceof Date ? parseDate(rec[h]) : rec[h])));
    if (n === 2 && asText === exampleKey) return; // untouched example row
    rows.push(rec);
  });
  return rows;
}

// ---------- matching ----------
function matchers(db, mappings = {}) {
  const items = db.items.filter((i) => i.active !== false);
  const itemOpts = (size) => items.filter((i) => !size || norm(i.size) === norm(size)).map((i) => ({ id: i.id, label: `${label(i)} size ${i.size}` }));
  const findItem = (sku, name, size) => {
    const mapped = mappings[`item:${norm(name)}|${norm(size)}`];
    if (mapped) return db.items.find((i) => i.id === mapped) || null;
    if (sku) {
      const bySku = db.items.find((i) => norm(i.sku) === norm(sku));
      if (bySku) return bySku;
    }
    const n = norm(name);
    return items.find((i) => norm(i.size) === norm(size) && [label(i), `${i.name} ${i.variant || ''}`, i.variant ? null : i.name].filter(Boolean).some((x) => norm(x) === n)) || null;
  };
  const siteOpts = db.sites.filter((s) => s.active !== false).map((s) => ({ id: s.id, label: s.name }));
  const findSite = (name) => {
    const mapped = mappings[`site:${norm(name)}`];
    if (mapped) return db.sites.find((s) => s.id === mapped) || null;
    const n = norm(name);
    const list = db.sites.filter((s) => [s.name, s.siteCode, ...(s.aliases || [])].some((x) => x && norm(x) === n));
    return list.find((s) => s.active !== false) || list[0] || null;
  };
  const vendorOpts = db.vendors.filter((v) => v.active !== false).map((v) => ({ id: v.id, label: v.name }));
  const findVendor = (name) => {
    const mapped = mappings[`vendor:${norm(name)}`];
    if (mapped) return db.vendors.find((v) => v.id === mapped) || null;
    return db.vendors.find((v) => norm(v.name) === norm(name)) || null;
  };
  const omOpts = db.opManagers.filter((o) => o.active !== false).map((o) => ({ id: o.id, label: o.name }));
  const findOm = (name) => {
    const mapped = mappings[`om:${norm(name)}`];
    if (mapped) return db.opManagers.find((o) => o.id === mapped) || null;
    return db.opManagers.find((o) => norm(o.name) === norm(name)) || null;
  };
  return { findItem, itemOpts, findSite, siteOpts, findVendor, vendorOpts, findOm, omOpts };
}

// ---------- validate + plan ----------
const pending = new Map(); // token -> { kind, plan, at, userId }

const listOf = (v) => String(v ?? '').split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);
const yes = (v, d = true) => (v === '' || v === null || v === undefined ? d : /^(y|yes|true|1|active)$/i.test(String(v).trim()));
const findCustomer = (db, v) => db.customers.find((x) => norm(x.code) === norm(v)) || db.customers.find((x) => norm(x.name) === norm(v)) || null;
const custOpts = (db) => db.customers.filter((x) => x.active !== false).map((x) => ({ id: x.code, label: x.name }));

/** which import a preview token belongs to (route guard) */
export const pendingKind = (token) => (token && pending.get(token)?.kind) || '';

export async function preview(db, kind, { file, fileName, mappings = {}, options = {} }, user, opts = {}) {
  const dupMode = options.duplicates === 'skip' ? 'skip' : 'update';
  if (!KINDS[kind]) throw Object.assign(new Error('Unknown import type'), { status: 404 });
  // v4.3.1: the reviewed Segment / BU / Region suggestions workbook (Customers + Sites sheets with a Keep? column)
  if (kind === 'customers' || kind === 'sites') {
    const sheets = await reviewWorkbook(file);
    if (sheets) return previewReview(db, kind, sheets, { fileName, mappings }, user, opts);
  }
  const rows = await readRows(file, kind);
  const errors = [];
  const unmatched = [];
  const seenUnmatched = new Set();
  const err = (row, column, message) => errors.push({ row, column, message });
  const miss = (row, column, value, field, options, key) => {
    const k = `${field}:${key ?? norm(value)}`;
    if (seenUnmatched.has(k)) {
      unmatched.find((u) => u.key === k).rows.push(row);
      return;
    }
    seenUnmatched.add(k);
    // 'text' as well as 'value': users without amounts.view lose every 'value' key in API answers
    unmatched.push({ key: k, row, rows: [row], column, value: String(value), text: String(value), field, suggestions: suggest(String(value), options) });
  };
  const M = matchers(db, mappings);
  const custOf = (v) => findCustomer(db, v) || db.customers.find((x) => x.code === mappings[`customer:${norm(v)}`]) || null;
  const today = localDate();
  if (!rows.length) err(0, '', 'No data rows found. Fill the Data sheet from row 2.');
  const plan = { kind, fileName: fileName || '', rows: rows.length, ops: [], dupMode };
  const inScope = (siteId) => !opts.sites || opts.sites.has(siteId);
  const summary = {};

  const reqd = (r, cols) => {
    let ok = true;
    for (const c of cols) if (r[c] === '' || r[c] === null || r[c] === undefined) { err(r._row, c, `${c} is required.`); ok = false; }
    return ok;
  };
  const itemOf = (r) => {
    const it = M.findItem(r.SKU, r.Item, r.Size);
    if (!it) miss(r._row, 'Item', `${r.Item} size ${r.Size}`, 'item', M.itemOpts(r.Size).length ? M.itemOpts(r.Size) : M.itemOpts(), `${norm(r.Item)}|${norm(r.Size)}`);
    return it;
  };
  const qtyOf = (r, col = 'Qty', allowZero = false) => {
    const q = num(r[col]);
    if (q === null || Number.isNaN(q) || q < 0 || (!allowZero && q === 0) || !Number.isInteger(q)) { err(r._row, col, `${col} must be a whole number${allowZero ? ' (0 or more)' : ' above 0'}.`); return null; }
    return q;
  };
  const dateOf = (r, col) => {
    const d = parseDate(r[col]);
    if (!d) err(r._row, col, `${col} "${r[col] instanceof Date ? '' : r[col]}" is not a date.`);
    else if (d > today) err(r._row, col, `${col} ${d} is in the future.`);
    return d;
  };

  if (kind === 'master') {
    for (const r of rows) {
      if (!reqd(r, ['Customer', 'Site', 'Contract code', 'OP manager'])) continue;
      if (r['OM email'] && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r['OM email'])) err(r._row, 'OM email', 'Not a valid e-mail.');
      const hc = num(r['Approved PO headcount']);
      if (hc !== null && (Number.isNaN(hc) || hc < 0)) err(r._row, 'Approved PO headcount', 'Must be a number.');
      const mb = num(r['Monthly budget']);
      if (mb !== null && (Number.isNaN(mb) || mb < 0)) err(r._row, 'Monthly budget', 'Must be a number.');
      plan.ops.push({ row: r._row, customer: String(r.Customer), site: String(r.Site), siteId: M.findSite(r.Site)?.id || null, siteCode: String(r['Site code'] || ''), contractCode: String(r['Contract code']), contractName: String(r['Contract name'] || r['Contract code']), om: String(r['OP manager']), omEmail: String(r['OM email'] || ''), hc, mb, siteManager: String(r['Site manager'] || ''), cls: Object.fromEntries(CLASS_FIELDS.map(([k, l]) => [k, String(r[l] || '').trim()])) });
    }
    summary.newSites = new Set(plan.ops.filter((o) => !o.siteId).map((o) => norm(o.site))).size;
    summary.contracts = plan.ops.length;
  } else if (kind === 'vendors') {
    for (const r of rows) {
      if (!reqd(r, ['Vendor'])) continue;
      if (r.Email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.Email)) err(r._row, 'Email', 'Not a valid e-mail.');
      plan.ops.push({ row: r._row, name: String(r.Vendor), contact: String(r['Contact person'] || ''), phone: String(r.Phone || ''), email: String(r.Email || ''), gst: String(r.GSTIN || ''), existing: M.findVendor(r.Vendor)?.id || null });
    }
    summary.new = plan.ops.filter((o) => !o.existing).length;
    summary.updated = plan.ops.length - summary.new;
  } else if (kind === 'users') {
    const seen = new Set();
    for (const r of rows) {
      if (!reqd(r, ['Name', 'Email', 'Role'])) continue;
      const email = String(r.Email).trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) err(r._row, 'Email', 'Not a valid e-mail.');
      if (seen.has(email)) err(r._row, 'Email', 'Same e-mail appears twice in the file.');
      seen.add(email);
      const v3 = { om: 'Shift Incharge / Supervisor', 'operations manager': 'Shift Incharge / Supervisor', storekeeper: 'Store Manager', 'store manager': 'Store Manager', 'help desk': 'Help Desk', helpdesk: 'Help Desk', requester: 'Shift Incharge / Supervisor', supervisor: 'Shift Incharge / Supervisor', hr: 'HR Recruiter' };
      const role = roleNames(db).find((x) => norm(x) === norm(r.Role)) || v3[norm(r.Role)];
      if (!role) err(r._row, 'Role', `Role must be one of: ${roleNames(db).join(', ')}.`);
      let omId = null;
      if (r['OP manager']) {
        const om = M.findOm(r['OP manager']);
        if (!om) miss(r._row, 'OP manager', r['OP manager'], 'om', M.omOpts);
        omId = om?.id || null;
      }
      const siteIds = [];
      for (const name of String(r.Sites || '').split(',').map((x) => x.trim()).filter(Boolean)) {
        const s = M.findSite(name);
        if (!s) miss(r._row, 'Sites', name, 'site', M.siteOpts);
        else siteIds.push(s.id);
      }
      const customerCodes = [];
      for (const name of String(r.Customers || '').split(',').map((x) => x.trim()).filter(Boolean)) {
        const cu = db.customers.find((x) => norm(x.name) === norm(name) || norm(x.code) === norm(name));
        if (!cu) err(r._row, 'Customers', `Customer "${name}" not found.`);
        else customerCodes.push(cu.code);
      }
      const approver = /^(y|yes|true|1)$/i.test(String(r.Approver || ''));
      const existing = db.users.find((u) => String(u.email).toLowerCase() === email);
      if (existing && existing.id === user.id && role !== existing.role) err(r._row, 'Role', 'You cannot change your own role by import.');
      plan.ops.push({ row: r._row, name: String(r.Name), email, role, opManagerId: omId, siteIds, customerCodes, approver, existing: existing?.id || null });
    }
    summary.new = plan.ops.filter((o) => !o.existing).length;
    summary.updated = plan.ops.length - summary.new;
  } else if (kind === 'items') {
    const seen = new Set();
    const cats = new Map((db.settings.categories || []).map((x) => [norm(x.name), x]));
    for (const r of rows) {
      if (!reqd(r, ['Category', 'Item', 'Size'])) continue;
      const key = `${norm(r.Item)}|${norm(r['Variant / colour'])}|${norm(r.Size)}`;
      if (seen.has(key)) err(r._row, 'Size', 'Same item, variant and size appears twice in the file.');
      seen.add(key);
      const cat = cats.get(norm(r.Category)) || {};
      const n = (col) => { const v = num(r[col]); if (v !== null && (Number.isNaN(v) || v < 0)) { err(r._row, col, `${col} must be a number, 0 or more.`); return null; } return v; };
      const rate = n('Rate'), rl = n('Reorder level'), rq = n('Reorder qty'), gst = n('GST %'), open = n('Opening stock');
      if (open !== null && !Number.isInteger(open)) err(r._row, 'Opening stock', 'Opening stock must be a whole number.');
      if (r.HSN && !/^\d{4,8}$/.test(String(r.HSN))) err(r._row, 'HSN', 'HSN is 4 to 8 digits.');
      let vendorId = null;
      if (r['Default vendor']) {
        const v = M.findVendor(r['Default vendor']);
        if (!v) miss(r._row, 'Default vendor', r['Default vendor'], 'vendor', M.vendorOpts);
        vendorId = v?.id || null;
      }
      const existing = db.items.find((i) => norm(i.name) === norm(r.Item) && norm(i.variant) === norm(r['Variant / colour']) && norm(i.size) === norm(r.Size));
      plan.ops.push({ row: r._row, category: String(r.Category).trim(), name: String(r.Item).trim(), variant: String(r['Variant / colour'] || '').trim(), size: String(r.Size).trim(), uom: String(r.UOM || cat.uom || 'Pcs'), hsn: String(r.HSN || cat.hsn || ''), gstRate: gst ?? cat.gstRate ?? 5, unitPrice: rate, reorderLevel: rl, reorderQty: rq, vendorId, opening: open, existing: existing?.id || null });
    }
    summary.new = plan.ops.filter((o) => !o.existing).length;
    summary.updated = plan.ops.length - summary.new;
    summary.openingStock = plan.ops.filter((o) => !o.existing && o.opening > 0).length;
  } else if (kind === 'employees') {
    const seen = new Set();
    for (const r of rows) {
      if (!reqd(r, ['Name', 'Site'])) continue;
      const s = M.findSite(r.Site);
      if (!s) miss(r._row, 'Site', r.Site, 'site', opts.sites ? M.siteOpts.filter((o) => opts.sites.has(o.id)) : M.siteOpts);
      else if (!inScope(s.id)) err(r._row, 'Site', `${s.name} is not one of your sites.`);
      let jd = null;
      if (r['Joining date']) { jd = parseDate(r['Joining date']); if (!jd) err(r._row, 'Joining date', 'Not a date.'); }
      const status = r.Status ? ['Joining', 'Active', 'Exited'].find((x) => norm(x) === norm(r.Status)) : jd && jd > today ? 'Joining' : 'Active';
      if (!status) err(r._row, 'Status', 'Status must be Joining, Active or Exited.');
      const code = String(r['Employee ID'] || '').trim();
      if (code && seen.has(norm(code))) err(r._row, 'Employee ID', 'Same employee ID appears twice in the file.');
      if (code) seen.add(norm(code));
      const existing = code ? db.employees.find((e) => norm(e.employeeId) === norm(code)) : null;
      if (existing && !inScope(existing.siteId) && dupMode === 'update') err(r._row, 'Employee ID', `Employee ${code} belongs to a site you cannot see; it cannot be updated from here.`);
      plan.ops.push({ row: r._row, skip: !!existing && dupMode === 'skip', employeeId: code, name: String(r.Name).trim(), siteId: s?.id || null, designation: String(r.Designation || ''), gender: String(r.Gender || ''), phone: String(r.Phone || ''), joiningDate: jd || '', status, sizes: { shirt: String(r['Shirt size'] || ''), pant: String(r['Pant size'] || ''), tshirt: String(r['T-shirt size'] || ''), shoe: String(r['Shoe size'] || '') }, existing: existing?.id || null });
    }
    summary.new = plan.ops.filter((o) => !o.existing).length;
    summary.updated = plan.ops.filter((o) => o.existing && !o.skip).length;
    if (dupMode === 'skip') summary.skipped = plan.ops.filter((o) => o.skip).length;
    summary.joiners = plan.ops.filter((o) => o.status === 'Joining' && !o.skip).length;
  } else if (kind === 'customers') {
    const seen = new Set();
    for (const r of rows) {
      if (!reqd(r, ['Customer name'])) continue;
      const k = norm(r['Customer code'] || r['Customer name']);
      if (seen.has(k)) err(r._row, 'Customer name', 'Same customer appears twice in the file.');
      seen.add(k);
      const existing = (r['Customer code'] && db.customers.find((x) => norm(x.code) === norm(r['Customer code']))) || db.customers.find((x) => norm(x.name) === norm(r['Customer name']));
      const ap = String(r['OP manager approval'] || '').trim();
      const mode = !ap || /^default|inherit$/i.test(ap) ? 'Inherit' : ['Mandatory', 'Optional'].find((x) => norm(x) === norm(ap));
      if (!mode) err(r._row, 'OP manager approval', 'Default, Mandatory or Optional.');
      plan.ops.push({ row: r._row, skip: !!existing && dupMode === 'skip', existing: existing?.id || null, code: String(r['Customer code'] || '').trim(), name: String(r['Customer name']).trim(), approvalMode: ap ? mode : '', active: yes(r.Active), cls: Object.fromEntries(CLASS_FIELDS.map(([k2, l]) => [k2, String(r[l] || '').trim()])) });
    }
    summary.new = plan.ops.filter((o) => !o.existing).length;
    summary.updated = plan.ops.filter((o) => o.existing && !o.skip).length;
    if (dupMode === 'skip') summary.skipped = plan.ops.filter((o) => o.skip).length;
  } else if (kind === 'sites') {
    const seen = new Set();
    for (const r of rows) {
      if (!reqd(r, ['Site name', 'Customer'])) continue;
      const cu = custOf(r.Customer);
      if (!cu) miss(r._row, 'Customer', r.Customer, 'customer', custOpts(db));
      let om = null;
      if (r['OP manager']) { om = M.findOm(r['OP manager']); if (!om) miss(r._row, 'OP manager', r['OP manager'], 'om', M.omOpts); }
      const existing = (r['Site code'] && db.sites.find((x) => norm(x.siteCode) === norm(r['Site code']))) || M.findSite(r['Site name']);
      const k = existing?.id || norm(r['Site name']);
      if (seen.has(k)) err(r._row, 'Site name', 'Same site appears twice in the file.');
      seen.add(k);
      if (existing && !inScope(existing.id)) err(r._row, 'Site name', `${existing.name} is not one of your sites.`);
      plan.ops.push({ row: r._row, skip: !!existing && dupMode === 'skip', existing: existing?.id || null, name: String(r['Site name']).trim(), siteCode: String(r['Site code'] || '').trim(), customerCode: cu?.code || mappings[`customer:${norm(r.Customer)}`] || '', om: om?.name || '', siteManager: String(r['Site manager'] || ''), city: String(r.City || ''), active: yes(r.Active), cls: Object.fromEntries(CLASS_FIELDS.map(([k2, l]) => [k2, String(r[l] || '').trim()])) });
    }
    summary.new = plan.ops.filter((o) => !o.existing).length;
    summary.updated = plan.ops.filter((o) => o.existing && !o.skip).length;
    if (dupMode === 'skip') summary.skipped = plan.ops.filter((o) => o.skip).length;
  } else if (kind === 'contracts') {
    const seen = new Set();
    for (const r of rows) {
      if (!reqd(r, ['Contract code', 'Sites'])) continue;
      const code = String(r['Contract code']).trim();
      if (seen.has(norm(code))) err(r._row, 'Contract code', 'Same contract code appears twice in the file.');
      seen.add(norm(code));
      const siteIds = [];
      for (const n of listOf(r.Sites)) {
        const st = M.findSite(n);
        if (!st) miss(r._row, 'Sites', n, 'site', M.siteOpts);
        else if (!inScope(st.id)) err(r._row, 'Sites', `${st.name} is not one of your sites.`);
        else siteIds.push(st.id);
      }
      let cu = null;
      if (r.Customer) { cu = custOf(r.Customer); if (!cu) miss(r._row, 'Customer', r.Customer, 'customer', custOpts(db)); }
      let om = null;
      if (r['OP manager']) { om = M.findOm(r['OP manager']); if (!om) miss(r._row, 'OP manager', r['OP manager'], 'om', M.omOpts); }
      const d = (col) => { if (!r[col]) return ''; const v = parseDate(r[col]); if (!v) err(r._row, col, `${col} is not a date.`); return v || ''; };
      const start = d('Start date'), end = d('End date');
      if (start && end && end < start) err(r._row, 'End date', 'End date is before the start date.');
      const n = (col) => { const v = num(r[col]); if (v !== null && (Number.isNaN(v) || v < 0)) { err(r._row, col, `${col} must be a number, 0 or more.`); return null; } return v; };
      const hc = n('Approved PO headcount'), rate = n('Rate per head'), mb = n('Baseline monthly budget');
      if (rate === 0) err(r._row, 'Rate per head', 'Rate per head must be more than 0.');
      const status = r.Status ? CONTRACT_STATUSES.find((x) => norm(x) === norm(r.Status)) : 'Active';
      if (!status) err(r._row, 'Status', `Status must be one of ${CONTRACT_STATUSES.join(', ')}.`);
      const existing = (db.contracts || []).find((x) => norm(x.code) === norm(code));
      plan.ops.push({ row: r._row, skip: !!existing && dupMode === 'skip', existing: existing?.id || null, code, name: String(r['Contract name'] || code).trim(), siteIds, customerCode: cu?.code || '', om: om?.name ?? null, startDate: start, endDate: end, hc, rate, poNumber: String(r['PO number'] || '').trim(), mb, status });
    }
    summary.new = plan.ops.filter((o) => !o.existing).length;
    summary.updated = plan.ops.filter((o) => o.existing && !o.skip).length;
    if (dupMode === 'skip') summary.skipped = plan.ops.filter((o) => o.skip).length;
  } else if (kind === 'usersites') {
    const known = (field) => new Set([...db.customers, ...db.sites].map((x) => String(x[field] || '').trim()).filter(Boolean).map(norm));
    const valid = { Segments: known('segment'), 'Business units': known('businessUnit'), Regions: known('region') };
    for (const r of rows) {
      if (!reqd(r, ['User email'])) continue;
      const u = db.users.find((x) => String(x.email).toLowerCase() === String(r['User email']).trim().toLowerCase());
      if (!u) { err(r._row, 'User email', `No user with e-mail ${r['User email']}.`); continue; }
      const siteIds = [];
      for (const n of listOf(r.Sites)) { const st = M.findSite(n); if (!st) miss(r._row, 'Sites', n, 'site', M.siteOpts); else siteIds.push(st.id); }
      const customerCodes = [];
      for (const n of listOf(r.Customers)) { const cu = custOf(n); if (!cu) miss(r._row, 'Customers', n, 'customer', custOpts(db)); else customerCodes.push(cu.code); }
      const lists = {};
      for (const [col, key] of [['Segments', 'segments'], ['Business units', 'businessUnits'], ['Regions', 'regions']]) {
        lists[key] = listOf(r[col]);
        for (const v of lists[key]) if (!valid[col].has(norm(v))) err(r._row, col, `"${v}" is not used on any customer or site yet.`);
      }
      let omId;
      if (r['OP manager']) { const om = M.findOm(r['OP manager']); if (!om) miss(r._row, 'OP manager', r['OP manager'], 'om', M.omOpts); omId = om?.id || null; }
      const mode = /^replace$/i.test(String(r.Mode || '').trim()) ? 'Replace' : 'Add';
      if (r.Mode && !/^(add|replace)$/i.test(String(r.Mode).trim())) err(r._row, 'Mode', 'Add or Replace.');
      plan.ops.push({ row: r._row, userId: u.id, email: u.email, mode, siteIds, customerCodes, ...lists, opManagerId: omId });
    }
    summary.users = new Set(plan.ops.map((o) => o.userId)).size;
    summary.replace = plan.ops.filter((o) => o.mode === 'Replace').length;
  } else if (kind === 'stock') {
    const byDate = new Map();
    for (const r of rows) {
      if (!reqd(r, ['Stock date', 'Item', 'Size'])) continue;
      const d = dateOf(r, 'Stock date');
      const it = itemOf(r);
      const q = qtyOf(r, 'Qty', true);
      if (!d || !it || q === null) continue;
      const g = byDate.get(d) || new Map();
      if (g.has(it.id)) err(r._row, 'Item', `${label(it)} size ${it.size} appears twice for ${d}.`);
      g.set(it.id, q);
      byDate.set(d, g);
    }
    for (const [date, counts] of byDate) {
      // on hand as on that date, from the movements dated on or before it
      const onHand = new Map();
      for (const m of db.movements) for (const e of lineEffects(m)) if (e.date <= date) onHand.set(e.itemId, (onHand.get(e.itemId) || 0) + e.qty);
      const hasHistory = db.movements.some((m) => m.status !== 'Cancelled' && m.date <= date);
      const lines = [];
      for (const [itemId, counted] of counts) {
        const diff = counted - (onHand.get(itemId) || 0);
        if (diff) lines.push({ itemId, qty: diff, unitPrice: db.items.find((i) => i.id === itemId)?.unitPrice || 0, employeeId: null });
      }
      plan.ops.push({ date, reason: hasHistory ? 'Physical count' : 'Opening stock', lines, counted: counts.size });
    }
    summary.adjustments = plan.ops.filter((o) => o.lines.length).length;
    summary.skus = plan.ops.reduce((a, o) => a + o.counted, 0);
    summary.pieces = plan.ops.reduce((a, o) => a + o.lines.reduce((x, l) => x + l.qty, 0), 0);
  } else if (kind === 'receipts') {
    const pos = new Map();
    for (const r of rows) {
      if (!reqd(r, ['Date', 'Vendor', 'PO no', 'GRN / invoice no', 'Item', 'Size'])) continue;
      const d = dateOf(r, 'Date');
      const v = M.findVendor(r.Vendor);
      if (!v) miss(r._row, 'Vendor', r.Vendor, 'vendor', M.vendorOpts);
      const it = itemOf(r);
      const q = qtyOf(r);
      const rate = num(r.Rate);
      if (rate !== null && (Number.isNaN(rate) || rate < 0)) err(r._row, 'Rate', 'Rate must be a number.');
      if (!d || !v || !it || q === null) continue;
      const key = `${v.id}|${norm(r['PO no'])}`;
      if (db.movements.some((m) => m.type === 'Purchase' && m.vendorId === v.id && norm(m.externalNo) === norm(r['PO no']) && m.status !== 'Cancelled')) {
        err(r._row, 'PO no', `PO ${r['PO no']} from ${v.name} is already in the app.`);
        continue;
      }
      const po = pos.get(key) || { vendorId: v.id, poNo: String(r['PO no']), date: d, lines: new Map(), receipts: new Map() };
      if (d < po.date) po.date = d;
      const ln = po.lines.get(it.id) || { itemId: it.id, qty: 0, unitPrice: rate ?? it.unitPrice ?? 0, employeeId: null };
      ln.qty += q;
      po.lines.set(it.id, ln);
      const gk = norm(r['GRN / invoice no']);
      const g = po.receipts.get(gk) || { ref: String(r['GRN / invoice no']), date: d, lines: new Map() };
      g.lines.set(it.id, (g.lines.get(it.id) || 0) + q);
      po.receipts.set(gk, g);
      pos.set(key, po);
    }
    plan.ops = [...pos.values()].map((p) => ({ ...p, lines: [...p.lines.values()], receipts: [...p.receipts.values()].map((g) => ({ ...g, lines: [...g.lines].map(([itemId, qty]) => ({ itemId, qty })) })) }));
    summary.purchaseOrders = plan.ops.length;
    summary.grns = plan.ops.reduce((a, p) => a + p.receipts.length, 0);
    summary.pieces = plan.ops.reduce((a, p) => a + p.lines.reduce((x, l) => x + l.qty, 0), 0);
  } else if (kind === 'issues') {
    const dcs = new Map();
    for (const r of rows) {
      if (!reqd(r, ['DC no', 'Delivery date', 'Site', 'Item', 'Size'])) continue;
      const d = dateOf(r, 'Delivery date');
      const rd = r['Request date'] ? parseDate(r['Request date']) : null;
      if (r['Request date'] && !rd) err(r._row, 'Request date', 'Not a date.');
      const s = M.findSite(r.Site);
      if (!s) miss(r._row, 'Site', r.Site, 'site', M.siteOpts);
      let contract = null;
      if (s && r.Contract) {
        contract = (s.contracts || []).find((c) => norm(c.code) === norm(r.Contract) || norm(c.name) === norm(r.Contract));
        if (!contract) err(r._row, 'Contract', `Contract "${r.Contract}" is not a contract of ${s.name}. Its contracts: ${(s.contracts || []).map((c) => c.code).join(', ') || 'none'}.`);
      }
      if (s && r.Customer && s.customerName && norm(r.Customer) !== norm(s.customerName)) err(r._row, 'Customer', `Site ${s.name} belongs to ${s.customerName}, not "${r.Customer}".`);
      const it = itemOf(r);
      const q = qtyOf(r);
      if (!d || !s || !it || q === null) continue;
      const key = norm(r['DC no']);
      if (db.movements.some((m) => m.type === 'Delivery' && norm(m.externalNo) === key && m.status !== 'Cancelled')) {
        err(r._row, 'DC no', `DC ${r['DC no']} is already in the app.`);
        continue;
      }
      const dc = dcs.get(key) || {
        dcNo: String(r['DC no']), date: d, requestDate: rd, siteId: s.id, contractCode: contract?.code || ((s.contracts || []).length === 1 ? s.contracts[0].code : ''),
        opManager: String(r.OM || contract?.opManager || s.opManager || ''), requesterName: String(r.Requester || ''), requesterRole: String(r['Requester role'] || ''),
        deliveryMode: String(r.Mode || ''), courierId: String(r['Courier id'] || ''), porterCost: num(r['Porter cost']) || 0, lines: new Map(), firstRow: r._row,
      };
      if (dc.siteId !== s.id || dc.date !== d) err(r._row, 'DC no', `DC ${r['DC no']} has rows with different sites or dates (first at row ${dc.firstRow}).`);
      const ln = dc.lines.get(it.id) || { itemId: it.id, qty: 0, unitPrice: it.unitPrice || 0, employeeId: null };
      ln.qty += q;
      dc.lines.set(it.id, ln);
      dcs.set(key, dc);
    }
    plan.ops = [...dcs.values()].map((x) => ({ ...x, lines: [...x.lines.values()] }));
    summary.deliveries = plan.ops.length;
    summary.pieces = plan.ops.reduce((a, x) => a + x.lines.reduce((s, l) => s + l.qty, 0), 0);
    // stock check on the result
    if (!db.settings.allowNegativeStock && plan.ops.length) {
      const trial = { ...db, movements: db.movements.concat(plan.ops.map((x) => ({ type: 'Delivery', status: 'Delivered', date: x.date, lines: x.lines }))) };
      const items = new Map(db.items.map((i) => [i.id, i]));
      for (const s of computeStock(trial)) if (s.onHand < 0 && plan.ops.some((x) => x.lines.some((l) => l.itemId === s.itemId)))
        err(0, 'Qty', `Not enough stock: ${label(items.get(s.itemId))} size ${s.size} would go to ${s.onHand}. Import opening stock and receipts first.`);
    }
  }

  const token = crypto.randomBytes(12).toString('hex');
  const ok = !errors.length && !unmatched.length;
  if (ok) pending.set(token, { kind, plan, at: Date.now(), userId: user.id });
  for (const [t, p] of pending) if (p.at < Date.now() - 1800e3) pending.delete(t);
  return { kind, fileName, rows: rows.length, ok, token: ok ? token : null, errors: errors.sort((a, b) => a.row - b.row).slice(0, 500), errorCount: errors.length, unmatched, summary, sample: rows.slice(0, 15).map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v instanceof Date ? parseDate(v) : v]))) };
}

async function reviewWorkbook(base64) {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(Buffer.from(base64, 'base64'));
  } catch {
    return null; // readRows reports the unreadable file
  }
  return reviewSheets(wb);
}

function previewReview(db, kind, sheets, { fileName, mappings }, user, opts) {
  const M = matchers(db, mappings);
  const r = planReview(db, sheets, { inScope: (id) => !opts.sites || opts.sites.has(id), findSite: M.findSite });
  const rows = r.summary.classCustomers + r.summary.classSites + r.summary.leftAsIs + r.errors.filter((e) => e.row).length;
  const plan = { kind, fileName: fileName || '', rows, review: true, ops: r.ops };
  const ok = !r.errors.length;
  const token = crypto.randomBytes(12).toString('hex');
  if (ok) pending.set(token, { kind, plan, at: Date.now(), userId: user.id });
  const sample = r.ops.slice(0, 15).map((o) => ({ Sheet: o.coll === 'customers' ? 'Customers' : 'Sites', Row: o.row, Name: o.name, 'Keep?': o.keep, ...Object.fromEntries(CLASS_FIELDS.map(([k, l]) => [l, o.set[k] || ''])) }));
  return { kind, fileName, rows, review: true, ok, token: ok ? token : null, errors: r.errors.slice(0, 500), errorCount: r.errors.length, unmatched: [], summary: r.summary, sample };
}

// ---------- commit / undo ----------
export function commit(db, token, user, ctx) {
  const p = pending.get(token);
  if (!p) throw Object.assign(new Error('This preview has expired or was already imported. Upload the file again.'), { status: 400 });
  if (p.userId !== user.id) throw Object.assign(new Error('This preview belongs to another user.'), { status: 403 });
  pending.delete(token);
  const { nextId, nextDocNo } = ctx;
  const now = new Date().toISOString();
  const batch = { id: nextId('IMP'), kind: p.kind, fileName: p.plan.fileName, rows: p.plan.rows, at: now, by: user.name, byId: user.id, created: {}, updated: [], undone: false, summary: {} };
  const created = (coll, id) => (batch.created[coll] ||= []).push(id);
  const snapshot = (coll, rec) => {
    if (!batch.updated.some((u) => u.collection === coll && u.id === rec.id)) batch.updated.push({ collection: coll, id: rec.id, before: JSON.parse(JSON.stringify(rec)) });
  };
  const base = (type, date) => ({ id: nextId('M'), docNo: nextDocNo(type, date), type, date, source: 'import', importBatch: batch.id, createdBy: user.name, createdAt: now, updatedAt: now });

  if (p.plan.review) {
    // v4.3.1: reviewed Segment / BU / Region suggestions, customers and sites in this one batch
    const n = applyReview(db, p.plan.ops, snapshot);
    batch.summary = { classCustomers: n.customers, classSites: n.sites };
    db.importBatches ||= [];
    db.importBatches.unshift(batch);
    return batch;
  }
  if (p.kind === 'master') {
    for (const o of p.plan.ops) {
      let cust = db.customers.find((c) => norm(c.name) === norm(o.customer));
      if (!cust) {
        const code = nextId('CUST');
        cust = { id: code, code, name: o.customer, active: true, approvalMode: 'Inherit' };
        db.customers.push(cust);
        created('customers', cust.id);
      }
      let om = db.opManagers.find((x) => norm(x.name) === norm(o.om));
      if (!om) {
        om = { id: nextId('OM'), name: o.om, email: o.omEmail, phone: '', active: true };
        db.opManagers.push(om);
        created('opManagers', om.id);
      } else if (o.omEmail && om.email !== o.omEmail) {
        snapshot('opManagers', om);
        om.email = o.omEmail;
      }
      let site = db.sites.find((s) => s.id === o.siteId) || db.sites.find((s) => norm(s.name) === norm(o.site));
      if (!site) {
        site = { id: nextId('S'), name: o.site, siteCode: o.siteCode, customerCode: cust.code, customerName: cust.name, opManager: om.name, siteManager: o.siteManager, city: '', contact: '', aliases: [], contracts: [], active: true };
        db.sites.push(site);
        created('sites', site.id);
      } else {
        snapshot('sites', site);
        if (o.siteCode) site.siteCode = o.siteCode;
        if (o.siteManager) site.siteManager = o.siteManager;
        site.customerCode ||= cust.code;
        site.customerName ||= cust.name;
        site.opManager ||= om.name;
      }
      let c = site.contracts.find((x) => norm(x.code) === norm(o.contractCode));
      if (!c) {
        c = { code: o.contractCode, name: o.contractName, opManager: om.name, approvedPoHeadcount: null, monthlyBudget: 0, budgetSource: 'Baseline Estimate', active: true };
        site.contracts.push(c);
      }
      c.name = o.contractName || c.name;
      c.opManager = om.name;
      if (o.hc !== null) c.approvedPoHeadcount = o.hc;
      if (o.mb !== null) c.monthlyBudget = o.mb;
      ctx.normaliseSite(db, site);
      if (Object.values(o.cls || {}).some(Boolean)) {
        if (!(batch.created.customers || []).includes(cust.id)) snapshot('customers', cust);
        for (const [k, v] of Object.entries(o.cls)) if (v) cust[k] = v;
      }
    }
    // v4.3.0: the contracts written into the sites go to the Contracts master (recorded for undo)
    ctx.absorbSiteContracts?.(db, { created: (id) => created('contracts', id), snapshot: (rec) => snapshot('contracts', rec) });
  } else if (p.kind === 'vendors') {
    for (const o of p.plan.ops) {
      const v = db.vendors.find((x) => x.id === o.existing);
      if (v) {
        snapshot('vendors', v);
        Object.assign(v, { name: o.name, ...(o.contact && { contact: o.contact }), ...(o.phone && { phone: o.phone }), ...(o.email && { email: o.email }), ...(o.gst && { gst: o.gst }) });
      } else {
        const rec = { id: nextId('V'), name: o.name, contact: o.contact, phone: o.phone, email: o.email, gst: o.gst, active: true };
        db.vendors.push(rec);
        created('vendors', rec.id);
      }
    }
  } else if (p.kind === 'users') {
    for (const o of p.plan.ops) {
      const u = db.users.find((x) => x.id === o.existing);
      if (u) {
        snapshot('users', u);
        Object.assign(u, { name: o.name, role: o.role, opManagerId: o.opManagerId, siteIds: o.siteIds, customerCodes: o.customerCodes, approver: o.approver, active: true });
      } else {
        const rec = { id: nextId('U'), name: o.name, email: o.email, role: o.role, opManagerId: o.opManagerId, siteIds: o.siteIds, customerCodes: o.customerCodes, approver: o.approver, active: true, createdAt: now, createdBy: user.name };
        db.users.push(rec);
        created('users', rec.id);
      }
    }
  } else if (p.kind === 'items') {
    const opening = [];
    for (const o of p.plan.ops) {
      const it = db.items.find((x) => x.id === o.existing);
      const fields = { category: o.category, uom: o.uom, hsn: o.hsn, gstRate: o.gstRate, ...(o.unitPrice !== null && { unitPrice: o.unitPrice }), ...(o.reorderLevel !== null && { reorderLevel: o.reorderLevel }), ...(o.reorderQty !== null && { reorderQty: o.reorderQty }), ...(o.vendorId && { defaultVendorId: o.vendorId }) };
      if (it) {
        snapshot('items', it);
        Object.assign(it, fields);
      } else {
        const c = db.meta.counters;
        const max = Math.max(0, ...db.items.map((i) => Number(String(i.id).replace(/\D/g, '')) || 0));
        c['UNI-'] = Math.max(c['UNI-'] || 0, max) + 1;
        const id = `UNI-${String(c['UNI-']).padStart(3, '0')}`;
        const rec = { id, sku: id, name: o.name, variant: o.variant, size: o.size, unitPrice: 0, reorderLevel: 0, reorderQty: 0, defaultVendorId: null, description: '', ...fields, active: true, createdAt: now, createdBy: user.name };
        db.items.push(rec);
        created('items', id);
        if (o.opening > 0) opening.push({ itemId: id, qty: o.opening, unitPrice: rec.unitPrice || 0, employeeId: null });
      }
      if (!(db.settings.categories || []).some((x) => x.name === o.category)) {
        const sizes = p.plan.ops.filter((x) => x.category === o.category).map((x) => x.size);
        db.settings.sizeSets ||= [];
        if (!db.settings.sizeSets.some((x) => x.name === `${o.category} sizes`)) db.settings.sizeSets.push({ name: `${o.category} sizes`, sizes: [...new Set(sizes)].sort(sizeSort) });
        (db.settings.categories ||= []).push({ name: o.category, hsn: o.hsn, gstRate: o.gstRate, uom: o.uom, sizeSet: `${o.category} sizes` });
      }
    }
    if (opening.length) {
      const d = localDate();
      const m = { ...base('Adjustment', d), status: 'Posted', reason: 'Opening stock', remarks: `Opening stock of new items imported from ${p.plan.fileName || 'Excel'}`, lines: opening };
      db.movements.push(m);
      created('movements', m.id);
    }
  } else if (p.kind === 'customers') {
    for (const o of p.plan.ops) {
      if (o.skip) continue;
      const cur = db.customers.find((x) => x.id === o.existing);
      const cls = Object.fromEntries(Object.entries(o.cls).filter(([, v]) => v));
      if (cur) {
        snapshot('customers', cur);
        Object.assign(cur, { name: o.name, ...cls, ...(o.approvalMode && { approvalMode: o.approvalMode }), active: o.active });
        for (const s of db.sites) if (s.customerCode === cur.code) s.customerName = cur.name;
      } else {
        const code = o.code || nextId('CUST');
        const rec = { id: code, code, name: o.name, approvalMode: o.approvalMode || 'Inherit', segment: '', businessUnit: '', region: '', ...cls, active: o.active, createdAt: now, createdBy: user.name };
        db.customers.push(rec);
        created('customers', rec.id);
      }
    }
  } else if (p.kind === 'sites') {
    for (const o of p.plan.ops) {
      if (o.skip) continue;
      const cur = db.sites.find((x) => x.id === o.existing);
      const cust = db.customers.find((x) => x.code === o.customerCode);
      const cls = Object.fromEntries(Object.entries(o.cls).filter(([, v]) => v));
      const fields = { name: o.name, ...(o.siteCode && { siteCode: o.siteCode }), customerCode: o.customerCode, customerName: cust?.name || '', ...(o.om && { opManager: o.om }), ...(o.siteManager && { siteManager: o.siteManager }), ...(o.city && { city: o.city }), ...cls, active: o.active };
      if (cur) {
        snapshot('sites', cur);
        Object.assign(cur, fields);
      } else {
        const rec = { id: nextId('S'), siteCode: '', opManager: '', siteManager: '', city: '', contact: '', aliases: [], contracts: [], segment: '', businessUnit: '', region: '', ...fields, createdAt: now, createdBy: user.name };
        db.sites.push(rec);
        created('sites', rec.id);
      }
    }
  } else if (p.kind === 'contracts') {
    db.contracts ||= [];
    for (const o of p.plan.ops) {
      if (o.skip) continue;
      const cur = db.contracts.find((x) => x.id === o.existing);
      const fields = {
        code: o.code, name: o.name, siteIds: o.siteIds, ...(o.customerCode && { customerCode: o.customerCode }), ...(o.om !== null && { opManager: o.om }),
        ...(o.startDate && { startDate: o.startDate }), ...(o.endDate && { endDate: o.endDate }), ...(o.hc !== null && { approvedPoHeadcount: o.hc }),
        ...(o.rate !== null && { ratePerHead: o.rate, rateOverride: true }), ...(o.poNumber && { poNumber: o.poNumber }), ...(o.mb !== null && { monthlyBudget: o.mb }), status: o.status, active: o.status !== 'Closed',
      };
      if (cur) {
        snapshot('contracts', cur);
        Object.assign(cur, fields, { updatedAt: now, updatedBy: user.name });
        settleContract(db, cur);
      } else {
        const rec = { id: nextId('CT'), customerCode: '', opManager: '', startDate: '', endDate: '', approvedPoHeadcount: null, ratePerHead: null, rateOverride: false, zone: '', segment: '', businessUnit: '', region: '', poNumber: '', monthlyBudget: 0, ...fields, createdAt: now, createdBy: user.name };
        settleContract(db, rec);
        db.contracts.push(rec);
        created('contracts', rec.id);
      }
    }
    ctx.syncSiteContracts?.(db);
  } else if (p.kind === 'usersites') {
    for (const o of p.plan.ops) {
      const u = db.users.find((x) => x.id === o.userId);
      if (!u) continue;
      snapshot('users', u);
      const merge = (k, v) => (o.mode === 'Replace' ? [...new Set(v)] : [...new Set([...(u[k] || []), ...v])]);
      u.siteIds = merge('siteIds', o.siteIds);
      u.customerCodes = merge('customerCodes', o.customerCodes);
      u.segments = merge('segments', o.segments);
      u.businessUnits = merge('businessUnits', o.businessUnits);
      u.regions = merge('regions', o.regions);
      if (o.opManagerId !== undefined) u.opManagerId = o.opManagerId;
      else if (o.mode === 'Replace') u.opManagerId = null;
    }
  } else if (p.kind === 'employees') {
    for (const o of p.plan.ops) {
      if (o.skip) continue;
      const e = db.employees.find((x) => x.id === o.existing);
      const fields = { name: o.name, siteId: o.siteId, designation: o.designation, gender: o.gender, phone: o.phone, joiningDate: o.joiningDate, status: o.status, sizes: o.sizes, active: o.status !== 'Exited' };
      if (e) {
        snapshot('employees', e);
        Object.assign(e, fields);
      } else {
        const rec = { id: nextId('E'), employeeId: o.employeeId, ...fields, createdAt: now, createdBy: user.name };
        db.employees.push(rec);
        created('employees', rec.id);
      }
    }
  } else if (p.kind === 'stock') {
    for (const o of p.plan.ops) {
      if (!o.lines.length) continue;
      const m = { ...base('Adjustment', o.date), status: 'Posted', reason: o.reason, remarks: `Imported from ${p.plan.fileName || 'Excel'} (${o.counted} SKUs counted)`, lines: o.lines };
      db.movements.push(m);
      created('movements', m.id);
    }
  } else if (p.kind === 'receipts') {
    for (const o of p.plan.ops) {
      const m = { ...base('Purchase', o.date), vendorId: o.vendorId, externalNo: o.poNo, reference: o.poNo, status: 'Ordered', lines: o.lines, remarks: `Imported from ${p.plan.fileName || 'Excel'}` };
      m.receipts = o.receipts.sort((a, b) => a.date.localeCompare(b.date)).map((g) => ({ grnNo: nextDocNo('GRN', g.date), externalNo: g.ref, date: g.date, by: user.name, remarks: '', lines: g.lines }));
      m.invoiceNo = o.receipts.map((g) => g.ref).join(', ');
      m.status = purchaseStatusFromReceipts(m);
      if (m.status === 'Received') m.receivedOn = m.receipts[m.receipts.length - 1].date;
      db.movements.push(m);
      created('movements', m.id);
    }
  } else if (p.kind === 'issues') {
    for (const o of p.plan.ops) {
      const site = db.sites.find((s) => s.id === o.siteId);
      const m = {
        ...base('Delivery', o.date), status: 'Delivered', deliveredOn: o.date, siteId: o.siteId, customerCode: site?.customerCode || '', contractCode: o.contractCode, opManager: o.opManager,
        requesterName: o.requesterName, requesterRole: o.requesterRole, deliveryMode: o.deliveryMode, courierId: o.courierId, porterCost: o.porterCost, externalNo: o.dcNo, reference: o.dcNo,
        siteManager: site?.siteManager || '', remarks: [o.requestDate && o.requestDate !== o.date ? `Requested ${o.requestDate}` : '', `Imported from ${p.plan.fileName || 'Excel'}`].filter(Boolean).join(' . '), lines: o.lines,
      };
      db.movements.push(m);
      created('movements', m.id);
    }
  }
  batch.summary = Object.fromEntries(Object.entries(batch.created).map(([k, v]) => [k, v.length]));
  batch.summary.updated = batch.updated.length;
  db.importBatches ||= [];
  db.importBatches.unshift(batch);
  return batch;
}

export function undo(db, id, ctx) {
  const b = (db.importBatches || []).find((x) => x.id === id);
  if (!b) throw Object.assign(new Error('Import not found'), { status: 404 });
  if (b.undone) throw Object.assign(new Error('This import was already undone.'), { status: 400 });
  const movIds = new Set(b.created.movements || []);
  if (movIds.size) {
    const linked = db.movements.filter((m) => !movIds.has(m.id) && m.requestId && movIds.has(m.requestId));
    if (linked.length) throw Object.assign(new Error('Some imported records are used by later documents.'), { status: 400 });
    if (!db.settings.allowNegativeStock) {
      const trial = { ...db, movements: db.movements.filter((m) => !movIds.has(m.id)) };
      const neg = computeStock(trial).filter((s) => s.onHand < 0);
      if (neg.length) throw Object.assign(new Error(`Undo would make stock negative for ${neg.length} SKUs (the stock was issued after the import). Cancel those deliveries first.`), { status: 400 });
    }
    db.movements = db.movements.filter((m) => !movIds.has(m.id));
  }
  for (const u of b.updated) {
    // v4.4.1: a setting saved by the batch (the rate table of a billing load): { collection: 'settings', id: key }
    if (u.collection === 'settings') {
      db.settings ||= {};
      if (u.before?.value === null || u.before?.value === undefined) delete db.settings[u.id];
      else db.settings[u.id] = u.before.value;
      continue;
    }
    const list = db[u.collection];
    const i = list.findIndex((x) => x.id === u.id);
    if (i >= 0) list[i] = u.before;
  }
  const kept = [];
  for (const coll of ['contractMonths', 'users', 'vendors', 'contracts', 'sites', 'opManagers', 'customers', 'items', 'employees']) {
    for (const rid of b.created[coll] || []) {
      if (ctx.isReferenced(db, coll, rid)) {
        const rec = db[coll].find((x) => x.id === rid);
        if (rec) rec.active = false;
        kept.push(`${coll} ${rid}`);
      } else db[coll] = db[coll].filter((x) => x.id !== rid);
    }
  }
  ctx.syncSiteContracts?.(db);
  b.undone = true;
  b.undoneAt = new Date().toISOString();
  return { ...b, keptInactive: kept };
}
