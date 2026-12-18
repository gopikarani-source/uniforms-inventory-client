# Billing workbook load: preview report (December 2026)

> **PREVIEW ONLY. NOTHING HAS BEEN APPLIED TO THE LIVE DATA.**
> This report was made by Uniforms Inventory v4.4.1 on a copy of `data/db.json`. To load the data, an Admin or a user with Masters edit rights opens **Masters > Billing workbook**, uploads the same two workbooks (from `data/source`), keeps the default choices, reviews the "Did you mean" choices and clicks **Apply as one import** (one batch that can be undone: it also opens the closed contracts again and puts the rate table back).

## Decisions used (6 Dec 2026)

1. **Only contracts present in the workbooks are kept.** A contract missing from the latest month of its workbook gets headcount 0 from the month after its last month (no carry forward): 17 contracts.
2. **Live app contracts that are in neither workbook are closed** (status Closed, not deleted; the undo of the import opens them again): 36 contracts.
3. **Rates as in the workbooks:** Rs 225 for every business unit in April and May 2026 (new effective-dated rows), Rs 250 from June 2026, IAM West Rs 225 all year. 10 rate table changes, part of the same import.
4. **Cleaned workbooks** from Operations Dashboard\Input Files (Industrial of 4 Dec 2026 without duplicate sheets; Residential FY 2026-27 including Nov-26), copied to `data/source` (the older copies are in `data/source/old`). Approved headcount only, sheet that matches the Consolidated values, Rescom = Residential and Commercial.

Made 2026-12-06 15:27 from: `Industrial Billing Vs Payroll FY 2026-2027 (2026-12-04).xlsx`, `Residential Billing Vs Payroll FY 2026-2027 (2026-12-04).xlsx`. Data schema 7 migrated to 7 in memory only. Read in 14 s.

Only "Customer Approved Value as per PO Headcount" (approved headcount) is loaded. Billing values, payroll and GP% stay out of the app and out of this report.

## Headline

| What | New | Updated | Unchanged / other |
|---|---|---|---|
| Contracts | 5 | 184 | 0 unchanged; 189 in the workbooks; 36 app contracts not in them, 36 closed; 189 live contracts after the load |
| Sites | 2 | 4 | 138 |
| Customers (Segment / BU / Region) | 0 | 123 | 0 |
| OP managers | 3 |  | 8 matched |
| Timeline months (contract x month) | 1262 | 0 | 0 unchanged |

Issues: **15** (row-numbered, sheet "Issues"). Matches to check ("Did you mean"): **3**. Months that do not fully reconcile with Consolidated: **8**. Contracts missing from the latest month: **17** (0 from the month after their last month). Rate table changes: **10**.

How workbook contracts were matched: contract number 139, contract number without the suffix 43, contract name 1, new 5, similar name 1.

## Budget before and after (all live contracts)

Before = the app today. After (flat Rs 250) = loaded monthly headcounts at the legacy flat rate (documented legacy option, Settings > Budget rates > Flat). After (rate table) = loaded headcounts x the rate table after the load (Rs 225 in Apr-May 2026). **Months before April 2026 keep the old rule** (flat Rs 250 on the contract headcount as it was); they change only because the closed contracts no longer count (a closed contract has no budget in any month).

| Month | Before | After (flat 250) | After (rate table) | Change | HC before | HC after |
|---|---|---|---|---|---|---|
| Feb-26 (before FY) | Rs 14,22,625 | Rs 10,56,625 | Rs 10,56,625 | Rs -3,66,000 | 3646.5 | 3594.5 |
| Mar-26 (before FY) | Rs 14,22,625 | Rs 10,56,625 | Rs 10,56,625 | Rs -3,66,000 | 3646.5 | 3594.5 |
| Apr-26 | Rs 14,22,625 | Rs 9,19,500 | Rs 8,27,550 | Rs -5,95,075 | 3646.5 | 3678 |
| May-26 | Rs 14,22,625 | Rs 9,23,500 | Rs 8,31,150 | Rs -5,91,475 | 3646.5 | 3694 |
| Jun-26 | Rs 14,22,625 | Rs 9,37,875 | Rs 9,31,625 | Rs -4,91,000 | 3646.5 | 3751.5 |
| Jul-26 | Rs 14,22,625 | Rs 9,27,250 | Rs 9,21,000 | Rs -5,01,625 | 3646.5 | 3709 |
| Aug-26 | Rs 14,22,625 | Rs 9,24,625 | Rs 9,18,375 | Rs -5,04,250 | 3646.5 | 3698.5 |
| Sep-26 | Rs 14,22,625 | Rs 9,04,625 | Rs 8,98,775 | Rs -5,23,850 | 3646.5 | 3618.5 |
| Oct-26 | Rs 14,22,625 | Rs 9,07,625 | Rs 9,01,300 | Rs -5,21,325 | 3646.5 | 3630.5 |
| Nov-26 | Rs 14,22,625 | Rs 9,01,125 | Rs 8,94,800 | Rs -5,27,825 | 3646.5 | 3604.5 |

By segment, Nov-26:

| Segment | Before | After (flat 250) | After (rate table) |
|---|---|---|---|
| Industrial | Rs 6,80,250 | Rs 4,79,250 | Rs 4,72,925 |
| Not set | Rs 2,38,000 | Rs 0 | Rs 0 |
| Rescom | Rs 5,04,375 | Rs 4,21,875 | Rs 4,21,875 |

The other choices on the page, for comparison (not used):

