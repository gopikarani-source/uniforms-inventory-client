# Uniforms Inventory v4.4.0 (5 Dec 2026)

Built on v4.3.1. Data schema 7, upgraded automatically on start with a copy kept first
(`data/backups/db-before-schema7-2026-12-05.json`; also `db-before-v4.4.0-2026-12-05.json`). The previous app is in
`_backup_v4.3.1`. The Antigravity app was not changed.

**The billing workbooks have NOT been loaded into the live data.** The load was run in preview only; read
`docs/billing-workbook-load-report-2026-12.md` / `.xlsx` and then apply it from Masters > Billing workbook.

## Budgets: monthly approved headcount x rate table

- **Headcount timeline per contract** (`db.contractMonths`, one row per contract and month). The budget of a contract in a
  month = the approved headcount of that month x the rate of that month. A month without data inherits the last earlier
  month and is marked **carried forward**. Only "Customer Approved Value as per PO Headcount" is used.
- **Months before April 2026 keep the old rule**: flat Rs 250 on the headcount the contract had before the timeline
  (`hcBeforeTimeline`), so earlier budgets do not change. Timeline rows of those months (Residential Feb-26 and Mar-26)
  are stored for information and flagged "before FY 2026-27". Contracts added by a workbook load do not count before
  their first month.
- **Rate table** (Settings > Budget rates): rows by Zone, Business unit, Segment, Region or Everything else, each with
  an **effective from** month (default 2026-04). The most specific matching row wins, then the latest "from" not after
  the month. Default table: Everything else Rs 250 from 2000-01 (the legacy rule), Rs 250 from 2026-04; TSS, Commercial
  and IAM Rs 250; IAM West Rs 225; Segment Rescom Rs 250. Add, edit, remove, Reset to default. **Flat (legacy)** switches
  every contract back to the single Rs 250 (Company > Budget per head). A contract can keep its **own rate** (switch on
  the contract), which beats the table and flat mode. On the upgrade, a contract whose rate equalled the flat rate
  follows the table; any other rate is kept as its own (none in the current data).
- Budgets, the dashboard, reports, the budget check on requests, the Contracts and Sites pages all use the monthly
  figure. Budgets and the Dashboard open on the current financial year (FY 2026-27 from April 2026); the Period budget
  card lists each month on hover and says how many contracts are carried forward.

## Contracts

- **Timeline tab** on each contract: month, approved headcount, rate (hover: which rate row), budget, basis (Month data /
  Carried forward / Contract HC / Before Apr 2026), source (file / sheet / row), flags and note; edit a month and Save
  months. Menu **Timeline**: Export timeline (Excel, one row per contract and month), Import timeline (preview with
  row-numbered errors, one undoable batch; carried rows left as exported are not stored), Import from billing workbook.
- New columns: Zone, Timeline (months stored); rate column shows the rate source; budget tooltip shows month x headcount.
- Segment / BU / Region / Zone can be stored on the contract itself (the billing load fills them); otherwise the site's.
- The filters always offer Segment Industrial and **Rescom** and the business units TSS, Commercial, IAM, IAM West,
  Residential.

## Masters > Billing workbook (new)

- Upload the Billing vs Payroll (Industrial) and Residential Billing workbooks (several at once). Every month sheet is
  read by **header name** (column order, title rows and blank-header columns do not matter); totals, "BILLING VS PAYROLL"
  section titles and rows without Sl No and contract number are skipped and reported.
- **Sheet choice** when a month has two sheets: the one that reconciles with Consolidated (approved headcount and
  Customer Approved Value); if both or neither do, the later "(2)" / Correction sheet. Each choice and every month that
  does not reconcile is listed (with "difference = the SAUDI rows" when that explains it).
- Contracts matched by contract number, then the number without its -n suffix, then name, then a similar name;
  new ones are created (site from the Site Name column or the most similar contract, else a new site flagged for review).
  OP managers fuzzy-matched (a short form keeps the contract's present manager), new ones created. Segment / BU / Zone /
  Region from Vertical, Sub Vertical, Sub Vertical Zone and Region (Industrial: TSS, COM -> Commercial, IAM, IAM WEST ->
  IAM West; Residential workbook: Segment Rescom, BU Residential or Commercial; HYD -> TS, PUNE -> MH, SAUDI -> KSA).
- **Preview** (nothing saved): new / updated / unchanged counts per kind, **Did you mean** choices with re-check, sheets
  used per month, budget per month before / after flat Rs 250 / after rate table, new contracts, headcount and OP
  manager changes, contracts missing from the latest month (carry forward, or "Set 0 the month after"), app contracts
  not in the workbooks, sites without a customer, row-numbered issues. **Apply** = ONE import batch (kind billing),
  undone from Recent billing workbook loads or Settings > Data import.
- Billing values, payroll and GP% are never stored and not sent to the browser.

## Preview of the real load (not applied)

`node scripts/billing-load-report.mjs` -> `docs/billing-workbook-load-report-2026-12.md` and `.xlsx`, on a copy of the
data. Headline: 214 workbook contracts: 31 new, 183 updated (138 by number, 43 by number without suffix, 1 by name, 1 by
similar name); 10 new sites, 122 customers classified, 4 new OP managers, 1,305 timeline months; 58 issues, 5 matches to
check, 6 months not fully reconciled, 42 contracts missing from the latest month, 37 app contracts not in the workbooks.
Budget Oct-26: Rs 14,22,625 before -> Rs 14,45,000 at flat Rs 250 -> Rs 14,38,675 with the rate table (4,368 heads,
carried-forward contracts included; Rs 12,61,800 if they were set to 0). Feb-26 and Mar-26 unchanged. The sheets'
implied uniform rates disagree with the table for 16 month x business-unit combinations (Rs 225 for all in Apr-May 2026).

## Other

- Contract codes stay unique on a load (a taken code gets the next -n suffix and is flagged for review).
- Tests: `scripts/unit-test-v44.mjs` (reader by name, sheet choice, timeline, rates, the real workbooks, apply + undo on a
  copy), `scripts/migration-test.mjs` (schema 6 -> 7: real data budgets unchanged in every month, own rate, flat rate,
  baseline, multi-site, idempotent, existing table kept, other flat rate, full migrate), `scripts/api-test-v44.mjs`
  (rate table, own rate, timeline edit / export / import / undo, billing preview / apply / undo, Rescom budgets filter,
  permissions), `scripts/ui-check-v44.mjs` (Playwright: Contracts timeline tab and edit, Budgets with Rescom, billing
  page, rate table; screenshots in docs/screenshots-v4.4.0). All pass, role stock-field tests included.
