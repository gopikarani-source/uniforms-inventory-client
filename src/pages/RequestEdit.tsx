import { useEffect, useMemo, useState } from 'react';
import { ActionIcon, Alert, Box, Button, Card, Grid, Group, SegmentedControl, Select, SimpleGrid, Skeleton, Stack, Text, TextInput, Textarea, Title } from '@mantine/core';
import { DatePickerInput } from '@mantine/dates';
import { IconArrowLeft, IconInfoCircle } from '@tabler/icons-react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import dayjs from 'dayjs';
import { api } from '../api';
import { notifyError, notifyOk, useApi, useAuth, useMasters, useRole } from '../data';
import { today } from '../format';
import type { StockRow, UniformRequest } from '../types';
import Hierarchy from '../components/Hierarchy';
import SizeMatrix, { type QtyMap } from '../components/SizeMatrix';
import { REQUESTER_ROLES } from './MovementEdit';

export const CHANNELS = ['Mail', 'WhatsApp', 'Direct', 'Phone', 'App'];
const KINDS = ['Replenishment', 'New joiner', 'Replacement'];

export default function RequestEdit() {
  const { id } = useParams();
  const { data: existing, loading } = useApi<UniformRequest>(id ? `/requests/${id}` : null);
  if (id && (loading || !existing)) return <Skeleton h={480} radius="lg" />;
  return <Form key={id || 'new'} existing={existing || null} />;
}

