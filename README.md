# Uniforms Inventory v4.4.3

A web app to track uniform stock by item and size, take requests from sites with OP manager approval, issue delivery challans (DCs), run purchase orders with goods receipts (GRN), reorder before stock runs out, and follow spend against each contract's budget and the money held in stock. Works on desktop and phone browsers.

**v4.4.3** (schema 7 as before, no data change): Masters > Billing workbook takes both workbooks in one preview. Choosing or dropping files now adds them to the list instead of replacing the earlier one, so the Industrial and the Residential workbook can be picked together (hold Ctrl) or one after the other; several files can be dropped at once, each chosen file is listed with a remove button, and all of them go to the preview and the apply as one batch. See docs/CHANGELOG-v4.4.3.md.

**v4.4.2** (schema 7 as before, no data change): the launcher fix of 11 Dec 2026. `Start Uniforms.bat` in a source copy unzipped inside the app folder (such as `uniforms-inventory-v4.4.1-source`) now starts the real app from the main folder instead of trying to install a second, empty copy, and an install or build that fails says to move the folder to a short path (Windows refuses very long OneDrive paths). See docs/CHANGELOG-v4.4.2.md.

**v4.4.1** (schema 7 as before, no upgrade step): the billing workbook load follows the decisions of 6 Dec 2026. By default a contract missing from the latest month of its workbook gets headcount 0 from the month after (no carry forward), live contracts that are in neither workbook are closed (not deleted; undo opens them again), and the rate table gets the workbooks' Apr-May 2026 rate of Rs 225 (Rs 250 from June 2026, IAM West Rs 225), all in the one undoable import; each is a choice on Masters > Billing workbook. A sheet whose Month column still carries the previous month (Residential "Nov-26") is read by its name. The cleaned workbooks of 4 Dec 2026 are in data/source; the new preview (not applied) is docs/billing-workbook-load-report-2026-12.md (.xlsx). See docs/CHANGELOG-v4.4.1.md.

**v4.4.0** (schema 7, upgraded automatically with a backup first): budgets follow each contract's **approved headcount month by month** (Contracts > Timeline tab; Excel export and import; a month without data carries the last value forward) times the **rate table** in Settings > Budget rates (by Zone / Business unit / Segment / Region, effective from a month: TSS, Commercial, IAM and Rescom Rs 250, IAM West Rs 225 from April 2026; Flat Rs 250 kept as the legacy option; a contract may have its own rate). Months before April 2026 keep the old flat Rs 250 rule, so history does not change. New **Masters > Billing workbook** loads contracts, sites, OP managers, Segment / BU / Region and the monthly headcount from the Billing vs Payroll and Residential Billing workbooks (headers read by name, the sheet that reconciles with Consolidated, Did-you-mean matching, preview, one undoable import). Budgets and the Dashboard open on FY 2026-27; Rescom is in the filters. The real workbooks were run in preview only: docs/billing-workbook-load-report-2026-12.md (.xlsx). See docs/CHANGELOG-v4.4.0.md.

**v4.3.1**: the Segment / BU / Region suggestions can be reviewed in Excel (`docs/segment-bu-region-suggestions.xlsx`, built read-only by `node scripts/build-class-review.mjs`) and uploaded back through Masters > Customers (or Sites) > Import: Keep? = Yes uses the suggestion, Edit uses the Final columns; customers and sites are applied as one import that can be undone. See `docs/CHANGELOG-v4.3.1.md`.

**v4.3.0** (schema 6, upgraded automatically with a backup first): **Import employees** from Excel on the Employees page (Admin, HR Recruiter, Store Manager; preview with "did you mean" site matching, update or skip by Emp ID, one undoable batch); **Masters as tabs** (Customers, Sites, Contracts, OP managers, Vendors, Items) with a new **Contracts master** (customer, sites, OP manager, dates, approved PO headcount, rate per head default ₹250, PO number, status; budget = headcount × rate; Excel import); **Segment / Business unit / Region** on customers and sites (a site inherits unless it overrides; data-quality card and a one-time helper) with filters, chips and Reset on Reports, Dashboard, Budgets, Requests, Deliveries, Returns and the Stock register, and exports that follow them; **Budgets** filters (fiscal year, customer, site, contract, Over / Near / Within) kept in the address; **Users** access scope by sites, customers, Segment / BU / Region and OP manager with "12 sites" / "No sites assigned: sees nothing" chips, **Preview as this user** and a user-site mapping import; **Stock** status chips, cards and chips that toggle off, row selection with Raise PO / Add to reorder / Export selected, and list filters that no longer stick when a page is opened from the menu (Back brings them back). See docs/CHANGELOG-v4.3.0.md and docs/Roles-and-permissions.md. Before / after screenshots: docs/screenshots-v4.3.0.

