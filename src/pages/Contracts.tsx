// v4.3.0: Contracts master. A contract belongs to a customer, covers one or more sites, has an OP manager, start and
// end dates, an approved PO headcount, a rate per head per month (default the Settings value, 250), a PO number and a
// status. Budget = headcount x rate (or the baseline when there is no headcount). Sites show their share of it.
// v4.4.0: the rate comes from the rate table in Settings (by Segment / BU / Zone / Region, effective from a month)
// unless the contract has its own rate; the budget of a month uses that month's approved headcount from the
// contract's timeline (tab "Timeline"), which can be exported to and imported from Excel.
import { useMemo, useState } from 'react';
import { ActionIcon, Anchor, Badge, Button, Group, Menu, Modal, MultiSelect, NumberInput, Select, SimpleGrid, Stack, Switch, Table, Tabs, Text, TextInput, Tooltip } from '@mantine/core';
import { modals } from '@mantine/modals';
import { IconAlertTriangle, IconCalendarStats, IconCash, IconDots, IconDownload, IconEdit, IconFileImport, IconFileText, IconPlus, IconTrash, IconUsers } from '@tabler/icons-react';
import { download } from '../api';
import { ContractTimeline, TimelineImportDialog, monthLabel } from '../components/ContractTimeline';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { notifyError, notifyOk, useMasters, useRole } from '../data';
import { compactMoney, date, money, qty } from '../format';
import type { MasterContract } from '../types';
import { DataTable, KpiCard, PageHeader } from '../components/ui';
import MastersTabs from '../components/MastersTabs';
import { ImportDialog } from '../components/ImportDialog';
import { ActiveFilters, NOT_SET, ORG_CHIPS, ORG_KEYS, OrgFilters, QuickChips, listParam } from '../components/Filters';

const STATUS_COLOR: Record<string, string> = { Active: 'teal', 'On hold': 'yellow', Expired: 'orange', Closed: 'gray' };
const today = () => new Date().toISOString().slice(0, 10);
const plusDays = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const isDate = (v: string) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v);

