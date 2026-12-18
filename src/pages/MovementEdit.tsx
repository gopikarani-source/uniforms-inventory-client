import { useMemo, useState } from 'react';
import {
  ActionIcon, Alert, Anchor, Badge, Box, Button, Card, Collapse, Grid, Group, NumberInput, SegmentedControl, Select, SimpleGrid, Skeleton, Stack, Table, Text, TextInput, Textarea, Title,
} from '@mantine/core';
import { DatePickerInput } from '@mantine/dates';
import { IconAlertCircle, IconArrowLeft, IconChevronDown, IconChevronUp, IconClipboardList, IconTrash } from '@tabler/icons-react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import dayjs from 'dayjs';
import { api } from '../api';
import { notifyError, notifyOk, useApi, useMasters, useRole } from '../data';
import { itemName, money, qty, today } from '../format';
import type { Movement, MovementType, StockRow, UniformRequest } from '../types';
import { META } from './Movements';
import Hierarchy from '../components/Hierarchy';
import SizeMatrix, { type QtyMap } from '../components/SizeMatrix';

export const REQUEST_SOURCES = ['Mail', 'WhatsApp', 'Direct', 'Phone', 'Portal'];
export const REQUESTER_ROLES = [
  'FM',
  'Supervisor',
  'Shift Incharge / Supervisor',
  'Site Manager',
  'Operations Manager',
  'Help Desk',
  'HR',
  'HR Recruiter',
  'Admin',
  'Client',
];
const DELIVERY_MODES = ['Courier', 'Porter', 'By Hand', 'Direct', 'Parcel', 'Registered post', 'Portal'];
const ADJ_REASONS = ['Opening stock', 'Physical count', 'Found', 'Damaged / write-off', 'Lost', 'Correction'];
const RETURN_REASONS = ['Employee left', 'Wrong size', 'Site closed', 'Damaged in use', 'Excess issued', 'Other'];

export default function MovementEdit() {
  const params = useParams();
  const [search] = useSearchParams();
  const editingId = params.id;
  const requestId = search.get('request');
  const { data: existing, loading: loadingExisting } = useApi<Movement>(editingId ? `/movements/${editingId}` : null);
  const { data: request, loading: loadingRequest } = useApi<UniformRequest>(!editingId && requestId ? `/requests/${requestId}` : null);
  const type = (existing?.type || params.type) as MovementType;
  if (editingId && (loadingExisting || !existing)) return <Skeleton h={480} radius="lg" />;
  if (requestId && !editingId && (loadingRequest || !request)) return <Skeleton h={480} radius="lg" />;
  if (!META[type]) return <Text>Unknown type</Text>;
  // v4.3.0: ?items=ITEMID:QTY,ITEMID:QTY prefills the lines (Stock page > selection > Raise PO)
  const prefill: Record<string, number> = {};
  for (const p of (search.get('items') || '').split(',').filter(Boolean)) { const [id, n] = p.split(':'); if (id) prefill[id] = Math.max(0, Number(n) || 0); }
  return <Form key={editingId || type + (requestId || '')} type={type} existing={existing || null} request={request || null} prefill={prefill} />;
}

interface Meta { employeeId?: string | null; unitPrice: number }

