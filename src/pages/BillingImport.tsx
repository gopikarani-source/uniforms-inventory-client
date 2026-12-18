// v4.4.0: Masters > Import from billing workbook. Upload the Billing vs Payroll (Industrial) and Residential Billing
// workbooks; the app reads each month sheet by its header names, picks the sheet that reconciles with Consolidated,
// and previews what would change: new / updated / unchanged contracts, sites, customers and OP managers, the monthly
// approved headcount timeline, issues with sheet and row numbers, and "Did you mean" choices. Nothing is saved until
// Apply, which is ONE import batch that can be undone. Billing values, payroll and GP% are never stored.
import { useRef, useState } from 'react';
import { Accordion, ActionIcon, Alert, Badge, Box, Button, Card, FileButton, Group, SegmentedControl, Select, SimpleGrid, Stack, Table, Text } from '@mantine/core';
import { modals } from '@mantine/modals';
import { IconAlertTriangle, IconArrowBackUp, IconCheck, IconFileUpload, IconInfoCircle, IconX } from '@tabler/icons-react';
import { useNavigate } from 'react-router-dom';
import { api, fileToBase64 } from '../api';
import { notifyError, notifyOk, useApi, useMasters, useRole } from '../data';
import { dateTime, money, qty } from '../format';
import { PageHeader } from '../components/ui';
import MastersTabs from '../components/MastersTabs';
import { SUMMARY_LABELS } from '../components/ImportDialog';

const mon = (m: string) => { const [y, mm] = m.split('-'); return `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(mm) - 1]} ${y.slice(2)}`; };

function Count({ label, c }: { label: string; c: Record<string, number> }) {
  return (
    <Card withBorder p="sm">
      <Text size="xs" c="dimmed" tt="uppercase" fw={600}>{label}</Text>
      <Group gap={6} mt={4}>
        {c.new !== undefined && <Badge color="teal" variant="light">{c.new} new</Badge>}
        {c.updated !== undefined && <Badge color="blue" variant="light">{c.updated} updated</Badge>}
        {c.unchanged !== undefined && <Badge color="gray" variant="light">{c.unchanged} unchanged</Badge>}
        {c.created !== undefined && <Badge color="teal" variant="light">{c.created} new months</Badge>}
        {c.matched !== undefined && <Badge color="gray" variant="light">{c.matched} matched</Badge>}
      </Group>
    </Card>
  );
}

function Rows({ head, rows }: { head: string[]; rows: (string | number | null | undefined | JSX.Element)[][] }) {
  if (!rows.length) return <Text size="sm" c="dimmed">None.</Text>;
  return (
    <Table.ScrollContainer minWidth={600} mah={360}>
      <Table stickyHeader withTableBorder verticalSpacing={3} fz="sm">
        <Table.Thead><Table.Tr>{head.map((h) => <Table.Th key={h}>{h}</Table.Th>)}</Table.Tr></Table.Thead>
        <Table.Tbody>{rows.map((r, i) => <Table.Tr key={i}>{r.map((c, j) => <Table.Td key={j}>{c ?? ''}</Table.Td>)}</Table.Tr>)}</Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  );
}

