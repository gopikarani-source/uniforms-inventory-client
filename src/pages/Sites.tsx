import { useEffect, useMemo, useState } from 'react';
import { ActionIcon, Anchor, Autocomplete, Badge, Box, Button, Divider, Group, Modal, NumberInput, Select, SimpleGrid, Stack, Switch, Table, Text, TextInput, Tooltip } from '@mantine/core';
import { modals } from '@mantine/modals';
import { IconBuilding, IconCash, IconDownload, IconExternalLink, IconFileImport, IconFileText, IconPlus, IconTrash, IconUsers } from '@tabler/icons-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, download } from '../api';
import { notifyError, notifyOk, useApi, useMasters, useRole } from '../data';
import { compactMoney, money } from '../format';
import type { Contract, Site } from '../types';
import { DataTable, KpiCard, PageHeader } from '../components/ui';
import MastersTabs from '../components/MastersTabs';
import { ImportDialog } from '../components/ImportDialog';
import { ActiveFilters, ORG_CHIPS, OrgFilters, siteMatchesOrg } from '../components/Filters';
import { notSet } from './Customers';

export default function Sites() {
  const { sites, employees, customers, omNames, org, customerByCode, reload } = useMasters();
  const [importing, setImporting] = useState(false);
  const { data: settings } = useApi<any>('/settings');
  const perHead = settings?.budgetPerHead || 250;
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const [editing, setEditing] = useState<any | null>(null);
  const [showInactive, setShowInactive] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const id = params.get('site');
    if (id && sites.length) {
      const s = sites.find((x) => x.id === id);
      if (s) setEditing(JSON.parse(JSON.stringify(s)));
      const p = new URLSearchParams(params);
      p.delete('site');
      setParams(p, { replace: true });
    }
  }, [params, sites, setParams]);

  const empCount = useMemo(() => {
    const m = new Map<string, number>();
    employees.filter((e) => e.active !== false).forEach((e) => m.set(e.siteId, (m.get(e.siteId) || 0) + 1));
    return m;
  }, [employees]);
  const custFilter = params.get('cust') || '';
  const rows = sites.filter((s) => (showInactive || s.active !== false) && (!custFilter || s.customerCode === custFilter) && siteMatchesOrg(params, s));
  // v4.2.0 KPI cards
  const role = useRole();
  const activeSites = sites.filter((s) => s.active !== false);
  const nContracts = activeSites.reduce((a, s) => a + (s.contracts?.length || 0), 0);
  const nEmp = activeSites.reduce((a, s) => a + (empCount.get(s.id) || 0), 0);
  const budget = activeSites.reduce((a, s) => a + (s.monthlyBudget || 0), 0);
  const topBy = (val: (s: Site) => number, fmt: (v: number) => string = String): [string, string][] => [...activeSites].sort((a, b) => val(b) - val(a)).filter((s) => val(s) > 0).slice(0, 3).map((s) => [s.name, fmt(val(s))]);
  const toTable = () => document.getElementById('sites-table')?.scrollIntoView({ behavior: 'smooth' });

  const setC = (i: number, patch: Partial<Contract>) => setEditing((e: any) => ({ ...e, contracts: e.contracts.map((c: Contract, j: number) => (j === i ? { ...c, ...patch } : c)) }));
  const rateOf = (c: Contract) => Number(c.ratePerHead) > 0 ? Number(c.ratePerHead) : perHead;
  const contractBudget = (c: Contract) => (Number(c.approvedPoHeadcount) > 0 ? Number(c.approvedPoHeadcount) * rateOf(c) : Number(c.monthlyBudget) || 0);

  const save = async () => {
    if (!editing?.name) return notifyError({ message: 'Site name is required' });
    const seen = new Set<string>();
    for (const c of editing.contracts || []) {
      const code = String(c.code || '').trim().toLowerCase();
      if (!code) continue;
      if (seen.has(code)) return notifyError({ message: `Duplicate contract code "${c.code}". Each contract on a site must have a unique code.` });
      seen.add(code);
    }
    setSaving(true);
    try {
      const body = { ...editing, aliases: typeof editing.aliases === 'string' ? editing.aliases : (editing.aliases || []).join(', ') };
      if (editing.id) await api(`/sites/${editing.id}`, { method: 'PUT', body });
      else await api('/sites', { method: 'POST', body });
      notifyOk(editing.id ? 'Site updated' : 'Site added');
      setEditing(null);
      await reload();
    } catch (e) {
      notifyError(e);
    } finally {
      setSaving(false);
    }
  };
  const remove = (s: Site) =>
    modals.openConfirmModal({
      title: `Remove ${s.name}?`,
      children: <Text size="sm">If this site is used in any transaction it is marked inactive instead, so history is kept.</Text>,
      labels: { confirm: 'Remove', cancel: 'Keep' },
      confirmProps: { color: 'red' },
      onConfirm: async () => {
        try {
          const r = await api(`/sites/${s.id}`, { method: 'DELETE' });
          notifyOk(r.deactivated ? 'Site marked inactive' : 'Site deleted');
          setEditing(null);
          reload();
        } catch (e) {
          notifyError(e);
        }
      },
    });

  return (
    <>
      <MastersTabs />
      <PageHeader
        title="Sites"
        subtitle={`Client sites with their customer, OP manager, Segment / Business unit / Region (inherited from the customer unless set here) and contracts. Contract budget = approved PO headcount × rate per head (default ₹${perHead} a month).`}
        actions={
          <>
            <Button variant="default" leftSection={<IconFileImport size={16} />} onClick={() => setImporting(true)}>Import from Excel</Button>
            <Button variant="default" leftSection={<IconDownload size={16} />} onClick={() => download('/export/sites', { kind: 'master' })}>Export</Button>
            <Button leftSection={<IconPlus size={16} />} onClick={() => setEditing({ name: '', contracts: [], aliases: [], active: true })}>Add site</Button>
          </>
        }
      />
      <SimpleGrid cols={{ base: 2, md: role.amounts ? 4 : 3 }} mb="md">
        <KpiCard label="Active sites" value={activeSites.length} hint={`${sites.length - activeSites.length} inactive`} icon={IconBuilding} color="indigo" active={!showInactive}
          info={{ what: 'Client sites that can receive uniforms.', formula: 'sites with Active on', scope: 'All sites you can see', topTitle: 'Most contracts', top: topBy((s) => s.contracts?.length || 0) }}
          onClick={() => { setShowInactive(false); toTable(); }} drillHint="Click to list them" />
        <KpiCard label="Contracts" value={nContracts} hint="on active sites" icon={IconFileText} color="violet"
          info={{ what: 'Contracts (work orders) on active sites; each carries an approved PO headcount and budget.', formula: 'count of contracts on active sites', scope: 'All sites you can see', topTitle: 'Most contracts', top: topBy((s) => s.contracts?.length || 0) }}
          onClick={() => nav('/contracts')} drillHint="Click to open the Contracts master" />
        <KpiCard label="Employees" value={nEmp} hint="active, on active sites" icon={IconUsers} color="blue"
          info={{ what: 'Active employees linked to the active sites.', formula: 'count of employees not exited', scope: 'All sites you can see', topTitle: 'Top sites', top: topBy((s) => empCount.get(s.id) || 0) }}
          onClick={() => nav('/employees')} drillHint="Click to open Employees" />
        {role.amounts && <KpiCard label="Monthly budget" value={compactMoney(budget)} hint={`₹${perHead} per approved head`} icon={IconCash} color="teal"
          info={{ what: 'Total monthly uniform budget of the active sites.', formula: 'sum of contract budgets: approved PO headcount × per-head rate, or the baseline estimate', scope: 'Per month, all sites you can see', topTitle: 'Top sites', top: topBy((s) => s.monthlyBudget || 0, money) }}
          onClick={() => nav('/budgets?groupBy=site')} drillHint="Click to see budget vs actual by site" />}
      </SimpleGrid>
      <Group gap="sm" mb="sm" wrap="wrap">
        <Select placeholder="Customer: all" data={customers.filter((x) => x.active !== false).map((x) => ({ value: x.code, label: x.name }))} value={custFilter || null} onChange={(v) => { const p = new URLSearchParams(params); if (v) p.set('cust', v); else p.delete('cust'); setParams(p, { replace: true }); }} searchable clearable w={240} aria-label="Customer" />
        <OrgFilters params={params} setParams={setParams} />
      </Group>
      <ActiveFilters params={params} setParams={setParams} defs={[{ key: 'cust', label: 'Customer', format: (v) => customerByCode.get(v)?.name || v }, ...ORG_CHIPS]} />
      <div id="sites-table" style={{ scrollMarginTop: 80 }} />
      <DataTable<Site>
        data={rows}        searchKeys={['name', 'siteCode', 'customerName', 'opManager', 'siteManager', (s) => (s.aliases || []).join(' '), (s) => s.contracts.map((c) => `${c.name} ${c.code}`).join(' ')]}
        searchPlaceholder="Search site, customer, contract, OP manager"
        onRowClick={(s) => setEditing(JSON.parse(JSON.stringify(s)))}
        defaultSort={{ key: 'name', dir: 'asc' }}
        pageSize={50}
        minWidth={900}
        toolbar={<Switch label="Show inactive" checked={showInactive} onChange={(e) => setShowInactive(e.currentTarget.checked)} />}
        columns={[
          { key: 'name', label: 'Site', render: (s) => <div><Text size="sm" fw={600}>{s.name}</Text>{s.siteCode && <Text size="xs" c="dimmed" ff="monospace">{s.siteCode}</Text>}</div> },
          { key: 'customerName', label: 'Customer', render: (s) => <Text size="sm" truncate maw={220}>{s.customerName || '–'}</Text> },
          { key: 'opManager', label: 'OP manager', render: (s) => <Text size="sm" truncate maw={170}>{s.opManager || '–'}</Text> },
          ...(['Segment', 'BusinessUnit', 'Region'] as const).map((f) => ({
            key: `eff${f}`, label: f === 'BusinessUnit' ? 'BU' : f, exportValue: (s: Site) => (s as any)[`eff${f}`] || '',
            render: (s: Site) => { const v = (s as any)[`eff${f}`]; const own = (s as any)[f === 'BusinessUnit' ? 'businessUnit' : f.toLowerCase()]; return v ? <Tooltip label={own ? 'Set on this site (overrides the customer)' : 'Inherited from the customer'} withArrow><Text size="sm" fs={own ? undefined : 'italic'}>{v}</Text></Tooltip> : notSet(''); },
          })),
          {
            key: 'contracts', label: 'Contracts', sortValue: (s) => s.contracts.length,
            render: (s) => (
              <Tooltip multiline w={320} withArrow openDelay={200} disabled={!s.contracts.length}
                label={s.contracts.map((c) => `${c.name}: ${c.approvedPoHeadcount ? `${c.approvedPoHeadcount} HC → ` : ''}${money(c.monthlyBudget)}${c.opManager ? ` (${c.opManager})` : ''}`).join('\n')} style={{ whiteSpace: 'pre-line' }}>
                <Badge variant="light" color={s.contracts.length ? 'indigo' : 'gray'}>{s.contracts.length}</Badge>
              </Tooltip>
            ),
          },
          ...(role.amounts ? [{ key: 'monthlyBudget', label: 'Monthly budget', align: 'right' as const, render: (s: Site) => money(s.monthlyBudget) }] : []),
          { key: 'employees', label: 'Employees', align: 'right', sortValue: (s) => empCount.get(s.id) || 0, render: (s) => empCount.get(s.id) || 0 },
          { key: 'active', label: 'Status', render: (s) => (s.active === false ? <Badge color="gray" variant="light">Inactive</Badge> : <Badge color="teal" variant="light">Active</Badge>) },
        ]}
      />

      <Modal opened={!!editing} onClose={() => setEditing(null)} size="xl" title={<Text fw={700}>{editing?.id ? `Edit ${editing.name}` : 'Add site'}</Text>}>
        {editing && (
          <Stack>
            <SimpleGrid cols={{ base: 1, sm: 2 }}>
              <TextInput label="Site name" required value={editing.name} onChange={(e) => { const v = e.currentTarget.value; setEditing((x: any) => ({ ...x, name: v })); }} />
              <TextInput label="Site code" value={editing.siteCode || ''} onChange={(e) => { const v = e.currentTarget.value; setEditing((x: any) => ({ ...x, siteCode: v })); }} />
              <Select label="Customer" data={customers.filter((c) => c.active !== false || c.code === editing.customerCode).map((c) => ({ value: c.code, label: c.name }))} value={editing.customerCode || null} onChange={(v) => setEditing((x: any) => ({ ...x, customerCode: v }))} searchable clearable />
              <Select label="Site OP manager" data={omNames} value={editing.opManager || null} onChange={(v) => setEditing((x: any) => ({ ...x, opManager: v || '' }))} searchable clearable />
              <TextInput label="Site manager" value={editing.siteManager || ''} onChange={(e) => { const v = e.currentTarget.value; setEditing((x: any) => ({ ...x, siteManager: v })); }} />
              <TextInput label="City" value={editing.city || ''} onChange={(e) => { const v = e.currentTarget.value; setEditing((x: any) => ({ ...x, city: v })); }} />
              <TextInput label="Contact" value={editing.contact || ''} onChange={(e) => { const v = e.currentTarget.value; setEditing((x: any) => ({ ...x, contact: v })); }} />
              <TextInput label="Other names (aliases)" description="Comma separated" value={Array.isArray(editing.aliases) ? editing.aliases.join(', ') : editing.aliases || ''} onChange={(e) => { const v = e.currentTarget.value; setEditing((x: any) => ({ ...x, aliases: v })); }} />
            </SimpleGrid>
            <Divider label="Segment / Business unit / Region" labelPosition="left" />
            <SimpleGrid cols={{ base: 1, sm: 3 }}>
              {([['segment', 'Segment'], ['businessUnit', 'Business unit'], ['region', 'Region']] as const).map(([k, l]) => {
                const inherited = (customerByCode.get(editing.customerCode)?.[k] as string) || '';
                return <Autocomplete key={k} label={l} data={org[k] || []} value={editing[k] || ''} onChange={(v) => setEditing((x: any) => ({ ...x, [k]: v }))}
                  placeholder={inherited ? `${inherited} (from customer)` : 'Not set'} description={editing[k] ? 'Set on this site' : inherited ? 'Inherited from the customer' : 'Not set on the customer either'} />;
              })}
            </SimpleGrid>

            <Divider label={<Group gap={6}>Contracts <Anchor size="xs" onClick={() => { setEditing(null); nav(`/contracts?${editing.customerCode ? `cust=${encodeURIComponent(editing.customerCode)}` : ''}`); }}>open the Contracts master <IconExternalLink size={11} /></Anchor></Group>} labelPosition="left" />
            <Box style={{ overflowX: 'auto' }}>
              <Table verticalSpacing={4} miw={760}>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th w={130}>Code</Table.Th>
                    <Table.Th>Contract name</Table.Th>
                    <Table.Th w={190}>OP manager</Table.Th>
                    <Table.Th w={95}>PO HC</Table.Th>
                    <Table.Th w={80}>Rate</Table.Th>
                    <Table.Th w={120}>Monthly budget</Table.Th>
                    <Table.Th w={60}>Active</Table.Th>
                    <Table.Th w={36} />
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {editing.contracts.map((c: Contract, i: number) => (
                    <Table.Tr key={i}>
                      <Table.Td><TextInput size="xs" value={c.code} onChange={(e) => setC(i, { code: e.currentTarget.value })} /></Table.Td>
                      <Table.Td><TextInput size="xs" value={c.name} onChange={(e) => setC(i, { name: e.currentTarget.value })} /></Table.Td>
                      <Table.Td><Select size="xs" data={omNames} value={c.opManager || null} onChange={(v) => setC(i, { opManager: v || '' })} searchable clearable placeholder="Site OP manager" /></Table.Td>
                      <Table.Td><NumberInput size="xs" min={0} value={c.approvedPoHeadcount ?? ''} onChange={(v) => setC(i, { approvedPoHeadcount: v === '' ? null : Number(v) })} /></Table.Td>
                      <Table.Td><Tooltip label="Rate per head per month (change it in Contracts)" withArrow><Text size="xs" className="num">{money(rateOf(c))}</Text></Tooltip></Table.Td>
                      <Table.Td>
                        {Number(c.approvedPoHeadcount) > 0 ? (
                          <Tooltip label={`${c.approvedPoHeadcount} × ${money(rateOf(c))}`} withArrow><Text size="sm" fw={600} className="num">{money(contractBudget(c))}</Text></Tooltip>
                        ) : (
                          <NumberInput size="xs" min={0} prefix="₹" thousandSeparator="," value={c.monthlyBudget ?? 0} onChange={(v) => setC(i, { monthlyBudget: Number(v) || 0 })} />
                        )}
                      </Table.Td>
                      <Table.Td><Switch size="xs" checked={c.active !== false} onChange={(e) => setC(i, { active: e.currentTarget.checked })} /></Table.Td>
                      <Table.Td><ActionIcon variant="subtle" color="red" onClick={() => setEditing((x: any) => ({ ...x, contracts: x.contracts.filter((_: any, j: number) => j !== i) }))}><IconTrash size={15} /></ActionIcon></Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Box>
            <Group justify="space-between">
              <Button size="xs" variant="light" leftSection={<IconPlus size={14} />} onClick={() => setEditing((x: any) => ({ ...x, contracts: [...x.contracts, { code: '', name: '', opManager: '', approvedPoHeadcount: null, monthlyBudget: 0, budgetSource: 'Baseline Estimate', active: true }] }))}>Add contract</Button>
              <Text size="sm" fw={600}>Site budget {money(editing.contracts.filter((c: Contract) => c.active !== false).reduce((a: number, c: Contract) => a + contractBudget(c), 0))} / month</Text>
            </Group>
            <Text size="xs" c="dimmed">Enter the approved PO headcount and the budget is calculated (HC × rate per head, default ₹{perHead}). Without a headcount, type a baseline monthly budget. Dates, PO number, rate and contracts covering several sites are kept in the Contracts master; a contract on several sites shows this site's share here.</Text>

            <Group justify="space-between" mt="sm">
              <Group gap="xs">
                {editing.id && editing.active !== false && <Button variant="subtle" color="red" onClick={() => remove(editing)}>Remove</Button>}
                {editing.id && editing.active === false && <Button variant="subtle" onClick={() => setEditing((x: any) => ({ ...x, active: true }))}>Reactivate</Button>}
                {editing.id && <Button variant="subtle" onClick={() => { setEditing(null); nav(`/deliveries?party=${editing.id}`); }}>View deliveries</Button>}
              </Group>
              <Group>
                <Button variant="default" onClick={() => setEditing(null)}>Cancel</Button>
                <Button onClick={save} loading={saving}>{editing.id ? 'Save' : 'Add'}</Button>
              </Group>
            </Group>
          </Stack>
        )}
      </Modal>
      <ImportDialog kind="sites" title="Import sites" opened={importing} onClose={() => setImporting(false)} matchLabel="site code or name"
        help="One row per site: name, site code, customer (must exist), OP manager, site manager, city, Segment / Business unit / Region (blank = inherited from the customer), active. Existing sites are updated or skipped, as you choose. The reviewed Segment / BU / Region suggestions file (Customers and Sites sheets with Keep?) can be uploaded here too: only those three fields change, customers and sites in one import. The whole import can be undone." />
    </>
  );
}
