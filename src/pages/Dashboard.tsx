import { useMemo, useState, type ReactNode } from 'react';
import { ActionIcon, Badge, Box, Button, Card, Grid, Group, Modal, NumberInput, SegmentedControl, Select, SimpleGrid, Skeleton, Stack, Table, Tabs, Text, TextInput, Title, Tooltip } from '@mantine/core';
import { MonthPickerInput } from '@mantine/dates';
import { BarChart, CompositeChart, DonutChart } from '@mantine/charts';
import { Bar, BarChart as RBarChart, CartesianGrid, Cell, LabelList, Rectangle, ResponsiveContainer, Tooltip as RTooltip, XAxis, YAxis } from 'recharts';
import { useElementSize } from '@mantine/hooks';
import { BUDGET_COLORS, BudgetLegend, BudgetTip, healthOf, shortMoney } from '../components/chartKit';
import {
  IconAlertTriangle, IconArrowRight, IconBuildingSkyscraper, IconChartPie, IconChecklist, IconExternalLink, IconPackages, IconRefresh, IconRefreshAlert, IconScale, IconShoppingCart, IconSortAscending, IconSortDescending, IconTruck, IconTruckDelivery,
} from '@tabler/icons-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import dayjs from 'dayjs';
import { api } from '../api';
import { notifyError, notifyOk, useApi, useMasters, useRole } from '../data';
import { ActiveFilters, ORG_CHIPS, OrgFilters, orgQuery } from '../components/Filters';
import { compactMoney, date, itemName, money, monthEndDate, monthLabel, pct, qty, thisMonth } from '../format';
import type { DcRow } from '../types';
import { DataTable, EmptyState, KpiCard, PageHeader, REQUEST_LABELS, SizeChip, StatusBadge, TipRows } from '../components/ui';
import { DcListTable, HEALTH_COLOR, PctBar } from './Budgets';

const CAT_COLORS = ['indigo.6', 'teal.6', 'blue.5', 'grape.6', 'orange.6', 'cyan.6', 'pink.5', 'lime.6'];
const cssColor = (c: string) => `var(--mantine-color-${c.replace('.', '-')})`;

/**
 * Spend by category vs budget (v4.2.0): value labels above the bars (1.2 L), category names on the axis, the same
 * budget status colours as every other chart, a tooltip with budget, actual, variance and %, click to drill down.
 * Narrow (< 520px): horizontal bars so the names stay readable.
 */
function CategoryChart({ rows, onPick }: { rows: any[]; onPick: (category: string) => void }) {
  const { ref, width } = useElementSize();
  const narrow = width > 0 && width < 520;
  const data = rows.map((r) => ({ ...r, health: healthOf(r.actual || 0, r.budget || 0) }));
  const tick = { fontSize: 11, fill: 'var(--mantine-color-dimmed)' };
  const label = { fontSize: 10, fill: 'var(--mantine-color-text)', formatter: (v: number) => (v ? shortMoney(v) : '') };
  const click = (e: any) => e?.category && onPick(e.category);
  return (
    <Box ref={ref} className="chart-click" data-chart="category" mt="xs">
      <ResponsiveContainer width="100%" height={narrow ? Math.max(260, data.length * 58) : 320}>
        {narrow ? (
          <RBarChart data={data} layout="vertical" margin={{ top: 4, right: 48, left: 4, bottom: 4 }} barGap={2}>
            <CartesianGrid horizontal={false} strokeDasharray="3 3" stroke="var(--mantine-color-default-border)" />
            <XAxis type="number" tickFormatter={(v) => shortMoney(v)} tick={tick} axisLine={false} tickLine={false} />
            <YAxis type="category" dataKey="category" width={96} tick={tick} axisLine={false} tickLine={false} interval={0} />
            <RTooltip cursor={{ fill: 'var(--mantine-color-default-hover)' }} content={({ payload }: any) => { const p = payload?.[0]?.payload; return p ? <BudgetTip title={p.category} budget={p.budget || 0} actual={p.actual || 0} hint="Click for this category's DCs" /> : null; }} />
            <Bar dataKey="budget" name="Budget" fill={BUDGET_COLORS.Budget} radius={[0, 3, 3, 0]} onClick={click}>
              <LabelList dataKey="budget" position="right" {...label} />
            </Bar>
            <Bar dataKey="actual" name="Actual" radius={[0, 3, 3, 0]} onClick={click}>
              {data.map((r) => <Cell key={r.category} fill={BUDGET_COLORS[r.health]} />)}
              <LabelList dataKey="actual" position="right" {...label} />
            </Bar>
          </RBarChart>
        ) : (
          <RBarChart data={data} margin={{ top: 22, right: 8, left: 0, bottom: 4 }} barGap={2}>
            <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="var(--mantine-color-default-border)" />
            <XAxis dataKey="category" tick={tick} interval={0} angle={data.length > 5 ? -30 : 0} textAnchor={data.length > 5 ? 'end' : 'middle'} height={data.length > 5 ? 64 : 30} axisLine={false} tickLine={false} />
            <YAxis tickFormatter={(v) => shortMoney(v)} tick={tick} width={56} axisLine={false} tickLine={false} />
            <RTooltip cursor={{ fill: 'var(--mantine-color-default-hover)' }} content={({ payload }: any) => { const p = payload?.[0]?.payload; return p ? <BudgetTip title={p.category} budget={p.budget || 0} actual={p.actual || 0} hint="Click for this category's DCs" /> : null; }} />
            <Bar dataKey="budget" name="Budget" fill={BUDGET_COLORS.Budget} radius={[3, 3, 0, 0]} maxBarSize={30} onClick={click}>
              <LabelList dataKey="budget" position="top" {...label} />
            </Bar>
            <Bar dataKey="actual" name="Actual" radius={[3, 3, 0, 0]} maxBarSize={30} onClick={click}>
              {data.map((r) => <Cell key={r.category} fill={BUDGET_COLORS[r.health]} />)}
              <LabelList dataKey="actual" position="top" {...label} />
            </Bar>
          </RBarChart>
        )}
      </ResponsiveContainer>
    </Box>
  );
}

type DrillKind = 'stock' | 'purchases' | 'issues' | 'budget' | 'over' | 'alerts' | 'logistics' | 'month' | 'site' | 'category' | 'approvals';
const IB_COLOR: Record<string, string> = { 'Within Budget': 'teal', 'Out of Budget': 'red', Within: 'teal', Near: 'orange', Over: 'red', 'No baseline': 'gray' };

function currentFyStart(ym: string) {
  const [y, m] = ym.split('-').map(Number);
  return m >= 4 ? y : y - 1;
}