| Choice | Apr-26 | May-26 | Oct-26 | Nov-26 |
|---|---|---|---|---|
| Decided defaults (this report) | Rs 8,27,550 (3678 heads) | Rs 8,31,150 (3694 heads) | Rs 9,01,300 (3630.5 heads) | Rs 8,94,800 (3604.5 heads) |
| Carry the last headcount forward | Rs 8,27,550 (3678 heads) | Rs 8,42,400 (3744 heads) | Rs 9,58,300 (3858.5 heads) | Rs 9,51,800 (3832.5 heads) |
| Leave contracts not in the workbooks open | Rs 11,92,250 (3730 heads) | Rs 11,95,850 (3746 heads) | Rs 12,67,300 (3682.5 heads) | Rs 12,60,800 (3656.5 heads) |
| Keep the rate table (Rs 250 from April) | Rs 9,13,175 (3678 heads) | Rs 9,17,175 (3694 heads) | Rs 9,01,300 (3630.5 heads) | Rs 8,94,800 (3604.5 heads) |

The Industrial workbook ends at Oct-26 and the Residential one at Nov-26, so in Nov-26 the Industrial contracts carry their Oct-26 headcount (marked "carried forward" on the Timeline tab) until the Nov-26 Industrial sheet is loaded.

## Rates

Rate table after the load (Settings > Budget rates; effective-dated, editable, with per-contract overrides):

| Applies to | Value | Rate | From | Note |
|---|---|---|---|---|
| all | (everything else) | 250 | 2000-01 | Rule before FY 2026-27: flat Rs 250 on the approved headcount (history unchanged) |
| all | (everything else) | 225 | 2026-04 | Apr-May 2026 rate as in the billing workbooks (user decision, 6 Dec 2026) |
| all | (everything else) | 250 | 2026-06 | Default for anything not listed |
| businessUnit | TSS | 225 | 2026-04 | Apr-May 2026 rate as in the billing workbooks (user decision, 6 Dec 2026) |
| businessUnit | TSS | 250 | 2026-06 | FY 2026-27 rate (user decision, 5 Dec 2026) |
| businessUnit | Commercial | 225 | 2026-04 | Apr-May 2026 rate as in the billing workbooks (user decision, 6 Dec 2026) |
| businessUnit | Commercial | 250 | 2026-06 | FY 2026-27 rate (user decision, 5 Dec 2026) |
| businessUnit | IAM | 225 | 2026-04 | Apr-May 2026 rate as in the billing workbooks (user decision, 6 Dec 2026) |
| businessUnit | IAM | 250 | 2026-06 | FY 2026-27 rate (user decision, 5 Dec 2026) |
| businessUnit | IAM West | 225 | 2026-04 | FY 2026-27 rate (user decision, 5 Dec 2026) |
| segment | Rescom | 225 | 2026-04 | Apr-May 2026 rate as in the billing workbooks (user decision, 6 Dec 2026) |
| segment | Rescom | 250 | 2026-06 | FY 2026-27 rate (user decision, 5 Dec 2026): Residential and Commercial (Rescom) |

Changes the load makes to the table:

| Applies to | Value | From | Rate | Change |
|---|---|---|---|---|
| all | (everything else) | 2026-04 | 225 | Rs 225 for Apr-May 2026 added |
| all | (everything else) | 2026-06 | 250 | Rs 250 row now from Jun 2026 (was Apr 2026) |
| businessUnit | TSS | 2026-04 | 225 | Rs 225 for Apr-May 2026 added |
| businessUnit | TSS | 2026-06 | 250 | Rs 250 row now from Jun 2026 (was Apr 2026) |
| businessUnit | Commercial | 2026-04 | 225 | Rs 225 for Apr-May 2026 added |
| businessUnit | Commercial | 2026-06 | 250 | Rs 250 row now from Jun 2026 (was Apr 2026) |
| businessUnit | IAM | 2026-04 | 225 | Rs 225 for Apr-May 2026 added |
| businessUnit | IAM | 2026-06 | 250 | Rs 250 row now from Jun 2026 (was Apr 2026) |
| segment | Rescom | 2026-04 | 225 | Rs 225 for Apr-May 2026 added |
| segment | Rescom | 2026-06 | 250 | Rs 250 row now from Jun 2026 (was Apr 2026) |

Rates in use after the load (latest month):

| Segment / BU | Rate | Rule | Contracts |
|---|---|---|---|
| Industrial / Commercial | 250 | Business unit Commercial from 2026-06 | 10 |
| Industrial / IAM | 250 | Business unit IAM from 2026-06 | 14 |
| Industrial / IAM West | 225 | Business unit IAM West from 2026-04 | 18 |
| Industrial / TSS | 250 | Business unit TSS from 2026-06 | 75 |
| Rescom / - | 250 | Segment Rescom from 2026-06 | 3 |
| Rescom / Commercial | 250 | Business unit Commercial from 2026-06 | 13 |
| Rescom / Residential | 250 | Segment Rescom from 2026-06 | 56 |

### Rate check against the workbooks

Implied rate = uniform cost / headcount on each row of the sheet used, most common value per business unit. "Header" is the text of the uniform column heading.

