// Stock register (v4.2.0): filter bar (date presets, type, document, item / category, size, site / vendor, SKU), KPI
// cards with tooltips and drill-down (lines, in, out, net, opening and closing balance), fixed column widths, type
// badges and sizes never cut off, item with SKU on a second line, group-by-document, sticky header, paging and Excel.
import { useMemo, useState } from 'react';
import { Anchor, Box, Button, Card, Group, Menu, Select, SimpleGrid, Switch, Text, TextInput, Tooltip } from '@mantine/core';
import { DatePickerInput } from '@mantine/dates';
import { IconArrowDownLeft, IconArrowUpRight, IconCalendar, IconChevronDown, IconDownload, IconFileText, IconListNumbers, IconPlusMinus, IconScale, IconSearch, IconX } from '@tabler/icons-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import dayjs from 'dayjs';
import { download } from '../api';
import { useApi, useMasters, useRole } from '../data';
import { ActiveFilters, ORG_CHIPS, OrgFilters, orgQuery } from '../components/Filters';
import { date, itemName, money, qty, sizeRank } from '../format';
import { DataTable, InfoTip, KindBadge, KpiCard, PageHeader, SizeChip, TipRows } from '../components/ui';

const KINDS = [
  { value: 'Opening', label: 'Opening stock' },
  { value: 'Adjustment', label: 'Adjustment / count' },
  { value: 'Receipt', label: 'Receipt (GRN) +' },
  { value: 'Issue', label: 'Issue (DC) −' },
  { value: 'Return', label: 'Return' },
];
const PRESETS: { label: string; range: () => [string, string] }[] = [
  { label: 'This month', range: () => [dayjs().startOf('month').format('YYYY-MM-DD'), dayjs().format('YYYY-MM-DD')] },
  { label: 'Last month', range: () => [dayjs().subtract(1, 'month').startOf('month').format('YYYY-MM-DD'), dayjs().subtract(1, 'month').endOf('month').format('YYYY-MM-DD')] },
  { label: 'Last 3 months', range: () => [dayjs().subtract(2, 'month').startOf('month').format('YYYY-MM-DD'), dayjs().format('YYYY-MM-DD')] },
  { label: 'This financial year', range: () => { const fy = dayjs().month() >= 3 ? dayjs().year() : dayjs().year() - 1; return [`${fy}-04-01`, dayjs().format('YYYY-MM-DD')]; } },
  { label: 'Last 12 months', range: () => [dayjs().subtract(12, 'month').add(1, 'day').format('YYYY-MM-DD'), dayjs().format('YYYY-MM-DD')] },
];
const FILTER_KEYS = ['kind', 'category', 'from', 'to', 'item', 'size', 'sku', 'doc', 'party'];

function topBy(rows: any[], key: (r: any) => string, val: (r: any) => number, fmt: (n: number) => string): [string, string][] {
  const m = new Map<string, number>();
  for (const r of rows) { const v = val(r); if (v) m.set(key(r), (m.get(key(r)) || 0) + v); }
  return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => [k, fmt(v)]);
}

