// Masters > Customers and OP managers. v4.3.0: Segment / Business unit / Region per customer (sites inherit them
// unless they override), Excel import, the data-quality card for missing values with the one-time helper, and the
// customer -> sites -> contracts links.
import { useEffect, useMemo, useState } from 'react';
import { Alert, Anchor, Badge, Button, Checkbox, Group, Modal, ScrollArea, SimpleGrid, Stack, Table, Tabs, Text } from '@mantine/core';
import { modals } from '@mantine/modals';
import { IconAlertTriangle, IconBuilding, IconBuildingSkyscraper, IconCash, IconExternalLink, IconFileImport, IconWand } from '@tabler/icons-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { notifyError, notifyOk, useApi, useMasters, useRole } from '../data';
import { compactMoney, money } from '../format';
import MasterPage from '../components/MasterPage';
import MastersTabs from '../components/MastersTabs';
import { ImportDialog } from '../components/ImportDialog';
import { ActiveFilters, NOT_SET, ORG_CHIPS, ORG_KEYS, OrgFilters, listParam } from '../components/Filters';
import { DataTable, KpiCard } from '../components/ui';
import type { Customer, OpManager, Site } from '../types';

export const notSet = (v?: string) => (v ? v : <Text span size="xs" c="dimmed" fs="italic">Not set</Text>);

