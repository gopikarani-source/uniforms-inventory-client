# Uniforms Inventory v4.0.0 (built on v3.0.2)

Data schema 4. The upgrade runs by itself on the first start; an untouched copy of the data is kept first
(`backups/db-before-schema4-<date>.json`). Nothing is deleted; stock figures do not change.

## Roles and access
- New roles **Admin, Help Desk, Shift Incharge / Supervisor, HR Recruiter**; v3 users are mapped automatically (see `docs/Roles-and-permissions.md`).
- **Permission matrix in the data** (Roles & permissions page): per role, per page and key action (view, create, approve, export, see amounts...); custom roles; reset to defaults.
- **Site scope**: users linked to sites, customers or an OP manager see only those sites, everywhere (lists, documents, reminders, search, PDFs, exports).
- Every API route checks a permission; hidden pages are hidden from the menu, routes, home cards, search and shortcuts; deep links fall back to Home.
- **View as role** preview for admins (read-only).
- Users page with role help, site / customer / OP manager scope and an Approver switch.

## Delivery challan (CGST Rule 55)
- DC shows HSN / GST %, UOM, rate and **taxable value**, consignor and consignee GSTIN, address, place of supply, transporter, vehicle no, courier, e-way bill no (asked for above the threshold, default Rs 50,000), value in words and the "not for sale" statement.
- Two copies: **with value** (transport / audit) and **without value** (site copy, also the copy mailed to the site). Setting *Show amount on DC*; permission *see amounts* controls values on screen, in exports and PDFs. See `docs/DC-amount-note.md`.

## Item master
- **Add-item wizard**: category (new categories allowed), name, colour / variant, size set or one size, UOM, HSN, GST, rate, reorder level / qty, default vendor, opening stock, active flag. New SKUs appear everywhere at once.
- Duplicate an item, add more sizes, **configurable categories and size sets**, bulk add from Excel (Data import > Items).
- Items used on a document are never deleted, only deactivated; their name / variant / size cannot change.
- Every master change is in the **Audit log** with old -> new values.

## Life cycle, documents, tracking
- Request life cycle: Raised -> (Approved) -> **Accepted by stores** -> DC created -> Dispatched -> Delivered -> **Acknowledged by site** -> Closed, with who / when per step, stage chip, ageing and **SLA** (targets in Settings).
- DC: created -> dispatched -> delivered -> acknowledged; return: raised by site (Pending, no stock effect) -> received by stores; PO: created -> ordered / mailed -> GRNs -> received.
- **Acknowledge receipt** (site): date, receiver, shortage / damage remarks, signed DC or photo. The stores can chase it by mail.
- **Documents page** and a **Document trail** on every request / DC / return / PO: request slip, DC with / without value, return note, PO, GRN (new PDFs), every mail and every uploaded file, printable and downloadable, filtered by role and site. Uploads (PDF / PNG / JPG / WebP up to 8 MB, content checked) are stored through the storage driver (local `data/documents` or the SharePoint library).
- New-joiner and replacement requests with employee lines and joining date; HR home with upcoming joiners and their kit status.
- Employee entitlement (pieces per category per cycle, Settings) with due dates.

## Reminders
- Notification bell and Reminders page: approval pending, not accepted, not dispatched, not acknowledged, PO overdue, return pending, reorder level, budget near / over, inventory budget, entitlement due, new-joiner kit due before joining. Snooze / dismiss per user.
- The 08:00 IST job refreshes reminders and mails each user one **daily digest** (per role, idempotent per user per day).

## UI / UX
- Role home pages: Admin dashboard; Help Desk work queue; Supervisor "my site"; HR "my joiners". Every number clicks through to its list.
- Global search (Ctrl+K or /) over requests, DCs, POs, returns, employees, items, sites and pages; keyboard shortcuts (g d, g r, n r ...; ? lists them); breadcrumbs.
- Tables: column chooser, saved views, **Excel export of exactly what is filtered** (all pages), sticky headers, skeletons, empty states; SLA chips and overdue highlighting.
- Mobile-friendly site and HR pages, dark mode, skip link, focus outlines, reduced motion, accessible labels.

## Security and data integrity
- Login rate limiting (5 failed attempts per account or 30 per address lock for 15 minutes); passwords at least 8 characters; other sessions end on password change; default password must be changed; sessions expire after 12 h idle / 7 days.
- Session tokens only in the Authorization header (no `?token=`).
- Security headers (CSP, no framing, no MIME sniffing, no caching of API answers).
- Server-side amount redaction for roles without *see amounts*; rates on DCs and requests always from the item master unless the user may change prices.
- **Idempotent POSTs** (Idempotency-Key; the UI sends one per action so a double click creates one document) and duplicate-mail guard.
- No negative stock from adjustments; whole-number quantities; date checks (no future documents, GRN not before PO, acknowledgement not before DC); GSTIN and HSN format checks; upload type and content check.
- Optional paging (`?limit=&offset=`, `X-Total-Count`) on the large lists.

## Fixes to v3.0.2
See `docs/v3.0.2-review.md` (build error, SharePoint large-backup 412, stale tests, table paging reset, token in URL, fallback page text).

## Tests
Unit, migration (v1 -> v4, v2 -> v4, v3 -> v4, fresh), API (219 checks incl. role visibility and 403 per role, DC copies, new item flow, reminders and digests, acknowledgement, uploads, search scope, idempotency, headers, rate limiting) and SharePoint / Functions adapter tests.
