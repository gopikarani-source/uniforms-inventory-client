# Changelog: v3.0.1 (27 Nov 2026)

Decisions from the v3.0 review, applied. The v3.0.0 app and data were copied to `_backup_v3.0` first.

- **Hosting: Azure Static Web Apps FREE plan** (USD 0 a month) in the company's existing Azure subscription, instead of Standard. Sign-in uses the preconfigured Microsoft Entra ID provider (`/.auth/login/aad`); the custom tenant-locked identity provider was removed from `staticwebapp.config.json`, and `AAD_CLIENT_ID`, `AAD_CLIENT_SECRET` and the `AZURE_TENANT_ID` GitHub secret are no longer used for sign-in. Outsiders are kept out by the server: the e-mail in `x-ms-client-principal` must be an active user in Users and roles, otherwise Access denied. Locking sign-in to the company tenant at the Microsoft sign-in page needs the Standard plan (documented in the IT note as a later option).
- The deploy workflow now checks the Free plan fits: no custom identity provider in the config, dist + api under 250 MB.
- **Mail: all 6 mail types are Auto-send by default** (new databases and, once, the current one). Draft first stays available per type in Settings > Mail. A type with no setting is treated as Auto-send. In local mode (no mail provider) auto-send mails still wait in the Outbox.
- **Default admin users**: admin.che@upsfm.com and yoganandan.p@upsfm.com are added once as Admin to Users and roles (new and existing databases, including one uploaded to SharePoint), and are the default `BOOTSTRAP_ADMIN_EMAILS`. An admin who later removes or changes them is not overridden.
- **OP manager approval stays Optional by default**; Mandatory is available globally (Settings) and per customer (Customers). Unchanged, confirmed.
- Fixed: `Start Uniforms.bat` had Unix line endings in v3.0.0, which Windows cmd can misread; it now has Windows (CRLF) line endings.
- Added `index.md`: the whole app (index.html and all source) in one Markdown document, built by `npm run docs:index` and before every build. It must be regenerated for every version (see `docs/CHANGELOG-TEMPLATE.md`).

# Changelog: v3.0.0 (26 Nov 2026)

Upgrade from v2.0 is automatic (data schema 2 to 3, nothing removed). Before upgrading, v2.0 was copied to `_backup_v2.0` and its data to `data/db-before-v3.json`; on first start the app also keeps `data/backups/db-before-schema3-<date>.json`.

## Added

### Roles and sign-in
- Four roles, checked by the server on every API route: Admin, Operations Manager (own OP manager scope), Storekeeper, Requester.
- Users and roles page: name, e-mail, role, OP manager link; enable / disable with confirmation.
- Cloud sign-in with the company Microsoft account through Azure Static Web Apps (AUTH_MODE=swa). A signed-in person who is not in the Users list sees an Access denied page. BOOTSTRAP_ADMIN_EMAILS lets the first admin in.
- Local sign-in unchanged for local mode.

### Approval workflow
- Global default Mandatory or Optional (Settings), per-customer override Inherit / Mandatory / Optional (Customers).
- Request statuses Pending OM Approval, Approved, Rejected, Pending (with store), Partial, Fulfilled, Cancelled.
- Approvals inbox for OP managers with a sidebar badge. Approve with an optional remark, reject only with a reason, cancel with an optional reason; every one asks for confirmation. Remarks typed in the inbox are kept while you filter.
- A DC cannot be issued against a request that is waiting for approval or was rejected. A request raised by its own OP manager is approved at once. An approved request whose lines change goes back for approval.

### Mail
- Mail engine with 6 types: approval request to the OM, request to the stores, dispatch notice with the DC PDF to the requester and the OM, PO to the vendor with the PO PDF, approval result to the requester, daily digest of items at reorder level.
- Per type: Draft first or Auto-send (v3.0.1: Auto-send is the default).
- Outbox: edit To, Cc, Subject and message; Send (Microsoft Graph), Open in Outlook (mailto), Copy, Mark as sent, Discard. Email log with status, time, recipients, method and a link to the document.
- Providers: outbox only (default, no sending) and Graph (shared mailbox, PDF attachments, retry on throttling, Failed status with the error).

