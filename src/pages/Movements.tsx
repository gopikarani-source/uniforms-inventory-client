import { useMemo } from 'react';
import { Badge, Button, Group, Progress, SegmentedControl, Select, SimpleGrid, Text, Tooltip } from '@mantine/core';
import { DatePickerInput } from '@mantine/dates';
import { IconAlarm, IconAlertTriangle, IconCash, IconDownload, IconFileText, IconHourglass, IconPlus } from '@tabler/icons-react';
import { useNavigate } from 'react-router-dom';
import dayjs from 'dayjs';
import { download } from '../api';
import { useApi, useMasters, usePersistedParams, useRole } from '../data';
import { ActiveFilters, ORG_CHIPS, OrgFilters, QuickChips, orgQuery } from '../components/Filters';
import { compactMoney, date, money, qty } from '../format';
import type { Movement, MovementType } from '../types';
import { DataTable, EmptyState, KpiCard, PageHeader, SlaBadge, StatusBadge, type Column } from '../components/ui';

export const META: Record<MovementType, { title: string; plural: string; subtitle: string; statuses: string[] }> = {
  Delivery: { title: 'Delivery', plural: 'Deliveries', subtitle: 'Delivery challans (DCs): created, dispatched, delivered and acknowledged by the site', statuses: ['Pending', 'Dispatched', 'Delivered', 'Cancelled'] },
  Return: { title: 'Return', plural: 'Returns', subtitle: 'Uniforms returned from sites: raised by the site (Pending), received into stock by the stores', statuses: ['Pending', 'Received', 'Cancelled'] },
  Purchase: { title: 'Purchase', plural: 'Purchase orders', subtitle: 'Orders to vendors and goods receipts (GRN)', statuses: ['Draft', 'Ordered', 'Partial', 'Received', 'Cancelled'] },
  Adjustment: { title: 'Adjustment', plural: 'Adjustments', subtitle: 'Opening stock, physical count corrections and write-offs', statuses: ['Posted', 'Cancelled'] },
};