export default function BillingImport() {
  const role = useRole();
  const nav = useNavigate();
  const { contracts, reload } = useMasters();
  const [files, setFiles] = useState<{ name: string; file: string }[]>([]);
  // v4.4.1 defaults (user decisions, 6 Dec 2026): no carry forward, close app contracts not in the workbooks,
  // the workbooks' Apr-May 2026 rate (Rs 225)
  const [missing, setMissing] = useState<'carry' | 'zero'>('zero');
  const [closeMissing, setCloseMissing] = useState(true);
  const [rates, setRates] = useState<'sheets' | 'keep'>('sheets');
  const [p, setP] = useState<any | null>(null);
  const [mappings, setMappings] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');
  const batches = useApi<any[]>('/import/batches?kind=billing', []);
  const seq = useRef(0);
  const resetRef = useRef<() => void>(null);

  const run = async (fs = files, maps = mappings, opts: { missing?: string; closeMissing?: boolean; rates?: string } = {}) => {
    if (!fs.length) return;
    const n = ++seq.current; // v4.4.3: only the newest preview is shown (a second file added quickly starts a new one)
    setBusy('check');
    try {
      const r = await api('/billing-import/preview', { method: 'POST', body: { files: fs, mappings: maps, options: { missing, closeMissing, rates, ...opts } } });
      if (n === seq.current) setP(r);
    } catch (e) {
      if (n === seq.current) { notifyError(e, 'Could not read the workbooks'); setP(null); }
    } finally {
      if (n === seq.current) setBusy('');
    }
  };
  const recheck = async (maps = mappings) => {
    if (!p?.token) return run(files, maps);
    setBusy('check');
    try {
      setP(await api('/billing-import/repreview', { method: 'POST', body: { token: p.token, mappings: maps } }));
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy('');
    }
  };
  // v4.4.3: picking or dropping files ADDS them to the list (a file with the same name replaces the earlier copy), so
  // the Industrial and the Residential workbook can be chosen together or one after the other. Each file can be removed.
  const pick = async (list: File[] | FileList | null) => {
    const arr = Array.from(list || []).filter((f) => /\.(xlsx|xlsm)$/i.test(f.name));
    const skipped = Array.from(list || []).length - arr.length;
    if (skipped) notifyError(new Error(`${skipped} file(s) skipped: only .xlsx or .xlsm workbooks can be used.`), 'Not a workbook');
    if (!arr.length) return;
    const added = await Promise.all(arr.map(async (f) => ({ name: f.name, file: await fileToBase64(f) })));
    const next = [...files.filter((f) => !added.some((a) => a.name === f.name)), ...added];
    setFiles(next);
    setMappings({});
    run(next, {});
  };
  const remove = (name: string) => {
    const next = files.filter((f) => f.name !== name);
    setFiles(next);
    setMappings({});
    if (next.length) run(next, {});
    else setP(null);
  };
  const [drag, setDrag] = useState(false);
  const apply = () =>
    modals.openConfirmModal({
      title: 'Apply this billing workbook load?',
      children: <Text size="sm">{p.counts.contracts.new} new and {p.counts.contracts.updated} updated contracts, {p.counts.contracts.closed || 0} contracts closed, {p.counts.sites.new} new sites, {p.counts.timeline.created} timeline months and {(p.rateChanges || []).length} rate table changes are saved as ONE import. You can undo the whole load from Recent imports below.</Text>,
      labels: { confirm: 'Apply', cancel: 'Back' },
      onConfirm: async () => {
        setBusy('commit');
        try {
          const b = await api<any>('/billing-import/commit', { method: 'POST', body: { token: p.token, mappings } });
          notifyOk(`Applied (${b.id})`, Object.entries(b.summary).map(([k, v]) => `${v} ${SUMMARY_LABELS[k] || k}`).join(', '));
          setP(null);
          setFiles([]);
          batches.reload();
          reload();
        } catch (e) {
          notifyError(e, 'Apply failed');
        } finally {
          setBusy('');
        }
      },
    });
  const undo = (b: any) =>
    modals.openConfirmModal({
      title: `Undo import ${b.id}?`,
      children: <Text size="sm">Removes the contracts, sites, OP managers and timeline months this load created and puts back the records it changed.</Text>,
      labels: { confirm: 'Undo import', cancel: 'Back' },
      confirmProps: { color: 'red' },
      onConfirm: async () => {
        try {
          const r = await api<any>(`/import/batches/${b.id}/undo`, { method: 'POST' });
          notifyOk('Import undone', r.keptInactive?.length ? `${r.keptInactive.length} records were in use and are now inactive.` : '');
          batches.reload();
          reload();
        } catch (e) {
          notifyError(e, 'Could not undo');
        }
      },
    });
  const setMap = (key: string, v: string | null) => { const n = { ...mappings }; if (v) n[key] = v; else delete n[key]; setMappings(n); };
  const contractOpts = [{ value: '__new', label: 'Create a new contract' }, ...contracts.map((c) => ({ value: c.id, label: `${c.code} · ${c.name}` }))];

  return (
    <>
      <MastersTabs />
      <PageHeader title="Import from billing workbook" subtitle="Contracts, sites, OP managers, Segment / BU / Region and the monthly approved headcount from the Billing vs Payroll and Residential Billing workbooks. Preview first; apply is one undoable import." />
      <Card withBorder mb="md">
        <Stack gap="sm">
          <Text size="sm">Headers are read by name on every month sheet. When a month has two sheets (for example "Aug-26" and "Aug-26 (2)", or a Correction sheet), the one that reconciles with the Consolidated sheet (approved headcount and value) is used; if both or neither do, the later one. Only "Customer Approved Value as per PO Headcount" is used: billing values, payroll and GP% are not stored.</Text>
          <Box
            data-testid="billing-drop"
            onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; if (!drag) setDrag(true); }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files); }}
            p="md"
            style={{ border: `2px dashed ${drag ? 'var(--mantine-color-blue-6)' : 'var(--mantine-color-default-border)'}`, borderRadius: 8, background: drag ? 'var(--mantine-color-blue-light)' : undefined }}
          >
            <Group gap="sm" wrap="wrap">
              <FileButton onChange={(l) => { pick(l); resetRef.current?.(); }} resetRef={resetRef} multiple accept=".xlsx,.xlsm,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet">
                {(props) => <Button {...props} leftSection={<IconFileUpload size={16} />} loading={busy === 'check'}>{files.length ? 'Add workbooks' : 'Choose workbooks'}</Button>}
              </FileButton>
              <Text size="sm" c="dimmed">or drop the Industrial and Residential workbooks here. Hold Ctrl to pick both at once, or add them one after the other.</Text>
            </Group>
            {!!files.length && (
              <Stack gap={4} mt="sm" data-testid="billing-files">
                {files.map((f) => (
                  <Group key={f.name} gap="xs" wrap="nowrap">
                    <Badge variant="light" color={/residential/i.test(f.name) ? 'grape' : 'blue'} tt="none">{/residential/i.test(f.name) ? 'Residential' : 'Industrial'}</Badge>
                    <Text size="sm" style={{ wordBreak: 'break-all' }}>{f.name}</Text>
                    <ActionIcon size="sm" variant="subtle" color="red" aria-label={`Remove ${f.name}`} onClick={() => remove(f.name)} disabled={busy === 'check'}><IconX size={14} /></ActionIcon>
                  </Group>
                ))}
              </Stack>
            )}
            {files.length === 1 && <Text size="xs" c="orange" mt="xs">One workbook chosen. Add the other one (Industrial or Residential) so both load together: contracts are closed only when both are in the same preview.</Text>}
          </Box>
          <Group gap="sm" wrap="wrap">
            <Text size="sm">Contracts missing from the latest month:</Text>
            <SegmentedControl size="xs" value={missing} onChange={(v) => { setMissing(v as any); run(files, mappings, { missing: v }); }} data={[{ value: 'zero', label: 'Set 0 the month after (default)' }, { value: 'carry', label: 'Carry the last headcount forward' }]} aria-label="Missing contracts" />
          </Group>
          <Group gap="sm" wrap="wrap">
            <Text size="sm">App contracts in neither workbook:</Text>
            <SegmentedControl size="xs" value={closeMissing ? 'close' : 'keep'} onChange={(v) => { setCloseMissing(v === 'close'); run(files, mappings, { closeMissing: v === 'close' }); }} data={[{ value: 'close', label: 'Close them (default)' }, { value: 'keep', label: 'Leave them open' }]} aria-label="Contracts not in the workbooks" />
          </Group>
          <Group gap="sm" wrap="wrap">
            <Text size="sm">Rate table:</Text>
            <SegmentedControl size="xs" value={rates} onChange={(v) => { setRates(v as any); run(files, mappings, { rates: v }); }} data={[{ value: 'sheets', label: 'Add the workbooks\' Apr-May 2026 rate, Rs 225 (default)' }, { value: 'keep', label: 'Keep the table as it is' }]} aria-label="Rate table" />
          </Group>
        </Stack>
      </Card>

      {p && (
        <Stack>
          <Alert color="yellow" variant="light" icon={<IconInfoCircle size={18} />} title="Preview only: nothing has been saved">Check the counts, issues and "Did you mean" choices below. Apply saves everything as one import that can be undone.</Alert>
          {p.closeSkipped && <Alert color="orange" variant="light" icon={<IconAlertTriangle size={18} />} title="No contract will be closed">{p.closeSkipped}</Alert>}
          <SimpleGrid cols={{ base: 2, md: 5 }}>
            <Count label="Contracts" c={p.counts.contracts} />
            <Count label="Sites" c={p.counts.sites} />
            <Count label="Customers" c={p.counts.customers} />
            <Count label="OP managers" c={p.counts.opManagers} />
            <Count label="Timeline months" c={p.counts.timeline} />
          </SimpleGrid>
          <Group gap="xs">
            <Badge color={p.counts.issues ? 'orange' : 'teal'} variant="light">{p.counts.issues} issues</Badge>
            <Badge color={p.counts.ambiguous ? 'orange' : 'teal'} variant="light">{p.counts.ambiguous} to check (Did you mean)</Badge>
            <Badge color={p.counts.monthsNotReconciled ? 'orange' : 'teal'} variant="light">{p.counts.monthsNotReconciled} months not fully reconciled</Badge>
            <Badge color="gray" variant="light">{p.counts.contracts.appNotInWorkbooks} app contracts not in the workbooks{p.counts.contracts.closed ? ` (${p.counts.contracts.closed} to close)` : ''}</Badge>
            {(p.rateChanges || []).length > 0 && <Badge color="blue" variant="light">{p.rateChanges.length} rate table changes</Badge>}
          </Group>
          <Accordion multiple variant="separated" defaultValue={['amb', 'budget']}>
            <Accordion.Item value="amb">
              <Accordion.Control>Did you mean ({p.ambiguous.length})</Accordion.Control>
              <Accordion.Panel>
                <Stack gap="xs">
                  {p.ambiguous.map((a: any) => (
                    <Group key={a.key} justify="space-between" wrap="wrap" gap="xs" data-ambiguous={a.code || a.name}>
                      <div>
                        <Text size="sm"><b>{a.name}</b> {a.code && <Text span ff="monospace" size="xs">{a.code}</Text>}</Text>
                        <Text size="xs" c="dimmed">{a.why} {a.matched ? `Now: ${a.matched.code} ${a.matched.name}.` : ''} {a.sheet} row {a.row}</Text>
                      </div>
                      <Select size="xs" w={340} placeholder={a.matched ? 'Keep the suggested link' : 'Create new (default)'} searchable clearable
                        data={[...a.suggestions.map((s: any) => ({ value: s.id, label: `${s.code} · ${s.name} (${Math.round(s.score * 100)}%)` })), ...contractOpts.filter((o) => !a.suggestions.some((s: any) => s.id === o.value))]}
                        value={mappings[a.key] || null} onChange={(v) => setMap(a.key, v)} />
                    </Group>
                  ))}
                  {!p.ambiguous.length && <Text size="sm" c="dimmed">Every contract matched clearly.</Text>}
                  <Group justify="flex-end"><Button size="xs" variant="light" onClick={() => recheck()} loading={busy === 'check'} disabled={!Object.keys(mappings).length}>Check again with these choices</Button></Group>
                </Stack>
              </Accordion.Panel>
            </Accordion.Item>
            <Accordion.Item value="sheets">
              <Accordion.Control>Sheets used per month ({p.choices.length})</Accordion.Control>
              <Accordion.Panel>
                <Rows head={['File', 'Month', 'Sheet used', 'Other sheets', 'Reconciles', 'Why']} rows={p.choices.map((c: any) => [c.kind === 'residential' ? 'Residential' : 'Industrial', mon(c.month), c.chosen, c.candidates.filter((x: any) => x.sheet !== c.chosen).map((x: any) => x.sheet).join(', '),
                  <Badge key="r" variant="light" color={c.reconciles ? 'teal' : c.partial ? 'yellow' : 'orange'}>{c.reconciles ? 'Yes' : c.partial ? 'Partly' : 'No'}</Badge>, `${c.reason}${c.explained ? ` ${c.explained}` : ''}`])} />
              </Accordion.Panel>
            </Accordion.Item>
            {role.amounts && (
              <Accordion.Item value="budget">
                <Accordion.Control>Budget per month: before and after</Accordion.Control>
                <Accordion.Panel>
                  <Text size="xs" c="dimmed" mb="xs">Before = today's data. After (flat ₹250) = the loaded headcounts at the legacy flat rate. After = the loaded headcounts at the FY 2026-27 rate table. Months before April 2026 keep the old rule, so they do not change.</Text>
                  <Rows head={['Month', 'Before', 'After (flat ₹250)', 'After (rate table)', 'Headcount before', 'Headcount after']} rows={p.budget.map((b: any) => [mon(b.month) + (b.beforeFy ? ' (before FY)' : ''), money(b.before), money(b.afterFlat), money(b.after), qty(b.beforeHc), qty(b.afterHc)])} />
                </Accordion.Panel>
              </Accordion.Item>
            )}
            <Accordion.Item value="new">
              <Accordion.Control>New contracts ({p.newContracts.length})</Accordion.Control>
              <Accordion.Panel>
                <Rows head={['Code', 'Contract', 'Site', 'How the site was found', 'OP manager', 'HC', 'Months', 'Segment / BU', 'Sheet, row']} rows={p.newContracts.map((c: any) => [c.code, c.name, c.site, c.siteHow, c.om, qty(c.hc), `${mon(c.first)} - ${mon(c.last)}`, `${c.segment || ''} / ${c.businessUnit || ''}`, `${c.sheet} r${c.row}`])} />
              </Accordion.Panel>
            </Accordion.Item>
            <Accordion.Item value="hc">
              <Accordion.Control>Headcount changes ({p.headcountChanges.length}) and OP manager changes ({p.omChanges.length})</Accordion.Control>
              <Accordion.Panel>
                <Stack>
                  <Rows head={['Code', 'Contract', 'Before', 'After', 'Month', 'Sheet, row']} rows={p.headcountChanges.map((c: any) => [c.code, c.name, qty(c.before ?? 0), qty(c.after), mon(c.month), `${c.sheet} r${c.row}`])} />
                  <Rows head={['Code', 'Contract', 'OP manager before', 'After', 'Name in sheet']} rows={p.omChanges.map((c: any) => [c.code, c.name, c.before, c.after, c.sheetName])} />
                </Stack>
              </Accordion.Panel>
            </Accordion.Item>
            <Accordion.Item value="missing">
              <Accordion.Control>Not in the latest month ({p.notInLatest.length}) and app contracts not in the workbooks ({p.appNotInWorkbooks.length})</Accordion.Control>
              <Accordion.Panel>
                <Stack>
                  <Rows head={['Code', 'Contract', 'Last month', 'Last HC', 'Latest month of the file', '0 from']} rows={p.notInLatest.map((c: any) => [c.code, c.name, mon(c.last), qty(c.lastHc), mon(c.latest), c.zeroFrom ? mon(c.zeroFrom) : 'carried'])} />
                  <Rows head={['Code', 'Contract', 'Site', 'HC', 'After the load']} rows={p.appNotInWorkbooks.map((c: any) => [c.code, c.name, c.site || '', c.hc ?? '', c.closed ? 'Closed' : 'Left open'])} />
                  {(p.rateChanges || []).length > 0 && <Rows head={['Rate row', 'From', 'Rate', 'Change']} rows={p.rateChanges.map((r: any) => [`${r.field === 'all' ? 'Everything else' : r.value}`, mon(r.from), r.rate, r.what])} />}
                </Stack>
              </Accordion.Panel>
            </Accordion.Item>
            <Accordion.Item value="sites">
              <Accordion.Control>New sites ({p.newSites.length}), sites without a customer ({p.sitesWithoutCustomer.length}), new OP managers ({p.newOpManagers.length})</Accordion.Control>
              <Accordion.Panel>
                <Stack>
                  <Rows head={['Site', 'Contract', 'Sheet, row']} rows={p.sitesWithoutCustomer.map((s: any) => [s.site, s.contract, `${s.sheet} r${s.row}`])} />
                  <Rows head={['New OP manager', 'Name in sheet', 'Closest in the app']} rows={p.newOpManagers.map((o: any) => [o.name, o.sheet, o.closest])} />
                </Stack>
              </Accordion.Panel>
            </Accordion.Item>
            <Accordion.Item value="issues">
              <Accordion.Control>Issues ({p.issues.length})</Accordion.Control>
              <Accordion.Panel>
                <Rows head={['File', 'Sheet', 'Row', 'Issue', 'Detail']} rows={p.issues.map((i: any) => [/residential/i.test(i.file) ? 'Residential' : 'Industrial', i.sheet, i.row, i.type, i.detail])} />
              </Accordion.Panel>
            </Accordion.Item>
          </Accordion>
          <Group justify="flex-end">
            <Button color="teal" leftSection={<IconCheck size={16} />} onClick={apply} loading={busy === 'commit'} disabled={!p.token}>Apply as one import</Button>
          </Group>
        </Stack>
      )}
      {!p && !files.length && <Alert variant="light" color="gray" icon={<IconAlertTriangle size={18} />}>Choose the workbooks to see the preview. You can pick several files at once.</Alert>}

      {!!(batches.data || []).length && (
        <Card withBorder p={0} mt="md">
          <Text size="sm" fw={600} p="sm" pb={4}>Recent billing workbook loads</Text>
          <Table verticalSpacing={4}>
            <Table.Tbody>
              {(batches.data || []).slice(0, 6).map((b) => (
                <Table.Tr key={b.id}>
                  <Table.Td><Text size="sm" fw={600} ff="monospace">{b.id}</Text><Text size="xs" c="dimmed">{dateTime(b.at)} . {b.by}</Text></Table.Td>
                  <Table.Td><Text size="xs">{b.fileName}</Text><Text size="xs" c="dimmed">{Object.entries(b.summary || {}).map(([k, v]) => `${v} ${SUMMARY_LABELS[k] || k}`).join(', ')}</Text></Table.Td>
                  <Table.Td ta="right">{b.undone ? <Badge color="gray" variant="light">Undone</Badge> : <Button size="xs" variant="subtle" color="red" leftSection={<IconArrowBackUp size={14} />} onClick={() => undo(b)}>Undo</Button>}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Card>
      )}
      <Text size="xs" c="dimmed" mt="sm">After applying, see each contract's months on Masters &gt; Contracts &gt; Timeline. <Text span c="blue" style={{ cursor: 'pointer' }} onClick={() => nav('/contracts')}>Open Contracts</Text></Text>
    </>
  );
}
