// v4.4.0: the contract headcount timeline in Excel: export (one row per contract and month) and import (preview with
// row-numbered errors, then one undoable batch of kind "timeline").
import crypto from 'node:crypto';
import ExcelJS from 'exceljs';
import { contractTimeline } from './budgetcalc.js';

export const KIND = 'timeline';
export const COLUMNS = ['Contract code', 'Contract name', 'Month', 'Approved headcount', 'Rate per head', 'Budget', 'Basis', 'Carried from', 'Source', 'Flags', 'Note'];
const pending = new Map();

const cellText = (v) => {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    if ('result' in v) return cellText(v.result);
    if ('richText' in v) return v.richText.map((x) => x.text).join('');
    if ('text' in v) return String(v.text);
    return '';
  }
  return String(v).trim();
};
const MON = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };
/** "2026-04", "2026-04-01", a date cell, "Apr-26", "April 2026" -> "2026-04" */
export function parseMonth(v) {
  if (v instanceof Date) return `${v.getUTCFullYear()}-${String(v.getUTCMonth() + 1).padStart(2, '0')}`;
  const s = cellText(v).toLowerCase();
  let m = s.match(/^(\d{4})-(\d{1,2})/);
  if (m && Number(m[2]) >= 1 && Number(m[2]) <= 12) return `${m[1]}-${m[2].padStart(2, '0')}`;
  m = s.match(/^([a-z]{3})[a-z]*[\s\-']*(\d{2}|\d{4})$/);
  if (m && MON[m[1]]) return `${m[2].length === 2 ? `20${m[2]}` : m[2]}-${MON[m[1]]}`;
  return null;
}

export async function exportWorkbook(ctx, contracts, from, to) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Uniforms Inventory';
  const ws = wb.addWorksheet('Timeline');
  ws.columns = COLUMNS.map((h) => ({ header: h, width: h.length < 10 ? 12 : h.length + 4 }));
  ws.getColumn(2).width = 40;
  ws.getColumn(9).width = 50;
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F2A44' } };
  for (const c of contracts) {
    for (const t of contractTimeline(ctx, c, from, to)) {
      ws.addRow([c.code, c.name, t.month, t.hc, t.rate, t.budget, t.basis === 'month' ? 'Month data' : t.basis === 'carried' ? 'Carried forward' : t.basis === 'contract' ? 'Contract headcount' : t.basis, t.carriedFrom, t.source, (t.flags || []).join('; '), t.note]);
    }
  }
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  const notes = wb.addWorksheet('Notes');
  notes.columns = [{ header: 'How to use', width: 120 }];
  for (const t of [
    'One row per contract and month. To change headcounts, edit "Approved headcount" (and "Note") and upload the file on Masters > Contracts > Timeline import.',
    'Only Contract code, Month and Approved headcount are read; Rate, Budget, Basis and Source are shown for information and are recalculated by the app.',
    'Month: YYYY-MM (for example 2026-04) or a date. Rows marked "Carried forward" have no data for that month: give them a headcount to store one.',
    'Budget = approved headcount x rate per head of that month (rate table in Settings, or the contract\'s own rate).',
  ]) notes.addRow([t]);
  return wb;
}

export async function preview(db, { file, fileName }, user) {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(Buffer.from(file || '', 'base64'));
  } catch {
    throw Object.assign(new Error('This is not a readable .xlsx file.'), { status: 400 });
  }
  const ws = wb.getWorksheet('Timeline') || wb.worksheets[0];
  if (!ws) throw Object.assign(new Error('The workbook has no sheets.'), { status: 400 });
  const head = (ws.getRow(1).values || []).map((v) => cellText(v).toLowerCase());
  const col = (name) => head.findIndex((h) => h === name.toLowerCase());
  const cCode = col('Contract code'), cMonth = col('Month'), cHc = col('Approved headcount'), cNote = col('Note'), cBasis = col('Basis');
  if (cCode < 0 || cMonth < 0 || cHc < 0) throw Object.assign(new Error('The sheet needs the columns Contract code, Month and Approved headcount (use Export timeline for the layout).'), { status: 400 });
  const byCode = new Map((db.contracts || []).map((c) => [String(c.code).toUpperCase(), c]));
  const cur = new Map((db.contractMonths || []).map((r) => [`${r.contractId}|${r.month}`, r]));
  const errors = [];
  const ops = [];
  const seen = new Set();
  let unchanged = 0, carriedSkipped = 0;
  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const code = cellText(row.getCell(cCode).value);
    if (!code) continue;
    const c = byCode.get(code.toUpperCase());
    const month = parseMonth(row.getCell(cMonth).value);
    const hcText = cellText(row.getCell(cHc).value);
    const hc = hcText === '' ? null : Number(hcText);
    if (!c) { errors.push({ row: r, error: `Contract ${code} does not exist.` }); continue; }
    if (!month) { errors.push({ row: r, error: `Month "${cellText(row.getCell(cMonth).value)}" is not a month (use YYYY-MM).` }); continue; }
    if (hc === null) continue;
    if (!(hc >= 0)) { errors.push({ row: r, error: `Approved headcount "${hcText}" must be a number, 0 or more.` }); continue; }
    const k = `${c.id}|${month}`;
    if (seen.has(k)) { errors.push({ row: r, error: `${code} ${month} appears twice.` }); continue; }
    seen.add(k);
    const note = cNote > 0 ? cellText(row.getCell(cNote).value).slice(0, 200) : '';
    const existing = cur.get(k);
    if (existing && Number(existing.hc) === hc && (existing.note || '') === note) { unchanged++; continue; }
    // an exported "carried forward" row left as it was is not stored as a new month
    if (!existing && cBasis > 0 && /carried|contract/i.test(cellText(row.getCell(cBasis).value))) {
      const t = contractTimelineValue(db, c, month);
      if (t !== null && t === hc) { carriedSkipped++; continue; }
    }
    ops.push({ row: r, contractId: c.id, code: c.code, month, hc, note, existing: existing?.id || null, before: existing ? existing.hc : null });
  }
  const ok = !errors.length && ops.length > 0;
  const token = crypto.randomBytes(12).toString('hex');
  if (ok) pending.set(token, { ops, fileName, userId: user.id, at: Date.now() });
  return { ok, token: ok ? token : null, fileName, errors: errors.slice(0, 500), errorCount: errors.length, summary: { new: ops.filter((o) => !o.existing).length, updated: ops.filter((o) => o.existing).length, unchanged, carriedSkipped }, sample: ops.slice(0, 20) };
}
function contractTimelineValue(db, c, month) {
  const rows = (db.contractMonths || []).filter((r) => r.contractId === c.id && r.month <= month).sort((a, b) => a.month.localeCompare(b.month));
  if (rows.length) return Number(rows[rows.length - 1].hc);
  return c.approvedPoHeadcount === null || c.approvedPoHeadcount === undefined ? null : Number(c.approvedPoHeadcount);
}

