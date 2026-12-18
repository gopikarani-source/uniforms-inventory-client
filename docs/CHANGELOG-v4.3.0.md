# Uniforms Inventory v4.3.0 (5 Dec 2026)

Built on v4.2.0. **Data change: schema 5 → 6**, applied automatically on the first start. The data was backed up first
(`data/backups/db-before-v4.3.0-2026-12-05.json` before the work started, and `data/backups/db-before-schema6-2026-12-05.json`
written by the app at the upgrade). Source backup: `_backup_v4.2.0`. The Antigravity app was not changed. The stock
hiding and the role rules from v4.1 / v4.2 are unchanged. Before and after screenshots (1366×768 and phone 390×844) are in
`docs/screenshots-v4.3.0`: `before-*` is v4.2.0 on the pre-upgrade data, `after-*` is v4.3.0.

## Upgrade (schema 6)

- **Contracts master**: built from the contracts that used to live inside each site, with the same codes, headcounts,
  budgets and OP managers. On the live data that gave 220 contracts. One code found on two sites
  (`CT00140/2026`) became one contract covering both sites, and each site keeps its own headcount. The sites still
  show their contracts (a projection of the master), so budgets, DCs and reports give the same figures as before.
  The migration test confirms that the budgets match before and after.
- **Customers and sites** get the fields Segment, Business unit and Region. They start blank and are shown as
  *Not set* until filled.
- **Users** get access-scope lists for Segment, Business unit and Region. They start empty, so nobody's scope changes.
- The new permission **employees.import** goes to HR Recruiter and Store Manager; Admin has every permission.

## 1. Employees: Excel import

- A new **Import employees** button on the Employees page, for Admin, HR Recruiter and Store Manager
  (permission `employees.import`).
- **Download template** gives these columns: Emp ID, Name, Site, Designation, Gender, Phone, Joining date, Status,
  and Shirt / Pant / T-shirt / Shoe sizes. A Notes sheet explains each column.
- **Preview** before anything is saved:
  - errors are listed by row number;
  - site names are matched to the user's own sites, with *Did you mean…* suggestions for typing mistakes (fuzzy
    match), and you can pick a suggestion and check again;
  - a site outside the user's scope is refused.
- **Duplicates by Emp ID**: choose *Update them* or *Skip them*.
- The whole file is saved as **one batch**, and the Recent imports list in the dialog can **Undo** it. An HR user
  sees and undoes only their own employee imports.
- Fix: the misspelt site name in the preview was blank for users without `amounts.view` (HR). The server removes
  every `value` key for those users, so the preview now also sends the name as `text`.

## 2. Masters as tabs, and the new Contracts master

- **One tab bar on every master page**: Customers, Sites, Contracts, OP managers, Vendors and Items, each with a
  count. Only the tabs the user may edit are shown, and each page keeps its own address.
- The new **Contracts** page (menu *Masters > Contracts*) has these fields: code, name, customer, sites, OP manager,
  start, end, approved PO headcount, rate per head (default ₹250 a month), PO number and status
  (Active / On hold / Expired / Closed).
  - **Budget = headcount × rate.** A site's share is its own headcount × rate.
  - Cards: Active contracts, Approved headcount, Monthly budget, and Ending in 60 days (each card filters the list
    when clicked).
  - Filters: status chips, customer, OP manager, and Segment / BU / Region.
  - The edit form splits the headcount between the sites. Contracts can be closed or deleted.
  - **Import from Excel** for contracts, with a template, preview, Update or Skip by code, and undo. The Sites
    column accepts a comma-separated list.
- **Links between the masters**: customer → sites → contracts. A customer opens with tabs for its sites and
  contracts; a site shows its contracts with the rate and a link to the Contracts master; the Contracts list
  links to its customer and sites.
- **Customers** and **Sites** can also be loaded from Excel (with templates that include Segment, Business unit and
  Region).

## 3. Segment, Business unit and Region

- **On customers and sites.** A site **inherits** its customer's values unless the site sets its own (an
  override). The Sites list shows the effective value, with a tooltip saying whether it is inherited or the site's
  own.
- Empty values show as **Not set**.
- A **Missing Segment / BU / Region** card on Customers is the data-quality check. It opens the list of gaps and the
  **one-time helper**: the helper suggests values from the contract workbooks, and an administrator ticks which
  suggestions to apply. Nothing is applied automatically.
