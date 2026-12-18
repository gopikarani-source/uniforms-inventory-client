// Builds docs/IT_Note_Azure_SharePoint.docx from docs/IT_Note_Azure_SharePoint.md (the Markdown file is the source).
// Supports the Markdown used in that note: # headings, paragraphs, numbered and bullet lists, ``` code blocks,
// | tables |, **bold** and `code`.   npm run docs:it-note
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AlignmentType, BorderStyle, Document, Footer, HeadingLevel, LevelFormat, Packer, PageNumber, Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, WidthType,
} from 'docx';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'docs', 'IT_Note_Azure_SharePoint.md');
const out = path.join(root, 'docs', 'IT_Note_Azure_SharePoint.docx');
const lines = fs.readFileSync(src, 'utf8').replace(/\r/g, '').split('\n');

const FONT = 'Calibri';
const MONO = 'Consolas';
function runs(text, base = {}) {
  const parts = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(new TextRun({ text: text.slice(last, m.index), font: FONT, ...base }));
    const t = m[0];
    if (t.startsWith('**')) parts.push(new TextRun({ text: t.slice(2, -2), bold: true, font: FONT, ...base }));
    else parts.push(new TextRun({ text: t.slice(1, -1), font: MONO, size: 19, ...base }));
    last = m.index + t.length;
  }
  if (last < text.length) parts.push(new TextRun({ text: text.slice(last), font: FONT, ...base }));
  return parts;
}
const border = { style: BorderStyle.SINGLE, size: 4, color: 'BBBBBB' };
const borders = { top: border, bottom: border, left: border, right: border };

const children = [];
let numberedRef = 0;
let i = 0;
while (i < lines.length) {
  const line = lines[i];
  if (!line.trim()) { i++; continue; }
  if (line.startsWith('```')) {
    const code = [];
    i++;
    while (i < lines.length && !lines[i].startsWith('```')) code.push(lines[i++]);
    i++;
    code.forEach((c, k) =>
      children.push(new Paragraph({
        children: [new TextRun({ text: c || ' ', font: MONO, size: 18 })],
        shading: { type: ShadingType.CLEAR, fill: 'F2F2F2', color: 'auto' },
        spacing: { before: k === 0 ? 80 : 0, after: k === code.length - 1 ? 120 : 0 },
        indent: { left: 200 },
      })));
    continue;
  }
  const h = /^(#{1,3}) (.*)$/.exec(line);
  if (h) {
    const level = [HeadingLevel.TITLE, HeadingLevel.HEADING_1, HeadingLevel.HEADING_2][h[1].length - 1];
    children.push(new Paragraph({ heading: level, children: runs(h[2]), spacing: { before: h[1].length === 1 ? 0 : 240, after: 120 } }));
    if (h[1].length === 2) numberedRef++;
    i++;
    continue;
  }
  if (line.startsWith('|')) {
    const rows = [];
    while (i < lines.length && lines[i].startsWith('|')) {
      const cells = lines[i].split('|').slice(1, -1).map((c) => c.trim());
      if (!cells.every((c) => /^-+$/.test(c))) rows.push(cells);
      i++;
    }
    const cols = rows[0].length;
    children.push(new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: rows.map((r, ri) => new TableRow({
        tableHeader: ri === 0,
        children: r.map((c) => new TableCell({
          borders,
          width: { size: Math.floor(100 / cols), type: WidthType.PERCENTAGE },
          shading: ri === 0 ? { type: ShadingType.CLEAR, fill: 'E7ECF5', color: 'auto' } : undefined,
          margins: { top: 60, bottom: 60, left: 100, right: 100 },
          children: [new Paragraph({ children: runs(c, ri === 0 ? { bold: true, size: 20 } : { size: 20 }) })],
        })),
      })),
    }));
    children.push(new Paragraph({ children: [] }));
    continue;
  }
  const num = /^(\s*)(\d+)\. (.*)$/.exec(line);
  if (num) {
    children.push(new Paragraph({ numbering: { reference: `num${numberedRef}`, level: 0 }, children: runs(num[3]), spacing: { after: 80 } }));
    i++;
    continue;
  }
  const bullet = /^(\s*)- (.*)$/.exec(line);
  if (bullet) {
    children.push(new Paragraph({ numbering: { reference: 'bullets', level: bullet[1].length >= 2 ? 1 : 0 }, children: runs(bullet[2]), spacing: { after: 60 } }));
    i++;
    continue;
  }
  children.push(new Paragraph({ children: runs(line), spacing: { after: 120 } }));
  i++;
}

const numberingConfigs = [{ reference: 'bullets', levels: [0, 1].map((level) => ({ level, format: LevelFormat.BULLET, text: level ? '-' : '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 720 + level * 360, hanging: 360 } } } })) }];
for (let n = 0; n <= numberedRef; n++)
  numberingConfigs.push({ reference: `num${n}`, levels: [{ level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 720, hanging: 360 } } } }] });

const doc = new Document({
  creator: 'Uniforms Inventory',
  title: 'Uniforms Inventory v3.0: IT setup note',
  styles: { default: { document: { run: { font: FONT, size: 22 } } } },
  numbering: { config: numberingConfigs },
  sections: [{
    properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1000, bottom: 1000, left: 1000, right: 1000 } } },
    footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: 'Uniforms Inventory v3.0 IT setup note . page ', size: 16, font: FONT }), new TextRun({ children: [PageNumber.CURRENT], size: 16, font: FONT })] })] }) },
    children,
  }],
});
fs.writeFileSync(out, await Packer.toBuffer(doc));
console.log(`Wrote ${path.relative(root, out)}`);
