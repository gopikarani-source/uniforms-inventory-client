// v4 roles and permissions. The permission matrix lives in the data (settings.roles), so an admin can change what a
// role may do, add a role, or reset to these defaults. The server checks a permission on every route (app.js `need`),
// and the UI builds its menu, routes, dashboard cards and search from the same list (GET /api/auth/me -> perms).
//
// Scope: a role is either "all" (sees every site) or "assigned" (sees only the sites linked to the user: the sites
// picked on the Users page, every site of the customers picked there, the sites of a linked OP manager and, from v4.3.0,
// every site whose effective Segment, Business unit or Region is one picked there).

import { siteClass } from './contracts.js';

export const ROLE = { ADMIN: 'Admin', STORE: 'Store Manager', HELPDESK: 'Help Desk', SUPERVISOR: 'Shift Incharge / Supervisor', HR: 'HR Recruiter' };
export const BUILT_IN_ROLES = Object.values(ROLE);

// v4.1: inventory is visible only to roles holding "stock.view" (default: Admin and Store Manager). Without it the
// server strips every stock field from every answer (security.js redactStock) and shortage errors carry no numbers.
export const STOCK_PERMS = ['stock.view', 'stock.export', 'register.view', 'reorder.view', 'reorder.create', 'adjustments.view', 'adjustments.create'];

// [group, key, label]
export const PERMISSIONS = [
  ['Home', 'dashboard.view', 'Full management dashboard (KPIs, budgets, charts)'],
  ['Stock', 'stock.view', 'See inventory: on hand, available, on order, reorder levels, stock value (everywhere: pages, request form, exports, mails, errors)'],
  ['Stock', 'stock.export', 'Export stock to Excel'],
  ['Stock', 'register.view', 'Stock register'],
  ['Stock', 'reorder.view', 'Reorder (ROL) list'],
  ['Stock', 'reorder.create', 'Raise purchase orders from the reorder list'],
  ['Stock', 'adjustments.view', 'See adjustments'],
  ['Stock', 'adjustments.create', 'Post adjustments and physical stock counts'],
  ['Requests', 'requests.view', 'See requests (own scope)'],
  ['Requests', 'requests.create', 'Raise and edit requests'],
  ['Requests', 'requests.process', 'Accept and process requests (stores / help desk)'],
  ['Requests', 'requests.approve', 'Approve or reject requests'],
  ['Requests', 'requests.export', 'Export requests to Excel'],
  ['Deliveries', 'deliveries.view', 'See delivery challans (own scope)'],
  ['Deliveries', 'deliveries.create', 'Create, dispatch and mark DCs delivered'],
  ['Deliveries', 'deliveries.acknowledge', 'Acknowledge receipt of a DC at site'],
  ['Deliveries', 'deliveries.export', 'Export DCs to Excel'],
  ['Returns', 'returns.view', 'See returns (own scope)'],
  ['Returns', 'returns.create', 'Raise a return from site'],
  ['Returns', 'returns.receive', 'Receive returns into the stores'],
  ['Purchasing', 'purchases.view', 'See purchase orders and goods receipts'],
  ['Purchasing', 'purchases.create', 'Create, order, mail and cancel purchase orders'],
  ['Purchasing', 'purchases.receive', 'Record goods receipts (GRN)'],
  ['Masters', 'items.view', 'See the item master'],
  ['Masters', 'items.edit', 'Add, edit and deactivate items, categories and size sets'],
  ['Masters', 'items.price', 'Change rates and prices (items and document lines)'],
  ['Masters', 'sites.view', 'See sites and customers'],
  ['Masters', 'sites.edit', 'Edit sites, customers and OP managers'],
  ['Masters', 'vendors.view', 'See vendors'],
  ['Masters', 'vendors.edit', 'Edit vendors'],
  ['People', 'employees.view', 'See employees and their issue history (own scope)'],
  ['People', 'employees.edit', 'Add and maintain employees and new joiners'],
  ['People', 'employees.import', 'Import employees and new joiners from Excel (own scope; v4.3.0)'],
  ['Insights', 'budgets.view', 'Budgets and billing'],
  ['Insights', 'reports.view', 'Reports'],
  ['Insights', 'amounts.view', 'See rates, values and amounts on screen, exports and PDFs'],
  ['Documents', 'documents.view', 'Documents tab and document trail'],
  ['Documents', 'documents.upload', 'Upload attachments (signed DC, photos)'],
  ['Mail', 'mails.view', 'See own mails (sent by or to the user)'],
  ['Admin', 'mails.manage', 'Outbox: edit, send and discard every mail'],
  ['Admin', 'import.manage', 'Data import'],
  ['Admin', 'audit.view', 'Audit log'],
  ['Admin', 'users.manage', 'Users, roles and permissions (Admin only)'],
  ['Admin', 'settings.manage', 'Settings (Admin only)'],
];
export const ALL_PERMS = PERMISSIONS.map((p) => p[1]);
// never granted to a non-Admin role, so an admin cannot lock themselves out or hand out the keys by mistake
export const ADMIN_ONLY = ['users.manage', 'settings.manage'];