| File | Month | Sheet | BU | Implied rate | Rows at it | Other rates (rows) | Rate table | Agrees | Header |
|---|---|---|---|---|---|---|---|---|---|
| Industrial | Apr-26 | April-2026 | Commercial | 225 | 100% of 9 |  | 225 | yes | Uniform cost Per person (TN: 200 PUNE: 217) |
| Industrial | Apr-26 | April-2026 | IAM | 225 | 100% of 4 |  | 225 | yes | Uniform cost Per person (TN: 200 PUNE: 217) |
| Industrial | Apr-26 | April-2026 | IAM West | 225 | 100% of 13 |  | 225 | yes | Uniform cost Per person (TN: 200 PUNE: 217) |
| Industrial | Apr-26 | April-2026 | TSS | 225 | 100% of 73 |  | 225 | yes | Uniform cost Per person (TN: 200 PUNE: 217) |
| Industrial | May-26 | May-2026 | Commercial | 225 | 100% of 10 |  | 225 | yes | Uniform cost Per person (TN: 200 PUNE: 217) |
| Industrial | May-26 | May-2026 | IAM | 225 | 92% of 13 | 236 (1) | 225 | yes | Uniform cost Per person (TN: 200 PUNE: 217) |
| Industrial | May-26 | May-2026 | IAM West | 225 | 100% of 13 |  | 225 | yes | Uniform cost Per person (TN: 200 PUNE: 217) |
| Industrial | May-26 | May-2026 | TSS | 225 | 100% of 65 |  | 225 | yes | Uniform cost Per person (TN: 200 PUNE: 217) |
| Industrial | Jun-26 | June-26 | Commercial | 250 | 100% of 9 |  | 250 | yes | Uniform cost Per person (TN: 200 PUNE: 217) |
| Industrial | Jun-26 | June-26 | IAM | 250 | 100% of 13 |  | 250 | yes | Uniform cost Per person (TN: 200 PUNE: 217) |
| Industrial | Jun-26 | June-26 | IAM West | 250 | 100% of 15 |  | 225 | NO | Uniform cost Per person (TN: 200 PUNE: 217) |
| Industrial | Jun-26 | June-26 | TSS | 250 | 77% of 64 | 225 (15) | 250 | yes | Uniform cost Per person (TN: 200 PUNE: 217) |
| Industrial | Jul-26 | July-2026 | Commercial | 250 | 100% of 9 |  | 250 | yes | Uniform cost Per person (TN: 200 PUNE: 217) |
| Industrial | Jul-26 | July-2026 | IAM | 250 | 100% of 12 |  | 250 | yes | Uniform cost Per person (TN: 200 PUNE: 217) |
| Industrial | Jul-26 | July-2026 | IAM West | 250 | 100% of 15 |  | 225 | NO | Uniform cost Per person (TN: 200 PUNE: 217) |
| Industrial | Jul-26 | July-2026 | TSS | 250 | 95% of 66 | 206 (1), 225 (1), 375 (1) | 250 | yes | Uniform cost Per person (TN: 200 PUNE: 217) |
| Industrial | Aug-26 | Aug-26 | Commercial | 250 | 89% of 9 | 225 (1) | 250 | yes | Uniform cost Per person (TN: 200 PUNE: 217) |
| Industrial | Aug-26 | Aug-26 | IAM | 250 | 100% of 12 |  | 250 | yes | Uniform cost Per person (TN: 200 PUNE: 217) |
| Industrial | Aug-26 | Aug-26 | IAM West | 250 | 100% of 15 |  | 225 | NO | Uniform cost Per person (TN: 200 PUNE: 217) |
| Industrial | Aug-26 | Aug-26 | TSS | 250 | 79% of 67 | 225 (7), 273 (2), 240 (1) | 250 | yes | Uniform cost Per person (TN: 200 PUNE: 217) |
| Industrial | Sep-26 | Sep-26 | Commercial | 250 | 86% of 7 | 1000 (1) | 250 | yes | Uniform cost Per person (TN: 200 PUNE: 217) |
| Industrial | Sep-26 | Sep-26 | IAM | 250 | 92% of 12 | 225 (1) | 250 | yes | Uniform cost Per person (TN: 200 PUNE: 217) |
| Industrial | Sep-26 | Sep-26 | IAM West | 250 | 100% of 16 |  | 225 | NO | Uniform cost Per person (TN: 200 PUNE: 217) |
| Industrial | Sep-26 | Sep-26 | TSS | 250 | 100% of 66 |  | 250 | yes | Uniform cost Per person (TN: 200 PUNE: 217) |
| Industrial | Oct-26 | Oct-26 | Commercial | 250 | 86% of 7 | 1000 (1) | 250 | yes | Uniform cost Per person (TN: 200 PUNE: 217) |
| Industrial | Oct-26 | Oct-26 | IAM | 250 | 100% of 12 |  | 250 | yes | Uniform cost Per person (TN: 200 PUNE: 217) |
| Industrial | Oct-26 | Oct-26 | IAM West | 225 | 81% of 16 | 250 (3) | 225 | yes | Uniform cost Per person (TN: 200 PUNE: 217) |
| Industrial | Oct-26 | Oct-26 | TSS | 250 | 99% of 67 | 167 (1) | 250 | yes | Uniform cost Per person (TN: 200 PUNE: 217) |
| Residential | Apr-26 | April -2026 | Commercial | 225 | 100% of 9 |  | 225 | yes | Uniform cost Per person (TN: 225 PUNE: 225) |
| Residential | Apr-26 | April -2026 | Residential | 225 | 98% of 48 | 386 (1) | 225 | yes | Uniform cost Per person (TN: 225 PUNE: 225) |
| Residential | May-26 | May-26 | Commercial | 225 | 43% of 7 | 126 (1), 150 (1), 169 (1) | 225 | yes | Uniform cost Per person (TN: 225 PUNE: 225) |
| Residential | May-26 | May-26 | Residential | 225 | 24% of 50 | 169 (2), 183 (2), 200 (2) | 225 | yes | Uniform cost Per person (TN: 225 PUNE: 225) |
| Residential | Jun-26 | June-26 | Commercial | 174 | 14% of 7 | 183 (1), 219 (1), 279 (1) | 250 | NO | Uniform cost Per person (TN: 225 PUNE: 225) |
| Residential | Jun-26 | June-26 | Residential | 250 | 9% of 54 | 259 (3), 230 (2), 244 (2) | 250 | yes | Uniform cost Per person (TN: 225 PUNE: 225) |
| Residential | Jul-26 | July-26 | Commercial | 250 | 40% of 10 | 167 (1), 175 (1), 267 (1) | 250 | yes | Uniform cost Per person |
| Residential | Jul-26 | July-26 | Residential | 250 | 11% of 53 | 188 (2), 222 (2), 227 (2) | 250 | yes | Uniform cost Per person |
| Residential | Aug-26 | Aug-26 | (not set) | 167 | 50% of 2 | 321 (1) | 250 | NO | Uniform cost Per person |
| Residential | Aug-26 | Aug-26 | Commercial | 250 | 50% of 10 | 175 (1), 187 (1), 264 (1) | 250 | yes | Uniform cost Per person |
| Residential | Aug-26 | Aug-26 | Residential | 250 | 8% of 50 | 233 (3), 222 (2), 241 (2) | 250 | yes | Uniform cost Per person |
| Residential | Sep-26 | Sep-26 | (not set) | 250 | 100% of 2 |  | 250 | yes | Uniform cost Per person (250) |
| Residential | Sep-26 | Sep-26 | Commercial | 250 | 100% of 10 |  | 250 | yes | Uniform cost Per person (250) |
| Residential | Sep-26 | Sep-26 | Residential | 250 | 88% of 48 | 273 (1), 429 (1), 650 (1) | 250 | yes | Uniform cost Per person (250) |
| Residential | Oct-26 | Oct-26 | Commercial | 250 | 100% of 11 |  | 250 | yes | Uniform cost Per person (250) |
| Residential | Oct-26 | Oct-26 | Residential | 250 | 88% of 50 | 298 (1), 429 (1), 750 (1) | 250 | yes | Uniform cost Per person (250) |
| Residential | Nov-26 | Nov-26 | Residential | 156 | 20% of 5 | 341 (1), 400 (1), 875 (1) | 250 | NO | Uniform cost Per person (250) |