function Form({ existing }: { existing: UniformRequest | null }) {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const role = useRole();
  const { items, sites, employees, employeeById, reloadBadges } = useMasters();
  // v4.1: stock is shown for reference only to roles with stock.view; everyone else sees size boxes only
  const { data: stock } = useApi<StockRow[]>(role.canStock ? '/stock' : null);
  const { user } = useAuth();
  const preEmp = params.get('employee') ? employeeById.get(params.get('employee')!) : undefined;
  const [h, setH] = useState<any>(() => {
    if (existing) return { ...existing, employeeId: existing.lines.find((l) => l.employeeId)?.employeeId || null };
    const kind = params.get('kind') && KINDS.includes(params.get('kind')!) ? params.get('kind') : 'Replenishment';
    const base = { date: today(), kind, employeeId: preEmp?.id || null, siteId: preEmp?.siteId || (sites.length === 1 ? sites[0].id : undefined), joiningDate: preEmp?.joiningDate || '' };
    return role.canProcess ? { ...base, channel: 'Mail', requesterRole: 'FM' } : { ...base, channel: 'App', requesterName: user?.name, requesterEmail: user?.email.includes('@') ? user.email : '' };
  });
  const [qtys, setQtys] = useState<QtyMap>(() => {
    const m: QtyMap = {};
    for (const l of existing?.lines || []) m[l.itemId] = (Number(m[l.itemId]) || 0) + Number(l.qty);
    return m;
  });
  const [saving, setSaving] = useState(false);
  const set = (patch: any) => setH((x: any) => ({ ...x, ...patch }));
  // the site's employees for new-joiner / replacement requests
  const siteEmployees = useMemo(() => employees.filter((e) => e.siteId === h.siteId && e.active !== false && e.status !== 'Exited'), [employees, h.siteId]);
  const emp = h.employeeId ? employeeById.get(h.employeeId) : undefined;
  useEffect(() => {
    if (emp?.joiningDate && h.kind === 'New joiner' && !h.joiningDate) set({ joiningDate: emp.joiningDate });
  }, [emp?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const avail = useMemo(() => new Map<string, number>((stock || []).map((s) => [s.id, s.available])), [stock]);
  const lines = Object.entries(qtys).filter(([, v]) => Number(v) > 0).map(([itemId, v]) => ({ itemId, qty: Number(v), ...(h.employeeId && h.kind !== 'Replenishment' ? { employeeId: h.employeeId } : {}) }));
  const needsEmployee = h.kind !== 'Replenishment';

  const save = async () => {
    setSaving(true);
    try {
      const body = { ...h, date: dayjs(h.date).format('YYYY-MM-DD'), joiningDate: h.joiningDate ? dayjs(h.joiningDate).format('YYYY-MM-DD') : '', lines };
      delete body.employeeId;
      const r = existing ? await api<UniformRequest>(`/requests/${existing.id}`, { method: 'PUT', body }) : await api<UniformRequest>('/requests', { method: 'POST', body });
      notifyOk(existing ? 'Request saved' : `Request ${r.docNo} created`, r.stage === 'Awaiting approval' ? 'It now waits for approval.' : 'The stores have been told.');
      reloadBadges();
      nav(`/requests/${r.id}`, { replace: true });
    } catch (e) {
      notifyError(e);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Group mb="lg" gap="sm">
        <ActionIcon variant="default" size="lg" onClick={() => nav(-1)} aria-label="Back"><IconArrowLeft size={18} /></ActionIcon>
        <Box>
          <Title order={2} fz={{ base: 22, sm: 26 }}>{existing ? `Edit ${existing.docNo}` : h.kind === 'New joiner' ? 'New-joiner uniform request' : 'New request'}</Title>
          <Text size="sm" c="dimmed">What the site needs. Stock is not reserved until a DC is issued. If approval is mandatory for the customer, an approver approves it first.</Text>
        </Box>
      </Group>
      <Grid gutter="lg">
        <Grid.Col span={{ base: 12, lg: 4 }}>
          <Card p="lg">
            <Title order={5} mb="md">Request details</Title>
            <Stack gap="sm">
              <SegmentedControl fullWidth value={h.kind} onChange={(v) => set({ kind: v })} data={KINDS} aria-label="Request type" />
              <DatePickerInput label="Request date" value={h.date ? new Date(h.date) : null} onChange={(v) => set({ date: v })} valueFormat="DD MMM YYYY" required maxDate={new Date()} />
              <Hierarchy value={h} onChange={set} />
              {needsEmployee && (
                <>
                  <Select label="Employee" description={siteEmployees.length ? 'Lines are issued against this employee' : 'No employee at this site yet: add them in Employees first'} data={siteEmployees.map((e) => ({ value: e.id, label: `${e.name}${e.employeeId ? ` (${e.employeeId})` : ''}${e.status === 'Joining' ? ' . joining' : ''}` }))} value={h.employeeId || null} onChange={(v) => set({ employeeId: v })} searchable clearable required={h.kind === 'New joiner'} disabled={!h.siteId} />
                  {emp?.sizes && Object.values(emp.sizes).some(Boolean) && <Alert variant="light" color="violet" p="xs" icon={<IconInfoCircle size={16} />}><Text size="xs">Sizes on file: {Object.entries(emp.sizes).filter(([, v]) => v).map(([k, v]) => `${k} ${v}`).join(', ')}</Text></Alert>}
                </>
              )}
              {h.kind === 'New joiner' && <DatePickerInput label="Joining date" description="The kit should reach the site before this date" required value={h.joiningDate ? new Date(h.joiningDate) : null} onChange={(v) => set({ joiningDate: v ? dayjs(v).format('YYYY-MM-DD') : '' })} valueFormat="DD MMM YYYY" />}
              {role.canProcess && (
                <>
                  <SimpleGrid cols={2}>
                    <TextInput label="Requester" value={h.requesterName || ''} onChange={(e) => set({ requesterName: e.currentTarget.value })} />
                    <Select label="Role" data={REQUESTER_ROLES} value={h.requesterRole || null} onChange={(v) => set({ requesterRole: v })} searchable clearable />
                  </SimpleGrid>
                  <TextInput label="Requester e-mail" description="Gets the approval result and the dispatch notice with the DC" type="email" value={h.requesterEmail || ''} onChange={(e) => set({ requesterEmail: e.currentTarget.value })} />
                  <SimpleGrid cols={2}>
                    <Select label="Channel" data={CHANNELS} value={h.channel || null} onChange={(v) => set({ channel: v })} required />
                    <TextInput label="Reference" placeholder="Mail subject, message" value={h.reference || ''} onChange={(e) => set({ reference: e.currentTarget.value })} />
                  </SimpleGrid>
                </>
              )}
              <Textarea label="Remarks" autosize minRows={2} value={h.remarks || ''} onChange={(e) => set({ remarks: e.currentTarget.value })} />
            </Stack>
          </Card>
        </Grid.Col>
        <Grid.Col span={{ base: 12, lg: 8 }}>
          <Stack gap="lg">
            <SizeMatrix items={items} value={qtys} onChange={setQtys} avail={role.canStock && stock ? avail : undefined} amounts={role.amounts} title={role.canStock && stock ? 'Requested quantities by size (stock shown for reference)' : 'Requested quantities by size'} />
            <Group justify="flex-end">
              <Button variant="default" onClick={() => nav(-1)}>Cancel</Button>
              <Button size="md" onClick={save} loading={saving} disabled={!lines.length || !h.siteId || (h.kind === 'New joiner' && (!h.employeeId || !h.joiningDate))}>{existing ? 'Save request' : 'Create request'}</Button>
            </Group>
          </Stack>
        </Grid.Col>
      </Grid>
    </>
  );
}
