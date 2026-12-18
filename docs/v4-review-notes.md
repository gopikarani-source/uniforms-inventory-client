# v4.0 review notes: what was found, what was fixed, what is left

## Issues found in v3.0.2 and fixed
See `v3.0.2-review.md` for the eight problems in the Antigravity upgrade (build error, large SharePoint backups failing
with 412, stale tests, `DEFAULT_ADMINS` read too early, table paging reset, token in URL, fallback page text, DC PDF copy).

## Issues found in the app (v3) and fixed in v4
| # | Area | Problem | Fix |
|---|---|---|---|
| 1 | Access | `GET /api/stock`, `/api/export/stock`, `/api/export/requests` and the master lists were open to every signed-in role; a Requester could read stock values and unit prices | Every route has a permission; site lists cut to scope; money fields removed server-side for roles without *see amounts* |
| 2 | Access | Roles were fixed in code (4 names, hard-coded checks in ~80 places) | Permission matrix in the data, one `need()` guard per route, UI built from the same list |
| 3 | Access | OP manager scope matched only the request's `opManager` text; site users had no notion of "my site" | Users linked to sites / customers / OP manager; all lists, documents, reminders and search cut to it |
| 4 | Security | No login rate limit; 6-character passwords; sessions never capped; default `admin / admin123` printed on the sign-in page | Rate limit per account (5) and address (30), 8-character minimum, 7-day cap, forced change of the default password, hint removed |
| 5 | Security | No security headers | CSP, X-Frame-Options DENY, nosniff, Referrer-Policy, no-store on API answers |
| 6 | Integrity | A client could send any `unitPrice` on a DC or request line | Rate from the item master unless the user has *change prices* |
| 7 | Integrity | Adjustments could make stock negative; fractional quantities accepted; future-dated documents; GRN before PO date | All refused (allow-negative setting still honoured) |
| 8 | Integrity | A double click or a retried request could create two documents / two mails | Idempotency-Key replay on POST, identical-mail guard (2 minutes) |
| 9 | Integrity | Items could be renamed / resized after use, changing what history reads | Name, variant and size locked once an item is used; deactivate instead |
| 10 | Process | No acceptance step, no site acknowledgement, no SLA; "Delivered" was set by the stores only | Accept, acknowledge (with signed copy), SLA targets, ageing, overdue chips and reminders |
| 11 | Process | Returns went straight into stock whoever recorded them | Site returns are Pending until the stores receive them |
| 12 | Documents | Only PO and DC PDFs; no attachments; no single place to find papers | Request slip, GRN and return note PDFs, uploads through the storage driver, Documents page and document trail |
| 13 | DC | DC had value columns but no HSN, GSTINs, place of supply, transport or e-way bill; one copy for everyone | Rule 55 challan, two copies, settings and permission (see `DC-amount-note.md`) |
| 14 | Masters | Categories and sizes were free text; no HSN / GST / UOM; no audit of what changed | Configurable categories and size sets, wizard, HSN / GST / UOM, audit with old -> new values |
| 15 | Mail | Approval mails went only to the OM e-mail; dispatch notices did not reach site users | Approvers of the site and site supervisors are added; the site gets the copy without values |
| 16 | Performance | Every list returned everything | Optional paging (`limit` / `offset` with `X-Total-Count`); client tables page and export locally |
| 17 | UX | No global search, no saved views, no column chooser, no Excel export on most tables, no breadcrumbs, no role homes | All added |

## Checked and left as they are
- Stock is still derived from movements on every request. At today's size (hundreds of documents) this takes a few ms;
  at tens of thousands of documents consider a cached stock snapshot (see suggestions).
- One JSON document as the database (local file or SharePoint) with ETag concurrency: kept. Serverless retries on
  conflict, local mode writes synchronously.
- The inventory budget stays binary (Within / Out of Budget) as v3.0.2 set it; site budgets keep the 85 % near warning
  (now configurable as *Budget warning %* for reminders).

## Not done (needs a decision or outside access)
- **Real mail and SharePoint**: tested against the mock Graph server only; the live tenant was not touched.
- **HSN / GST defaults** per category are common codes; confirm with the tax team before go-live.
- **Tax amounts** are not printed on the DC (own-use movement, no tax charged). If the auditor wants them, it is a
  small change in `server/pdf.js`.
- **E-way bill generation** (NIC portal API) is not integrated; the DC only records the number.
- **Live data users**: the three existing users are Admins. Help Desk, Supervisor and HR users need to be added (or
  imported) and linked to their sites.
- **Photo capture on phone**: the upload accepts camera photos through the browser file picker; there is no in-app camera.
- **Push / WhatsApp notifications**: reminders are in-app and by mail only.

## Suggestions
1. Add Help Desk, Supervisor and HR users from Excel (Data import > Users) with their sites, then preview each role
   with *View as*.
2. Set GSTINs (company and registered client sites), HSN per category, SLA targets and entitlements before go-live.
3. In the cloud, set `BOOTSTRAP_ADMIN_EMAILS` and `JOB_KEY`, and keep the GitHub schedule for the 08:00 IST job
   (it now also sends the reminder digests).
4. When the data grows past ~5 MB, move documents history (mails, audit, reminders) into a second file or a
   SharePoint list to keep each write small.
5. Consider single sign-on group mapping (Entra ID groups -> roles) instead of maintaining users by hand.
6. Consider a QR code on the DC that opens the acknowledgement page for the site.
