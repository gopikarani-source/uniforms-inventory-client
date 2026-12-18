// v4.4.0: Masters > Import from billing workbook.
//
// Reads the monthly Billing vs Payroll workbooks (server/billingbook.js), chooses one sheet per month (reconciled with
// the workbook's Consolidated sheet), and plans what the masters and the contract headcount timeline would become:
//   contracts   matched by contract number, else by name (fuzzy, with "Did you mean"); new ones are created
//   sites       of new contracts: by the Site Name column, else the site of the most similar existing contract
//   OP managers by name (fuzzy); new names are created
//   Segment / BU / zone / region of each contract from the Vertical, SubVertical, SubVerticalZone and Region columns
//               (Industrial workbook: Segment Industrial, BU TSS / Commercial / IAM / IAM West; Residential workbook:
//               Segment Rescom, BU Residential / Commercial). Sites and customers get the common value of their
//               contracts (a site that differs from its customer keeps its own value).
//   timeline    one row per contract and month: the CUSTOMER-APPROVED headcount (never the raw PO headcount or the
//               billing headcount). Months before April 2026 are flagged "before FY 2026-27".
// Billing value, payroll and GP% are never read or stored.
//
// preview() applies the plan to a COPY of the data and reports every change; nothing is saved. commit() applies the
// same plan to the live data as ONE import batch (kind "billing"), which Data import / Recent imports can undo.
//
// v4.4.1 (user decisions, 6 Dec 2026), each an option of the preview with the decided default:
//   missing      'zero' (default): a contract missing from the latest month of its file gets 0 from the month after
//                its last month (no carry forward); 'carry' keeps the last headcount.
//   closeMissing true (default): live app contracts that are in neither workbook are Closed (status Closed, not
//                deleted; the undo of the batch opens them again). Only when the Industrial AND the Residential
//                workbook are in the same load; with one workbook nothing is closed (closeSkipped says so).
//   rates        'sheets' (default): the rate table gets the Apr-May 2026 rows at Rs 225 the workbooks use
//                (withSheetRates); 'keep' leaves the table alone. The table is saved in the batch for the undo.
export const DEFAULT_OPTIONS = { missing: 'zero', closeMissing: true, rates: 'sheets' };
export function cleanOptions(o = {}) {
  return {
    ...(o.fromMonth && { fromMonth: o.fromMonth }), ...(o.toMonth && { toMonth: o.toMonth }),
    missing: o.missing === 'carry' ? 'carry' : 'zero',
    closeMissing: o.closeMissing !== false && o.closeMissing !== 'false',
    rates: o.rates === 'keep' ? 'keep' : 'sheets',
  };
}
import crypto from 'node:crypto';
import { readWorkbook, chooseSheets } from './billingbook.js';
import { similarity } from './dataload.js';
import { siteClass, syncSiteContracts, CLASS_FIELDS, contractLive } from './contracts.js';
import { budgetContext, siteContractMonth, monthsBetween, rateFor, rateAttrs, rateTableOf, withSheetRates } from './budgetcalc.js';
import { addMonths } from './dates.js';

