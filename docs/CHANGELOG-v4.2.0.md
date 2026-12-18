# Uniforms Inventory v4.2.0 (4 Dec 2026)

Usability release on top of v4.1.1. **No data change**: schema 5 as before, the existing data opens as it is
(backup taken before the upgrade: `data/backups/db-before-v4.2.0-2026-12-04.json`; source backup: `_backup_v4.1.1`).
The Antigravity app was not touched. Before / after screenshots (1366×768 and phone 390×844): `docs/screenshots-v4.2.0`.

## 1. Tables: sticky headers, chips never cut (all pages)

- The shared table (`DataTable`) now scrolls inside its own box (height = screen minus top bar), so the **header row
  stays on screen** while you scroll, on desktop and phone. Wide tables scroll sideways with a shadow at the edge.
  Every other table (Reorder vendor cards, role matrix, size grid) uses the same `TableScroll` box.
- **Size and status chips are never truncated**: they size to their text everywhere. Sizes use one `SizeChip`
  (Stock, Register, Reorder, Reports, Dashboard, Items, DC and request views). Status chips carry a tooltip with the
  full meaning (e.g. *Low stock: available is at or below the reorder level*). The register type is a short clear chip
  (Opening, Adjust, Receipt, Issue, Return, Damaged) with a tooltip instead of the cut "AD…".
- Tables can show a sticky **total row** and **collapsible groups**; columns keep a minimum width.

## 2. KPI cards on every page explain themselves and drill down

Built once in `StatCard` / `KpiCard`: an ⓘ marker, a hover / focus **tooltip** with the definition, the formula, the
period and filters it covers and the **top 3 contributors**, and a **click (or Enter / Space)** that opens the related
list with the filter already applied ("Click to see details"). Cards are links or buttons for the keyboard.
Cards with stock figures are shown only to roles with *stock.view*; money only with *amounts.view*.

Pages: Dashboard (12 cards), Home (all role homes), Stock, Stock register, Reorder, Requests, Approvals (new cards),
Deliveries / Returns / Purchase orders (new cards: documents, open / pending, awaiting site ack or past expected date or
past SLA, value), Budgets, Reports (new: issued value, pieces issued, returned, purchased), Employees (new: current,
joiners, replacement due, due soon), Customers (new), Sites (new), Reminders (new: open, high priority, snoozed,
dismissed). The movement lists accept `status=open` and comma lists (`Pending,Dispatched`).

## 3. Requests: SLA explained

- KPI cards: Open, Awaiting approval, Overdue (past SLA), Due soon.
- SLA column chip per row: **"2d left"** (green), **"5h left"** (amber, last quarter of the target) or **"1d overdue"**
  (red), with a tooltip naming the stage, its target and the due time.
- The toggle is now **"Overdue (past SLA) only"** with an ⓘ, plus a **"What is SLA?"** button that opens the help panel:
  the target of every stage (approval, accept, dispatch, site acknowledgement, return), all read from Settings, and the
  colour legend. Admins get a link to **Settings > SLA targets** (the page scrolls to that card).

## 4. Stock page

- Cards: Pieces on hand (click: breakdown by category), Stock value (click: value by category, amounts only), Low stock
  and Out of stock (click: list filtered to them; click again to clear). Filters live in the URL.
- **List view**: grouped by category · item, compact rows, size chips, on hand / pending / available / reorder level /
  on order / value / status, quick actions (history, open in register, reorder), column chooser, Excel, total row.
- **Size grid**: one tab per category (with out / low counts), items × sizes in size order (S…5XL, numbers),
  cells coloured in stock / low / out / no reorder level, sticky first column and header, row and column totals,
  a tooltip per cell (on hand, pending, available, ROL, on order, value) and a click opens that SKU's history.
  Switch between On hand and Available.

## 5–7. Dashboard charts

- One budget colour scheme for every budget chart (`chartKit`): **Budget grey, Actual within budget green (< 85%),
  near budget amber (85% to 100%), over budget red**. The legend, the bar and the tooltip swatch always match.
- **Sites: budget vs actual**: legend added; tooltip shows budget, actual, variance and % used with the bar's colour.
- **Monthly spend vs budget**: same legend plus spend line and trend.
- **Spend by category vs budget**: data labels (1.2 L style), category names on the axis, legend, tooltip with budget /
  actual / variance / %, click opens that category; turns horizontal on narrow screens.
- **Stock by category** donut: percent labels, total in the centre, legend with value and %, tooltip, click opens Stock
  filtered to the category. Only for roles with stock.view.

## 8. Stock register

- Filter bar: date range with presets (this month, last month, last 3 months, this financial year, last 12 months), type, category,
  item, size, SKU, document no and site / vendor text, clear all.
- Cards: Opening, In, Out, Net, Closing, Lines; Opening and Closing come from the new
  `GET /api/register/balances` (stock roles only), so **opening + in − out = closing** for any filter.
- Fixed column widths, item with SKU and category on a second line, In green / Out red, document numbers open the
  document, Balance column explained (running balance of that SKU after the line), group by document (collapsible),
  sticky header, paging, total row, Excel.

## 9. Reorder

Filters in the URL, cards with tooltips (Reached ROL, Out of stock, Estimated cost with a breakdown by vendor and
category, Already on an open PO), sticky headers in every vendor card, sizes and statuses never cut.

## 10. Sign-in: check role rights and preview a role

- **Check role rights** on the sign-in page: read-only matrix of roles × pages and key actions (or every permission),
  from the live permission matrix, no sign-in and no data (`GET /api/auth/role-rights`).
- **Sign in to preview a role (administrators)** is visible by default. An admin lands in that role's app with the
  banner **Previewing as <role>, read-only**, a quick role switch, the rights matrix and Exit preview.
  The server still ignores a role sent with a non-admin account (tested).
- **Roles & permissions** has a *Role rights matrix* view with Excel export and print.

## Tests

- `npm test`: unit, migration (4 upgrade paths), API (268 checks, new `scripts/api-test-v42.mjs`: role rights matrix is
  public and data-free, register balances add up and are refused to non-stock roles, register and movement filters,
  sign-in role ignored for a Help Desk user), SharePoint (34 checks). The v4.1 per-role scan of every API answer for
  stock fields covers the two new routes too.
- `node scripts/ui-check-v42.mjs after` (Edge through Playwright, copy of the data): every KPI card has a tooltip, a
  click-through and keyboard focus; no size / status chip is cut; headers stay visible after scrolling; dashboard
  legends, labels and donut; Low stock card filters; login matrix and admin preview; no stock words for Help Desk,
  Supervisor, HR; no sideways scrolling on a phone.
