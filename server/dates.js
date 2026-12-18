// The one date helper. Every calendar date in the app is an Asia/Calcutta (IST) date,
// whatever time zone the host runs in (Azure App Service runs in UTC).
// toISOString() gives the UTC date, which is the previous day before 05:30 IST, so it is never used for dates.
export const TZ = 'Asia/Calcutta';
const pad = (n) => String(n).padStart(2, '0');

const partsFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

/** { y, m, d, hh, mm, ss } of an instant, in IST */
export function istParts(d = new Date()) {
  const p = Object.fromEntries(partsFmt.formatToParts(d instanceof Date ? d : new Date(d)).filter((x) => x.type !== 'literal').map((x) => [x.type, Number(x.value)]));
  return { y: p.year, m: p.month, d: p.day, hh: p.hour, mm: p.minute, ss: p.second };
}

/** 'YYYY-MM-DD' in IST */
export function localDate(d = new Date()) {
  const p = istParts(d);
  return `${p.y}-${pad(p.m)}-${pad(p.d)}`;
}
export const localMonth = (d = new Date()) => localDate(d).slice(0, 7);

/** 'DD Mon YYYY, HH:MM' in IST, for mails and PDFs */
export function istDateTime(d = new Date()) {
  const p = istParts(d);
  return `${fmtDate(`${p.y}-${pad(p.m)}-${pad(p.d)}`)}, ${pad(p.hh)}:${pad(p.mm)} IST`;
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** 'YYYY-MM-DD' -> '30 Nov 2026' (pure string work, no time zone involved) */
export function fmtDate(s) {
  if (!s || !/^\d{4}-\d{2}-\d{2}/.test(s)) return s || '';
  return `${s.slice(8, 10)} ${MON[Number(s.slice(5, 7)) - 1]} ${s.slice(0, 4)}`;
}

/** IST date n days before (negative) or after a 'YYYY-MM-DD' date */
export function addDays(ymd, n) {
  const [y, m, d] = ymd.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}
export const daysAgo = (n, from = localDate()) => addDays(from, -n);

/** whole days from a to b ('YYYY-MM-DD') */
export function daysBetween(a, b) {
  const t = (s) => Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
  return Math.round((t(b) - t(a)) / 864e5);
}

// 'YYYY-MM' + n months
export function addMonths(ym, n) {
  const [y, m] = ym.split('-').map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}`;
}

// every calendar month from..to inclusive, so months with zero spend still appear
export function monthRange(from, to) {
  const out = [];
  if (!from || !to || from > to) return out;
  for (let m = from; m <= to && out.length < 240; m = addMonths(m, 1)) out.push(m);
  return out;
}

export function monthEnd(ym) {
  const [y, m] = ym.split('-').map(Number);
  return `${ym}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;
}

export function monthLabel(ym) {
  const [y, m] = ym.split('-').map(Number);
  return `${MON[m - 1]} ${String(y).slice(2)}`;
}
