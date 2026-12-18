# Uniforms Inventory v2.0 (26 Nov 2026)

v2.0 keeps everything in v1.0 and adds the master data, budgets and dashboard ideas from the Antigravity prototype. A full copy of v1.0 is in `_backup_v1.0/` and the pre-upgrade data is in `data/db-before-v2.json`.

## Data upgrade (schema 1 to 2)

Runs automatically on first start and upgrades `data/db.json` in place. A copy of the file is kept first (`data/backups/db-before-schema2-<date>.json`).

- **Items:** Antigravity formula rates applied as unit prices on our SKU ids (e.g. Shirt Full Sleeve 336, Chudithar 993, Safety Shoe DD 896). 7 missing SKUs added (Coat Maroon sizes 34 to 46). Coat Grey with Pink uses the Coat Grey/Maroon rate. Prices on existing transaction lines are not changed.
- **Customers:** 135 added (134 from Antigravity + Head Office).
- **OP managers:** 22 added.
- **Sites:** the 156 Antigravity sites (site code, customer, OP manager, aliases, contracts with code, name, OP manager, approved PO headcount, monthly budget, budget source) merged into our sites. 76 v1 sites were matched by name, alias or customer name and keep their id, name and site manager (the Antigravity name is added as an alias). 80 new sites added. 49 v1 sites with no match and no transactions were set **inactive** (not deleted; "Show inactive" on Sites shows them and they can be reactivated). v1 sites that are used by any transaction always stay active.
- **Vendors:** Unique Apparels added.
- **Transactions:** every movement, id and document number kept. Received v1 purchases get a goods receipt (GRN) so stock is unchanged. Deliveries and returns get the customer and OP manager of their site, and the contract when the site has only one.
- Tested: a v1 database with 114 transactions built with the v1 code, upgraded, then compared. All movements identical and on hand / committed / on order identical for all 118 v1 SKUs (`npm run test:migration`).

## New

- **Customers** page (customers and OP managers), **Sites** page with customer, OP manager and an editable contracts table. Contract budget = approved PO HC × ₹250 (editing the headcount recalculates it); without a headcount, a baseline budget is typed.
- **Cascading Customer > Site > Contract** on requests, deliveries and returns. OP manager is filled from the contract (or site) and can be changed. Contract code and OP manager are stored on every document.
- **Requests:** date, hierarchy, requester, role, channel (Mail, WhatsApp, Direct, Phone), items via size matrix with stock shown. Status Pending / Partial / Fulfilled / Cancelled is derived from the DCs linked to the request, so cancelling a DC puts its quantity back to pending. "Issue DC" opens a DC pre-filled with the pending quantities. Cancel and reopen. Excel export.
- **Purchase orders:** statuses Draft / Ordered / Partial / Received / Cancelled, expected delivery date (overdue shown in red). "Receive (GRN)" records partial receipts with our own GRN numbers; only received quantities add stock, the rest shows as on order. Over-receipt is blocked. A GRN can be removed if that would not make stock negative.
- **Printable delivery challan and purchase order:** company header (name, address, GSTIN from Settings), document details, line table with SKU, size, quantity, rate and amount, totals (and porter / grand total on DCs), three signature lines.
- **Stock register:** chronological ledger of every stock line (opening, adjustment, receipt +, issue −, return, damaged return logged at 0), running balance per SKU, filters (type, category, dates, search), sortable, paginated, Excel export.
- **Budgets & billing:** month picker or from/to months, period = every calendar month in the range. Group by contract, site, customer or OP manager. Columns: DCs, units, monthly budget, period budget, actual, % used, status (Over > 100%, Near ≥ 85%, Within), monthly amortised (actual ÷ 12), porter, grand total, with totals row. Health filter, row click lists the DCs and links to Deliveries with the same filters. Excel export (with a DCs sheet) and print.
- **Dashboard v2:** period & scope bar (month, from, to, OP manager, reset). 7 KPI cards (on-hand stock, PO & receipts, issues/DCs, budget utilised %, over-budget sites, alerts & returns, logistics) with coloured icon tile, accent strip, hover lift, hover breakdown and click-through table with a button to the related page carrying the filters. Charts: monthly spend vs budget (grey budget bars, actual bars blue or red when over, spend line incl. logistics, dashed linear trend, every month shown, click a month for its DCs); sites budget vs actual coloured by health with sort options (click a site for its DCs); spend by category vs category budget (split by procurement value mix by default, editable %); recent issues sorted by date; stock by category donut; reorder alerts.
- **Item entry:** category-tabbed size matrix with live total quantity and amount and available stock per size. Over-issue is still blocked.
- **Tables:** sortable, with row click drill-down (reports now open the matching deliveries, purchases or register lines). Navigation badges for open requests and open POs.
- **Antigravity history import** (Settings): issues, POs with GRNs and returns from June 2026 onward become real transactions with `source: antigravity`, our own document numbers (the Antigravity number is kept as a reference), duplicates skipped on re-run, removable in one click. Not imported by default.
- Settings: company header, budget per head, version and data schema shown.

## Changed

- Movement lists filter by OP manager, contract and customer and accept filters from the URL (used by all drill-downs).
- "Delete all transactions" also deletes requests and no longer resets document counters, so numbers are never reused.
- Server dates (today, backups, document numbers) use local time (IST), not UTC.

## Not done in v2.0 (Phase 2)

- Roles / OP-manager-scoped login, Microsoft 365 (Entra ID) sign-in, SharePoint storage.
