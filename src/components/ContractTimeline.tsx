// v4.4.0: a contract's approved headcount timeline, month by month: headcount, rate, budget, where the number came
// from (workbook sheet and row, typed in, carried forward), with inline editing. Also the timeline Excel import.
import { useEffect, useState } from 'react';
import { Alert, Badge, Button, FileButton, Group, Modal, NumberInput, Stack, Table, Text, TextInput, Tooltip } from '@mantine/core';
import { IconAlertTriangle, IconCheck, IconDownload, IconFileUpload } from '@tabler/icons-react';
import { api, download, fileToBase64 } from '../api';
import { notifyError, notifyOk, useRole } from '../data';
import { money, qty } from '../format';
import type { TimelineMonth } from '../types';

const BASIS: Record<string, { label: string; color: string; tip: string }> = {
  month: { label: 'Month data', color: 'teal', tip: 'Approved headcount stored for this month' },
  carried: { label: 'Carried forward', color: 'yellow', tip: 'No data for this month: the last earlier month is used' },
  contract: { label: 'Contract HC', color: 'gray', tip: 'No timeline yet: the headcount on the contract is used' },
  'before timeline': { label: 'Before Apr 2026', color: 'gray', tip: 'Before the timeline starts the v4.3 rule holds: the contract headcount at the flat Rs 250, so history does not change' },
  'not started': { label: 'Not started', color: 'gray', tip: 'Before the contract start (or a contract added by a workbook load)' },
  ended: { label: 'Ended', color: 'gray', tip: 'After the contract end date' },
};
export const monthLabel = (m: string) => { const [y, mm] = m.split('-'); return `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(mm) - 1]} ${y}`; };