**Where the files disagree with the rate table (7 month x BU):** Industrial Jun-26 IAM West: sheets imply Rs 250, table says Rs 225; Industrial Jul-26 IAM West: sheets imply Rs 250, table says Rs 225; Industrial Aug-26 IAM West: sheets imply Rs 250, table says Rs 225; Industrial Sep-26 IAM West: sheets imply Rs 250, table says Rs 225; Residential Jun-26 Commercial: sheets imply Rs 174, table says Rs 250; Residential Aug-26 (not set): sheets imply Rs 167, table says Rs 250; Residential Nov-26 Residential: sheets imply Rs 156, table says Rs 250.

IAM West stays at Rs 225 by decision, so its Jun-26 to Sep-26 rows (Rs 250 in the sheets) are the expected differences. Also: the Industrial uniform column headings say "TN: 200 PUNE: 217", which matches neither the rows nor the table; Residential headings say 225 up to June-26 and "(250)" from Sep-26.

## Sheet chosen for each month

Rule: the sheet that reconciles with the Consolidated sheet for approved headcount and Customer Approved Value; if both or neither do, the later "(2)" or Correction sheet.

| File | Month | Sheet used | Other sheets | HC matches | Value matches | Reconciles | Why |
|---|---|---|---|---|---|---|---|
| Industrial | Apr-26 | April-2026 |  | no | yes | partly | Partly matches Consolidated (value only). |
| Industrial | May-26 | May-2026 |  | no | no | NO | Does not match Consolidated. The headcount difference (6) equals the SAUDI rows, which Consolidated leaves out. |
| Industrial | Jun-26 | June-26 |  | no | no | NO | Does not match Consolidated. The headcount difference (6) equals the SAUDI rows, which Consolidated leaves out. |
| Industrial | Jul-26 | July-2026 |  | no | no | NO | Does not match Consolidated. The headcount difference (6) equals the SAUDI rows, which Consolidated leaves out. |
| Industrial | Aug-26 | Aug-26 |  | no | no | NO | Does not match Consolidated. The headcount difference (6) equals the SAUDI rows, which Consolidated leaves out. |
| Industrial | Sep-26 | Sep-26 |  | no | no | NO | Does not match Consolidated. The headcount difference (6) equals the SAUDI rows, which Consolidated leaves out. |
| Industrial | Oct-26 | Oct-26 |  | no | no | NO | Does not match Consolidated. The headcount difference (6) equals the SAUDI rows, which Consolidated leaves out. |
| Residential | Apr-26 | April -2026 |  | yes | yes | yes | Matches Consolidated (headcount and value). |
| Residential | May-26 | May-26 |  | yes | yes | yes | Matches Consolidated (headcount and value). |
| Residential | Jun-26 | June-26 |  | yes | yes | yes | Matches Consolidated (headcount and value). |
| Residential | Jul-26 | July-26 |  | yes | yes | yes | Matches Consolidated (headcount and value). |
| Residential | Aug-26 | Aug-26 |  | yes | yes | yes | Matches Consolidated (headcount and value). |
| Residential | Sep-26 | Sep-26 |  | yes | yes | yes | Matches Consolidated (headcount and value). |
| Residential | Oct-26 | Oct-26 |  | yes | yes | yes | Matches Consolidated (headcount and value). |
| Residential | Nov-26 | Nov-26 |  | no | no | NO | Only sheet for this month (no Consolidated figure to check). The Month column says 2026-10, but sheet "Oct-26" is that month: taken as 2026-11 from the sheet name. |

