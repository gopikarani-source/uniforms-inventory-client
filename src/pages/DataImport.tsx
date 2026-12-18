import { useState } from 'react';
import { Alert, Badge, Button, Card, FileButton, Grid, Group, List, Select, SimpleGrid, Stack, Stepper, Table, Text, TextInput, Title } from '@mantine/core';
import { DatePickerInput } from '@mantine/dates';
import { modals } from '@mantine/modals';
import { IconAlertTriangle, IconArrowBackUp, IconCheck, IconDatabaseExport, IconDownload, IconFileUpload, IconRocket } from '@tabler/icons-react';
import dayjs from 'dayjs';
import { api, download, fileToBase64 } from '../api';
import { notifyError, notifyOk, useApi, useMasters } from '../data';
import { date, dateTime } from '../format';
import { PageHeader } from '../components/ui';
import { ImportPreview as Preview, SUMMARY_LABELS } from '../components/ImportDialog';

const KINDS = [
  { kind: 'master', title: 'Customers, sites and contracts', text: 'Customer, site, contract code, OP manager and e-mail, approved PO headcount, monthly budget, site manager.' },
  { kind: 'customers', title: 'Customers (v4.3.0)', text: 'Customer code and name, Segment, Business unit, Region, approval mode, active.' },
  { kind: 'sites', title: 'Sites (v4.3.0)', text: 'Site name and code, customer, OP manager, site manager, city, Segment / Business unit / Region override, active.' },
  { kind: 'contracts', title: 'Contracts (v4.3.0)', text: 'Contract code and name, customer, sites, OP manager, start and end, approved PO headcount, rate per head, PO number, status.' },
  { kind: 'usersites', title: 'User-site mapping (v4.3.0)', text: 'User e-mail and the sites, customers, segments, business units, regions or OP manager they may see (Add or Replace).' },
  { kind: 'vendors', title: 'Vendors and e-mails', text: 'Vendor name, contact, phone, e-mail (purchase orders are mailed here), GSTIN.' },
  { kind: 'users', title: 'Users and roles', text: 'Name, work e-mail, role (Admin, Store Manager, Help Desk, Shift Incharge / Supervisor, HR Recruiter), their sites or customers, approver yes / no.' },
  { kind: 'items', title: 'Items (bulk add)', text: 'Category, item, variant / colour, size, UOM, HSN, GST %, rate, reorder level and qty, default vendor, opening stock. New categories are added.' },
  { kind: 'employees', title: 'Employees and new joiners', text: 'Employee ID, name, site, designation, gender, phone, joining date, status, shirt / pant / T-shirt / shoe sizes.' },
  { kind: 'stock', title: 'Opening or physical stock', text: 'Item, size and counted quantity as on a date. Posted as one adjustment dated the stock date.' },
  { kind: 'receipts', title: 'Receipts', text: 'Date, vendor, PO no, GRN / invoice no, item, size, quantity, rate. Creates POs with goods receipts.' },
  { kind: 'issues', title: 'Issues (DCs)', text: 'DC no, dates, customer, site, contract, OM, requester, item, size, quantity, mode, courier, porter cost.' },
];
export default function DataImport() {
  const [kind, setKind] = useState(() => new URLSearchParams(window.location.search).get('kind') || 'master');
  const [file, setFile] = useState<{ name: string; data: string } | null>(null);
  const [preview, setPreview] = useState<any | null>(null);
  const [mappings, setMappings] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');
  const batches = useApi<any[]>('/import/batches');
  const { reload: reloadMasters } = useMasters();
  const meta = KINDS.find((k) => k.kind === kind)!;

  const check = async (f = file, maps = mappings) => {
    if (!f) return;
    setBusy('check');
    try {
      setPreview(await api(`/import/${kind}/preview`, { method: 'POST', body: { file: f.data, fileName: f.name, mappings: maps } }));
    } catch (e) {
      notifyError(e, 'Could not read the file');
      setPreview(null);
    } finally {
      setBusy('');
    }
  };
  const pick = async (f: File | null) => {
    if (!f) return;
    const data = await fileToBase64(f);
    const next = { name: f.name, data };
    setFile(next);
    setMappings({});
    check(next, {});
  };
  const commit = () =>
    modals.openConfirmModal({
      title: `Import ${preview.rows} rows from ${preview.fileName}?`,
      children: <Text size="sm">Everything in this file is saved as one import. You can undo the whole import later from the list below.</Text>,
      labels: { confirm: 'Import', cancel: 'Back' },
      onConfirm: async () => {
        setBusy('commit');
        try {
          const b = await api<any>('/import/commit', { method: 'POST', body: { token: preview.token } });
          notifyOk(`Imported (${b.id})`, Object.entries(b.summary).map(([k, v]) => `${v} ${k}`).join(', '));
          setPreview(null);
          setFile(null);
          batches.reload();
          reloadMasters();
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
      children: <Text size="sm">Removes what this import created ({b.fileName}) and puts back the records it changed. Records that are already used elsewhere are kept as inactive.</Text>,
      labels: { confirm: 'Undo import', cancel: 'Back' },
      confirmProps: { color: 'red' },
      onConfirm: async () => {
        try {
          const r = await api<any>(`/import/batches/${b.id}/undo`, { method: 'POST' });
          notifyOk('Import undone', r.keptInactive?.length ? `${r.keptInactive.length} records were in use and are now inactive.` : '');
          batches.reload();
          reloadMasters();
        } catch (e) {
          notifyError(e, 'Could not undo');
        }
      },
    });

  return (
    <>
      <PageHeader title="Data import" subtitle="Load masters and transactions from Excel. Download a blank template, fill it, upload it, check the preview, then import. Every import can be undone." />
      <Grid gutter="lg">
        <Grid.Col span={{ base: 12, lg: 5 }}>
          <Stack gap="sm">
            {KINDS.map((k) => (
              <Card key={k.kind} p="md" className="row-click" onClick={() => { setKind(k.kind); setPreview(null); setFile(null); }} style={k.kind === kind ? { borderColor: 'var(--mantine-color-indigo-5)', boxShadow: '0 0 0 1px var(--mantine-color-indigo-5)' } : undefined}>
                <Group justify="space-between" wrap="nowrap" align="flex-start">
                  <div>
                    <Text fw={600} size="sm">{k.title}</Text>
                    <Text size="xs" c="dimmed">{k.text}</Text>
                  </div>
                  <Button size="xs" variant="light" leftSection={<IconDownload size={14} />} onClick={(e) => { e.stopPropagation(); download(`/import/template/${k.kind}`); }}>Template</Button>
                </Group>
              </Card>
            ))}
          </Stack>
        </Grid.Col>
        <Grid.Col span={{ base: 12, lg: 7 }}>
          <Card p="lg">
            <Title order={5}>{meta.title}</Title>
            <Text size="sm" c="dimmed" mb="md">Upload the filled template (.xlsx). Nothing is saved until you click Import.</Text>
            <Group mb="md">
              <FileButton onChange={pick} accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet">
                {(props) => <Button {...props} leftSection={<IconFileUpload size={16} />} loading={busy === 'check'}>Choose file</Button>}
              </FileButton>
              {file && <Text size="sm">{file.name}</Text>}
            </Group>
            {preview && <Preview p={preview} mappings={mappings} setMappings={setMappings} recheck={() => check()} busy={busy} onCommit={commit} />}
          </Card>
          <Card p={0} mt="lg">
            <Title order={5} p="md" pb="xs">Imports</Title>
            {(batches.data || []).length ? (
              <Table.ScrollContainer minWidth={560}>
                <Table>
                  <Table.Tbody>
                    {(batches.data || []).map((b) => (
                      <Table.Tr key={b.id}>
                        <Table.Td><Text size="sm" fw={600} ff="monospace">{b.id}</Text><Text size="xs" c="dimmed">{dateTime(b.at)} . {b.by}</Text></Table.Td>
                        <Table.Td><Text size="sm">{KINDS.find((k) => k.kind === b.kind)?.title || (b.kind === 'history' ? 'History 2026-27 (issues, receipts, opening stock)' : b.kind === 'classification' ? 'Segment / BU / Region helper' : b.kind)}</Text><Text size="xs" c="dimmed">{b.fileName} . {b.rows} rows</Text></Table.Td>
                        <Table.Td><Text size="xs">{Object.entries(b.summary || {}).map(([k, v]) => `${v} ${SUMMARY_LABELS[k] || k}`).join(', ')}</Text></Table.Td>
                        <Table.Td ta="right">{b.undone ? <Badge color="gray" variant="light">Undone</Badge> : <Button size="xs" variant="subtle" color="red" leftSection={<IconArrowBackUp size={14} />} onClick={() => undo(b)}>Undo</Button>}</Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              </Table.ScrollContainer>
            ) : <Text size="sm" c="dimmed" px="md" pb="md">No imports yet.</Text>}
          </Card>
          <GoLive />
        </Grid.Col>
      </Grid>
    </>
  );
}

function GoLive() {
  const { data: s, reload } = useApi<any>('/settings');
  const [cutover, setCutover] = useState<any>('2026-11-30');
  const [typed, setTyped] = useState('');
  const [backedUp, setBackedUp] = useState(false);
  const [busy, setBusy] = useState(false);
  const go = () =>
    modals.openConfirmModal({
      title: `Go live on ${date(dayjs(cutover).format('YYYY-MM-DD'))}?`,
      children: <Text size="sm">All {s?.counts?.movements} transactions, {s?.counts?.requests} requests and {s?.counts?.mails} mails are copied to a backup file and then cleared. Masters (items, sites, customers, vendors, users) stay. Document numbers are never reused.</Text>,
      labels: { confirm: 'Archive and start clean', cancel: 'Back' },
      confirmProps: { color: 'red' },
      onConfirm: async () => {
        setBusy(true);
        try {
          const r = await api<any>('/admin/go-live', { method: 'POST', body: { date: dayjs(cutover).format('YYYY-MM-DD'), confirm: typed } });
          notifyOk('Started clean', `Archive kept as ${r.backup}. Now import the opening stock as on ${date(r.date)}.`);
          setTyped('');
          reload();
        } catch (e) {
          notifyError(e, 'Go-live reset failed');
        } finally {
          setBusy(false);
        }
      },
    });
  return (
    <Card p="lg" mt="lg">
      <Group gap="xs" mb="xs"><IconRocket size={18} /><Title order={5}>Go-live reset</Title></Group>
      <Text size="sm" c="dimmed" mb="md">For the cutover: archive the test transactions and start clean on the go-live date, then load the opening stock as on that date.</Text>
      {s?.goLive && <Alert mb="md" variant="light" color="teal">Went live on {date(s.goLive.date)} ({dateTime(s.goLive.at)}, {s.goLive.by}). Archive: {s.goLive.backup}</Alert>}
      <Stepper active={!backedUp ? 0 : typed !== 'GO LIVE' ? 1 : 2} orientation="vertical" size="sm">
        <Stepper.Step label="Download a backup" description={<Button mt={4} size="xs" variant="default" leftSection={<IconDatabaseExport size={14} />} onClick={() => { download('/admin/backup'); setBackedUp(true); }}>Download backup</Button>} />
        <Stepper.Step label="Cutover date and confirm" description={
          <SimpleGrid cols={{ base: 1, sm: 2 }} mt={4}>
            <DatePickerInput size="xs" label="Go-live date" value={cutover} onChange={setCutover} valueFormat="DD MMM YYYY" />
            <TextInput size="xs" label="Type GO LIVE" value={typed} onChange={(e) => setTyped(e.currentTarget.value)} />
          </SimpleGrid>
        } />
        <Stepper.Step label="Archive and start clean" description={<Button mt={4} size="xs" color="red" disabled={typed !== 'GO LIVE' || !cutover} loading={busy} onClick={go}>Archive and start clean</Button>} />
      </Stepper>
      <List size="xs" c="dimmed" mt="md">
        <List.Item>Then import, in this order: Customers and sites, Vendors, Users, Opening stock (dated the go-live date), and any receipts or issues after it.</List.Item>
      </List>
    </Card>
  );
}
