// v4.3.0: the Data import tooling as a dialog, opened from the page the data belongs to (Employees, Masters tabs,
// Users). Same steps as Settings > Data import: download the template, upload, preview with row-numbered errors and
// "did you mean" site / customer matches, choose what happens to duplicates, import as ONE batch, undo it later.
import { useState } from 'react';
import { Alert, Badge, Button, Card, FileButton, Group, Modal, SegmentedControl, Select, Stack, Table, Text } from '@mantine/core';
import { modals } from '@mantine/modals';
import { IconAlertTriangle, IconArrowBackUp, IconCheck, IconDownload, IconFileUpload } from '@tabler/icons-react';
import { api, download, fileToBase64 } from '../api';
import { notifyError, notifyOk, useApi, useMasters } from '../data';
import { dateTime } from '../format';

export const SUMMARY_LABELS: Record<string, string> = {
  newSites: 'new sites', contracts: 'contract rows', new: 'new', updated: 'updated', skipped: 'skipped (already there)', adjustments: 'adjustments', skus: 'SKUs counted', pieces: 'pieces',
  purchaseOrders: 'purchase orders', grns: 'goods receipts', deliveries: 'delivery challans', joiners: 'new joiners', users: 'users',
  // v4.3.1: reviewed Segment / BU / Region suggestions workbook
  classCustomers: 'customers (Segment / BU / Region)', classSites: 'sites (Segment / BU / Region)', keptYes: 'rows Keep? = Yes', keptEdit: 'rows Keep? = Edit', leftAsIs: 'rows left as they are',
  // v4.4.0: billing workbook load and contract timeline
  contractsNew: 'new contracts', contractsUpdated: 'contracts updated', sitesNew: 'new sites', sitesUpdated: 'sites updated', customersUpdated: 'customers updated',
  opManagersNew: 'new OP managers', timelineNew: 'timeline months added', timelineUpdated: 'timeline months changed',
  // v4.4.1: billing workbook load
  contractsClosed: 'contracts closed (not in the workbooks)', rateRowsChanged: 'rate table rows changed',
};

