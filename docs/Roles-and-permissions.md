# Roles and permissions (v4.4.3)

Five built-in roles. What each role may do is a **permission matrix stored in the data** (Admin > Roles & permissions),
so it can be changed without a new release. The server checks the permission on every API call (403 otherwise) and
cuts every list to the user's sites; the menu, routes, home page cards, global search and shortcuts are built from the
same permissions, so a page a role cannot use is not shown anywhere (a deep link lands on the home page).

## The roles

| Role | Scope | In short |
|---|---|---|
| **Admin** | all sites | Everything: approvals, masters, budgets, users, roles, settings, imports, audit, reports |
| **Store Manager** (new in v4.1) | all sites | The stores: accepts and processes requests, creates, dispatches and delivers DCs, receives returns and goods (GRN), raises POs (also from the reorder list or the Stock selection), stock counts and adjustments, sees stock, register, reorder list and stock reports, manages the Outbox, imports employees from Excel (v4.3.0). No users, settings, budgets or other imports |
| **Help Desk** | all sites | Takes requests and makes DCs: accepts and processes requests, raises requests for sites, creates and dispatches DCs. **Sees no stock and no prices** |
| **Shift Incharge / Supervisor** | assigned sites | Raises requests, follows status and documents, acknowledges DC receipt (date, receiver, signed copy), raises returns, sees the site's issues and employees. No stock, no values, no other sites |
| **HR Recruiter** | assigned sites | Adds and maintains employees and new joiners (sizes, joining date), imports them from Excel for their own sites (v4.3.0), raises new-joiner requests, follows them, sees employee issue history and entitlement. No stock, no money |

