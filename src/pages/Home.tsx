// Role home pages (everyone without the management dashboard):
//   Help Desk           work queue: to accept, to issue, to dispatch, awaiting acknowledgement, returns to receive
//   Supervisor          my site: my requests and where they are, DCs to acknowledge, recent issues, reminders
//   HR recruiter        my joiners: upcoming joiners and their kit, employees due replacement
// Every number is a link to the list behind it.
import { Alert, Badge, Box, Button, Card, Grid, Group, SimpleGrid, Skeleton, Stack, Table, Text, Title, Tooltip } from '@mantine/core';
import { IconAlertTriangle, IconArrowBackUp, IconBell, IconCalendarEvent, IconChecklist, IconClipboardList, IconInbox, IconPlus, IconTruck, IconTruckDelivery, IconUserPlus, IconUsers } from '@tabler/icons-react';
import { useNavigate } from 'react-router-dom';
import { useApi, useAuth, useRole } from '../data';
import { date } from '../format';
import { KpiCard, SlaBadge, StatusBadge } from '../components/ui';

function Queue({ title, rows, empty, onOpen, cols, action }: { title: string; rows: any[] | undefined; empty: string; onOpen: (r: any) => void; cols: { label: string; render: (r: any) => any; align?: any }[]; action?: any }) {
  return (
    <Card p={0} h="100%">
      <Group justify="space-between" px="md" pt="md" pb="xs">
        <Title order={5}>{title} <Badge variant="light" size="sm" ml={4}>{rows?.length ?? 0}</Badge></Title>
        {action}
      </Group>
      {!rows ? <Skeleton h={120} m="md" /> : rows.length ? (
        <Table.ScrollContainer minWidth={420}>
          <Table highlightOnHover verticalSpacing={6}>
            <Table.Tbody>
              {rows.slice(0, 8).map((r) => (
                <Table.Tr key={r.id} className="row-click" onClick={() => onOpen(r)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && onOpen(r)}>
                  {cols.map((c, i) => <Table.Td key={i} ta={c.align}>{c.render(r)}</Table.Td>)}
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      ) : <Text size="sm" c="dimmed" ta="center" py="lg">{empty}</Text>}
      {rows && rows.length > 8 && <Text size="xs" c="dimmed" px="md" pb="sm">and {rows.length - 8} more</Text>}
    </Card>
  );
}

const reqCols = [
  { label: 'Request', render: (r: any) => <div><Text size="sm" fw={600} ff="monospace">{r.docNo}</Text><Text size="xs" c="dimmed" truncate maw={200}>{r.siteName}</Text></div> },
  { label: 'Stage', render: (r: any) => <Stack gap={2}><StatusBadge status={r.stage} size="xs" />{r.kind && r.kind !== 'Replenishment' && <Badge size="xs" variant="outline" color="violet">{r.kind}</Badge>}</Stack> },
  { label: 'SLA', render: (r: any) => <SlaBadge sla={r.sla} waitingOn={r.waitingOn} /> },
  { label: 'Pcs', align: 'right', render: (r: any) => <Text size="sm" className="num">{r.remainingQty}/{r.requestedQty}</Text> },
];
const dcCols = [
  { label: 'DC', render: (m: any) => <div><Text size="sm" fw={600} ff="monospace">{m.docNo}</Text><Text size="xs" c="dimmed" truncate maw={200}>{m.siteName}</Text></div> },
  { label: 'Date', render: (m: any) => <Text size="xs">{date(m.date)}</Text> },
  { label: 'Status', render: (m: any) => <StatusBadge status={m.ack ? 'Acknowledged' : m.status} size="xs" /> },
  { label: 'SLA', render: (m: any) => <SlaBadge sla={m.sla} /> },
  { label: 'Pcs', align: 'right', render: (m: any) => <Text size="sm" className="num">{m.totalQty}</Text> },
];

export default function Home() {
  const { user } = useAuth();
  const role = useRole();
  const nav = useNavigate();
  const { data: h, loading } = useApi<any>('/home');
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Calcutta', hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const isHR = role.canEditEmployees && !role.canProcess;
  const isDesk = role.canProcess;
  const breaches = h?.counts?.slaBreaches || 0;

  return (
    <>
      <Group justify="space-between" align="flex-end" mb="lg" gap="sm">
        <Box>
          <Title order={2} fz={{ base: 22, sm: 26 }}>{greet}, {user?.name?.split(' ')[0]}</Title>
          <Text c="dimmed" size="sm">
            {isDesk ? 'Your work queue: what to accept, issue, dispatch and follow up today.' : isHR ? 'Your joiners, their uniform kits and employees due a replacement.' : `Your site${(h?.sites?.length || 0) > 1 ? 's' : ''}: requests, deliveries to acknowledge and recent issues.`}
            {h?.sites && <> {h.sites.length ? `(${h.sites.slice(0, 3).map((s: any) => s.name).join(', ')}${h.sites.length > 3 ? ` +${h.sites.length - 3}` : ''})` : ''}</>}
          </Text>
        </Box>
        <Group gap="xs">
          {role.canRaiseRequest && <Button leftSection={<IconPlus size={16} />} onClick={() => nav(isHR ? '/requests/new?kind=New%20joiner' : '/requests/new')}>{isHR ? 'New-joiner request' : 'New request'}</Button>}
          {role.canIssue && <Button variant="light" leftSection={<IconTruckDelivery size={16} />} onClick={() => nav('/new/Delivery')}>New DC</Button>}
          {role.canEditEmployees && <Button variant="default" leftSection={<IconUserPlus size={16} />} onClick={() => nav('/employees?add=1')}>Add employee</Button>}
        </Group>
      </Group>
      {role.scoped && h?.sites && !h.sites.length && (
        <Alert color="orange" icon={<IconAlertTriangle size={18} />} mb="md" title="No site linked to your account yet">Ask the administrator to link your sites in Users. Until then you see only what you raise yourself.</Alert>
      )}
      {breaches > 0 && (
        <Alert color="red" variant="light" icon={<IconAlertTriangle size={18} />} mb="md" title={`${breaches} request${breaches > 1 ? 's are' : ' is'} past the SLA target`}>
          <Button size="xs" variant="white" color="red" onClick={() => nav('/requests?sla=breach&status=all')}>Show them</Button>
        </Alert>
      )}

      <SimpleGrid cols={{ base: 2, sm: 3, lg: 4, xl: isDesk ? 6 : 4 }} mb="lg" spacing="sm">
        {isDesk && <KpiCard label="To accept" value={h?.toAccept?.length ?? '–'} hint="Raised or approved, not yet taken on" icon={IconInbox} color="yellow" loading={loading} onClick={() => nav('/requests?stage=Raised&status=all')} tooltip="Requests waiting for the stores to accept them. Click to open the list." />}
        {isDesk && <KpiCard label="To issue" value={h?.toIssue?.length ?? '–'} hint="Accepted, DC still to make" icon={IconClipboardList} color="cyan" loading={loading} onClick={() => nav('/requests?stage=Accepted&status=all')} tooltip="Accepted requests with quantity still to issue." />}
        {role.canIssue && <KpiCard label="To dispatch" value={h?.toDispatch?.length ?? '–'} hint="DCs created, not dispatched" icon={IconTruck} color="blue" loading={loading} onClick={() => nav('/deliveries?status=Pending')} tooltip="Delivery challans waiting to leave the stores." />}
        {h?.toApprove && <KpiCard label="To approve" value={h.toApprove.length} hint="Waiting for your decision" icon={IconChecklist} color="orange" onClick={() => nav('/approvals')} tooltip="Requests in your scope that need approval." />}
        {h?.awaitingAck && <KpiCard label={role.canAcknowledge ? 'To acknowledge' : 'Awaiting site ack'} value={h.awaitingAck.length} hint={role.canAcknowledge ? 'Received? Confirm in the app' : 'Dispatched, not confirmed'} icon={IconTruckDelivery} color="indigo" onClick={() => nav('/deliveries?ack=pending')} tooltip="Dispatched DCs the site has not acknowledged yet." />}
        {h?.returnsPending && <KpiCard label="Returns pending" value={h.returnsPending.length} hint="Raised by sites, not received" icon={IconArrowBackUp} color="grape" onClick={() => nav('/returns?status=Pending')} tooltip="Returns raised by sites that the stores have not received into stock yet. Formula: returns with status Pending, in your scope." />}
        {!isDesk && <KpiCard label="Open requests" value={h?.counts?.openRequests ?? '–'} hint="Not closed yet" icon={IconClipboardList} color="yellow" loading={loading} onClick={() => nav('/requests?status=open')} tooltip="Requests in your scope that are not closed, rejected or cancelled yet. Formula: status not in Closed, Rejected, Cancelled." />}
        {h?.joiners && <KpiCard label="Joiners" value={h.joiners.length} hint="Employees with status Joining" icon={IconCalendarEvent} color="violet" onClick={() => nav('/employees?status=Joining')} tooltip="New joiners and whether their uniform kit is on the way." />}
        {h?.entitlementDue && <KpiCard label="Replacement due" value={h.entitlementDue.length} hint="Entitlement cycle passed" icon={IconUsers} color="red" onClick={() => nav('/employees?due=1')} tooltip="Employees whose uniform replacement cycle has passed (Settings > Entitlements)." />}
        <KpiCard label="Reminders" value={h?.reminders?.length ?? '–'} hint="Open for you" icon={IconBell} color="orange" loading={loading} onClick={() => nav('/reminders')} tooltip="Reminders assigned to you or your role that are still open (not done or dismissed)." />
      </SimpleGrid>

      <Grid gutter="lg">
        {isDesk && <Grid.Col span={{ base: 12, lg: 6 }}><Queue title="To accept" rows={h?.toAccept} empty="Nothing waiting. Well done." onOpen={(r) => nav(`/requests/${r.id}`)} cols={reqCols} /></Grid.Col>}
        {isDesk && <Grid.Col span={{ base: 12, lg: 6 }}><Queue title="To issue" rows={h?.toIssue} empty="No accepted request is waiting for a DC." onOpen={(r) => nav(`/requests/${r.id}`)} cols={reqCols} action={<Button size="xs" variant="subtle" onClick={() => nav('/requests?status=store')}>All</Button>} /></Grid.Col>}
        {h?.toApprove && <Grid.Col span={{ base: 12, lg: 6 }}><Queue title="To approve" rows={h.toApprove} empty="No request waits for your approval." onOpen={(r) => nav(`/requests/${r.id}`)} cols={reqCols} /></Grid.Col>}
        {h?.toDispatch && <Grid.Col span={{ base: 12, lg: 6 }}><Queue title="To dispatch" rows={h.toDispatch} empty="No DC waiting to be dispatched." onOpen={(m) => nav(`/movement/${m.id}`)} cols={dcCols} /></Grid.Col>}
        {h?.awaitingAck && <Grid.Col span={{ base: 12, lg: 6 }}><Queue title={role.canAcknowledge ? 'Deliveries to acknowledge' : 'Awaiting site acknowledgement'} rows={h.awaitingAck} empty="Every dispatched DC is acknowledged." onOpen={(m) => nav(`/movement/${m.id}`)} cols={dcCols} /></Grid.Col>}
        {h?.returnsPending && h.returnsPending.length > 0 && <Grid.Col span={{ base: 12, lg: 6 }}><Queue title="Returns pending" rows={h.returnsPending} empty="" onOpen={(m) => nav(`/movement/${m.id}`)} cols={dcCols} /></Grid.Col>}
        {!isDesk && <Grid.Col span={{ base: 12, lg: 6 }}><Queue title="My open requests" rows={h?.myRequests} empty="No open request." onOpen={(r) => nav(`/requests/${r.id}`)} cols={reqCols} action={role.canRaiseRequest && <Button size="xs" variant="subtle" onClick={() => nav('/requests')}>All</Button>} /></Grid.Col>}
        {h?.joiners && (
          <Grid.Col span={{ base: 12, lg: 6 }}>
            <Queue title="Upcoming joiners" rows={h.joiners} empty="No joiner on the list. Add one from Employees." onOpen={(e) => nav(`/employees/${e.id}`)} cols={[
              { label: 'Name', render: (e) => <div><Text size="sm" fw={600}>{e.name}</Text><Text size="xs" c="dimmed">{e.siteName}</Text></div> },
              { label: 'Joining', render: (e) => <Text size="xs">{date(e.joiningDate)}</Text> },
              { label: 'Kit', render: (e) => (e.request ? <Tooltip label={e.request.docNo}><StatusBadge status={e.request.stage} size="xs" /></Tooltip> : <Badge color="red" variant="light" size="xs">No request</Badge>) },
            ]} />
          </Grid.Col>
        )}
        {h?.entitlementDue && h.entitlementDue.length > 0 && (
          <Grid.Col span={{ base: 12, lg: 6 }}>
            <Queue title="Replacement due" rows={h.entitlementDue} empty="" onOpen={(e) => nav(`/employees/${e.id}`)} cols={[
              { label: 'Name', render: (e) => <div><Text size="sm" fw={600}>{e.name}</Text><Text size="xs" c="dimmed">{e.siteName}</Text></div> },
              { label: 'Due', render: (e) => <Group gap={4}>{e.overdue.map((c: string) => <Badge key={c} size="xs" color="red" variant="light">{c}</Badge>)}</Group> },
            ]} />
          </Grid.Col>
        )}
        {!isDesk && !isHR && (
          <Grid.Col span={{ base: 12, lg: 6 }}>
            <Queue title="Recent issues to my sites" rows={h?.recentIssues} empty="Nothing issued yet." onOpen={(m) => nav(`/movement/${m.id}`)} cols={dcCols} />
          </Grid.Col>
        )}
        <Grid.Col span={{ base: 12, lg: 6 }}>
          <Queue title="Reminders" rows={h?.reminders} empty="Nothing needs you right now." onOpen={(r) => nav(r.link || '/reminders')} cols={[
            { label: '', render: (r) => <div><Badge size="xs" variant="light" color={r.severity === 'high' ? 'red' : r.severity === 'medium' ? 'orange' : 'blue'}>{r.type}</Badge><Text size="sm" fw={500} mt={2}>{r.title}</Text></div> },
          ]} action={<Button size="xs" variant="subtle" onClick={() => nav('/reminders')}>All</Button>} />
        </Grid.Col>
      </Grid>
    </>
  );
}
