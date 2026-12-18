// Unit checks for the pure helpers: IST dates, the one ROL formula, import date parsing, budget health.
//   node scripts/unit-test.mjs   (run it with TZ=UTC as well: the results must not change)
import { localDate, localMonth, istParts, istDateTime, addDays, daysAgo, monthEnd, fmtDate, daysBetween, addMonths, monthRange } from '../server/dates.js';
import { suggestedQty, atReorderLevel } from '../server/stock.js';
import { parseDate } from '../server/dataimport.js';
import { budgetHealth } from '../server/invbudget.js';

let fail = 0;
const eq = (a, b, msg) => {
  const ok = JSON.stringify(a) === JSON.stringify(b);
  console.log(ok ? '  PASS' : '  FAIL', msg, ok ? '' : `(got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);
  if (!ok) fail++;
};

console.log(`IST date helper (process TZ: ${Intl.DateTimeFormat().resolvedOptions().timeZone})`);
eq(localDate(new Date('2026-11-29T18:29:59Z')), '2026-11-29', '23:59:59 IST on 29 Nov is still 29 Nov');
eq(localDate(new Date('2026-11-29T18:30:00Z')), '2026-11-30', '00:00 IST on 30 Nov (18:30 UTC the day before) is 30 Nov');
eq(localDate(new Date('2026-11-30T02:30:00Z')), '2026-11-30', '08:00 IST cutover morning is 30 Nov');
eq(localDate(new Date('2026-12-31T19:00:00Z')), '2027-01-01', 'New Year in IST before UTC');
eq(localMonth(new Date('2026-11-30T20:00:00Z')), '2026-12', 'month rolls over in IST');
eq(istParts(new Date('2026-11-30T02:30:00Z')).hh, 8, 'hour in IST (for the 08:00 job)');
eq(istDateTime(new Date('2026-11-30T02:30:00Z')), '30 Nov 2026, 08:00 IST', 'date-time text for mails and PDFs');
eq(addDays('2026-11-30', 1), '2026-12-01', 'addDays across a month');
eq(daysAgo(30, '2026-11-30'), '2026-10-31', 'daysAgo');
eq(addDays('2028-02-28', 1), '2028-02-29', 'leap day');
eq(monthEnd('2026-02'), '2026-02-28', 'month end');
eq(fmtDate('2026-11-30'), '30 Nov 2026', 'display date');
eq(daysBetween('2026-11-01', '2026-11-30'), 29, 'days between');
eq(addMonths('2026-11', 3), '2027-02', 'add months');
eq(monthRange('2026-10', '2027-01'), ['2026-10', '2026-11', '2026-12', '2027-01'], 'month range');

console.log('ROL formula (one function used everywhere)');
const it = { reorderLevel: 7, reorderQty: 11 };
eq(suggestedQty(it, 3, 0), 15, '7 + 11 - 3 - 0 = 15 -> 15');
eq(suggestedQty(it, 2, 0), 20, '7 + 11 - 2 = 16 -> rounded up to 20');
eq(suggestedQty(it, 0, 5), 15, 'on order counts: 7 + 11 - 0 - 5 = 13 -> 15');
eq(suggestedQty(it, 20, 0), 0, 'never below 0');
eq(suggestedQty({ reorderLevel: 5, reorderQty: 10 }, -4, 0), 20, 'negative available (over-issued) still rounds: 19 -> 20');
eq(atReorderLevel(it, 4, 3), true, 'available 4 + on order 3 = 7 <= 7 reaches ROL');
eq(atReorderLevel(it, 5, 3), false, '8 > 7 does not');

console.log('Import date parsing');
eq(parseDate('2026-11-30'), '2026-11-30', 'ISO');
eq(parseDate('30-11-2026'), '2026-11-30', 'DD-MM-YYYY');
eq(parseDate('30/11/2026'), '2026-11-30', 'DD/MM/YYYY');
eq(parseDate('30 Nov 2026'), '2026-11-30', 'DD Mon YYYY');
eq(parseDate(new Date(Date.UTC(2026, 10, 30))), '2026-11-30', 'Excel date cell');
eq(parseDate(46356), '2026-11-30', 'Excel serial number');
eq(parseDate('31-02-2026'), null, 'impossible date refused');
eq(parseDate('tomorrow'), null, 'text refused');

console.log('Budget health');
eq([budgetHealth(85), budgetHealth(85.1), budgetHealth(100), budgetHealth(100.1), budgetHealth(null)], ['Within Budget', 'Within Budget', 'Within Budget', 'Out of Budget', 'No baseline'], 'binary status at 100% (v3.0.2)');

await (await import('./unit-test-v44.mjs')).run({ eq });

console.log(`\n${fail ? fail + ' failed' : 'all passed'}`);
process.exit(fail ? 1 : 0);
