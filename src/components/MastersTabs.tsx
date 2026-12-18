// v4.3.0: Masters as one tabbed area. Every master page shows the same tab bar (Customers, Sites, Contracts,
// OP managers, Vendors, Items), each tab only for users who may edit that master; the pages keep their own URLs.
import { Tabs } from '@mantine/core';
import { IconBuildingSkyscraper, IconBuildingStore, IconFileImport, IconFileText, IconShirt, IconUsersGroup, IconUserStar } from '@tabler/icons-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useCan, useMasters } from '../data';

const TABS: { value: string; to: string; label: string; perms: string[]; icon: any; count?: (m: ReturnType<typeof useMasters>) => number }[] = [
  { value: 'customers', to: '/customers', label: 'Customers', perms: ['sites.edit'], icon: IconUsersGroup, count: (m) => m.customers.filter((c) => c.active !== false).length },
  { value: 'sites', to: '/sites', label: 'Sites', perms: ['sites.edit'], icon: IconBuildingSkyscraper, count: (m) => m.sites.filter((s) => s.active !== false).length },
  { value: 'contracts', to: '/contracts', label: 'Contracts', perms: ['sites.edit'], icon: IconFileText, count: (m) => m.contracts.filter((c) => c.active !== false).length },
  { value: 'billing-import', to: '/billing-import', label: 'Billing workbook', perms: ['sites.edit'], icon: IconFileImport },
  { value: 'om', to: '/customers?tab=om', label: 'OP managers', perms: ['sites.edit'], icon: IconUserStar, count: (m) => m.opManagers.filter((o) => o.active !== false).length },
  { value: 'vendors', to: '/vendors', label: 'Vendors', perms: ['vendors.edit'], icon: IconBuildingStore, count: (m) => m.vendors.filter((v) => v.active !== false).length },
  { value: 'items', to: '/items', label: 'Items', perms: ['items.edit'], icon: IconShirt },
];

export default function MastersTabs() {
  const can = useCan();
  const masters = useMasters();
  const loc = useLocation();
  const nav = useNavigate();
  const tab = new URLSearchParams(loc.search).get('tab');
  const current = loc.pathname === '/customers' && tab === 'om' ? 'om' : loc.pathname.replace(/^\//, '').split('/')[0];
  const tabs = TABS.filter((t) => can(...t.perms));
  if (tabs.length < 2) return null;
  return (
    <Tabs value={current} onChange={(v) => { const t = TABS.find((x) => x.value === v); if (t) nav(t.to); }} mb="md" className="masters-tabs" data-masters-tabs>
      <div style={{ overflowX: 'auto' }}>
        <Tabs.List style={{ flexWrap: 'nowrap' }}>
          {tabs.map((t) => (
            <Tabs.Tab key={t.value} value={t.value} leftSection={<t.icon size={15} />} style={{ whiteSpace: 'nowrap' }}>
              {t.label}{t.count ? ` (${t.count(masters)})` : ''}
            </Tabs.Tab>
          ))}
        </Tabs.List>
      </div>
    </Tabs>
  );
}
