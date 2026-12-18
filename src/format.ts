import dayjs from 'dayjs';
import type { Item } from './types';

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const num = new Intl.NumberFormat('en-IN');

export const money = (v: number | null | undefined) => inr.format(Number(v) || 0);
export const qty = (v: number | null | undefined) => num.format(Number(v) || 0);
export const compactMoney = (v: number) => {
  const n = Number(v) || 0;
  if (Math.abs(n) >= 1e7) return `₹${(n / 1e7).toFixed(2)} Cr`;
  if (Math.abs(n) >= 1e5) return `₹${(n / 1e5).toFixed(2)} L`;
  if (Math.abs(n) >= 1e4) return `₹${(n / 1e3).toFixed(1)} K`;
  return money(n);
};
export const pct = (v: number | null | undefined, digits = 0) => (v === null || v === undefined || Number.isNaN(v) ? '–' : `${Number(v).toFixed(digits)}%`);
// Dates. The one rule: every calendar date is an India (Asia/Calcutta) date, whatever the browser's time zone.
// Plain YYYY-MM-DD strings are calendar dates (dayjs parses them locally, no UTC shift).
// Timestamps (ISO with time) are shown in IST.
const IST = 'Asia/Calcutta';
const istYmd = new Intl.DateTimeFormat('en-CA', { timeZone: IST, year: 'numeric', month: '2-digit', day: '2-digit' });
const istStamp = new Intl.DateTimeFormat('en-GB', { timeZone: IST, day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });
export const date = (d?: string | null) => (d ? dayjs(d.length > 10 ? istYmd.format(new Date(d)) : d).format('DD MMM YYYY') : '');
export const dateTime = (d?: string | null) => (d ? istStamp.format(new Date(d)).replace(/ (am|pm)$/i, (m) => m.toUpperCase()) : '');
export const today = () => istYmd.format(new Date());
export const thisMonth = () => today().slice(0, 7);
export const monthLabel = (ym: string) => dayjs(`${ym}-01`).format('MMM YYYY');
export const monthShort = (ym: string) => dayjs(`${ym}-01`).format('MMM YY');
export const ymd = (v: any) => (v ? dayjs(v).format('YYYY-MM-DD') : '');
export const ym = (v: any) => (v ? dayjs(v).format('YYYY-MM') : '');
export const monthStart = (m: string) => `${m}-01`;
export const monthEndDate = (m: string) => dayjs(`${m}-01`).endOf('month').format('YYYY-MM-DD');
export const itemName = (i?: Partial<Item> | null) => (i ? `${i.name}${i.variant ? ` (${i.variant})` : ''}` : '');
export const productKey = (i: Partial<Item>) => `${i.name}|${i.variant || ''}`;

// natural size order: numbers ascending, then S M L XL XXL/2XL 3XL ...
// v4.2.0: case-insensitive, XXL = 2XL, XXXL = 3XL, numbers with a suffix ("7 UK") sort with the numbers
const ALPHA: Record<string, number> = { XXS: 0, XS: 1, S: 2, M: 3, L: 4, XL: 5, XXL: 6, '2XL': 6, XXXL: 7, '3XL': 7, '4XL': 8, '5XL': 9, '6XL': 10, FREE: 50, 'FREE SIZE': 50, STD: 50, STANDARD: 50 };
export function sizeRank(s: string) {
  const t = String(s ?? '').trim().toUpperCase();
  if (!t) return 9999;
  const n = Number(t);
  if (!Number.isNaN(n)) return n;
  const p = parseFloat(t);
  if (!Number.isNaN(p) && /^\d/.test(t)) return p + 0.5;
  return 1000 + (t in ALPHA ? ALPHA[t] : 99);
}
export const bySize = (a: { size: string }, b: { size: string }) => sizeRank(a.size) - sizeRank(b.size);
