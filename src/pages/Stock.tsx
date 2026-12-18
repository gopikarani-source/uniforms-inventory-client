// Stock (v4.2.0): KPI cards with tooltips and drill-down, a grouped list (one group per item, sizes as rows) and a
// size grid (items x sizes per category, colour-coded, row and column totals, sticky first column and header).
// Only roles with stock.view reach this page (route guard + server).
import { useMemo, useState } from 'react';
import { ActionIcon, Anchor, Badge, Box, Button, Card, Drawer, Group, Modal, SegmentedControl, Select, SimpleGrid, Switch, Table, Tabs, Text, Tooltip } from '@mantine/core';
import { IconAlertTriangle, IconBook, IconClipboardCheck, IconCoinRupee, IconDownload, IconFileSpreadsheet, IconHistory, IconLayoutGrid, IconList, IconPackageOff, IconPackages, IconRefreshAlert, IconShoppingCartPlus, IconX } from '@tabler/icons-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { download } from '../api';
import { useApi, useRole } from '../data';
import { bySize, compactMoney, date, itemName, money, productKey, qty, sizeRank } from '../format';
import type { StockRow } from '../types';
import { DataTable, KpiCard, PageHeader, SizeChip, StatusBadge, TableScroll, TypeBadge } from '../components/ui';
import { ActiveFilters, QuickChips } from '../components/Filters';

const STATUS_LABEL: Record<string, string> = { reorder: 'Needs reorder (low or out)', OK: 'In stock', Low: 'Low stock', Out: 'Out of stock' };

