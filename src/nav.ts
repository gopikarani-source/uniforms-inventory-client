// The one list of pages: the menu, the route guards, the breadcrumbs, global search and the role home pages all read
// it, so a page a role cannot use is hidden everywhere (and the server answers 403 if it is called anyway).
import {
  IconLayoutDashboard, IconBell, IconPackages, IconBook, IconRefreshAlert, IconChecklist, IconClipboardList, IconTruckDelivery, IconArrowBackUp,
  IconShoppingCart, IconAdjustmentsHorizontal, IconClipboardCheck, IconFiles, IconShirt, IconUsersGroup, IconBuildingSkyscraper, IconBuildingStore,
  IconUsers, IconReportMoney, IconChartBar, IconUserShield, IconLock, IconMailForward, IconMail, IconFileSpreadsheet, IconHistory, IconSettings, IconHome, IconFileText } from '@tabler/icons-react';
import type { Badges } from './data';

export interface PageDef {
  path: string;
  label: string | ((can: Can) => string);
  icon: any;
  section: string;
  /** any of these permissions shows the page; [] = everyone signed in */
  perms: string[];
  badge?: (b: Badges, can: Can) => number;
  color?: string;
  title?: string;
  end?: boolean;
  hint?: string;
  /** v4.1: inventory page, also needs stock.view (only Admin and Store Manager see stock by default) */
  stock?: boolean;
}
type Can = (...k: string[]) => boolean;

export const PAGES: PageDef[] = [
  { path: '/', label: (can) => (can('dashboard.view') ? 'Dashboard' : 'Home'), icon: IconLayoutDashboard, section: 'Overview', perms: [], end: true, hint: 'Your work queue and key numbers' },
  { path: '/reminders', label: 'Reminders', icon: IconBell, section: 'Overview', perms: [], badge: (b) => b.reminders, color: '#e8590c', title: 'Open reminders for you', hint: 'Approvals, dispatches, acknowledgements and other follow-ups due' },
  { path: '/stock', label: 'Stock', icon: IconPackages, section: 'Stock', perms: ['stock.view'], end: true, hint: 'On hand, committed, on order by size' },
  { path: '/register', label: 'Stock register', icon: IconBook, section: 'Stock', perms: ['register.view'], stock: true, hint: 'Every stock movement with running balance' },
  { path: '/reorder', label: 'Reorder (ROL)', icon: IconRefreshAlert, section: 'Stock', perms: ['reorder.view'], stock: true, badge: (b) => b.reorder, color: '#dc2626', title: 'SKUs at reorder level without an open PO', hint: 'Items at reorder level and draft POs' },
  { path: '/approvals', label: 'Approvals', icon: IconChecklist, section: 'Requests', perms: ['requests.approve'], badge: (b) => b.pendingApprovals, color: '#ea580c', title: 'Requests waiting for your approval', hint: 'Approve or reject requests' },
  { path: '/requests', label: 'Requests', icon: IconClipboardList, section: 'Requests', perms: ['requests.view'], badge: (b) => b.pendingRequests, color: '#f59e0b', title: 'Open requests', hint: 'Uniform requests and their life cycle' },
  { path: '/deliveries', label: 'Deliveries (DC)', icon: IconTruckDelivery, section: 'Deliveries', perms: ['deliveries.view', 'deliveries.acknowledge'], badge: (b, can) => (can('deliveries.create') ? b.pendingDeliveries : b.ackPending), color: '#2563eb', title: 'DCs to dispatch / to acknowledge', hint: 'Delivery challans, dispatch and acknowledgement' },
  { path: '/returns', label: 'Returns', icon: IconArrowBackUp, section: 'Deliveries', perms: ['returns.view'], badge: (b) => b.returnsPending, color: '#9333ea', title: 'Returns not yet received', hint: 'Returns from sites' },
  { path: '/purchases', label: 'Purchase orders', icon: IconShoppingCart, section: 'Stores', perms: ['purchases.view'], badge: (b) => b.openPOs, color: '#8b5cf6', title: 'Open purchase orders', hint: 'POs and goods receipts (GRN)' },
  { path: '/adjustments', label: 'Adjustments', icon: IconAdjustmentsHorizontal, section: 'Stores', perms: ['adjustments.view'], stock: true, hint: 'Stock corrections' },
  { path: '/stock/count', label: 'Stock count', icon: IconClipboardCheck, section: 'Stores', perms: ['adjustments.create'], stock: true, hint: 'Physical count and differences' },
  { path: '/documents', label: 'Documents', icon: IconFiles, section: 'Stores', perms: ['documents.view'], hint: 'Every request slip, DC, PO, GRN, return note, mail and attachment' },
  { path: '/employees', label: 'Employees', icon: IconUsers, section: 'People', perms: ['employees.view'], hint: 'Employees, new joiners, issue history and entitlement' },
  { path: '/items', label: 'Items', icon: IconShirt, section: 'Masters', perms: ['items.edit'], hint: 'Item master, categories and size sets' },
  { path: '/customers', label: 'Customers', icon: IconUsersGroup, section: 'Masters', perms: ['sites.edit'], hint: 'Customers and OP managers' },
  { path: '/sites', label: 'Sites', icon: IconBuildingSkyscraper, section: 'Masters', perms: ['sites.edit'], hint: 'Sites, contracts and budgets' },
  { path: '/contracts', label: 'Contracts', icon: IconFileText, section: 'Masters', perms: ['sites.edit'], hint: 'Contracts: customer, sites, OP manager, headcount, rate, budget' },
  { path: '/vendors', label: 'Vendors', icon: IconBuildingStore, section: 'Masters', perms: ['vendors.edit'], hint: 'Vendors for purchase orders' },
  { path: '/budgets', label: 'Budgets & billing', icon: IconReportMoney, section: 'Insights', perms: ['budgets.view'], hint: 'Budget vs actual by site, contract, customer' },
  { path: '/reports', label: 'Reports', icon: IconChartBar, section: 'Insights', perms: ['reports.view'], hint: 'Consumption, purchases and trends' },
  { path: '/users', label: 'Users', icon: IconUserShield, section: 'Admin', perms: ['users.manage'], hint: 'Who can sign in, their role and sites' },
  { path: '/roles', label: 'Roles & permissions', icon: IconLock, section: 'Admin', perms: ['users.manage'], hint: 'What each role can see and do' },
  { path: '/outbox', label: 'Outbox', icon: IconMailForward, section: 'Admin', perms: ['mails.manage'], badge: (b) => b.outbox, color: '#2563eb', title: 'Mails waiting to be sent', hint: 'Mails waiting to be sent' },
  { path: '/email-log', label: (can) => (can('mails.manage') ? 'Email log' : 'My mails'), icon: IconMail, section: 'Admin', perms: ['mails.manage', 'mails.view'], hint: 'Mails sent by the app' },
  { path: '/import', label: 'Data import', icon: IconFileSpreadsheet, section: 'Admin', perms: ['import.manage'], hint: 'Load masters and history from Excel' },
  { path: '/audit', label: 'Audit log', icon: IconHistory, section: 'Admin', perms: ['audit.view'], hint: 'Who changed what and when' },
  { path: '/settings', label: 'Settings', icon: IconSettings, section: 'Admin', perms: ['settings.manage'], hint: 'Company, DC, SLA, reminders, mail, PDF' },
];
export const HOME_ICON = IconHome;