### Documents
- Server-side PDFs for the purchase order and the delivery challan: company header, address, GSTIN, phone, e-mail, logo upload, PO terms, DC declaration, editable signature labels (Settings). Layout in one module, `server/pdf.js`.
- PDF copies of sent POs and dispatched DCs are kept in Documents (SharePoint) or `data/documents` (local).

### Reorder (ROL)
- Reorder page grouped by default vendor; default vendor on Items, with bulk assign on the Reorder page.
- One shared suggested-quantity function used by the Stock page, Reorder page, dashboard and mail.
- SKUs already on an open PO are not raised again (listed as covered).
- One Draft PO per vendor with editable quantities; mail to the vendor; Ordered when sent or marked sent.
- 5-step progress on each PO: ROL triggered, Mailed to vendor, Receipt, GRN, Stock updated.
- Daily 08:00 IST check (timer locally, GitHub schedule in the cloud) and optional digest mail.

### Dashboard
- New cards: Inventory budget (with a drill-down: summary, category table, reasons, top 15 SKUs by excess value, edit target / cap / note), Items reached ROL (opens the Reorder page), Approvals and requests. Existing cards, tooltips and drill-downs kept. OP managers see their own scope.

### Data import and go-live
- Blank Excel templates (header, example row, Notes sheet, Items / Sites reference sheets) for customers-sites-contracts, vendors, users, opening or physical stock, receipts and issues.
- Upload, preview with row-numbered errors, names not found with suggestions and a way to choose the right record, commit as one batch, undo the whole batch.
- Opening or physical stock posts the difference as an adjustment dated the stock date.
- Guided Go-live reset: download a backup, choose the cutover date (30 Nov 2026), type GO LIVE; transactions are archived to a backup file and the app starts clean. Document numbers are never reused.

### Cloud and operations
- Storage driver interface: file (local) and SharePoint (Microsoft Graph, Sites.Selected). Whole-file writes with If-Match; on a 412 the newer copy is reloaded, our copy is kept in Backups, and admins see a banner. Daily backups in Backups (last 30).
- Azure Static Web Apps: static web app plus managed Functions (`api/`) running the same Express API through `server/functions-adapter.js`; per-request refresh, If-Match write, reload and re-run on conflict, mails sent only after the data is saved.
- `/api/health` and `/healthz`, version in the side menu, structured JSON logs, graceful shutdown that writes anything pending, trust proxy.
- GitHub workflows: deploy on push to main (install, typecheck, build, all tests, deploy) and the daily 08:00 IST job. `.env.example`.
- `Start Uniforms.bat` and `start.sh` rebuild by themselves when the version changes and run in local mode.

## Changed
- All calendar dates use one Asia/Calcutta helper on the server and in the browser, whatever the host time zone (Azure runs in UTC).
- Item SKUs come from a server counter, so items added at the same moment never clash.
- Stock page "suggested order" uses the shared ROL function (was a different formula).
- Lists keep their filters for the session (Requests, Deliveries, Returns, Purchases, Adjustments, Approvals, Outbox, Email log).
- "Delete all transactions" keeps a backup copy first. Removing sample data and Antigravity history, and switching negative stock on or off, now ask for confirmation.
- Settings reorganised: approval, mail, inventory budget, company, PO and DC documents, data and backup. Users moved to their own page.

## Fixed
- Editing an Outbox mail with an invalid address no longer leaves the bad address saved.
- Dates near midnight are no longer a day early on a UTC host.

## Not in this version
- Exact layout of your PO and DC templates (waiting for the templates; the layout is in one module so it is quick to match).
- Loading the 30 Nov 2026 data (waiting for the files; use Data import).
- The Azure, Entra, SharePoint and Exchange setup itself (IT, see the IT note).
