# Uniforms Inventory v4.1.1 (3 Dec 2026)

- Start Uniforms.bat opens the browser only once the app answers (it used to open it at once, before the server was
  up, so the browser showed "This site can't be reached"); if port 3000 is taken by another program it uses the next
  free port and shows the address; a second double-click while it runs just opens the browser. The server prints a
  clear message when its port is in use. Same for start.sh. README: exact steps to run from the source zip.

# Uniforms Inventory v4.1.0 (3 Dec 2026)

Built on v4.0.0 and the improved v4 files from Antigravity (reviewed one by one, see below). Data schema 5; the
upgrade runs by itself on first start and keeps a copy of the data first (`data/backups/db-before-schema5-<date>.json`).

## Roles: Store Manager, and stock only for those who need it

- New built-in role **Store Manager**: the stores. Requests, DCs, dispatch, returns (including receiving them), stock,
  stock count and adjustments, reorder list, purchase orders and GRN, Outbox, stock reports. No users, settings,
  budgets or imports.
- **Help Desk** keeps request handling and DC creation and loses all stock visibility (and prices).
- New permission **stock.view** ("see inventory"), by default only Admin and Store Manager. Without it the user sees no
  on-hand, available, on-order, reserved, stock value, reorder level, "short" boxes, item prices or values: not on the
  request form (size boxes only), Items, Stock, Register, Count, Reorder, Inventory budget, Dashboard, Reports, global
  search, Excel, PDFs, mails, notifications, reminders or error messages.
- Enforced on the server: stock routes need stock.view, and every API answer to a user without it is filtered for stock
  fields. Excel exports drop the stock columns. The reorder digest and vendor PO mails go to admins and stock users
  only. A DC that needs more than the stock is refused with exactly "Insufficient stock, Store Manager will review".
- Upgrade: Store Manager is added; Help Desk is reset to its new defaults; stock rights given to other roles are
  removed. **Users keep their role: move the storekeeper(s) to Store Manager on the Users page.**
- v3 Storekeeper (in a v3 data file or a users import) now becomes Store Manager.

## Sign-in and sessions

- The Role list on the sign-in page is an **Admin preview only**: folded away under "Administrator: preview a role".
  For any other account the server ignores a role sent with the sign-in (no error, `roleIgnored` in the answer).
- Sessions persist across a restart without storing tokens: `data/.sessions.json` is keyed by HMAC-SHA256 of the
  token with a server secret (`SESSION_SECRET` app setting, at least 16 characters; otherwise a random secret created
  once in `data/.session-secret`). Old raw-token session files are ignored (everyone signs in once).
- Changing your password ends your other sessions.

## History loaded from the stores workbook (Apr - Dec 2026)

`node scripts/data-load-2026.mjs` (preview) / `--commit` loads `data/source/Uniform stock list (2026-12-03).xlsx`:

- every issue from 1 Apr 2026 in "Uniform Delivery Details" as a delivered DC (mode, courier id, porter cost, request
  channel, requester and site manager kept; rows without a status are flagged),
- every receipt from 1 Apr 2026 in "Uniform Receipt Details" as a PO with one GRN (unit price from the item master;
  the sheet Amount is compared and differences reported), a "Return" row as a site return,
- the physical stock of 1 Dec 2026 ("Stock in Inventory", 1,897 pieces): opening stock on 31 Mar 2026 per SKU =
  physical - receipts + issues; a negative result is posted as 0 plus a "Physical count" adjustment on 1 Dec,
- sites, requesters, site managers and vendors matched loosely (new sites only when nothing matches, listed); items not
  in the master are added with the nearest item's price and flagged "price to confirm",
- reorder levels recalculated from the Apr-Sep 2026 issues (old and new values in the report),
- one import batch (Import page, can be undone); running it again changes nothing; the Go-live reset (31 Mar 2026)
  is done first with `--go-live`.

Reconciliation report: `docs/data-load-2026-12-report.xlsx` and `.md`.

## From the Antigravity v4 files (kept after review)

- Dashboard filters by customer, site and category, with the month list taken from the data.
- Reorder page: search, category and status filters, bulk vendor choice, mail summary after creating POs.
- Inventory budget: fixed the averaging window (`windowMonths`).
- Global search: fixed hits on items and sites; the sign-in configuration returns the company name and roles.
- Users page falls back to the default role list.
- Not taken: the sign-in role picker for everyone (now Admin-only), raw session tokens on disk (now HMAC keys),
  `ROLE_MISMATCH` refusals (the role is ignored instead), a duplicate `roles` key in the settings loader.

## Other

- Delivery modes add Parcel and Registered post (used by the loaded history).
- Dashboard cards that show stock appear only for stock users; others get "Requests & returns".
- New tests: schema 5 upgrade, Store Manager / Help Desk permissions, a per-role scan of every API answer for stock
  fields, Excel export columns per role, the fixed shortage sentence, sign-in role handling and the sessions file.
