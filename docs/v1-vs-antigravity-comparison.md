# v1.0 vs Antigravity, and what went into v2.0

Antigravity is a static browser app (data in `Antigravity/js/data-seed.js`, kept in the browser). v1.0 is our React + Node app with a server-side data file. v2.0 is v1.0's foundation with Antigravity's business model and views added. The Antigravity folder was only read, never changed.

## Feature table

| Area | v1.0 | Antigravity | v2.0 |
|---|---|---|---|
| Sign in | Local admin accounts, hashed passwords, sessions | Role picker, no real login | v1.0 (roles in Phase 2) |
| Data storage | Server JSON file, atomic writes, daily backups, audit log | Browser storage | v1.0, plus pre-upgrade backup |
| Stock maths | Derived from transactions, blocks over-issue | Computed in the browser | v1.0 engine, now per goods receipt |
| Items & rates | 118 SKUs, v1 prices | 119 SKUs, formula rate catalogue | Our SKU ids with Antigravity formula rates, 125 SKUs |
| Customers | None | 134 customers | Customers page (135) |
| Sites | 125 names, site manager | 156 sites with site code, customer, OP manager, aliases | Merged: 76 matched, 80 added |
| Contracts & budgets | None | 221 contracts, approved PO HC × 250 | Contracts on sites, editable HC recalculates budget |
| OP managers | None | 22 | OP managers master, auto-filled on documents |
| Requests | Requester fields on the delivery | Requests module | Requests with derived Pending / Partial / Fulfilled / Cancelled, Issue DC |
| Deliveries (DC) | Pending / Dispatched / Delivered, employee per line, stock check | DCs with hierarchy, porter, courier | v1.0 + hierarchy, contract and OP manager stored |
| Purchases | Ordered / Received | POs and GRNs | Draft / Ordered / Partial / Received / Cancelled, partial GRNs |
| Printing | Basic print of any document | Printable PO and DC | PO and DC with company header, rates, totals, three signatures |
| Stock register | Per-SKU history drawer | Stock register page | Full register with running balance, filters, export |
| Budgets & billing | None | Budget report by group | Budgets & billing page with drill-down, export, print |
| Dashboard | 4 KPIs, 6-month chart, top sites | Period bar, KPI cards with tooltips, budget charts | Antigravity layout on v1 data, with drill-downs |
| Item entry | Size row per product | Size matrix | Category-tabbed size matrix with stock per size |
| Excel export | Real .xlsx (exceljs) | CSV / screen | Real .xlsx everywhere |
| Employees | Employees and history | None | v1.0 |
| Stock count | Count screen posts one adjustment | Adjustments | v1.0 |
| Dark mode, mobile | Yes | Partly | Yes |
| Sample data | Loader and one-click removal | Seed only | v1.0 loader, now with requests and partial GRNs |

## Taken from v1.0

Local login and sessions, server-side data file with atomic saves, daily backups and audit log, the stock engine and its over-issue block, employees and employee history, real Excel exports, stock count, sample data loader, dark mode, size-grid stock view, React/Mantine UI.

## Taken from Antigravity

Customer / site / contract / OP manager master and site aliases, approved PO headcount × 250 budget rule, formula rate catalogue, requests with partial fulfilment, PO statuses and GRNs, printable PO and DC, stock register, budgets & billing grouping and columns (including monthly amortised = actual ÷ 12 and the Over / Near ≥ 85% / Within rule), dashboard period & scope bar, KPI set, charts and category budget split, and the June 2026 onward transaction history (optional import).

## Antigravity bugs fixed in v2.0

| Bug in Antigravity | Fix in v2.0 |
|---|---|
| Charts skipped months with no spend, so trends and period budgets were misleading | Every calendar month from..to is generated (`server/dates.js monthRange`) and month span counts zero-spend months |
| Dates taken from `toISOString()` (UTC), so anything entered before 05:30 IST got the previous day | Server and screens use local (IST) calendar dates; document numbers are built from the date string, not a UTC timestamp |
| Document numbers built as `list.length + 1` (PO, GRN, REQ, DC, RET, ADJ), so a delete makes the next number repeat an existing one; DC numbers had the year fixed at 2026 | Numbers come from stored counters per type and month (e.g. `DEL-2611-0052`, `GRN-2611-0003`) that never go back, even after deletes, resets or removing imported data |
| Recent issues not sorted by date | Recent issues sorted by date, newest first (then by creation time) |

## Not carried over

- Antigravity's role picker (not secure); proper roles come with Microsoft 365 sign-in in Phase 2.
- The SharePoint/Azure setup files (Phase 2).
- One Antigravity DC (DC-2026-0003, ₹4,000, "Safare" shoes) has no catalogue items and is skipped by the import.