**Assigned sites** (the user's *access scope*, Users page) = the sites picked for the user, plus every site of the
customers picked, plus every site whose **Segment, Business unit or Region** is picked (v4.3.0; a site's value is its
own or, when blank, its customer's), plus every site of the linked OP manager. The user form shows the number of sites
this gives as you edit it. A user of an assigned-sites role with nothing linked **sees nothing** (no requests, DCs,
employees or budgets of any site); the Users list marks such users with a red chip *No sites assigned: sees nothing*
and a banner. Roles with scope *All sites* (Admin, Store Manager, Help Desk) ignore the access scope.

The user-site mapping can be loaded in bulk from Excel (Users > **User-site mapping (Excel)**, Admin only): one row per
user with sites, customers, Segment / BU / Region and OP manager, with preview and undo.

**Approver**: any user can be marked *Approver* (Users page). An approver may approve or reject requests of their sites.
Admins always can.

## Stock visibility (v4.1)

Only roles with the permission **stock.view** see inventory. By default that is **Admin and Store Manager**.
Everyone else sees no on-hand, available, on-order or reserved quantities, no stock value, no reorder levels, no
"short" red boxes and no item prices or values, anywhere:

- the request form shows the size boxes only (no "Stk:", no red, no blocking text); a request larger than the stock is
  accepted and the Store Manager reviews it
- Stock, Register, Stock count, Reorder, Adjustment and the inventory budget are not in the menu and their API routes
  answer 403
- Items, Dashboard, Reports, global search, Excel exports, PDFs, mails, notifications and reminders leave the stock
  figures out; the reorder digest and vendor PO mails are not listed
- a DC that needs more than the stock is refused with exactly: **Insufficient stock, Store Manager will review**
  (no item, quantity or available figure)

This is enforced by the server: every API answer to a user without stock.view passes through a filter that removes the
stock fields (on hand, available, committed, on order, reserved, reorder level / quantity, stock value, stock status,
low-stock lists), and exports drop those columns. An automated test signs in as each role and scans every API answer
for stock fields (`scripts/api-test-v41.mjs`).

## Default matrix

| Permission | Admin | Store Manager | Help Desk | Supervisor | HR |
|---|:-:|:-:|:-:|:-:|:-:|
| dashboard.view (management dashboard) | ✓ | | | | |
| **stock.view** (see inventory anywhere) | ✓ | ✓ | | | |
| stock.export / register.view / reorder.view | ✓ | ✓ | | | |
| reorder.create (raise POs from ROL) | ✓ | ✓ | | | |
| adjustments.view / adjustments.create (incl. stock count) | ✓ | ✓ | | | |
| requests.view / requests.create | ✓ | ✓ | ✓ | ✓ | ✓ |
| requests.process (accept, issue) / requests.export | ✓ | ✓ | ✓ | | |
| requests.approve | ✓ | | | (approver flag) | |
| deliveries.view | ✓ | ✓ | ✓ | ✓ | |
| deliveries.create (create, dispatch, deliver) / deliveries.export | ✓ | ✓ | ✓ | | |
| deliveries.acknowledge | ✓ | | | ✓ | |
| returns.view / returns.create | ✓ | ✓ | ✓ | ✓ | |
| returns.receive | ✓ | ✓ | | | |
| purchases.view / purchases.create / purchases.receive (GRN) | ✓ | ✓ | | | |
| items.view | ✓ | ✓ | ✓ | ✓ | ✓ |
| items.edit / items.price | ✓ | | | | |
| sites.view | ✓ | ✓ | ✓ | | |
| vendors.view | ✓ | ✓ | | | |
| sites.edit (customers, sites, contracts, OP managers, Segment / BU / Region; their Excel imports), vendors.edit | ✓ | | | | |
| employees.view | ✓ | ✓ | ✓ | ✓ | ✓ |
| employees.edit | ✓ | | | | ✓ |
| employees.import (Excel import on the Employees page, own scope; v4.3.0) | ✓ | ✓ | | | ✓ |
| reports.view | ✓ | ✓ | | | |
| budgets.view | ✓ | | | | |
| amounts.view (rates, values anywhere) | ✓ | ✓ | | | |
| documents.view / documents.upload | ✓ | ✓ | ✓ | ✓ | ✓ |
| mails.view (own mails) | ✓ | ✓ | ✓ | ✓ | ✓ |
| mails.manage (Outbox) | ✓ | ✓ | | | |
| import.manage, audit.view | ✓ | | | | |
| users.manage, settings.manage | Admin only, cannot be given to another role | | | | |

Reminders are for everyone; each reminder is shown to the roles that can act on it and only for their sites. The
reorder and inventory budget reminders need stock.view.

## Sign-in

- Everyone signs in with the role on their account. Since v4.2.0 the sign-in page shows the box **Sign in to preview a
  role (administrators)** openly: an administrator picks a role there and signs in with the admin account; the app then
  opens as that role, read-only, with an orange banner **Previewing as <role>, read-only**, a box to switch to another
  role, a **Role rights** button and **Exit preview**. A role sent by any other account is ignored by the server: the
  user signs in with their own role and a short notice says so.
- **Check role rights** (sign-in page, v4.2.0): a read-only matrix of roles × pages (the menu) and key actions (see
  stock, see amounts, approve, dispatch, acknowledge, receive returns, PO / GRN, adjustments, employees, masters,
  rates, export, uploads, admin). It needs no sign-in and shows no data: it comes from `GET /api/auth/role-rights`,
  which returns only the permission list and each role's name, scope, description and permissions (no users, sites
  or figures). A toggle shows every single permission instead.
- Sessions survive a restart of the app. The sessions file (`data/.sessions.json`) holds only an HMAC-SHA256 key of
  each session, made with a server secret (`SESSION_SECRET`, or a random secret kept in `data/.session-secret`), never
  the session token itself. Changing a password ends that user's other sessions.

## Changing it

- **Roles & permissions** page: tick / untick per role, set the scope (all / assigned sites), edit the role text,
  add a role (copy of an existing one), delete an unused custom role, reset the built-in roles to these defaults.
  A change applies on the user's next request. Giving a role **stock.view** shows it the inventory everywhere.
- **View as (preview)**: an admin can see the app exactly as a role (menus, pages, data, amounts, stock) from the box
  at the bottom of the menu or the sign-in page. The preview is read-only.
- **Preview as this user** (v4.3.0, Users page, per row or in the user form): an admin sees the app exactly as one
  user sees it: that user's role **and** access scope (their sites only). The banner reads *Previewing as <name>
  (<role>), read-only* with a *Back to* button. The server treats every request in the preview as read-only, and the
  preview shows the saved settings, so save a scope change first.
- **Roles & permissions > Role rights matrix** (v4.2.0): the same read-only matrix as on the sign-in page, with **Excel**
  export and **Print**, so the rights can be reviewed or filed without opening each role.
- Every change to roles and users is in the Audit log.

## Upgrade from v4.3 (automatic, schema 7)

- No new permission and no role change. The v4.4.0 tools use the existing rights:
  - **sites.edit** (Admin by default): Masters > Billing workbook (preview, apply, undo its own loads), the contract
    Timeline tab (edit months), Import timeline; Settings > Budget rates needs the Settings right (Admin).
  - **sites.view / sites.edit / budgets.view**: see a contract's timeline and export it to Excel.
  - Rates and budgets are amounts: roles without the amounts view see headcounts but no rate or budget columns.
- Billing values, payroll and GP% from the workbooks are never stored, so no role can see them in the app.
- Stock visibility rules unchanged (the role stock-field tests pass).

## Upgrade from v4.2 (automatic, schema 6)

- **HR Recruiter** and **Store Manager** get the new permission **employees.import** (Admin has everything). It can be
  given to or taken from any role on the Roles page.
- Every user gets empty Segment / Business unit / Region scope lists, so no one's scope changes at the upgrade.
- No other permission changes; the stock hiding rules are unchanged.

## Upgrade from v4.0 (automatic, schema 5)

- The role **Store Manager** is added with the defaults above.
- **Help Desk** is reset to its new defaults: it keeps request handling and DC creation and loses every stock right,
  purchases, returns receiving and amounts.
- Any stock right that an admin had given to another role (Supervisor, HR, custom roles) is removed; it can be given
  back on the Roles page.
- **Users keep their role.** Move the storekeeper(s) from Help Desk to **Store Manager** on the Users page.
- Store Manager is added to the reminder digest.

## Migration from v3

| v3 role | v4.1 role |
|---|---|
| Admin | Admin |
| Storekeeper | Store Manager |
| Operations Manager | Shift Incharge / Supervisor, marked Approver, keeps its OP manager link |
| Requester | Shift Incharge / Supervisor (link the user's sites on the Users page after the upgrade) |
