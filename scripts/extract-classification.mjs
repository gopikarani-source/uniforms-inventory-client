// v4.3.0: reads the two Antigravity billing workbooks (read only) and writes server/seed/classification.json:
// one row per contract name with its Verticals code and Region, as the source for the one-time
// "Fill Segment / BU / Region" helper (Masters > Customers). Run: node scripts/extract-classification.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILES = [
  ['Antigravity/Billing vs payroll  FY 2026-2027 consolidated (version 2).xlsx', 'Billing vs payroll FY 2026-27 (consolidated)'],
  ['Antigravity/Residential Billing Vs Payroll FY 2026-2027.xlsx', 'Residential billing vs payroll FY 2026-27'],
];
const val = (x) => (x && typeof x === 'object' ? (x.richText ? x.richText.map((t) => t.text).join('') : x.result ?? x.text ?? '') : x);
const out = new Map();
for (const [rel, label] of FILES) {
  const file = path.join(ROOT, rel);
  if (!fs.existsSync(file)) { console.warn('not found:', rel); continue; }
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  for (const ws of wb.worksheets) {
    let h = null;
    ws.eachRow((row) => {
      const v = (row.values || []).map(val).map((x) => String(x ?? '').trim());
      if (!h) {
        const name = v.findIndex((x) => /^contract name$/i.test(x));
        const vert = v.findIndex((x) => /^verticals?$/i.test(x));
        const reg = v.findIndex((x) => /^region$/i.test(x));
        if (name >= 0 && vert >= 0 && reg >= 0) h = { name, vert, reg };
        return;
      }
      const n = v[h.name], vert = v[h.vert], reg = v[h.reg];
      if (!n || /total/i.test(n) || !vert || /vertical|billing/i.test(vert) || !reg || /region/i.test(reg)) return;
      out.set(`${label}|${n}`, { name: n, vertical: vert, region: reg.toUpperCase(), source: label, sheet: ws.name });
    });
  }
}
const rows = [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
fs.writeFileSync(path.join(ROOT, 'server/seed/classification.json'), JSON.stringify({ extractedAt: new Date().toISOString(), note: 'Contract name -> Verticals code and Region, from the Antigravity billing vs payroll workbooks. Used only as suggestions.', rows }, null, 1));
console.log(rows.length, 'contracts written to server/seed/classification.json');