export default function Movements({ type }: { type: MovementType }) {
  const meta = META[type];
  const nav = useNavigate();
  const [params, setParams] = usePersistedParams(`movements-${type}`);
  const { sites, vendors, omNames, customerByCode } = useMasters();
  const role = useRole();
  const canCreate = type === 'Purchase' ? role.canPurchase : type === 'Delivery' ? role.canIssue : type === 'Return' ? role.can('returns.create', 'returns.receive') : role.can('adjustments.create');
  const canExport = type === 'Delivery' ? role.can('deliveries.export') : type === 'Purchase' ? role.can('purchases.view') : type === 'Return' ? role.can('returns.view') : role.can('adjustments.view');
  const ack = params.get('ack') || '';
  const status = params.get('status') || '';
  const party = params.get('party') || '';
  const from = params.get('from') || '';
  const to = params.get('to') || '';
  const om = params.get('opManager') || '';
  const contractCode = params.get('contract') || '';
  const customerCode = params.get('customer') || '';

  const qs = new URLSearchParams({ type });
  if (status) qs.set('status', status);
  if (party) qs.set(type === 'Purchase' ? 'vendorId' : 'siteId', party);
  if (from) qs.set('from', from);
  if (to) qs.set('to', to);
  if (om) qs.set('opManager', om);
  if (contractCode) qs.set('contractCode', contractCode);
  if (customerCode) qs.set('customerCode', customerCode);
  if (ack) qs.set('ack', ack);
  // v4.3.0: Segment / BU / Region (server side, by the site of the document)
  const org = type === 'Purchase' || type === 'Adjustment' ? '' : orgQuery(params);
  for (const [k, v] of new URLSearchParams(org)) qs.set(k, v);
  const { data, loading } = useApi<Movement[]>(`/movements?${qs}`);
  // v4.2.0: the KPI cards count the same filters except status and acknowledgement, so a card's number does not change
  // when you click it to filter the list.
  const baseQs = new URLSearchParams(qs);
  baseQs.delete('status');
  baseQs.delete('ack');
  const base = useApi<Movement[]>(`/movements?${baseQs}`);

  const setParam = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    setParams(p, { replace: true });
  };

  const partyOptions = useMemo(
    () => (type === 'Purchase' ? vendors : sites.filter((s) => s.active !== false || s.id === party)).map((s) => ({ value: s.id, label: s.name })),
    [type, sites, vendors, party],
  );

  const columns: Column<Movement>[] = [
    { key: 'docNo', label: type === 'Delivery' ? 'DC no' : type === 'Purchase' ? 'PO no' : 'Doc no', render: (m) => <Text size="sm" fw={600} ff="monospace">{m.docNo}</Text> },
    { key: 'date', label: 'Date', render: (m) => date(m.date) },
  ];
  if (type === 'Purchase') {
    columns.push({ key: 'vendorName', label: 'Vendor', render: (m) => <Text size="sm" fw={500}>{m.vendorName}</Text> });
    columns.push({ key: 'expectedDate', label: 'Expected', render: (m) => <Text size="sm" c={m.expectedDate && m.expectedDate < dayjs().format('YYYY-MM-DD') && ['Ordered', 'Partial'].includes(m.status) ? 'red' : undefined}>{date(m.expectedDate) || '–'}</Text> });
    columns.push({
      key: 'receivedQty', label: 'Received', align: 'right', sortValue: (m) => (m.totalQty ? (m.receivedQty || 0) / m.totalQty : 0),
      render: (m) => (
        <Group gap={6} justify="flex-end" wrap="nowrap">
          <Progress value={m.totalQty ? ((m.receivedQty || 0) / m.totalQty) * 100 : 0} w={50} size="sm" color={m.receivedQty === m.totalQty ? 'teal' : 'cyan'} />
          <Text size="sm" className="num">{qty(m.receivedQty)}/{qty(m.totalQty)}</Text>
        </Group>
      ),
    });
  } else if (type === 'Adjustment') {
    columns.push({ key: 'reason', label: 'Reason', render: (m) => <Text size="sm" fw={500}>{m.reason}</Text> });
    columns.push({ key: 'createdBy', label: 'By' });
  } else {
    columns.push({
      key: 'siteName', label: 'Site',
      render: (m) => (
        <div>
          <Text size="sm" fw={500} truncate maw={260}>{m.siteName}</Text>
          {m.contractName && <Text size="xs" c="dimmed" truncate maw={260}>{m.contractName}</Text>}
        </div>
      ),
    });
    columns.push({ key: 'opManager', label: 'OP manager', render: (m) => <Text size="sm" truncate maw={160}>{m.opManager || '–'}</Text> });
  }
  if (type === 'Delivery') {
    columns.push({ key: 'deliveryMode', label: 'Mode', defaultHidden: role.scoped, render: (m) => <Text size="sm">{m.deliveryMode}{m.vehicleNo ? ` . ${m.vehicleNo}` : ''}{m.porterCost && role.amounts ? ` . ${money(m.porterCost)}` : ''}</Text> });
    columns.push({ key: 'acknowledged', label: 'Site ack', sortValue: (m) => (m.ack ? 2 : ['Dispatched', 'Delivered'].includes(m.status) ? 0 : 1), exportValue: (m) => (m.ack ? `Acknowledged ${m.ack.date}` : ''), render: (m) => (m.ack ? <Tooltip label={`Received ${m.ack.date}${m.ack.receivedBy ? ` by ${m.ack.receivedBy}` : ''}, confirmed by ${m.ack.by}`}><Badge color="green" variant="light" size="sm">Acknowledged</Badge></Tooltip> : ['Dispatched', 'Delivered'].includes(m.status) ? <SlaBadge sla={m.sla} /> : null) });
  }
  if (type === 'Return') columns.push({ key: 'condition', label: 'Condition', render: (m) => (m.status === 'Pending' ? <SlaBadge sla={m.sla} /> : <StatusBadge status={m.condition || 'Reusable'} />) });
  columns.push(
    { key: 'totalQty', label: 'Qty', align: 'right', render: (m) => qty(m.totalQty) },
    ...(role.amounts ? [{ key: 'totalAmount', label: 'Value', align: 'right' as const, render: (m: Movement) => money(Math.abs(m.totalAmount)) }] : []),
    { key: 'status', label: 'Status', render: (m) => <Group gap={4} wrap="nowrap"><StatusBadge status={m.status} />{m.source === 'antigravity' && <Badge size="xs" variant="outline" color="grape">AG</Badge>}</Group> },
  );

  const live = (data || []).filter((m) => m.status !== 'Cancelled');
  const totalQty = live.reduce((a, m) => a + m.totalQty, 0);
  const totalValue = live.reduce((a, m) => a + m.totalAmount, 0);
  const filtered = !!(status || party || from || to || om || contractCode || customerCode || ack || org);

  // ----- v4.2.0 KPI cards: every card has a tooltip and opens the list filtered -----
  const all = (base.data || []).filter((m) => m.status !== 'Cancelled');
  const todayIso = dayjs().format('YYYY-MM-DD');
  const isOpen = (m: Movement) => ['Draft', 'Ordered', 'Partial', 'Pending', 'Dispatched'].includes(m.status);
  const openDocs = all.filter(isOpen);
  const ackPending = type === 'Delivery' ? all.filter((m) => !m.ack && ['Dispatched', 'Delivered'].includes(m.status)) : [];
  const ackLate = ackPending.filter((m) => m.sla?.state === 'breach');
  const poLate = type === 'Purchase' ? openDocs.filter((m) => m.status !== 'Draft' && m.expectedDate && m.expectedDate < todayIso) : [];
  const retLate = type === 'Return' ? openDocs.filter((m) => m.sla?.state === 'breach') : [];
  const partyOf = (m: Movement) => (type === 'Purchase' ? m.vendorName : type === 'Adjustment' ? m.reason : m.siteName) || '–';
  const top3 = (list: Movement[], val: (m: Movement) => number = () => 1, fmt: (v: number) => string = (v) => String(v)): [string, string][] => {
    const map = new Map<string, number>();
    for (const m of list) map.set(partyOf(m), (map.get(partyOf(m)) || 0) + val(m));
    return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => [k, fmt(v)]);
  };
  const scopeText = [
    from || to ? `${from ? date(from) : '…'} to ${to ? date(to) : '…'}` : 'All dates',
    party && partyOptions.find((o) => o.value === party)?.label,
    om && `OP manager ${om}`,
    contractCode && `Contract ${contractCode}`,
    customerCode && `Customer ${customerCode}`,
    role.scoped ? 'your sites only' : '',
  ].filter(Boolean).join(' · ');
  const partyWord = type === 'Purchase' ? 'vendors' : type === 'Adjustment' ? 'reasons' : 'sites';
  const kLoading = base.loading && !base.data;
  const cards: any[] = [
    {
      label: `${meta.plural}`, value: all.length, hint: `${qty(all.reduce((a, m) => a + m.totalQty, 0))} pcs, cancelled not counted`, icon: IconFileText, color: 'indigo',
      active: !status && !ack,
      info: { what: `Every ${meta.title.toLowerCase()} document in the filters, except cancelled ones.`, formula: 'count of documents, status ≠ Cancelled', scope: scopeText, topTitle: `Top ${partyWord}`, top: top3(all) },
      onClick: () => setParam({ status: null, ack: null }), drillHint: 'Click to list them all',
    },
  ];
  if (type !== 'Adjustment') cards.push({
    label: type === 'Purchase' ? 'Open orders' : type === 'Return' ? 'Pending returns' : 'Not yet delivered', value: openDocs.length,
    hint: type === 'Purchase' ? 'draft, ordered or partly received' : type === 'Return' ? 'raised, not yet received into stock' : 'pending or dispatched',
    icon: IconHourglass, color: 'orange', active: status === 'open',
    info: { what: type === 'Purchase' ? 'Purchase orders not fully received yet.' : type === 'Return' ? 'Returns raised by sites that the stores have not received yet.' : 'DCs created or dispatched but not delivered yet.', formula: `status in ${type === 'Purchase' ? 'Draft, Ordered, Partial' : type === 'Return' ? 'Pending' : 'Pending, Dispatched'}`, scope: scopeText, topTitle: `Top ${partyWord}`, top: top3(openDocs) },
    onClick: () => setParam({ status: status === 'open' ? null : 'open', ack: null }), drillHint: status === 'open' ? 'Click to show all again' : 'Click to list only these',
  });
  if (type === 'Delivery') cards.push({
    label: 'Awaiting site ack', value: ackPending.length, hint: ackLate.length ? `${ackLate.length} past the SLA` : 'none past the SLA', icon: IconAlarm, color: ackLate.length ? 'red' : 'yellow', active: ack === 'pending',
    info: { what: 'DCs dispatched or delivered that the site has not acknowledged yet. Past the SLA = older than the acknowledgement target in Settings > SLA targets.', formula: 'status Dispatched or Delivered and no acknowledgement', scope: scopeText, topTitle: 'Top sites', top: top3(ackPending) },
    onClick: () => setParam({ ack: ack === 'pending' ? null : 'pending', status: null }), drillHint: ack === 'pending' ? 'Click to show all again' : 'Click to list them',
  });
  if (type === 'Purchase') cards.push({
    label: 'Past expected date', value: poLate.length, hint: 'open orders, vendor is late', icon: IconAlertTriangle, color: poLate.length ? 'red' : 'teal', active: false,
    info: { what: 'Open purchase orders whose expected delivery date has passed.', formula: 'status Ordered or Partial and expected date < today', scope: scopeText, topTitle: 'Top vendors', top: top3(poLate) },
    onClick: () => setParam({ status: 'open', ack: null }), drillHint: 'Click to list the open orders (late dates in red)',
  });
  if (type === 'Return') cards.push({
    label: 'Past the SLA', value: retLate.length, hint: 'pending longer than the target', icon: IconAlertTriangle, color: retLate.length ? 'red' : 'teal', active: false,
    info: { what: 'Pending returns older than the return target in Settings > SLA targets.', formula: 'status Pending and now > raised + return target', scope: scopeText, topTitle: 'Top sites', top: top3(retLate) },
    onClick: () => setParam({ status: 'Pending', ack: null }), drillHint: 'Click to list the pending returns',
  });
  if (role.amounts) cards.push({
    label: type === 'Purchase' ? 'Order value' : type === 'Adjustment' ? 'Net value' : 'Value', value: compactMoney(Math.abs(all.reduce((a, m) => a + m.totalAmount, 0))),
    hint: `${qty(all.reduce((a, m) => a + m.totalQty, 0))} pcs`, icon: IconCash, color: 'teal', active: false,
    info: { what: `Value of the ${meta.plural.toLowerCase()} in the filters, cancelled ones not counted.`, formula: 'sum of line qty × rate', scope: scopeText, topTitle: `Top ${partyWord}`, top: top3(all, (m) => Math.abs(m.totalAmount), (v) => money(v)) },
    onClick: () => setParam({ status: null, ack: null }), drillHint: 'Click to list them (sort by value)',
  });
  return (
    <>
      <PageHeader
        title={meta.plural}
        subtitle={meta.subtitle}
        actions={
          <>
            {canExport && <Button variant="default" leftSection={<IconDownload size={16} />} onClick={() => download('/export/movements', Object.fromEntries(qs.entries())).catch(() => {})}>Export with lines</Button>}
            {canCreate && (
              <Button leftSection={<IconPlus size={16} />} onClick={() => nav(`/new/${type}`)}>
                New {type === 'Delivery' ? 'DC' : type === 'Purchase' ? 'PO' : meta.title.toLowerCase()}
              </Button>
            )}
          </>
        }
      />
      <SimpleGrid cols={{ base: 2, md: cards.length }} mb="md">
        {cards.map((c) => <KpiCard key={c.label} {...c} loading={kLoading} />)}
      </SimpleGrid>
      <Group mb="md" gap="sm">
        <QuickChips label="Status" value={status} onChange={(v) => setParam({ status: v || null })} options={[{ value: '', label: 'All' }, ...(type !== 'Adjustment' ? [{ value: 'open', label: 'Open', color: 'orange', tip: 'Not closed yet' }] : []), ...meta.statuses.map((s: any) => (typeof s === 'string' ? { value: s, label: s } : { value: s.value, label: s.label }))]} />        {type !== 'Adjustment' && (
          <Select placeholder={type === 'Purchase' ? 'All vendors' : 'All sites'} data={partyOptions} value={party || null} onChange={(v) => setParam({ party: v, contract: null })} searchable clearable w={{ base: '100%', xs: 260 }} />
        )}
        {type === 'Delivery' && <QuickChips label="Site acknowledgement" value={ack} onChange={(v) => setParam({ ack: v || null })} options={[{ value: '', label: 'Any ack' }, { value: 'pending', label: 'Awaiting ack', color: 'yellow' }, { value: 'done', label: 'Acknowledged', color: 'teal' }]} />}
        {(type === 'Delivery' || type === 'Return') && !role.scoped && (
          <Select placeholder="All OP managers" data={omNames} value={om || null} onChange={(v) => setParam({ opManager: v })} searchable clearable w={{ base: '100%', xs: 220 }} />
        )}
        <DatePickerInput
          type="range"
          placeholder="Any date"
          value={[from || null, to || null] as any}
          onChange={(v: any) => setParam({ from: v?.[0] ? dayjs(v[0]).format('YYYY-MM-DD') : null, to: v?.[1] ? dayjs(v[1]).format('YYYY-MM-DD') : null })}
          clearable
          valueFormat="DD MMM YYYY"
          w={{ base: '100%', xs: 250 }}
        />
        {(type === 'Delivery' || type === 'Return') && !role.scoped && <OrgFilters params={params} setParams={setParams} w={150} />}
        {data && (
          <Text size="sm" c="dimmed" ml="auto">
            {live.length} documents . {qty(totalQty)} pcs{role.amounts ? ` . ${money(Math.abs(totalValue))}` : ''}
          </Text>
        )}
      </Group>
      <ActiveFilters params={params} setParams={setParams} defs={[
        { key: 'status', label: 'Status' }, { key: 'party', label: type === 'Purchase' ? 'Vendor' : 'Site', format: (v) => partyOptions.find((o) => o.value === v)?.label || v },
        { key: 'ack', label: 'Site ack' }, { key: 'opManager', label: 'OP manager' }, { key: 'from', label: 'From', format: date }, { key: 'to', label: 'To', format: date },
        { key: 'contract', label: 'Contract' }, { key: 'customer', label: 'Customer', format: (v) => customerByCode.get(v)?.name || v }, ...ORG_CHIPS,
      ]} />
      <DataTable
        data={data}
        loading={loading}
        columns={columns}
        tableId={`movements-${type}`}
        exportName={meta.plural.toLowerCase().replace(/ /g, '-')}
        searchKeys={['docNo', 'siteName', 'vendorName', 'requesterName', 'invoiceNo', 'courierId', 'remarks', 'reason', 'contractName', 'customerName', 'opManager', 'externalNo']}
        searchPlaceholder="Search number, site, contract, requester"
        onRowClick={(m) => nav(`/movement/${m.id}`)}
        empty={
          <EmptyState
            title={`No ${meta.plural.toLowerCase()} found`}
            message={filtered ? 'Try clearing the filters.' : `Create your first ${meta.title.toLowerCase()} to see it here.`}
            action={canCreate ? <Button onClick={() => nav(`/new/${type}`)}>New {meta.title.toLowerCase()}</Button> : undefined}
          />
        }
      />
    </>
  );
}
