// HTTP hardening shared by the local server and the Azure Functions adapter:
//   - security headers (no framing, no MIME sniffing, a strict content security policy for the app)
//   - Idempotency-Key: a POST repeated with the same key (double click, retry after a network drop) returns the first
//     answer instead of creating a second document
//   - amount redaction: users without "amounts.view" never receive rates, values or budgets, on any route
//   - JSON body validation helpers
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-src 'self' blob:",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

export function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', CSP);
  if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
  next();
}

// ---------- idempotency ----------
const seen = new Map(); // `${userId}:${key}` -> { at, status, body }
const TTL = 10 * 60e3;
export function idempotency(req, res, next) {
  const key = req.headers['idempotency-key'];
  if (req.method !== 'POST' || !key || !req.user) return next();
  const k = `${req.user.id}:${String(key).slice(0, 80)}:${req.path}`;
  const hit = seen.get(k);
  if (hit && hit.at + TTL > Date.now()) {
    res.setHeader('Idempotent-Replay', 'true');
    return res.status(hit.status).json(hit.body);
  }
  const json = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode < 500) seen.set(k, { at: Date.now(), status: res.statusCode, body });
    if (seen.size > 2000) for (const [kk, v] of seen) if (v.at + TTL < Date.now()) seen.delete(kk);
    return json(body);
  };
  next();
}

// ---------- amount redaction ----------
// every money field the API returns; numbers that are quantities never use these names
export const MONEY_KEYS = new Set([
  'unitPrice', 'price', 'rate', 'totalAmount', 'receivedAmount', 'amount', 'value', 'estCost', 'stockValue', 'issuedAmount', 'returnedAmount',
  'netAmount', 'purchasedAmount', 'monthlyBudget', 'periodBudget', 'actual', 'budget', 'cap', 'manualCap', 'porterCost', 'porter', 'grandTotal',
  'monthlyAmortised', 'avgMonthlyIssue', 'avgDailyIssue', 'prevAvgMonthlyIssue', 'budgetPerHead', 'excessValue', 'categorySplit', 'inventoryBudget', 'openingValue', 'closingValue',
]);
export function redactAmounts(req, res, next) {
  if (!req.user || req.can('amounts.view')) return next();
  const json = res.json.bind(res);
  res.json = (body) => json(JSON.parse(JSON.stringify(body, (k, v) => (MONEY_KEYS.has(k) ? undefined : v))));
  next();
}

// ---------- stock redaction (v4.1) ----------
// Inventory is visible only with "stock.view" (Admin and Store Manager by default). Without it every answer, on any
// route, loses these fields, wherever they sit in the JSON: on-hand, available, on-order, committed (reserved by
// pending DCs), reorder levels and quantities, suggested orders, stock value, low / out lists and stock ledgers.
// A shortage error (code INSUFFICIENT_STOCK) is reduced to one sentence with no numbers.
export const STOCK_KEYS = new Set([
  'onHand', 'available', 'committed', 'onOrder', 'reserved', 'pendingReserved', 'reorderLevel', 'reorderQty', 'reorderLocked',
  'suggestedQty', 'suggestedOrder', 'atRol', 'stockValue', 'stockStatus', 'stockByCategory', 'lowStock', 'lowList',
  'inventoryBudget', 'qtyIn', 'qtyOut', 'openingStock',
]);
// ("balance" is not listed: it is also an employee's entitlement balance and a budget balance. The stock register
// and item ledger, which carry the running stock balance, need stock.view on their routes.)
export const STOCK_SHORT_MESSAGE = 'Insufficient stock, Store Manager will review';
export function scrubStock(body) {
  return JSON.parse(JSON.stringify(body, (k, v) => (STOCK_KEYS.has(k) ? undefined : v)));
}
export function redactStock(req, res, next) {
  if (!req.user || req.can('stock.view')) return next();
  const json = res.json.bind(res);
  res.json = (body) => {
    if (body && typeof body === 'object' && body.code === 'INSUFFICIENT_STOCK') return json({ error: STOCK_SHORT_MESSAGE, code: 'INSUFFICIENT_STOCK' });
    return json(scrubStock(body));
  };
  next();
}

// ---------- validation helpers ----------
export const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(new Date(`${s}T00:00:00Z`).getTime());
export const isEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s || ''));
export const str = (v, max = 500) => String(v ?? '').trim().slice(0, max);
export const intOr = (v, d = 0) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : d);