function sumBy<T>(rows: T[], key: (r: T) => string, val: (r: T) => number) {
  const m = new Map<string, number>();
  for (const r of rows) m.set(key(r), (m.get(key(r)) || 0) + val(r));
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

export default function Stock() {
  const { data, loading } = useApi<StockRow[]>('/stock');
  const role = useRole();
  const [params, setParams] = useSearchParams();
  const view = params.get('view') || (() => { try { return localStorage.getItem('uinv.stockView') || 'list'; } catch { return 'list'; } })();
  const [ledgerFor, setLedgerFor] = useState<StockRow | null>(null);
  const [breakdown, setBreakdown] = useState<'units' | 'value' | null>(null);
  const nav = useNavigate();
  const category = params.get('category') || '';
  const status = params.get('status') || '';

  const setParam = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v ? p.set(k, v) : p.delete(k));
    setParams(p, { replace: true });
  };
  // v4.3.0: row selection (SKU ids) with "Show selected only" and a selection bar
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [selectedOnly, setSelectedOnly] = useState(false);
  const selRows = useMemo(() => (data || []).filter((r) => selected.has(r.id)), [data, selected]);
  const clearSelection = () => { setSelected(new Set()); setSelectedOnly(false); };
  const raisePo = () => nav(`/new/Purchase?items=${selRows.map((r) => `${r.id}:${Math.max(r.suggestedOrder || 0, 0)}`).join(',')}`);
  const addToReorder = () => nav(`/reorder?skus=${encodeURIComponent(selRows.map((r) => r.sku).join(','))}`);
  const exportSelected = async () => {
    const { downloadXlsx } = await import('../xlsx');
    const head = ['SKU', 'Category', 'Item', 'Size', 'On hand', 'Pending', 'Available', 'On order', 'Reorder level', 'Suggested order', 'Status', ...(role.amounts ? ['Unit price', 'Stock value'] : [])];
    downloadXlsx(`stock-selected-${new Date().toISOString().slice(0, 10)}`, 'Selected', head, selRows.map((r) => [r.sku, r.category, itemName(r), r.size, r.onHand, r.committed, r.available, r.onOrder, r.reorderLevel, r.suggestedOrder, r.status, ...(role.amounts ? [r.unitPrice, r.value] : [])]));
  };

  const active = useMemo(() => (data || []).filter((r) => r.active !== false), [data]);
  const categories = useMemo(() => [...new Set(active.map((d) => d.category))].sort(), [active]);
  const inCat = useMemo(() => active.filter((r) => !category || r.category === category), [active, category]);
  const rows = useMemo(() => inCat.filter((r) => !status || (status === 'reorder' ? r.status !== 'OK' : r.status === status)), [inCat, status]);
  // the cards count the category in view (not the status filter, so Low / Out keep their numbers when clicked)
  const totals = useMemo(() => ({
    units: inCat.reduce((a, r) => a + Math.max(0, r.onHand), 0),
    value: inCat.reduce((a, r) => a + Math.max(0, r.value), 0),
    low: inCat.filter((r) => r.status === 'Low'),
    out: inCat.filter((r) => r.status === 'Out'),
  }), [inCat]);
  const scope = category ? `Category ${category}, today` : 'All active SKUs, today';

  const changeView = (v: string) => {
    setParam({ view: v });
    try { localStorage.setItem('uinv.stockView', v); } catch { /* ignore */ }
  };

  return (
    <>
      <PageHeader
        title="Stock"
        subtitle="On hand = physical stock. Pending = reserved on DCs not yet dispatched. Available = on hand − pending."
        actions={
          <>
            {role.can('stock.export') && (
              <Button variant="default" leftSection={<IconDownload size={16} />} onClick={() => download('/export/stock')}>
                Export
              </Button>
            )}
            {role.can('adjustments.create') && (
              <Button leftSection={<IconClipboardCheck size={16} />} onClick={() => nav('/stock/count')}>
                Stock count
              </Button>
            )}
          </>
        }
      />

      <SimpleGrid cols={{ base: 2, sm: 4 }} mb="md" spacing="sm">
        <KpiCard label="Pieces on hand" value={qty(totals.units)} hint={`${inCat.length} SKUs`} icon={IconPackages} color="indigo" loading={loading && !data}
          info={{ what: 'Physical pieces in the stores right now.', formula: 'Σ on hand of every active SKU (negative balances count as 0)', scope, topTitle: 'Most pieces by category', top: sumBy(inCat, (r) => r.category, (r) => Math.max(0, r.onHand)).map(([k, v]) => [k, `${qty(v)} pcs`]) }}
          onClick={() => setBreakdown('units')} drillHint="Click for pieces by category" />
        {role.amounts && (
          <KpiCard label="Stock value" value={compactMoney(totals.value)} hint="at item rates" icon={IconCoinRupee} color="teal" loading={loading && !data}
            info={{ what: 'What the stock on hand is worth at the item master rates.', formula: 'Σ on hand × item rate', scope, topTitle: 'Highest value by category', top: sumBy(inCat, (r) => r.category, (r) => Math.max(0, r.value)).map(([k, v]) => [k, compactMoney(v)]) }}
            onClick={() => setBreakdown('value')} drillHint="Click for value by category" />
        )}
        <KpiCard label="Low stock" value={totals.low.length} hint="SKUs at or below reorder level" icon={IconAlertTriangle} color="orange" loading={loading && !data} active={status === 'Low'}
          info={{ what: 'SKUs that still have stock but have reached their reorder level.', formula: 'available + on order ≤ reorder level, and available > 0', scope, topTitle: 'Low SKUs by category', top: sumBy(totals.low, (r) => r.category, () => 1).map(([k, v]) => [k, `${v} SKUs`]) }}
          onClick={() => setParam({ status: status === 'Low' ? null : 'Low' })} drillHint={status === 'Low' ? 'Click to clear the filter' : 'Click to list only low stock'} />
        <KpiCard label="Out of stock" value={totals.out.length} hint="nothing available to issue" icon={IconPackageOff} color="red" loading={loading && !data} active={status === 'Out'}
          info={{ what: 'SKUs with nothing available to issue.', formula: 'available ≤ 0', scope, topTitle: 'Out of stock by category', top: sumBy(totals.out, (r) => r.category, () => 1).map(([k, v]) => [k, `${v} SKUs`]) }}
          onClick={() => setParam({ status: status === 'Out' ? null : 'Out' })} drillHint={status === 'Out' ? 'Click to clear the filter' : 'Click to list only out of stock'} />
      </SimpleGrid>

      <Card p="sm" mb="md">
        <Group gap="sm" justify="space-between" wrap="wrap">
          <Group gap="sm" wrap="wrap">
            <Select placeholder="All categories" data={categories} value={category || null} onChange={(v) => setParam({ category: v })} clearable w={{ base: '100%', xs: 190 }} aria-label="Category" />
            <QuickChips label="Status" value={status} onChange={(v) => setParam({ status: v || null })} options={[
              { value: '', label: 'All', count: inCat.length },
              { value: 'OK', label: 'In stock', color: 'teal', count: inCat.filter((r) => r.status === 'OK').length },
              { value: 'Low', label: 'Low', color: 'orange', count: totals.low.length },
              { value: 'Out', label: 'Out', color: 'red', count: totals.out.length },
              { value: 'reorder', label: 'Needs reorder', color: 'grape', count: totals.low.length + totals.out.length, tip: 'Low or out of stock' },
            ]} />
            {view === 'list' && <Switch size="sm" label={`Show selected only${selected.size ? ` (${selected.size})` : ''}`} checked={selectedOnly} disabled={!selected.size && !selectedOnly} onChange={(e) => setSelectedOnly(e.currentTarget.checked)} />}
            <Button variant="subtle" size="xs" leftSection={<IconRefreshAlert size={14} />} onClick={() => nav('/reorder')} visibleFrom="sm">Reorder list</Button>
          </Group>
          <SegmentedControl
            value={view}
            onChange={changeView}
            data={[
              { value: 'list', label: <Group gap={6} wrap="nowrap"><IconList size={15} /> List</Group> },
              { value: 'matrix', label: <Group gap={6} wrap="nowrap"><IconLayoutGrid size={15} /> Size grid</Group> },
            ]}
          />
        </Group>
      </Card>

      <ActiveFilters params={params} setParams={setParams} defs={[{ key: 'category', label: 'Category' }, { key: 'status', label: 'Status', format: (v) => STATUS_LABEL[v] || v }]} />

      {view === 'list' ? (
        <StockList rows={loading && !data ? null : rows} loading={loading} onPick={setLedgerFor} amounts={role.amounts} selected={selected} setSelected={setSelected} selectedOnly={selectedOnly} picked={ledgerFor?.id} />
      ) : (
        <SizeGrid rows={rows} category={category} onCategory={(c) => setParam({ category: c })} onPick={setLedgerFor} amounts={role.amounts} />
      )}

      <Modal opened={!!breakdown} onClose={() => setBreakdown(null)} size="lg" title={<Text fw={700}>{breakdown === 'value' ? 'Stock value' : 'Pieces on hand'} by category</Text>}>
        <DataTable<any>
          bare
          rowKey="category"
          minWidth={460}
          defaultSort={{ key: breakdown === 'value' ? 'value' : 'units', dir: 'desc' }}
          data={categories.map((c) => {
            const rs = active.filter((r) => r.category === c);
            return { category: c, skus: rs.length, units: rs.reduce((a, r) => a + Math.max(0, r.onHand), 0), value: rs.reduce((a, r) => a + Math.max(0, r.value), 0), low: rs.filter((r) => r.status === 'Low').length, out: rs.filter((r) => r.status === 'Out').length };
          })}
          onRowClick={(r) => { setBreakdown(null); setParam({ category: r.category, status: null }); }}
          rowTitle={() => 'Click to show this category'}
          totalRow={(rs) => ({ skus: qty(rs.reduce((a, r) => a + r.skus, 0)), units: qty(rs.reduce((a, r) => a + r.units, 0)), value: money(rs.reduce((a, r) => a + r.value, 0)) })}
          columns={[
            { key: 'category', label: 'Category', render: (r) => <Text size="sm" fw={600}>{r.category}</Text> },
            { key: 'skus', label: 'SKUs', align: 'right' },
            { key: 'units', label: 'Pieces', align: 'right', render: (r) => qty(r.units) },
            ...(role.amounts ? [{ key: 'value', label: 'Value', align: 'right' as const, render: (r: any) => money(r.value) }] : []),
            { key: 'low', label: 'Low', align: 'right', render: (r) => (r.low ? <Badge color="orange" variant="light" className="status-chip">{r.low}</Badge> : 0) },
            { key: 'out', label: 'Out', align: 'right', render: (r) => (r.out ? <Badge color="red" variant="light" className="status-chip">{r.out}</Badge> : 0) },
          ]}
        />
      </Modal>

      {selected.size > 0 && view === 'list' && (
        <div className="selection-bar" data-selection-bar>
          <Text size="sm" fw={700}>{selected.size} SKU{selected.size === 1 ? '' : 's'} selected</Text>
          <Text size="xs" style={{ opacity: 0.85 }}>{qty(selRows.reduce((a, r) => a + r.onHand, 0))} on hand · {qty(selRows.reduce((a, r) => a + Math.max(0, r.suggestedOrder || 0), 0))} suggested to order</Text>
          <Group gap="xs" ml="auto" wrap="wrap">
            {role.can('purchases.create') && <Button size="xs" variant="white" leftSection={<IconShoppingCartPlus size={14} />} onClick={raisePo}>Raise PO</Button>}
            {role.can('reorder.view') && <Button size="xs" variant="white" leftSection={<IconRefreshAlert size={14} />} onClick={addToReorder}>Add to reorder</Button>}
            <Button size="xs" variant="white" leftSection={<IconFileSpreadsheet size={14} />} onClick={exportSelected}>Export selected</Button>
            <Button size="xs" variant="subtle" color="gray.0" leftSection={<IconX size={14} />} onClick={clearSelection}>Clear</Button>
          </Group>
        </div>
      )}

      <Ledger row={ledgerFor} onClose={() => setLedgerFor(null)} amounts={role.amounts} />
    </>
  );
}