**v4.2.0** was a usability release (no data change, schema 5 as before): every table keeps its header on screen while you scroll and never cuts size or status chips; every KPI card on every page explains itself on hover (definition, formula, period and filters, top 3) and opens the matching list when clicked; Requests explain the SLA (days left / overdue chips, legend, help panel, link to Settings > SLA targets); the Stock page has a grouped list and a colour-coded size grid; the Stock register has a full filter bar, opening / in / out / closing cards and group-by-document; dashboard charts use one budget colour scheme with legends and data labels; the sign-in page shows **Check role rights** (what each role can open, no sign-in, no data) and administrators can sign in to preview a role read-only. See docs/CHANGELOG-v4.2.0.md and docs/Roles-and-permissions.md. Before / after screenshots: docs/screenshots-v4.2.0.

**v4.1** added the **Store Manager** role and makes inventory visible only to roles with the new permission *stock.view* (Admin and Store Manager by default): Help Desk, Supervisors and HR see no stock, no reorder levels and no prices anywhere, enforced by the server. The sign-in role list is now an Admin preview only, sessions are stored as HMAC keys, and the stores' own workbook is loaded as real documents from 1 Apr 2026 with the opening stock derived from the physical count of 1 Dec 2026. See docs/CHANGELOG-v4.1.md, docs/Roles-and-permissions.md and docs/data-load-2026-12-report.md. Screenshots per role: docs/screenshots-v4.1.

**v4.0** (built on v3.0.2) added the roles Admin, Help Desk, Shift Incharge / Supervisor and HR Recruiter with a permission matrix and site scope, the full request life cycle (accept, dispatch, site acknowledgement with signed copy, SLA and ageing), a Rule 55 delivery challan with and without value, an add-item wizard with configurable categories and size sets, a Documents page and document trail, reminders with a daily digest, role home pages, global search and Excel export on every table. See docs/CHANGELOG-v4.0.md, docs/Roles-and-permissions.md, docs/DC-amount-note.md, docs/v4-review-notes.md and docs/v3.0.2-review.md. Screenshots per role: docs/screenshots-v4.