export const labelOf = (p: PageDef, can: Can) => (typeof p.label === 'function' ? p.label(can) : p.label);
export const pageAllowed = (p: PageDef, can: Can) => (!p.stock || can('stock.view')) && (!p.perms.length || can(...p.perms));

// deep links that are not in the menu, and what they need
const DEEP: [RegExp, (can: Can, m: RegExpMatchArray) => boolean][] = [
  [/^\/requests\/new$/, (can) => can('requests.create')],
  [/^\/requests\/[^/]+\/edit$/, (can) => can('requests.create', 'requests.process')],
  [/^\/requests\/[^/]+$/, (can) => can('requests.view')],
  [/^\/new\/(Delivery)$/, (can) => can('deliveries.create')],
  [/^\/new\/(Return)$/, (can) => can('returns.create', 'returns.receive')],
  [/^\/new\/(Purchase)$/, (can) => can('purchases.create')],
  [/^\/new\/(Adjustment)$/, (can) => can('adjustments.create') && can('stock.view')],
  [/^\/movement\/[^/]+\/edit$/, (can) => can('deliveries.create', 'returns.create', 'returns.receive', 'purchases.create', 'adjustments.create')],
  [/^\/movement\/[^/]+$/, (can) => can('deliveries.view', 'deliveries.acknowledge', 'returns.view', 'purchases.view', 'adjustments.view')],
  [/^\/employees\/[^/]+$/, (can) => can('employees.view')],
];
/** may this path be opened? (used by the route guard; unknown paths fall back to home) */
export function pathAllowed(path: string, can: Can) {
  for (const [re, ok] of DEEP) {
    const m = path.match(re);
    if (m) return ok(can, m);
  }
  const p = PAGES.find((x) => x.path === path);
  return p ? pageAllowed(p, can) : true;
}

/** breadcrumb trail for a path */
export function crumbs(path: string, can: Can): { label: string; to?: string }[] {
  if (path === '/') return [];
  const parent = [...PAGES].filter((p) => p.path !== '/' && (path === p.path || path.startsWith(`${p.path}/`))).sort((a, b) => b.path.length - a.path.length)[0];
  const out: { label: string; to?: string }[] = [{ label: labelOf(PAGES[0], can), to: '/' }];
  if (path.startsWith('/movement/')) out.push({ label: 'Document' });
  else if (path.startsWith('/new/')) out.push({ label: `New ${path.split('/')[2].toLowerCase()}` });
  else if (parent) {
    out.push({ label: labelOf(parent, can), to: parent.path });
    if (path !== parent.path) out.push({ label: path.endsWith('/new') ? 'New' : path.endsWith('/edit') ? 'Edit' : 'Details' });
  }
  return out;
}