**Months that do not fully reconcile (8):** Industrial Apr-26 (April-2026), Industrial May-26 (May-2026), Industrial Jun-26 (June-26), Industrial Jul-26 (July-2026), Industrial Aug-26 (Aug-26), Industrial Sep-26 (Sep-26), Industrial Oct-26 (Oct-26), Residential Nov-26 (Nov-26).

## Matches to check: "Did you mean" (3)

| Workbook contract | Code | Linked to now | Why | Best suggestion | Sheet, row |
|---|---|---|---|---|---|
| YAMAHA - VALLAM - STAFFING - AL SHOP | CT00046/2020-1 | CT00046/2020-1-1 YAMAHA-VALLAM-Staffing AL Shop | Same name, but the app has contract number CT00046/2020-1-1. | CT00046/2020-1-1 YAMAHA-VALLAM-Staffing AL Shop (100%) | Oct-26 r66 |
| TEMPLE BAY-KOV- Com-Staffing Labour | RCT00034/2023 | new contract | Not found: will be created. Did you mean one of the suggestions? | RCT00109/2023 TEMPLE BAY-KOV-Res-Staffing Painter (63%) | Nov-26 r68 |
| RELIANCE-JAM-Maint-Utility |  | CT00170/2026 RELIANCE-JAM-NEC-Maint-Utility | Linked by a similar name: check it. | CT00170/2026 RELIANCE-JAM-NEC-Maint-Utility (89%) | Oct-26 r121 |

## New contracts (5)

| Code | Contract | Site | Site found by | OP manager | HC | Months | Segment / BU / Region | Sheet, row |
|---|---|---|---|---|---|---|---|---|
| CT00028/2017 | AL-SPR-FOUNDRY-MAINT PEM | Ashok Leyland - SPR | site "AL-SPR" = Ashok Leyland - SPR | Sermadurai M (USF 004) | 68 | Jun-26 to Oct-26 | Industrial / TSS / TN | Oct-26 r8 |
| RCT00034/2023 | TEMPLE BAY-KOV- Com-Staffing Labour | GRT Hotels - Temple Bay | site "GRT TEMPLEBAY" = GRT Hotels - Temple Bay | Rakesh Prabakaran (USE 8034) | 0 | Apr-26 to Nov-26 | Rescom / Commercial / TN | Nov-26 r68 |
| NOCODE/MICHILEN-TYRES | MICHILEN TYRES | Michilen | new site | Ganesh M (USF 989) | 6 | Oct-26 to Oct-26 | Industrial / TSS / TN | Oct-26 r37 |
| NOCODE/DRA-TRINITY-SHO-RES-IFM | DRA Trinity-SHO-Res-IFM | DRA | new site | Manodeepan D (USE 5319) | 4 | Aug-26 to Aug-26 | Rescom /  /  | Aug-26 r17 |
| NOCODE/TRINITY-THO-RES-IFM | TRINITY-THO-Res-IFM | DRA | site "DRA" = DRA | Manodeepan D (USE 5319) | 11 | Sep-26 to Sep-26 | Rescom /  / TN | Sep-26 r15 |

## Headcount changes on existing contracts (19)

| Code | Contract | Before | After | Month | Sheet, row |
|---|---|---|---|---|---|
| CT00123/2025 | AL-ENR-Staffing-M/C Cleaning |  | 34 | Jun-26 | June-26 r7 |
| CT00028/2017-1 | AL-SPR-FOUNDRY-Maint-PEM | 68 | 67 | May-26 | May-2026 r9 |
| CT00036/2019 | DOOSAN-GMD-Staffing QC |  | 3 | May-26 | May-2026 r22 |
| CT00078/2022 | GESTAMP-SPR-IFM-Utility |  | 10 | Jul-26 | July-2026 r29 |
| CT00131/2026 | JOHNSON ELECTRIC-POOVAI-HK |  | 15 | Jul-26 | July-2026 r31 |
| CT00087/2023 | LUCAS TVS-PADI-Maint-Utility |  | 2 | Jun-26 | June-26 r33 |
| CT00120/2025 | TAJ CORAMANDEL-NBK -Staffing |  | 1 | Jun-26 | June-26 r77 |
| CT00059/2021 | RE-VALLAM-Staffing Dispatch |  | 50 | Apr-26 | April-2026 r93 |
| CT00140/2026 | COCACOLA-SAU-Maint-Utility | 12 | 6 | Oct-26 | Oct-26 r120 |
| CT00146/2026 | Yanmar-PON-Maint-Utility | 6 | 16 | Oct-26 | Oct-26 r42 |
| CT00143/2026 | India Piston-MMN-Maint-PEM | 36 | 46 | Oct-26 | Oct-26 r30 |
| RCT00028/2022 | AKASH GANGA-PLL- Res-Utility |  | 1 | Aug-26 | Aug-26 r3 |
| RCT00091/2025 | CG ARISTO-ALA- Res-Utility |  | 11 | Jul-26 | July-26 r10 |
| RCT00065/2024 | CLOUD GRAZE-KKN- Res-IFM |  | 12 | Aug-26 | Aug-26 r11 |
| RCT00099/2026 | RISINGTON-OMR- Res-IFM | 17 | 0 | Nov-26 | Nov-26 r41 |
| RCT00093/2025 | SAVOYE-SHO- Res-IFM | 9 | 0 | Nov-26 | Nov-26 r43 |
| RCT00024/2022-1 | SKY CITY-AMB- Res-IFM |  | 2 | Aug-26 | Aug-26 r50 |
| RCT00113/2026 | SuryaTej-SHO-Com-Staffing | 0 | 16 | Nov-26 | Nov-26 r65 |
| CT00009/2006-1 | WHEELS-PADI-O&M-Boiler |  | 5 | Jul-26 | July-2026 r62 |