export default function Dashboard() {
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const { omNames } = useMasters();
  const now = thisMonth();
  // v4.4.0: default period = the current financial year so far (FY 2026-27 from April 2026)
  const defaultFrom = Number(now.slice(5, 7)) >= 4 ? `${now.slice(0, 4)}-04` : `${Number(now.slice(0, 4)) - 1}-04`;
  const from = params.get('from') || defaultFrom;
  const to = params.get('to') || now;
  const modeParam = params.get('mode');
  const mode: 'month' | 'ytd' | 'range' = modeParam === 'month' || modeParam === 'ytd' || modeParam === 'range'
    ? modeParam
    : (params.get('from') && from === to ? 'month' : 'range');
  const fyStart = Number(params.get('fy')) || currentFyStart(to);
  const om = params.get('opManager') || '';
  const customerCode = params.get('customerCode') || '';
  const siteId = params.get('siteId') || '';
  const category = params.get('category') || '';

  const qs = new URLSearchParams({ from, to });
  if (om) qs.set('opManager', om);
  if (customerCode) qs.set('customerCode', customerCode);
  if (siteId) qs.set('siteId', siteId);
  if (category) qs.set('category', category);
  // v4.3.0: Segment / BU / Region filter (server side; also carried into every drill-down link)
  const org = orgQuery(params);
  for (const [k, v] of new URLSearchParams(org)) qs.set(k, v);

  const { data: d, loading, reload } = useApi<any>(`/dashboard?${qs}`);
  const [drill, setDrill] = useState<{ kind: DrillKind; key?: string } | null>(null);
  const [siteSort, setSiteSort] = useState('actual');
  const [siteDir, setSiteDir] = useState<'asc' | 'desc'>('desc');
  const [splitOpen, setSplitOpen] = useState(false);
  const [ibOpen, setIbOpen] = useState(false);
  const role = useRole();

  const setParam = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v ? p.set(k, v) : p.delete(k));
    setParams(p, { replace: true });
  };

  const switchMode = (nextMode: 'month' | 'ytd' | 'range') => {
    if (nextMode === 'month') {
      const m = to || now;
      setParam({ mode: 'month', fy: null, from: m, to: m });
    } else if (nextMode === 'ytd') {
      const curFy = currentFyStart(now);
      setParam({ mode: 'ytd', fy: String(curFy), from: `${curFy}-04`, to: now });
    } else {
      setParam({ mode: 'range', fy: null, from: from || defaultFrom, to: to || now });
    }
  };

  const fromDate = `${from}-01`;
  const toDate = monthEndDate(to);
  const scopeQs = (extra: Record<string, string> = {}) => {
    const p = new URLSearchParams({ from: fromDate, to: toDate, ...extra });
    if (om && !('opManager' in extra)) p.set('opManager', om);
    if (customerCode && !('customerCode' in extra)) p.set('customerCode', customerCode);
    if (siteId && !('party' in extra)) p.set('party', siteId);
    if (category && !('category' in extra)) p.set('category', category);
    for (const [k, v] of new URLSearchParams(org)) if (!(k in extra)) p.set(k, v);
    return p.toString();
  };

  const monthOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of (d?.availableMonths || [])) map.set(m.value, m.label || monthLabel(m.value));
    if (!map.has(now)) map.set(now, monthLabel(now));
    if (from && !map.has(from)) map.set(from, monthLabel(from));
    if (to && !map.has(to)) map.set(to, monthLabel(to));
    const list = [...map.entries()].sort((a, b) => b[0].localeCompare(a[0]));
    return list.map(([value, label], idx) => ({ value, label: idx === 0 ? `${label} (latest)` : label }));
  }, [d?.availableMonths, now, from, to]);

  const fyOptions = useMemo(() => {
    const curFy = currentFyStart(now);
    const set = new Set<number>([curFy, curFy - 1, fyStart]);
    for (const m of (d?.availableMonths || [])) set.add(currentFyStart(m.value));
    return [...set].sort((a, b) => b - a).map((fy) => {
      const yy = String((fy + 1) % 100).padStart(2, '0');
      return { value: String(fy), label: `FY ${fy}-${yy}${fy === curFy ? ' (YTD)' : ''}` };
    });
  }, [d?.availableMonths, now, fyStart]);

  const customerOptions = useMemo(() => (d?.customers || []).map((c: any) => ({ value: c.code, label: c.name ? `${c.name} (${c.code})` : c.code })), [d?.customers]);

  const siteOptions = useMemo(() => {
    const list = (d?.sitesList || []).filter((s: any) => (!om || s.opManager === om) && (!customerCode || s.customerCode === customerCode));
    return list.map((s: any) => ({ value: s.id, label: s.name || s.id }));
  }, [d?.sitesList, om, customerCode]);

  const categoryOptions = useMemo(() => (d?.categories || []).map((c: string) => ({ value: c, label: c })), [d?.categories]);

  const sites = useMemo(() => {
    const list = [...(d?.charts.sites || [])];
    const ascBy: Record<string, (a: any, b: any) => number> = {
      actual: (a, b) => a.actual - b.actual,
      pct: (a, b) => (a.pct ?? 1e9) - (b.pct ?? 1e9),
      budget: (a, b) => a.budget - b.budget,
      over: (a, b) => (a.actual - a.budget) - (b.actual - b.budget),
      name: (a, b) => a.name.localeCompare(b.name),
    };
    const cmp = ascBy[siteSort] || ascBy.actual;
    return list.sort((a, b) => (siteDir === 'asc' ? cmp(a, b) : cmp(b, a))).slice(0, 15);
  }, [d, siteSort, siteDir]);

  if (loading && !d)
    return (
      <>
        <PageHeader title="Dashboard" />
        <Skeleton h={76} radius="lg" mb="md" />
        <SimpleGrid cols={{ base: 1, xs: 2, lg: 4 }}>{[1, 2, 3, 4, 5, 6, 7].map((i) => <Skeleton key={i} h={110} radius="lg" />)}</SimpleGrid>
        <Skeleton h={340} mt="lg" radius="lg" />
      </>
    );
  if (!d) return null;
  const k = d.kpis;
  const months = d.charts.months as any[];
  // v4.1: the server leaves out every stock figure for roles without stock.view
  const noData = (k.stock?.units ?? 0) === 0 && k.issues.dcs === 0 && k.purchases.count === 0;
  const span = d.period.monthSpan;
  const custLabel = customerCode ? ((d.customers || []).find((c: any) => c.code === customerCode)?.name || customerCode) : '';
  const siteLabel = siteId ? ((d.sitesList || []).find((s: any) => s.id === siteId)?.name || siteId) : '';
  const subtitleParts = [
    from === to ? monthLabel(from) : `${monthLabel(from)} to ${monthLabel(to)} (${span} month${span > 1 ? 's' : ''})`,
    om,
    custLabel,
    siteLabel,
    category,
  ].filter(Boolean);

  const sc = subtitleParts.join(' · ');
  // v4.2.0: every Actual bar takes the colour of its budget status; legend and tooltip use the same colours (chartKit)
  const actualShape = (props: any) => <Rectangle {...props} fill={BUDGET_COLORS[healthOf(props.payload?.actual || 0, props.payload?.budget || 0)]} />;
  const siteShape = (props: any) => <Rectangle {...props} fill={BUDGET_COLORS[healthOf(props.payload?.actual || 0, props.payload?.budget || 0, props.payload?.status)]} />;

  return (
    <>
      <PageHeader title="Dashboard" subtitle={subtitleParts.join(' · ')} />

      <Box mb="md" className="scope-bar dash-filter-bar no-print">
        <div className="dash-filter-row">
          <div className="dash-filter-group">
            <span className="dash-filter-label">Period</span>
            <div className="dash-pill-seg" role="group" aria-label="Period mode">
              {(['month', 'ytd', 'range'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  className={`dash-pill-seg-btn${mode === m ? ' is-active' : ''}`}
                  onClick={() => switchMode(m)}
                >
                  {m === 'month' ? 'Month' : m === 'ytd' ? 'YTD' : 'Range'}
                </button>
              ))}
            </div>
          </div>

          {mode === 'month' && (
            <div className="dash-filter-group">
              <span className="dash-filter-label">Month</span>
              <Select
                size="xs"
                className="dash-pill-select"
                data={monthOptions}
                value={from}
                onChange={(v) => v && setParam({ mode: 'month', from: v, to: v })}
                allowDeselect={false}
                w={165}
              />
            </div>
          )}

          {mode === 'ytd' && (
            <div className="dash-filter-group">
              <span className="dash-filter-label">Fiscal year</span>
              <Select
                size="xs"
                className="dash-pill-select"
                data={fyOptions}
                value={String(fyStart)}
                onChange={(v) => {
                  if (!v) return;
                  const fy = Number(v);
                  const curFy = currentFyStart(now);
                  setParam({ mode: 'ytd', fy: v, from: `${fy}-04`, to: fy === curFy ? now : `${fy + 1}-03` });
                }}
                allowDeselect={false}
                w={165}
              />
            </div>
          )}

          {mode === 'range' && (
            <>
              <div className="dash-filter-group">
                <span className="dash-filter-label">From</span>
                <MonthPickerInput
                  size="xs"
                  className="dash-pill-select"
                  value={`${from}-01`}
                  onChange={(v: any) => v && setParam({ mode: 'range', from: dayjs(v).format('YYYY-MM') })}
                  valueFormat="MMM YYYY"
                  w={125}
                  maxDate={dayjs(`${to}-01`).toDate()}
                />
              </div>
              <div className="dash-filter-group">
                <span className="dash-filter-label">To</span>
                <MonthPickerInput
                  size="xs"
                  className="dash-pill-select"
                  value={`${to}-01`}
                  onChange={(v: any) => v && setParam({ mode: 'range', to: dayjs(v).format('YYYY-MM') })}
                  valueFormat="MMM YYYY"
                  w={125}
                  minDate={dayjs(`${from}-01`).toDate()}
                />
              </div>
            </>
          )}

          {!role.isOM && (
            <div className="dash-filter-group">
              <span className="dash-filter-label">Operations manager</span>
              <Select
                size="xs"
                className="dash-pill-select"
                placeholder="All managers"
                data={omNames}
                value={om || null}
                onChange={(v) => setParam({ opManager: v, siteId: null })}
                searchable
                clearable
                w={195}
              />
            </div>
          )}

          <div className="dash-filter-group">
            <span className="dash-filter-label">Customer</span>
            <Select
              size="xs"
              className="dash-pill-select"
              placeholder="All customers"
              data={customerOptions}
              value={customerCode || null}
              onChange={(v) => setParam({ customerCode: v, siteId: null })}
              searchable
              clearable
              w={195}
            />
          </div>

          <div className="dash-filter-group">
            <span className="dash-filter-label">Site</span>
            <Select
              size="xs"
              className="dash-pill-select"
              placeholder="All sites"
              data={siteOptions}
              value={siteId || null}
              onChange={(v) => setParam({ siteId: v })}
              searchable
              clearable
              w={195}
            />
          </div>

          <div className="dash-filter-group">
            <span className="dash-filter-label">Category</span>
            <Select
              size="xs"
              className="dash-pill-select"
              placeholder="All categories"
              data={categoryOptions}
              value={category || null}
              onChange={(v) => setParam({ category: v })}
              searchable
              clearable
              w={165}
            />
          </div>

          {!role.scoped && (
            <div className="dash-filter-group" data-org-filters>
              <span className="dash-filter-label">Segment / BU / Region</span>
              <Group gap={6} wrap="wrap"><OrgFilters params={params} setParams={setParams} size="xs" w={150} /></Group>
            </div>
          )}

          <button
            type="button"
            className="dash-reset-btn"
            onClick={() => setParams(new URLSearchParams(), { replace: true })}
          >
            <IconRefresh size={13} />
            Reset all
          </button>
        </div>
      </Box>

      {noData && (
        <Card mb="lg" p="lg" style={{ borderColor: 'var(--mantine-color-indigo-3)', background: 'var(--mantine-color-indigo-light)' }}>
          <Group justify="space-between">
            <Box>
              <Text fw={600}>Get started</Text>
              <Text size="sm" c="dimmed">Enter opening stock with a stock count, load sample data, or import the Antigravity history from Settings.</Text>
            </Box>
            <Group gap="xs">
              <Button variant="default" onClick={() => nav('/settings')}>Settings</Button>
              {role.canStock && <Button onClick={() => nav('/stock/count')}>Enter opening stock</Button>}
            </Group>
          </Group>
        </Card>
      )}

      <SimpleGrid cols={{ base: 1, xs: 2, md: 4, xl: 5 }} spacing="sm">
        {k.inventoryBudget && (
          <KpiCard
            label="Inventory budget"
            value={
              k.inventoryBudget.utilisation === null
                ? 'No baseline'
                : k.inventoryBudget.targetStockUnit === 'months'
                  ? `${k.inventoryBudget.monthsCover ?? '–'} / ${k.inventoryBudget.targetMonths} mo`
                  : `${k.inventoryBudget.daysCover ?? '–'}d / ${k.inventoryBudget.targetStockDays}d`
            }
            hint={
              <Group gap={6} wrap="nowrap">
                <StatusBadge status={k.inventoryBudget.status} size="xs" />
                <span>{k.inventoryBudget.utilisation === null ? `${compactMoney(k.inventoryBudget.stockValue)} on hand` : `${pct(k.inventoryBudget.utilisation)} (${compactMoney(k.inventoryBudget.stockValue)} / ${compactMoney(k.inventoryBudget.cap)})`}</span>
              </Group>
            }
            icon={IconScale}
            color={IB_COLOR[k.inventoryBudget.status] || 'gray'}
            onClick={() => setIbOpen(true)}
            info={{ what: 'Is the stock on hand within the inventory budget? Compares stock value with a cap worked out from the target cover.', formula: 'stock value ÷ budget cap; cap = target cover × average monthly issue value (or the manual cap)', scope: 'Today (stock) and the issue history' }}
            drillHint="Click for the reasons and the excess SKUs"
            tooltip={
              <TipRows
                title={k.inventoryBudget.status}
                rows={[
                  ['Maintained target', k.inventoryBudget.targetStockUnit === 'months' ? `${k.inventoryBudget.targetMonths} months` : `${k.inventoryBudget.targetStockDays} days`],
                  ['On hand cover', k.inventoryBudget.daysCover === null ? '–' : `${k.inventoryBudget.daysCover} days (${k.inventoryBudget.monthsCover} mo)`],
                  ['Budget %', pct(k.inventoryBudget.utilisation)],
                  ['Stock value', money(k.inventoryBudget.stockValue)],
                  ['Budget cap', money(k.inventoryBudget.cap)],
                  ['Avg monthly issue', money(k.inventoryBudget.avgMonthlyIssue)],
                  ['Reasons flagged', k.inventoryBudget.flagged],
                ]}
              />
            }
          />
        )}
        {k.rol && (
          <KpiCard label="Items reached ROL" value={k.rol.count} hint={`${k.rol.stockouts} out . ${k.rol.low} low . ${compactMoney(k.rol.estCost)} to order`} icon={IconRefreshAlert} color="red" onClick={() => nav('/reorder')} drillHint="Click to open the reorder list"
            info={{ what: 'SKUs at or below their reorder level that are not yet on an open PO.', formula: 'available + on order ≤ reorder level', scope: 'Today, all sites' }}
            tooltip={<TipRows title="Reorder (no open PO yet)" rows={[['Out of stock', k.rol.stockouts], ['Low', k.rol.low], ['Already on an open PO', k.rol.covered], ['No default vendor', k.rol.noVendor], ['Estimated cost', money(k.rol.estCost)]]} />} />
        )}
        {k.approvals && (
          <KpiCard label="Approvals and requests" value={k.approvals.pendingApproval} hint={`awaiting approval . ${k.approvals.withStore} with store . ${k.approvals.rejected} rejected`} icon={IconChecklist} color="orange" onClick={() => setDrill({ kind: 'approvals' })}
            info={{ what: 'Requests waiting for an approver, and where the other open requests are.', formula: 'count of requests with status Pending OM Approval', scope: sc }}
            tooltip={<TipRows title="Requests" rows={[['Awaiting approval', k.approvals.pendingApproval], ['Oldest waiting since', k.approvals.oldestPending ? date(k.approvals.oldestPending) : '-'], ['With the stores', k.approvals.withStore], ['Approved in period', k.approvals.approved], ['Rejected in period', k.approvals.rejected]]} />} />
        )}
        {k.approvals && (
          <KpiCard label="Past SLA" value={k.approvals.slaBreaches ?? 0} hint="requests past their target time" icon={IconAlertTriangle} color={k.approvals.slaBreaches ? 'red' : 'teal'} onClick={() => nav('/requests?sla=breach&status=all')} drillHint="Click to list the overdue requests"
            info={{ what: 'Open requests that have stayed in their current stage longer than its SLA target (the target time per stage, Settings > SLA targets).', formula: 'now > stage start + stage target', scope: 'Today, open requests in scope' }}
            tooltip={<TipRows title="Request SLA (Settings > SLA)" rows={[['Past target', k.approvals.slaBreaches ?? 0], ['Open requests', k.approvals.list.length], ['Click', 'opens the overdue list']]} />} />
        )}
        {k.lifecycle && (
          <KpiCard label="Awaiting site acknowledgement" value={k.lifecycle.ackPending} hint={`${k.lifecycle.ackOverdue} overdue . ${k.lifecycle.returnsPending} returns pending`} icon={IconTruckDelivery} color={k.lifecycle.ackOverdue ? 'orange' : 'indigo'} onClick={() => nav('/deliveries?ack=pending')} drillHint="Click to list the DCs awaiting acknowledgement"
            info={{ what: 'Dispatched DCs the site has not yet confirmed as received.', formula: 'DCs Dispatched or Delivered without an acknowledgement (made in v4 or later)', scope: 'Today, in scope' }}
            tooltip={<TipRows title="Delivery life cycle" rows={[['Dispatched, not acknowledged', k.lifecycle.ackPending], ['Past the acknowledgement target', k.lifecycle.ackOverdue], ['Returns raised, not received', k.lifecycle.returnsPending]]} />} />
        )}
        {k.stock && (
        <KpiCard label="On-hand stock" value={compactMoney(k.stock.value)} hint={`${qty(k.stock.units)} pcs · ${k.stock.skus} SKUs`} icon={IconPackages} color="indigo" onClick={() => setDrill({ kind: 'stock' })} drillHint="Click for stock by category"
          info={{ what: 'Value of the stock in the stores today at item rates.', formula: 'Σ on hand × item rate', scope: 'Today, all stock (not filtered by period)' }}
          tooltip={<TipRows title="Stock value by category" rows={k.stock.byCategory.map((c: any) => [c.category, `${qty(c.units)} · ${compactMoney(c.value)}`])} />} />
        )}
        <KpiCard label="PO & receipts" value={compactMoney(k.purchases.orderedValue)} hint={`${k.purchases.count} POs · ${qty(k.purchases.receivedQty)} pcs received`} icon={IconShoppingCart} color="violet" onClick={() => setDrill({ kind: 'purchases' })} drillHint="Click for the POs and GRNs"
          info={{ what: 'Purchase orders raised in the period and what was received against them.', formula: 'Σ PO value (excl. cancelled); received = Σ GRN quantities', scope: sc }}
          tooltip={<TipRows title="Purchases in period" rows={[['Purchase orders', k.purchases.count], ['Ordered qty', qty(k.purchases.orderedQty)], ['Ordered value', money(k.purchases.orderedValue)], ['GRNs', k.purchases.grns], ['Received qty', qty(k.purchases.receivedQty)], ['Received value', money(k.purchases.receivedValue)], ['Open POs (all time)', k.purchases.open]]} />} />
        <KpiCard label="Issues / DCs" value={qty(k.issues.dcs)} hint={`${qty(k.issues.units)} pcs · ${compactMoney(k.issues.value)}`} icon={IconTruckDelivery} color="blue" onClick={() => setDrill({ kind: 'issues' })} drillHint="Click for the DCs"
          info={{ what: 'Delivery challans issued to sites in the period.', formula: 'count of DCs (excl. cancelled); pieces and value of their lines', scope: sc }}
          tooltip={<TipRows title="Issued by category" rows={k.issues.byCategory.length ? k.issues.byCategory.map((c: any) => [c.category, `${qty(c.units)} · ${compactMoney(c.amount)}`]) : [['No DCs in period', '']]} />} />
        <KpiCard label="Budget utilised" value={pct(k.budget.pct)} hint={`${compactMoney(k.budget.actual)} of ${compactMoney(k.budget.periodBudget)}`} icon={IconChartPie} color={HEALTH_COLOR[k.budget.status]} onClick={() => setDrill({ kind: 'budget' })} drillHint="Click for budget by contract"
          info={{ what: 'Share of the uniform budget spent in the period.', formula: 'actual DC value ÷ (monthly budget × months in period)', scope: sc }}
          tooltip={<TipRows title="Budget" rows={[['Monthly budget', money(k.budget.monthlyBudget)], [`Period budget (${span} mo)`, money(k.budget.periodBudget)], ['Actual', money(k.budget.actual)], ['Balance', money(k.budget.periodBudget - k.budget.actual)]]} />} />
        <KpiCard label="Over-budget sites" value={k.overBudget.count} hint={`${k.overBudget.near} near limit · ${k.overBudget.within} within`} icon={IconBuildingSkyscraper} color="red" onClick={() => setDrill({ kind: 'over' })} drillHint="Click for the sites over or near budget"
          info={{ what: 'Sites whose spend in the period is above their budget.', formula: 'site actual > site period budget (near = 85% or more)', scope: sc }}
          tooltip={<TipRows title="Top over budget" rows={k.overBudget.list.filter((s: any) => s.status === 'Over').slice(0, 6).map((s: any) => [s.name, s.pct === null ? 'no budget' : pct(s.pct)]).concat(k.overBudget.count ? [] : [['None over budget', '']])} />} />
        {role.canStock && k.alerts.low !== undefined ? (
        <KpiCard label="Alerts & returns" value={k.alerts.low + k.alerts.out + k.alerts.pendingRequests} hint={`${k.alerts.out} out · ${k.alerts.low} low · ${k.alerts.pendingRequests} requests · ${k.alerts.returns} returns`} icon={IconAlertTriangle} color="orange" onClick={() => setDrill({ kind: 'alerts' })} drillHint="Click for the lists"
          info={{ what: 'Things that need attention: stock alerts and open requests.', formula: 'low SKUs + out SKUs + open requests', scope: 'Stock today; requests and returns in the period' }}
          tooltip={<TipRows title="Needs attention" rows={[['Out of stock SKUs', k.alerts.out], ['Low stock SKUs', k.alerts.low], ['Open requests', k.alerts.pendingRequests], ['Returns in period', `${k.alerts.returns} (${qty(k.alerts.returnsQty)} pcs)`]]} />} />
        ) : (
        <KpiCard label="Requests & returns" value={k.alerts.pendingRequests} hint={`${k.alerts.pendingRequests} requests · ${k.alerts.returns} returns`} icon={IconAlertTriangle} color="orange" onClick={() => setDrill({ kind: 'alerts' })} drillHint="Click for the lists"
          info={{ what: 'Open requests and returns from sites.', formula: 'open requests; returns raised in the period', scope: sc }}
          tooltip={<TipRows title="Needs attention" rows={[['Open requests', k.alerts.pendingRequests], ['Returns in period', `${k.alerts.returns} (${qty(k.alerts.returnsQty)} pcs)`]]} />} />
        )}
        <KpiCard label="Logistics" value={compactMoney(k.logistics.porter)} hint={`${k.logistics.porterDcs} porter · ${k.logistics.courierDcs} courier DCs`} icon={IconTruck} color="cyan" onClick={() => setDrill({ kind: 'logistics' })} drillHint="Click for the DCs by delivery mode"
          info={{ what: 'Porter cost paid to get DCs to sites, and how DCs travelled.', formula: 'Σ porter cost on DCs; count of DCs by delivery mode', scope: sc }}
          tooltip={<TipRows title="By delivery mode" rows={k.logistics.byMode.length ? k.logistics.byMode.map((m: any) => [m.mode, `${m.dcs} DCs${m.porter ? ` · ${money(m.porter)}` : ''}`]) : [['No DCs in period', '']]} />} />
      </SimpleGrid>

      <Grid mt="lg" gutter="lg">
        <Grid.Col span={12}>
          <Card p="lg">
            <Group justify="space-between" mb="md" align="flex-start">
              <Box>
                <Title order={4}>Monthly spend vs budget</Title>
                <Text size="sm" c="dimmed">Every month in the period. Actual bars are coloured by budget status; the dashed line is the linear trend. Click a month for its DCs.</Text>
              </Box>
            </Group>
            <BudgetLegend id="months" extra={[{ label: 'Spend incl. logistics', color: 'var(--mantine-color-violet-6)', line: true }, { label: 'Trend', color: 'var(--mantine-color-gray-6)', line: true, dashed: true }]} />
            <Box className="chart-click" data-chart="months" mt="xs">
              <CompositeChart
                h={300}
                data={months}
                dataKey="label"
                withLegend={false}
                tooltipProps={{ content: ({ payload, label }: any) => { const p = payload?.[0]?.payload; return p ? <BudgetTip title={label} budget={p.budget || 0} actual={p.actual || 0} extra={[['Spend incl. logistics', money(p.spend), 'var(--mantine-color-violet-6)'], ['Trend', money(p.trend), 'var(--mantine-color-gray-6)']]} hint="Click for this month's DCs" /> : null; } }}
                gridAxis="y"
                tickLine="none"
                maxBarWidth={34}
                valueFormatter={(v) => money(v)}
                yAxisProps={{ tickFormatter: (v: number) => compactMoney(v), width: 72 }}
                series={[
                  { name: 'budget', label: 'Budget', color: 'gray.4', type: 'bar' },
                  { name: 'actual', label: 'Actual', color: 'teal.6', type: 'bar' },
                  { name: 'spend', label: 'Spend incl. logistics', color: 'violet.6', type: 'line' },
                  { name: 'trend', label: 'Trend', color: 'gray.6', type: 'line' },
                ]}
                barProps={(s) => (s.name === 'actual' ? { shape: actualShape, radius: 3 } : { radius: 3 })}
                lineProps={(s) => (s.name === 'trend' ? { strokeDasharray: '6 4', dot: false, strokeWidth: 2 } : { strokeWidth: 2 })}
                composedChartProps={{ onClick: (e: any) => { const m = months[e?.activeTooltipIndex] || months.find((x: any) => x.label === e?.activeLabel); if (m) setDrill({ kind: 'month', key: m.month }); } }}
              />
            </Box>
          </Card>
        </Grid.Col>

        <Grid.Col span={{ base: 12, lg: 7 }}>
          <Card p="lg" h="100%">
            <Group justify="space-between" mb="md" align="flex-start" wrap="wrap">
              <Box>
                <Title order={4}>Sites: budget vs actual</Title>
                <Text size="sm" c="dimmed">Top 15 sites. Click a site for its DCs.</Text>
              </Box>
              <Group gap="xs" wrap="nowrap">
                <Select size="xs" w={155} value={siteSort} onChange={(v) => {
                  const next = v || 'actual';
                  setSiteSort(next);
                  setSiteDir(next === 'name' ? 'asc' : 'desc');
                }} data={[
                  { value: 'actual', label: 'Spend' }, { value: 'pct', label: '% used' }, { value: 'over', label: 'Over budget variance' }, { value: 'budget', label: 'Budget' }, { value: 'name', label: 'Site name' },
                ]} />
                <Tooltip label={siteDir === 'asc' ? 'Ascending order (click to flip)' : 'Descending order (click to flip)'} withArrow>
                  <ActionIcon size="sm" variant="default" onClick={() => setSiteDir((d) => (d === 'asc' ? 'desc' : 'asc'))} aria-label="Toggle sort order">
                    {siteDir === 'asc' ? <IconSortAscending size={15} /> : <IconSortDescending size={15} />}
                  </ActionIcon>
                </Tooltip>
              </Group>
            </Group>
            <BudgetLegend id="sites" noBudget={sites.some((s: any) => !s.budget && s.actual > 0)} />
            {sites.length ? (
              <Box className="chart-click" data-chart="sites" mt="xs">
                <BarChart
                  withLegend={false}
                  tooltipProps={{ content: ({ payload }: any) => { const p = payload?.[0]?.payload; return p ? <BudgetTip title={p.name} budget={p.budget || 0} actual={p.actual || 0} status={p.budget ? p.status : undefined} hint="Click for this site's DCs" /> : null; } }}
                  h={Math.max(260, sites.length * 30)}
                  data={sites.map((s) => ({ ...s, label: s.name.length > 26 ? s.name.slice(0, 25) + '…' : s.name }))}
                  dataKey="label"
                  orientation="vertical"
                  yAxisProps={{ width: 170 }}
                  xAxisProps={{ tickFormatter: (v: number) => compactMoney(v) }}
                  gridAxis="x"
                  tickLine="none"
                  valueFormatter={(v) => money(v)}
                  series={[{ name: 'budget', label: 'Period budget', color: 'gray.4' }, { name: 'actual', label: 'Actual', color: 'teal.6' }]}
                  barProps={(s) => (s.name === 'actual' ? { shape: siteShape, radius: 2 } : { radius: 2 })}
                  barChartProps={{ onClick: (e: any) => { const s = sites[e?.activeTooltipIndex] || sites.find((x: any) => (x.name.length > 26 ? x.name.slice(0, 25) + '…' : x.name) === e?.activeLabel); if (s) setDrill({ kind: 'site', key: s.siteId }); } }}
                />
              </Box>
            ) : (
              <EmptyState title="No site budgets or spend in this period" />
            )}
          </Card>
        </Grid.Col>

        <Grid.Col span={{ base: 12, lg: 5 }}>
          <Card p="lg" h="100%">
            <Group justify="space-between" mb="md" align="flex-start">
              <Box>
                <Title order={4}>Spend by category vs budget</Title>
                <Text size="sm" c="dimmed">Budget split {d.charts.categorySplitSource === 'custom' ? 'set manually' : d.charts.categorySplitSource === 'procurement' ? 'by procurement value mix' : 'equally'}. Click a category to drill down.</Text>
              </Box>
              <Button size="xs" variant="light" onClick={() => setSplitOpen(true)}>Edit split</Button>
            </Group>
            <BudgetLegend id="category" />
            <CategoryChart rows={d.charts.categories} onPick={(c) => setDrill({ kind: 'category', key: c })} />
          </Card>
        </Grid.Col>

        <Grid.Col span={{ base: 12, lg: 7 }}>
          <Card p={0} h="100%">
            <Group justify="space-between" p="lg" pb="sm">
              <Box>
                <Title order={4}>Recent issues</Title>
                <Text size="sm" c="dimmed">Latest DCs in the period, newest first</Text>
              </Box>
              <Button variant="subtle" size="xs" rightSection={<IconArrowRight size={14} />} onClick={() => nav(`/deliveries?${scopeQs()}`)}>View all</Button>
            </Group>
            <Box px="md" pb="md">
              {d.recentIssues.length ? <DcListTable rows={d.recentIssues} /> : <EmptyState title="No DCs in this period" />}
            </Box>
          </Card>
        </Grid.Col>

        {d.stockByCategory && k.stock && (
        <Grid.Col span={{ base: 12, lg: 5 }}>
          <Card p="lg" h="100%">
            <Title order={4}>Stock by category</Title>
            <Text size="sm" c="dimmed" mb="md">Value on hand today. Click a slice or a row to open that category's stock.</Text>
            {k.stock.value > 0 ? (
              <>
                <Group justify="center" className="chart-click" data-chart="stock-donut">
                  <DonutChart
                    size={190}
                    thickness={30}
                    h={250}
                    withLabels
                    withLabelsLine
                    labelsType="percent"
                    chartLabel={compactMoney(k.stock.value)}
                    withTooltip
                    tooltipDataSource="segment"
                    tooltipProps={{ content: ({ payload }: any) => { const p = payload?.[0]?.payload; if (!p) return null; const c = d.stockByCategory.find((x: any) => x.category === p.name); return (<Box className="chart-tip"><Group gap={6} mb={4} wrap="nowrap"><span className="chart-legend-swatch" style={{ background: cssColor(p.color) }} /><Text size="xs" fw={700}>{p.name}</Text></Group><TipRows rows={[['Value', money(p.value)], ['Share', pct((p.value / k.stock.value) * 100, 1)], ['Pieces', qty(c?.units)], ['SKUs', c?.skus ?? 0], ['Low / out', `${c?.low ?? 0} / ${c?.out ?? 0}`]]} /><Text size="xs" c="dimmed" mt={4}>Click to open this category</Text></Box>); } }}
                    valueFormatter={(v) => money(v)}
                    pieProps={{ onClick: (s: any) => s?.name && nav(`/stock?category=${encodeURIComponent(s.name)}`), isAnimationActive: false }}
                    data={d.stockByCategory.filter((c: any) => c.value > 0).map((c: any) => ({ name: c.category, value: c.value, color: CAT_COLORS[d.stockByCategory.indexOf(c) % CAT_COLORS.length] }))}
                  />
                </Group>
                <Stack gap={6} mt="md" data-chart-legend="stock-donut">
                  {d.stockByCategory.map((c: any, i: number) => (
                    <Tooltip key={c.category} label={`${qty(c.units)} pcs · ${c.skus} SKUs · ${c.low} low · ${c.out} out`} withArrow position="left" openDelay={200}>
                      <Group justify="space-between" gap="xs" className="row-click" onClick={() => nav(`/stock?category=${encodeURIComponent(c.category)}`)} wrap="nowrap">
                        <Group gap={8} wrap="nowrap">
                          <Box w={10} h={10} style={{ borderRadius: 3, background: cssColor(CAT_COLORS[i % CAT_COLORS.length]), flexShrink: 0 }} />
                          <Text size="sm">{c.category}</Text>
                        </Group>
                        <Group gap={10} wrap="nowrap">
                          <Text size="sm" fw={500} className="num">{compactMoney(c.value)}</Text>
                          <Text size="xs" c="dimmed" className="num" w={44} ta="right">{pct((c.value / k.stock.value) * 100, 1)}</Text>
                        </Group>
                      </Group>
                    </Tooltip>
                  ))}
                </Stack>
              </>
            ) : (
              <EmptyState title="No stock yet" />
            )}
          </Card>
        </Grid.Col>
        )}

        {d.lowStock && (
        <Grid.Col span={12}>
          <Card p={0}>
            <Group justify="space-between" p="lg" pb="sm">
              <Box>
                <Title order={4}>Reorder alerts</Title>
                <Text size="sm" c="dimmed">Items at or below their reorder level</Text>
              </Box>
              <Button variant="subtle" size="xs" rightSection={<IconArrowRight size={14} />} onClick={() => nav('/stock?status=reorder')}>View all</Button>
            </Group>
            <Box px="md" pb="md">
              {d.lowStock.length ? <LowStockTable rows={d.lowStock} /> : <EmptyState title="All good" message="No items need reordering." />}
            </Box>
          </Card>
        </Grid.Col>
        )}
      </Grid>

      <DrillModal drill={drill} onClose={() => setDrill(null)} d={d} nav={nav} scopeQs={scopeQs} from={from} to={to} om={om} customerCode={customerCode} siteId={siteId} org={org} />
      <InventoryBudgetModal opened={ibOpen} onClose={() => setIbOpen(false)} onSaved={reload} />
      <SplitModal opened={splitOpen} onClose={() => setSplitOpen(false)} categories={d.charts.categories} onSaved={() => { setSplitOpen(false); reload(); }} />
    </>
  );
}

