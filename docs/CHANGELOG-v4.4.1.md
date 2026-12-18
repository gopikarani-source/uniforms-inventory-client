# Uniforms Inventory v4.4.1 (6 Dec 2026)

Built on v4.4.0. Data schema 7 as before: no upgrade step, the live data is not changed on start. The previous app is
in `_backup_v4.4.0`. The Antigravity app was not changed.

**The billing workbooks have NOT been loaded into the live data.** The load was run in preview only; read
`docs/billing-workbook-load-report-2026-12.md` / `.xlsx` and then apply it from Masters > Billing workbook with the
default choices.

## Billing workbook load: the decisions of 6 Dec 2026 are the defaults

Each is a choice on Masters > Billing workbook, part of the same single import that the undo takes back.

- **Only contracts present in the workbooks.** A contract missing from the latest month of its workbook gets approved
  headcount 0 from the month after its last month (a timeline row flagged "not in the workbook after ..."), so its
  headcount is no longer carried forward. The other choice, "Carry the last headcount forward", is still offered.
- **Live contracts in neither workbook are closed**: status Closed, inactive, with the reason, date and user kept on the
  contract. Nothing is deleted, and the undo of the import opens them again. This happens only when the Industrial and
  the Residential workbook are loaded together; with one workbook alone nothing is closed and the page says why. The
  other choice is "Leave them open".
- **Rates as in the workbooks.** The rate table gets Rs 225 rows for April and May 2026 (Everything else, TSS,
  Commercial, IAM and Rescom) and the Rs 250 rows move to June 2026; IAM West stays at Rs 225 all year. Rows at another
  rate (one a user typed) are left alone, and a table that already has the June rows is not changed again. The table
  as it was is saved in the import, so the undo puts it back. The other choice is "Keep the table as it is".
- The preview shows the contracts to be closed (with site, OP manager and headcount), the month each missing contract
  goes to 0, and the rate table changes; Apply and Recent loads count them ("contracts closed", "rate table rows
  changed").

## Rate table

- **Settings > Budget rates > Reset to default** now gives the table with the Apr-May 2026 rows (12 rows). The schema 7
  upgrade still writes the v4.4.0 table, so an upgrade never changes a budget; the new rows come with the load or
  the reset.

## Workbook reader

- A month sheet whose Month column still carries the month before (the Residential "Nov-26" sheet, copied from
  Oct-26) is read by its sheet name when another sheet is named for the month in the cells. It is listed as an issue
  ("Month taken from the sheet name") and on the sheet choice. Before, Nov-26 was taken as a second Oct-26 sheet and
  not loaded.

## Source workbooks

The cleaned workbooks from Operations Dashboard\Input Files are in `data/source`:
`Industrial Billing Vs Payroll FY 2026-2027 (2026-12-04).xlsx` (one sheet per month, no duplicates) and
`Residential Billing Vs Payroll FY 2026-2027 (2026-12-04).xlsx` (Apr-26 to Nov-26). The copies used by v4.4.0 are in
`data/source/old`.

## Preview of the real load (not applied)

`node scripts/billing-load-report.mjs` -> `docs/billing-workbook-load-report-2026-12.md` and `.xlsx`, on a copy of the
data. 189 workbook contracts: 5 new, 184 updated; 36 live app contracts in neither workbook closed; 189 live
contracts after the load; 17 contracts missing from the latest month set to 0 the month after; 10 rate table changes;
2 new sites, 3 new OP managers, 1,262 timeline months; 15 issues, 3 matches to check, 8 months not fully reconciled
(the 7 Industrial months differ from Consolidated by the SAUDI rows; Residential Nov-26 has no Consolidated figure yet).

| Month | Before | After |
|---|---|---|
| Apr-26 | Rs 14,22,625 (3,646.5 heads) | Rs 8,27,550 (3,678 heads) |
| Oct-26 | Rs 14,22,625 (3,646.5 heads) | Rs 9,01,300 (3,630.5 heads) |

Closing a contract takes it out of every month's budget, so Feb-26 and Mar-26 drop from Rs 14,22,625 to
Rs 10,56,625 (the closed contracts' share: 52 heads, Rs 13,000, and Rs 3,53,000 of monthly baseline estimates of
contracts without a headcount). Of the 37 contracts listed by v4.4.0, RCT00113/2026 is now in the Residential
workbook, so 36 are closed. Head Office
Internal (HO_INTERNAL) is among the closed contracts; set it back to Active after the load if head office requests use
it.

## Tests

`scripts/unit-test-v44.mjs` (Apr-May rates, reset table, typed rates left alone, the Nov-26 month by name, the real
workbooks of 4 Dec 2026, the defaults, zero months, closures, budgets before April 2026 changed only by the closed
contracts, apply + undo with the rate table and closed contracts back), `scripts/migration-test.mjs` (the upgrade writes
the v4.4.0 table), `scripts/api-test-v44.mjs` (reset table, one workbook closes nothing, defaults, undo puts the rate
table back), `scripts/ui-check-v44.mjs` (screenshots in docs/screenshots-v4.4.1). `npm test`: all pass.