v3.0 added roles, the approval workflow, mails with PO and DC PDFs, the reorder (ROL) flow, the inventory budget, Excel data import with undo, and cloud hosting on Azure Static Web Apps (Free plan, USD 0 a month, in the company's existing Azure subscription) with the data in SharePoint. See `docs/CHANGELOG-v3.0.md` and `docs/v3-review-notes.md`. IT setup: `docs/IT_Note_Azure_SharePoint.md` (also as .docx).

## Two ways to run it

| | Local mode | Cloud mode |
|---|---|---|
| Start | `Start Uniforms.bat` on one Windows PC | https://<app address>, from anywhere |
| Sign-in | local username and password | Microsoft account through the Static Web Apps built-in Entra ID sign-in; only e-mails in Users and roles get in |
| Data | `data/db.json` on that PC | one JSON file in a SharePoint library |
| Mail | prepared in the Outbox; you send from Outlook (Open in Outlook or Copy) and click Mark as sent | sent at once from the shared mailbox through Microsoft Graph (Auto-send is the default; any type can be set to Draft first) |
| Daily 08:00 IST reorder check | timer in the running server | GitHub Actions schedule calls the job endpoint |

## Run it locally

You need **Node.js 20 or newer** (https://nodejs.org, the LTS installer).

**Windows:** double-click `Start Uniforms.bat`. **Mac / Linux:** `./start.sh`.

The first start installs and builds the app (1 to 2 minutes, needs internet once). It rebuilds by itself when the app version changes. A black window opens and stays open while the app runs (close it to stop the app); your browser opens http://localhost:3000 by itself as soon as the app is ready (a few seconds). If another program already uses port 3000, the app takes the next free port (3001, 3002, ...) and the window shows the address. If Uniforms Inventory is already running, double-clicking again just opens it in the browser.

Do not open `index.html` or `dist/index.html` directly: that only shows a note to use `Start Uniforms.bat`.

**From the source zip** (`uniforms-inventory-v4.4.3-source.zip`): this is for a new installation or for IT, not to run your app (the zip has none of your data). Unzip it to a folder with a short path, such as `C:\Uniforms`, outside OneDrive and outside the app folder (Windows refuses the long file paths of node_modules deep inside OneDrive, and the build then fails), then either double-click `Start Uniforms.bat` there, or open a terminal in that folder and run:

```
npm install
npm run build
npm start
```

and open http://localhost:3000 (to use another port: `set PORT=3001` before `npm start` in Command Prompt, `$env:PORT=3001` in PowerShell). `npm start` uses local mode (data in the `data` folder, local sign-in, Outbox mail) unless you set the environment variables in `.env.example`. On a new installation sign in with `admin` / `admin123`; the app asks you to choose a new password at once (at least 8 characters).

From a phone on the same Wi-Fi: open `http://<the PC's IPv4 address>:3000`.

## Roles (v4.1)

| Role | Sees | Can |
|---|---|---|
| Admin | all sites | everything: approvals, masters, budgets, users, roles and permissions, settings, imports, audit, reports |
| Store Manager | all sites | the stores: process requests, DCs, dispatch, returns, stock, stock count, reorder, PO and GRN, Outbox, stock reports. No users, settings, budgets or imports |
| Help Desk | all sites | accept and process requests, raise requests for sites, create and dispatch DCs, own mails. **No stock and no prices** (a shortage shows "Insufficient stock, Store Manager will review") |
| Shift Incharge / Supervisor | own sites | raise requests, follow status and documents, acknowledge DC receipt, raise returns, see the site's issues and employees. No stock, no values |
| HR Recruiter | own sites | add employees and new joiners, raise new-joiner requests, follow them, see issue history and entitlement. No stock, no money |

What each role may do is a permission matrix in **Roles & permissions** (changeable, custom roles possible). The server checks it on every API call (403 otherwise) and cuts every list to the user's sites; pages a role cannot use are hidden from its menu, routes, home cards and search. Users are linked to sites, customers, Segment / Business unit / Region (v4.3.0) or an OP manager on the **Users** page (Access scope); any user can be marked **Approver**. Admins can **View as** any role, or **Preview as this user** (v4.3.0), read-only. Only roles with **stock.view** (Admin, Store Manager) see inventory. v3 users are mapped automatically: Storekeeper -> Store Manager, Operations Manager -> Supervisor + Approver, Requester -> Supervisor. Details: `docs/Roles-and-permissions.md`.
## Main workflows

1. **Request and approval.** Approval is Optional by default and can be set to Mandatory in Settings, and each customer can override it (Inherit / Mandatory / Optional). Mandatory: the request is Pending OM Approval, the OP manager gets a mail and approves or rejects it in **Approvals** (a reason is required to reject); no DC can be issued until it is Approved. Optional: it goes straight to the stores. Statuses: Pending OM Approval, Approved, Rejected, Pending (with store), Partial, Fulfilled, Cancelled.
2. **Mails.** Six types: approval request to the OM, request to the stores, dispatch notice with the DC PDF to the requester and the OM (when a DC is dispatched), purchase order to the vendor with the PO PDF, approval result to the requester, and the daily items-at-reorder-level digest. Each type is "Auto-send" (the default for all six) or "Draft first" (waits in the **Outbox** to be checked, edited and sent). In local mode there is no mail provider, so auto-send mails also wait in the Outbox. **Email log** lists every mail with its status. Recipients come from the masters: OP manager e-mails (Customers > OP managers), requester e-mail on the request, storekeeper e-mails (Settings and Storekeeper users), vendor e-mails (Vendors).
3. **Reorder (ROL).** The Reorder page lists SKUs where available + on order is at or below the reorder level, grouped by the item's default vendor. Suggested quantity = reorder level + reorder qty - available - on order, rounded up to 5, never below 0 (the same function on the Stock page, the dashboard and the mail). SKUs already on an open PO are not raised again. One draft PO per vendor, editable, then mailed to the vendor; the PO becomes Ordered when the mail is sent or marked sent. Each PO shows 5 steps: ROL triggered, Mailed to vendor, Receipt, GRN, Stock updated. Partial GRNs add only what was received.
4. **PDFs.** Server-side PO and DC PDFs with the company header, address, GSTIN, logo, PO terms, DC declaration and signature labels from Settings. The layout is in one module (`server/pdf.js`).
5. **Data import.** Blank Excel templates for customers/sites/contracts, vendors, users, opening or physical stock, receipts and issues. Upload, see a preview with every problem by row number and suggestions for names not found, then import as one batch that can be undone. Opening stock posts as an adjustment dated the stock date. **Go-live reset** archives the test transactions to a backup and starts clean on the cutover date.

## Dashboard

Ten KPI cards with hover breakdowns and click-through tables: inventory budget, items reached ROL, approvals and requests, on-hand stock, PO and receipts, issues, budget utilised, over-budget sites, alerts and returns, logistics. Plus monthly spend vs budget, sites budget vs actual, category spend vs budget, recent issues, stock by category and reorder alerts. An OP manager sees only their own sites.

**Inventory budget.** Cap = the manual cap if set, else target cover months (default 2) x average monthly issue value (last 3 complete months, or 6 when there is that much history; the current month's run rate before the first complete month). Utilisation = stock value / cap: Within up to 85%, Near 85 to 100%, Over above 100%. The drill-down shows the category table, the top 15 SKUs by excess value and reasons: SKUs above 2x reorder level, SKUs with no issue in 90 days, receipts in the last 30 days vs issues, open PO value still to arrive, and the change in issue rate vs the previous period. Admins edit the target, the cap and a note there or in Settings.

## How stock is calculated

| Document | Effect on stock |
|---|---|
| Purchase order (Draft, Ordered) | None (ordered quantity shows as "On order") |
| Goods receipt (GRN) against a PO | Adds the received quantity on the GRN date |
| Delivery, status Pending | Reserves (reduces Available, not On hand) |
| Delivery, status Dispatched or Delivered | Reduces |
| Return, condition Reusable | Adds |
| Return, condition Damaged | Recorded only |
| Adjustment / Stock count / opening stock import | Adds or removes the difference |
| Any document Cancelled | None |

Issuing more than is available is blocked (unless switched off in Settings). All dates are India time (Asia/Calcutta) through one helper, whatever the server's time zone. Ids and document numbers come from server counters and are never reused.

## Data and backups

- Upgrading from v3 is automatic (schema 3 to 4): roles mapped, settings for DC, SLA, reminders, categories, size sets and entitlements added, items get UOM / HSN / GST. Nothing is removed and stock does not change; an untouched copy is kept as `backups/db-before-schema4-<date>.json`. DCs made before the upgrade are not asked for a site acknowledgement. Uploaded files (signed DCs, photos) are kept in `data/documents` (local) or the library's Documents folder (SharePoint).

- Local: `data/db.json`, a copy every day in `data/backups/` (last 30 kept), a copy before every data upgrade (`db-before-schema3-<date>.json`), before "Delete all transactions" and before the go-live reset. PDF copies in `data/documents/`.
- Cloud: the same files in the SharePoint library (Data, Backups, Documents). Writes use the file's ETag (If-Match), so a newer copy is never overwritten; a conflict reloads the newer copy, keeps ours in Backups and shows a banner to admins.
- Upgrading from v2.0 is automatic (schema 2 to 3). Every transaction, id and number is kept. The v2.0 app and data are kept in `_backup_v2.0` and `data/db-before-v3.json`.

## For developers

- Frontend: React 18, Mantine 8, Vite (`src/`). Server: Node.js + Express (`server/`).
- `server/app.js` the API (used by the local server `server/index.js` and by the Azure Functions in `api/` through `server/functions-adapter.js`). `server/auth.js` sign-in and roles, `server/store.js` + `server/drivers/` file and SharePoint storage, `server/graph.js` Microsoft Graph, `server/mail.js` mail engine, `server/pdf.js` PDFs, `server/rol.js` reorder, `server/invbudget.js` inventory budget, `server/dataimport.js` Excel import, `server/dates.js` the IST date helper, `server/migrate.js` schema upgrades.
- `npm run dev` (API on :3000, Vite on :5173), `npm run build`, `npm start`, `npx tsc --noEmit`.
- Tests: `npm test` runs `test:unit` (IST dates, ROL formula, import dates), `test:migration` (v1 and v2 data upgraded with the old code from the backup folders; skipped when they are missing), `test:api` (starts a server on a copy of the data: roles and 403s, approvals, mails, dispatch, ROL to PO to GRN, inventory budget against a hand calculation, import and undo, concurrent creates, go-live) and `test:sharepoint` (against a local mock of Microsoft Graph: ETag conflict, restart reload, Graph mail with attachment, the Functions adapter with retry). Since v4.2.0, `test:api` also checks the role rights matrix, register opening / closing balances and filters. Browser check: `node scripts/ui-check-v42.mjs after` (Playwright with the installed Microsoft Edge, on a copy of the data, port 3102) asserts every KPI card has a tooltip and a click-through, no size or status chip is cut, table headers stay on screen, non-stock roles see no stock words, the sign-in role rights and preview work, and nothing scrolls sideways on a phone; it writes screenshots and after-check.json to docs/screenshots-v4.2.0. Since v4.3.0, `test:api` also runs `scripts/api-test-v43.mjs` (contracts master and budgets, Segment / BU / Region inheritance and filters, HR employee import with fuzzy site match, skip / update and undo, contracts import, user access scope and preview-as-user read-only, stock hiding), and `node scripts/ui-check-v43.mjs after` (port 3103) checks the six v4.3.0 items in the browser and writes docs/screenshots-v4.3.0; `before` runs the v4.2.0 copy in `_backup_v4.2.0` for the before shots.
- `index.md` at the app root is the whole app in one Markdown document (`index.html` and every source file in code blocks). It must be regenerated for every version: `npm run docs:index` (it also runs before every `npm run build`).
- Deploy: `.github/workflows/azure-static-web-apps.yml` (push to main: test, build, check the Free plan config and 250 MB size, deploy) and `.github/workflows/daily-rol-check.yml` (08:00 IST job). Settings: `.env.example`.