## OP manager changes (38) and new OP managers (3)

| Code | Contract | Before | After | Name in sheet |
|---|---|---|---|---|
| CT00123/2025 | AL-ENR-Staffing-M/C Cleaning |  | Ganesh M (USF 989) | Ganeshmani |
| CT00025/2016-1 | COCACOLA-VVEDU-IFM-Utility | Sermadurai M (USF 004) | Uday Kumar B (USE 248) | Udaykumar |
| CT00013/2009 | CUMI-SPR-O&M-Boiler | Dhanush Hariharan D (USE 63848) | Sermadurai M (USF 004) | Sermadurai |
| CT00012/2009 | CUMI-SPR-Staffing Fitter | Dhanush Hariharan D (USE 63848) | Sermadurai M (USF 004) | Sermadurai |
| CT00036/2019 | DOOSAN-GMD-Staffing QC |  | Uday Kumar B (USE 248) | Udaykumar |
| CT00010/2006-1 | DOW-SPR-IFM-Utility | Dhanush Hariharan D (USE 63848) | Sermadurai M (USF 004) | Sermadurai |
| CT00011/2006 | DOW-SPR-Staffing Projets | Dhanush Hariharan D (USE 63848) | Sermadurai M (USF 004) | Sermadurai |
| CT00078/2022 | GESTAMP-SPR-IFM-Utility |  | Ganesh M (USF 989) | Ganeshmani |
| CT00096/2024 | KADIMI-SPR-Maint-PEM | Dhanush Hariharan D (USE 63848) | Sermadurai M (USF 004) | Sermadurai |
| CT00087/2023 | LUCAS TVS-PADI-Maint-Utility |  | Uday Kumar B (USE 248) | Udaykumar |
| CT00058/2021 | MUNO-CJ-HK | Dhanush Hariharan D (USE 63848) | Sermadurai M (USF 004) | Sermadurai |
| CT00057/2021 | MUNO-CJ-Staffing Fitter | Dhanush Hariharan D (USE 63848) | Sermadurai M (USF 004) | Sermadurai |
| CT00094/2024 | MUNO-CJ-Staffing R&D | Dhanush Hariharan D (USE 63848) | Sermadurai M (USF 004) | Sermadurai |
| CT00095/2024 | MUNO-CJ-Staffing Stores | Dhanush Hariharan D (USE 63848) | Sermadurai M (USF 004) | Sermadurai |
| CT00045/2020-1 | YAMAHA-VALLAM-Maint-PEM | Dhanush Hariharan D (USE 63848) | Sermadurai M (USF 004) | Sermadurai |
| CT00047/2020-1 | YAMAHA-VALLAM-Staffing FE | Dhanush Hariharan D (USE 63848) | Sermadurai M (USF 004) | Sermadurai |
| CT00119/2025 | YAMAHA-VALLAM-Staffing-CASTING SHOP | Dhanush Hariharan D (USE 63848) | Sermadurai M (USF 004) | Sermadurai |
| CT00059/2021 | RE-VALLAM-Staffing Dispatch | Purushothaman M (USF 926) | Vinothkumar | Vinothkumar |
| CT00135/2026 | PAC-KAEC-HMMME-HK-Tech Cleaning |  | Yoganandan | Yoganandan |
| CT00138/2026 | COCACOLA-PUNE-Maint-Utility | Sandesh Narayan Chavan (USE 65975) | Manoj Rajput | Manoj Rajput |
| CT00140/2026 | COCACOLA-SAU-Maint-Utility | Sandesh Narayan Chavan (USE 65975) | Manoj Rajput | Manoj Rajput |
| CT00144/2026 | India Piston-PER-Maint-PEM |  | Uday Kumar B (USE 248) | Udaykumar |
| CT00147/2026 | Yanmar-PON-WH-Maint-Utility |  | Uday Kumar B (USE 248) | Udaykumar |
| RCT00028/2022 | AKASH GANGA-PLL- Res-Utility |  | Rakesh Prabakaran (USE 8034) | Rakesh |
| RCT00091/2025 | CG ARISTO-ALA- Res-Utility |  | Dhanasekar (USE 62456) | Dhanasekar |
| RCT00065/2024 | CLOUD GRAZE-KKN- Res-IFM |  | Dhanasekar (USE 62456) | Dhanasekar |
| RCT00013/2021 | PLATINA-POR- Res-IFM | Dhanasekar (USE 62456) | Prakash P (USE 955) | Prakash |
| RCT00014/2021-1 | SHANTINIKETAN-ADKM- Res-IFM | Karthikeyan Manoharan (USE 12876) | Prakash P (USE 955) | Prakash |
| RCT00024/2022-1 | SKY CITY-AMB- Res-IFM |  | Karthikeyan K (USF 936) | Karthikeyan |
| RCT00103/2026 | DRA Skylantis-SHO- Res-IFM | Rakesh Prabakaran (USE 8034) | Manodeepan D (USE 5319) | Manodeepan |
| RCT00106/2026 | Diamond & Crystal-NVU- Res-IFM |  | Manodeepan D (USE 5319) | Manodeepan |
| RCT00105/2026 | TRINITY-THO-Res-IFM | Rakesh Prabakaran (USE 8034) | Manodeepan D (USE 5319) | Manodeepan |
| RCT00114/2026 | Orchids Spring-KTPM-Others HK |  | Prakash P (USE 955) | Prakash |
| RCT00113/2026 | SuryaTej-SHO-Com-Staffing | Rakesh Prabakaran (USE 8034) | Manodeepan D (USE 5319) | Manodeepan |
| CT00077/2022-2 | KANCHI-TBM-IFM-Utility | Uday Kumar B (USE 248) | Karthikeyan K (USF 936) | Karthikeyan |
| CT00009/2006-1 | WHEELS-PADI-O&M-Boiler |  | Uday Kumar B (USE 248) | Udaykumar |
| CT00046/2020-1-1 | YAMAHA-VALLAM-Staffing AL Shop | Dhanush Hariharan D (USE 63848) | Sermadurai M (USF 004) | Sermadurai |
| CT00170/2026 | RELIANCE-JAM-NEC-Maint-Utility |  | Manoj Rajput | Manoj Rajput |