export function ImportPreview({ p, mappings, setMappings, recheck, busy, onCommit }: { p: any; mappings: Record<string, string>; setMappings: (m: Record<string, string>) => void; recheck: () => void; busy: string; onCommit: () => void }) {
  return (
    <Stack>
      <Group gap="xs">
        <Badge size="lg" variant="light">{p.rows} rows</Badge>
        {Object.entries(p.summary || {}).map(([k, v]: any) => <Badge key={k} size="lg" variant="light" color="gray">{v} {SUMMARY_LABELS[k] || k}</Badge>)}
      </Group>
      {p.ok ? (
        <Alert color="teal" variant="light" icon={<IconCheck size={18} />} title="Ready to import">No problems found.</Alert>
      ) : (
        <Alert color="red" variant="light" icon={<IconAlertTriangle size={18} />} title={`${p.errorCount} problems and ${p.unmatched.length} names not found`}>Fix the file and upload it again, or choose the right record for the names not found and check again.</Alert>
      )}
      {!!p.unmatched.length && (
        <Card withBorder p="sm">
          <Text size="sm" fw={600} mb="xs">Names not found</Text>
          <Stack gap="xs">
            {p.unmatched.map((u: any) => (
              <Group key={u.key} justify="space-between" wrap="wrap" gap="xs" data-unmatched={u.text ?? u.value}>
                <Text size="sm"><b>{u.column}</b> "{u.text ?? u.value}" <Text span size="xs" c="dimmed">row{u.rows.length > 1 ? 's' : ''} {u.rows.slice(0, 8).join(', ')}{u.rows.length > 8 ? '...' : ''}</Text></Text>
                <Select size="xs" w={280} placeholder={u.suggestions.length ? 'Did you mean...' : 'No close match'} data={u.suggestions.map((s: any) => ({ value: s.id, label: s.label }))} value={mappings[u.key] || null} onChange={(v) => { const n = { ...mappings }; if (v) n[u.key] = v; else delete n[u.key]; setMappings(n); }} clearable searchable comboboxProps={{ withinPortal: true, zIndex: 400 }} />
              </Group>
            ))}
          </Stack>
          <Group justify="flex-end" mt="sm"><Button size="xs" variant="light" onClick={recheck} loading={busy === 'check'} disabled={!Object.keys(mappings).length}>Check again with these choices</Button></Group>
        </Card>
      )}
      {!!p.errors.length && (
        <Table.ScrollContainer minWidth={480} mah={320}>
          <Table stickyHeader withTableBorder verticalSpacing={4}>
            <Table.Thead><Table.Tr><Table.Th w={70}>Row</Table.Th><Table.Th w={150}>Column</Table.Th><Table.Th>Problem</Table.Th></Table.Tr></Table.Thead>
            <Table.Tbody>
              {p.errors.map((e: any, i: number) => (
                <Table.Tr key={i}><Table.Td className="num">{e.row || '-'}</Table.Td><Table.Td>{e.column}</Table.Td><Table.Td><Text size="sm">{e.message}</Text></Table.Td></Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      )}
      <Group justify="flex-end">
        <Button onClick={onCommit} disabled={!p.ok} loading={busy === 'commit'}>Import {p.rows} rows</Button>
      </Group>
    </Stack>
  );
}

/**
 * Import dialog for one kind. `duplicates` shows the "update or skip records that already exist" choice
 * (matched by Emp ID / code). Recent imports of this kind are listed with Undo.
 */
export function ImportDialog({ kind, title, opened, onClose, onDone, duplicates = true, matchLabel = 'code', help }: {
  kind: string; title: string; opened: boolean; onClose: () => void; onDone?: () => void; duplicates?: boolean; matchLabel?: string; help?: string;
}) {
  const [file, setFile] = useState<{ name: string; data: string } | null>(null);
  const [preview, setPreview] = useState<any | null>(null);
  const [mappings, setMappings] = useState<Record<string, string>>({});
  const [dup, setDup] = useState<'update' | 'skip'>('update');
  const [busy, setBusy] = useState('');
  const batches = useApi<any[]>(opened ? `/import/batches?kind=${kind}` : null, [opened]);
  const { reload: reloadMasters } = useMasters();

  const check = async (f = file, maps = mappings, d = dup) => {
    if (!f) return;
    setBusy('check');
    try {
      setPreview(await api(`/import/${kind}/preview`, { method: 'POST', body: { file: f.data, fileName: f.name, mappings: maps, options: { duplicates: d } } }));
    } catch (e) {
      notifyError(e, 'Could not read the file');
      setPreview(null);
    } finally {
      setBusy('');
    }
  };
  const pick = async (f: File | null) => {
    if (!f) return;
    const next = { name: f.name, data: await fileToBase64(f) };
    setFile(next);
    setMappings({});
    check(next, {});
  };
  const done = () => {
    batches.reload();
    reloadMasters();
    onDone?.();
  };
  const commit = () =>
    modals.openConfirmModal({
      title: `Import ${preview.rows} rows from ${preview.fileName}?`,
      children: <Text size="sm">Everything in this file is saved as one import. You can undo the whole import later (below, or on Settings &gt; Data import).</Text>,
      labels: { confirm: 'Import', cancel: 'Back' },
      zIndex: 500,
      onConfirm: async () => {
        setBusy('commit');
        try {
          const b = await api<any>('/import/commit', { method: 'POST', body: { token: preview.token } });
          notifyOk(`Imported (${b.id})`, Object.entries(b.summary).map(([k, v]) => `${v} ${SUMMARY_LABELS[k] || k}`).join(', '));
          setPreview(null);
          setFile(null);
          done();
        } catch (e) {
          notifyError(e, 'Import failed');
        } finally {
          setBusy('');
        }
      },
    });
  const undo = (b: any) =>
    modals.openConfirmModal({
      title: `Undo import ${b.id}?`,
      children: <Text size="sm">Removes what this import created ({b.fileName}) and puts back the records it changed. Records already used elsewhere are kept as inactive.</Text>,
      labels: { confirm: 'Undo import', cancel: 'Back' },
      confirmProps: { color: 'red' },
      zIndex: 500,
      onConfirm: async () => {
        try {
          const r = await api<any>(`/import/batches/${b.id}/undo`, { method: 'POST' });
          notifyOk('Import undone', r.keptInactive?.length ? `${r.keptInactive.length} records were in use and are now inactive.` : '');
          done();
        } catch (e) {
          notifyError(e, 'Could not undo');
        }
      },
    });
  const close = () => {
    setPreview(null);
    setFile(null);
    setMappings({});
    onClose();
  };

  return (
    <Modal opened={opened} onClose={close} title={title} size="xl" data-import-dialog={kind}>
      <Stack>
        <Text size="sm" c="dimmed">{help || 'Download the template, fill one row per record, upload it and check the preview. Nothing is saved until you click Import, and the whole import can be undone.'}</Text>
        <Group gap="sm" wrap="wrap">
          <Button variant="default" leftSection={<IconDownload size={16} />} onClick={() => download(`/import/template/${kind}`)}>Download template</Button>
          <FileButton onChange={pick} accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet">
            {(props) => <Button {...props} leftSection={<IconFileUpload size={16} />} loading={busy === 'check'}>Upload filled file</Button>}
          </FileButton>
          {file && <Text size="sm">{file.name}</Text>}
        </Group>
        {duplicates && (
          <Group gap="sm" wrap="wrap">
            <Text size="sm">Records that already exist (same {matchLabel}):</Text>
            <SegmentedControl size="xs" value={dup} onChange={(v) => { setDup(v as any); if (file) check(file, mappings, v as any); }} data={[{ value: 'update', label: 'Update them' }, { value: 'skip', label: 'Skip them' }]} aria-label="Duplicates" />
          </Group>
        )}
        {preview && <ImportPreview p={preview} mappings={mappings} setMappings={setMappings} recheck={() => check()} busy={busy} onCommit={commit} />}
        {!!(batches.data || []).length && (
          <Card withBorder p={0}>
            <Text size="sm" fw={600} p="sm" pb={4}>Recent imports</Text>
            <Table verticalSpacing={4}>
              <Table.Tbody>
                {(batches.data || []).slice(0, 6).map((b) => (
                  <Table.Tr key={b.id}>
                    <Table.Td><Text size="sm" fw={600} ff="monospace">{b.id}</Text><Text size="xs" c="dimmed">{dateTime(b.at)} . {b.by}</Text></Table.Td>
                    <Table.Td><Text size="xs">{b.fileName} . {b.rows} rows</Text><Text size="xs" c="dimmed">{Object.entries(b.summary || {}).map(([k, v]) => `${v} ${SUMMARY_LABELS[k] || k}`).join(', ')}</Text></Table.Td>
                    <Table.Td ta="right">{b.undone ? <Badge color="gray" variant="light">Undone</Badge> : <Button size="xs" variant="subtle" color="red" leftSection={<IconArrowBackUp size={14} />} onClick={() => undo(b)}>Undo</Button>}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Card>
        )}
      </Stack>
    </Modal>
  );
}
