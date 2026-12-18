import { useState } from 'react';
import { Anchor, Badge, Box, Button, Collapse, Group, Paper, Progress, SegmentedControl, Select, SimpleGrid, Switch, Table, Text } from '@mantine/core';
import { IconAlarm, IconAlertTriangle, IconChecklist, IconClipboardList, IconDownload, IconHelpCircle, IconPlus, IconTruckDelivery } from '@tabler/icons-react';
import { useNavigate } from 'react-router-dom';
import { download } from '../api';
import { notifyError, useApi, useMasters, usePersistedParams, useRole } from '../data';
import { ActiveFilters, ORG_CHIPS, OrgFilters, QuickChips, orgQuery } from '../components/Filters';
import { date, money, qty } from '../format';
import type { UniformRequest } from '../types';
import { DataTable, EmptyState, InfoTip, KpiCard, PageHeader, SlaBadge, StatusBadge } from '../components/ui';

const STAGES = ['Awaiting approval', 'Raised', 'Approved', 'Accepted', 'DC created', 'Partly issued', 'Dispatched', 'Delivered', 'Closed', 'Rejected', 'Cancelled'];

/** the SLA targets per request stage, from Settings > SLA targets (v4.2.0) */
export function slaStages(sla: Record<string, number> | undefined) {
  const s = { approvalHours: 24, acceptHours: 24, dispatchDays: 2, ackDays: 3, returnDays: 3, ...(sla || {}) };
  const h = (n: number) => (n % 24 === 0 && n >= 24 ? `${n / 24} day${n === 24 ? '' : 's'}` : `${n} hours`);
  const d = (n: number) => `${n} day${n === 1 ? '' : 's'}`;
  return [
    { stage: 'Awaiting approval', step: 'Approval by the OP manager / approver', target: h(s.approvalHours), from: 'from when the request is raised', who: 'Approver' },
    { stage: 'Raised / Approved', step: 'Acceptance by the stores / help desk', target: h(s.acceptHours), from: 'from raising (or approval, when needed)', who: 'Stores' },
    { stage: 'Accepted → Dispatched', step: 'DC made and dispatched', target: d(s.dispatchDays), from: 'from acceptance', who: 'Stores' },
    { stage: 'Dispatched / Delivered', step: 'Acknowledgement of receipt by the site', target: d(s.ackDays), from: 'from dispatch', who: 'Site' },
  ];
}