export function ContractTimeline({ id, code, canEdit, onSaved }: { id: string; code: string; canEdit: boolean; onSaved?: () => void }) {
  const role = useRole();
  const [data, setData] = useState<{ from: string; to: string; months: TimelineMonth[] } | null>(null);
  const [edits, setEdits] = useState<Record<string, { hc: number | ''; note: string }>>({});
  const [busy, setBusy] = useState(false);
  const [range, setRange] = useState<{ from: string; to: string }>({ from: '', to: '' });
  const load = async (r = range) => {
    try {
      const q = new URLSearchParams();
      if (r.from) q.set('from', r.from);
      if (r.to) q.set('to', r.to);
      const d = await api<any>(`/contracts/${id}/timeline${q.toString() ? `?${q}` : ''}`);
      setData(d);
      setRange({ from: d.from, to: d.to });
      setEdits({});
    } catch (e) {
      notifyError(e);
    }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load({ from: '', to: '' }); }, [id]);
  const save = async () => {
    const rows = Object.entries(edits).filter(([, v]) => v.hc !== '').map(([month, v]) => ({ month, hc: Number(v.hc), note: v.note }));
    if (!rows.length) return;
    setBusy(true);
    try {
      const r = await api<any>(`/contracts/${id}/timeline`, { method: 'PUT', body: { rows, from: range.from, to: range.to } });
      notifyOk(`${r.changed} month${r.changed === 1 ? '' : 's'} saved`);
      setData((d) => (d ? { ...d, months: r.months } : d));
      setEdits({});
      onSaved?.();
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  };
  if (!data) return <Text size="sm" c="dimmed">Loading…</Text>;
  const total = data.months.reduce((a, m) => a + (m.budget || 0), 0);
  return (
    <Stack gap="sm" data-contract-timeline={code}>
      <Group justify="space-between" wrap="wrap" gap="xs">
        <Group gap="xs" wrap="wrap">
          <TextInput size="xs" type="month" label="From" value={range.from} onChange={(e) => setRange({ ...range, from: e.currentTarget.value })} w={150} />
          <TextInput size="xs" type="month" label="To" value={range.to} onChange={(e) => setRange({ ...range, to: e.currentTarget.value })} w={150} />
          <Button size="xs" variant="default" mt={22} onClick={() => load()}>Show</Button>
        </Group>
        <Group gap="xs" mt={22}>
          <Button size="xs" variant="default" leftSection={<IconDownload size={14} />} onClick={() => download('/export/contract-timeline', { id, from: range.from, to: range.to })}>Export to Excel</Button>
          {canEdit && <Button size="xs" onClick={save} loading={busy} disabled={!Object.values(edits).some((v) => v.hc !== '')}>Save months</Button>}
        </Group>
      </Group>
      <Text size="xs" c="dimmed">Budget of a month = approved headcount of that month × the rate of that month. A month without data inherits the last earlier month ("carried forward"). Months before April 2026 keep the old rule (flat ₹250 on the contract headcount).</Text>
      <Table.ScrollContainer minWidth={760} mah={420}>
        <Table stickyHeader withTableBorder verticalSpacing={3} fz="sm">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Month</Table.Th><Table.Th ta="right">Approved HC</Table.Th>
              {role.amounts && <><Table.Th ta="right">Rate</Table.Th><Table.Th ta="right">Budget</Table.Th></>}
              <Table.Th>Basis</Table.Th><Table.Th>Source</Table.Th><Table.Th>Note</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {data.months.map((m) => {
              const b = BASIS[m.basis] || { label: m.basis, color: 'gray', tip: '' };
              const ed = edits[m.month];
              const editable = canEdit && m.basis !== 'before timeline' && m.basis !== 'ended';
              return (
                <Table.Tr key={m.month} data-month={m.month} data-basis={m.basis}>
                  <Table.Td style={{ whiteSpace: 'nowrap' }}><Text size="sm" fw={600}>{monthLabel(m.month)}</Text></Table.Td>
                  <Table.Td ta="right" w={130}>
                    {editable ? (
                      <NumberInput size="xs" min={0} decimalScale={2} hideControls w={90} ml="auto" aria-label={`Approved headcount ${m.month}`} value={ed ? ed.hc : m.hc ?? ''}
                        styles={{ input: { textAlign: 'right', fontStyle: m.basis === 'month' ? undefined : 'italic', color: m.basis === 'month' ? undefined : 'var(--mantine-color-dimmed)' } }}
                        onChange={(v) => setEdits((x) => ({ ...x, [m.month]: { hc: v === '' ? '' : Number(v), note: x[m.month]?.note ?? m.note ?? '' } }))} />
                    ) : (
                      <Tooltip label={m.storedHc !== null ? `Workbook value ${m.storedHc} kept for information` : ''} disabled={m.storedHc === null}><Text size="sm">{m.hc === null ? '–' : qty(m.hc)}</Text></Tooltip>
                    )}
                  </Table.Td>
                  {role.amounts && <>
                    <Table.Td ta="right"><Tooltip label={m.rateSource} withArrow><Text size="sm">{money(m.rate)}</Text></Tooltip></Table.Td>
                    <Table.Td ta="right"><Text size="sm" fw={600}>{money(m.budget)}</Text></Table.Td>
                  </>}
                  <Table.Td><Tooltip label={b.tip + (m.carriedFrom ? ` (from ${monthLabel(m.carriedFrom)})` : '')} multiline w={260} withArrow><Badge size="sm" variant="light" color={b.color}>{b.label}{m.carriedFrom ? ` · ${monthLabel(m.carriedFrom).slice(0, 3)}` : ''}</Badge></Tooltip>
                    {(m.flags || []).filter((f) => f !== 'typed in').map((f) => <Badge key={f} size="xs" variant="outline" color="orange" ml={4}>{f}</Badge>)}</Table.Td>
                  <Table.Td><Text size="xs" c="dimmed" maw={260} truncate title={m.source}>{m.source || (m.flags?.includes('typed in') ? 'typed in' : '')}</Text></Table.Td>
                  <Table.Td w={180}>{editable && ed ? <TextInput size="xs" value={ed.note} onChange={(e) => { const v = e.currentTarget.value; setEdits((x) => ({ ...x, [m.month]: { ...x[m.month], note: v } })); }} placeholder="Note" /> : <Text size="xs">{m.note}</Text>}</Table.Td>
                </Table.Tr>
              );
            })}
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer>
      {role.amounts && <Text size="sm" ta="right">Total for {data.months.length} months: <b>{money(total)}</b></Text>}
    </Stack>
  );
}