// ---------- list: one group per item, its sizes as rows ----------
function StockList({ rows, loading, onPick, amounts, selected, setSelected, selectedOnly, picked }: { rows: StockRow[] | null; loading: boolean; onPick: (r: StockRow) => void; amounts: boolean; selected: Set<string>; setSelected: (s: Set<string>) => void; selectedOnly: boolean; picked?: string }) {
  const nav = useNavigate();
  return (
    <DataTable<StockRow>
      data={rows}
      loading={loading}
      tableId="stock-list"
      exportName="stock"
      searchKeys={['sku', 'name', 'variant', 'size', 'category']}
      searchPlaceholder="Search item, size or SKU"
      onRowClick={onPick}
      selected={selected}
      onSelectedChange={setSelected}
      selectedOnly={selectedOnly}
      rowStyle={(r) => (r.id === picked ? { boxShadow: 'inset 3px 0 0 var(--mantine-color-indigo-6)' } : undefined)}
      rowTitle={() => 'Click for the movement history of this SKU'}
      pageSize={100}
      minWidth={amounts ? 980 : 880}
      compact
      defaultSort={{ key: 'name', dir: 'asc' }}
      groupBy={(r) => `${r.category} · ${itemName(r)}`}
      groupHeader={(k, list) => {
        const onHand = list.reduce((a, r) => a + r.onHand, 0);
        const low = list.filter((r) => r.status === 'Low').length;
        const out = list.filter((r) => r.status === 'Out').length;
        return (
          <Group gap="sm" wrap="wrap" style={{ flex: 1 }}>
            <Text size="sm" fw={700}>{itemName(list[0])}</Text>
            <Badge variant="default" size="sm" className="status-chip">{list[0]?.category}</Badge>
            <Text size="xs" c="dimmed">{list.length} size{list.length === 1 ? '' : 's'} · {qty(onHand)} on hand{amounts ? ` · ${money(list.reduce((a, r) => a + Math.max(0, r.value), 0))}` : ''}</Text>
            {out > 0 && <Badge color="red" variant="light" size="sm" className="status-chip">{out} out</Badge>}
            {low > 0 && <Badge color="orange" variant="light" size="sm" className="status-chip">{low} low</Badge>}
          </Group>
        );
      }}
      totalRow={(rs) => ({
        onHand: qty(rs.reduce((a, r) => a + r.onHand, 0)),
        committed: qty(rs.reduce((a, r) => a + r.committed, 0)),
        available: qty(rs.reduce((a, r) => a + r.available, 0)),
        onOrder: qty(rs.reduce((a, r) => a + r.onOrder, 0)),
        value: money(rs.reduce((a, r) => a + Math.max(0, r.value), 0)),
      })}
      columns={[
        { key: 'size', label: 'Size', width: 76, sortValue: (r) => sizeRank(r.size), render: (r) => <SizeChip size={r.size} /> },
        { key: 'name', label: 'Item', defaultHidden: true, sortValue: (r) => `${r.category}|${itemName(r)}|${String(sizeRank(r.size)).padStart(6, '0')}`, exportValue: (r) => itemName(r), render: (r) => <Text size="sm">{itemName(r)}</Text> },
        { key: 'sku', label: 'SKU', width: 96, render: (r) => <Text size="xs" c="dimmed" ff="monospace">{r.sku}</Text> },
        { key: 'category', label: 'Category', defaultHidden: true },
        { key: 'onHand', label: 'On hand', align: 'right', width: 84, title: 'Physical pieces in the stores', render: (r) => <Text size="sm" fw={600} c={r.onHand < 0 ? 'red' : undefined}>{qty(r.onHand)}</Text> },
        { key: 'committed', label: 'Pending', align: 'right', width: 84, title: 'Reserved on DCs not yet dispatched', render: (r) => (r.committed ? <Text size="sm" c="yellow.8">{qty(r.committed)}</Text> : <Text size="sm" c="dimmed">0</Text>) },
        { key: 'available', label: 'Available', align: 'right', width: 90, title: 'On hand − pending', render: (r) => <Text size="sm" fw={600}>{qty(r.available)}</Text> },
        { key: 'reorderLevel', label: 'Reorder at', align: 'right', width: 92, title: 'Reorder level (ROL)' },
        { key: 'onOrder', label: 'On order', align: 'right', width: 84, title: 'Pending on open purchase orders', render: (r) => (r.onOrder ? qty(r.onOrder) : <Text size="sm" c="dimmed">0</Text>) },
        ...(amounts ? [{ key: 'value', label: 'Value', align: 'right' as const, width: 100, render: (r: StockRow) => money(r.value) }] : []),
        { key: 'status', label: 'Status', width: 118, sortValue: (r) => (r.status === 'Out' ? 0 : r.status === 'Low' ? 1 : 2), render: (r) => <StatusBadge status={r.status} /> },
        {
          key: '_act', label: '', sortable: false, width: 96,
          render: (r) => (
            <Group gap={2} wrap="nowrap" justify="flex-end" onClick={(e) => e.stopPropagation()}>
              <Tooltip label="Movement history"><ActionIcon variant="subtle" size="sm" onClick={() => onPick(r)} aria-label={`History of ${r.sku}`}><IconHistory size={15} /></ActionIcon></Tooltip>
              <Tooltip label="Open in stock register"><ActionIcon variant="subtle" size="sm" onClick={() => nav(`/register?sku=${encodeURIComponent(r.sku)}`)} aria-label={`Register of ${r.sku}`}><IconBook size={15} /></ActionIcon></Tooltip>
              {r.status !== 'OK' && <Tooltip label="Open in reorder list"><ActionIcon variant="subtle" size="sm" color="orange" onClick={() => nav(`/reorder?q=${encodeURIComponent(r.sku)}`)} aria-label={`Reorder ${r.sku}`}><IconRefreshAlert size={15} /></ActionIcon></Tooltip>}
            </Group>
          ),
        },
      ]}
    />
  );
}