export default function Customers() {
  const { customers, opManagers, sites, contracts, org, reload } = useMasters();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'om' ? 'om' : 'customers';
  const [showCust, setShowCust] = useState<Customer | null>(null);
  const [showOm, setShowOm] = useState<{ title: string; sites: Site[]; query: string } | null>(null);
  const [importing, setImporting] = useState(false);
  const [gapsOpen, setGapsOpen] = useState(false);

  // ?customer=CODE opens that customer (links from Contracts and Sites)
  useEffect(() => {
    const code = params.get('customer');
    if (code && customers.length) {
      const c = customers.find((x) => x.code === code);
      if (c) setShowCust(c);
      const p = new URLSearchParams(params);
      p.delete('customer');
      setParams(p, { replace: true });
    }
  }, [params, customers, setParams]);

  const byCustomer = useMemo(() => {
    const m = new Map<string, Site[]>();
    for (const s of sites) if (s.active !== false && s.customerCode) m.set(s.customerCode, [...(m.get(s.customerCode) || []), s]);
    return m;
  }, [sites]);
  const contractsOf = (code: string) => contracts.filter((c) => c.customerCode === code && c.status !== 'Closed');
  const byOm = useMemo(() => {
    const m = new Map<string, Site[]>();
    for (const s of sites) {
      if (s.active === false) continue;
      const names = new Set([s.opManager, ...(s.contracts || []).map((c) => c.opManager)].filter(Boolean) as string[]);
      for (const n of names) m.set(n, [...(m.get(n) || []), s]);
    }
    return m;
  }, [sites]);
  const budgetOf = (list: Site[] = []) => list.reduce((a, s) => a + (s.monthlyBudget || 0), 0);
  const role = useRole();
  const activeCust = customers.filter((c) => c.active !== false);
  const activeOm = opManagers.filter((c) => c.active !== false);
  const activeSites = sites.filter((s) => s.active !== false);
  const unlinked = activeSites.filter((s) => !s.customerCode);
  const topMap = (m: Map<string, Site[]>, val: (l: Site[]) => number, fmt: (v: number) => string = String, name: (k: string) => string = (k) => k): [string, string][] =>
    [...m.entries()].map(([k, l]) => [k, val(l)] as [string, number]).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => [name(k), fmt(v)]);
  const custName = (code: string) => customers.find((c) => c.code === code)?.name || code;
  const custRows = customers.filter((c) => ORG_KEYS.every(([k, field]) => { const want = listParam(params, k); return !want.length || want.includes(c[field] || NOT_SET); }));
  const gaps = org.gaps;
  const classOpts = (field: 'segment' | 'businessUnit' | 'region') => org[field] || [];

  return (
    <>
      <MastersTabs />
      <SimpleGrid cols={{ base: 2, md: role.amounts ? 4 : 3 }} mb="md">
        <KpiCard label="Customers" value={activeCust.length} hint={`${customers.length - activeCust.length} inactive`} icon={IconBuildingSkyscraper} color="indigo"
          info={{ what: 'Client companies and associations that own sites.', formula: 'customers with Active on', scope: 'All customers', topTitle: 'Most sites', top: topMap(byCustomer, (l) => l.length, String, custName) }}
          onClick={() => setParams(new URLSearchParams(), { replace: true })} drillHint="Click to list them (clears the filters)" />
        <KpiCard label="Missing Segment / BU / Region" value={gaps.customers + gaps.sites} hint={`${gaps.customers} customers, ${gaps.sites} sites`} icon={IconAlertTriangle} color={gaps.customers + gaps.sites ? 'orange' : 'teal'}
          info={{ what: 'Data quality: customers and active sites without a Segment, Business unit or Region. They show as "Not set" in the filters on Reports, Budgets and the lists.', formula: 'a site counts when its own value and its customer\'s are both blank', scope: 'Active customers and sites' }}
          onClick={() => setGapsOpen(true)} drillHint="Click to see them and fill them" />
        <KpiCard label="Sites linked" value={activeSites.length - unlinked.length} hint={unlinked.length ? `${unlinked.length} active sites without a customer` : 'every active site has a customer'} icon={IconBuilding} color={unlinked.length ? 'orange' : 'teal'}
          info={{ what: 'Active sites that belong to a customer. Sites without one do not show in customer budgets.', formula: 'active sites with a customer code', scope: 'All active sites', topTitle: 'Most sites', top: topMap(byCustomer, (l) => l.length, String, custName) }}
          onClick={() => nav('/sites')} drillHint="Click to open Sites" />
        {role.amounts && <KpiCard label="Monthly budget" value={compactMoney(budgetOf(activeSites))} hint="all active sites" icon={IconCash} color="teal"
          info={{ what: 'Monthly uniform budget of all active sites, the sum of their contracts.', formula: 'approved PO headcount × rate per head (or baseline), summed', scope: 'Per month', topTitle: 'Top customers', top: topMap(byCustomer, budgetOf, money, custName) }}
          onClick={() => nav('/budgets?groupBy=customer')} drillHint="Click to see budget vs actual by customer" />}
      </SimpleGrid>
      {tab === 'customers' ? (
        <>
          <Group gap="sm" mb="sm" wrap="wrap"><OrgFilters params={params} setParams={setParams} /></Group>
          <ActiveFilters params={params} setParams={setParams} defs={ORG_CHIPS} />
          <MasterPage<Customer>
            title="Customers"
            subtitle="Client companies and associations. Each site belongs to a customer; Segment, Business unit and Region set here are inherited by its sites (a site can override them). Click a customer for its sites and contracts."
            collection="customers"
            singular="Customer"
            data={custRows}
            reload={reload}
            searchKeys={['name', 'code', 'segment', 'businessUnit', 'region']}
            onRowClick={(c) => setShowCust(c)}
            extraActions={<Button variant="default" leftSection={<IconFileImport size={16} />} onClick={() => setImporting(true)}>Import from Excel</Button>}
            columns={[
              { key: 'name', label: 'Customer', render: (c) => <Text size="sm" fw={500}>{c.name}</Text> },
              { key: 'code', label: 'Code', render: (c) => <Text size="sm" ff="monospace" c="dimmed">{c.code}</Text> },
              { key: 'segment', label: 'Segment', exportValue: (c) => c.segment || '', render: (c) => notSet(c.segment) },
              { key: 'businessUnit', label: 'Business unit', exportValue: (c) => c.businessUnit || '', render: (c) => notSet(c.businessUnit) },
              { key: 'region', label: 'Region', exportValue: (c) => c.region || '', render: (c) => notSet(c.region) },
              { key: 'sites', label: 'Sites', align: 'right', sortValue: (c) => byCustomer.get(c.code)?.length || 0, render: (c) => byCustomer.get(c.code)?.length || 0 },
              { key: 'contracts', label: 'Contracts', align: 'right', sortValue: (c) => contractsOf(c.code).length, render: (c) => contractsOf(c.code).length },
              ...(role.amounts ? [{ key: 'budget', label: 'Monthly budget', align: 'right' as const, sortValue: (c: Customer) => budgetOf(byCustomer.get(c.code)), render: (c: Customer) => money(budgetOf(byCustomer.get(c.code))) }] : []),
              { key: 'approvalMode', label: 'Approval', defaultHidden: true, render: (c) => (!c.approvalMode || c.approvalMode === 'Inherit' ? <Text size="sm" c="dimmed">Default</Text> : <Badge variant="light" color={c.approvalMode === 'Mandatory' ? 'orange' : 'gray'}>{c.approvalMode}</Badge>) },
            ]}
            defaults={{ approvalMode: 'Inherit' } as any}
            fields={[
              { key: 'name', label: 'Customer name', required: true, span: 2 },
              { key: 'code', label: 'Customer code', placeholder: 'Leave blank to generate' },
              { key: 'approvalMode', label: 'OP manager approval', type: 'select', required: true, options: [{ value: 'Inherit', label: 'Default (from Settings)' }, { value: 'Mandatory', label: 'Mandatory' }, { value: 'Optional', label: 'Optional' }] },
              { key: 'segment', label: 'Segment', type: 'autocomplete', options: classOpts('segment'), placeholder: 'e.g. Residential' },
              { key: 'businessUnit', label: 'Business unit', type: 'autocomplete', options: classOpts('businessUnit'), placeholder: 'e.g. RESCOM' },
              { key: 'region', label: 'Region', type: 'autocomplete', options: classOpts('region'), placeholder: 'e.g. TN' },
            ]}
          />
        </>
      ) : (
        <MasterPage<OpManager>
          title="OP managers"
          subtitle="Operations managers responsible for sites and contracts. Renaming updates every site and contract."
          collection="opManagers"
          singular="OP manager"
          data={opManagers}
          reload={reload}
          searchKeys={['name', 'email']}
          onRowClick={(o) => setShowOm({ title: o.name, sites: byOm.get(o.name) || [], query: `opManager=${encodeURIComponent(o.name)}` })}
          columns={[
            { key: 'name', label: 'OP manager', render: (o) => <Text size="sm" fw={500}>{o.name}</Text> },
            { key: 'email', label: 'E-mail', render: (o) => (o.email ? <Text size="sm">{o.email}</Text> : <Text size="sm" c="orange">Not set</Text>) },
            { key: 'sites', label: 'Sites', align: 'right', sortValue: (o) => byOm.get(o.name)?.length || 0, render: (o) => byOm.get(o.name)?.length || 0 },
            { key: 'contracts', label: 'Contracts', align: 'right', sortValue: (o) => contracts.filter((c) => c.opManager === o.name && c.status !== 'Closed').length, render: (o) => contracts.filter((c) => c.opManager === o.name && c.status !== 'Closed').length },
            ...(role.amounts ? [{ key: 'budget', label: 'Monthly budget (sites)', align: 'right' as const, sortValue: (o: OpManager) => budgetOf(byOm.get(o.name)), render: (o: OpManager) => money(budgetOf(byOm.get(o.name))) }] : []),
          ]}
          fields={[{ key: 'name', label: 'Name', required: true, span: 2 }, { key: 'email', label: 'E-mail (approval mails)' }, { key: 'phone', label: 'Phone' }]}
        />
      )}

      {/* customer -> sites -> contracts */}
      <Modal opened={!!showCust} onClose={() => setShowCust(null)} size="xl" title={<Text fw={700}>{showCust?.name}</Text>}>
        {showCust && (() => {
          const cs = byCustomer.get(showCust.code) || [];
          const cc = contracts.filter((c) => c.customerCode === showCust.code);
          return (
            <>
              <Group gap="xs" mb="sm">
                <Badge variant="light">Segment: {showCust.segment || 'Not set'}</Badge>
                <Badge variant="light">Business unit: {showCust.businessUnit || 'Not set'}</Badge>
                <Badge variant="light">Region: {showCust.region || 'Not set'}</Badge>
              </Group>
              <Tabs defaultValue="sites">
                <Tabs.List mb="sm"><Tabs.Tab value="sites">Sites ({cs.length})</Tabs.Tab><Tabs.Tab value="contracts">Contracts ({cc.length})</Tabs.Tab></Tabs.List>
                <Tabs.Panel value="sites">
                  <DataTable<Site> bare data={cs} minWidth={620} defaultSort={{ key: 'name', dir: 'asc' }} onRowClick={(s) => { setShowCust(null); nav(`/sites?site=${s.id}`); }} rowTitle={() => 'Open the site'}
                    columns={[
                      { key: 'name', label: 'Site', render: (s) => <Text size="sm" fw={500}>{s.name}</Text> },
                      { key: 'opManager', label: 'OP manager' },
                      { key: 'effRegion', label: 'Region', render: (s) => notSet(s.effRegion) },
                      { key: 'contracts', label: 'Contracts', align: 'right', sortValue: (s) => s.contracts.length, render: (s) => s.contracts.length },
                      ...(role.amounts ? [{ key: 'monthlyBudget', label: 'Monthly budget', align: 'right' as const, render: (s: Site) => money(s.monthlyBudget) }] : []),
                    ]} />
                </Tabs.Panel>
                <Tabs.Panel value="contracts">
                  <DataTable<any> bare data={cc} minWidth={620} defaultSort={{ key: 'code', dir: 'asc' }} onRowClick={() => { setShowCust(null); nav(`/contracts?cust=${encodeURIComponent(showCust.code)}`); }} rowTitle={() => 'Open in Contracts'}
                    columns={[
                      { key: 'code', label: 'Code', render: (c) => <Text size="sm" ff="monospace">{c.code}</Text> },
                      { key: 'name', label: 'Contract' },
                      { key: 'siteNames', label: 'Sites' },
                      { key: 'approvedPoHeadcount', label: 'PO HC', align: 'right' },
                      ...(role.amounts ? [{ key: 'budget', label: 'Budget', align: 'right' as const, render: (c: any) => money(c.budget || 0) }] : []),
                      { key: 'status', label: 'Status' },
                    ]} />
                </Tabs.Panel>
              </Tabs>
              <Group justify="flex-end" mt="md">
                {role.amounts && <Badge variant="light" size="lg">{money(budgetOf(cs))} / month</Badge>}
                <Button variant="light" rightSection={<IconExternalLink size={15} />} onClick={() => { setShowCust(null); nav(`/contracts?cust=${encodeURIComponent(showCust.code)}`); }}>Contracts</Button>
                <Button variant="light" rightSection={<IconExternalLink size={15} />} onClick={() => { setShowCust(null); nav(`/deliveries?customer=${encodeURIComponent(showCust.code)}`); }}>Deliveries</Button>
                <Button variant="light" rightSection={<IconExternalLink size={15} />} onClick={() => { setShowCust(null); nav(`/budgets?groupBy=site&cust=${encodeURIComponent(showCust.code)}`); }}>Budgets</Button>
              </Group>
            </>
          );
        })()}
      </Modal>

      <Modal opened={!!showOm} onClose={() => setShowOm(null)} size="xl" title={<Text fw={700}>{showOm?.title}</Text>}>
        {showOm && (
          <>
            <DataTable<Site> bare data={showOm.sites} minWidth={560} defaultSort={{ key: 'name', dir: 'asc' }} onRowClick={(s) => { setShowOm(null); nav(`/sites?site=${s.id}`); }}
              columns={[
                { key: 'name', label: 'Site', render: (s) => <Text size="sm" fw={500}>{s.name}</Text> },
                { key: 'customerName', label: 'Customer' },
                { key: 'contracts', label: 'Contracts', align: 'right', sortValue: (s) => s.contracts.length, render: (s) => s.contracts.length },
                ...(role.amounts ? [{ key: 'monthlyBudget', label: 'Monthly budget', align: 'right' as const, render: (s: Site) => money(s.monthlyBudget) }] : []),
              ]} />
            <Group justify="flex-end" mt="md">
              {role.amounts && <Badge variant="light" size="lg">{money(budgetOf(showOm.sites))} / month</Badge>}
              <Button variant="light" rightSection={<IconExternalLink size={15} />} onClick={() => { const q = showOm.query; setShowOm(null); nav(`/deliveries?${q}`); }}>Deliveries</Button>
              <Button variant="light" rightSection={<IconExternalLink size={15} />} onClick={() => { const q = showOm.query; setShowOm(null); nav(`/budgets?${q}&groupBy=site`); }}>Budgets</Button>
            </Group>
          </>
        )}
      </Modal>

      <ImportDialog kind="customers" title="Import customers" opened={importing} onClose={() => setImporting(false)} matchLabel="customer code or name"
        help="One row per customer: code (optional), name, Segment, Business unit, Region, approval mode, active. Existing customers (same code, else same name) are updated or skipped, as you choose. The reviewed Segment / BU / Region suggestions file (Customers and Sites sheets with Keep?) can be uploaded here too: only those three fields change, customers and sites in one import. The whole import can be undone." />
      <GapsModal opened={gapsOpen} onClose={() => setGapsOpen(false)} />
    </>
  );
}

