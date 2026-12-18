import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { notifications } from '@mantine/notifications';
import { useSearchParams } from 'react-router-dom';
import { api, ApiError, getToken, getViewAs, setToken, setUnauthorizedHandler, setViewAs as storeViewAs, setViewAsUser as storeViewAsUser } from './api';
import type { MasterContract, Customer, Employee, Item, OpManager, OrgOptions, Site, Vendor } from './types';

// ---------- auth ----------
export type Role = 'Admin' | 'Store Manager' | 'Help Desk' | 'Shift Incharge / Supervisor' | 'HR Recruiter' | string;
export const DEFAULT_ROLE_NAMES = ['Admin', 'Store Manager', 'Help Desk', 'Shift Incharge / Supervisor', 'HR Recruiter'];
export interface User {
  id: string; name: string; email: string; role: Role; viewAs?: string | null; opManagerId?: string | null; opManagerName?: string; authMode?: string;
  perms: string[]; scope: 'all' | 'assigned'; siteIds: string[]; customerCodes: string[]; approver?: boolean; roleHelp?: string; mustChangePassword?: boolean;
  segments?: string[]; businessUnits?: string[]; regions?: string[];
  /** v4.3.0: Admin previewing one user (their permissions and sites, read-only) */
  viewAsUser?: { id: string; name: string; email?: string } | null;
}
interface AuthCtx {
  user: User | null; ready: boolean; authMode: string; version: string; companyName: string; roles: string[]; denied: { message: string; email?: string } | null;
  login: (e: string, p: string, role?: string) => Promise<void>; logout: () => void;
  /** Admin preview of another role (read-only); null to leave the preview */
  setViewAs: (role: string | null) => Promise<void>;
  /** v4.3.0: Admin preview of one user (read-only); null to leave */
  setViewAsUser: (u: { id: string; name: string } | null) => Promise<void>;
  refreshMe: () => Promise<void>;
}
const AuthContext = createContext<AuthCtx>(null as any);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const [authMode, setAuthMode] = useState('local');
  const [version, setVersion] = useState('');
  const [companyName, setCompanyName] = useState('Uniforms Inventory');
  const [roles, setRoles] = useState<string[]>(DEFAULT_ROLE_NAMES);
  const [denied, setDenied] = useState<AuthCtx['denied']>(null);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setToken(null);
      setUser(null);
    });
    (async () => {
      let mode = 'local';
      try {
        const c = await api<{ authMode: string; version: string; companyName?: string; roles?: string[] }>('/auth/config');
        mode = c.authMode;
        setAuthMode(c.authMode);
        setVersion(c.version);
        if (c.companyName) setCompanyName(c.companyName);
        if (Array.isArray(c.roles) && c.roles.length) setRoles(c.roles);
      } catch {
        /* server not reachable: show the sign-in page */
      }
      if (mode === 'local' && !getToken()) return setReady(true);
      try {
        setUser(await api<User>('/auth/me'));
      } catch (e: any) {
        if (e?.status === 403) setDenied({ message: e.message, email: e.email });
        else if (mode !== 'local' && e?.status === 401) window.location.href = '/.auth/login/aad?post_login_redirect_uri=/';
        setToken(null);
      } finally {
        setReady(true);
      }
    })();
  }, []);

  const refreshMe = useCallback(async () => {
    setUser(await api<User>('/auth/me'));
  }, []);
  const login = async (email: string, password: string, role?: string) => {
    storeViewAs(null);
    storeViewAsUser(null);
    const r = await api<{ token: string; viewAs?: string | null; roleIgnored?: boolean; user: User }>('/auth/login', { method: 'POST', body: { email, password, ...(role ? { role } : {}) } });
    if (r.roleIgnored) notifications.show({ color: 'blue', title: 'Signed in with your own role', message: 'Previewing another role is for administrators only.' });
    storeViewAs(r.viewAs || null);
    setToken(r.token);
    setUser(r.user);
  };
  const logout = () => {
    storeViewAs(null);
    storeViewAsUser(null);
    api<{ redirect?: string }>('/auth/logout', { method: 'POST' }).then((r) => r?.redirect && (window.location.href = r.redirect)).catch(() => {});
    if (authMode !== 'local') window.location.href = '/.auth/logout?post_logout_redirect_uri=/';
    setToken(null);
    setUser(null);
  };
  const setViewAs = async (role: string | null) => {
    storeViewAsUser(null);
    storeViewAs(role);
    await refreshMe();
  };
  const setViewAsUser = async (u: { id: string; name: string } | null) => {
    storeViewAs(null);
    storeViewAsUser(u);
    await refreshMe();
  };
  return <AuthContext.Provider value={{ user, ready, authMode, version, companyName, roles, denied, login, logout, setViewAs, setViewAsUser, refreshMe }}>{children}</AuthContext.Provider>;
}