// ---------- size grid: items x sizes per category ----------
function SizeGrid({ rows, category, onCategory, onPick, amounts }: { rows: StockRow[]; category: string; onCategory: (c: string | null) => void; onPick: (r: StockRow) => void; amounts: boolean }) {
  const [metric, setMetric] = useState<'onHand' | 'available'>('onHand');
  const cats = useMemo(() => {
    const m = new Map<string, StockRow[]>();
    for (const r of rows) { if (!m.has(r.category)) m.set(r.category, []); m.get(r.category)!.push(r); }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([name, list]) => {
      const sizes = [...new Set(list.map((r) => String(r.size)))].sort((a, b) => sizeRank(a) - sizeRank(b) || a.localeCompare(b));
      const prods = new Map<string, { label: string; sku: string; cells: Map<string, StockRow> }>();
      for (const r of [...list].sort(bySize)) {
        const k = productKey(r);
        if (!prods.has(k)) prods.set(k, { label: itemName(r), sku: r.sku, cells: new Map() });
        prods.get(k)!.cells.set(String(r.size), r);
      }
      return { name, sizes, products: [...prods.values()].sort((a, b) => a.label.localeCompare(b.label)), low: list.filter((r) => r.status === 'Low').length, out: list.filter((r) => r.status === 'Out').length };
    });
  }, [rows]);
  const tab = category && cats.some((c) => c.name === category) ? category : cats[0]?.name;
  const g = cats.find((c) => c.name === tab);
  const v = (r: StockRow) => (metric === 'onHand' ? r.onHand : r.available);
  const cls = (r?: StockRow) => (!r ? 'sg-none' : r.status === 'Out' ? 'sg-out' : r.status === 'Low' ? 'sg-low' : v(r) === 0 ? 'sg-zero' : 'sg-ok');

  return (
    <Card p={0}>
      <Group p="sm" px="md" gap="md" justify="space-between" wrap="wrap" style={{ borderBottom: '1px solid var(--mantine-color-default-border)' }}>
        <Group gap="md" wrap="wrap">
          <SegmentedControl size="xs" value={metric} onChange={(x) => setMetric(x as any)} data={[{ value: 'onHand', label: 'On hand' }, { value: 'available', label: 'Available' }]} aria-label="Value shown in the cells" />
          <Text size="xs" c="dimmed">Hover a cell for details, click it for that SKU's history.</Text>
        </Group>
        <Group gap="md" className="chart-legend" aria-label="Legend">
          <span className="chart-legend-item"><span className="chart-legend-swatch sg-ok" />In stock</span>
          <span className="chart-legend-item"><span className="chart-legend-swatch sg-low" />Low</span>
          <span className="chart-legend-item"><span className="chart-legend-swatch sg-out" />Out</span>
          <span className="chart-legend-item"><span className="chart-legend-swatch" style={{ border: '1px solid var(--mantine-color-default-border)' }} />0, no reorder level</span>
          <span className="chart-legend-item">· no such size</span>
        </Group>
      </Group>
      {!cats.length ? (
        <Text c="dimmed" size="sm" ta="center" py="xl">No SKUs match the filters.</Text>
      ) : (
        <Tabs value={tab} onChange={(c) => onCategory(c)} keepMounted={false}>
          <Box style={{ overflowX: 'auto' }}>
            <Tabs.List px="md" style={{ flexWrap: 'nowrap' }}>
              {cats.map((c) => (
                <Tabs.Tab key={c.name} value={c.name} rightSection={c.out ? <Badge size="xs" color="red" variant="filled" circle>{c.out}</Badge> : c.low ? <Badge size="xs" color="orange" variant="filled" circle>{c.low}</Badge> : null} style={{ whiteSpace: 'nowrap' }}>
                  {c.name}
                </Tabs.Tab>
              ))}
            </Tabs.List>
          </Box>
          {g && (
            <TableScroll minWidth={220 + g.sizes.length * 64 + 90}>
              <table className="sg-table" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    <th className="sg-first">Item</th>
                    {g.sizes.map((s) => <th key={s}>{s}</th>)}
                    <th className="sg-total">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {g.products.map((p) => {
                    const cells = [...p.cells.values()];
                    const total = cells.reduce((a, r) => a + v(r), 0);
                    return (
                      <tr key={p.label}>
                        <td className="sg-first">
                          <Text size="sm" fw={600} lh={1.25}>{p.label}</Text>
                          <Text size="xs" c="dimmed">{cells.length} size{cells.length === 1 ? '' : 's'}{amounts ? ` · ${compactMoney(cells.reduce((a, r) => a + Math.max(0, r.value), 0))}` : ''}</Text>
                        </td>
                        {g.sizes.map((s) => {
                          const r = p.cells.get(s);
                          if (!r) return <td key={s}><span className="sg-none">·</span></td>;
                          return (
                            <td key={s}>
                              <Tooltip
                                withArrow
                                openDelay={150}
                                zIndex={350}
                                label={
                                  <Box>
                                    <Text size="xs" fw={700}>{p.label} · size {s} · {r.sku}</Text>
                                    {([
                                      ['On hand', qty(r.onHand)], ['Pending (on DCs)', qty(r.committed)], ['Available', qty(r.available)], ['Reorder level', qty(r.reorderLevel)], ['On order', qty(r.onOrder)],
                                      ...(amounts ? [['Value', money(r.value)]] : []),
                                    ] as [string, string][]).map(([l, x]) => <Group key={l} justify="space-between" gap="lg"><Text size="xs">{l}</Text><Text size="xs" fw={600} className="num">{x}</Text></Group>)}
                                    <Text size="xs" mt={4} c="indigo.2">Click for the history →</Text>
                                  </Box>
                                }
                              >
                                <span className={`sg-cell ${cls(r)}`} role="button" tabIndex={0} onClick={() => onPick(r)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(r); } }} aria-label={`${p.label} size ${s}: ${v(r)}`}>
                                  {qty(v(r))}
                                </span>
                              </Tooltip>
                            </td>
                          );
                        })}
                        <td className="sg-total">{qty(total)}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr>
                    <td className="sg-first">Total</td>
                    {g.sizes.map((s) => <td key={s}>{qty(g.products.reduce((a, p) => a + (p.cells.get(s) ? v(p.cells.get(s)!) : 0), 0))}</td>)}
                    <td className="sg-total">{qty(g.products.reduce((a, p) => a + [...p.cells.values()].reduce((x, r) => x + v(r), 0), 0))}</td>
                  </tr>
                </tfoot>
              </table>
            </TableScroll>
          )}
        </Tabs>
      )}
    </Card>
  );
}

// ---------- one SKU's movement history ----------
function Ledger({ row, onClose, amounts }: { row: StockRow | null; onClose: () => void; amounts: boolean }) {
  const { data } = useApi<any[]>(row ? `/stock/${row.id}/ledger` : null, [row?.id]);
  const nav = useNavigate();
  return (
    <Drawer opened={!!row} onClose={onClose} position="right" size="lg" withOverlay={false} lockScroll={false} closeOnClickOutside={false} trapFocus={false} shadow="xl"
      title={row ? <Text fw={700}>{itemName(row)} · Size {row.size}</Text> : ''}>
      {row && (
        <>
          <SimpleGrid cols={{ base: 2, xs: 4 }} mb="lg" spacing="xs">
            {[
              ['On hand', row.onHand],
              ['Pending', row.committed],
              ['Available', row.available],
              ['Reorder at', row.reorderLevel],
            ].map(([l, v]) => (
              <Card key={l} p="sm">
                <Text size="xs" c="dimmed">{l}</Text>
                <Text fw={700} fz={20} className="num">{v}</Text>
              </Card>
            ))}
          </SimpleGrid>
          <Group gap="xs" mb="md">
            <Badge variant="light" className="status-chip">{row.sku}</Badge>
            <StatusBadge status={row.status} />
            {amounts && <Badge variant="light" color="gray" className="status-chip">{money(row.unitPrice)} each</Badge>}
            {row.onOrder > 0 && <Badge variant="light" color="violet" className="status-chip">{row.onOrder} on order</Badge>}
            {row.monthsCover !== null && <Badge variant="light" color="teal" className="status-chip">{row.monthsCover} months cover</Badge>}
            {row.suggestedOrder > 0 && <Badge variant="light" color="orange" className="status-chip">Suggested order {row.suggestedOrder}</Badge>}
          </Group>
          <Group justify="space-between" mb="xs">
            <Text fw={600}>Movement history</Text>
            <Anchor size="sm" onClick={() => { onClose(); nav(`/register?sku=${encodeURIComponent(row.sku)}`); }}>Open in stock register →</Anchor>
          </Group>
          <TableScroll maxHeight="calc(100dvh - 330px)">
            <Table highlightOnHover stickyHeader>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Date</Table.Th>
                  <Table.Th>Document</Table.Th>
                  <Table.Th ta="right">Change</Table.Th>
                  <Table.Th ta="right">Balance</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {(data || []).map((r, i) => (
                  <Table.Tr key={i} className="row-click" onClick={() => nav(`/movement/${r.movementId}`)}>
                    <Table.Td style={{ whiteSpace: 'nowrap' }}>
                      <Text size="sm">{date(r.date)}</Text>
                    </Table.Td>
                    <Table.Td>
                      <Group gap={6} wrap="nowrap">
                        <TypeBadge type={r.type} />
                        <Text size="sm" ff="monospace" fw={600}>{r.docNo}</Text>
                      </Group>
                      <Text size="xs" c="dimmed">
                        {r.party}
                        {r.change === 0 ? ` · ${r.kind || 'No stock change'}` : ''}
                      </Text>
                    </Table.Td>
                    <Table.Td ta="right" className="num">
                      <Text size="sm" fw={600} c={r.change > 0 ? 'teal' : r.change < 0 ? 'red' : 'dimmed'}>
                        {r.change > 0 ? '+' : ''}
                        {r.change === 0 ? `(${r.qty})` : r.change}
                      </Text>
                    </Table.Td>
                    <Table.Td ta="right" className="num">{r.balance}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </TableScroll>
          {data && !data.length && <Text c="dimmed" size="sm" ta="center" py="lg">No movements yet.</Text>}
        </>
      )}
    </Drawer>
  );
}