- **Filters** (multi-select, with *Not set* as an option) on:
  - Reports (all four tabs);
  - Dashboard;
  - Budgets, Requests, Deliveries, Returns and the Stock register;
  - Sites and Contracts.
  - The server applies them (`seg`, `bu`, `region`, `cust`, `site`, `contract` in the address), so the
    figures, cards, drill-downs and **Excel exports** follow the filters.
  - Purchases and the vendor-wise report are company-wide; they are not tied to a site.
- **Active filter chips** (each with an × to remove it) and **Reset** on every page that has these filters.

## 4. Budgets: filters

- New filters: **Fiscal year** (April to March), **Customer**, **Site**, **Contract**, Segment / BU / Region,
  plus the existing OP manager, month range and Group by.
- **Status chips**: All, Over, Near and Within, each with its count. The *Over / near limit* card toggles the Over
  filter.
- Chips for every active filter, plus Reset.
- **Every filter is kept in the address**, so a reload, a shared link or the browser Back button brings the same
  view back.
- Cards, drill-downs, **Print** and **Export** use the same filters. Fixed: the drill-down from the *Actual* card
  ignored the filters.

## 5. Roles and users: access scope

- **Roles** page:
  - The note explains All sites vs Assigned sites and links to **Assign sites to users →**, which opens Users
    filtered to assigned-scope users. The same link appears under each Assigned-sites role.
  - Each role's user count links to the list of those users.
- **Users** page:
  - The **Access scope** section of the user form covers sites, customers, **Segment / Business unit / Region**
    and OP manager, with a live count of the sites this gives.
  - Help text explains *All sites* roles vs *Assigned sites* roles.
  - In the list, each assigned-scope user shows a chip such as **12 sites**, or the red warning
    **No sites assigned: sees nothing**. A banner names the active users with no sites and has a
    *Show them* button.
  - Role counts at the top filter the list by role, and scope chips (All / Assigned / No sites) filter it by scope.
  - **Preview as this user** (in the user form and as *Preview* in each row) opens the app exactly as that user
    sees it: their role, their sites and their scope. It is read-only, with an orange banner naming the user and a
    *Back to …* button. The server answers every preview request read-only.
  - **User-site mapping (Excel)**: a bulk import of which user looks after which sites, customers, Segment / BU /
    Region and OP manager, with preview and undo. Admin only.

## 6. Stock and other lists

- **Cards and chips toggle.** Clicking an active card or chip again clears that filter (Stock, Reorder, Budgets,
  Requests, Deliveries, Returns, Employees, Contracts, Users). An active card shows *Filter on · click to clear*.
- **Stock status chips**: All, In stock, Low, Out and Needs reorder, each with its count.
- **Row selection on Stock**: tick rows (or tick the header to select all the rows shown).
  - **Show selected only** lists just the ticked rows.
  - A **selection bar** shows the number of SKUs, pieces on hand and the suggested order quantity. Its buttons:
    - **Raise PO** opens a new purchase order with those items and the suggested quantities;
    - **Add to reorder** opens the Reorder list limited to those SKUs, with a note for any SKU that is not at its
      reorder level;
    - **Export selected** downloads an Excel file;
    - **Clear** empties the selection.
- **Filters no longer stick.** Opening a list page from the menu now opens it clean, and the browser **Back** button
  brings the previous filters back (filters live only in the address). This applies to every list page.
- The **ledger drawer** on Stock no longer blocks the page: the list stays usable and clickable while it is open.

## Tests

- `npm test`: unit tests pass; migration 5 paths, 0 failed (v4.2 → v4.3 on the real backup: 220 contracts, every
  site contract kept, budgets unchanged); API 327 passed, 0 failed; SharePoint 34 passed, 0 failed.
- `scripts/api-test-v43.mjs` (run inside `test:api`) covers:
  - contracts CRUD and budgets (30 HC × ₹300 = ₹9,000; site share 20 × 300 = ₹6,000);
  - inheritance and overrides of Segment / BU / Region, and the org filters on budgets, requests and DCs;
  - helper permissions;
  - HR employee import: template, fuzzy suggestion, scope, skip and update, undo;
  - contracts import and undo, and the customers template;
  - user scope by region, the empty-scope warning and preview-as-user being read-only;
  - no stock fields for Help Desk or HR.
- `node scripts/ui-check-v43.mjs after` (Playwright with Microsoft Edge, on a copy of the data): **117 checks passed,
  0 failed, no page errors**, covering items 1 to 6, stock hiding for Help Desk, Supervisor and HR, and no
  sideways scrolling on a phone. `node scripts/ui-check-v43.mjs before` takes the v4.2.0 screenshots from
  `_backup_v4.2.0`.
