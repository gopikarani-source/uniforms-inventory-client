import { useNavigate, useSearchParams } from 'react-router-dom';
import { Badge, Button, Card, Group, SegmentedControl, SimpleGrid, Tabs, Text, Title } from '@mantine/core';
import { BarChart, LineChart } from '@mantine/charts';
import { DatePickerInput } from '@mantine/dates';
import { IconArrowBackUp, IconDownload, IconPackageExport, IconReceipt, IconShoppingCart } from '@tabler/icons-react';
import dayjs from 'dayjs';
import { download } from '../api';
import { useApi } from '../data';
import { compactMoney, date, itemName, money, qty, today } from '../format';
import { ActiveFilters, ORG_CHIPS, OrgFilters, hasOrg, orgQuery } from '../components/Filters';
import { DataTable, KpiCard, PageHeader, SizeChip } from '../components/ui';

const PRESETS: Record<string, () => [string, string]> = {
  'This month': () => { const t = today(); return [`${t.slice(0, 7)}-01`, t]; },
  'Last month': () => { const d = dayjs(`${today().slice(0, 7)}-01`).subtract(1, 'month'); return [d.startOf('month').format('YYYY-MM-DD'), d.endOf('month').format('YYYY-MM-DD')]; },
  '3 months': () => { const t = today(); return [dayjs(t).subtract(3, 'month').format('YYYY-MM-DD'), t]; },
  '12 months': () => { const t = today(); return [dayjs(t).subtract(12, 'month').format('YYYY-MM-DD'), t]; },
};