| New OP manager | Name in sheet | Closest in the app |
|---|---|---|
| Vinothkumar | Vinothkumar | Purushothaman M (USF 926) (27%) |
| Yoganandan | Yoganandan | Ganesh M (USF 989) (29%) |
| Manoj Rajput | Manoj Rajput | Manodeepan D (USE 5319) (46%) |

## Sites without a customer (3)

| Site | Contract | Code | Sheet, row |
|---|---|---|---|
| Michilen | MICHILEN TYRES |  | Oct-26 r37 |
| DRA | DRA Trinity-SHO-Res-IFM |  | Aug-26 r17 |
| DRA | TRINITY-THO-Res-IFM |  | Sep-26 r15 |

## Contracts missing from the latest month (17): 0 from the month after

| Code | Contract | Last month | Last HC | Latest month of the file | 0 from |
|---|---|---|---|---|---|
| CT00123/2025 | AL-ENR-Staffing-M/C Cleaning | Jun-26 | 34 | Oct-26 | Jul-26 |
| CT00028/2017-1 | AL-SPR-FOUNDRY-Maint-PEM | May-26 | 67 | Oct-26 | Jun-26 |
| CT00036/2019 | DOOSAN-GMD-Staffing QC | May-26 | 3 | Oct-26 | Jun-26 |
| CT00078/2022 | GESTAMP-SPR-IFM-Utility | Jul-26 | 10 | Oct-26 | Aug-26 |
| CT00131/2026 | JOHNSON ELECTRIC-POOVAI-HK | Jul-26 | 15 | Oct-26 | Aug-26 |
| CT00087/2023 | LUCAS TVS-PADI-Maint-Utility | Jun-26 | 2 | Oct-26 | Jul-26 |
| CT00120/2025 | TAJ CORAMANDEL-NBK -Staffing | Jun-26 | 1 | Oct-26 | Jul-26 |
| CT00059/2021 | RE-VALLAM-Staffing Dispatch | Apr-26 | 50 | Oct-26 | May-26 |
| RCT00028/2022 | AKASH GANGA-PLL- Res-Utility | Aug-26 | 1 | Nov-26 | Sep-26 |
| RCT00091/2025 | CG ARISTO-ALA- Res-Utility | Jul-26 | 11 | Nov-26 | Aug-26 |
| RCT00065/2024 | CLOUD GRAZE-KKN- Res-IFM | Aug-26 | 12 | Nov-26 | Sep-26 |
| RCT00024/2022-1 | SKY CITY-AMB- Res-IFM | Aug-26 | 2 | Nov-26 | Sep-26 |
| RCT00112/2026 | The Classe-HYB-Others HOTO | Oct-26 | 0 | Nov-26 | Nov-26 |
| RCT00114/2026 | Orchids Spring-KTPM-Others HK | Oct-26 | 0 | Nov-26 | Nov-26 |
| CT00009/2006-1 | WHEELS-PADI-O&M-Boiler | Jul-26 | 5 | Oct-26 | Aug-26 |
| NOCODE/DRA-TRINITY-SHO-RES-IFM | DRA Trinity-SHO-Res-IFM | Aug-26 | 4 | Nov-26 | Sep-26 |
| NOCODE/TRINITY-THO-RES-IFM | TRINITY-THO-Res-IFM | Sep-26 | 11 | Nov-26 | Oct-26 |

## App contracts not in the workbooks (36): closed