export function SlaHelp({ onClose, isAdmin }: { onClose?: () => void; isAdmin: boolean }) {
  const { settings } = useMasters();
  const nav = useNavigate();
  return (
    <Paper withBorder p="md" radius="md" mb="md" data-sla-help>
      <Group justify="space-between" align="flex-start" mb="xs">
        <Text fw={700}>About SLA</Text>
        {onClose && <Anchor size="sm" onClick={onClose}>Hide</Anchor>}
      </Group>
      <Text size="sm" mb="sm">
        <b>SLA</b> (service level agreement) is the <b>target time a request may stay in each stage</b>. Each open request has a clock for the stage it is in.
        <b> Past SLA</b> (overdue) means it has been in its current stage longer than the target.
      </Text>
      <Box style={{ overflowX: 'auto' }}>
        <Table withTableBorder verticalSpacing={4} miw={520} className="no-sticky">
          <Table.Thead><Table.Tr><Table.Th>Stage</Table.Th><Table.Th>Step that must happen</Table.Th><Table.Th>Target</Table.Th><Table.Th>Counted</Table.Th></Table.Tr></Table.Thead>
          <Table.Tbody>
            {slaStages(settings.sla).map((r) => (
              <Table.Tr key={r.stage}><Table.Td><Text size="sm" fw={600}>{r.stage}</Text></Table.Td><Table.Td><Text size="sm">{r.step}</Text></Table.Td><Table.Td><Text size="sm" fw={700}>{r.target}</Text></Table.Td><Table.Td><Text size="xs" c="dimmed">{r.from}</Text></Table.Td></Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Box>
      <Group gap="md" mt="sm" wrap="wrap">
        <Text size="xs" c="dimmed">SLA chip:</Text>
        <Badge color="green" variant="light" size="sm" className="status-chip" leftSection={<span className="sla-dot" />}>2d left</Badge><Text size="xs">on time</Text>
        <Badge color="orange" variant="light" size="sm" className="status-chip" leftSection={<span className="sla-dot" />}>6h left</Badge><Text size="xs">due soon (last quarter of the target)</Text>
        <Badge color="red" variant="filled" size="sm" className="status-chip" leftSection={<span className="sla-dot" />}>1d overdue</Badge><Text size="xs">past SLA</Text>
      </Group>
      <Text size="xs" c="dimmed" mt="sm">
        Closed, rejected and cancelled requests have no SLA. Overdue items also appear in Reminders and the daily digest.{' '}
        {isAdmin ? <Anchor size="xs" onClick={() => nav('/settings#sla')}>Change the targets in Settings &gt; SLA targets</Anchor> : 'The targets are set by the administrator in Settings > SLA targets.'}
      </Text>
    </Paper>
  );
}

export default function Requests() {
  const nav = useNavigate();
  const [params, setParams] = usePersistedParams('requests');
  const role = useRole();
  const { omNames, sites, siteById } = useMasters();
  const status = params.get('status') || 'open';
  const om = params.get('opManager') || '';
  const stage = params.get('stage') || '';
  const kind = params.get('kind') || '';
  const siteId = params.get('siteId') || '';
  const sla = params.get('sla') || '';
  const qs = new URLSearchParams();
  if (status !== 'all') qs.set('status', status);
  for (const [k, v] of Object.entries({ opManager: om, stage, kind, siteId, sla })) if (v) qs.set(k, v);
  // v4.3.0: Segment / BU / Region and contract filters (server side)
  const org = orgQuery(params, ['contract']);
  for (const [k, v] of new URLSearchParams(org)) qs.set(k, v);
  const { data, loading } = useApi<UniformRequest[]>(`/requests?${qs}`);
  // the KPI cards count all open requests in the other filters (site, OP manager, type), whatever the status tab
  const kqs = new URLSearchParams({ status: 'open' });
  for (const [k, v] of Object.entries({ opManager: om, kind, siteId })) if (v) kqs.set(k, v);
  for (const [k, v] of new URLSearchParams(org)) kqs.set(k, v);
  const open = useApi<UniformRequest[]>(`/requests?${kqs}`);
  const [helpOpen, setHelpOpen] = useState(false);
  const setParam = (k: string, v: string | null) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    setParams(p, { replace: true });
  };
  const setMany = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v ? p.set(k, v) : p.delete(k));
    setParams(p, { replace: true });
  };
  const ol = open.data || [];
  const overdue = ol.filter((r) => r.sla?.state === 'breach');
  const soon = ol.filter((r) => r.sla?.state === 'soon');
  const awaiting = ol.filter((r) => r.status === 'Pending OM Approval');
  const top3 = (rs: UniformRequest[], key: (r: UniformRequest) => string) => {
    const m = new Map<string, number>();
    for (const r of rs) m.set(key(r) || '–', (m.get(key(r) || '–') || 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, n]) => [k, `${n}`] as [string, string]);
  };
  const filterScope = [siteId && 'selected site', om && `OP manager ${om}`, kind && kind, org && 'Segment / BU / Region filter'].filter(Boolean).join(', ') || 'All requests in your scope';

  return (
    <>
      <PageHeader
        title="Requests"
        subtitle={role.isRequester ? 'Your uniform requests and where each one is in its life cycle.' : 'Uniform requests from sites: raised, approved where mandatory, accepted by the stores, issued on DCs, dispatched, delivered and acknowledged by the site.'}
        actions={
          <>
            {role.can('requests.export') && <Button variant="default" leftSection={<IconDownload size={16} />} onClick={() => download('/export/requests', Object.fromEntries(qs.entries())).catch((e) => notifyError(e, 'Could not export'))}>Export with lines</Button>}
            {role.canRaiseRequest && <Button leftSection={<IconPlus size={16} />} onClick={() => nav('/requests/new')}>New request</Button>}
          </>
        }
      />
      <SimpleGrid cols={{ base: 2, md: 4 }} mb="md" spacing="sm">
        <KpiCard label="Open requests" value={ol.length} hint="not closed, rejected or cancelled" icon={IconClipboardList} color="indigo" loading={open.loading && !open.data} active={status === 'open' && !sla && !stage}
          info={{ what: 'Requests still moving through the life cycle.', formula: 'count of requests whose stage is not Closed, Rejected or Cancelled', scope: `Today; ${filterScope}`, topTitle: 'By stage', top: top3(ol, (r) => r.stage || r.status) }}
          onClick={() => setMany({ status: 'open', sla: null, stage: null })} drillHint="Click to list the open requests" />
        <KpiCard label="Awaiting approval" value={awaiting.length} hint="with the OP manager / approver" icon={IconChecklist} color="orange" loading={open.loading && !open.data} active={status === 'Pending OM Approval'}
          info={{ what: 'Requests that need an approval before the stores can take them on.', formula: 'status = Pending OM Approval', scope: `Today; ${filterScope}`, topTitle: 'By OP manager', top: top3(awaiting, (r) => r.opManager || '') }}
          onClick={() => setMany({ status: status === 'Pending OM Approval' ? null : 'Pending OM Approval', sla: null, stage: null })} drillHint={status === 'Pending OM Approval' ? 'Click to clear the filter' : 'Click to list them'} />
        <KpiCard label="Overdue (past SLA)" value={overdue.length} hint="longer in their stage than the target" icon={IconAlertTriangle} color={overdue.length ? 'red' : 'teal'} loading={open.loading && !open.data} active={sla === 'breach'}
          info={{ what: 'Open requests that have stayed in their current stage longer than the SLA target for that stage (Settings > SLA targets).', formula: 'now > stage start + stage target', scope: `Today; ${filterScope}`, topTitle: 'Overdue by stage', top: top3(overdue, (r) => r.stage || r.status) }}
          onClick={() => setMany({ sla: sla === 'breach' ? null : 'breach', status: 'all' })} drillHint={sla === 'breach' ? 'Click to show all again' : 'Click to list only overdue requests'} />
        <KpiCard label="Due soon" value={soon.length} hint="in the last quarter of their target" icon={IconAlarm} color="yellow" loading={open.loading && !open.data}
          info={{ what: 'Open requests that are still on time but close to their SLA target.', formula: 'less than 25% of the stage target left', scope: `Today; ${filterScope}`, topTitle: 'Due soon, waiting on', top: top3(soon, (r) => r.waitingOn || '') }}
          onClick={() => setMany({ status: 'open', sla: null, stage: null })} drillHint="Click to list the open requests (sort by SLA)" />
      </SimpleGrid>

      <Collapse in={helpOpen}><SlaHelp onClose={() => setHelpOpen(false)} isAdmin={role.isAdmin} /></Collapse>

      <Group mb="md" gap="sm" wrap="wrap">
        <QuickChips label="Status" value={status === 'open' ? '' : status} onChange={(v) => setParam('status', v || null)} options={[
          { value: '', label: 'Open' },
          { value: 'Pending OM Approval', label: 'Awaiting approval', color: 'orange' },
          { value: 'store', label: 'With store', color: 'blue' },
          { value: 'Partial', label: 'Partial', color: 'yellow' },
          { value: 'Fulfilled', label: 'Fulfilled', color: 'teal' },
          { value: 'Rejected', label: 'Rejected', color: 'red' },
          { value: 'Cancelled', label: 'Cancelled', color: 'gray' },
          { value: 'all', label: 'All' },
        ]} />
        <Select placeholder="Any stage" data={STAGES} value={stage || null} onChange={(v) => setParam('stage', v)} clearable w={170} aria-label="Stage" />
        <Select placeholder="Any type" data={['Replenishment', 'New joiner', 'Replacement']} value={kind || null} onChange={(v) => setParam('kind', v)} clearable w={160} aria-label="Type" />
        {sites.length > 1 && <Select placeholder="All sites" data={sites.filter((s) => s.active !== false).map((s) => ({ value: s.id, label: s.name }))} value={siteId || null} onChange={(v) => setParam('siteId', v)} searchable clearable w={220} aria-label="Site" />}
        {!role.scoped && omNames.length > 0 && <Select placeholder="All OP managers" data={omNames} value={om || null} onChange={(v) => setParam('opManager', v)} searchable clearable w={200} />}
        <Group gap={4} wrap="nowrap">
          <Switch label="Overdue (past SLA) only" checked={sla === 'breach'} onChange={(e) => setParam('sla', e.currentTarget.checked ? 'breach' : null)} />
          <InfoTip label="SLA = the target time a request may stay in each stage (approval, acceptance, dispatch, acknowledgement). 'Past SLA' = overdue beyond that target. Click 'What is SLA?' for the targets." />
        </Group>
        <Button variant="subtle" size="xs" leftSection={<IconHelpCircle size={15} />} onClick={() => setHelpOpen((x) => !x)}>What is SLA?</Button>
      </Group>
      {!role.scoped && <Group mb="sm" gap="sm" wrap="wrap"><OrgFilters params={params} setParams={setParams} /></Group>}
      <ActiveFilters params={params} setParams={setParams} defs={[{ key: 'status', label: 'Status' }, { key: 'stage', label: 'Stage' }, { key: 'kind', label: 'Type' }, { key: 'siteId', label: 'Site', format: (v) => siteById.get(v)?.name || v }, { key: 'opManager', label: 'OP manager' }, { key: 'sla', label: 'Overdue only', format: () => 'yes' }, { key: 'contract', label: 'Contract' }, ...ORG_CHIPS]} />
      <DataTable
        data={data}
        loading={loading}
        tableId="requests"
        exportName="requests"
        searchKeys={['docNo', 'siteName', 'customerName', 'contractName', 'requesterName', 'opManager', 'channel', 'stage']}
        searchPlaceholder="Search request, site, requester"
        onRowClick={(r) => nav(`/requests/${r.id}`)}
        defaultSort={{ key: 'date', dir: 'desc' }}
        rowStyle={(r) => (r.sla?.state === 'breach' ? { boxShadow: 'inset 3px 0 0 var(--mantine-color-red-6)' } : undefined)}
        columns={[
          { key: 'docNo', label: 'Request no', render: (r) => <div><Text size="sm" fw={600} ff="monospace">{r.docNo}</Text>{r.kind && r.kind !== 'Replenishment' && <Badge size="xs" variant="outline" color="violet">{r.kind}</Badge>}</div> },
          { key: 'date', label: 'Date', render: (r) => date(r.date) },
          { key: 'siteName', label: 'Site', render: (r) => <div><Text size="sm" fw={500} truncate maw={240}>{r.siteName}</Text><Text size="xs" c="dimmed" truncate maw={240}>{r.contractName || r.customerName}</Text></div> },
          { key: 'opManager', label: 'OP manager', defaultHidden: role.scoped, render: (r) => <Text size="sm" truncate maw={150}>{r.opManager || '–'}</Text> },
          { key: 'requesterName', label: 'Requester', render: (r) => <Text size="sm">{r.requesterName}{r.requesterRole ? <Text span c="dimmed" size="xs"> . {r.requesterRole}</Text> : null}</Text> },
          { key: 'channel', label: 'Via', defaultHidden: true, render: (r) => (r.channel ? <Badge variant="default" size="sm">{r.channel}</Badge> : '–') },
          {
            key: 'fulfilledQty', label: 'Issued', align: 'right', sortValue: (r) => (r.requestedQty ? r.fulfilledQty / r.requestedQty : 0), exportValue: (r) => `${r.fulfilledQty}/${r.requestedQty}`,
            render: (r) => (
              <Group gap={6} justify="flex-end" wrap="nowrap">
                <Progress value={r.requestedQty ? (r.fulfilledQty / r.requestedQty) * 100 : 0} w={50} size="sm" color={r.status === 'Fulfilled' ? 'teal' : 'cyan'} />
                <Text size="sm" className="num">{qty(r.fulfilledQty)}/{qty(r.requestedQty)}</Text>
              </Group>
            ),
          },
          ...(role.amounts ? [{ key: 'amount', label: 'Value', align: 'right' as const, render: (r: UniformRequest) => money(r.amount) }] : []),
          { key: 'stage', label: 'Stage', render: (r) => <StatusBadge status={r.stage || r.status} /> },
          { key: 'sla', label: 'SLA', width: 118, title: 'Time left in the current stage, or how long it is overdue. SLA = the target time a request may stay in each stage (Settings > SLA targets).', sortValue: (r) => (r.sla ? (r.sla.state === 'breach' ? 0 : r.sla.state === 'soon' ? 1 : 2) : 3), exportValue: (r) => r.sla?.state || '', render: (r) => <SlaBadge sla={r.sla} waitingOn={r.waitingOn} /> },
          { key: 'ageDays', label: 'Age', align: 'right', defaultHidden: true, render: (r) => (r.ageDays !== null && r.ageDays !== undefined ? `${r.ageDays}d` : '') },
          {
            key: '_issue', label: '', sortable: false,
            render: (r) => (role.canIssue && ['Pending', 'Approved', 'Partial'].includes(r.status) ? (
              <Button size="xs" variant="light" leftSection={<IconTruckDelivery size={14} />} onClick={(e) => { e.stopPropagation(); nav(`/new/Delivery?request=${r.id}`); }}>Issue DC</Button>
            ) : null),
          },
        ]}
        empty={<EmptyState title="No requests" message={status === 'open' ? 'There are no open requests.' : 'Nothing matches this filter.'} action={role.canRaiseRequest ? <Button onClick={() => nav('/requests/new')}>New request</Button> : undefined} />}
      />
    </>
  );
}