/** permission check from the signed-in user's permissions (the server enforces the same list) */
export function useCan() {
  const { user } = useAuth();
  const set = useMemo(() => new Set(user?.perms || []), [user]);
  return useCallback((...keys: string[]) => keys.some((k) => set.has(k)), [set]);
}

/** role flags for hiding what a role cannot use (built from the permissions; the server enforces the same rules) */
export function useRole() {
  const { user } = useAuth();
  const can = useCan();
  const effectiveRole = user?.viewAs || user?.role;
  const isAdmin = effectiveRole === 'Admin';
  return {
    role: effectiveRole, isAdmin, can, previewing: !!user?.viewAs,
    amounts: can('amounts.view'),
    isOM: can('requests.approve') && user?.scope === 'assigned',
    isStore: can('requests.process'),
    isRequester: can('requests.create') && !can('requests.process'),
    scoped: user?.scope === 'assigned',
    canStock: can('stock.view'),
    canSeeMovements: can('deliveries.view'),
    canApprove: can('requests.approve'),
    canRaiseRequest: can('requests.create'),
    canProcess: can('requests.process'),
    canIssue: can('deliveries.create'),
    canAcknowledge: can('deliveries.acknowledge'),
    canPurchase: can('purchases.create'),
    canReceive: can('purchases.receive'),
    canMasters: can('items.edit', 'sites.edit', 'vendors.edit'),
    canReports: can('reports.view'),
    canBudgets: can('budgets.view'),
    canDashboard: can('dashboard.view'),
    canDocuments: can('documents.view'),
    canUpload: can('documents.upload'),
    canEmployees: can('employees.view'),
    canEditEmployees: can('employees.edit'),
    canPrice: can('items.price'),
  };
}
export const viewingAs = () => getViewAs();

/**
 * A list page's filters live in the URL only (v4.3.0). Opening a page from the sidebar starts clean; the browser Back
 * button returns to the page with the filters that were set (they are part of the history entry). Until v4.2 the
 * filters were also restored from the session, which made them "stick" when coming back through the menu.
 * The key is kept for callers; it is no longer used.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function usePersistedParams(_key: string) {
  return useSearchParams();
}

/** toggle one URL filter: clicking the active value clears it (cards and chips behave as toggles) */
export function toggleParam(params: URLSearchParams, key: string, value: string, extra: Record<string, string | null> = {}) {
  const p = new URLSearchParams(params);
  if (p.get(key) === value) p.delete(key);
  else p.set(key, value);
  for (const [k, v] of Object.entries(extra)) (v === null ? p.delete(k) : p.set(k, v));
  return p;
}

// ---------- master data cache ----------
export interface Badges { pendingRequests: number; openPOs: number; pendingDeliveries: number; pendingApprovals: number; outbox: number; reorder: number; reminders: number; ackPending: number; returnsPending: number; storage?: { conflict?: any; lastError?: any } }
/** settings every signed-in user receives (GET /api/settings) */
export interface AppSettings {
  companyName?: string; version?: string; storage?: string; schema?: number; roles?: string[]; requestChannels?: string[]; requestKinds?: string[];
  categories?: { name: string; hsn: string; gstRate: number; uom: string; sizeSet: string }[];
  sizeSets?: { name: string; sizes: string[] }[];
  entitlements?: { category: string; qty: number; months: number }[];
  sla?: Record<string, number>;
  dc?: { showAmount?: boolean; ewayThreshold?: number; statement?: string; defaultTransporter?: string; companyState?: string };
  [k: string]: any;
}
interface MastersCtx {
  settings: AppSettings;
  items: Item[];
  sites: Site[];
  vendors: Vendor[];
  employees: Employee[];
  customers: Customer[];
  opManagers: OpManager[];
  /** v4.3.0: contracts master (empty for roles that cannot read it) */
  contracts: MasterContract[];
  /** v4.3.0: Segment / Business unit / Region option lists and the data-quality counts */
  org: OrgOptions;
  /** OP manager names in use (master list + sites + contracts), sorted */
  omNames: string[];
  badges: Badges;
  reloadBadges: () => void;
  loading: boolean;
  reload: () => Promise<void>;
  itemById: Map<string, Item>;
  siteById: Map<string, Site>;
  vendorById: Map<string, Vendor>;
  employeeById: Map<string, Employee>;
  customerByCode: Map<string, Customer>;
}
const MastersContext = createContext<MastersCtx>(null as any);
export const EMPTY_ORG: OrgOptions = { segment: [], businessUnit: [], region: [], gaps: { customers: 0, sites: 0 }, contractStatuses: ['Active', 'On hold', 'Expired', 'Closed'] };
export const useMasters = () => useContext(MastersContext);