function LowStockTable({ rows }: { rows: any[] }) {
  const nav = useNavigate();
  return (
    <DataTable
      bare
      data={rows}
      pageSize={10}
      minWidth={520}
      onRowClick={() => nav('/stock?status=reorder')}
      columns={[
        { key: 'name', label: 'Item', sortValue: (s) => itemName(s), render: (s) => <Text size="sm" fw={500}>{itemName(s)}</Text> },
        { key: 'size', label: 'Size' },
        { key: 'category', label: 'Category' },
        { key: 'available', label: 'Available', align: 'right', render: (s) => qty(s.available) },
        { key: 'reorderLevel', label: 'Reorder at', align: 'right' },
        { key: 'onOrder', label: 'On order', align: 'right' },
        { key: 'status', label: 'Status', render: (s) => <StatusBadge status={s.status} /> },
      ]}
    />
  );
}

function DrillModal({ drill, onClose, d, nav, scopeQs, from, to, om, customerCode, siteId, org = '' }: { org?: string; drill: { kind: DrillKind; key?: string } | null; onClose: () => void; d: any; nav: (p: string) => void; scopeQs: (e?: Record<string, string>) => string; from: string; to: string; om: string; customerCode: string; siteId: string }) {
  const k = d.kpis;
  let title = '';
  let body: ReactNode = null;
  let action: { label: string; to: string } | null = null;
  const go = (p: string) => { onClose(); nav(p); };
  const budgetQs = (extra: Record<string, string> = {}) => new URLSearchParams({
    from,
    to,
    ...(om ? { opManager: om } : {}),
    ...(customerCode ? { customerCode } : {}),
    ...(siteId ? { siteId } : {}),
    ...Object.fromEntries(new URLSearchParams(org)),
    ...extra,
  }).toString();

  switch (drill?.kind) {
    case 'stock':
      title = 'On-hand stock by category';
      body = (
        <DataTable<any> bare data={k.stock.byCategory} rowKey="category" minWidth={480} onRowClick={(r) => go(`/stock?category=${encodeURIComponent(r.category)}`)} defaultSort={{ key: 'value', dir: 'desc' }}
          columns={[
            { key: 'category', label: 'Category', render: (r) => <Text size="sm" fw={600}>{r.category}</Text> },
            { key: 'skus', label: 'SKUs', align: 'right' },
            { key: 'units', label: 'Pieces', align: 'right', render: (r) => qty(r.units) },
            { key: 'value', label: 'Value', align: 'right', render: (r) => money(r.value) },
            { key: 'low', label: 'Low', align: 'right', render: (r) => (r.low ? <Badge color="orange" variant="light">{r.low}</Badge> : 0) },
            { key: 'out', label: 'Out', align: 'right', render: (r) => (r.out ? <Badge color="red" variant="light">{r.out}</Badge> : 0) },
          ]} />
      );
      action = { label: 'Open stock', to: '/stock' };
      break;
    case 'purchases':
      title = 'Purchase orders and goods receipts in period';
      body = (
        <Tabs defaultValue="po">
          <Tabs.List mb="sm"><Tabs.Tab value="po">Purchase orders ({k.purchases.list.length})</Tabs.Tab><Tabs.Tab value="grn">GRNs ({k.purchases.grnList.length})</Tabs.Tab></Tabs.List>
          <Tabs.Panel value="po">
            <DataTable<any> bare data={k.purchases.list} pageSize={10} minWidth={620} onRowClick={(r) => go(`/movement/${r.id}`)} defaultSort={{ key: 'date', dir: 'desc' }}
              columns={[
                { key: 'docNo', label: 'PO no', render: (r) => <Text size="sm" ff="monospace" fw={600}>{r.docNo}</Text> },
                { key: 'date', label: 'Date', render: (r) => date(r.date) },
                { key: 'vendorName', label: 'Vendor' },
                { key: 'totalQty', label: 'Ordered', align: 'right', render: (r) => qty(r.totalQty) },
                { key: 'receivedQty', label: 'Received', align: 'right', render: (r) => qty(r.receivedQty) },
                { key: 'totalAmount', label: 'Value', align: 'right', render: (r) => money(r.totalAmount) },
                { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
              ]} />
          </Tabs.Panel>
          <Tabs.Panel value="grn">
            <DataTable<any> bare data={k.purchases.grnList} rowKey="grnNo" pageSize={10} minWidth={560} onRowClick={(r) => go(`/movement/${r.movementId}`)} defaultSort={{ key: 'date', dir: 'desc' }}
              columns={[
                { key: 'grnNo', label: 'GRN no', render: (r) => <Text size="sm" ff="monospace" fw={600}>{r.grnNo}</Text> },
                { key: 'date', label: 'Date', render: (r) => date(r.date) },
                { key: 'poNo', label: 'PO no', render: (r) => <Text size="sm" ff="monospace">{r.poNo}</Text> },
                { key: 'vendorName', label: 'Vendor' },
                { key: 'qty', label: 'Qty', align: 'right', render: (r) => qty(r.qty) },
                { key: 'amount', label: 'Value', align: 'right', render: (r) => money(r.amount) },
              ]} />
          </Tabs.Panel>
        </Tabs>
      );
      action = { label: 'Open purchase orders', to: `/purchases?from=${from}-01&to=${monthEndDate(to)}` };
      break;
    case 'issues':
      title = `Delivery challans in period (${k.issues.dcs})`;
      body = <DcListTable rows={k.issues.list} />;
      action = { label: 'Open deliveries', to: `/deliveries?${scopeQs()}` };
      break;
    case 'month': {
      const m = d.charts.months.find((x: any) => x.month === drill.key);
      title = `${monthLabel(drill.key!)}: ${m ? `${money(m.actual)} actual vs ${money(m.budget)} budget` : ''}`;
      body = <DcListTable rows={k.issues.list.filter((r: DcRow) => r.date.startsWith(drill.key!))} />;
      action = { label: 'Open deliveries for this month', to: `/deliveries?${scopeQs({ from: `${drill.key}-01`, to: monthEndDate(drill.key!) })}` };
      break;
    }
    case 'site': {
      const s = d.charts.sites.find((x: any) => x.siteId === drill.key);
      title = `${s?.name}: ${money(s?.actual)} of ${money(s?.budget)}`;
      body = <DcListTable rows={k.issues.list.filter((r: DcRow) => r.siteId === drill.key)} />;
      action = { label: 'Open deliveries for this site', to: `/deliveries?${scopeQs({ party: drill.key! })}` };
      break;
    }
    case 'category': {
      const c = d.charts.categories.find((x: any) => x.category === drill.key);
      title = `${drill.key}: ${money(c?.actual)} actual vs ${money(c?.budget)} budget`;
      body = <DcListTable rows={k.issues.list.filter((r: any) => (r.categories || []).includes(drill.key))} />;
      action = { label: `Open issue register (${drill.key})`, to: `/register?kind=Issue&category=${encodeURIComponent(drill.key!)}&from=${from}-01&to=${monthEndDate(to)}` };
      break;
    }
    case 'budget':
      title = 'Budget utilisation by contract';
      body = (
        <DataTable<any> bare data={k.budget.contracts} rowKey="key" pageSize={10} minWidth={720} defaultSort={{ key: 'actual', dir: 'desc' }} searchKeys={['label', 'siteName', 'opManager']}
          onRowClick={(r) => go(`/budgets?${budgetQs({ groupBy: 'contract' })}`)}
          columns={[
            { key: 'label', label: 'Contract', render: (r) => <div><Text size="sm" fw={600} truncate maw={240}>{r.label}</Text><Text size="xs" c="dimmed" truncate maw={240}>{r.siteName}</Text></div> },
            { key: 'periodBudget', label: 'Period budget', align: 'right', render: (r) => money(r.periodBudget) },
            { key: 'actual', label: 'Actual', align: 'right', render: (r) => money(r.actual) },
            { key: 'pct', label: '% used', align: 'right', sortValue: (r) => r.pct ?? 1e9, render: (r) => <PctBar value={r.pct} status={r.status} /> },
            { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
          ]} />
      );
      action = { label: 'Open budgets & billing', to: `/budgets?${budgetQs({ groupBy: 'contract' })}` };
      break;
    case 'over':
      title = 'Sites over or near budget';
      body = (
        <DataTable<any> bare data={k.overBudget.list} rowKey="siteId" pageSize={10} minWidth={680} defaultSort={{ key: 'pct', dir: 'desc' }}
          onRowClick={(r) => go(`/deliveries?${scopeQs({ party: r.siteId })}`)}
          columns={[
            { key: 'name', label: 'Site', render: (r) => <Text size="sm" fw={600} truncate maw={240}>{r.name}</Text> },
            { key: 'opManager', label: 'OP manager', render: (r) => <Text size="sm" truncate maw={160}>{r.opManager}</Text> },
            { key: 'dcs', label: 'DCs', align: 'right' },
            { key: 'periodBudget', label: 'Period budget', align: 'right', render: (r) => money(r.periodBudget) },
            { key: 'actual', label: 'Actual', align: 'right', render: (r) => money(r.actual) },
            { key: 'pct', label: '% used', align: 'right', sortValue: (r) => r.pct ?? 1e9, render: (r) => <PctBar value={r.pct} status={r.status} /> },
          ]} />
      );
      action = { label: 'Open budgets (over budget)', to: `/budgets?${budgetQs({ groupBy: 'site', health: 'Over' })}` };
      break;
    case 'alerts':
      title = 'Alerts & returns';
      body = (
        <Tabs defaultValue={k.alerts.lowList ? 'low' : 'req'}>
          <Tabs.List mb="sm">
            {k.alerts.lowList && <Tabs.Tab value="low">Low / out ({k.alerts.low + k.alerts.out})</Tabs.Tab>}
            <Tabs.Tab value="req">Open requests ({k.alerts.pendingRequests})</Tabs.Tab>
            <Tabs.Tab value="ret">Returns ({k.alerts.returns})</Tabs.Tab>
          </Tabs.List>
          {k.alerts.lowList && <Tabs.Panel value="low"><LowStockTable rows={k.alerts.lowList} /></Tabs.Panel>}
          <Tabs.Panel value="req">
            <DataTable<any> bare data={k.alerts.requestList} pageSize={10} minWidth={600} onRowClick={(r) => go(`/requests/${r.id}`)} defaultSort={{ key: 'date', dir: 'desc' }}
              columns={[
                { key: 'docNo', label: 'Request', render: (r) => <Text size="sm" ff="monospace" fw={600}>{r.docNo}</Text> },
                { key: 'date', label: 'Date', render: (r) => date(r.date) },
                { key: 'siteName', label: 'Site', render: (r) => <Text size="sm" truncate maw={220}>{r.siteName}</Text> },
                { key: 'requestedQty', label: 'Requested', align: 'right' },
                { key: 'remainingQty', label: 'Pending', align: 'right' },
                { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
              ]} />
          </Tabs.Panel>
          <Tabs.Panel value="ret">
            <DataTable<any> bare data={k.alerts.returnList} pageSize={10} minWidth={560} onRowClick={(r) => go(`/movement/${r.id}`)} defaultSort={{ key: 'date', dir: 'desc' }}
              columns={[
                { key: 'docNo', label: 'Return', render: (r) => <Text size="sm" ff="monospace" fw={600}>{r.docNo}</Text> },
                { key: 'date', label: 'Date', render: (r) => date(r.date) },
                { key: 'siteName', label: 'Site', render: (r) => <Text size="sm" truncate maw={220}>{r.siteName}</Text> },
                { key: 'qty', label: 'Qty', align: 'right' },
                { key: 'condition', label: 'Condition', render: (r) => <StatusBadge status={r.condition} /> },
              ]} />
          </Tabs.Panel>
        </Tabs>
      );
      action = { label: 'Open stock (needs reorder)', to: '/stock?status=reorder' };
      break;
    case 'approvals':
      title = 'Open requests';
      body = (
        <DataTable<any> bare data={k.approvals.list} pageSize={10} minWidth={640} onRowClick={(r) => go(`/requests/${r.id}`)} defaultSort={{ key: 'date', dir: 'asc' }}
          columns={[
            { key: 'docNo', label: 'Request', render: (r) => <Text size="sm" ff="monospace" fw={600}>{r.docNo}</Text> },
            { key: 'date', label: 'Date', render: (r) => date(r.date) },
            { key: 'siteName', label: 'Site', render: (r) => <Text size="sm" truncate maw={200}>{r.siteName}</Text> },
            { key: 'opManager', label: 'OP manager', render: (r) => <Text size="sm" truncate maw={140}>{r.opManager}</Text> },
            { key: 'remainingQty', label: 'Pending', align: 'right' },
            { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} label={REQUEST_LABELS[r.status]} /> },
          ]} />
      );
      action = k.approvals.pendingApproval ? { label: 'Open approvals', to: '/approvals' } : { label: 'Open requests', to: '/requests' };
      break;
    case 'logistics':
      title = `Logistics: ${money(k.logistics.porter)} porter`;
      body = (
        <Stack>
          <Table withTableBorder>
            <Table.Thead><Table.Tr><Table.Th>Mode</Table.Th><Table.Th ta="right">DCs</Table.Th><Table.Th ta="right">Porter cost</Table.Th></Table.Tr></Table.Thead>
            <Table.Tbody>
              {k.logistics.byMode.map((m: any) => <Table.Tr key={m.mode}><Table.Td>{m.mode}</Table.Td><Table.Td ta="right">{m.dcs}</Table.Td><Table.Td ta="right">{money(m.porter)}</Table.Td></Table.Tr>)}
            </Table.Tbody>
          </Table>
          <DcListTable rows={k.logistics.list} />
        </Stack>
      );
      action = { label: 'Open deliveries', to: `/deliveries?${scopeQs()}` };
      break;
    default:
  }

  return (
    <Modal opened={!!drill} onClose={onClose} size="xl" title={<Text fw={700}>{title}</Text>}>
      {body}
      {action && (
        <Group justify="flex-end" mt="md">
          <Button variant="light" rightSection={<IconExternalLink size={15} />} onClick={() => go(action!.to)}>{action.label}</Button>
        </Group>
      )}
    </Modal>
  );
}

function SplitModal({ opened, onClose, categories, onSaved }: { opened: boolean; onClose: () => void; categories: any[]; onSaved: () => void }) {
  const [v, setV] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const values: Record<string, number> = { ...Object.fromEntries(categories.map((c) => [c.category, Number(c.pct) || 0])), ...v };
  const total = Object.values(values).reduce((a, b) => a + (Number(b) || 0), 0);
  const save = async (split: Record<string, number> | null) => {
    setBusy(true);
    try {
      await api('/settings', { method: 'PUT', body: { categorySplit: split } });
      notifyOk(split ? 'Category split saved' : 'Using procurement value mix');
      setV({});
      onSaved();
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal opened={opened} onClose={onClose} title={<Text fw={700}>Category budget split</Text>}>
      <Text size="sm" c="dimmed" mb="md">Share of the total budget assigned to each category. Must add up to 100%.</Text>
      <Stack gap="xs">
        {categories.map((c) => (
          <Group key={c.category} justify="space-between">
            <Text size="sm">{c.category}</Text>
            <NumberInput size="xs" w={110} suffix="%" min={0} max={100} decimalScale={1} value={values[c.category]} onChange={(x) => setV((s) => ({ ...s, [c.category]: Number(x) || 0 }))} />
          </Group>
        ))}
      </Stack>
      <Group justify="space-between" mt="md">
        <Text size="sm" fw={600} c={Math.abs(total - 100) > 0.5 ? 'red' : 'teal'}>Total {total.toFixed(1)}%</Text>
        <Group gap="xs">
          <Button variant="subtle" size="xs" onClick={() => save(null)} loading={busy}>Use procurement mix</Button>
          <Button size="xs" onClick={() => save(values)} loading={busy} disabled={Math.abs(total - 100) > 0.5}>Save</Button>
        </Group>
      </Group>
    </Modal>
  );
}

function InventoryBudgetModal({ opened, onClose, onSaved }: { opened: boolean; onClose: () => void; onSaved: () => void }) {
  const { data: ib, reload } = useApi<any>(opened ? '/inventory-budget' : null, [opened]);
  const role = useRole();
  const [edit, setEdit] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const numTarget = Number(edit.targetValue);
    if (!Number.isFinite(numTarget) || numTarget <= 0) {
      return notifyError({ message: `Enter a positive target cover (${edit.targetStockUnit === 'days' ? 'days' : 'months'}).` });
    }
    setBusy(true);
    try {
      const payload = edit.targetStockUnit === 'days'
        ? { targetStockUnit: 'days', targetStockDays: Math.round(numTarget), manualCap: edit.manualCap, note: edit.note }
        : { targetStockUnit: 'months', targetMonths: numTarget, manualCap: edit.manualCap, note: edit.note };
      await api('/settings', { method: 'PUT', body: { inventoryBudget: payload } });
      notifyOk('Inventory budget saved');
      setEdit(null);
      reload();
      onSaved();
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal opened={opened} onClose={onClose} size="xl" title={<Group gap="xs"><Text fw={700}>Inventory budget{ib && ib.utilisation !== null ? `: ${pct(ib.utilisation)}` : ''}</Text>{ib && <StatusBadge status={ib.status} />}</Group>}>
      {!ib ? <Skeleton h={300} /> : (
        <Stack>
          <SimpleGrid cols={{ base: 2, sm: 4 }}>
            {[
              ['Stock value', money(ib.stockValue)],
              ['Budget cap', money(ib.cap)],
              ['Cover (on hand / maintained)', ib.targetStockUnit === 'months' ? `${ib.monthsCover === null ? '–' : ib.monthsCover} / ${ib.targetMonths} mo` : `${ib.daysCover === null ? '–' : ib.daysCover}d / ${ib.targetStockDays}d`],
              ['Avg issue / month', money(ib.avgMonthlyIssue)],
            ].map(([l, v]) => (
              <Card key={l} p="sm"><Text size="xs" c="dimmed" tt="uppercase" fw={600}>{l}</Text><Text fw={700} className="num">{v}</Text></Card>
            ))}
          </SimpleGrid>
          <Text size="xs" c="dimmed">Cap: {ib.capSource}. Burn baseline: {ib.basis}. Within Budget up to 100%, Out of Budget above 100%.{ib.note ? ` Note: ${ib.note}` : ''}</Text>
          {role.isAdmin && (edit ? (
            <Group align="flex-end" gap="sm" wrap="wrap">
              <div>
                <Text size="xs" fw={500} mb={4}>Cover unit</Text>
                <SegmentedControl size="xs" value={edit.targetStockUnit} onChange={(u) => {
                  const cur = Number(edit.targetValue) || (u === 'days' ? 60 : 2);
                  const next = u === edit.targetStockUnit ? cur : u === 'days' ? Math.max(1, Math.round(cur * 30)) : +(cur / 30).toFixed(1);
                  setEdit({ ...edit, targetStockUnit: u, targetValue: next });
                }} data={[{ value: 'days', label: 'Days' }, { value: 'months', label: 'Months' }]} />
              </div>
              <NumberInput size="xs" label={edit.targetStockUnit === 'days' ? 'Target cover (days)' : 'Target cover (months)'} min={edit.targetStockUnit === 'days' ? 1 : 0.5} max={edit.targetStockUnit === 'days' ? 730 : 24} step={edit.targetStockUnit === 'days' ? 5 : 0.5} decimalScale={edit.targetStockUnit === 'days' ? 0 : 1} value={edit.targetValue} onChange={(v) => setEdit({ ...edit, targetValue: v })} w={150} />
              <NumberInput size="xs" label="Manual cap (empty = formula)" prefix="₹" min={0} thousandSeparator="," value={edit.manualCap ?? ''} onChange={(v) => setEdit({ ...edit, manualCap: v === '' ? null : Number(v) })} w={190} />
              <TextInput size="xs" label="Note" value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.currentTarget.value })} style={{ flex: 1, minWidth: 160 }} />
              <Button size="xs" onClick={save} loading={busy}>Save</Button>
              <Button size="xs" variant="default" onClick={() => setEdit(null)}>Cancel</Button>
            </Group>
          ) : <Group><Button size="xs" variant="light" onClick={() => setEdit({ targetStockUnit: ib.targetStockUnit || 'days', targetValue: ib.targetStockUnit === 'months' ? ib.targetMonths : ib.targetStockDays, manualCap: ib.manualCap, note: ib.note })}>Edit target, unit, cap and note</Button></Group>)}
          <Title order={6}>Why the stock value is where it is</Title>
          <Stack gap={6}>
            {ib.reasons.map((r: any) => (
              <Card key={r.key} p="sm" style={r.flag ? { borderColor: 'var(--mantine-color-orange-4)' } : undefined}>
                <Group justify="space-between" wrap="nowrap" gap="sm">
                  <div>
                    <Group gap={6}>{r.flag && <Badge size="xs" color="orange" variant="light">Check</Badge>}<Text size="sm" fw={600}>{r.title}</Text></Group>
                    <Text size="xs" c="dimmed">{r.detail}</Text>
                  </div>
                  <Text size="sm" fw={700} className="num" style={{ flexShrink: 0 }}>{r.key === 'burn' ? (r.pct === null ? '-' : `${r.pct >= 0 ? '+' : ''}${r.pct.toFixed(0)}%`) : money(r.value)}</Text>
                </Group>
              </Card>
            ))}
          </Stack>
          <Tabs defaultValue="cat">
            <Tabs.List mb="sm"><Tabs.Tab value="cat">By category</Tabs.Tab><Tabs.Tab value="sku">Top excess SKUs ({ib.topExcess.length})</Tabs.Tab></Tabs.List>
            <Tabs.Panel value="cat">
              <DataTable<any> bare data={ib.categories} rowKey="category" minWidth={600} defaultSort={{ key: 'stockValue', dir: 'desc' }}
                columns={[
                  { key: 'category', label: 'Category', render: (r) => <Text size="sm" fw={600}>{r.category}</Text> },
                  { key: 'stockValue', label: 'Stock value', align: 'right', render: (r) => money(r.stockValue) },
                  { key: 'share', label: 'Share', align: 'right', render: (r) => pct(r.share) },
                  { key: 'avgMonthlyIssue', label: 'Avg issue / month', align: 'right', render: (r) => money(r.avgMonthlyIssue) },
                  { key: 'daysCover', label: 'Days cover', align: 'right', render: (r) => (r.daysCover === null ? '-' : `${r.daysCover}d`) },
                  { key: 'monthsCover', label: 'Months', align: 'right', render: (r) => (r.monthsCover === null ? '-' : r.monthsCover) },
                  { key: 'excessValue', label: 'Above target', align: 'right', render: (r) => money(r.excessValue) },
                ]} />
            </Tabs.Panel>
            <Tabs.Panel value="sku">
              <DataTable<any> bare data={ib.topExcess} rowKey="itemId" minWidth={560} defaultSort={{ key: 'excessValue', dir: 'desc' }}
                columns={[
                  { key: 'name', label: 'Item', render: (r) => <Text size="sm">{itemName(r)} <SizeChip size={r.size} /></Text> },
                  { key: 'onHand', label: 'On hand', align: 'right' },
                  { key: 'avgMonthlyQty', label: 'Avg issue / month', align: 'right' },
                  { key: 'excessQty', label: 'Excess qty', align: 'right' },
                  { key: 'excessValue', label: 'Excess value', align: 'right', render: (r) => money(r.excessValue) },
                ]} />
            </Tabs.Panel>
          </Tabs>
        </Stack>
      )}
    </Modal>
  );
}