export default function Contracts() {
  const { contracts, customers, sites, omNames, settings, org, reload } = useMasters();
  const role = useRole();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const [editing, setEditing] = useState<any | null>(null);
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [tlImport, setTlImport] = useState(false);
  const [tab, setTab] = useState<string | null>('details');
  const perHead = Number(settings.budgetPerHead) || 250;
  const status = params.get('status') || '';
  const cust = params.get('cust') || '';
  const om = params.get('om') || '';
  const expiring = params.get('expiring') === '1';
  const set = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v ? p.set(k, v) : p.delete(k));
    setParams(p, { replace: true });
  };

  const orgOk = (c: MasterContract) => ORG_KEYS.every(([k, field]) => { const want = listParam(params, k); return !want.length || want.includes((c as any)[field] || NOT_SET); });
  const base = useMemo(() => contracts.filter((c) => (!cust || c.customerCode === cust) && (!om || c.opManager === om) && orgOk(c)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [contracts, cust, om, params]);
  const soon = (c: MasterContract) => c.status === 'Active' && !!c.endDate && c.endDate >= today() && c.endDate <= plusDays(60);
  const rows = useMemo(() => base.filter((c) => (!status ? c.status !== 'Closed' : status === 'all' ? true : c.status === status) && (!expiring || soon(c))), [base, status, expiring]);
  const live = base.filter((c) => c.status === 'Active' && c.active !== false);
  const hc = live.reduce((a, c) => a + (Number(c.approvedPoHeadcount) || 0), 0);
  const budget = live.reduce((a, c) => a + (c.budget || 0), 0);
  const soonList = base.filter(soon);
  const top = (list: MasterContract[], val: (c: MasterContract) => number, fmt: (n: number) => string = String): [string, string][] => [...list].sort((a, b) => val(b) - val(a)).slice(0, 3).map((c) => [c.name || c.code, fmt(val(c))]);

  const open = (c?: MasterContract, t = 'details') => { setTab(t); setEditing(c ? JSON.parse(JSON.stringify(c)) : { code: '', name: '', customerCode: cust || null, siteIds: [], opManager: '', startDate: '', endDate: '', approvedPoHeadcount: null, ratePerHead: null, rateOverride: false, poNumber: '', monthlyBudget: 0, status: 'Active', allocation: {} }); };
  const save = async () => {
    const e = editing;
    if (!String(e.code || '').trim()) return notifyError({ message: 'Contract code is required' });
    if (!e.siteIds?.length) return notifyError({ message: 'Choose at least one site' });
    if (!isDate(e.startDate) || !isDate(e.endDate)) return notifyError({ message: 'Dates must be YYYY-MM-DD' });
    if (e.startDate && e.endDate && e.endDate < e.startDate) return notifyError({ message: 'The end date is before the start date' });
    setSaving(true);
    try {
      const body = { code: e.code, name: e.name, customerCode: e.customerCode || '', siteIds: e.siteIds, opManager: e.opManager || '', startDate: e.startDate || '', endDate: e.endDate || '', approvedPoHeadcount: e.approvedPoHeadcount, rateOverride: !!e.rateOverride, ratePerHead: e.rateOverride ? Number(e.ratePerHead) || perHead : null, poNumber: e.poNumber || '', monthlyBudget: e.monthlyBudget || 0, status: e.status, allocation: e.allocation || {} };
      if (e.id) await api(`/contracts/${e.id}`, { method: 'PUT', body });
      else await api('/contracts', { method: 'POST', body });
      notifyOk(e.id ? 'Contract saved' : 'Contract added');
      setEditing(null);
      await reload();
    } catch (err) {
      notifyError(err);
    } finally {
      setSaving(false);
    }
  };
  const remove = (c: MasterContract, mode: 'deactivate' | 'delete') =>
    modals.openConfirmModal({
      title: mode === 'delete' ? `Delete contract ${c.code}?` : `Close contract ${c.code}?`,
      children: <Text size="sm">{mode === 'delete' ? 'A contract used on requests or DCs is closed instead of deleted, so history is kept.' : 'The contract is set to Closed: its budget no longer counts and it cannot be picked on new requests. You can set it Active again.'}</Text>,
      labels: { confirm: mode === 'delete' ? 'Delete' : 'Close contract', cancel: 'Keep' },
      confirmProps: { color: 'red' },
      onConfirm: async () => {
        try {
          const r = await api(`/contracts/${c.id}${mode === 'deactivate' ? '?mode=deactivate' : ''}`, { method: 'DELETE' });
          notifyOk(r.deactivated ? 'Contract closed' : 'Contract deleted');
          setEditing(null);
          reload();
        } catch (e) {
          notifyError(e);
        }
      },
    });

  const custOpts = customers.filter((c) => c.active !== false).map((c) => ({ value: c.code, label: c.name }));
  const siteOpts = sites.filter((s) => s.active !== false || editing?.siteIds?.includes(s.id)).map((s) => ({ value: s.id, label: `${s.name}${s.customerName ? ` · ${s.customerName}` : ''}` }));
  const e = editing;
  // the rate the server worked out (table or own); while editing the own rate, that one
  const eRate = e ? (e.rateOverride ? Number(e.ratePerHead) || perHead : Number(contracts.find((c) => c.id === e.id)?.ratePerHead) || perHead) : perHead;
  const eHc = e ? (e.id && e.monthHeadcount !== undefined && e.monthHeadcount !== null && e.headcountBasis !== 'contract' ? Number(e.monthHeadcount) : Number(e.approvedPoHeadcount)) : 0;
  const eBudget = e ? (eHc > 0 ? eHc * eRate : Number(e.monthlyBudget) || 0) : 0;

  return (
    <>
      <MastersTabs />
      <PageHeader
        title="Contracts"
        subtitle="Each contract: customer, sites, OP manager, dates, approved headcount per month (Timeline) and the rate per head from the rate table in Settings. Budget of a month = that month's approved headcount × rate. Sites show their share."
        actions={<>
          <Menu position="bottom-end" withinPortal>
            <Menu.Target><Button variant="default" leftSection={<IconCalendarStats size={16} />}>Timeline</Button></Menu.Target>
            <Menu.Dropdown>
              <Menu.Item leftSection={<IconDownload size={15} />} onClick={() => download('/export/contract-timeline')}>Export timeline (Excel)</Menu.Item>
              <Menu.Item leftSection={<IconFileImport size={15} />} onClick={() => setTlImport(true)}>Import timeline (Excel)</Menu.Item>
              <Menu.Item leftSection={<IconFileImport size={15} />} onClick={() => nav('/billing-import')}>Import from billing workbook</Menu.Item>
            </Menu.Dropdown>
          </Menu>
          <Button variant="default" leftSection={<IconFileImport size={16} />} onClick={() => setImporting(true)}>Import from Excel</Button>
          <Button leftSection={<IconPlus size={16} />} onClick={() => open()}>Add contract</Button>
        </>}
      />
      <SimpleGrid cols={{ base: 2, md: role.amounts ? 4 : 3 }} mb="md">
        <KpiCard label="Active contracts" value={live.length} hint={`${base.length - live.length} on hold, expired or closed`} icon={IconFileText} color="indigo" active={status === 'Active'}
          info={{ what: 'Contracts with status Active; only these count in budgets and can be picked on new requests.', formula: 'status = Active', scope: 'Filters below', topTitle: 'Largest headcount', top: top(live, (c) => Number(c.approvedPoHeadcount) || 0) }}
          onClick={() => set({ status: status === 'Active' ? null : 'Active' })} drillHint={status === 'Active' ? 'Click to clear the filter' : 'Click to list them'} />
        <KpiCard label="Approved headcount" value={qty(hc)} hint="on active contracts" icon={IconUsers} color="blue"
          info={{ what: 'People the customers have approved on their purchase orders.', formula: 'Σ approved PO headcount of active contracts', scope: 'Filters below', topTitle: 'Largest', top: top(live, (c) => Number(c.approvedPoHeadcount) || 0) }}
          onClick={() => nav('/budgets?groupBy=contract')} drillHint="Click to see budget vs actual per contract" />
        {role.amounts && <KpiCard label="Monthly budget" value={compactMoney(budget)} hint="headcount × rate" icon={IconCash} color="teal"
          info={{ what: 'Monthly uniform budget of the active contracts.', formula: 'Σ approved PO headcount × rate per head (baseline when no headcount)', scope: 'Per month, filters below', topTitle: 'Largest', top: top(live, (c) => c.budget || 0, money) }}
          onClick={() => nav('/budgets?groupBy=contract')} drillHint="Click to see budget vs actual per contract" />}
        <KpiCard label="Ending in 60 days" value={soonList.length} hint={soonList.length ? 'renew or close them' : 'none'} icon={IconAlertTriangle} color={soonList.length ? 'orange' : 'teal'} active={expiring}
          info={{ what: 'Active contracts whose end date falls in the next 60 days.', formula: 'today ≤ end date ≤ today + 60 days', scope: 'Filters below', topTitle: 'Ending first', top: [...soonList].sort((a, b) => String(a.endDate).localeCompare(String(b.endDate))).slice(0, 3).map((c) => [c.name || c.code, date(c.endDate!)]) }}
          onClick={() => set({ expiring: expiring ? null : '1' })} drillHint={expiring ? 'Click to clear the filter' : 'Click to list them'} />
      </SimpleGrid>

      <Group gap="sm" mb="sm" wrap="wrap">
        <QuickChips label="Status" value={status} onChange={(v) => set({ status: v || null })} options={[
          { value: '', label: 'Open', tip: 'Active, on hold and expired' },
          ...org.contractStatuses.map((s) => ({ value: s, label: s, color: STATUS_COLOR[s], count: base.filter((c) => c.status === s).length })),
          { value: 'all', label: 'All', count: base.length },
        ]} />
        <Select placeholder="Customer: all" data={custOpts} value={cust || null} onChange={(v) => set({ cust: v })} searchable clearable w={220} aria-label="Customer" />
        <Select placeholder="OP manager: all" data={omNames} value={om || null} onChange={(v) => set({ om: v })} searchable clearable w={200} aria-label="OP manager" />
        <OrgFilters params={params} setParams={setParams} />
      </Group>
      <ActiveFilters params={params} setParams={setParams} defs={[{ key: 'status', label: 'Status' }, { key: 'cust', label: 'Customer', format: (v) => customers.find((c) => c.code === v)?.name || v }, { key: 'om', label: 'OP manager' }, { key: 'expiring', label: 'Ending in 60 days', format: () => 'yes' }, ...ORG_CHIPS]} />

      <DataTable<MasterContract>
        data={rows}
        tableId="contracts"
        exportName="contracts"
        searchKeys={['code', 'name', 'customerName', 'siteNames', 'opManager', 'poNumber']}
        searchPlaceholder="Search code, name, customer, site, PO"
        onRowClick={(c) => open(c)}
        defaultSort={{ key: 'code', dir: 'asc' }}
        minWidth={1150}
        totalRow={(rs) => ({ approvedPoHeadcount: qty(rs.reduce((a, c) => a + (Number(c.approvedPoHeadcount) || 0), 0)), budget: money(rs.reduce((a, c) => a + (c.budget || 0), 0)) })}
        columns={[
          { key: 'code', label: 'Code', render: (c) => <Text size="sm" ff="monospace" fw={600}>{c.code}</Text> },
          { key: 'name', label: 'Contract', render: (c) => <Text size="sm" truncate maw={220}>{c.name}</Text> },
          { key: 'customerName', label: 'Customer', render: (c) => c.customerCode ? <Anchor size="sm" onClick={(x) => { x.stopPropagation(); nav(`/customers?customer=${encodeURIComponent(c.customerCode!)}`); }}>{c.customerName || c.customerCode}</Anchor> : <Text size="sm" c="dimmed">–</Text> },
          {
            key: 'siteNames', label: 'Sites', exportValue: (c) => c.siteNames,
            render: (c) => (
              <Group gap={4} wrap="wrap" maw={260} onClick={(x) => x.stopPropagation()}>
                {(c.sites || []).slice(0, 2).map((s) => <Anchor key={s.id} size="sm" onClick={() => nav(`/sites?site=${s.id}`)}>{s.name}</Anchor>)}
                {(c.sites || []).length > 2 && <Tooltip label={c.siteNames} multiline w={300}><Badge size="sm" variant="light">+{c.sites!.length - 2}</Badge></Tooltip>}
              </Group>
            ),
          },
          { key: 'opManager', label: 'OP manager', render: (c) => <Text size="sm" truncate maw={160}>{c.opManager || '–'}</Text> },
          { key: 'startDate', label: 'Start', render: (c) => (c.startDate ? date(c.startDate) : '–') },
          { key: 'endDate', label: 'End', render: (c) => (c.endDate ? <Text size="sm" c={c.expired ? 'red' : soon(c) ? 'orange' : undefined}>{date(c.endDate)}</Text> : '–') },
          { key: 'approvedPoHeadcount', label: 'PO HC', align: 'right', title: 'Approved PO headcount', render: (c) => (c.approvedPoHeadcount ? qty(c.approvedPoHeadcount) : <Text size="sm" c="dimmed">–</Text>) },
          ...(role.amounts ? [
            { key: 'ratePerHead', label: 'Rate / head', align: 'right' as const, exportValue: (c: MasterContract) => c.ratePerHead, render: (c: MasterContract) => <Tooltip label={c.rateOverride ? 'Own rate of this contract' : c.rateSource || 'Rate table'} withArrow><Text size="sm" c={c.rateOverride ? 'violet' : undefined}>{money(c.ratePerHead)}</Text></Tooltip> },
            { key: 'budget', label: 'Budget / month', align: 'right' as const, render: (c: MasterContract) => <Tooltip label={c.monthHeadcount ? `${c.budgetMonth ? monthLabel(c.budgetMonth) : 'This month'}: ${c.monthHeadcount} × ${money(c.ratePerHead)}${c.headcountBasis === 'carried' && c.carriedFrom ? ` (carried forward from ${monthLabel(c.carriedFrom)})` : ''}` : 'Baseline (no headcount)'} withArrow><Text size="sm" fw={600}>{money(c.budget || 0)}</Text></Tooltip> },
          ] : []),
          { key: 'poNumber', label: 'PO number', defaultHidden: true },
          { key: 'segment', label: 'Segment', defaultHidden: true, render: (c) => c.segment || <Text size="xs" c="dimmed">Not set</Text> },
          { key: 'businessUnit', label: 'BU', defaultHidden: true, render: (c) => c.businessUnit || <Text size="xs" c="dimmed">Not set</Text> },
          { key: 'region', label: 'Region', defaultHidden: true, render: (c) => c.region || <Text size="xs" c="dimmed">Not set</Text> },
          { key: 'zone', label: 'Zone', defaultHidden: true, render: (c) => c.zone || <Text size="xs" c="dimmed">–</Text> },
          { key: 'timelineMonths', label: 'Timeline', align: 'right', title: 'Months of approved headcount stored', render: (c) => (c.timelineMonths ? <Badge size="sm" variant="light" color={c.headcountBasis === 'carried' ? 'yellow' : 'teal'}>{c.timelineMonths} mo{c.headcountBasis === 'carried' ? ' · carried' : ''}</Badge> : <Text size="xs" c="dimmed">–</Text>) },
          { key: 'status', label: 'Status', render: (c) => <Badge variant="light" color={STATUS_COLOR[c.status] || 'gray'}>{c.status}</Badge> },
          {
            key: '_act', label: '', sortable: false, width: 44,
            render: (c) => (
              <Menu position="bottom-end" withinPortal>
                <Menu.Target><ActionIcon variant="subtle" color="gray" onClick={(x) => x.stopPropagation()} aria-label="Actions"><IconDots size={16} /></ActionIcon></Menu.Target>
                <Menu.Dropdown onClick={(x) => x.stopPropagation()}>
                  <Menu.Item leftSection={<IconEdit size={15} />} onClick={() => open(c)}>Edit</Menu.Item>
                  <Menu.Item leftSection={<IconCalendarStats size={15} />} onClick={() => open(c, 'timeline')}>Timeline</Menu.Item>
                  <Menu.Item onClick={() => nav(`/budgets?groupBy=contract&contract=${encodeURIComponent(c.code)}`)}>Budget vs actual</Menu.Item>
                  <Menu.Item onClick={() => nav(`/requests?contract=${encodeURIComponent(c.code)}`)}>Requests</Menu.Item>
                  {c.status !== 'Closed' ? <Menu.Item color="red" leftSection={<IconTrash size={15} />} onClick={() => remove(c, 'deactivate')}>Close (deactivate)</Menu.Item>
                    : <Menu.Item color="red" leftSection={<IconTrash size={15} />} onClick={() => remove(c, 'delete')}>Delete</Menu.Item>}
                </Menu.Dropdown>
              </Menu>
            ),
          },
        ]}
      />

      <Modal opened={!!e} onClose={() => setEditing(null)} size={e?.id && tab === 'timeline' ? 1100 : 'xl'} title={<Text fw={700}>{e?.id ? `Contract ${e.code}` : 'Add contract'}</Text>}>
        {e && e.id && (
          <Tabs value={tab} onChange={setTab} mb="sm">
            <Tabs.List>
              <Tabs.Tab value="details" leftSection={<IconEdit size={14} />}>Details</Tabs.Tab>
              <Tabs.Tab value="timeline" leftSection={<IconCalendarStats size={14} />}>Timeline{e.timelineMonths ? ` (${e.timelineMonths})` : ''}</Tabs.Tab>
            </Tabs.List>
          </Tabs>
        )}
        {e && e.id && tab === 'timeline' && <ContractTimeline id={e.id} code={e.code} canEdit onSaved={reload} />}
        {e && (!e.id || tab !== 'timeline') && (
          <Stack>
            <SimpleGrid cols={{ base: 1, sm: 2 }}>
              <TextInput label="Contract code" required value={e.code} onChange={(x) => { const v = x.currentTarget.value; setEditing((y: any) => ({ ...y, code: v })); }} description={e.id ? 'Cannot change once used on requests or DCs' : 'Unique'} />
              <TextInput label="Contract name" value={e.name || ''} onChange={(x) => { const v = x.currentTarget.value; setEditing((y: any) => ({ ...y, name: v })); }} placeholder="Defaults to the code" />
              <Select label="Customer" data={custOpts} value={e.customerCode || null} onChange={(v) => setEditing((y: any) => ({ ...y, customerCode: v }))} searchable clearable description="Default: the customer of the first site" />
              <Select label="OP manager" data={omNames} value={e.opManager || null} onChange={(v) => setEditing((y: any) => ({ ...y, opManager: v || '' }))} searchable clearable />
              <MultiSelect label="Sites" required data={siteOpts} value={e.siteIds || []} onChange={(v) => setEditing((y: any) => ({ ...y, siteIds: v }))} searchable style={{ gridColumn: '1 / -1' }} maxDropdownHeight={260}
                description={e.customerCode ? `${sites.filter((s) => s.customerCode === e.customerCode && s.active !== false).length} sites of this customer` : undefined} />
              <TextInput label="Start date" placeholder="YYYY-MM-DD" value={e.startDate || ''} error={!isDate(e.startDate || '') ? 'YYYY-MM-DD' : undefined} onChange={(x) => { const v = x.currentTarget.value; setEditing((y: any) => ({ ...y, startDate: v })); }} type="date" />
              <TextInput label="End date" placeholder="YYYY-MM-DD" value={e.endDate || ''} error={!isDate(e.endDate || '') ? 'YYYY-MM-DD' : e.startDate && e.endDate && e.endDate < e.startDate ? 'Before the start date' : undefined} onChange={(x) => { const v = x.currentTarget.value; setEditing((y: any) => ({ ...y, endDate: v })); }} type="date" />
              <NumberInput label="Approved PO headcount" min={0} value={e.approvedPoHeadcount ?? ''} onChange={(v) => setEditing((y: any) => ({ ...y, approvedPoHeadcount: v === '' ? null : Number(v) }))} />
              <Stack gap={4}>
                <Switch size="sm" label="Own rate for this contract" checked={!!e.rateOverride} onChange={(x) => { const on = x.currentTarget.checked; setEditing((y: any) => ({ ...y, rateOverride: on, ratePerHead: on ? y.ratePerHead || eRate : null })); }} />
                {e.rateOverride
                  ? <NumberInput aria-label="Rate per head per month" min={1} prefix="₹" value={e.ratePerHead ?? eRate} onChange={(v) => setEditing((y: any) => ({ ...y, ratePerHead: Number(v) || perHead }))} description="Beats the rate table for every month" />
                  : <Text size="sm">Rate table: <b>{money(eRate)}</b> a head a month <Text span size="xs" c="dimmed">{contracts.find((c) => c.id === e.id)?.rateSource || 'Settings > Budget rates'}</Text></Text>}
              </Stack>
              <TextInput label="PO number" value={e.poNumber || ''} onChange={(x) => { const v = x.currentTarget.value; setEditing((y: any) => ({ ...y, poNumber: v })); }} />
              <Select label="Status" data={org.contractStatuses} value={e.status || 'Active'} onChange={(v) => setEditing((y: any) => ({ ...y, status: v || 'Active' }))} allowDeselect={false} />
              {!(Number(e.approvedPoHeadcount) > 0) && <NumberInput label="Baseline monthly budget" description="Used only when there is no headcount" min={0} prefix="₹" thousandSeparator="," value={e.monthlyBudget ?? 0} onChange={(v) => setEditing((y: any) => ({ ...y, monthlyBudget: Number(v) || 0 }))} />}
            </SimpleGrid>
            {(e.siteIds || []).length > 1 && Number(e.approvedPoHeadcount) > 0 && (
              <>
                <Text size="sm" fw={600}>Headcount per site <Text span size="xs" c="dimmed">(optional; blank shares the rest equally)</Text></Text>
                <Table verticalSpacing={4} withTableBorder>
                  <Table.Tbody>
                    {e.siteIds.map((id: string) => (
                      <Table.Tr key={id}>
                        <Table.Td><Text size="sm">{sites.find((s) => s.id === id)?.name || id}</Text></Table.Td>
                        <Table.Td w={140}><NumberInput size="xs" min={0} value={e.allocation?.[id]?.hc ?? ''} onChange={(v) => setEditing((y: any) => ({ ...y, allocation: { ...(y.allocation || {}), [id]: { ...(y.allocation?.[id] || {}), hc: v === '' ? null : Number(v) } } }))} /></Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              </>
            )}
            <Group justify="space-between" wrap="wrap">
              {role.amounts ? <Badge size="lg" variant="light" color="teal" tt="none">Budget {money(eBudget)} / month{eHc > 0 ? ` = ${eHc} × ${money(eRate)}${e.budgetMonth ? ` (${monthLabel(e.budgetMonth)})` : ''}` : ' (baseline)'}</Badge> : <span />}
              <Group gap="xs">
                {e.id && <Switch label="Active" checked={e.status === 'Active'} onChange={(x) => { const on = x.currentTarget.checked; setEditing((y: any) => ({ ...y, status: on ? 'Active' : 'On hold' })); }} />}
                {e.id && e.status !== 'Closed' && <Button variant="subtle" color="red" onClick={() => remove(e, 'deactivate')}>Close contract</Button>}
                <Button variant="default" onClick={() => setEditing(null)}>Cancel</Button>
                <Button onClick={save} loading={saving}>{e.id ? 'Save' : 'Add'}</Button>
              </Group>
            </Group>
          </Stack>
        )}
      </Modal>
      <ImportDialog kind="contracts" title="Import contracts" opened={importing} onClose={() => setImporting(false)} matchLabel="contract code"
        help="One row per contract: code, name, customer, sites (comma separated names or codes), OP manager, start and end, approved PO headcount, rate per head (blank = rate table in Settings; a value = the contract's own rate), PO number, status. Existing codes are updated or skipped, as you choose. The whole import can be undone." />
      <TimelineImportDialog opened={tlImport} onClose={() => setTlImport(false)} onDone={reload} />
    </>
  );
}
