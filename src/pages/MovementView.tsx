import { useState } from 'react';
import { ActionIcon, Alert, Anchor, Badge, Box, Button, Card, Checkbox, Divider, Grid, Group, Menu, Modal, NumberInput, Progress, Select, SimpleGrid, Skeleton, Stack, Stepper, Table, Text, Textarea, TextInput, Title, Tooltip } from '@mantine/core';
import { DatePickerInput } from '@mantine/dates';
import { modals } from '@mantine/modals';
import { IconArrowLeft, IconBellRinging, IconCheck, IconChevronDown, IconCircleCheck, IconDots, IconEdit, IconFileTypePdf, IconMail, IconPackageImport, IconPrinter, IconSend, IconTrash, IconTruck, IconX } from '@tabler/icons-react';
import { useNavigate, useParams } from 'react-router-dom';
import dayjs from 'dayjs';
import { api, openProtected } from '../api';
import { notifyError, notifyOk, useApi, useMasters, useRole } from '../data';
import { date, dateTime, itemName, money, qty, today } from '../format';
import type { Mail, Movement } from '../types';
import { Facts, SizeChip, SlaBadge, StatusBadge, TypeBadge } from '../components/ui';
import PrintDoc, { printDocument } from '../components/PrintDoc';
import { DocumentTrail, LifecycleSteps, UploadButton } from '../components/Lifecycle';

