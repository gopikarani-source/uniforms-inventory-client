// Excel exports (.xlsx) using exceljs.
import ExcelJS from 'exceljs';
import { MONEY_KEYS, STOCK_KEYS } from './security.js';

export async function sendWorkbook(res, filename, sheets) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Uniforms Inventory';
  // users without amounts.view get the same workbook without any money column
  const amounts = res.req?.can ? res.req.can('amounts.view') : true;
  // v4.1: users without stock.view get no stock column (on hand, available, reorder level, ...)
  const stock = res.req?.can ? res.req.can('stock.view') : true;
  for (const { name, columns: cols, rows } of sheets) {
    const columns = cols.filter((c) => (amounts || (!c.money && !MONEY_KEYS.has(c.key))) && (stock || (!c.stock && !STOCK_KEYS.has(c.key))));
    const ws = wb.addWorksheet(name.slice(0, 31));
    ws.columns = columns.map((c) => ({ header: c.header, key: c.key, width: c.width || Math.max(12, c.header.length + 2), style: c.money ? { numFmt: '#,##0' } : undefined }));
    rows.forEach((r) => ws.addRow(r));
    const head = ws.getRow(1);
    head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F2A44' } };
    head.alignment = { vertical: 'middle' };
    head.height = 20;
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    if (rows.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
  }
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  await wb.xlsx.write(res);
  res.end();
}
