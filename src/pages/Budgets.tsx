import { useMemo, useState } from 'react';
import { Badge, Box, Button, Card, Group, Modal, Progress, SegmentedControl, Select, SimpleGrid, Switch, Table, Text, Tooltip } from '@mantine/core';
import { MonthPickerInput } from '@mantine/dates';
import { IconAlertTriangle, IconCash, IconChartPie, IconDownload, IconExternalLink, IconPrinter, IconReceipt, IconRefresh } from '@tabler/icons-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import dayjs from 'dayjs';
import { download } from '../api';
import { useApi, useMasters } from '../data';
import { compactMoney, date, money, monthEndDate, monthLabel, pct, qty, thisMonth } from '../format';
import type { DcRow } from '../types';
import { DataTable, KpiCard, PageHeader, StatusBadge, TipRows, type Column } from '../components/ui';
import { ActiveFilters, ORG_CHIPS, OrgFilters, QuickChips, orgQuery } from '../components/Filters';

const GROUPS = [
  { value: 'contract', label: 'Contract' },
  { value: 'site', label: 'Site' },
  { value: 'customer', label: 'Customer' },
  { value: 'opManager', label: 'OP manager' },
];
export const HEALTH_COLOR: Record<string, string> = { Over: 'red', Near: 'orange', Within: 'teal' };

export function PctBar({ value, status }: { value: number | null; status: string }) {
  return (
    <Group gap={6} justify="flex-end" wrap="nowrap">
      <Progress value={Math.min(100, value ?? 100)} w={56} size="sm" color={HEALTH_COLOR[status]} />
      <Text size="sm" fw={600} c={HEALTH_COLOR[status]} className="num" w={48} ta="right">{value === null ? 'n/a' : pct(value)}</Text>
    </Group>
  );
}

export function DcListTable({ rows }: { rows: DcRow[] }) {
  const nav = useNavigate();
  return (
    <DataTable<DcRow>
      bare
      data={rows}
      pageSize={10}
      minWidth={680}
      defaultSort={{ key: 'date', dir: 'desc' }}
      searchKeys={['docNo', 'siteName', 'contractName', 'opManager', 'requesterName']}
      searchPlaceholder="Search DCs"
      onRowClick={(r) => nav(`/movement/${r.id}`)}
      columns={[
        { key: 'docNo', label: 'DC no', render: (r) => <Text size="sm" ff="monospace" fw={600} style={{ whiteSpace: 'nowrap' }}>{r.docNo}</Text> },
        { key: 'date', label: 'Date', render: (r) => <Text size="sm" style={{ whiteSpace: 'nowrap' }}>{date(r.date)}</Text> },
        { key: 'siteName', label: 'Site / contract', render: (r) => <div><Text size="sm" truncate maw={220}>{r.siteName}</Text><Text size="xs" c="dimmed" truncate maw={220}>{r.contractName}</Text></div> },
        { key: 'opManager', label: 'OP manager', render: (r) => <Text size="sm" truncate maw={140}>{r.opManager}</Text> },
        { key: 'qty', label: 'Qty', align: 'right', render: (r) => qty(r.qty) },
        { key: 'amount', label: 'Value', align: 'right', render: (r) => money(r.amount) },
        { key: 'porterCost', label: 'Porter', align: 'right', render: (r) => (r.porterCost ? money(r.porterCost) : '–') },
      ]}
    />
  );
}