/** the site confirms it received the DC: date, who received it, remarks, the signed copy */
function AckModal({ m, opened, onClose, onSaved }: { m: Movement; opened: boolean; onClose: () => void; onSaved: (m: Movement) => void }) {
  const [d, setD] = useState<string | null>(today());
  const [receivedBy, setReceivedBy] = useState('');
  const [remarks, setRemarks] = useState('');
  const [shortage, setShortage] = useState(false);
  const [docs, setDocs] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const role = useRole();
  const save = async () => {
    setBusy(true);
    try {
      const r = await api<Movement>(`/movements/${m.id}/acknowledge`, { method: 'POST', body: { date: dayjs(d).format('YYYY-MM-DD'), receivedBy, remarks, shortage, documentIds: docs.map((x) => x.id) } });
      notifyOk(`${m.docNo} acknowledged`, 'The stores and the requester can see the receipt.');
      onSaved(r);
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal opened={opened} onClose={onClose} title={<Text fw={700}>Acknowledge receipt of {m.docNo}</Text>}>
      <Stack>
        <Text size="sm" c="dimmed">Confirm the site received these {m.totalQty} pieces. Attach the signed challan or a photo if you have it.</Text>
        <DatePickerInput label="Received on" value={d} onChange={setD} valueFormat="DD MMM YYYY" maxDate={today()} minDate={m.date} required />
        <TextInput label="Received by" placeholder="Name at the site" value={receivedBy} onChange={(e) => setReceivedBy(e.currentTarget.value)} />
        <Checkbox label="There is a shortage or damage (explain below)" checked={shortage} onChange={(e) => setShortage(e.currentTarget.checked)} />
        <Textarea label="Remarks" autosize minRows={2} value={remarks} onChange={(e) => setRemarks(e.currentTarget.value)} required={shortage} />
        {role.canUpload && (
          <Group gap="xs">
            <UploadButton refKind="movement" refId={m.id} label="Attach signed DC / photo" defaultLabel="Signed DC" onDone={(doc) => setDocs((x) => [...x, doc])} />
            {docs.map((x) => <Badge key={x.id} variant="light" color="grape">{x.name}</Badge>)}
          </Group>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>Cancel</Button>
          <Button color="teal" leftSection={<IconCircleCheck size={16} />} onClick={save} loading={busy} disabled={!d || (shortage && remarks.trim().length < 3)}>Acknowledge</Button>
        </Group>
      </Stack>
    </Modal>
  );
}

export default function MovementView() {
  const { id } = useParams();
  const nav = useNavigate();
  const { data: m, loading, setData } = useApi<Movement>(`/movements/${id}`);
  const { itemById, siteById, vendorById, employeeById, reloadBadges, settings } = useMasters();
  const role = useRole();
  const [grnOpen, setGrnOpen] = useState(false);
  const [ackOpen, setAckOpen] = useState(false);
  const [trailKey, setTrailKey] = useState(0);
  const [cond, setCond] = useState<string>('Reusable');

  if (loading && !m) return <Skeleton h={420} radius="lg" />;
  if (!m) return <Text>Not found.</Text>;
  const refresh = (r: Movement) => {
    setData(r);
    reloadBadges();
    setTrailKey((k) => k + 1);
  };

  const setStatus = async (status: string, extra: any = {}) => {
    try {
      refresh(await api<Movement>(`/movements/${m.id}/status`, { method: 'PATCH', body: { status, ...extra } }));
      notifyOk(`Marked as ${status.toLowerCase()}`);
    } catch (e) {
      notifyError(e, 'Could not update status');
    }
  };
  const confirmCancel = () =>
    modals.openConfirmModal({
      title: `Cancel ${m.docNo}?`,
      children: <Text size="sm">The document stays in history, but it no longer affects stock{m.requestId ? ' and its quantities go back to the request as pending' : ''}. You cannot undo this from the app.</Text>,
      labels: { confirm: 'Cancel document', cancel: 'Keep' },
      confirmProps: { color: 'red' },
      onConfirm: () => setStatus('Cancelled'),
    });
  const removeGrn = (grnNo: string) =>
    modals.openConfirmModal({
      title: `Remove goods receipt ${grnNo}?`,
      children: <Text size="sm">The received quantities are taken out of stock again.</Text>,
      labels: { confirm: 'Remove receipt', cancel: 'Keep' },
      confirmProps: { color: 'red' },
      onConfirm: async () => {
        try {
          refresh(await api<Movement>(`/movements/${m.id}/receipts/${encodeURIComponent(grnNo)}`, { method: 'DELETE' }));
          notifyOk('Receipt removed');
        } catch (e) {
          notifyError(e);
        }
      },
    });
  const mailVendor = async () => {
    try {
      const ml = await api<Mail>(`/movements/${m.id}/mail-vendor`, { method: 'POST' });
      reloadBadges();
      if (ml.status === 'Sent' || ml.status === 'Queued') {
        notifyOk('PO mail sent to the vendor');
        refresh(await api<Movement>(`/movements/${m.id}`));
      } else nav(`/outbox?mail=${ml.id}`);
    } catch (e) {
      notifyError(e, 'Could not prepare the mail');
    }
  };
  const chaseAck = async () => {
    try {
      const ml = await api<Mail>(`/movements/${m.id}/remind-ack`, { method: 'POST' });
      notifyOk('Reminder prepared', ml.status === 'Sent' || ml.status === 'Queued' ? `Sent to ${ml.to.join(', ')}` : 'It waits in the Outbox.');
      setTrailKey((k) => k + 1);
    } catch (e) {
      notifyError(e);
    }
  };
  const pdf = (variant?: string) => openProtected(`/movements/${m.id}/pdf`, variant ? { variant } : {}).catch((e) => notifyError(e, 'Could not open PDF'));

  const site = m.siteId ? siteById.get(m.siteId) : undefined;
  const contract = site?.contracts?.find((c) => c.code === m.contractCode);
  const party = m.type === 'Purchase' ? vendorById.get(m.vendorId!)?.name : m.type === 'Adjustment' ? m.reason : site?.name;
  const cancelled = m.status === 'Cancelled';
  const lines = m.lines.map((l) => ({ ...l, item: itemById.get(l.itemId) }));
  const isPO = m.type === 'Purchase';
  const isDC = m.type === 'Delivery';
  const canReceive = isPO && role.canReceive && (m.status === 'Ordered' || m.status === 'Partial');
  const canWrite = isDC ? role.canIssue : isPO ? role.canPurchase : m.type === 'Return' ? role.can('returns.receive') || (m.status === 'Pending' && role.can('returns.create')) : role.can('adjustments.create');
  const canAck = isDC && ['Dispatched', 'Delivered'].includes(m.status) && !m.ack && (role.canAcknowledge || role.canIssue);
  const threshold = settings.dc?.ewayThreshold ?? 50000;
  const money_ = (v: any) => (role.amounts ? money(v) : '');

  const fields: [string, any][] = [['Date', date(m.date)]];
  if (isDC || m.type === 'Return') {
    fields.push(
      ['Customer', site?.customerName],
      ['Site', site ? (role.canIssue ? <Anchor key="s" size="sm" onClick={() => nav(`/deliveries?party=${site.id}`)}>{site.name}</Anchor> : site.name) : party],
      ['Contract', contract ? `${contract.name}` : m.contractCode],
      ['OP manager', m.opManager],
      [m.type === 'Return' ? 'Returned by' : 'Requested by', [m.requesterName, m.requesterRole].filter(Boolean).join(' . ')],
    );
  }
  if (m.requestId) fields.push(['Request', <Anchor key="r" size="sm" onClick={() => nav(`/requests/${m.requestId}`)}>{m.requestDocNo || 'Open request'}</Anchor>]);
  if (isDC) {
    fields.push(['Delivery mode', m.deliveryMode], ['Transporter', m.transporter], ['Vehicle no', m.vehicleNo]);
    if (m.courierId) fields.push(['Courier / AWB', m.courierId]);
    if (role.amounts) fields.push(['E-way bill', m.ewayBillNo || (m.totalAmount > threshold ? <Badge key="e" color="orange" variant="light">Needed: value above {money(threshold)}</Badge> : 'Not needed')]);
    if (m.porterCost && role.amounts) fields.push(['Porter cost', money(m.porterCost)]);
    if (m.dispatchedAt) fields.push(['Dispatched', `${dateTime(m.dispatchedAt)}${m.dispatchedBy ? ` by ${m.dispatchedBy}` : ''}`]);
    if (m.deliveredOn) fields.push(['Delivered on', date(m.deliveredOn)]);
  }
  if (m.type === 'Return') fields.push(['Condition', <StatusBadge key="c" status={m.condition || 'Reusable'} />], ['Reason', m.reason]);
  if (isPO) {
    fields.push(['Vendor', party], ['Vendor invoice / ref', m.invoiceNo], ['Expected delivery', date(m.expectedDate)]);
    if (m.receivedOn) fields.push(['Fully received on', date(m.receivedOn)]);
  }
  if (m.type === 'Adjustment') fields.push(['Reason', m.reason]);
  if (m.externalNo) fields.push(['Antigravity no', m.externalNo]);

  const recPct = isPO && m.totalQty ? Math.round(((m.receivedQty || 0) / m.totalQty) * 100) : 0;
  const empCol = isDC || m.type === 'Return';

  return (
    <>
      <PrintDoc m={m} withValue={role.amounts && settings.dc?.showAmount !== false} />
      <Box className="screen-only">
        <Group mb="lg" justify="space-between" className="no-print">
          <Group gap="sm">
            <ActionIcon variant="default" size="lg" onClick={() => nav(-1)} aria-label="Back"><IconArrowLeft size={18} /></ActionIcon>
            <Box>
              <Group gap="xs">
                <Title order={2} fz={{ base: 20, sm: 26 }} ff="monospace">{m.docNo}</Title>
                <StatusBadge status={m.ack ? 'Acknowledged' : m.status} size="lg" />
                {m.source === 'antigravity' && <Badge variant="outline" color="grape">Imported</Badge>}
                <SlaBadge sla={m.lifecycle?.sla} size="sm" />
              </Group>
              <Group gap={6} mt={2}>
                <TypeBadge type={m.type} />
                <Text size="sm" c="dimmed">{party}</Text>
              </Group>
            </Box>
          </Group>
          <Group gap="xs">
            {role.canIssue && isDC && m.status === 'Pending' && <Button leftSection={<IconTruck size={16} />} onClick={() => setStatus('Dispatched')}>Dispatch</Button>}
            {role.canIssue && isDC && (m.status === 'Pending' || m.status === 'Dispatched') && !m.ack && (
              <Button variant={m.status === 'Pending' ? 'default' : 'filled'} leftSection={<IconCheck size={16} />} onClick={() => setStatus('Delivered')}>Mark delivered</Button>
            )}
            {canAck && <Button color="teal" leftSection={<IconCircleCheck size={16} />} onClick={() => setAckOpen(true)}>{role.canAcknowledge ? 'Acknowledge receipt' : 'Record site receipt'}</Button>}
            {canAck && role.canIssue && <Tooltip label="Mail the site to acknowledge"><Button variant="default" leftSection={<IconBellRinging size={16} />} onClick={chaseAck}>Chase</Button></Tooltip>}
            {m.type === 'Return' && m.status === 'Pending' && role.can('returns.receive') && (
              <Group gap={4}>
                <Select size="sm" w={120} data={['Reusable', 'Damaged']} value={cond} onChange={(v) => setCond(v || 'Reusable')} aria-label="Condition" />
                <Button leftSection={<IconPackageImport size={16} />} onClick={() => setStatus('Received', { condition: cond })}>Receive return</Button>
              </Group>
            )}
            {role.canPurchase && isPO && m.status !== 'Cancelled' && m.status !== 'Received' && (
              <Button leftSection={<IconMail size={16} />} variant={m.status === 'Draft' ? 'filled' : 'default'} onClick={mailVendor}>{m.mailedAt ? 'Mail vendor again' : 'Mail PO to vendor'}</Button>
            )}
            {role.canPurchase && isPO && m.status === 'Draft' && <Button variant="default" leftSection={<IconSend size={16} />} onClick={() => modals.openConfirmModal({ title: `Mark ${m.docNo} as ordered?`, children: <Text size="sm">Use this when the order was sent to the vendor outside the app.</Text>, labels: { confirm: 'Mark ordered', cancel: 'Back' }, onConfirm: () => setStatus('Ordered') })}>Mark ordered</Button>}
            {canReceive && <Button leftSection={<IconPackageImport size={16} />} onClick={() => setGrnOpen(true)}>Receive (GRN)</Button>}
            {isDC ? (
              role.amounts ? (
                <Menu position="bottom-end" shadow="md">
                  <Menu.Target><Button variant="default" leftSection={<IconFileTypePdf size={16} />} rightSection={<IconChevronDown size={14} />}>DC PDF</Button></Menu.Target>
                  <Menu.Dropdown>
                    <Menu.Item onClick={() => pdf('value')}>With value (transport / audit copy)</Menu.Item>
                    <Menu.Item onClick={() => pdf('site')}>Without value (site copy)</Menu.Item>
                  </Menu.Dropdown>
                </Menu>
              ) : <Button variant="default" leftSection={<IconFileTypePdf size={16} />} onClick={() => pdf('site')}>DC PDF</Button>
            ) : (isPO || m.type === 'Return') && <Button variant="default" leftSection={<IconFileTypePdf size={16} />} onClick={() => pdf()}>{isPO ? 'PO' : 'Return note'} PDF</Button>}
            <Button variant="default" leftSection={<IconPrinter size={16} />} onClick={printDocument}>Print</Button>
            {!cancelled && canWrite && !m.ack && (
              <Menu position="bottom-end" shadow="md">
                <Menu.Target>
                  <ActionIcon variant="default" size="lg" aria-label="More"><IconDots size={18} /></ActionIcon>
                </Menu.Target>
                <Menu.Dropdown>
                  <Menu.Item leftSection={<IconEdit size={16} />} onClick={() => nav(`/movement/${m.id}/edit`)}>Edit</Menu.Item>
                  {canReceive && <Menu.Item leftSection={<IconCheck size={16} />} onClick={() => setStatus('Received')}>Receive everything pending</Menu.Item>}
                  <Menu.Item color="red" leftSection={<IconX size={16} />} onClick={confirmCancel}>Cancel document</Menu.Item>
                </Menu.Dropdown>
              </Menu>
            )}
          </Group>
        </Group>

        {isPO && m.steps && <PoSteps steps={m.steps} />}
        {!isPO && m.lifecycle?.steps && m.type !== 'Adjustment' && <LifecycleSteps steps={m.lifecycle.steps} stage={m.ack ? 'Acknowledged' : m.lifecycle.stage} sla={m.lifecycle.sla} />}
        {m.ack && (
          <Alert color="green" variant="light" mb="lg" icon={<IconCircleCheck size={18} />} title={`Received at site on ${date(m.ack.date)}${m.ack.receivedBy ? ` by ${m.ack.receivedBy}` : ''}`}>
            Confirmed in the app by {m.ack.by} on {dateTime(m.ack.at)}{m.ack.onBehalf ? ' (recorded by the stores on behalf of the site)' : ''}.{m.ack.remarks ? ` ${m.ack.remarks}` : ''}{m.ack.shortage ? ' Shortage or damage reported.' : ''}
          </Alert>
        )}
        {isDC && m.dispatchedAt && !m.ack && (
          <Alert color="blue" variant="light" mb="lg" icon={<IconMail size={18} />}>
            Dispatched {dateTime(m.dispatchedAt)}. A dispatch notice with the DC {m.mails?.find((x) => x.type === 'dispatch')?.status === 'Sent' ? 'was sent' : 'is in the Outbox'} for the requester, the OP manager and the site. Waiting for the site to acknowledge receipt.
          </Alert>
        )}
        <Grid gutter="lg">
          <Grid.Col span={{ base: 12, lg: 4 }}>
            <Card p="lg">
              <Title order={5} mb="md">Details</Title>
              <Facts rows={fields} />
              {m.remarks && (
                <>
                  <Divider my="sm" />
                  <Text size="sm" c="dimmed">Remarks</Text>
                  <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>{m.remarks}</Text>
                </>
              )}
              <Divider my="sm" />
              <Text size="xs" c="dimmed">
                Created by {m.createdBy} on {dateTime(m.createdAt)}
                {m.updatedBy ? ` . Updated by ${m.updatedBy} on ${dateTime(m.updatedAt)}` : ''}
              </Text>
            </Card>
          </Grid.Col>
          <Grid.Col span={{ base: 12, lg: 8 }}>
            <SimpleGrid cols={{ base: 2, sm: (isPO ? 3 : 2) + (role.amounts ? 1 : 0) }} mb="lg">
              {[
                ['Lines', lines.length],
                [isPO ? 'Ordered' : 'Pieces', qty(Math.abs(m.totalQty))],
                ...(isPO ? [['Received', `${qty(m.receivedQty || 0)} (${recPct}%)`]] : []),
                ...(role.amounts ? [['Value', money(Math.abs(m.totalAmount))]] : []),
              ].map(([l, v]) => (
                <Card key={l as string} p="md">
                  <Text size="xs" c="dimmed" fw={600} tt="uppercase">{l}</Text>
                  <Text fz={22} fw={700} className="num">{v}</Text>
                </Card>
              ))}
            </SimpleGrid>
            {isPO && m.status !== 'Draft' && <Progress value={recPct} color={recPct >= 100 ? 'teal' : 'cyan'} size="sm" radius="xl" mb="lg" />}
            <Card p={0}>
              <Table.ScrollContainer minWidth={560}>
                <Table>
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th>Item</Table.Th>
                      <Table.Th>Size</Table.Th>
                      {isDC && <Table.Th>HSN</Table.Th>}
                      {empCol && <Table.Th>Employee</Table.Th>}
                      <Table.Th ta="right">Qty</Table.Th>
                      {isPO && <Table.Th ta="right">Received</Table.Th>}
                      {isPO && <Table.Th ta="right">Pending</Table.Th>}
                      {role.amounts && <Table.Th ta="right">Rate</Table.Th>}
                      {role.amounts && <Table.Th ta="right">Amount</Table.Th>}
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {lines.map((l, i) => (
                      <Table.Tr key={i}>
                        <Table.Td>
                          <Text size="sm" fw={500}>{itemName(l.item)}</Text>
                          <Text size="xs" c="dimmed">{l.item?.sku}</Text>
                        </Table.Td>
                        <Table.Td><SizeChip size={l.item?.size} /></Table.Td>
                        {isDC && <Table.Td><Text size="xs" c="dimmed">{l.item?.hsn}</Text></Table.Td>}
                        {empCol && (
                          <Table.Td>
                            {l.employeeId ? (
                              role.canEmployees ? <Text size="sm" className="row-click" c="indigo" onClick={() => nav(`/employees/${l.employeeId}`)}>{employeeById.get(l.employeeId)?.name}</Text> : <Text size="sm">{employeeById.get(l.employeeId)?.name}</Text>
                            ) : (
                              <Text size="sm" c="dimmed">Site stock</Text>
                            )}
                          </Table.Td>
                        )}
                        <Table.Td ta="right" className="num"><Text size="sm" fw={600} c={Number(l.qty) < 0 ? 'red' : undefined}>{l.qty}</Text></Table.Td>
                        {isPO && <Table.Td ta="right" className="num"><Text size="sm" c="teal">{l.received || 0}</Text></Table.Td>}
                        {isPO && <Table.Td ta="right" className="num"><Text size="sm" c={l.pending ? 'orange' : 'dimmed'}>{l.pending || 0}</Text></Table.Td>}
                        {role.amounts && <Table.Td ta="right" className="num">{money_(l.unitPrice)}</Table.Td>}
                        {role.amounts && <Table.Td ta="right" className="num">{money_(Number(l.qty) * l.unitPrice)}</Table.Td>}
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                  <Table.Tfoot>
                    <Table.Tr>
                      <Table.Th colSpan={2 + (isDC ? 1 : 0) + (empCol ? 1 : 0)}>Total</Table.Th>
                      <Table.Th ta="right" className="num">{qty(m.totalQty)}</Table.Th>
                      {isPO && <Table.Th ta="right" className="num">{qty(m.receivedQty || 0)}</Table.Th>}
                      {isPO && <Table.Th ta="right" className="num">{qty(m.totalQty - (m.receivedQty || 0))}</Table.Th>}
                      {role.amounts && <Table.Th />}
                      {role.amounts && <Table.Th ta="right" className="num">{money(m.totalAmount)}</Table.Th>}
                    </Table.Tr>
                  </Table.Tfoot>
                </Table>
              </Table.ScrollContainer>
            </Card>

            {isPO && (
              <Card p={0} mt="lg">
                <Group justify="space-between" p="md" pb="xs">
                  <Title order={5}>Goods receipts ({m.receipts?.length || 0})</Title>
                  {canReceive && <Button size="xs" variant="light" leftSection={<IconPackageImport size={14} />} onClick={() => setGrnOpen(true)}>Receive (GRN)</Button>}
                </Group>
                {m.receipts?.length ? (
                  <Table>
                    <Table.Thead>
                      <Table.Tr>
                        <Table.Th>GRN no</Table.Th>
                        <Table.Th>Date</Table.Th>
                        <Table.Th>Items</Table.Th>
                        <Table.Th ta="right">Qty</Table.Th>
                        <Table.Th>By</Table.Th>
                        <Table.Th w={80} />
                      </Table.Tr>
                    </Table.Thead>
                    <Table.Tbody>
                      {m.receipts.map((g) => (
                        <Table.Tr key={g.grnNo}>
                          <Table.Td><Text size="sm" fw={600} ff="monospace">{g.grnNo}</Text>{g.externalNo && <Text size="xs" c="dimmed">{g.externalNo}</Text>}</Table.Td>
                          <Table.Td>{date(g.date)}</Table.Td>
                          <Table.Td>
                            <Tooltip multiline w={280} label={g.lines.map((l) => `${itemName(itemById.get(l.itemId))} ${itemById.get(l.itemId)?.size}: ${l.qty}`).join('\n')} style={{ whiteSpace: 'pre-line' }}>
                              <Text size="sm" c="dimmed">{g.lines.length} SKUs{g.remarks ? ` . ${g.remarks}` : ''}</Text>
                            </Tooltip>
                          </Table.Td>
                          <Table.Td ta="right" className="num">{qty(g.lines.reduce((a, l) => a + l.qty, 0))}</Table.Td>
                          <Table.Td><Text size="sm" c="dimmed">{g.by}</Text></Table.Td>
                          <Table.Td>
                            <Group gap={2} wrap="nowrap">
                              <Tooltip label="GRN PDF"><ActionIcon variant="subtle" onClick={() => openProtected(`/movements/${m.id}/grn/${encodeURIComponent(g.grnNo)}/pdf`).catch((e) => notifyError(e))} aria-label="GRN PDF"><IconFileTypePdf size={15} /></ActionIcon></Tooltip>
                              {!cancelled && role.canReceive && <ActionIcon variant="subtle" color="red" onClick={() => removeGrn(g.grnNo)} aria-label="Remove receipt"><IconTrash size={15} /></ActionIcon>}
                            </Group>
                          </Table.Td>
                        </Table.Tr>
                      ))}
                    </Table.Tbody>
                  </Table>
                ) : (
                  <Text size="sm" c="dimmed" ta="center" py="lg">{m.status === 'Draft' ? 'Mark the order as Ordered, then receive goods against it.' : 'Nothing received yet. Ordered quantities do not add stock until a GRN is recorded.'}</Text>
                )}
              </Card>
            )}
            <DocumentTrail kind="movement" id={m.id} reloadKey={trailKey} />
          </Grid.Col>
        </Grid>
      </Box>
      {isPO && <GrnModal m={m} opened={grnOpen} onClose={() => setGrnOpen(false)} onSaved={(r) => { refresh(r); setGrnOpen(false); }} />}
      {isDC && <AckModal m={m} opened={ackOpen} onClose={() => setAckOpen(false)} onSaved={(r) => { refresh(r); setAckOpen(false); }} />}
    </>
  );
}

export function PoSteps({ steps }: { steps: NonNullable<Movement['steps']> }) {
  const active = steps.findIndex((s) => !s.done);
  return (
    <Card p="md" mb="lg">
      <Stepper active={active < 0 ? steps.length : active} size="sm" color={steps[0]?.cancelled ? 'gray' : 'teal'} allowNextStepsSelect={false} styles={{ stepDescription: { maxWidth: 160 } }}>
        {steps.map((s) => (
          <Stepper.Step key={s.key} label={s.label} description={`${s.detail}${s.at ? ` . ${date(s.at)}` : ''}`} completedIcon={<IconCheck size={14} />} />
        ))}
      </Stepper>
    </Card>
  );
}

function GrnModal({ m, opened, onClose, onSaved }: { m: Movement; opened: boolean; onClose: () => void; onSaved: (m: Movement) => void }) {
  const { itemById } = useMasters();
  const [d, setD] = useState<any>(today());
  const [q, setQ] = useState<Record<string, number | ''>>({});
  const [remarks, setRemarks] = useState('');
  const [invoice, setInvoice] = useState(m.invoiceNo || '');
  const [saving, setSaving] = useState(false);
  const pending = m.lines.filter((l) => (l.pending || 0) > 0);
  const total: number = Object.values(q).reduce<number>((a, v) => a + (Number(v) || 0), 0);
  const fillAll = () => setQ(Object.fromEntries(pending.map((l) => [l.itemId, l.pending || 0])));
  const save = async () => {
    setSaving(true);
    try {
      const r = await api<Movement>(`/movements/${m.id}/receive`, { method: 'POST', body: { date: dayjs(d).format('YYYY-MM-DD'), remarks, invoiceNo: invoice, lines: Object.entries(q).map(([itemId, qty]) => ({ itemId, qty: Number(qty) || 0 })) } });
      notifyOk(`Goods receipt ${r.receipts?.[r.receipts.length - 1]?.grnNo} saved`, `Order is now ${r.status.toLowerCase()}`);
      setQ({});
      onSaved(r);
    } catch (e) {
      notifyError(e);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal opened={opened} onClose={onClose} title={<Text fw={700}>Receive goods against {m.docNo}</Text>} size="lg">
      <Stack>
        <SimpleGrid cols={{ base: 1, sm: 3 }}>
          <DatePickerInput label="GRN date" value={d} onChange={setD} valueFormat="DD MMM YYYY" maxDate={new Date()} />
          <TextInput label="Vendor invoice / DC no" value={invoice} onChange={(e) => setInvoice(e.currentTarget.value)} />
          <TextInput label="Remarks" value={remarks} onChange={(e) => setRemarks(e.currentTarget.value)} />
        </SimpleGrid>
        <Group justify="space-between">
          <Text size="sm" c="dimmed">Enter what arrived. Leave blank what did not.</Text>
          <Button size="xs" variant="subtle" onClick={fillAll}>Fill all pending</Button>
        </Group>
        <Table.ScrollContainer minWidth={480} mah={380}>
          <Table stickyHeader verticalSpacing={4}>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Item</Table.Th>
                <Table.Th>Size</Table.Th>
                <Table.Th ta="right">Ordered</Table.Th>
                <Table.Th ta="right">Pending</Table.Th>
                <Table.Th w={110}>Receiving</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {pending.map((l) => {
                const it = itemById.get(l.itemId);
                const over = Number(q[l.itemId]) > (l.pending || 0);
                return (
                  <Table.Tr key={l.itemId}>
                    <Table.Td><Text size="sm">{itemName(it)}</Text></Table.Td>
                    <Table.Td><Text size="sm" fw={700}>{it?.size}</Text></Table.Td>
                    <Table.Td ta="right" className="num">{l.qty}</Table.Td>
                    <Table.Td ta="right" className="num">{l.pending}</Table.Td>
                    <Table.Td><NumberInput size="xs" min={0} max={l.pending} hideControls value={q[l.itemId] ?? ''} onChange={(v) => setQ((x) => ({ ...x, [l.itemId]: v as any }))} error={over} /></Table.Td>
                  </Table.Tr>
                );
              })}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
        <Group justify="space-between">
          <Text size="sm" fw={600} className="num">{qty(total)} pcs receiving</Text>
          <Group>
            <Button variant="default" onClick={onClose}>Cancel</Button>
            <Button onClick={save} loading={saving} disabled={!total}>Save GRN</Button>
          </Group>
        </Group>
      </Stack>
    </Modal>
  );
}
