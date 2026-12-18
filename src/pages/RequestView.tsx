import { useState } from 'react';
import { ActionIcon, Alert, Badge, Box, Button, Card, Grid, Group, Menu, Progress, SimpleGrid, Skeleton, Table, Text, Title, Tooltip } from '@mantine/core';
import { modals } from '@mantine/modals';
import { IconArrowLeft, IconCheck, IconClock, IconDots, IconEdit, IconFileTypePdf, IconHandStop, IconRefresh, IconTruckDelivery, IconX } from '@tabler/icons-react';
import { useNavigate, useParams } from 'react-router-dom';
import { api, openProtected } from '../api';
import { notifyError, notifyOk, useApi, useMasters, useRole } from '../data';
import { date, dateTime, itemName, money, qty } from '../format';
import type { StockRow, UniformRequest } from '../types';
import { Facts, REQUEST_LABELS, SizeChip, SlaBadge, StatusBadge } from '../components/ui';
import { ConfirmText } from '../components/Confirm';
import { DocumentTrail, LifecycleSteps } from '../components/Lifecycle';

export default function RequestView() {
  const { id } = useParams();
  const nav = useNavigate();
  const role = useRole();
  const { data: r, loading, setData } = useApi<UniformRequest>(`/requests/${id}`);
  // v4.1: the "In stock" column only for roles with stock.view
  const { data: stock } = useApi<StockRow[]>(role.canStock ? '/stock' : null);
  const { itemById, employeeById, reloadBadges } = useMasters();
  const [dialog, setDialog] = useState<'approve' | 'reject' | 'cancel' | 'accept' | null>(null);
  const [trailKey, setTrailKey] = useState(0);
  if (loading && !r) return <Skeleton h={420} radius="lg" />;
  if (!r) return <Text>Not found.</Text>;
  const avail = new Map((stock || []).map((s) => [s.id, s.available]));
  const open = ['Pending', 'Approved', 'Partial'].includes(r.status);
  const pctDone = r.requestedQty ? Math.round((r.fulfilledQty / r.requestedQty) * 100) : 0;
  const editable = !['Cancelled', 'Fulfilled', 'Rejected'].includes(r.status) && (role.canProcess || (role.canRaiseRequest && r.fulfilledQty === 0));
  const awaiting = r.status === 'Pending OM Approval';
  const canAccept = role.canProcess && !r.accepted && !awaiting && !['Cancelled', 'Rejected', 'Fulfilled'].includes(r.status);

  const act = async (kind: 'approve' | 'reject' | 'cancel' | 'accept', text: string) => {
    try {
      setData(await api(`/requests/${r.id}/${kind}`, { method: 'POST', body: kind === 'approve' || kind === 'accept' ? { remark: text } : { reason: text } }));
      reloadBadges();
      setTrailKey((k) => k + 1);
      notifyOk({ approve: 'Request approved', reject: 'Request rejected', cancel: 'Request cancelled', accept: 'Request accepted' }[kind]);
      setDialog(null);
    } catch (e) {
      notifyError(e);
    }
  };
  const reopen = () =>
    modals.openConfirmModal({
      title: `Reopen ${r.docNo}?`,
      children: <Text size="sm">The request becomes open again for the stores.</Text>,
      labels: { confirm: 'Reopen', cancel: 'Back' },
      onConfirm: async () => {
        try {
          setData(await api(`/requests/${r.id}/reopen`, { method: 'POST' }));
          reloadBadges();
        } catch (e) {
          notifyError(e);
        }
      },
    });
  const DIALOG = {
    approve: { title: `Approve ${r.docNo}?`, message: 'The stores get the request and the requester is told.', label: 'Remark (optional)', confirm: 'Approve', color: 'teal' },
    reject: { title: `Reject ${r.docNo}?`, message: 'The requester is told it is rejected, with your reason.', label: 'Reason for rejecting', confirm: 'Reject', color: 'red' },
    cancel: { title: `Cancel ${r.docNo}?`, message: 'The request is closed. DCs already issued stay as they are.', label: 'Reason (optional)', confirm: 'Cancel request', color: 'red' },
    accept: { title: `Accept ${r.docNo}?`, message: 'You take this request on; the dispatch target (Settings > SLA) starts now.', label: 'Remark for the site (optional)', confirm: 'Accept', color: 'teal' },
  } as const;
  const d = dialog ? DIALOG[dialog] : null;

  return (
    <>
      <Group mb="lg" justify="space-between">
        <Group gap="sm">
          <ActionIcon variant="default" size="lg" onClick={() => nav(-1)} aria-label="Back"><IconArrowLeft size={18} /></ActionIcon>
          <Box>
            <Group gap="xs">
              <Title order={2} fz={{ base: 20, sm: 26 }} ff="monospace">{r.docNo}</Title>
              <StatusBadge status={r.stage || r.status} size="lg" label={r.stage ? undefined : REQUEST_LABELS[r.status]} />
              {r.kind && r.kind !== 'Replenishment' && <Badge variant="outline" color="violet">{r.kind}</Badge>}
              <SlaBadge sla={r.sla} waitingOn={r.waitingOn} size="sm" />
            </Group>
            <Text size="sm" c="dimmed">{r.siteName}{r.joiningDate ? ` . joining ${date(r.joiningDate)}` : ''}</Text>
          </Box>
        </Group>
        <Group gap="xs">
          {awaiting && role.canApprove && <Button color="teal" leftSection={<IconCheck size={16} />} onClick={() => setDialog('approve')}>Approve</Button>}
          {awaiting && role.canApprove && <Button variant="light" color="red" leftSection={<IconX size={16} />} onClick={() => setDialog('reject')}>Reject</Button>}
          {canAccept && <Button color="teal" leftSection={<IconHandStop size={16} />} onClick={() => setDialog('accept')}>Accept</Button>}
          {open && role.canIssue && <Button leftSection={<IconTruckDelivery size={16} />} onClick={() => nav(`/new/Delivery?request=${r.id}`)}>Issue DC</Button>}
          <Button variant="default" leftSection={<IconFileTypePdf size={16} />} onClick={() => openProtected(`/requests/${r.id}/pdf`).catch((e) => notifyError(e, 'Could not open the PDF'))}>Slip</Button>
          {(editable || (r.status === 'Cancelled' && role.canProcess)) && (
            <Menu position="bottom-end" shadow="md">
              <Menu.Target><ActionIcon variant="default" size="lg" aria-label="More"><IconDots size={18} /></ActionIcon></Menu.Target>
              <Menu.Dropdown>
                {editable && <Menu.Item leftSection={<IconEdit size={16} />} onClick={() => nav(`/requests/${r.id}/edit`)}>Edit</Menu.Item>}
                {editable && <Menu.Item color="red" leftSection={<IconX size={16} />} onClick={() => setDialog('cancel')}>Cancel request</Menu.Item>}
                {r.status === 'Cancelled' && role.canProcess && <Menu.Item leftSection={<IconRefresh size={16} />} onClick={reopen}>Reopen</Menu.Item>}
              </Menu.Dropdown>
            </Menu>
          )}
        </Group>
      </Group>
      {awaiting && (
        <Alert color="orange" variant="light" mb="lg" icon={<IconClock size={18} />} title="Waiting for approval">
          Approval is mandatory for this customer ({r.approval?.source}). The stores can issue a DC once {r.opManager || 'an approver'} approves it.
        </Alert>
      )}
      {r.status === 'Rejected' && (
        <Alert color="red" variant="light" mb="lg" title={`Rejected by ${r.approval?.by} on ${dateTime(r.approval?.at)}`}>Reason: {r.approval?.reason}</Alert>
      )}
      {r.steps && <LifecycleSteps steps={r.steps} stage={r.stage} sla={r.sla} waitingOn={r.waitingOn} />}
      <ConfirmText
        opened={!!dialog}
        title={d?.title || ''}
        message={d?.message || ''}
        label={d?.label || ''}
        requireText={dialog === 'reject'}
        confirmLabel={d?.confirm || ''}
        color={d?.color || 'teal'}
        onCancel={() => setDialog(null)}
        onConfirm={(t) => act(dialog!, t)}
      />

      <Grid gutter="lg">
        <Grid.Col span={{ base: 12, lg: 4 }}>
          <Card p="lg">
            <Title order={5} mb="md">Details</Title>
            <Facts rows={[
              ['Date', date(r.date)], ['Type', r.kind || 'Replenishment'], ...(r.joiningDate ? [['Joining date', date(r.joiningDate)] as [string, any]] : []),
              ['Customer', r.customerName], ['Site', r.siteName], ['Contract', r.contractName], ['OP manager', r.opManager],
              ['Requester', [r.requesterName, r.requesterRole].filter(Boolean).join(' . ')], ['Requester e-mail', r.requesterEmail], ['Channel', [r.channel, r.reference].filter(Boolean).join(' . ')],
              ['Approval', r.approval?.required ? `${r.approval.state}${r.approval.by ? ` by ${r.approval.by}` : ''}` : 'Not required'],
              ...(r.approval?.at ? [['Approval date', dateTime(r.approval.at)] as [string, any]] : []),
              ...(r.approval?.remark ? [['Approval remark', r.approval.remark] as [string, any]] : []),
              ['Accepted', r.accepted ? `${r.accepted.by}, ${dateTime(r.accepted.at)}` : 'Not yet'],
              ...(r.cancelReason ? [['Cancel reason', r.cancelReason] as [string, any]] : []),
              ['Age', r.ageDays !== null && r.ageDays !== undefined ? `${r.ageDays} day${r.ageDays === 1 ? '' : 's'}` : 'Closed'],
            ]} />
            {r.remarks && <Text size="sm" mt="md" style={{ whiteSpace: 'pre-wrap' }}>{r.remarks}</Text>}
            <Text size="xs" c="dimmed" mt="md">Created by {r.createdBy} on {dateTime(r.createdAt)}</Text>
          </Card>
          <Card p={0} mt="lg">
            <Title order={5} p="md" pb="xs">Delivery challans ({r.deliveries.length})</Title>
            {r.deliveries.length ? (
              <Table highlightOnHover>
                <Table.Tbody>
                  {r.deliveries.map((dc) => (
                    <Table.Tr key={dc.id} className="row-click" onClick={() => nav(`/movement/${dc.id}`)}>
                      <Table.Td><Text size="sm" fw={600} ff="monospace">{dc.docNo}</Text><Text size="xs" c="dimmed">{date(dc.date)}</Text></Table.Td>
                      <Table.Td ta="right" className="num">{qty(dc.totalQty)} pcs</Table.Td>
                      <Table.Td><Tooltip label={dc.ack ? `Received ${date(dc.ack.date)}, confirmed by ${dc.ack.by}` : 'Not acknowledged by the site yet'}><span><StatusBadge status={dc.ack ? 'Acknowledged' : dc.status} /></span></Tooltip></Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            ) : (
              <Text size="sm" c="dimmed" ta="center" pb="lg">No DC issued yet.</Text>
            )}
          </Card>
        </Grid.Col>
        <Grid.Col span={{ base: 12, lg: 8 }}>
          <SimpleGrid cols={{ base: 2, sm: role.amounts ? 4 : 3 }} mb="md">
            {[['Requested', qty(r.requestedQty)], ['Issued', qty(r.fulfilledQty)], ['Pending', qty(r.remainingQty)], ...(role.amounts ? [['Value', money(r.amount)]] : [])].map(([l, v]) => (
              <Card key={l} p="md">
                <Text size="xs" c="dimmed" fw={600} tt="uppercase">{l}</Text>
                <Text fz={22} fw={700} className="num">{v}</Text>
              </Card>
            ))}
          </SimpleGrid>
          <Progress value={pctDone} size="sm" radius="xl" mb="lg" color={r.status === 'Fulfilled' ? 'teal' : 'cyan'} aria-label={`${pctDone}% issued`} />
          <Card p={0}>
            <Table.ScrollContainer minWidth={560}>
              <Table>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Item</Table.Th>
                    <Table.Th>Size</Table.Th>
                    {r.lines.some((l) => l.employeeId) && <Table.Th>Employee</Table.Th>}
                    <Table.Th ta="right">Requested</Table.Th>
                    <Table.Th ta="right">Issued</Table.Th>
                    <Table.Th ta="right">Pending</Table.Th>
                    {stock && <Table.Th ta="right">In stock</Table.Th>}
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {r.lines.map((l, i) => {
                    const it = itemById.get(l.itemId);
                    const a = avail.get(l.itemId) ?? 0;
                    return (
                      <Table.Tr key={`${l.itemId}-${l.employeeId || i}`}>
                        <Table.Td><Text size="sm" fw={500}>{itemName(it)}</Text></Table.Td>
                        <Table.Td><SizeChip size={it?.size} /></Table.Td>
                        {r.lines.some((x) => x.employeeId) && <Table.Td><Text size="sm">{l.employeeId ? employeeById.get(l.employeeId)?.name || '' : ''}</Text></Table.Td>}
                        <Table.Td ta="right" className="num">{l.qty}</Table.Td>
                        <Table.Td ta="right" className="num"><Text size="sm" c="teal">{l.fulfilled}</Text></Table.Td>
                        <Table.Td ta="right" className="num"><Text size="sm" fw={600} c={l.remaining ? 'orange' : 'dimmed'}>{l.remaining}</Text></Table.Td>
                        {stock && <Table.Td ta="right" className="num"><Text size="sm" c={(l.remaining || 0) > a ? 'red' : 'dimmed'}>{a}</Text></Table.Td>}
                      </Table.Tr>
                    );
                  })}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          </Card>
          <DocumentTrail kind="request" id={r.id} reloadKey={trailKey} />
        </Grid.Col>
      </Grid>
    </>
  );
}