export const pendingKind = (token) => (pending.has(token) ? KIND : null);

export function commit(db, token, user, { nextId }) {
  const p = pending.get(token);
  if (!p) throw Object.assign(new Error('This preview has expired or was already imported. Upload the file again.'), { status: 400 });
  if (p.userId !== user.id) throw Object.assign(new Error('This preview belongs to another user.'), { status: 403 });
  pending.delete(token);
  const now = new Date().toISOString();
  const batch = { id: nextId('IMP'), kind: KIND, fileName: p.fileName || 'timeline.xlsx', rows: p.ops.length, at: now, by: user.name, byId: user.id, created: {}, updated: [], undone: false, summary: {} };
  db.contractMonths ||= [];
  for (const o of p.ops) {
    if (o.existing) {
      const r = db.contractMonths.find((x) => x.id === o.existing);
      if (!r) continue;
      if (!batch.updated.some((u) => u.id === r.id)) batch.updated.push({ collection: 'contractMonths', id: r.id, before: JSON.parse(JSON.stringify(r)) });
      Object.assign(r, { hc: o.hc, note: o.note, file: p.fileName, sheet: 'Timeline', sheetRow: o.row, updatedAt: now, updatedBy: user.name });
    } else {
      const r = { id: nextId('CM'), contractId: o.contractId, month: o.month, hc: o.hc, poHc: null, file: p.fileName, sheet: 'Timeline', sheetRow: o.row, flags: ['typed in Excel'], note: o.note, batchId: batch.id, createdAt: now, createdBy: user.name };
      db.contractMonths.push(r);
      (batch.created.contractMonths ||= []).push(r.id);
    }
  }
  batch.summary = { timelineNew: (batch.created.contractMonths || []).length, timelineUpdated: batch.updated.length };
  db.importBatches ||= [];
  db.importBatches.unshift(batch);
  return batch;
}