export const ROLE_HELP = {
  [ROLE.ADMIN]: 'Everything: approvals, masters, budgets, users, settings, imports and reports.',
  [ROLE.STORE]: 'Stores. Sees and runs the inventory: processes requests, creates and dispatches DCs, receives returns, stock and stock counts, reorder list, purchase orders and goods receipts, the outbox and stock reports. No budgets, users, settings or imports.',
  [ROLE.HELPDESK]: 'Help desk. Receives and processes requests, raises requests for sites and creates and dispatches DCs. Sees no inventory (no stock, reorder levels or values). No budgets, users, settings, imports or price changes.',
  [ROLE.SUPERVISOR]: 'Shift incharge or site supervisor. Own sites only: raises requests, tracks status and documents, acknowledges DC receipt, raises returns, sees the site\'s issues and employees. No stock values, no other sites.',
  [ROLE.HR]: 'HR recruiter. Adds and maintains employees, raises new-joiner uniform requests with sizes and joining date, follows their status, sees employee issue history and entitlement. No stock and no money.',
};

export const DEFAULT_ROLE_PERMS = {
  [ROLE.STORE]: [
    'stock.view', 'stock.export', 'register.view', 'reorder.view', 'reorder.create', 'adjustments.view', 'adjustments.create',
    'requests.view', 'requests.create', 'requests.process', 'requests.export',
    'deliveries.view', 'deliveries.create', 'deliveries.export',
    'returns.view', 'returns.create', 'returns.receive',
    'purchases.view', 'purchases.create', 'purchases.receive',
    'items.view', 'sites.view', 'vendors.view', 'employees.view', 'employees.import', 'amounts.view', 'reports.view',
    'documents.view', 'documents.upload', 'mails.view', 'mails.manage',
  ],
  [ROLE.HELPDESK]: [
    'requests.view', 'requests.create', 'requests.process', 'requests.export',
    'deliveries.view', 'deliveries.create', 'deliveries.export',
    'returns.view', 'returns.create',
    'items.view', 'sites.view', 'employees.view',
    'documents.view', 'documents.upload', 'mails.view',
  ],
  [ROLE.SUPERVISOR]: [
    'requests.view', 'requests.create', 'deliveries.view', 'deliveries.acknowledge', 'returns.view', 'returns.create',
    'items.view', 'employees.view', 'documents.view', 'documents.upload', 'mails.view',
  ],
  [ROLE.HR]: ['requests.view', 'requests.create', 'items.view', 'employees.view', 'employees.edit', 'employees.import', 'documents.view', 'documents.upload', 'mails.view'],
};
export const DEFAULT_ROLE_SCOPE = { [ROLE.ADMIN]: 'all', [ROLE.STORE]: 'all', [ROLE.HELPDESK]: 'all', [ROLE.SUPERVISOR]: 'assigned', [ROLE.HR]: 'assigned' };

export function defaultRoles() {
  return BUILT_IN_ROLES.map((name) => ({
    name, builtIn: true, scope: DEFAULT_ROLE_SCOPE[name], help: ROLE_HELP[name],
    perms: name === ROLE.ADMIN ? ['*'] : [...DEFAULT_ROLE_PERMS[name]],
  }));
}

// v3 role -> v4 role
export const V3_ROLE_MAP = { Admin: ROLE.ADMIN, Storekeeper: ROLE.STORE, 'Operations Manager': ROLE.SUPERVISOR, Requester: ROLE.SUPERVISOR };

export const rolesOf = (db) => (db.settings.roles?.length ? db.settings.roles : defaultRoles());
export const roleNames = (db) => rolesOf(db).map((r) => r.name);
export const roleDef = (db, name) => rolesOf(db).find((r) => r.name === name) || null;

/** the permissions a role has (Admin: all) */
export function permsOfRole(db, name) {
  if (name === ROLE.ADMIN) return new Set(ALL_PERMS);
  const r = roleDef(db, name);
  return new Set((r?.perms || []).filter((p) => ALL_PERMS.includes(p) && !ADMIN_ONLY.includes(p)));
}

/** effective role of a request: an Admin may preview another role ("View as"), read-only */
export function effectiveRole(user, viewAs) {
  if (user?.role === ROLE.ADMIN && viewAs && viewAs !== ROLE.ADMIN) return viewAs;
  return user?.role;
}

export function permsOf(db, user, viewAs) {
  const role = effectiveRole(user, viewAs);
  const set = permsOfRole(db, role);
  // a user flagged "approver" (for example a migrated OP manager) may approve requests in their scope
  if (user?.approver && role === user.role) set.add('requests.approve');
  return set;
}
export const can = (perms, ...keys) => keys.some((k) => perms.has(k));

/** sites a user may see: null = all */
export function siteScope(db, user, viewAs) {
  const role = effectiveRole(user, viewAs);
  if (role === ROLE.ADMIN) return null;
  const def = roleDef(db, role);
  if ((def?.scope || 'assigned') === 'all') return null;
  if (role !== user.role) return null; // admin preview: show all data with the role's menus
  const ids = new Set(user.siteIds || []);
  const custs = new Set(user.customerCodes || []);
  const om = user.opManagerId ? db.opManagers.find((o) => o.id === user.opManagerId)?.name : null;
  const segs = new Set(user.segments || []), bus = new Set(user.businessUnits || []), regs = new Set(user.regions || []);
  const byClass = segs.size || bus.size || regs.size;
  const custByCode = byClass ? new Map((db.customers || []).map((c) => [c.code, c])) : null;
  for (const s of db.sites) {
    if (custs.has(s.customerCode)) ids.add(s.id);
    if (om && (s.opManager === om || (s.contracts || []).some((c) => c.opManager === om))) ids.add(s.id);
    if (byClass && s.active !== false) {
      // every chosen dimension must match (e.g. Segment Residential AND Region TN)
      const k = siteClass(db, s, custByCode);
      if ((!segs.size || segs.has(k.segment)) && (!bus.size || bus.has(k.businessUnit)) && (!regs.size || regs.has(k.region))) ids.add(s.id);
    }
  }
  return ids;
}