function Form({ type, existing, request, prefill = {} }: { type: MovementType; existing: Movement | null; request: UniformRequest | null; prefill?: Record<string, number> }) {
  const nav = useNavigate();
  const meta = META[type];
  const { items, vendors, employees, itemById, reloadBadges, settings } = useMasters();
  const role = useRole();
  // a site raising a return (no stores permissions) sees no stock and no prices
  const siteReturn = type === 'Return' && !role.can('returns.receive');
  // v4.1: stock figures only for roles with stock.view; others enter quantities and the server checks the stock
  const { data: stock } = useApi<StockRow[]>(role.canStock ? '/stock' : null);
  const amounts = role.amounts;
  const priceEditable = role.canPrice;
  const received = existing?.type === 'Purchase' && (existing.receipts?.length || 0) > 0;

  const [h, setH] = useState<any>(() => {
    if (existing) return { ...existing };
    const base: any = {
      type,
      date: today(),
      status: { Delivery: 'Pending', Return: 'Received', Purchase: 'Ordered', Adjustment: 'Posted' }[type],
      requestSource: type === 'Delivery' ? 'Mail' : undefined,
      deliveryMode: type === 'Delivery' ? 'By Hand' : undefined,
      condition: type === 'Return' ? 'Reusable' : undefined,
      reason: type === 'Adjustment' ? 'Opening stock' : undefined,
    };
    if (request) {
      Object.assign(base, {
        requestId: request.id, siteId: request.siteId, customerCode: request.customerCode, contractCode: request.contractCode, opManager: request.opManager,
        requesterName: request.requesterName, requesterRole: request.requesterRole, requesterEmail: request.requesterEmail, requestSource: request.channel || 'Mail', reference: request.docNo,
      });
    }
    return base;
  });
  const [direction, setDirection] = useState<'in' | 'out'>(() => (existing && existing.lines.some((l) => Number(l.qty) < 0) ? 'out' : 'in'));
  const splitExisting = useMemo(() => {
    const counts = new Map<string, number>();
    for (const l of existing?.lines || []) counts.set(l.itemId, (counts.get(l.itemId) || 0) + 1);
    return new Set([...counts.entries()].filter(([, n]) => n > 1).map(([id]) => id));
  }, [existing]);
  // one line per SKU in the size matrix; preserves multi-employee split lines when SKU total qty is unchanged
  const [qtys, setQtys] = useState<QtyMap>(() => {
    const m: QtyMap = {};
    if (existing) for (const l of existing.lines) m[l.itemId] = (Number(m[l.itemId]) || 0) + Math.abs(Number(l.qty));
    else if (request) {
      for (const l of request.lines) if ((l.remaining || 0) > 0) m[l.itemId] = l.remaining!;
    } else {
      for (const [id, n] of Object.entries(prefill)) if (n > 0) m[id] = n;
    }
    return m;
  });
  const [lineMeta, setLineMeta] = useState<Record<string, Meta>>(() => {
    const m: Record<string, Meta> = {};
    for (const l of existing?.lines || request?.lines || []) if (!m[l.itemId]) m[l.itemId] = { employeeId: l.employeeId || null, unitPrice: Number(l.unitPrice) || 0 };
    return m;
  });
  const [showLines, setShowLines] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{ message: string; details?: string[] } | null>(null);
  const set = (patch: any) => setH((x: any) => ({ ...x, ...patch }));

  // available stock, adding back this document's own quantities when editing an outgoing delivery
  const avail = useMemo(() => {
    const m = new Map<string, number>((stock || []).map((s) => [s.id, s.available]));
    if (existing?.type === 'Delivery' && existing.status !== 'Cancelled') for (const l of existing.lines) m.set(l.itemId, (m.get(l.itemId) || 0) + Number(l.qty));
    return m;
  }, [stock, existing]);
  const remainingLimit = useMemo(() => (request ? new Map(request.lines.map((l) => [l.itemId, l.remaining || 0])) : undefined), [request]);

  const priceOf = (id: string) => lineMeta[id]?.unitPrice ?? itemById.get(id)?.unitPrice ?? 0;
  const lines = Object.entries(qtys)
    .filter(([, v]) => Number(v) > 0)
    .flatMap(([itemId, v]) => {
      if (existing && splitExisting.has(itemId)) {
        const orig = existing.lines.filter((l) => l.itemId === itemId);
        const origSum = orig.reduce((a, l) => a + Math.abs(Number(l.qty)), 0);
        if (Number(v) === origSum) {
          return orig.map((l) => ({ itemId, qty: Math.abs(Number(l.qty)), unitPrice: priceOf(itemId), employeeId: l.employeeId || null }));
        }
      }
      return [{ itemId, qty: Number(v), unitPrice: priceOf(itemId), employeeId: lineMeta[itemId]?.employeeId || null }];
    });
  const totalQty = lines.reduce((a, l) => a + l.qty, 0);
  const totalAmount = lines.reduce((a, l) => a + l.qty * l.unitPrice, 0);
  const checksStock = role.canStock && type === 'Delivery' && h.status !== 'Cancelled';
  const shortLines = checksStock ? lines.filter((l) => l.qty > (avail.get(l.itemId) ?? 0)) : [];
  const overRequest = remainingLimit ? lines.filter((l) => l.qty > (remainingLimit.get(l.itemId) ?? 0)) : [];

  const siteEmployees = useMemo(
    () => employees.filter((e) => e.active !== false && (!h.siteId || e.siteId === h.siteId)).map((e) => ({ value: e.id, label: `${e.name} (${e.employeeId})` })),
    [employees, h.siteId],
  );

  const save = async () => {
    setError(null);
    setSaving(true);
    const body = {
      ...h,
      date: dayjs(h.date).format('YYYY-MM-DD'),
      expectedDate: h.expectedDate ? dayjs(h.expectedDate).format('YYYY-MM-DD') : undefined,
      deliveredOn: h.deliveredOn ? dayjs(h.deliveredOn).format('YYYY-MM-DD') : h.status === 'Delivered' ? dayjs().format('YYYY-MM-DD') : null,
      receivedOn: h.receivedOn ? dayjs(h.receivedOn).format('YYYY-MM-DD') : h.status === 'Received' && type === 'Purchase' ? dayjs().format('YYYY-MM-DD') : null,
      lines: lines.map((l) => ({ ...l, qty: type === 'Adjustment' && direction === 'out' ? -l.qty : l.qty })),
    };
    try {
      const saved = existing ? await api<Movement>(`/movements/${existing.id}`, { method: 'PUT', body }) : await api<Movement>('/movements', { method: 'POST', body });
      notifyOk(existing ? 'Changes saved' : `${meta.title} ${saved.docNo} created`);
      reloadBadges();
      nav(`/movement/${saved.id}`, { replace: true });
    } catch (e: any) {
      setError({ message: e.message, details: e.details });
      notifyError(e);
    } finally {
      setSaving(false);
    }
  };

  const hasHierarchy = type === 'Delivery' || type === 'Return';

  return (
    <>
      <Group mb="lg" justify="space-between">
        <Group gap="sm">
          <ActionIcon variant="default" size="lg" onClick={() => nav(-1)} aria-label="Back">
            <IconArrowLeft size={18} />
          </ActionIcon>
          <Box>
            <Title order={2} fz={{ base: 22, sm: 26 }}>
              {existing ? `Edit ${existing.docNo}` : `New ${type === 'Delivery' ? 'delivery challan' : type === 'Purchase' ? 'purchase order' : meta.title.toLowerCase()}`}
            </Title>
            <Text size="sm" c="dimmed">{meta.subtitle}</Text>
          </Box>
        </Group>
      </Group>

      {request && (
        <Alert mb="lg" color="indigo" variant="light" icon={<IconClipboardList size={18} />} title={`Issuing against request ${request.docNo}`}>
          {request.siteName} · requested {qty(request.requestedQty)}, already issued {qty(request.fulfilledQty)}. Quantities below are pre-filled with what is still pending; reduce them for a partial delivery.
        </Alert>
      )}

      <Grid gutter="lg">
        <Grid.Col span={{ base: 12, lg: 4 }}>
          <Card p="lg">
            <Title order={5} mb="md">Details</Title>
            <Stack gap="sm">
              <DatePickerInput label="Date" value={h.date} onChange={(v) => set({ date: v })} valueFormat="DD MMM YYYY" required maxDate={dayjs().add(30, 'day').toDate()} />

              {hasHierarchy && (
                <>
                  <Hierarchy value={h} onChange={set} />
                  <SimpleGrid cols={2}>
                    <TextInput label={type === 'Return' ? 'Returned by' : 'Requested by'} value={h.requesterName || ''} onChange={(e) => set({ requesterName: e.currentTarget.value })} />
                    <Select label="Role" data={REQUESTER_ROLES} value={h.requesterRole || null} onChange={(v) => set({ requesterRole: v })} clearable />
                  </SimpleGrid>
                  {type === 'Delivery' && (
                    <TextInput label="Requester e-mail (for dispatch notice)" placeholder="requester@company.com" value={h.requesterEmail || ''} onChange={(e) => set({ requesterEmail: e.currentTarget.value })} />
                  )}
                  <TextInput label="Site manager" value={h.siteManager || ''} onChange={(e) => set({ siteManager: e.currentTarget.value })} />
                </>
              )}

              {type === 'Delivery' && (
                <>
                  <SimpleGrid cols={2}>
                    <TextInput label="Vehicle no" placeholder="TN09AB1234" value={h.vehicleNo || ''} onChange={(e) => set({ vehicleNo: e.currentTarget.value.toUpperCase() })} />
                    <TextInput label="Transporter" placeholder={settings.dc?.defaultTransporter || 'Own vehicle'} value={h.transporter || ''} onChange={(e) => set({ transporter: e.currentTarget.value })} />
                  </SimpleGrid>
                  {amounts && totalAmount > (settings.dc?.ewayThreshold ?? 50000) && (
                    <TextInput label="E-way bill no" description={`Value ${money(totalAmount)} is above ${money(settings.dc?.ewayThreshold ?? 50000)}: an e-way bill is needed to move the goods`} value={h.ewayBillNo || ''} onChange={(e) => set({ ewayBillNo: e.currentTarget.value })} />
                  )}
                  <SimpleGrid cols={2}>
                    <Select label="Request via" data={REQUEST_SOURCES} value={h.requestSource || null} onChange={(v) => set({ requestSource: v })} />
                    <TextInput label="Request reference" placeholder="Mail subject, ticket no" value={h.reference || ''} onChange={(e) => set({ reference: e.currentTarget.value })} />
                  </SimpleGrid>
                  <Box>
                    <Text size="sm" fw={500} mb={4}>Status</Text>
                    <SegmentedControl fullWidth value={h.status} onChange={(v) => set({ status: v })} data={['Pending', 'Dispatched', 'Delivered']} />
                    {role.canStock && <Text size="xs" c="dimmed" mt={4}>Pending reserves stock. Dispatched and Delivered reduce stock.</Text>}
                  </Box>
                  <SimpleGrid cols={2}>
                    <Select label="Delivery mode" data={DELIVERY_MODES} value={h.deliveryMode || null} onChange={(v) => set({ deliveryMode: v })} />
                    {h.deliveryMode === 'Courier' && <TextInput label="Courier / AWB no" value={h.courierId || ''} onChange={(e) => set({ courierId: e.currentTarget.value })} />}
                    {h.deliveryMode === 'Porter' && <NumberInput label="Porter cost" prefix="₹" min={0} value={h.porterCost || ''} onChange={(v) => set({ porterCost: v })} thousandSeparator="," />}
                  </SimpleGrid>
                  {h.status === 'Delivered' && (
                    <DatePickerInput label="Delivered on" value={h.deliveredOn || null} onChange={(v) => set({ deliveredOn: v })} valueFormat="DD MMM YYYY" placeholder="Today" clearable />
                  )}
                </>
              )}

              {type === 'Return' && siteReturn && (
                <Alert variant="light" color="grape" p="xs"><Text size="xs">The return is raised for your site. The stores receive it into stock and record the condition.</Text></Alert>
              )}
              {type === 'Return' && (
                <>
                  <Box hidden={siteReturn}>
                    <Text size="sm" fw={500} mb={4}>Condition</Text>
                    <SegmentedControl fullWidth value={h.condition} onChange={(v) => set({ condition: v })} data={['Reusable', 'Damaged']} />
                    <Text size="xs" c="dimmed" mt={4}>Reusable items go back into stock. Damaged items are recorded only.</Text>
                  </Box>
                  <Select label="Reason" data={RETURN_REASONS} value={h.reason || null} onChange={(v) => set({ reason: v })} />
                </>
              )}

              {type === 'Purchase' && (
                <>
                  <Select
                    label="Vendor"
                    placeholder="Choose vendor"
                    data={vendors.filter((s) => s.active !== false || s.id === h.vendorId).map((s) => ({ value: s.id, label: s.name }))}
                    value={h.vendorId || null}
                    onChange={(v) => set({ vendorId: v })}
                    searchable
                    required
                  />
                  <SimpleGrid cols={2}>
                    <TextInput label="Vendor invoice / ref" value={h.invoiceNo || ''} onChange={(e) => set({ invoiceNo: e.currentTarget.value })} />
                    <DatePickerInput label="Expected delivery" value={h.expectedDate || null} onChange={(v) => set({ expectedDate: v })} valueFormat="DD MMM YYYY" clearable />
                  </SimpleGrid>
                  <Box>
                    <Text size="sm" fw={500} mb={4}>Status</Text>
                    {received ? (
                      <Badge size="lg" variant="light">{h.status} · goods receipts recorded</Badge>
                    ) : (
                      <SegmentedControl fullWidth value={h.status} onChange={(v) => set({ status: v })} data={[{ value: 'Draft', label: 'Draft' }, { value: 'Ordered', label: 'Ordered' }, { value: 'Received', label: 'Received in full' }]} />
                    )}
                    <Text size="xs" c="dimmed" mt={4}>Stock increases only with goods receipts (GRN). Use “Receive (GRN)” on the order for partial deliveries.</Text>
                  </Box>
                </>
              )}

              {type === 'Adjustment' && (
                <>
                  <Select label="Reason" data={ADJ_REASONS} value={h.reason || null} onChange={(v) => set({ reason: v })} required />
                  <Box>
                    <Text size="sm" fw={500} mb={4}>Direction</Text>
                    <SegmentedControl fullWidth value={direction} onChange={(v) => setDirection(v as any)} data={[{ value: 'in', label: 'Add to stock' }, { value: 'out', label: 'Remove from stock' }]} />
                  </Box>
                </>
              )}

              <Textarea label="Remarks" autosize minRows={2} value={h.remarks || ''} onChange={(e) => set({ remarks: e.currentTarget.value })} />
            </Stack>
          </Card>
        </Grid.Col>

        <Grid.Col span={{ base: 12, lg: 8 }}>
          <Stack gap="lg">
            <SizeMatrix
              items={items}
              value={qtys}
              onChange={setQtys}
              avail={role.canStock && (type === 'Delivery' || (type === 'Adjustment' && direction === 'out')) ? avail : undefined}
              blockShort={checksStock}
              limit={remainingLimit}
              limitLabel="pending"
              price={amounts ? priceOf : undefined}
              amounts={amounts}
              title={type === 'Purchase' ? 'Order quantities by size' : 'Quantities by size'}
            />

            <Card p={0}>
              <Group justify="space-between" p="md" className="row-click" onClick={() => setShowLines((x) => !x)} style={{ borderBottom: showLines ? '1px solid var(--mantine-color-default-border)' : undefined }}>
                <Group gap="xs">
                  <Title order={5}>Lines ({lines.length})</Title>
                  <Text size="xs" c="dimmed">{hasHierarchy ? (priceEditable ? 'assign employees, adjust rates' : 'assign employees') : priceEditable ? 'adjust rates' : ''}</Text>
                </Group>
                <Group gap="sm">
                  <Text size="sm" fw={600} className="num">{qty(totalQty)} pcs{amounts ? ` . ${money(totalAmount)}` : ''}</Text>
                  {showLines ? <IconChevronUp size={16} /> : <IconChevronDown size={16} />}
                </Group>
              </Group>
              <Collapse in={showLines}>
                {lines.length ? (
                  <Table.ScrollContainer minWidth={640}>
                    <Table verticalSpacing={6}>
                      <Table.Thead>
                        <Table.Tr>
                          <Table.Th>Item</Table.Th>
                          <Table.Th>Size</Table.Th>
                          {hasHierarchy && <Table.Th>Employee</Table.Th>}
                          <Table.Th ta="right">Qty</Table.Th>
                          {amounts && <Table.Th w={120}>Rate</Table.Th>}
                          {amounts && <Table.Th ta="right">Amount</Table.Th>}
                          <Table.Th w={40} />
                        </Table.Tr>
                      </Table.Thead>
                      <Table.Tbody>
                        {lines.map((l) => {
                          const it = itemById.get(l.itemId);
                          const short = checksStock && l.qty > (avail.get(l.itemId) ?? 0);
                          return (
                            <Table.Tr key={l.itemId}>
                              <Table.Td><Text size="sm" fw={500}>{itemName(it)}</Text></Table.Td>
                              <Table.Td><Text size="sm" fw={700}>{it?.size}</Text></Table.Td>
                              {hasHierarchy && (
                                <Table.Td miw={180}>
                                  <Select size="xs" placeholder="Site stock" data={siteEmployees} value={l.employeeId || null} onChange={(v) => setLineMeta((m) => ({ ...m, [l.itemId]: { unitPrice: priceOf(l.itemId), employeeId: v } }))} searchable clearable />
                                </Table.Td>
                              )}
                              <Table.Td ta="right" className="num"><Text size="sm" fw={600} c={short ? 'red' : undefined}>{l.qty}</Text></Table.Td>
                              {amounts && (
                                <Table.Td>
                                  {priceEditable ? <NumberInput size="xs" min={0} prefix="₹" value={l.unitPrice} onChange={(v) => setLineMeta((m) => ({ ...m, [l.itemId]: { employeeId: l.employeeId, unitPrice: Number(v) || 0 } }))} hideControls thousandSeparator="," aria-label="Rate" /> : <Text size="sm" className="num">{money(l.unitPrice)}</Text>}
                                </Table.Td>
                              )}
                              {amounts && <Table.Td ta="right" className="num"><Text size="sm">{money(l.qty * l.unitPrice)}</Text></Table.Td>}
                              <Table.Td>
                                <ActionIcon variant="subtle" color="red" onClick={() => setQtys((q) => ({ ...q, [l.itemId]: '' }))} aria-label="Remove line"><IconTrash size={16} /></ActionIcon>
                              </Table.Td>
                            </Table.Tr>
                          );
                        })}
                      </Table.Tbody>
                    </Table>
                  </Table.ScrollContainer>
                ) : (
                  <Text c="dimmed" size="sm" ta="center" py={28}>Enter quantities in the size grid above.</Text>
                )}
              </Collapse>
            </Card>

            {overRequest.length > 0 && (
              <Alert color="orange" variant="light" icon={<IconAlertCircle size={18} />} title="More than requested">
                {overRequest.map((l) => <div key={l.itemId}>{itemName(itemById.get(l.itemId))} size {itemById.get(l.itemId)?.size}: issuing {l.qty}, pending {remainingLimit?.get(l.itemId) ?? 0}</div>)}
              </Alert>
            )}

            {(error || shortLines.length > 0) && (
              <Alert color="red" variant="light" icon={<IconAlertCircle size={18} />} title={error?.message || 'Not enough stock'}>
                {/* without stock.view the server sends one sentence and no details */}
                {(error?.details || shortLines.map((l) => `${itemName(itemById.get(l.itemId))} size ${itemById.get(l.itemId)?.size}: need ${l.qty}, available ${avail.get(l.itemId) ?? 0}`)).map((d) => <div key={d}>{d}</div>)}
                {shortLines.length > 0 && (
                  <Text size="xs" mt={6}>
                    Reduce the quantity, or receive stock first. <Anchor size="xs" onClick={() => nav('/new/Purchase')}>New purchase order</Anchor>
                  </Text>
                )}
              </Alert>
            )}

            <Group justify="flex-end">
              <Button variant="default" onClick={() => nav(-1)}>Cancel</Button>
              <Button onClick={save} loading={saving} disabled={!lines.length || shortLines.length > 0} size="md">
                {existing ? 'Save changes' : type === 'Delivery' ? 'Create delivery challan' : type === 'Purchase' ? (h.status === 'Draft' ? 'Save draft PO' : 'Create purchase order') : `Create ${meta.title.toLowerCase()}`}
              </Button>
            </Group>
          </Stack>
        </Grid.Col>
      </Grid>
    </>
  );
}