export function MastersProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState({ items: [], sites: [], vendors: [], employees: [], customers: [], opManagers: [], contracts: [], org: EMPTY_ORG, settings: {} as AppSettings } as Pick<MastersCtx, 'items' | 'sites' | 'vendors' | 'employees' | 'customers' | 'opManagers' | 'contracts' | 'org' | 'settings'>);
  const [badges, setBadges] = useState<Badges>({ pendingRequests: 0, openPOs: 0, pendingDeliveries: 0, pendingApprovals: 0, outbox: 0, reorder: 0, reminders: 0, ackPending: 0, returnsPending: 0 });
  const reloadBadges = useCallback(() => {
    api('/badges').then(setBadges).catch(() => {});
  }, []);
  const [loading, setLoading] = useState(true);
  const reload = useCallback(async () => {
    const [items, sites, vendors, employees, customers, opManagers, rawSettings, contracts, org] = await Promise.all([
      api<Item[]>('/items'), api<Site[]>('/sites'), api<Vendor[]>('/vendors'), api<Employee[]>('/employees'), api<Customer[]>('/customers'), api<OpManager[]>('/opManagers'), api<AppSettings>('/settings').catch(() => ({}) as AppSettings),
      api<MasterContract[]>('/contracts').catch(() => [] as MasterContract[]), api<OrgOptions>('/org/options').catch(() => EMPTY_ORG),
    ]);
    const settings: AppSettings = { ...rawSettings, roles: rawSettings?.roles?.length ? rawSettings.roles : DEFAULT_ROLE_NAMES };
    setState({ items, sites, vendors, employees, customers, opManagers, contracts, org, settings });
    reloadBadges();
    setLoading(false);
  }, [reloadBadges]);
  useEffect(() => {
    reload().catch(() => setLoading(false));
    const t = setInterval(reloadBadges, 60000);
    return () => clearInterval(t);
  }, [reload, reloadBadges]);
  const value = useMemo(
    () => ({
      ...state,
      loading,
      reload,
      badges,
      reloadBadges,
      omNames: [...new Set([...state.opManagers.filter((o) => o.active !== false).map((o) => o.name), ...state.sites.flatMap((s) => [s.opManager, ...(s.contracts || []).map((c) => c.opManager)])].filter(Boolean) as string[])].sort(),
      customerByCode: new Map(state.customers.map((x) => [x.code, x])),
      itemById: new Map(state.items.map((x) => [x.id, x])),
      siteById: new Map(state.sites.map((x) => [x.id, x])),
      vendorById: new Map(state.vendors.map((x) => [x.id, x])),
      employeeById: new Map(state.employees.map((x) => [x.id, x])),
    }),
    [state, loading, reload, badges, reloadBadges],
  );
  return <MastersContext.Provider value={value}>{children}</MastersContext.Provider>;
}

// ---------- fetch hook ----------
export function useApi<T>(path: string | null, deps: any[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(!!path);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  const load = useCallback(async () => {
    if (!path) return;
    const n = ++seq.current;
    setLoading(true);
    try {
      const d = await api<T>(path);
      if (n === seq.current) {
        setData(d);
        setError(null);
      }
    } catch (e: any) {
      if (n === seq.current) setError(e.message);
    } finally {
      if (n === seq.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps]);
  useEffect(() => {
    load();
  }, [load]);
  return { data, loading, error, reload: load, setData };
}

export function notifyError(e: unknown, title = 'Could not save') {
  const err = e as ApiError;
  notifications.show({
    color: 'red',
    title: err?.message || title,
    message: err?.details?.length ? err.details.join('\n') : err?.message === title ? '' : title === 'Could not save' ? 'Please check the details and try again.' : '',
    autoClose: err?.details?.length ? 10000 : 5000,
    style: { whiteSpace: 'pre-line' },
  });
}
export function notifyOk(title: string, message = '') {
  notifications.show({ color: 'teal', title, message });
}