export default function Reports() {
  const nav = useNavigate();
  // v4.3.0: period, tab and filters live in the URL (Back restores them; the sidebar opens the page clean)
  const [params, setParams] = useSearchParams();
  const preset = params.get('preset') || (params.get('from') ? 'Custom' : '3 months');
  const tab = params.get('tab') || 'sites';
  const [defFrom, defTo] = PRESETS[preset] ? PRESETS[preset]() : PRESETS['3 months']();
  const from = params.get('from') || defFrom;
  const to = params.get('to') || defTo;
  const setP = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v ? p.set(k, v) : p.delete(k));
    setParams(p, { replace: true });
  };
  const setTab = (t: string | null) => setP({ tab: t && t !== 'sites' ? t : null });
  const org = orgQuery(params);
  const qs = `from=${from}&to=${to}${org ? `&${org}` : ''}`;
  const sites = useApi<any[]>(`/reports/sites?${qs}`);
  const monthly = useApi<any[]>(`/reports/monthly?${qs}`);
  const vendors = useApi<any[]>(`/reports/vendors?${qs}`);
  const items = useApi<any[]>(`/reports/items?${qs}`);

  const sum = (rows: any[] | null | undefined, k: string) => (rows || []).reduce((a, r) => a + (Number(r[k]) || 0), 0);
  const top3 = (rows: any[] | null | undefined, k: string, label: (r: any) => string, fmt: (v: number) => string): [string, string][] =>
    [...(rows || [])].sort((a, b) => (b[k] || 0) - (a[k] || 0)).filter((r) => r[k] > 0).slice(0, 3).map((r) => [label(r), fmt(r[k])]);
  const scope = `${date(from)} to ${date(to)}${org ? ' · Segment / BU / Region filter' : ''}`;
  const ld = monthly.loading && !monthly.data;
  const go = (t: string) => { setTab(t); setTimeout(() => document.getElementById('report-tabs')?.scrollIntoView({ behavior: 'smooth' }), 50); };

  const pick = (p: string) => setP(p === 'Custom' ? { preset: 'Custom', from, to } : { preset: p === '3 months' ? null : p, from: null, to: null });

  return (
    <>
      <PageHeader title="Reports" subtitle="Consumption, trends and purchases for any period" />
      <Card p="md" mb="lg">
        <Group gap="md">
          <SegmentedControl value={preset} onChange={pick} data={[...Object.keys(PRESETS), 'Custom']} />
          <DatePickerInput
            type="range"
            value={[from, to] as any}
            onChange={(v: any) => { if (v?.[0] && v?.[1]) setP({ preset: 'Custom', from: dayjs(v[0]).format('YYYY-MM-DD'), to: dayjs(v[1]).format('YYYY-MM-DD') }); }}
            valueFormat="DD MMM YYYY"
            w={260}
          />
        </Group>
        <Group gap="sm" mt="sm" wrap="wrap">
          <OrgFilters params={params} setParams={setParams} />
          {hasOrg(params) && <Text size="xs" c="dimmed">Site-, month- and item-wise follow the filter by the site of each document; purchases stay company-wide (they are not bought for one site).</Text>}
        </Group>
      </Card>
      <ActiveFilters params={params} setParams={setParams} defs={[{ key: 'preset', label: 'Period' }, { key: 'from', label: 'From', format: date }, { key: 'to', label: 'To', format: date }, ...ORG_CHIPS]} />

      <SimpleGrid cols={{ base: 2, md: 4 }} mb="lg">
        <KpiCard label="Issued value" value={compactMoney(sum(monthly.data, 'issuedAmount'))} hint={`${qty(sum(sites.data, 'deliveries'))} deliveries`} icon={IconPackageExport} color="indigo" loading={ld}
          info={{ what: 'Value of uniforms issued to sites and employees.', formula: 'Sum of delivery line qty × rate', scope, top: top3(sites.data, 'issuedAmount', (r) => r.name, money), topTitle: 'Top sites' }}
          onClick={() => go('sites')} drillHint="Click to see it by site" />
        <KpiCard label="Pieces issued" value={qty(sum(monthly.data, 'issuedQty'))} hint="all items and sizes" icon={IconReceipt} color="blue" loading={ld}
          info={{ what: 'Pieces issued in the period.', formula: 'Sum of delivery line quantities', scope, top: top3(items.data, 'qty', (r) => `${itemName(r)} ${r.size}`, qty), topTitle: 'Top SKUs' }}
          onClick={() => go('items')} drillHint="Click to see it by item" />
        <KpiCard label="Pieces returned" value={qty(sum(monthly.data, 'returnedQty'))} hint="back from sites" icon={IconArrowBackUp} color="orange" loading={ld}
          info={{ what: 'Pieces returned by sites and employees.', formula: 'Sum of received return quantities', scope, top: top3(sites.data, 'returnedQty', (r) => r.name, qty), topTitle: 'Top sites' }}
          onClick={() => go('monthly')} drillHint="Click to see it by month" />
        <KpiCard label="Purchased value" value={compactMoney(sum(monthly.data, 'purchasedAmount'))} hint={`${qty(sum(monthly.data, 'purchasedQty'))} pcs received`} icon={IconShoppingCart} color="teal" loading={ld}
          info={{ what: 'Value of goods received from vendors.', formula: 'Sum of purchase receipt qty × rate', scope, top: top3(vendors.data, 'amount', (r) => r.name, money), topTitle: 'Top vendors' }}
          onClick={() => go('vendors')} drillHint="Click to see it by vendor" />
      </SimpleGrid>

      <Tabs value={tab} onChange={setTab} keepMounted={false} id="report-tabs" style={{ scrollMarginTop: 80 }}>        <Tabs.List mb="md">
          <Tabs.Tab value="sites">Site-wise</Tabs.Tab>
          <Tabs.Tab value="monthly">Month-wise</Tabs.Tab>
          <Tabs.Tab value="items">Item-wise</Tabs.Tab>
          <Tabs.Tab value="vendors">Vendor-wise</Tabs.Tab>
        </Tabs.List>

        <Tabs.Panel value="sites">
          <DataTable
            data={sites.data}
            loading={sites.loading}
            rowKey="siteId"
            onRowClick={(r) => nav(`/deliveries?party=${r.siteId}&from=${from}&to=${to}`)}
            exportName="report-sites"
            searchKeys={['name', 'siteManager']}
            searchPlaceholder="Search site or manager"
            defaultSort={{ key: 'issuedAmount', dir: 'desc' }}
            toolbar={<Button variant="default" size="sm" leftSection={<IconDownload size={15} />} onClick={() => download('/export/sites', { from, to, ...Object.fromEntries(new URLSearchParams(org)) })}>Export</Button>}
            columns={[
              { key: 'name', label: 'Site', render: (r) => <Text size="sm" fw={500}>{r.name}</Text> },
              { key: 'siteManager', label: 'Manager' },
              { key: 'deliveries', label: 'Deliveries', align: 'right' },
              { key: 'issuedQty', label: 'Issued pcs', align: 'right', render: (r) => qty(r.issuedQty) },
              { key: 'issuedAmount', label: 'Issued value', align: 'right', render: (r) => money(r.issuedAmount) },
              { key: 'returnedQty', label: 'Returned pcs', align: 'right', render: (r) => qty(r.returnedQty) },
              { key: 'netAmount', label: 'Net value', align: 'right', render: (r) => <Text size="sm" fw={600}>{money(r.netAmount)}</Text> },
            ]}
          />
        </Tabs.Panel>

        <Tabs.Panel value="monthly">
          <Card p="lg" mb="lg">
            <Title order={5} mb="md">Value by month</Title>
            <LineChart
              h={280}
              data={(monthly.data || []).map((m) => ({ ...m, label: dayjs(m.month + '-01').format('MMM YY') }))}
              dataKey="label"
              series={[
                { name: 'issuedAmount', label: 'Issued', color: 'indigo.6' },
                { name: 'purchasedAmount', label: 'Purchased', color: 'teal.6' },
              ]}
              valueFormatter={(v) => compactMoney(v)}
              curveType="monotone"
              withLegend
              gridAxis="y"
              tickLine="none"
            />
          </Card>
          <DataTable
            data={monthly.data}
            loading={monthly.loading}
            rowKey="month"
            onRowClick={(r) => nav(`/deliveries?from=${r.month}-01&to=${dayjs(r.month + '-01').endOf('month').format('YYYY-MM-DD')}${org ? `&${org}` : ''}`)}
            exportName="report-monthly"
            defaultSort={{ key: 'month', dir: 'desc' }}
            columns={[
              { key: 'month', label: 'Month', render: (r) => <Text size="sm" fw={500}>{dayjs(r.month + '-01').format('MMMM YYYY')}</Text> },
              { key: 'issuedQty', label: 'Issued pcs', align: 'right', render: (r) => qty(r.issuedQty) },
              { key: 'issuedAmount', label: 'Issued value', align: 'right', render: (r) => money(r.issuedAmount) },
              { key: 'returnedQty', label: 'Returned pcs', align: 'right', render: (r) => qty(r.returnedQty) },
              { key: 'purchasedQty', label: 'Purchased pcs', align: 'right', render: (r) => qty(r.purchasedQty) },
              { key: 'purchasedAmount', label: 'Purchased value', align: 'right', render: (r) => money(r.purchasedAmount) },
            ]}
          />
        </Tabs.Panel>

        <Tabs.Panel value="items">
          <Card p="lg" mb="lg">
            <Title order={5} mb="md">Top 15 SKUs by pieces issued</Title>
            <BarChart
              h={300}
              data={(items.data || []).slice(0, 15).map((r) => ({ label: `${r.name}${r.variant ? ' ' + r.variant : ''} ${r.size}`, qty: r.qty }))}
              dataKey="label"
              series={[{ name: 'qty', label: 'Pieces', color: 'indigo.6' }]}
              orientation="vertical"
              yAxisProps={{ width: 170 }}
              gridAxis="x"
              tickLine="none"
              barProps={{ radius: 3 }}
            />
          </Card>
          <DataTable
            data={items.data}
            loading={items.loading}
            rowKey="itemId"
            onRowClick={(r) => nav(`/register?kind=Issue&from=${from}&to=${to}&sku=${encodeURIComponent(r.sku)}${org ? `&${org}` : ''}`)}
            exportName="report-items"
            searchKeys={['name', 'variant', 'size', 'category', 'sku']}
            defaultSort={{ key: 'qty', dir: 'desc' }}
            columns={[
              { key: 'sku', label: 'SKU', render: (r) => <Text size="sm" c="dimmed" ff="monospace">{r.sku}</Text> },
              { key: 'name', label: 'Item', render: (r) => <Text size="sm" fw={500}>{itemName(r)}</Text> },
              { key: 'size', label: 'Size', render: (r) => <SizeChip size={r.size} /> },
              { key: 'category', label: 'Category' },
              { key: 'qty', label: 'Issued pcs', align: 'right', render: (r) => qty(r.qty) },
              { key: 'amount', label: 'Issued value', align: 'right', render: (r) => money(r.amount) },
            ]}
          />
        </Tabs.Panel>

        <Tabs.Panel value="vendors">
          <DataTable
            data={vendors.data}
            loading={vendors.loading}
            rowKey="vendorId"
            onRowClick={(r) => nav(`/purchases?party=${r.vendorId}&from=${from}&to=${to}`)}
            exportName="report-vendors"
            defaultSort={{ key: 'amount', dir: 'desc' }}
            columns={[
              { key: 'name', label: 'Vendor', render: (r) => <Text size="sm" fw={500}>{r.name}</Text> },
              { key: 'orders', label: 'Orders', align: 'right' },
              { key: 'pending', label: 'Open orders', align: 'right', render: (r) => (r.pending ? <Badge color="violet" variant="light">{r.pending}</Badge> : 0) },
              { key: 'qty', label: 'Pieces', align: 'right', render: (r) => qty(r.qty) },
              { key: 'amount', label: 'Value', align: 'right', render: (r) => <Text size="sm" fw={600}>{money(r.amount)}</Text> },
            ]}
          />
        </Tabs.Panel>
      </Tabs>
    </>
  );
}
