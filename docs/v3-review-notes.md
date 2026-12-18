# v3.0 review notes: what came from where, and the bugs avoided

v3.0 is our v2.0 app (React, Mantine, Vite, Node / Express) extended in place. The Antigravity prototype in the `Antigravity` folder was used only as a reference and was not changed.

## Ideas taken from Antigravity (re-implemented, not copied)

| Antigravity idea | How v3.0 does it |
|---|---|
| Approval workflow before issue | Server-side states on the request (Pending OM Approval, Approved, Rejected), global default plus per-customer override, Approvals inbox, DC blocked until approved |
| Four mail types (approval, stores, dispatch, vendor PO) | Six types in one mail engine (`server/mail.js`), plus approval result and the daily ROL digest; draft or auto per type; Outbox and Email log |
| Multi-vendor ROL screen with a 5-step strip | Reorder page grouped by default vendor, one draft PO per vendor, 5-step progress worked out from the PO's real data (`server/rol.js`) |
| Inventory Budget KPI with reasons | `server/invbudget.js`: documented cap formula, utilisation bands, five computed reasons, category table, top 15 excess SKUs |
| 8 KPI cards | 10 cards on our dashboard (our 7 plus Inventory budget, Items reached ROL, Approvals and requests) |
| Workflow settings | Settings: approval default, storekeeper e-mails, mail mode per type, digest switch, signature, app link |
| Email audit log | Email log page: every mail with status, method, time, recipients, document link and history |
| Opening mails in Outlook (mailto) and copy | Outbox buttons Open in Outlook and Copy, then Mark as sent |

## Kept from v2.0

Masters (customers, sites, contracts, OP managers, items with formula rates, vendors, employees), requests with partial fulfilment derived from DCs, the stock rules (only GRNs add stock, pending DCs reserve), partial GRNs, the over-issue block, budgets and billing, dashboard v2 and its drill-downs, stock register, Excel exports, the Antigravity history import, daily backups and the migration approach (upgrade in place, keep a copy first).

## Antigravity bugs, and how v3.0 avoids them

| Antigravity bug | v3.0 |
|---|---|
| Roles checked only in the browser | Every API route checks the role on the server (`allow()` in `server/auth.js`); OM and Requester data is filtered by scope on the server; 403 tests in `scripts/api-test.mjs` |
| Data overwritten on sync | One writer per request with If-Match on the SharePoint file; a 412 reloads and re-runs the request (Functions) or reloads and keeps our copy in Backups (server). Never a blind overwrite. Tested against a mock Graph server |
| Saved browser config overriding the organisation config | All settings live in the database on the server; the browser keeps only the colour scheme and list filters |
| No confirmations | Approve, reject, cancel, reopen, discard mail, mark as sent, send, delete transactions, go-live, remove sample or imported data, undo import, enable / disable users all ask first |
| Clashing ids from count + 1 | Ids and document numbers from server counters (items too); concurrent-create tests |
| UTC dates | One IST helper (`server/dates.js`, `src/format.ts`); unit tests run in three time zones |
| No stock check | Over-issue blocked on create, edit and status change; import of issues checks stock too |
| Three different ROL quantity formulas | One function `suggestedQty()` in `server/stock.js` used by every screen and the mail; a test checks the Stock page and the Reorder page agree |
| Remarks lost when filtering | Approval remarks are kept per request while you filter; list filters are kept for the session |
| Docs claiming features that do not exist | README, changelog and IT note describe only what is built and tested; "Not in this version" lists what is not |

## Decisions made while building

1. **Approval default is Optional** so nothing changes for existing sites until you switch it (Settings) or set customers to Mandatory.
2. **Every mail type is Auto-send** (decided 27 Nov 2026, v3.0.1). Any type can be set to Draft first in Settings > Mail.
3. **One Entra app registration** is used for Graph only (Sites.Selected + Mail.Send), with a client secret kept in the Static Web App settings, because managed Functions have no managed identity. Sign-in uses the built-in Entra ID provider (v3.0.1).
4. **Users and roles are kept in the app** (not Static Web Apps role invitations), so roles are checked by the API from one list that admins manage and import.
5. **Static Web Apps Free plan** (USD 0, decided 27 Nov 2026, v3.0.1) with the built-in Entra ID sign-in. The Users list check keeps outsiders out; locking the Microsoft sign-in page to the company tenant would need the Standard plan (about USD 9 a month) later.
6. **Storekeepers view purchase orders but do not create, send or cancel them**; they receive goods (GRN). Admins raise POs, including from the Reorder page.
7. **An OP manager's own request is approved at once**, and an approved request that is edited goes back for approval.
8. **A request with lines changed by an Admin or Requester after approval goes back to the OP manager.**

## Open points for you

1. ~~Approval default~~ Decided: Optional by default, Mandatory available (globally or per customer).
2. ~~Auto-send~~ Decided: all six Auto-send.
3. The PO and DC templates, to match the PDF layout.
4. ~~First admins~~ Decided: admin.che@upsfm.com and yoganandan.p@upsfm.com. Still open: the storekeeper e-mails.
5. The 30 Nov 2026 files: customers / sites / contracts with OP manager e-mails, vendors with e-mails, users and roles, opening stock.