export const KIND = 'billing';
export const FY_START = '2026-04';
const BEFORE_FY_FLAG = 'before FY 2026-27';
const norm = (s) => String(s ?? '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
const ckey = (s) => String(s ?? '').toUpperCase().replace(/\s+/g, '');
const REGION_FIX = { HYD: 'TS', HYDERABAD: 'TS', PUNE: 'MH', SAUDI: 'KSA' };

// ---------------- classification of a workbook row ----------------
export function classOfRow(kind, r) {
  const sv = String(r.subVertical || '').toUpperCase().trim();
  const zv = `${r.zone || ''} ${r.vertical || ''}`.toUpperCase();
  let segment, businessUnit;
  if (kind === 'residential') {
    segment = 'Rescom';
    if (sv === 'COM' || /RESCOM-COM|^COM/.test(zv)) businessUnit = 'Commercial';
    else if (sv === 'RES' || /RESCOM-RES|RESI/.test(zv)) businessUnit = 'Residential';
    else businessUnit = '';
    if (sv === 'RES') businessUnit = 'Residential';
    if (sv === 'COM') businessUnit = 'Commercial';
  } else {
    segment = 'Industrial';
    if (sv === 'IAM WEST' || (/IAM/.test(sv) && /WEST/.test(sv))) businessUnit = 'IAM West';
    else if (sv === 'IAM') businessUnit = 'IAM';
    else if (sv === 'COM') businessUnit = 'Commercial';
    else if (sv === 'TSS') businessUnit = 'TSS';
    else if (/IAM/.test(zv) && /WEST/.test(zv)) businessUnit = 'IAM West';
    else if (/IAM/.test(zv)) businessUnit = 'IAM';
    else if (/-COM-/.test(zv)) businessUnit = 'Commercial';
    else if (/TSS/.test(zv)) businessUnit = 'TSS';
    else businessUnit = '';
  }
  const reg = String(r.region || '').toUpperCase().trim();
  return { segment, businessUnit, zone: String(r.zone || r.vertical || '').trim(), region: REGION_FIX[reg] || reg };
}

// ---------------- matching ----------------
const omKey = (s) => norm(String(s || '').replace(/\(.*?\)/g, '').split('/')[0]);
export function matchOm(db, name) {
  const k = omKey(name);
  if (!k || /^\d+$/.test(k)) return null;
  let best = null;
  for (const o of db.opManagers || []) {
    if (o.active === false) continue;
    const ok = omKey(o.name);
    let sc = 0;
    if (ok === k) sc = 1;
    else if (ok.replace(/ /g, '') === k.replace(/ /g, '')) sc = 0.98;
    else if (ok.split(' ')[0] === k.split(' ')[0] && k.split(' ')[0].length >= 4) sc = 0.9;
    else if (ok.replace(/ /g, '').startsWith(k.replace(/ /g, '')) && k.length >= 5) sc = 0.88;
    else sc = similarity(ok.split(' ')[0], k.split(' ')[0]);
    if (!best || sc > best.score) best = { om: o, score: sc };
  }
  return best;
}

function bestContracts(db, name, limit = 3) {
  return (db.contracts || [])
    .map((c) => ({ id: c.id, code: c.code, name: c.name, score: Math.round(similarity(c.name, name) * 100) / 100 }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
function matchSite(db, text) {
  if (!text) return null;
  const k = norm(text);
  let best = null;
  for (const s of db.sites || []) {
    const names = [s.name, s.siteCode, ...(s.aliases || [])].filter(Boolean);
    let sc = names.some((n) => norm(n) === k) ? 1 : Math.max(...names.map((n) => similarity(n, text)));
    if (s.active === false) sc -= 0.05;
    if (!best || sc > best.score) best = { site: s, score: sc };
  }
  return best;
}

// ---------------- read and plan ----------------
/** read the uploaded files: [{ name, file (base64) | buffer | path }] */
export async function readBooks(files) {
  const books = [];
  for (const f of files) {
    const src = f.buffer || (f.file ? Buffer.from(f.file, 'base64') : f.path);
    let book;
    try {
      book = await readWorkbook(src, f.name || '');
    } catch (e) {
      throw Object.assign(new Error(`${f.name || 'The file'} is not a readable .xlsx workbook.`), { status: 400 });
    }
    if (!book.sheets.length) throw Object.assign(new Error(`${f.name}: no month sheet with Sl No, Contract and "Customer Approved Value as per PO Headcount" columns was found.`), { status: 400 });
    books.push(book);
  }
  return books;
}

/**
 * Gather every contract of the chosen month sheets.
 * options: { fromMonth: { industrial, residential }, toMonth }
 */
export function gather(books, rawOptions = {}) {
  const options = cleanOptions(rawOptions);
  const issues = [];
  const choices = [];
  const recs = new Map(); // key -> record
  for (const book of books) {
    const from = options.fromMonth?.[book.kind] || (book.kind === 'residential' ? '2026-02' : FY_START);
    const picks = chooseSheets(book, { fromMonth: from, toMonth: options.toMonth || '9999-99' });
    // names that carry a contract number somewhere, so a row without the number still finds its contract
    const codeOfName = new Map();
    for (const p of picks) for (const r of p.sheet.rows) if (r.contractNo) codeOfName.set(norm(r.contract), r.contractNo);
    for (const p of picks) {
      choices.push({
        file: book.fileName, kind: book.kind, month: p.month, chosen: p.chosen, reason: p.reason, explained: p.explained, reconciles: p.reconciles, partial: p.partial,
        consolidatedHc: p.consolidated?.approvedHc ?? null, consolidatedValue: p.consolidated?.approvedValue ?? null,
        candidates: p.candidates.map((c) => ({ sheet: c.sheet, hidden: !!c.hidden, rows: c.rows, approvedHc: c.approvedHc, approvedValue: Math.round(c.approvedValue), hcOk: c.hcOk, valOk: c.valOk })),
        uniformHeader: p.sheet.uniformHeader, monthNote: p.monthNote || '',
      });
      if (p.monthNote) issues.push({ file: book.fileName, sheet: p.chosen, row: p.sheet.headerRow, type: 'Month taken from the sheet name', detail: p.monthNote });
      for (const ig of p.sheet.ignored || []) issues.push({ file: book.fileName, sheet: p.chosen, row: ig.row, type: 'Row ignored', detail: `${ig.contract}: ${ig.why}${ig.approvedHc ? ` (approved HC ${ig.approvedHc})` : ''}` });
      // the other sheet(s) of the month: contracts whose approved headcount differs, for the report
      for (const o of p.others) {
        const mine = new Map(p.sheet.rows.map((r) => [r.contractNo || norm(r.contract), r]));
        for (const r of o.rows) {
          const k = r.contractNo || norm(r.contract);
          const m = mine.get(k);
          if (!m) issues.push({ file: book.fileName, sheet: o.name, row: r.row, type: 'Only in the sheet not chosen', detail: `${p.month}: ${r.contract} (${r.contractNo || 'no number'}) approved HC ${r.approvedHc ?? ''} is in "${o.name}" but not in "${p.chosen}"; not loaded.` });
          else if ((m.approvedHc ?? 0) !== (r.approvedHc ?? 0)) issues.push({ file: book.fileName, sheet: p.chosen, row: m.row, type: 'Sheets differ', detail: `${p.month}: ${r.contract} approved HC ${m.approvedHc} in "${p.chosen}" (used) vs ${r.approvedHc} in "${o.name}".` });
        }
      }
      const seen = new Map();
      for (const r of p.sheet.rows) {
        const code = r.contractNo || codeOfName.get(norm(r.contract)) || '';
        const k = code ? `code:${code}` : `name:${book.kind}:${norm(r.contract)}`;
        if (!r.contractNo && !code) issues.push({ file: book.fileName, sheet: p.chosen, row: r.row, type: 'No contract number', detail: `${r.contract}: matched by name.` });
        if (r.approvedHc === null) issues.push({ file: book.fileName, sheet: p.chosen, row: r.row, type: 'No approved headcount', detail: `${r.contract}: approved headcount is blank; taken as 0.` });
        let rec = recs.get(k);
        if (!rec) recs.set(k, (rec = { key: k, code, kind: book.kind, file: book.fileName, names: new Set(), months: {}, first: p.month, last: p.month }));
        rec.names.add(r.contract);
        rec.first = p.month < rec.first ? p.month : rec.first;
        rec.last = p.month > rec.last ? p.month : rec.last;
        const prev = seen.get(k);
        const m = rec.months[p.month];
        if (prev && m && m.sheet === p.chosen) {
          // the same contract number twice in one sheet: summed (one contract in the master)
          m.hc += r.approvedHc || 0;
          m.poHc = (m.poHc || 0) + (r.poHc || 0);
          m.flags = [...new Set([...(m.flags || []), `on ${++m.rowsCount} rows in the sheet, summed`])];
          issues.push({ file: book.fileName, sheet: p.chosen, row: r.row, type: 'Contract number repeated', detail: `${code}: rows ${prev} and ${r.row} (${[...rec.names].join(' / ')}) are summed into one contract.` });
          continue;
        }
        seen.set(k, r.row);
        rec.months[p.month] = {
          month: p.month, hc: r.approvedHc || 0, poHc: r.poHc, sheet: p.chosen, sheetRow: r.row, file: book.fileName, om: r.om, site: r.site, name: r.contract,
          cls: classOfRow(book.kind, r), contractType: r.contractType, rowsCount: 1,
          flags: [...(p.month < FY_START ? [BEFORE_FY_FLAG] : []), ...(p.reconciles ? [] : ['month does not fully reconcile with Consolidated'])],
        };
      }
    }
  }
  const latestOfFile = {};
  for (const ch of choices) if (!latestOfFile[ch.file] || ch.month > latestOfFile[ch.file]) latestOfFile[ch.file] = ch.month;
  for (const rec of recs.values()) {
    rec.latest = rec.months[rec.last];
    rec.name = rec.latest.name;
    rec.latestOfFile = latestOfFile[rec.file];
    // v4.4.1 default "missing = zero": a contract that is no longer in the workbook gets 0 from the month after its
    // last month, so its headcount is not carried forward
    if (rec.last < rec.latestOfFile && options.missing === 'zero') {
      const nm = addMonths(rec.last, 1);
      rec.months[nm] = { month: nm, hc: 0, poHc: null, sheet: '', sheetRow: null, file: rec.file, flags: [`not in the workbook after ${rec.last}`], cls: rec.latest.cls, rowsCount: 0 };
    }
  }
  return { recs: [...recs.values()], choices, issues, options };
}

/** decide what each workbook contract becomes. mappings: { [key]: contractId | '__new' } */
export function decide(db, gathered, mappings = {}) {
  const byCode = new Map((db.contracts || []).map((c) => [ckey(c.code), c]));
  const byBase = new Map();
  for (const c of db.contracts || []) {
    const b = ckey(c.code).replace(/-\d+$/, '');
    byBase.set(b, byBase.has(b) ? null : c); // null = more than one
  }
  const byName = new Map((db.contracts || []).map((c) => [norm(c.name), c]));
  const used = new Set();
  const out = [];
  const ambiguous = [];
  // codes first so a name match never takes a contract that has its own number in the workbook
  // exact contract numbers before suffix matches, so "RCT00014/2021" never takes the contract of "RCT00014/2021-1"
  const rank = (r) => (mappings[r.key] ? 0 : r.code && byCode.has(ckey(r.code)) ? 1 : r.code ? 2 : 3);
  const sorted = [...gathered.recs].sort((a, b) => rank(a) - rank(b));
  for (const rec of sorted) {
    let c = null, how = '', confidence = '';
    const map = mappings[rec.key];
    const sugg = bestContracts(db, rec.name).filter((s) => !used.has(s.id));
    if (map === '__new') { how = 'new (your choice)'; confidence = 'chosen'; }
    else if (map && db.contracts.some((x) => x.id === map)) { c = db.contracts.find((x) => x.id === map); how = 'your choice'; confidence = 'chosen'; }
    else if (rec.code && byCode.has(ckey(rec.code)) && !used.has(byCode.get(ckey(rec.code)).id)) { c = byCode.get(ckey(rec.code)); how = 'contract number'; confidence = 'High'; }
    else if (rec.code && byBase.get(ckey(rec.code).replace(/-\d+$/, '')) && !used.has(byBase.get(ckey(rec.code).replace(/-\d+$/, '')).id)) {
      c = byBase.get(ckey(rec.code).replace(/-\d+$/, ''));
      const sim = Math.max(...[...rec.names].map((n) => similarity(n, c.name)));
      how = `contract number without the suffix (${c.code})`; confidence = sim >= 0.9 ? 'High' : 'Medium';
      if (confidence === 'Medium') ambiguous.push({ key: rec.key, name: rec.name, code: rec.code, file: rec.file, sheet: rec.latest.sheet, row: rec.latest.sheetRow, matched: { id: c.id, code: c.code, name: c.name }, suggestions: sugg, why: 'Contract number matches only without the -n suffix.' });
    } else if ([...rec.names].some((n) => byName.has(norm(n)) && !used.has(byName.get(norm(n)).id))) {
      c = byName.get(norm([...rec.names].find((n) => byName.has(norm(n)) && !used.has(byName.get(norm(n)).id))));
      how = 'contract name'; confidence = rec.code && c.code && ckey(c.code) !== ckey(rec.code) && /^R?CT\d/.test(c.code) ? 'Medium' : 'High';
      if (confidence === 'Medium') ambiguous.push({ key: rec.key, name: rec.name, code: rec.code, file: rec.file, sheet: rec.latest.sheet, row: rec.latest.sheetRow, matched: { id: c.id, code: c.code, name: c.name }, suggestions: sugg, why: `Same name, but the app has contract number ${c.code}.` });
    } else if (sugg[0] && sugg[0].score >= 0.86 && (!sugg[1] || sugg[0].score - sugg[1].score >= 0.04) && !rec.code) {
      c = db.contracts.find((x) => x.id === sugg[0].id);
      how = `similar name (${Math.round(sugg[0].score * 100)}%)`; confidence = 'Medium';
      ambiguous.push({ key: rec.key, name: rec.name, code: rec.code, file: rec.file, sheet: rec.latest.sheet, row: rec.latest.sheetRow, matched: { id: c.id, code: c.code, name: c.name }, suggestions: sugg, why: 'Linked by a similar name: check it.' });
    } else {
      how = 'new';
      confidence = '';
      if (sugg[0] && sugg[0].score >= 0.6) ambiguous.push({ key: rec.key, name: rec.name, code: rec.code, file: rec.file, sheet: rec.latest.sheet, row: rec.latest.sheetRow, matched: null, suggestions: sugg, why: 'Not found: will be created. Did you mean one of the suggestions?' });
    }
    if (c) used.add(c.id);
    out.push({ rec, contract: c, how, confidence, suggestions: sugg });
  }
  return { decisions: out, ambiguous };
}

// ---------------- apply (on the live data or on a copy) ----------------
/**
 * Apply the decisions. hooks: { created(coll, id), snapshot(coll, rec), nextId(prefix) }.
 * Returns a change log { contracts: {created, updated, unchanged}, ... , changes: [...] }.
 */
export function applyPlan(db, gathered, decisions, hooks, user = { name: 'system' }, options = {}) {
  const now = new Date().toISOString();
  const log = {
    contracts: { created: [], updated: [], unchanged: 0 }, sites: { created: [], updated: [], unchanged: 0 }, customers: { created: [], updated: [], unchanged: 0 },
    opManagers: { created: [], matched: [] }, timeline: { created: 0, updated: 0, unchanged: 0, carried: 0 }, headcountChanges: [], omChanges: [], classChanges: [], sitesWithoutCustomer: [], unmatchedNames: [],
    notInLatest: [], newContracts: [], notInWorkbooks: [], rateChanges: [],
  };
  db.contractMonths ||= [];
  const snap = (coll, rec) => hooks.snapshot?.(coll, rec);
  const omCache = new Map();
  const omFor = (name, current) => {
    const k = omKey(name);
    if (!k || /^\d+$/.test(k)) return '';
    // the contract's present OP manager when the sheet gives a short form of the same name (two Karthikeyans)
    const cur = omKey(current);
    if (cur && (cur === k || cur.replace(/ /g, '').startsWith(k.replace(/ /g, '')) || cur.split(' ')[0] === k.split(' ')[0])) return current;
    if (omCache.has(k)) return omCache.get(k);
    const m = matchOm(db, name);
    let om;
    if (m && m.score >= 0.85) { om = m.om; log.opManagers.matched.push({ sheet: name, app: om.name, score: Math.round(m.score * 100) }); }
    else {
      om = { id: hooks.nextId('OM'), name: String(name).split('/')[0].trim().replace(/\b([a-z])/g, (x) => x.toUpperCase()), email: '', phone: '', active: true, createdAt: now, createdBy: user.name, source: 'billing workbook' };
      db.opManagers.push(om);
      hooks.created?.('opManagers', om.id);
      log.opManagers.created.push({ name: om.name, sheet: name, closest: m ? `${m.om.name} (${Math.round(m.score * 100)}%)` : '' });
    }
    omCache.set(k, om.name);
    return om.name;
  };
  const tl = new Map(db.contractMonths.map((r) => [`${r.contractId}|${r.month}`, r]));
  const latestOfFile = {};
  for (const ch of gathered.choices) latestOfFile[ch.file] = !latestOfFile[ch.file] || ch.month > latestOfFile[ch.file] ? ch.month : latestOfFile[ch.file];

  for (const d of decisions) {
    const { rec } = d;
    const L = rec.latest;
    let c = d.contract ? db.contracts.find((x) => x.id === d.contract.id) : null;
    const omName = omFor(L.om, d.contract ? db.contracts.find((x) => x.id === d.contract.id)?.opManager : '');
    if (!c) {
      // a new contract: its site from the Site Name column, else the site of the most similar existing contract
      let site = null, siteHow = '';
      const siteText = Object.values(rec.months).map((m) => m.site).filter(Boolean).pop() || '';
      const ms = matchSite(db, siteText);
      if (ms && ms.score >= 0.85) { site = ms.site; siteHow = `site "${siteText}" = ${site.name}`; }
      if (!site) {
        const sim = (db.contracts || []).filter((x) => (x.siteIds || []).length).map((x) => ({ x, sc: similarity(x.name, rec.name) })).sort((a, b) => b.sc - a.sc)[0];
        const prefix = (s) => norm(String(s).split(/[- ]/)[0]);
        if (sim && sim.sc >= 0.7 && prefix(sim.x.name) === prefix(rec.name)) { site = db.sites.find((s) => s.id === sim.x.siteIds[0]); siteHow = `site of the similar contract ${sim.x.code} ${sim.x.name}`; }
      }
      if (!site) {
        const name = siteText || rec.name;
        site = { id: hooks.nextId('S'), name, siteCode: '', customerCode: '', customerName: '', opManager: omName, siteManager: '', city: '', contact: '', aliases: [], contracts: [], gstin: '', address: '', state: '', segment: '', businessUnit: '', region: '', active: true, createdAt: now, createdBy: user.name, source: 'billing workbook', needsReview: true };
        db.sites.push(site);
        hooks.created?.('sites', site.id);
        log.sites.created.push({ id: site.id, name, contract: rec.name, file: rec.file, sheet: L.sheet, row: L.sheetRow });
        log.sitesWithoutCustomer.push({ site: name, contract: rec.name, code: rec.code, file: rec.file, sheet: L.sheet, row: L.sheetRow });
        siteHow = 'new site';
      } else if (!site.customerCode) log.sitesWithoutCustomer.push({ site: site.name, contract: rec.name, code: rec.code, file: rec.file, sheet: L.sheet, row: L.sheetRow });
      let code = rec.code || `NOCODE/${norm(rec.name).replace(/ /g, '-').toUpperCase()}`.slice(0, 60);
      // contract codes stay unique: a code already taken gets the next free -n suffix (flagged for review)
      const taken = (x) => db.contracts.some((y) => ckey(y.code) === ckey(x));
      if (taken(code)) { const base = code; let n = 2; while (taken(`${base}-${n}`)) n++; code = `${base}-${n}`; }
      c = {
        id: hooks.nextId('CT'), code, name: rec.name, customerCode: site.customerCode || '', siteIds: [site.id], opManager: omName, startDate: `${rec.first}-01`, endDate: '',
        approvedPoHeadcount: L.hc, ratePerHead: null, rateOverride: false, poNumber: '', monthlyBudget: 0, budgetSource: 'Approved HC (monthly timeline) x rate table',
        status: 'Active', active: true, addedByTimeline: true, hcBeforeTimeline: null, ...L.cls, contractType: L.contractType || '', createdAt: now, createdBy: user.name, source: `billing workbook ${rec.file}`, needsReview: !rec.code || code !== rec.code,
      };
      db.contracts.push(c);
      hooks.created?.('contracts', c.id);
      log.contracts.created.push(c.id);
      log.newContracts.push({ code: c.code, name: c.name, site: site.name, siteHow, customer: site.customerName || '', om: omName, hc: L.hc, first: rec.first, last: rec.last, ...L.cls, file: rec.file, sheet: L.sheet, row: L.sheetRow, noNumber: !rec.code });
    } else {
      const before = { hc: c.approvedPoHeadcount, om: c.opManager, cls: Object.fromEntries(['segment', 'businessUnit', 'zone', 'region'].map((k) => [k, c[k] || ''])) };
      const want = { approvedPoHeadcount: L.hc, ...(omName && { opManager: omName }), ...L.cls };
      const diff = Object.entries(want).filter(([k, v]) => (c[k] ?? '') !== v && !(k === 'approvedPoHeadcount' && Number(c[k]) === Number(v)));
      if (diff.length) {
        snap('contracts', c);
        Object.assign(c, want, { updatedAt: now, updatedBy: user.name });
        if ((c.siteIds || []).length > 1 && c.allocation) {
          // a multi-site contract keeps each site's share of the new headcount
          const tot = Object.values(c.allocation).reduce((a, v) => a + (Number(v.hc) || 0), 0);
          for (const v of Object.values(c.allocation)) if (tot > 0) v.hc = Math.round(((Number(v.hc) || 0) * L.hc * 2) / tot) / 2;
        }
        if (c.status !== 'Active' && rec.last === latestOfFile[rec.file]) { c.status = 'Active'; c.active = true; }
        log.contracts.updated.push(c.id);
        if (Number(before.hc) !== Number(L.hc)) log.headcountChanges.push({ code: c.code, name: c.name, before: before.hc, after: L.hc, month: rec.last, file: rec.file, sheet: L.sheet, row: L.sheetRow });
        if (omName && before.om !== omName) log.omChanges.push({ code: c.code, name: c.name, before: before.om, after: omName, sheetName: L.om, month: rec.last });
      } else log.contracts.unchanged++;
    }
    if (rec.last < latestOfFile[rec.file]) {
      log.notInLatest.push({ code: c.code, name: c.name, last: rec.last, lastHc: rec.latest.hc, latest: latestOfFile[rec.file], zeroFrom: options.missing === 'zero' ? addMonths(rec.last, 1) : '', file: rec.file, sheet: L.sheet, row: L.sheetRow });
    }
    if (d.how === 'new' && rec.code === '') log.unmatchedNames.push({ name: rec.name, file: rec.file, sheet: L.sheet, row: L.sheetRow, suggestion: d.suggestions[0] ? `${d.suggestions[0].code} ${d.suggestions[0].name} (${Math.round(d.suggestions[0].score * 100)}%)` : '' });
    // the timeline
    for (const m of Object.values(rec.months)) {
      const k = `${c.id}|${m.month}`;
      const cur = tl.get(k);
      const fields = { hc: m.hc, poHc: m.poHc ?? null, file: m.file, sheet: m.sheet, sheetRow: m.sheetRow, flags: m.flags, note: '' };
      if (!cur) {
        const row = { id: hooks.nextId('CM'), contractId: c.id, month: m.month, ...fields, createdAt: now, createdBy: user.name };
        db.contractMonths.push(row);
        tl.set(k, row);
        hooks.created?.('contractMonths', row.id);
        log.timeline.created++;
      } else if (Number(cur.hc) !== Number(m.hc) || cur.sheet !== m.sheet) {
        snap('contractMonths', cur);
        Object.assign(cur, fields, { updatedAt: now, updatedBy: user.name });
        log.timeline.updated++;
      } else log.timeline.unchanged++;
    }
  }

  // v4.4.1: live app contracts that are in neither workbook are Closed (not deleted; the undo opens them again)
  const opt = cleanOptions(options);
  // only when both workbooks are in the load: one workbook alone would close every contract of the other
  const kinds = new Set(gathered.recs.map((r) => r.kind));
  const bothBooks = kinds.has('industrial') && kinds.has('residential');
  if (opt.closeMissing && !bothBooks) log.closeSkipped = 'Contracts not in the workbooks are closed only when the Industrial and the Residential workbook are loaded together; nothing was closed.';
  const closeNow = opt.closeMissing && bothBooks;
  const inBooks = new Set(decisions.map((d) => d.contract?.id).filter(Boolean));
  const createdNow = new Set(log.contracts.created);
  for (const c of db.contracts) {
    if (!contractLive(c) || inBooks.has(c.id) || createdNow.has(c.id)) continue;
    const site = db.sites.find((s) => s.id === c.siteIds?.[0]);
    const entry = { id: c.id, code: c.code, name: c.name, site: site?.name || '', om: c.opManager || '', hc: c.approvedPoHeadcount ?? null, status: c.status || 'Active', closed: false };
    if (closeNow) {
      snap('contracts', c);
      Object.assign(c, { status: 'Closed', active: false, closedReason: `Not in the billing workbooks (${[...new Set(gathered.choices.map((x) => x.file))].join(' + ')})`, closedAt: now, closedBy: user.name, updatedAt: now, updatedBy: user.name });
      entry.closed = true;
    }
    log.notInWorkbooks.push(entry);
  }
  // v4.4.1: the rate table gets the Apr-May 2026 rows of the workbooks (Rs 225), saved in the batch for the undo
  if (opt.rates === 'sheets') {
    db.settings ||= {};
    const { table, changes } = withSheetRates(rateTableOf(db));
    if (changes.length) {
      snap('settings', { id: 'rateTable', value: db.settings.rateTable ?? null });
      db.settings.rateTable = table;
      log.rateChanges = changes;
    }
  }

  // Segment / BU / region on sites and customers: the common value of their contracts
  const custByCode = new Map(db.customers.map((x) => [x.code, x]));
  const contractsOfSite = new Map();
  for (const c of db.contracts) if (contractLive(c) && c.segment) for (const id of c.siteIds || []) (contractsOfSite.get(id) || contractsOfSite.set(id, []).get(id)).push(c);
  const common = (list, k) => {
    const n = {};
    for (const c of list) if (c[k]) n[c[k]] = (n[c[k]] || 0) + (Number(c.approvedPoHeadcount) || 1);
    return Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  };
  const siteWant = new Map();
  for (const [id, list] of contractsOfSite) siteWant.set(id, Object.fromEntries(CLASS_FIELDS.map(([k]) => [k, common(list, k)])));
  const touchedCust = new Set();
  for (const s of db.sites) if (siteWant.has(s.id) && s.customerCode) touchedCust.add(s.customerCode);
  for (const code of touchedCust) {
    const cust = custByCode.get(code);
    if (!cust) continue;
    const mine = db.sites.filter((s) => s.customerCode === code && siteWant.has(s.id));
    const want = {};
    for (const [k] of CLASS_FIELDS) {
      const vals = [...new Set(mine.map((s) => siteWant.get(s.id)[k]).filter(Boolean))];
      want[k] = vals.length === 1 ? vals[0] : common(mine.flatMap((s) => contractsOfSite.get(s.id)), k);
    }
    const diff = CLASS_FIELDS.filter(([k]) => want[k] && (cust[k] || '') !== want[k]);
    if (diff.length) {
      snap('customers', cust);
      for (const [k, l] of diff) { log.classChanges.push({ record: 'Customer', name: cust.name, field: l, before: cust[k] || '', after: want[k] }); cust[k] = want[k]; }
      log.customers.updated.push(cust.code);
    } else log.customers.unchanged++;
  }
  for (const s of db.sites) {
    const want = siteWant.get(s.id);
    if (!want) continue;
    const eff = siteClass(db, s, custByCode);
    const diff = CLASS_FIELDS.filter(([k]) => want[k] && eff[k] !== want[k]);
    if (diff.length) {
      snap('sites', s);
      for (const [k, l] of diff) { log.classChanges.push({ record: 'Site', name: s.name, field: l, before: eff[k] || '', after: want[k] }); s[k] = want[k]; }
      if (!log.sites.created.some((x) => x.id === s.id)) log.sites.updated.push(s.id);
    } else if (!log.sites.created.some((x) => x.id === s.id)) log.sites.unchanged++;
  }
  syncSiteContracts(db);
  return log;
}

// ---------------- budgets before / after ----------------
/** budget per month, per segment and in total (all live contracts, every site) */
export function budgetByMonth(db, months, segOf) {
  const custByCode = new Map(db.customers.map((c) => [c.code, c]));
  const siteById = new Map(db.sites.map((s) => [s.id, s]));
  const ctx = budgetContext(db, (id) => siteClass(db, siteById.get(id), custByCode));
  const out = {};
  for (const site of db.sites) {
    if (site.active === false) continue;
    for (const e of site.contracts || []) {
      if (e.active === false) continue;
      const seg = segOf(e.contractId, site) || 'Not set';
      for (const m of months) {
        const x = siteContractMonth(ctx, site, e, m);
        out[m] ||= { total: 0, hc: 0, seg: {} };
        out[m].total += x.budget;
        out[m].hc += Number(x.hc) || 0;
        out[m].seg[seg] = (out[m].seg[seg] || 0) + x.budget;
      }
    }
  }
  return out;
}

// ---------------- preview / commit ----------------
const pending = new Map(); // token -> { books, options, userId, at }
const TTL = 60 * 60 * 1000;

function summarise(db, after, gathered, dec, log) {
  const months = monthsBetween('2026-02', gathered.choices.reduce((a, c) => (c.month > a ? c.month : a), FY_START));
  const segAfter = new Map(after.contracts.map((c) => [c.id, c.segment]));
  const custA = new Map(after.customers.map((c) => [c.code, c]));
  const segOf = (id, site) => segAfter.get(id) || siteClass(after, after.sites.find((s) => s.id === site.id) || site, custA).segment;
  const flat = JSON.parse(JSON.stringify(after));
  flat.settings.rateMode = 'flat';
  const before = budgetByMonth(db, months, segOf);
  const afterFlat = budgetByMonth(flat, months, segOf);
  const afterB = budgetByMonth(after, months, segOf);
  const budget = months.map((m) => ({
    month: m, beforeFy: m < FY_START, before: Math.round(before[m]?.total || 0), beforeHc: before[m]?.hc || 0,
    afterFlat: Math.round(afterFlat[m]?.total || 0), after: Math.round(afterB[m]?.total || 0), afterHc: afterB[m]?.hc || 0,
    segments: [...new Set([...Object.keys(before[m]?.seg || {}), ...Object.keys(afterB[m]?.seg || {})])].sort().map((s) => ({ segment: s, before: Math.round(before[m]?.seg[s] || 0), afterFlat: Math.round(afterFlat[m]?.seg[s] || 0), after: Math.round(afterB[m]?.seg[s] || 0) })),
  }));
  // rates used per business unit / zone (from April 2026)
  const rates = {};
  const custB = new Map(after.customers.map((c) => [c.code, c]));
  const siteB = new Map(after.sites.map((s) => [s.id, s]));
  const ctxB = budgetContext(after, (id) => siteClass(after, siteB.get(id), custB));
  for (const c of after.contracts) {
    if (!c.segment || !contractLive(c)) continue;
    const r = rateFor(after, c, rateAttrs(ctxB, c, c.siteIds?.[0]), months[months.length - 1]);
    const k = `${c.segment} / ${c.businessUnit || '-'}`;
    rates[k] ||= { key: k, rate: r.rate, source: r.source, contracts: 0 };
    rates[k].contracts++;
  }
  const tlMonths = {};
  for (const d of dec.decisions) for (const m of Object.keys(d.rec.months)) tlMonths[m] = (tlMonths[m] || 0) + 1;
  return {
    files: [...new Set(gathered.choices.map((c) => c.file))],
    counts: {
      contracts: { new: log.contracts.created.length, updated: log.contracts.updated.length, unchanged: log.contracts.unchanged, inWorkbooks: dec.decisions.length, appNotInWorkbooks: log.notInWorkbooks.length, closed: log.notInWorkbooks.filter((x) => x.closed).length, liveAfter: after.contracts.filter((c) => contractLive(c)).length },
      sites: { new: log.sites.created.length, updated: log.sites.updated.length, unchanged: log.sites.unchanged },
      customers: { new: log.customers.created.length, updated: log.customers.updated.length, unchanged: log.customers.unchanged },
      opManagers: { new: log.opManagers.created.length, matched: new Set(log.opManagers.matched.map((x) => x.app)).size },
      timeline: { ...log.timeline, months: Object.keys(tlMonths).sort().map((m) => ({ month: m, contracts: tlMonths[m] })) },
      issues: gathered.issues.length, ambiguous: dec.ambiguous.length,
      monthsNotReconciled: gathered.choices.filter((c) => !c.reconciles).length,
    },
    // billing values stay out of the app: only whether the month's value reconciles, never the amounts
    choices: gathered.choices.map(({ consolidatedValue, ...c }) => ({ ...c, candidates: c.candidates.map(({ approvedValue, ...x }) => x) })),
    issues: gathered.issues, ambiguous: dec.ambiguous,
    newContracts: log.newContracts, headcountChanges: log.headcountChanges, omChanges: log.omChanges, classChanges: log.classChanges,
    sitesWithoutCustomer: log.sitesWithoutCustomer, unmatchedNames: log.unmatchedNames, newOpManagers: log.opManagers.created, omMatches: log.opManagers.matched, notInLatest: log.notInLatest,
    newSites: log.sites.created, budget, rates: Object.values(rates).sort((a, b) => a.key.localeCompare(b.key)),
    appNotInWorkbooks: log.notInWorkbooks, rateChanges: log.rateChanges, options: gathered.options, closeSkipped: log.closeSkipped || '',
    rateTableAfter: rateTableOf(after).rows,
    decisions: dec.decisions.map((d) => ({ key: d.rec.key, name: d.rec.name, code: d.rec.code, file: d.rec.file, how: d.how, confidence: d.confidence, contract: d.contract ? { id: d.contract.id, code: d.contract.code, name: d.contract.name } : null, first: d.rec.first, last: d.rec.last, months: Object.values(d.rec.months).map((m) => ({ month: m.month, hc: m.hc, sheet: m.sheet, row: m.sheetRow, flags: m.flags })), ...d.rec.latest.cls })),
  };
}

/** plan on a copy of the data: everything that would change, nothing saved */
export function dryRun(db, gathered, mappings, user) {
  const copy = JSON.parse(JSON.stringify(db));
  const counters = JSON.parse(JSON.stringify(copy.meta?.counters || {}));
  const nextId = makeNextId(copy, counters);
  const dec = decide(copy, gathered, mappings);
  const log = applyPlan(copy, gathered, dec.decisions, { nextId }, user, gathered.options || {});
  return { copy, dec, log, summary: summarise(db, copy, gathered, dec, log) };
}

// ids on a copy, the same way the store makes them
function makeNextId(db, counters) {
  const COLL = { S: 'sites', OM: 'opManagers', CT: 'contracts', CM: 'contractMonths', CUST: 'customers' };
  return (prefix) => {
    let max = 0;
    for (const r of db[COLL[prefix]] || []) {
      const id = String(r?.id || '');
      if (id.startsWith(prefix) && /^\d+$/.test(id.slice(prefix.length))) max = Math.max(max, Number(id.slice(prefix.length)));
    }
    counters[prefix] = Math.max(counters[prefix] || 0, max) + 1;
    return `${prefix}${String(counters[prefix]).padStart(4, '0')}`;
  };
}

export async function preview(db, { files = [], mappings = {}, options = {} }, user) {
  if (!files.length) throw Object.assign(new Error('Choose one or more billing workbooks.'), { status: 400 });
  const books = await readBooks(files);
  const gathered = gather(books, options);
  const { summary } = dryRun(db, gathered, mappings, user);
  const token = crypto.randomBytes(12).toString('hex');
  for (const [k, v] of pending) if (Date.now() - v.at > TTL) pending.delete(k);
  pending.set(token, { gathered, options, userId: user.id, at: Date.now(), fileNames: files.map((f) => f.name) });
  return { token, ...summary };
}

/** the same preview again with other "Did you mean" choices, without uploading the files again */
export function repreview(db, token, mappings, user) {
  const p = pending.get(token);
  if (!p) throw Object.assign(new Error('This preview has expired. Upload the workbooks again.'), { status: 400 });
  if (p.userId !== user.id) throw Object.assign(new Error('This preview belongs to another user.'), { status: 403 });
  return { token, ...dryRun(db, p.gathered, mappings, user).summary };
}

export function commit(db, token, mappings, user, { nextId }) {
  const p = pending.get(token);
  if (!p) throw Object.assign(new Error('This preview has expired or was already applied. Upload the workbooks again.'), { status: 400 });
  if (p.userId !== user.id) throw Object.assign(new Error('This preview belongs to another user.'), { status: 403 });
  pending.delete(token);
  const now = new Date().toISOString();
  const batch = { id: nextId('IMP'), kind: KIND, fileName: p.fileNames.join(' + '), rows: 0, at: now, by: user.name, byId: user.id, created: {}, updated: [], undone: false, summary: {} };
  const hooks = {
    nextId,
    created: (coll, id) => (batch.created[coll] ||= []).push(id),
    snapshot: (coll, rec) => { if (!batch.updated.some((u) => u.collection === coll && u.id === rec.id)) batch.updated.push({ collection: coll, id: rec.id, before: JSON.parse(JSON.stringify(rec)) }); },
  };
  const dec = decide(db, p.gathered, mappings || {});
  const log = applyPlan(db, p.gathered, dec.decisions, hooks, user, p.gathered.options || {});
  for (const id of batch.created.contractMonths || []) { const r = db.contractMonths.find((x) => x.id === id); if (r) r.batchId = batch.id; }
  batch.rows = dec.decisions.length;
  batch.summary = {
    contractsNew: log.contracts.created.length, contractsUpdated: log.contracts.updated.length, sitesNew: log.sites.created.length, sitesUpdated: log.sites.updated.length,
    customersUpdated: log.customers.updated.length, opManagersNew: log.opManagers.created.length, timelineNew: log.timeline.created, timelineUpdated: log.timeline.updated,
    contractsClosed: log.notInWorkbooks.filter((x) => x.closed).length, rateRowsChanged: log.rateChanges.length, updated: batch.updated.length,
  };
  db.importBatches ||= [];
  db.importBatches.unshift(batch);
  return batch;
}
