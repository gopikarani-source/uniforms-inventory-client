// v4.4.0: Settings > Budget rates. The uniform rate per head per month by Segment / Business unit / Zone / Region,
// effective from a month. The most specific matching row wins (zone > business unit > segment > region > everything
// else) and, for it, the latest "effective from" not after the month. The row "Everything else from 2000-01 = Rs 250"
// is the rule before FY 2026-27, so budgets of earlier months never change. "Flat (legacy)" uses one rate for all.
import { useEffect, useState } from 'react';
import { ActionIcon, Alert, Badge, Button, Card, Group, NumberInput, SegmentedControl, Select, Stack, Table, Text, TextInput, Title } from '@mantine/core';
import { IconInfoCircle, IconPlus, IconTrash } from '@tabler/icons-react';
import { api } from '../api';
import { notifyError, notifyOk, useMasters } from '../data';
import type { RateRow } from '../types';

export function RateTableCard() {
  const masters = useMasters();
  const [d, setD] = useState<any | null>(null);
  const [rows, setRows] = useState<RateRow[]>([]);
  const [mode, setMode] = useState('table');
  const [busy, setBusy] = useState(false);
  const load = async () => {
    try {
      const r = await api<any>('/rate-table');
      setD(r);
      setRows(r.rows);
      setMode(r.mode);
    } catch (e) {
      notifyError(e);
    }
  };
  useEffect(() => { load(); }, []);
  const save = async (body: any, ok: string) => {
    setBusy(true);
    try {
      await api('/settings', { method: 'PUT', body });
      notifyOk(ok);
      await load();
      masters.reload();
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  };
  if (!d) return null;
  const fields = d.fields.map((f: any) => ({ value: f.key, label: f.label }));
  const upd = (i: number, patch: Partial<RateRow>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const dirty = JSON.stringify(rows) !== JSON.stringify(d.rows);
  const opts: Record<string, string[]> = {
    segment: masters.org?.segment || [], businessUnit: masters.org?.businessUnit || [], region: masters.org?.region || [],
  };
  return (
    <Card p="lg" data-rate-table>
      <Group justify="space-between" mb="xs">
        <Title order={5}>Budget rates</Title>
        <SegmentedControl size="xs" value={mode} onChange={(v) => { setMode(v); save({ rateMode: v }, v === 'flat' ? `Every contract now uses the flat ₹${d.flatRate}` : 'Rate table in use'); }}
          data={[{ value: 'table', label: 'Rate table (FY 2026-27)' }, { value: 'flat', label: `Flat ₹${d.flatRate} (legacy)` }]} aria-label="Rate mode" disabled={busy} />
      </Group>
      <Text size="sm" c="dimmed" mb="sm">Budget of a contract in a month = approved headcount of that month × the rate of that month. The most specific matching row wins (zone, then business unit, segment, region, everything else) and, for it, the latest "effective from" not after the month. A contract with its own rate keeps it.</Text>
      <Alert variant="light" color="blue" icon={<IconInfoCircle size={16} />} mb="sm" p="xs">
        <Text size="xs">Months before April 2026 keep the old rule: flat ₹250 on the approved headcount (row "Everything else from 2000-01"), so earlier budgets do not change. Budget reports and the dashboard start at FY 2026-27 (April 2026).</Text>
      </Alert>
      {mode === 'flat' && <Alert variant="light" color="yellow" mb="sm" p="xs"><Text size="xs">Flat (legacy) is on: every contract uses ₹{d.flatRate} (Company &gt; Budget per head) and the table below is ignored.</Text></Alert>}
      <Table withTableBorder verticalSpacing={4} fz="sm">
        <Table.Thead><Table.Tr><Table.Th>Applies to</Table.Th><Table.Th>Value</Table.Th><Table.Th w={110}>Rate ₹</Table.Th><Table.Th w={130}>Effective from</Table.Th><Table.Th>Note</Table.Th><Table.Th w={36} /></Table.Tr></Table.Thead>
        <Table.Tbody>
          {rows.map((r, i) => (
            <Table.Tr key={r.id || i} data-rate-row={`${r.field}:${r.value}:${r.from}`}>
              <Table.Td><Select size="xs" data={fields} value={r.field} onChange={(v) => upd(i, { field: v || 'all', value: v === 'all' ? '' : r.value })} allowDeselect={false} w={170} /></Table.Td>
              <Table.Td>{r.field === 'all' ? <Text size="xs" c="dimmed">–</Text> : opts[r.field]?.length
                ? <Select size="xs" data={[...new Set([...opts[r.field], r.value].filter(Boolean))]} value={r.value || null} onChange={(v) => upd(i, { value: v || '' })} searchable w={170} />
                : <TextInput size="xs" value={r.value} onChange={(e) => upd(i, { value: e.currentTarget.value })} placeholder={r.field === 'zone' ? 'e.g. IAM WEST' : ''} w={170} />}</Table.Td>
              <Table.Td><NumberInput size="xs" min={1} value={r.rate} onChange={(v) => upd(i, { rate: Number(v) || 0 })} aria-label="Rate" /></Table.Td>
              <Table.Td><TextInput size="xs" type="month" value={r.from} onChange={(e) => upd(i, { from: e.currentTarget.value })} aria-label="Effective from" /></Table.Td>
              <Table.Td><TextInput size="xs" value={r.note || ''} onChange={(e) => upd(i, { note: e.currentTarget.value })} /></Table.Td>
              <Table.Td><ActionIcon variant="subtle" color="red" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))} aria-label="Remove row"><IconTrash size={15} /></ActionIcon></Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      <Group justify="space-between" mt="sm">
        <Group gap="xs">
          <Button size="xs" variant="default" leftSection={<IconPlus size={14} />} onClick={() => setRows((rs) => [...rs, { field: 'businessUnit', value: '', rate: 250, from: '2026-04', note: '' }])}>Add row</Button>
          <Button size="xs" variant="subtle" color="gray" onClick={() => save({ rateTable: null }, 'Rate table reset to the FY 2026-27 default')} loading={busy}>Reset to default</Button>
        </Group>
        <Group gap="xs">
          {dirty && <Badge color="orange" variant="light">Not saved</Badge>}
          <Button size="xs" disabled={!dirty} loading={busy} onClick={() => save({ rateTable: { rows } }, 'Rate table saved')}>Save rates</Button>
        </Group>
      </Group>
    </Card>
  );
}