export default function Budgets() {
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const { omNames, customers, sites, contracts, customerByCode, siteById } = useMasters();
  const now = thisMonth();
  // v4.4.0: the default period is the current financial year so far (FY 2026-27 starts April 2026)
  const fyStart = (() => { const y = Number(now.slice(0, 4)); return Number(now.slice(5, 7)) >= 4 ? `${y}-04` : `${y - 1}-04`; })();
  const from = params.get('from') || fyStart;
  const to = params.get('to') || now;
  const groupBy = params.get('groupBy') || 'site';
  const om = params.get('opManager') || '';
  const health = params.get('health') || '';
  const [hideEmpty, setHideEmpty] = useState(true);
  const [open, setOpen] = useState<any | null>(null);
  // v4.3.0: Segment / BU / Region, customer, site and contract filters (server side: budgets, cards, drill-downs and
  // the Excel export all use the same filters); status (Over / Near / Within) stays a client filter on the rows
  const cust = params.get('cust') || '';
  const site = params.get('site') || '';
  const contract = params.get('contract') || '';
  const org = orgQuery(params, ['cust', 'site', 'contract']);
  const qs = new URLSearchParams({ from, to, groupBy });
  if (om) qs.set('opManager', om);
  for (const [k, v] of new URLSearchParams(org)) qs.set(k, v);
  const fy = (() => { const [y, m] = from.split('-').map(Number); const start = m >= 4 ? y : y - 1; return from === `${start}-04` && to === `${start + 1}-03` ? String(start) : ''; })();
  const fyOpts = (() => { const y = Number(now.slice(0, 4)); const m = Number(now.slice(5, 7)); const cur = m >= 4 ? y : y - 1; return [cur, cur - 1, cur - 2].map((s) => ({ value: String(s), label: `FY ${s}-${String(s + 1).slice(2)}` })); })();
  const siteOpts = sites.filter((s) => s.active !== false && (!cust || s.customerCode === cust)).map((s) => ({ value: s.id, label: s.name }));
  const contractOpts = contracts.filter((x) => (!cust || x.customerCode === cust) && (!site || x.siteIds.includes(site))).map((x) => ({ value: x.code, label: `${x.code} · ${x.name}` }));
  const { data, loading } = useApi<any>(`/budgets?${qs}`);

  const setParam = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v ? p.set(k, v) : p.delete(k));
    setParams(p, { replace: true });
  };

  const rows = useMemo(
    () => (data?.rows || []).filter((r: any) => (!health || r.status === health) && (!hideEmpty || r.periodBudget > 0 || r.actual > 0)),
    [data, health, hideEmpty],
  );
  const t = data?.totals;
  const span = data?.period?.monthSpan || 1;

  const labelHeader = GROUPS.find((g) => g.value === groupBy)?.label || 'Group';
  const columns: Column<any>[] = [
    {
      key: 'label', label: labelHeader,
      render: (r) => (
        <Box maw={300}>
          <Text size="sm" fw={600} truncate>{r.label}</Text>
          <Text size="xs" c="dimmed" truncate>
            {groupBy === 'contract' ? [r.code, r.siteName].filter(Boolean).join(' · ') : groupBy === 'site' ? [r.customerName, r.opManager].filter(Boolean).join(' · ') : groupBy === 'customer' ? `${r.sites} sites · ${r.contracts} contracts` : `${r.sites} sites · ${r.contracts} contracts`}
          </Text>
        </Box>
      ),
    },
    { key: 'dcs', label: 'DCs', align: 'right' },
    { key: 'units', label: 'Units', align: 'right', render: (r) => qty(r.units) },
    {
      key: 'monthlyBudget', label: 'Monthly budget', align: 'right',
      render: (r) => (
        <Tooltip label={r.headcount ? `${r.headcount} approved PO HC × rate per head (default ₹${data?.perHead})` : 'Baseline estimate'} withArrow openDelay={300}>
          <Text size="sm" className="num">{money(r.monthlyBudget)}</Text>
        </Tooltip>
      ),
    },
    { key: 'periodBudget', label: `Period budget (${span} mo)`, align: 'right', render: (r) => money(r.periodBudget) },
    { key: 'actual', label: 'Actual', align: 'right', render: (r) => <Text size="sm" fw={600} className="num">{money(r.actual)}</Text> },
    { key: 'pct', label: '% used', align: 'right', sortValue: (r) => (r.pct === null ? 1e9 : r.pct), render: (r) => <PctBar value={r.pct} status={r.status} /> },
    { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
    { key: 'monthlyAmortised', label: 'Monthly amortised', align: 'right', render: (r) => <Tooltip label="Actual ÷ 12 (uniforms last a year)" withArrow openDelay={300}><Text size="sm" className="num">{money(r.monthlyAmortised)}</Text></Tooltip> },
    { key: 'porter', label: 'Porter', align: 'right', render: (r) => (r.porter ? money(r.porter) : '–') },
    { key: 'grandTotal', label: 'Grand total', align: 'right', render: (r) => <Text size="sm" fw={700} className="num">{money(r.grandTotal)}</Text> },
  ];

  const drillToDeliveries = (r: any) => {
    const p = new URLSearchParams({ from: `${from}-01`, to: monthEndDate(to) });
    if (groupBy === 'site' && r.siteId) p.set('party', r.siteId);
    if (groupBy === 'contract') { if (r.siteId) p.set('party', r.siteId); if (r.code) p.set('contract', r.code); }
    if (groupBy === 'customer' && r.code) p.set('customer', r.code);
    if (groupBy === 'opManager') p.set('opManager', r.key);
    else if (om) p.set('opManager', om);
    for (const [k, v] of new URLSearchParams(orgQuery(params))) p.set(k, v);
    nav(`/deliveries?${p}`);
  };

  return (
    <>
      <PageHeader
        title="Budgets & billing"
        subtitle={`Contract budget = approved PO headcount × rate per head (default ₹${data?.perHead ?? 250} a month; set per contract in Contracts), or the baseline estimate. Site budget = sum of its contracts. Filters are kept in the address, so a link or Back brings them back.`}
        actions={
          <>
            <Button variant="default" leftSection={<IconPrinter size={16} />} onClick={() => window.print()}>Print</Button>
            <Button variant="default" leftSection={<IconDownload size={16} />} onClick={() => download('/export/budgets', { from, to, groupBy, opManager: om || undefined, health: health || undefined, ...Object.fromEntries(new URLSearchParams(org)) })}>Export</Button>
          </>
        }
      />

      <Card p="md" mb="md" className="no-print">
        <Group gap="sm" align="flex-end">
          <MonthPickerInput label="Month" placeholder="Pick one month" value={from === to ? `${from}-01` : null} onChange={(v: any) => v && setParam({ from: dayjs(v).format('YYYY-MM'), to: dayjs(v).format('YYYY-MM') })} valueFormat="MMM YYYY" w={140} clearable={false} />
          <MonthPickerInput label="From" value={`${from}-01`} onChange={(v: any) => v && setParam({ from: dayjs(v).format('YYYY-MM') })} valueFormat="MMM YYYY" w={130} maxDate={dayjs(`${to}-01`).toDate()} />
          <MonthPickerInput label="To" value={`${to}-01`} onChange={(v: any) => v && setParam({ to: dayjs(v).format('YYYY-MM') })} valueFormat="MMM YYYY" w={130} minDate={dayjs(`${from}-01`).toDate()} />
          <Select label="Fiscal year" placeholder="Apr to Mar" data={fyOpts} value={fy || null} onChange={(v) => v && setParam({ from: `${v}-04`, to: `${Number(v) + 1}-03` })} w={130} />
          <Select label="OP manager" placeholder="All" data={omNames} value={om || null} onChange={(v) => setParam({ opManager: v })} searchable clearable w={200} />
          <Select label="Customer" placeholder="All" data={customers.filter((x) => x.active !== false).map((x) => ({ value: x.code, label: x.name }))} value={cust || null} onChange={(v) => setParam({ cust: v, site: null, contract: null })} searchable clearable w={220} />
          <Select label="Site" placeholder="All" data={siteOpts} value={site || null} onChange={(v) => setParam({ site: v, contract: null })} searchable clearable w={200} />
          <Select label="Contract" placeholder="All" data={contractOpts} value={contract || null} onChange={(v) => setParam({ contract: v })} searchable clearable w={200} />
          <Box>
            <Text size="sm" fw={500} mb={4}>Group by</Text>
            <SegmentedControl value={groupBy} onChange={(v) => setParam({ groupBy: v })} data={GROUPS} />
          </Box>
          <Button variant="subtle" leftSection={<IconRefresh size={15} />} onClick={() => setParams(new URLSearchParams(), { replace: true })}>Reset</Button>
        </Group>
        <Group gap="sm" mt="sm" wrap="wrap"><OrgFilters params={params} setParams={setParams} /></Group>
        <Text size="xs" c="dimmed" mt="xs">
          {monthLabel(from)} to {monthLabel(to)}: {span} calendar month{span > 1 ? 's' : ''}, months without spend included.
        </Text>
      </Card>

      <ActiveFilters params={params} setParams={setParams} defs={[
        { key: 'from', label: 'From', format: monthLabel }, { key: 'to', label: 'To', format: monthLabel },
        { key: 'opManager', label: 'OP manager' }, { key: 'cust', label: 'Customer', format: (v) => customerByCode.get(v)?.name || v },
        { key: 'site', label: 'Site', format: (v) => siteById.get(v)?.name || v }, { key: 'contract', label: 'Contract' },
        ...ORG_CHIPS, { key: 'health', label: 'Status' },
      ]} />
      <SimpleGrid cols={{ base: 2, md: 4 }} mb="md">
        <KpiCard label="Period budget" value={compactMoney(t?.periodBudget || 0)} hint={`${money(t?.monthlyBudget || 0)} in ${monthLabel(to)} · ${span} months${t?.carried ? ` · ${t.carried} carried forward` : ''}`} icon={IconCash} color="indigo" loading={loading && !data} onClick={() => document.getElementById('budget-table')?.scrollIntoView({ behavior: 'smooth' })} drillHint="Click to see the budget of each row"
          info={{ what: 'Uniform budget for the selected months.', formula: 'Σ over the months of (approved headcount of that month × rate of that month from the rate table in Settings; baseline when no headcount). Before April 2026: flat ₹250 on the contract headcount', scope: `${monthLabel(from)} to ${monthLabel(to)}${org || om ? ', filters applied' : ''}` }}
          tooltip={<TipRows title="Budget" rows={[...Object.entries(t?.byMonth || {}).map(([m, v]: any) => [monthLabel(m), money(v)] as [string, string]), ['Period budget', money(t?.periodBudget)]]} />} />
        <KpiCard label="Actual (uniforms)" value={compactMoney(t?.actual || 0)} hint={`${qty(t?.dcs || 0)} DCs · ${qty(t?.units || 0)} units`} icon={IconReceipt} color="blue" loading={loading && !data} onClick={() => { const p = new URLSearchParams({ from: `${from}-01`, to: monthEndDate(to) }); if (om) p.set('opManager', om); for (const [k, v] of new URLSearchParams(org)) p.set(k, v); nav(`/deliveries?${p}`); }} drillHint="Click to see the DCs behind this"
          info={{ what: 'Cost of uniforms dispatched to sites in the period.', formula: 'Sum of DC line qty × rate', scope: `${monthLabel(from)} to ${monthLabel(to)}${org || om ? ', filters applied' : ''}` }}
          tooltip={<TipRows title="Actual" rows={[['Uniform cost', money(t?.actual)], ['Porter', money(t?.porter)], ['Grand total', money(t?.grandTotal)], ['Monthly amortised (/12)', money(t?.monthlyAmortised)]]} />} />
        <KpiCard label="Budget used" value={pct(t?.pct)} hint={<StatusBadge status={t?.status || 'Within'} />} icon={IconChartPie} color={HEALTH_COLOR[t?.status || 'Within']} loading={loading && !data} onClick={() => setParam({ health: null })} drillHint="Click to see every row (clears the status filter)"
          info={{ what: 'Share of the period budget already spent.', formula: 'Actual ÷ period budget × 100; Near from 85%, Over above 100%', scope: `${monthLabel(from)} to ${monthLabel(to)}${org || om ? ', filters applied' : ''}` }}
          tooltip={<TipRows title="Utilisation" rows={[['Actual', money(t?.actual)], ['Period budget', money(t?.periodBudget)], ['Balance', money((t?.periodBudget || 0) - (t?.actual || 0))]]} />} />
        <KpiCard label="Over / near limit" value={`${data?.health?.Over ?? 0} / ${data?.health?.Near ?? 0}`} hint={`of ${data?.rows?.length ?? 0} ${labelHeader.toLowerCase()}s`} icon={IconAlertTriangle} color="red" loading={loading && !data} active={health === 'Over'} onClick={() => setParam({ health: health === 'Over' ? null : 'Over' })} drillHint={health === 'Over' ? 'Click to clear the filter' : 'Click to list the rows over budget'}
          info={{ what: 'Rows over their budget and rows near it.', formula: 'Over: actual > 100% of budget; Near: 85% to 100%', scope: `${monthLabel(from)} to ${monthLabel(to)}${org || om ? ', filters applied' : ''}` }}
          tooltip={<TipRows title="Health" rows={[['Over (>100%)', data?.health?.Over ?? 0], ['Near (85–100%)', data?.health?.Near ?? 0], ['Within (<85%)', data?.health?.Within ?? 0]]} />} />
      </SimpleGrid>

      <Group mb="sm" gap="sm" className="no-print" id="budget-table" style={{ scrollMarginTop: 80 }}>
        <QuickChips label="Status" value={health} onChange={(v) => setParam({ health: v || null })} options={[
          { value: '', label: 'All' },
          { value: 'Over', label: 'Over', color: 'red', count: data?.health?.Over ?? 0 },
          { value: 'Near', label: 'Near', color: 'orange', count: data?.health?.Near ?? 0 },
          { value: 'Within', label: 'Within', color: 'teal', count: data?.health?.Within ?? 0 },
        ]} />
        <Switch size="sm" label="Hide rows with no budget and no spend" checked={hideEmpty} onChange={(e) => setHideEmpty(e.currentTarget.checked)} />
      </Group>

      <DataTable
        data={loading && !data ? null : rows}
        loading={loading}
        rowKey="key"
        pageSize={50}
        minWidth={1180}
        defaultSort={{ key: 'actual', dir: 'desc' }}
        searchKeys={['label', 'code', 'siteName', 'customerName', 'opManager']}
        searchPlaceholder={`Search ${labelHeader.toLowerCase()}`}
        onRowClick={setOpen}
        rowTitle={() => 'Click to see the DCs'}
        columns={columns}
        footer={t && (
          <Table.Tfoot>
            <Table.Tr>
              <Table.Th>Total ({rows.length})</Table.Th>
              <Table.Th ta="right" className="num">{qty(rows.reduce((a: number, r: any) => a + r.dcs, 0))}</Table.Th>
              <Table.Th ta="right" className="num">{qty(rows.reduce((a: number, r: any) => a + r.units, 0))}</Table.Th>
              <Table.Th ta="right" className="num">{money(rows.reduce((a: number, r: any) => a + r.monthlyBudget, 0))}</Table.Th>
              <Table.Th ta="right" className="num">{money(rows.reduce((a: number, r: any) => a + r.periodBudget, 0))}</Table.Th>
              <Table.Th ta="right" className="num">{money(rows.reduce((a: number, r: any) => a + r.actual, 0))}</Table.Th>
              <Table.Th ta="right" className="num">{(() => {
                const totAct = rows.reduce((a: number, r: any) => a + r.actual, 0);
                const totBud = rows.reduce((a: number, r: any) => a + r.periodBudget, 0);
                return totBud > 0 ? pct((totAct / totBud) * 100) : totAct > 0 ? 'n/a' : '0%';
              })()}</Table.Th>
              <Table.Th />
              <Table.Th ta="right" className="num">{money(rows.reduce((a: number, r: any) => a + r.monthlyAmortised, 0))}</Table.Th>
              <Table.Th ta="right" className="num">{money(rows.reduce((a: number, r: any) => a + r.porter, 0))}</Table.Th>
              <Table.Th ta="right" className="num">{money(rows.reduce((a: number, r: any) => a + r.grandTotal, 0))}</Table.Th>
            </Table.Tr>
          </Table.Tfoot>
        )}
      />

      <Modal opened={!!open} onClose={() => setOpen(null)} size="xl" title={<Text fw={700}>{open?.label}</Text>}>
        {open && (
          <>
            <Group gap="xs" mb="md">
              <StatusBadge status={open.status} size="lg" />
              <Badge variant="light" size="lg">{money(open.actual)} of {money(open.periodBudget)} ({open.pct === null ? 'no budget' : pct(open.pct)})</Badge>
              <Badge variant="light" color="gray" size="lg">{open.dcs} DCs · {qty(open.units)} units</Badge>
              {open.porter > 0 && <Badge variant="light" color="orange" size="lg">Porter {money(open.porter)}</Badge>}
            </Group>
            <DcListTable rows={open.dcList} />
            <Group justify="flex-end" mt="md">
              <Button variant="light" rightSection={<IconExternalLink size={15} />} onClick={() => drillToDeliveries(open)}>Open in Deliveries</Button>
            </Group>
          </>
        )}
      </Modal>
    </>
  );
}