export default function Register() {
  const nav = useNavigate();
  const role = useRole();
  const [params, setParams] = useSearchParams();
  const { items } = useMasters();
  const f = Object.fromEntries(FILTER_KEYS.map((k) => [k, params.get(k) || ''])) as Record<string, string>;
  const qs = new URLSearchParams();
  for (const k of FILTER_KEYS) if (f[k]) qs.set(k, f[k]);
  // v4.3.0: Segment / BU / Region (issues and returns by their site; purchases and adjustments are company-wide)
  const org = orgQuery(params);
  for (const [k, v] of new URLSearchParams(org)) qs.set(k, v);
  const { data, loading } = useApi<any[]>(`/register?${qs}`);
  const bal = useApi<{ opening: number; closing: number; openingValue?: number; closingValue?: number; skus: number }>(`/register/balances?${qs}`);
  const [byDoc, setByDoc] = useState(() => params.get('group') === 'doc');
  const [docText, setDocText] = useState(f.doc);
  const [partyText, setPartyText] = useState(f.party);

  // inactive SKUs stay in the lists: they still have register history
  const active = items;
  const categories = useMemo(() => [...new Set(active.map((i) => i.category))].sort(), [active]);
  const itemOpts = useMemo(() => [...new Set(active.filter((i) => !f.category || i.category === f.category).map((i) => itemName(i)))].sort(), [active, f.category]);
  const sizeOpts = useMemo(() => [...new Set(active.filter((i) => (!f.category || i.category === f.category) && (!f.item || itemName(i) === f.item)).map((i) => String(i.size)))].sort((a, b) => sizeRank(a) - sizeRank(b)), [active, f.category, f.item]);
  const skuOpts = useMemo(() => active.filter((i) => (!f.category || i.category === f.category) && (!f.item || itemName(i) === f.item) && (!f.size || String(i.size) === f.size)).map((i) => ({ value: i.sku, label: `${i.sku} · ${itemName(i)} · ${i.size}` })), [active, f.category, f.item, f.size]);

  const setParam = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v ? p.set(k, v) : p.delete(k));
    setParams(p, { replace: true });
  };
  const filtered = FILTER_KEYS.some((k) => f[k]) || !!org;
  const rows = data || [];
  const sumIn = rows.reduce((a, r) => a + r.qtyIn, 0);
  const sumOut = rows.reduce((a, r) => a + r.qtyOut, 0);
  const net = rows.reduce((a, r) => a + r.change, 0);
  const period = f.from || f.to ? `${f.from ? date(f.from) : 'start'} to ${f.to ? date(f.to) : 'today'}` : 'All dates';
  const filterText = [f.kind && `type ${f.kind}`, f.category, f.item, f.size && `size ${f.size}`, f.sku && `SKU ${f.sku}`, f.doc && `doc "${f.doc}"`, f.party && `party "${f.party}"`].filter(Boolean).join(', ');
  const scope = `${period}${filterText ? `; ${filterText}` : ''}`;
  const skuOnly = !!f.sku;

  return (
    <>
      <PageHeader
        title="Stock register"
        subtitle="Every stock line in date order: opening and adjustments, receipts (+), issues (−) and returns, with the running balance per SKU."
        actions={role.can('stock.export') ? <Button variant="default" leftSection={<IconDownload size={16} />} onClick={() => download('/export/register', Object.fromEntries(qs.entries()))}>Export (all lines)</Button> : undefined}
      />

      <Card p="sm" mb="md">
        <Group gap="xs" wrap="wrap" align="flex-end">
          <Group gap={4} wrap="nowrap">
            <DatePickerInput
              type="range"
              placeholder="Any date"
              leftSection={<IconCalendar size={15} />}
              value={[f.from || null, f.to || null] as any}
              onChange={(v: any) => setParam({ from: v?.[0] ? dayjs(v[0]).format('YYYY-MM-DD') : null, to: v?.[1] ? dayjs(v[1]).format('YYYY-MM-DD') : null })}
              clearable
              valueFormat="DD MMM YYYY"
              w={{ base: 230, sm: 250 }}
              aria-label="Date range"
            />
            <Menu position="bottom-start" shadow="md">
              <Menu.Target><Button variant="default" rightSection={<IconChevronDown size={14} />} px="sm">Presets</Button></Menu.Target>
              <Menu.Dropdown>
                {PRESETS.map((p) => <Menu.Item key={p.label} onClick={() => { const [a, b] = p.range(); setParam({ from: a, to: b }); }}>{p.label}</Menu.Item>)}
                <Menu.Item onClick={() => setParam({ from: null, to: null })}>All dates</Menu.Item>
              </Menu.Dropdown>
            </Menu>
          </Group>
          <Select placeholder="All types" data={KINDS} value={f.kind || null} onChange={(v) => setParam({ kind: v })} clearable w={{ base: '47%', sm: 170 }} aria-label="Type" />
          <Select placeholder="All categories" data={categories} value={f.category || null} onChange={(v) => setParam({ category: v, item: null, size: null, sku: null })} clearable searchable w={{ base: '47%', sm: 170 }} aria-label="Category" />
          <Select placeholder="All items" data={itemOpts} value={f.item || null} onChange={(v) => setParam({ item: v, size: null, sku: null })} clearable searchable w={{ base: '100%', sm: 220 }} aria-label="Item" />
          <Select placeholder="Any size" data={sizeOpts} value={f.size || null} onChange={(v) => setParam({ size: v, sku: null })} clearable searchable w={{ base: '47%', sm: 110 }} aria-label="Size" />
          <Select placeholder="SKU" data={skuOpts} value={f.sku || null} onChange={(v) => setParam({ sku: v })} clearable searchable w={{ base: '47%', sm: 200 }} aria-label="SKU" comboboxProps={{ width: 320 }} />
          <TextInput placeholder="Document no" value={docText} onChange={(e) => setDocText(e.currentTarget.value)} onBlur={() => setParam({ doc: docText.trim() || null })} onKeyDown={(e) => { if (e.key === 'Enter') setParam({ doc: docText.trim() || null }); }} leftSection={<IconFileText size={15} />} w={{ base: '47%', sm: 150 }} aria-label="Document number" />
          <TextInput placeholder="Site / vendor" value={partyText} onChange={(e) => setPartyText(e.currentTarget.value)} onBlur={() => setParam({ party: partyText.trim() || null })} onKeyDown={(e) => { if (e.key === 'Enter') setParam({ party: partyText.trim() || null }); }} leftSection={<IconSearch size={15} />} w={{ base: '47%', sm: 170 }} aria-label="Site or vendor" />
          <OrgFilters params={params} setParams={setParams} w={150} />
          {filtered && <Button variant="subtle" leftSection={<IconX size={14} />} onClick={() => { setDocText(''); setPartyText(''); setParams(new URLSearchParams(), { replace: true }); }}>Clear</Button>}
        </Group>
      </Card>
      <ActiveFilters params={params} setParams={setParams} onReset={() => { setDocText(''); setPartyText(''); }} defs={[{ key: 'from', label: 'From', format: date }, { key: 'to', label: 'To', format: date }, { key: 'kind', label: 'Type' }, { key: 'category', label: 'Category' }, { key: 'item', label: 'Item' }, { key: 'size', label: 'Size' }, { key: 'sku', label: 'SKU' }, { key: 'doc', label: 'Document' }, { key: 'party', label: 'Site / vendor' }, ...ORG_CHIPS]} />

      <SimpleGrid cols={{ base: 2, sm: 3, lg: 6 }} mb="md" spacing="sm">
        <KpiCard label="Opening balance" value={f.from ? qty(bal.data?.opening ?? 0) : '–'} hint={f.from ? `on ${date(dayjs(f.from).subtract(1, 'day').format('YYYY-MM-DD'))}${role.amounts && bal.data?.openingValue ? ` · ${money(bal.data.openingValue)}` : ''}` : 'pick a start date'} icon={IconScale} color="gray" loading={bal.loading && !bal.data}
          info={{ what: 'Stock of the SKUs in the filter just before the period starts.', formula: 'Σ per SKU: running balance on the day before "from" (opening + in − out)', scope: `${scope}${bal.data ? `; ${bal.data.skus} SKUs` : ''}` }}
          onClick={() => setParam({ from: f.from || PRESETS[0].range()[0], to: f.to || PRESETS[0].range()[1] })} drillHint={f.from ? 'Click to keep this period' : 'Click to set the period to this month'} />
        <KpiCard label="Quantity in" value={qty(sumIn)} hint="receipts, returns, + counts" icon={IconArrowDownLeft} color="teal" loading={loading && !data} active={f.kind === 'Receipt'}
          info={{ what: 'Pieces that came into the stores in the period.', formula: 'Σ positive lines: GRN receipts + reusable returns + positive adjustments / opening', scope, topTitle: 'Most in by item', top: topBy(rows, (r) => r.item, (r) => r.qtyIn, (n) => `${qty(n)} pcs`) }}
          onClick={() => setParam({ kind: f.kind === 'Receipt' ? null : 'Receipt' })} drillHint={f.kind === 'Receipt' ? 'Click to show all types again' : 'Click to list only receipts (GRN)'} />
        <KpiCard label="Quantity out" value={qty(sumOut)} hint="issues on DCs, − counts" icon={IconArrowUpRight} color="red" loading={loading && !data} active={f.kind === 'Issue'}
          info={{ what: 'Pieces that left the stores in the period.', formula: 'Σ negative lines: DC issues + negative adjustments', scope, topTitle: 'Most out by site / vendor', top: topBy(rows, (r) => r.party || '–', (r) => r.qtyOut, (n) => `${qty(n)} pcs`) }}
          onClick={() => setParam({ kind: f.kind === 'Issue' ? null : 'Issue' })} drillHint={f.kind === 'Issue' ? 'Click to show all types again' : 'Click to list only issues (DC)'} />
        <KpiCard label="Net change" value={`${net > 0 ? '+' : ''}${qty(net)}`} hint="in − out" icon={IconPlusMinus} color={net < 0 ? 'orange' : 'indigo'} loading={loading && !data}
          info={{ what: 'How much the stock of the filtered SKUs went up or down in the period.', formula: 'quantity in − quantity out (= closing − opening when no type filter is set)', scope, topTitle: 'Biggest change by item', top: topBy(rows, (r) => r.item, (r) => r.change, (n) => `${n > 0 ? '+' : ''}${qty(n)}`) }}
          onClick={() => setByDoc(false)} drillHint="Click to see the lines" />
        <KpiCard label="Closing balance" value={qty(bal.data?.closing ?? 0)} hint={`${f.to ? `on ${date(f.to)}` : 'today'}${role.amounts && bal.data?.closingValue ? ` · ${money(bal.data.closingValue)}` : ''}`} icon={IconScale} color="indigo" loading={bal.loading && !bal.data}
          info={{ what: 'Stock of the SKUs in the filter at the end of the period.', formula: 'Σ per SKU: running balance on "to" (today when no end date)', scope: `${scope}${bal.data ? `; ${bal.data.skus} SKUs` : ''}` }}
          onClick={() => nav(`/stock${f.category ? `?category=${encodeURIComponent(f.category)}` : ''}`)} drillHint="Click to open today's stock" />
        <KpiCard label="Lines" value={qty(rows.length)} hint={`${new Set(rows.map((r) => r.docNo)).size} documents`} icon={IconListNumbers} color="violet" loading={loading && !data} active={byDoc}
          info={{ what: 'Register lines (one per document line) matching the filters.', formula: 'count of lines', scope, topTitle: 'Lines by type', top: topBy(rows, (r) => r.kind, () => 1, (n) => `${qty(n)} lines`) }}
          onClick={() => setByDoc((x) => !x)} drillHint={byDoc ? 'Click to show the lines ungrouped' : 'Click to group the lines by document'} />
      </SimpleGrid>

      <DataTable
        data={data}
        loading={loading}
        rowKey="seq"
        pageSize={50}
        minWidth={1000}
        tableId="register"
        exportName="stock-register"
        defaultSort={{ key: 'seq', dir: 'desc' }}
        searchKeys={['docNo', 'ref', 'party', 'item', 'sku', 'size']}
        searchPlaceholder="Search within these lines"
        onRowClick={(r) => nav(`/movement/${r.movementId}`)}
        rowTitle={(r) => `Open ${r.docNo}`}
        groupBy={byDoc ? (r) => r.docNo : undefined}
        groupHeader={(k, list) => (
          <Group gap="sm" wrap="wrap" style={{ flex: 1 }}>
            <KindBadge kind={list[0]?.kind} />
            <Anchor size="sm" ff="monospace" fw={700} onClick={(e) => { e.stopPropagation(); nav(`/movement/${list[0].movementId}`); }}>{k}</Anchor>
            <Text size="xs" c="dimmed">{date(list[0]?.date)} · {list[0]?.party} · {list.length} line{list.length === 1 ? '' : 's'}</Text>
            <Text size="xs" fw={600} c="teal">{list.reduce((a: number, r: any) => a + r.qtyIn, 0) ? `+${qty(list.reduce((a: number, r: any) => a + r.qtyIn, 0))}` : ''}</Text>
            <Text size="xs" fw={600} c="red">{list.reduce((a: number, r: any) => a + r.qtyOut, 0) ? `−${qty(list.reduce((a: number, r: any) => a + r.qtyOut, 0))}` : ''}</Text>
          </Group>
        )}
        toolbar={<Switch label="Group by document" checked={byDoc} onChange={(e) => setByDoc(e.currentTarget.checked)} />}
        totalRow={(rs) => ({
          qtyIn: <Text size="sm" fw={700} c="teal">+{qty(rs.reduce((a, r) => a + r.qtyIn, 0))}</Text>,
          qtyOut: <Text size="sm" fw={700} c="red">−{qty(rs.reduce((a, r) => a + r.qtyOut, 0))}</Text>,
          ...(role.amounts ? { value: money(rs.reduce((a, r) => a + (r.value || 0), 0)) } : {}),
        })}
        columns={[
          { key: 'seq', label: '#', align: 'right', width: 44, title: 'Order of booking', render: (r) => <Text size="xs" c="dimmed">{r.seq}</Text> },
          { key: 'date', label: 'Date', width: 96, render: (r) => <Text size="sm" style={{ whiteSpace: 'nowrap' }}>{date(r.date)}</Text> },
          { key: 'kind', label: 'Type', width: 96, render: (r) => <KindBadge kind={r.kind} /> },
          {
            key: 'docNo', label: 'Document', width: 128,
            render: (r) => (
              <div>
                <Anchor size="sm" ff="monospace" fw={600} style={{ whiteSpace: 'nowrap' }} onClick={(e) => { e.stopPropagation(); nav(`/movement/${r.movementId}`); }}>{r.docNo}</Anchor>
                {r.ref && r.ref !== r.docNo && <Text size="xs" c="dimmed" ff="monospace" style={{ whiteSpace: 'nowrap' }}>{r.ref}</Text>}
              </div>
            ),
          },
          { key: 'party', label: 'Site / vendor', width: 150, render: (r) => <Tooltip label={r.party} disabled={!r.party || r.party.length < 28} openDelay={300}><Text size="sm" lineClamp={2}>{r.party}</Text></Tooltip> },
          { key: 'item', label: 'Item', width: 180, render: (r) => <div><Text size="sm" fw={500} lh={1.3}>{r.item}</Text><Text size="xs" c="dimmed" ff="monospace">{r.sku} <Text span size="xs" c="dimmed" ff="var(--mantine-font-family)">· {r.category}</Text></Text></div> },
          { key: 'size', label: 'Size', width: 72, sortValue: (r) => sizeRank(r.size), render: (r) => <SizeChip size={r.size} /> },
          { key: 'qtyIn', label: 'In', align: 'right', width: 60, render: (r) => (r.qtyIn ? <Text size="sm" c="teal" fw={600}>+{qty(r.qtyIn)}</Text> : <Text size="sm" c="dimmed">{r.kind === 'Return (damaged)' ? `(${r.logged})` : ''}</Text>) },
          { key: 'qtyOut', label: 'Out', align: 'right', width: 60, render: (r) => (r.qtyOut ? <Text size="sm" c="red" fw={600}>−{qty(r.qtyOut)}</Text> : '') },
          {
            key: 'balance', label: 'Balance', align: 'right', width: 80,
            title: 'Running balance of THIS SKU after this line (opening + all ins − all outs up to here, in booking order). Filter one SKU to read it as a ledger.',
            render: (r) => <Text size="sm" fw={600} c={r.balance < 0 ? 'red' : undefined}>{qty(r.balance)}</Text>,
          },
          ...(role.amounts ? [{ key: 'value', label: 'Value', align: 'right' as const, width: 90, render: (r: any) => money(r.value) }] : []),
        ]}
        empty={undefined}
      />
      <Group gap={6} mt="xs">
        <InfoTip label={<TipRows title="Balance" rows={[['What', 'running stock of that SKU after the line'], ['Order', 'booking order (date, then time)'], ['Tip', 'filter one SKU to read it as a ledger']]} />} />
        <Text size="xs" c="dimmed">
          Balance is the running stock of each SKU after that line{skuOnly ? ` (SKU ${f.sku}: sort by # ascending to read it as a ledger)` : '. Pick one SKU above to read it as a ledger.'}
        </Text>
      </Group>
      <Box h={8} />
    </>
  );
}