| Code | Contract | Site | OP manager | HC | After the load |
|---|---|---|---|---|---|
| CT_EXT_217 | Adroit-IFM | Adroit Artistica Apartment Owners Association | Dhanasekar (USE 62456) |  | Closed |
| CT_EXT_216 | Baashyam-IFM | Baashyam Cloud | Dhanasekar (USE 62456) |  | Closed |
| CT_EXT_218 | DLF Garden City-IFM | DLF Garden City | Rakesh Prabakaran (USE 8034) |  | Closed |
| CT00155/2006 | DOW-SPR-IFM-Utility EHS | Dow Chemical Pvt Ltd | Dhanush Hariharan D (USE 63848) |  | Closed |
| CT00153/2006 | DOW-SPR-IFM-Utility Logistics | Dow Chemical Pvt Ltd | Dhanush Hariharan D (USE 63848) |  | Closed |
| CT00154/2006 | DOW-SPR-IFM-Utility Production | Dow Chemical Pvt Ltd | Dhanush Hariharan D (USE 63848) |  | Closed |
| RCT00107/2023 | RESIDENCY EMBASSY-PER-Res-Staffing | Embassy Residency - Perumbakkam |  |  | Closed |
| RCT00109/2023 | TEMPLE BAY-KOV-Res-Staffing Painter | GRT Hotels - Temple Bay |  |  | Closed |
| CT_EXT_219 | Heritage RSL Talkies-IFM | Heritage RSL Talkies - Pannaiyur | Rakesh Prabakaran (USE 8034) |  | Closed |
| CT_EXT_214 | HFL-Ennore-IFM | Hinduja Foundries - Ennore | Ganesh M (USF 989) |  | Closed |
| CT_EXT_215 | HFL-SPR-IFM | Hinduja Foundries - SPR | Sermadurai M (USF 004) |  | Closed |
| RCT00108/2024 | PANCHASHEEL-AMB-Res-HK | Kochar Panchsheel Apartment |  |  | Closed |
| CT00161/2025 | ZF WIND POWER-CBE-Maint-PEM ATP | ZF Wind Power - Coimbatore | Sermadurai M (USF 004) |  | Closed |
| CT00159/2025 | ZF WIND POWER-CBE-Maint-PEM Casting | ZF Wind Power - Coimbatore | Sermadurai M (USF 004) |  | Closed |
| CT00166/2025 | ZF WIND POWER-CBE-Maint-PEM CC | ZF Wind Power - Coimbatore |  |  | Closed |
| CT00167/2025 | ZF WIND POWER-CBE-Maint-PEM CG | ZF Wind Power - Coimbatore |  |  | Closed |
| CT00164/2025 | ZF WIND POWER-CBE-Maint-PEM Data | ZF Wind Power - Coimbatore | Sermadurai M (USF 004) |  | Closed |
| CT00160/2025 | ZF WIND POWER-CBE-Maint-PEM Gear | ZF Wind Power - Coimbatore | Sermadurai M (USF 004) |  | Closed |
| CT00162/2025 | ZF WIND POWER-CBE-Maint-PEM HT | ZF Wind Power - Coimbatore | Sermadurai M (USF 004) |  | Closed |
| CT00163/2025 | ZF WIND POWER-CBE-Maint-PEM IA | ZF Wind Power - Coimbatore | Sermadurai M (USF 004) |  | Closed |
| CT00165/2025 | ZF WIND POWER-CBE-Maint-PEM Project | ZF Wind Power - Coimbatore | Sermadurai M (USF 004) |  | Closed |
| HO_INTERNAL | Head Office Internal | Head Office |  |  | Closed |
| CT00168/2026 | BAETTR-GPD-Maint-Utility Technical | BAETTR-GPD |  |  | Closed |
| CT00169/2025 | JOHNSON ELECTRIC-SPR-Maint-Utility | JOHNSON ELECTRIC-SPR |  |  | Closed |
| CT00149/2026 | M&M-CYYR-MSPT-Staffing | M&M-CYYR-MSPT | Karthikeyan K (USF 936) | 36 | Closed |
| RCT00110/2024 | MAHINDRA WC-SENG-Com-IFM Admin | MAHINDRA WC |  |  | Closed |
| RCT00111/2024 | MAHINDRA WC-SENG-Com-IFM Pest | MAHINDRA WC |  |  | Closed |
| CT00145/2026 | Michelin-GPD-Maint-Utility | Michelin-GPD | Ganesh M (USF 989) | 6 | Closed |
| CT_EXT_220 | MRV-Cheyyar-IFM | MRV-Cheyyar | Karthikeyan K (USF 936) |  | Closed |
| CT00156/2025 | MSIL-BHRJ-Maint-Utility BODY | MSIL-BHRJ |  |  | Closed |
| CT00157/2025 | MSIL-BHRJ-Maint-Utility PS | MSIL-BHRJ |  |  | Closed |
| CT00152/2021 | MUNO-CJ-HK Consumables | MUNO-CJ |  |  | Closed |
| CT00142/2026 | Nelcast-PON-Maint-PEM | Nelcast-PON | Uday Kumar B (USE 248) | 10 | Closed |
| CT00136/2026 | PAC-KAEC-PAILANT-HK-Tech Cleaning | PAC-KAEC-PAILANT |  |  | Closed |
| CT_GEN_221 | surya Tej-IFM | surya Tej | Manodeepan D (USE 5319) |  | Closed |
| CT00151/2026 | Weber-TRL-Maint-Utility | Weber-TRL |  |  | Closed |

## Issues (15)

| Type | Count |
|---|---|
| Contract number repeated | 5 |
| No contract number | 5 |
| No approved headcount | 1 |
| Row ignored | 3 |
| Month taken from the sheet name | 1 |

Every issue with file, sheet and row is in the Excel report, sheet "Issues".

## To check before applying

1. The 3 "Did you mean" matches above.
2. Residential sheet "Nov-26": The Month column says 2026-10, but sheet "Oct-26" is that month: taken as 2026-11 from the sheet name. It has no Consolidated figure yet, so it cannot be reconciled.
3. Closing a contract removes it from every month's budget, including Feb-26 and Mar-26 (the "before FY" rows above).
4. Closed contracts that still have a headcount in the app: CT00149/2026 M&M-CYYR-MSPT-Staffing (36), CT00145/2026 Michelin-GPD-Maint-Utility (6), CT00142/2026 Nelcast-PON-Maint-PEM (10).
5. HO_INTERNAL "Head Office Internal" is not a billed contract but is closed too under the decision. If head office requests use it, set it back to Active on the Contracts page after the load.