/** upload an edited timeline workbook: preview with row-numbered errors, then one undoable import */
export function TimelineImportDialog({ opened, onClose, onDone }: { opened: boolean; onClose: () => void; onDone?: () => void }) {
  const [p, setP] = useState<any | null>(null);
  const [busy, setBusy] = useState('');
  const pick = async (f: File | null) => {
    if (!f) return;
    setBusy('check');
    try {
      setP(await api('/contracts/timeline/import/preview', { method: 'POST', body: { file: await fileToBase64(f), fileName: f.name } }));
    } catch (e) {
      notifyError(e, 'Could not read the file');
      setP(null);
    } finally {
      setBusy('');
    }
  };
  const commit = async () => {
    setBusy('commit');
    try {
      const b = await api<any>('/contracts/timeline/import/commit', { method: 'POST', body: { token: p.token } });
      notifyOk(`Imported (${b.id})`, `${b.summary.timelineNew} months added, ${b.summary.timelineUpdated} changed. Undo from Settings > Data import.`);
      setP(null);
      onDone?.();
      onClose();
    } catch (e) {
      notifyError(e, 'Import failed');
    } finally {
      setBusy('');
    }
  };
  return (
    <Modal opened={opened} onClose={() => { setP(null); onClose(); }} title="Import the headcount timeline" size="lg">
      <Stack>
        <Text size="sm" c="dimmed">Use "Export timeline", change the Approved headcount (and Note) of the months you need, and upload the file. Only Contract code, Month and Approved headcount are read. Nothing is saved until you click Import; the import can be undone.</Text>
        <Group>
          <Button variant="default" leftSection={<IconDownload size={16} />} onClick={() => download('/export/contract-timeline')}>Export timeline</Button>
          <FileButton onChange={pick} accept=".xlsx">{(props) => <Button {...props} leftSection={<IconFileUpload size={16} />} loading={busy === 'check'}>Upload file</Button>}</FileButton>
        </Group>
        {p && (
          <>
            <Group gap="xs">
              <Badge variant="light" color="teal">{p.summary.new} new months</Badge>
              <Badge variant="light" color="blue">{p.summary.updated} changed</Badge>
              <Badge variant="light" color="gray">{p.summary.unchanged} unchanged</Badge>
              <Badge variant="light" color="gray">{p.summary.carriedSkipped} carried rows left as they are</Badge>
            </Group>
            {p.ok ? <Alert color="teal" variant="light" icon={<IconCheck size={18} />}>Ready to import.</Alert>
              : <Alert color={p.errorCount ? 'red' : 'gray'} variant="light" icon={<IconAlertTriangle size={18} />}>{p.errorCount ? `${p.errorCount} problems: fix the file and upload it again.` : 'Nothing to change.'}</Alert>}
            {!!p.errors.length && (
              <Table withTableBorder verticalSpacing={3} fz="sm">
                <Table.Thead><Table.Tr><Table.Th w={70}>Row</Table.Th><Table.Th>Problem</Table.Th></Table.Tr></Table.Thead>
                <Table.Tbody>{p.errors.map((e: any, i: number) => <Table.Tr key={i}><Table.Td>{e.row}</Table.Td><Table.Td>{e.error}</Table.Td></Table.Tr>)}</Table.Tbody>
              </Table>
            )}
            <Group justify="flex-end"><Button onClick={commit} disabled={!p.ok} loading={busy === 'commit'}>Import</Button></Group>
          </>
        )}
      </Stack>
    </Modal>
  );
}