/** data quality: who is missing Segment / BU / Region, and the one-time helper that suggests them */
function GapsModal({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const { reload } = useMasters();
  const nav = useNavigate();
  const gaps = useApi<{ customers: { code: string; name: string; missing: string[] }[]; sites: { id: string; name: string; missing: string[] }[] }>(opened ? '/org/gaps' : null, [opened]);
  const [sugg, setSugg] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState<Set<string>>(new Set());
  const loadSugg = async () => {
    setBusy(true);
    try {
      const s = await api<any>('/org/classify/suggest');
      setSugg(s);
      setPick(new Set(s.sites.filter((x: any) => x.proposed).map((x: any) => x.id)));
    } catch (e) {
      notifyError(e, 'Could not read the suggestions');
    } finally {
      setBusy(false);
    }
  };
  const apply = () =>
    modals.openConfirmModal({
      title: `Fill Segment / BU / Region for ${pick.size} sites?`,
      children: <Text size="sm">Only blank fields are filled; values someone typed are kept. Customers get the value their sites share. Saved as one import that can be undone on Settings &gt; Data import.</Text>,
      labels: { confirm: 'Fill blanks', cancel: 'Back' },
      zIndex: 500,
      onConfirm: async () => {
        try {
          const b = await api<any>('/org/classify/apply', { method: 'POST', body: { siteIds: [...pick] } });
          notifyOk('Segment / BU / Region filled', `${b.summary.customers} customers, ${b.summary.sites} site overrides (${b.id}, can be undone)`);
          setSugg(null);
          await reload();
          gaps.reload();
        } catch (e) {
          notifyError(e);
        }
      },
    });
  return (
    <Modal opened={opened} onClose={() => { setSugg(null); onClose(); }} size="xl" title={<Text fw={700}>Missing Segment / Business unit / Region</Text>}>
      <Stack>
        <Text size="sm" c="dimmed">Set the values on the customer (its sites inherit them) or on a site (override). You can also import them with the customers or sites template.</Text>
        {!sugg ? (
          <Alert variant="light" color="indigo" icon={<IconWand size={18} />} title="One-time helper">
            <Text size="sm">Neither the earlier data nor the Antigravity seed had these fields. The Antigravity billing vs payroll workbooks do carry a Verticals code and a Region per contract. The helper matches our sites to them by name and suggests values; nothing is saved until you choose.</Text>
            <Button mt="sm" size="xs" leftSection={<IconWand size={14} />} loading={busy} onClick={loadSugg}>Show suggestions</Button>
          </Alert>
        ) : (
          <SuggestionsPanel sugg={sugg} pick={pick} setPick={setPick} onApply={apply} />
        )}
        <SimpleGrid cols={{ base: 1, sm: 2 }}>
          <div>
            <Text size="sm" fw={600} mb={4}>Customers ({gaps.data?.customers.length ?? '…'})</Text>
            <ScrollArea h={240}>
              <Table verticalSpacing={2}>
                <Table.Tbody>
                  {(gaps.data?.customers || []).map((c) => (
                    <Table.Tr key={c.code}><Table.Td><Anchor size="sm" onClick={() => { onClose(); nav(`/customers?customer=${encodeURIComponent(c.code)}`); }}>{c.name}</Anchor></Table.Td><Table.Td><Text size="xs" c="dimmed">{c.missing.join(', ')}</Text></Table.Td></Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </ScrollArea>
          </div>
          <div>
            <Text size="sm" fw={600} mb={4}>Sites ({gaps.data?.sites.length ?? '…'})</Text>
            <ScrollArea h={240}>
              <Table verticalSpacing={2}>
                <Table.Tbody>
                  {(gaps.data?.sites || []).map((s) => (
                    <Table.Tr key={s.id}><Table.Td><Anchor size="sm" onClick={() => { onClose(); nav(`/sites?site=${s.id}`); }}>{s.name}</Anchor></Table.Td><Table.Td><Text size="xs" c="dimmed">{s.missing.join(', ')}</Text></Table.Td></Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </ScrollArea>
          </div>
        </SimpleGrid>
      </Stack>
    </Modal>
  );
}

function SuggestionsPanel({ sugg, pick, setPick, onApply }: { sugg: any; pick: Set<string>; setPick: (s: Set<string>) => void; onApply: () => void }) {
  const rows = sugg.sites.filter((x: any) => x.proposed);
  const all = rows.length > 0 && rows.every((x: any) => pick.has(x.id));
  return (
    <Stack gap="xs" p="sm" style={{ border: '1px solid var(--mantine-color-default-border)', borderRadius: 8 }}>
      <Text size="sm"><b>{sugg.matched}</b> of {sugg.matched + sugg.unmatched} active sites matched a contract in the workbooks ({sugg.sourceRows} rows). Rule: {sugg.rule}</Text>
      <ScrollArea h={260}>
        <Table verticalSpacing={2} stickyHeader>
          <Table.Thead>
            <Table.Tr>
              <Table.Th w={30}><Checkbox size="xs" checked={all} indeterminate={!all && pick.size > 0} onChange={() => setPick(all ? new Set() : new Set(rows.map((x: any) => x.id)))} aria-label="Select all" /></Table.Th>
              <Table.Th>Site</Table.Th><Table.Th>Matched contract (workbook)</Table.Th><Table.Th>Segment</Table.Th><Table.Th>BU</Table.Th><Table.Th>Region</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {rows.map((x: any) => (
              <Table.Tr key={x.id}>
                <Table.Td><Checkbox size="xs" checked={pick.has(x.id)} onChange={() => { const n = new Set(pick); if (n.has(x.id)) n.delete(x.id); else n.add(x.id); setPick(n); }} aria-label={`Use ${x.name}`} /></Table.Td>
                <Table.Td><Text size="xs">{x.name}</Text></Table.Td>
                <Table.Td><Text size="xs" c="dimmed">{x.match.name} · {x.match.vertical} · {x.match.how}</Text></Table.Td>
                <Table.Td><Text size="xs">{x.proposed.segment || '–'}</Text></Table.Td>
                <Table.Td><Text size="xs">{x.proposed.businessUnit || '–'}</Text></Table.Td>
                <Table.Td><Text size="xs">{x.proposed.region || '–'}</Text></Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </ScrollArea>
      <Group justify="flex-end"><Button size="xs" disabled={!pick.size} onClick={onApply}>Fill blanks for {pick.size} sites</Button></Group>
    </Stack>
  );
}
