import { useState } from 'react';
import { Alert, Anchor, Badge, Button, Card, Code, FileButton, Grid, Group, Image, NumberInput, PasswordInput, SegmentedControl, SimpleGrid, Stack, Switch, Table, TagsInput, Text, TextInput, Textarea, Title } from '@mantine/core';
import { modals } from '@mantine/modals';
import { IconDatabaseExport, IconFileImport, IconFlask, IconTrash, IconUpload } from '@tabler/icons-react';
import { useNavigate } from 'react-router-dom';
import { api, download } from '../api';
import { notifyError, notifyOk, useApi, useAuth, useMasters } from '../data';
import { dateTime } from '../format';
import { PageHeader } from '../components/ui';
import { RateTableCard } from '../components/RateTableCard';

export default function Settings() {
  const nav = useNavigate();
  const { data: s, reload } = useApi<any>('/settings');
  const audit = useApi<any[]>('/audit');
  const { authMode } = useAuth();
  const masters = useMasters();
  const [pw, setPw] = useState({ current: '', next: '' });
  const [busy, setBusy] = useState('');
  const [agResult, setAgResult] = useState<any | null>(null);
  const [edit, setEdit] = useState<Record<string, any>>({});

  const run = async (key: string, fn: () => Promise<any>, ok: string) => {
    setBusy(key);
    try {
      await fn();
      notifyOk(ok);
      await Promise.all([reload(), masters.reload(), audit.reload()]);
    } catch (e) {
      notifyError(e, 'Action failed');
    } finally {
      setBusy('');
    }
  };
  const val = (path: string, dflt: any = '') => {
    if (path in edit) return edit[path];
    return path.split('.').reduce((o: any, k) => (o == null ? undefined : o[k]), s) ?? dflt;
  };
  const set = (path: string, v: any) => setEdit((e) => ({ ...e, [path]: v }));
  // turn { 'mail.signature': x } into { mail: { signature: x } }
  const bodyOf = (keys: string[]) => {
    const out: any = {};
    for (const k of keys) {
      if (!(k in edit)) continue;
      const parts = k.split('.');
      let o = out;
      parts.slice(0, -1).forEach((p) => (o = o[p] ||= {}));
      o[parts[parts.length - 1]] = edit[k];
    }
    return out;
  };
  const saveKeys = (key: string, keys: string[], ok = 'Settings saved') =>
    run(key, async () => {
      await api('/settings', { method: 'PUT', body: bodyOf(keys) });
      setEdit((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !keys.includes(k))));
    }, ok);
  const dirty = (keys: string[]) => keys.some((k) => k in edit);

  const confirmRun = (title: string, text: string, label: string, key: string, fn: () => Promise<any>, ok: string) =>
    modals.openConfirmModal({ title, children: <Text size="sm">{text}</Text>, labels: { confirm: label, cancel: 'Back' }, confirmProps: { color: 'red' }, onConfirm: () => run(key, fn, ok) });

  const resetTx = () => {
    let typed = '';
    modals.openConfirmModal({
      title: 'Delete all transactions?',
      children: (
        <Stack gap="sm">
          <Text size="sm">Deletes every delivery, return, purchase, adjustment and request. A copy is kept in the backups first. Masters are kept. Document numbers are not reused. For the go-live cutover use Data import, Go-live reset.</Text>
          <TextInput label="Type RESET to confirm" onChange={(e) => (typed = e.currentTarget.value)} />
        </Stack>
      ),
      labels: { confirm: 'Delete everything', cancel: 'Cancel' },
      confirmProps: { color: 'red' },
      onConfirm: () => run('reset', () => api('/admin/reset-transactions', { method: 'POST', body: { confirm: typed } }), 'All transactions deleted'),
    });
  };

  const COMPANY = ['companyName', 'companyAddress', 'companyGstin', 'companyPhone', 'companyEmail', 'budgetPerHead'];
  const APPROVAL = ['approvalDefault', 'storekeeperEmails'];
  const MAILTYPES = Object.keys(s?.mailLabels || {});
  const MAIL = [...MAILTYPES.map((t) => `mail.types.${t}.mode`), 'mail.rolDigest', 'mail.appUrl', 'mail.signature'];
  const PDF = ['pdf.logo', 'pdf.poTerms', 'pdf.dcDeclaration', 'pdf.dcSignatures', 'pdf.poSignatures'];
  const DC = ['dc.showAmount', 'dc.ewayThreshold', 'dc.statement', 'dc.defaultTransporter', 'dc.companyState'];
  const SLA = ['sla.approvalHours', 'sla.acceptHours', 'sla.dispatchDays', 'sla.ackDays', 'sla.returnDays', 'sla.poGraceDays', 'sla.joinerLeadDays', 'sla.budgetWarnPct'];
  const REM = ['reminders.digest', 'reminders.digestRoles'];
  const ENT = ['entitlements'];
  const IB = ['inventoryBudget.targetStockUnit', 'inventoryBudget.targetStockDays', 'inventoryBudget.targetMonths', 'inventoryBudget.manualCap', 'inventoryBudget.note'];

  const onLogo = (f: File | null) => {
    if (!f) return;
    if (f.size > 500 * 1024) return notifyError({ message: 'Use an image under 500 KB.' });
    const r = new FileReader();
    r.onload = () => set('pdf.logo', String(r.result));
    r.readAsDataURL(f);
  };

  return (
    <>
      <PageHeader title="Settings" subtitle={`v${s?.version || ''} . data schema ${s?.schema || ''} . storage ${s?.storage === 'sharepoint' ? 'SharePoint' : 'local file'} . sign-in ${authMode === 'local' ? 'local accounts' : 'Microsoft'} . mail ${s?.mailProvider === 'graph' ? 'sent by Microsoft Graph' : 'outbox only'}`} />
      {s?.storageStatus?.conflict && (
        <Alert color="red" mb="lg" title="Data conflict">
          {s.storageStatus.conflict.message}
          <Group mt="xs"><Button size="xs" variant="white" onClick={() => run('cc', () => api('/admin/storage/clear-conflict', { method: 'POST' }), 'Cleared')}>I have checked it</Button></Group>
        </Alert>
      )}
      <Grid gutter="lg">
        <Grid.Col span={{ base: 12, lg: 6 }}>
          <Stack gap="lg">
            <Card p="lg">
              <Title order={5} mb="xs">Delivery challan (DC)</Title>
              <Text size="sm" c="dimmed" mb="md">Under CGST Rule 55 a challan that moves goods carries the description, HSN, quantity, taxable value, consignor and consignee GSTIN, place of supply and transport details, so the DC shows rates and value by default. Two copies print: <b>with value</b> (travels with the goods, for transport and audit) and <b>without value</b> (site copy). Users without "see amounts" only ever get the site copy. See docs/DC-amount-note.md.</Text>
              <Stack gap="sm">
                <Switch label="Show amount on the DC (default copy with value)" checked={!!val('dc.showAmount', true)} onChange={(e) => set('dc.showAmount', e.currentTarget.checked)} />
                <SimpleGrid cols={{ base: 1, sm: 2 }}>
                  <NumberInput label="E-way bill threshold" description="An e-way bill number is asked for above this value" prefix="₹" thousandSeparator="," min={0} value={val('dc.ewayThreshold', 50000)} onChange={(v) => set('dc.ewayThreshold', Number(v) || 0)} />
                  <TextInput label="Default transporter" value={val('dc.defaultTransporter', '')} onChange={(e) => set('dc.defaultTransporter', e.currentTarget.value)} />
                </SimpleGrid>
                <TextInput label="Company state (place of supply fallback)" placeholder="e.g. Tamil Nadu (33). Empty = from the company GSTIN" value={val('dc.companyState', '')} onChange={(e) => set('dc.companyState', e.currentTarget.value)} />
                <Textarea label="Statement printed on the DC" autosize minRows={2} value={val('dc.statement', '')} onChange={(e) => set('dc.statement', e.currentTarget.value)} />
                <Group><Button disabled={!dirty(DC)} loading={busy === 'dc'} onClick={() => saveKeys('dc', DC)}>Save</Button></Group>
              </Stack>
            </Card>
            <Card p="lg" id="sla" style={{ scrollMarginTop: 72 }}>
              <Title order={5} mb="xs">SLA targets</Title>
              <Text size="sm" c="dimmed" mb="md">Time allowed for each step of the life cycle. Past the target a request or document shows <Badge size="xs" color="red">Overdue</Badge>, appears in the reminders and in the daily digest.</Text>
              <SimpleGrid cols={{ base: 2, sm: 4 }}>
                <NumberInput label="Approve (hours)" min={0} value={val('sla.approvalHours', 24)} onChange={(v) => set('sla.approvalHours', Number(v) || 0)} />
                <NumberInput label="Accept (hours)" min={0} value={val('sla.acceptHours', 24)} onChange={(v) => set('sla.acceptHours', Number(v) || 0)} />
                <NumberInput label="Dispatch (days)" min={0} value={val('sla.dispatchDays', 2)} onChange={(v) => set('sla.dispatchDays', Number(v) || 0)} />
                <NumberInput label="Acknowledge (days)" min={0} value={val('sla.ackDays', 3)} onChange={(v) => set('sla.ackDays', Number(v) || 0)} />
                <NumberInput label="Receive return (days)" min={0} value={val('sla.returnDays', 3)} onChange={(v) => set('sla.returnDays', Number(v) || 0)} />
                <NumberInput label="PO grace (days)" description="after expected date" min={0} value={val('sla.poGraceDays', 0)} onChange={(v) => set('sla.poGraceDays', Number(v) || 0)} />
                <NumberInput label="Joiner kit lead (days)" description="before joining" min={0} value={val('sla.joinerLeadDays', 7)} onChange={(v) => set('sla.joinerLeadDays', Number(v) || 0)} />
                <NumberInput label="Budget warning (%)" min={0} max={100} value={val('sla.budgetWarnPct', 90)} onChange={(v) => set('sla.budgetWarnPct', Number(v) || 0)} />
              </SimpleGrid>
              <Group mt="md"><Button disabled={!dirty(SLA)} loading={busy === 'sla'} onClick={() => saveKeys('sla', SLA)}>Save</Button></Group>
            </Card>
            <Card p="lg">
              <Title order={5} mb="xs">Reminders and daily digest</Title>
              <Text size="sm" c="dimmed" mb="md">At 08:00 IST the daily job refreshes every user's reminders and mails each user of the roles below one digest of their open reminders (never twice a day). Users snooze or dismiss reminders for themselves.</Text>
              <Stack gap="sm">
                <Switch label="Send the daily digest mail" checked={val('reminders.digest', true) !== false} onChange={(e) => set('reminders.digest', e.currentTarget.checked)} />
                <TagsInput label="Roles that get the digest" data={s?.roles || []} value={val('reminders.digestRoles', s?.roles || [])} onChange={(v) => set('reminders.digestRoles', v)} />
                <Group>
                  <Button disabled={!dirty(REM)} loading={busy === 'rem'} onClick={() => saveKeys('rem', REM)}>Save</Button>
                  <Button variant="default" loading={busy === 'remrun'} onClick={() => run('remrun', () => api('/reminders/run', { method: 'POST' }), 'Reminders refreshed')}>Refresh reminders now</Button>
                </Group>
              </Stack>
            </Card>
            <Card p="lg">
              <Title order={5} mb="xs">Uniform entitlement</Title>
              <Text size="sm" c="dimmed" mb="md">Pieces each employee gets per category every cycle. Employees whose last issue is older than the cycle show as due on the Employees page and in HR reminders.</Text>
              <Table verticalSpacing={4}>
                <Table.Thead><Table.Tr><Table.Th>Category</Table.Th><Table.Th>Pieces</Table.Th><Table.Th>Every (months)</Table.Th><Table.Th /></Table.Tr></Table.Thead>
                <Table.Tbody>
                  {(val('entitlements', []) as any[]).map((e, i, all) => (
                    <Table.Tr key={i}>
                      <Table.Td><TextInput size="xs" value={e.category} onChange={(x) => set('entitlements', all.map((y, j) => (j === i ? { ...y, category: x.currentTarget.value } : y)))} list="cat-list" /></Table.Td>
                      <Table.Td><NumberInput size="xs" w={80} min={1} value={e.qty} onChange={(v) => set('entitlements', all.map((y, j) => (j === i ? { ...y, qty: Number(v) || 1 } : y)))} /></Table.Td>
                      <Table.Td><NumberInput size="xs" w={80} min={1} max={60} value={e.months} onChange={(v) => set('entitlements', all.map((y, j) => (j === i ? { ...y, months: Number(v) || 12 } : y)))} /></Table.Td>
                      <Table.Td><Button size="compact-xs" variant="subtle" color="red" onClick={() => set('entitlements', all.filter((_, j) => j !== i))}>Remove</Button></Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
              <datalist id="cat-list">{(s?.categories || []).map((c: any) => <option key={c.name} value={c.name} />)}</datalist>
              <Group mt="sm">
                <Button size="xs" variant="light" onClick={() => set('entitlements', [...(val('entitlements', []) as any[]), { category: '', qty: 1, months: 12 }])}>Add rule</Button>
                <Button disabled={!dirty(ENT)} loading={busy === 'ent'} onClick={() => saveKeys('ent', ENT)}>Save</Button>
              </Group>
            </Card>            <Card p="lg">
              <Title order={5} mb="xs">Request approval</Title>
              <Text size="sm" c="dimmed" mb="md">Mandatory: a request goes to the site's approver (OP manager, or a user marked Approver for the site) first and no DC can be issued until it is approved. Optional: it goes straight to the stores. Each customer can override this in Customers.</Text>
              <Stack gap="sm">
                <SegmentedControl value={val('approvalDefault', 'Optional')} onChange={(v) => set('approvalDefault', v)} data={['Mandatory', 'Optional']} />
                <TagsInput label="Storekeeper e-mails" description="Receive store request mails and the daily reorder digest. Users whose role can see stock (Store Manager) are added automatically." value={val('storekeeperEmails', [])} onChange={(v) => set('storekeeperEmails', v)} splitChars={[',', ';', ' ']} />
                <Group><Button disabled={!dirty(APPROVAL)} loading={busy === 'ap'} onClick={() => saveKeys('ap', APPROVAL)}>Save</Button></Group>
              </Stack>
            </Card>

            <Card p="lg">
              <Title order={5} mb="xs">Mail</Title>
              <Text size="sm" c="dimmed" mb="md">
                Draft first: the mail waits in the <Anchor size="sm" onClick={() => nav('/outbox')}>Outbox</Anchor> for you to check and send. Auto-send: it goes out at once{s?.mailProvider === 'graph' ? ` from ${s?.mailSender}` : ', but only when the server is set up to send mail (it is not: mails wait in the Outbox)'}.
              </Text>
              <Table mb="md">
                <Table.Tbody>
                  {MAILTYPES.map((t) => (
                    <Table.Tr key={t}>
                      <Table.Td><Text size="sm">{s.mailLabels[t]}</Text></Table.Td>
                      <Table.Td ta="right"><SegmentedControl size="xs" value={val(`mail.types.${t}.mode`, 'auto')} onChange={(v) => set(`mail.types.${t}.mode`, v)} data={[{ value: 'draft', label: 'Draft first' }, { value: 'auto', label: 'Auto-send' }]} /></Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
              <Stack gap="sm">
                <Switch label="Daily 08:00 IST digest of items that reached reorder level" description="To admins and Store Managers. Uses the mode set above for that mail." checked={!!val('mail.rolDigest', false)} onChange={(e) => set('mail.rolDigest', e.currentTarget.checked)} />
                <TextInput label="App address for links in mails" placeholder="https://uniforms.example.com" value={val('mail.appUrl')} onChange={(e) => set('mail.appUrl', e.currentTarget.value)} />
                <Textarea label="Signature" autosize minRows={1} value={val('mail.signature')} onChange={(e) => set('mail.signature', e.currentTarget.value)} />
                <Group><Button disabled={!dirty(MAIL)} loading={busy === 'mail'} onClick={() => saveKeys('mail', MAIL)}>Save</Button></Group>
              </Stack>
            </Card>

            <Card p="lg">
              <Title order={5} mb="xs">Inventory budget</Title>
              <Text size="sm" c="dimmed" mb="md">Compares current stock value against maintained stock cover in days or months (cap = target cover x average burn). Within Budget up to 100%, Out of Budget above 100%.</Text>
              <SimpleGrid cols={{ base: 1, sm: 3 }}>
                <div>
                  <Text size="sm" fw={500} mb={4}>Cover unit</Text>
                  <SegmentedControl fullWidth value={val('inventoryBudget.targetStockUnit', 'days')} onChange={(u) => set('inventoryBudget.targetStockUnit', u)} data={[{ value: 'days', label: 'Days' }, { value: 'months', label: 'Months' }]} />
                </div>
                {val('inventoryBudget.targetStockUnit', 'days') === 'months' ? (
                  <NumberInput label="Target cover (months)" min={0.5} max={24} step={0.5} decimalScale={1} value={val('inventoryBudget.targetMonths', 2)} onChange={(v) => set('inventoryBudget.targetMonths', v)} />
                ) : (
                  <NumberInput label="Target cover (days)" min={1} max={730} step={5} value={val('inventoryBudget.targetStockDays', 60)} onChange={(v) => set('inventoryBudget.targetStockDays', v)} />
                )}
                <NumberInput label="Manual cap" description="Leave empty to use the formula" prefix="₹" min={0} thousandSeparator="," value={val('inventoryBudget.manualCap', '') ?? ''} onChange={(v) => set('inventoryBudget.manualCap', v === '' ? null : Number(v))} />
              </SimpleGrid>
              <Textarea mt="sm" label="Note" autosize minRows={2} value={val('inventoryBudget.note')} onChange={(e) => set('inventoryBudget.note', e.currentTarget.value)} />
              <Group mt="sm"><Button disabled={!dirty(IB)} loading={busy === 'ib'} onClick={() => saveKeys('ib', IB)}>Save</Button></Group>
            </Card>

            <Card p="lg">
              <Title order={5} mb="xs">Sample data</Title>
              <Text size="sm" c="dimmed" mb="md">About 3 months of example transactions to try every screen. Remove it before going live.</Text>
              <Group>
                <Button leftSection={<IconFlask size={16} />} loading={busy === 'demo'} disabled={s?.hasDemo} onClick={() => run('demo', () => api('/admin/demo', { method: 'POST' }), 'Sample data loaded')}>Load sample data</Button>
                <Button variant="default" color="red" loading={busy === 'undemo'} disabled={!s?.hasDemo} onClick={() => confirmRun('Remove sample data?', 'Deletes the sample transactions and sample employees.', 'Remove', 'undemo', () => api('/admin/demo', { method: 'DELETE' }), 'Sample data removed')}>Remove sample data</Button>
                {s?.hasDemo && <Badge color="orange" variant="light">Sample data is loaded</Badge>}
              </Group>
            </Card>

            <Card p="lg">
              <Title order={5} mb="xs">Antigravity history</Title>
              <Text size="sm" c="dimmed" mb="md">Imports the Antigravity DCs, purchase orders with goods receipts and returns from June 2026 onward. Duplicates are skipped; everything imported can be removed in one click.</Text>
              <Group>
                <Button leftSection={<IconFileImport size={16} />} loading={busy === 'ag'} disabled={!!s?.antigravity?.imported}
                  onClick={() => run('ag', async () => { const r = await api('/admin/antigravity', { method: 'POST' }); setAgResult(r); }, 'Antigravity history imported')}>
                  Import Antigravity history
                </Button>
                <Button variant="default" color="red" loading={busy === 'unag'} disabled={!s?.antigravity?.imported}
                  onClick={() => confirmRun('Remove imported Antigravity history?', `Deletes the ${s?.antigravity?.imported} imported transactions. Nothing entered by hand is touched.`, 'Remove', 'unag', () => api('/admin/antigravity', { method: 'DELETE' }).then(() => setAgResult(null)), 'Imported history removed')}>
                  Remove imported history
                </Button>
              </Group>
              {agResult && <Text size="xs" c="dimmed" mt="xs">Created {agResult.created.Delivery} DCs, {agResult.created.Purchase} POs, {agResult.created.Return} returns. {agResult.negativeSkus} SKUs now below zero.</Text>}
            </Card>
          </Stack>
        </Grid.Col>

        <Grid.Col span={{ base: 12, lg: 6 }}>
          <Stack gap="lg">
            <Card p="lg">
              <Title order={5} mb="xs">Company</Title>
              <Text size="sm" c="dimmed" mb="md">Printed on delivery challans and purchase orders.</Text>
              <Stack gap="sm">
                <TextInput label="Company name" value={val('companyName')} onChange={(e) => set('companyName', e.currentTarget.value)} />
                <Textarea label="Address" autosize minRows={2} value={val('companyAddress')} onChange={(e) => set('companyAddress', e.currentTarget.value)} />
                <SimpleGrid cols={{ base: 1, sm: 3 }}>
                  <TextInput label="GSTIN" value={val('companyGstin')} onChange={(e) => set('companyGstin', e.currentTarget.value)} />
                  <TextInput label="Phone" value={val('companyPhone')} onChange={(e) => set('companyPhone', e.currentTarget.value)} />
                  <TextInput label="E-mail" value={val('companyEmail')} onChange={(e) => set('companyEmail', e.currentTarget.value)} />
                </SimpleGrid>
                <NumberInput label="Budget per head per month" prefix="₹" min={1} value={val('budgetPerHead', 250)} onChange={(v) => set('budgetPerHead', Number(v) || 0)} description="The legacy flat rate: used before April 2026 and when Budget rates is set to Flat (legacy)" />
                <Group><Button disabled={!dirty(COMPANY)} loading={busy === 'co'} onClick={() => saveKeys('co', COMPANY)}>Save</Button></Group>
              </Stack>
            </Card>

            <RateTableCard />

            <Card p="lg">
              <Title order={5} mb="xs">PO and DC documents (PDF)</Title>
              <Stack gap="sm">
                <Group align="flex-end">
                  {val('pdf.logo') ? <Image src={val('pdf.logo')} h={48} w="auto" fit="contain" alt="Logo" /> : <Text size="sm" c="dimmed">No logo</Text>}
                  <FileButton onChange={onLogo} accept="image/png,image/jpeg">{(p) => <Button {...p} size="xs" variant="default" leftSection={<IconUpload size={14} />}>Upload logo</Button>}</FileButton>
                  {val('pdf.logo') && <Button size="xs" variant="subtle" color="red" onClick={() => set('pdf.logo', '')}>Remove</Button>}
                </Group>
                <Textarea label="PO terms and conditions" autosize minRows={3} value={val('pdf.poTerms')} onChange={(e) => set('pdf.poTerms', e.currentTarget.value)} />
                <Textarea label="DC declaration" autosize minRows={1} value={val('pdf.dcDeclaration')} onChange={(e) => set('pdf.dcDeclaration', e.currentTarget.value)} />
                <SimpleGrid cols={{ base: 1, sm: 2 }}>
                  <TagsInput label="DC signature labels" description="Up to 4, in order" value={val('pdf.dcSignatures', [])} onChange={(v) => set('pdf.dcSignatures', v)} maxTags={4} />
                  <TagsInput label="PO signature labels" description="Up to 4, in order" value={val('pdf.poSignatures', [])} onChange={(v) => set('pdf.poSignatures', v)} maxTags={4} />
                </SimpleGrid>
                <Group><Button disabled={!dirty(PDF)} loading={busy === 'pdf'} onClick={() => saveKeys('pdf', PDF)}>Save</Button></Group>
              </Stack>
            </Card>

            <Card p="lg">
              <Title order={5} mb="xs">Data and backup</Title>
              <Text size="sm" c="dimmed" mb="md">{s?.storage === 'sharepoint' ? 'Data is one file in SharePoint (Data folder); a copy goes to the Backups folder every day.' : 'All data is one file in this folder. A copy is saved every day (last 30 kept).'}</Text>
              <Code block mb="md">{s?.dataDir}</Code>
              <SimpleGrid cols={{ base: 2, sm: 4 }} mb="md">
                {s && Object.entries(s.counts).map(([k, v]: any) => (
                  <div key={k}>
                    <Text size="xs" c="dimmed" tt="capitalize">{k}</Text>
                    <Text fw={700} className="num">{v}</Text>
                  </div>
                ))}
              </SimpleGrid>
              <Switch mb="md" label="Allow deliveries when stock is not enough" description="Off is safer: deliveries that would take stock below zero are blocked."
                checked={!!s?.allowNegativeStock}
                onChange={(e) => { const v = e.currentTarget.checked; confirmRun(v ? 'Allow negative stock?' : 'Block over-issue again?', v ? 'Deliveries will no longer be stopped when stock is short.' : 'Deliveries that need more than the available stock will be blocked.', v ? 'Allow' : 'Block', 'neg', () => api('/settings', { method: 'PUT', body: { allowNegativeStock: v } }), 'Setting saved'); }} />
              <Group>
                <Button variant="default" leftSection={<IconDatabaseExport size={16} />} onClick={() => download('/admin/backup')}>Download backup</Button>
                <Button variant="subtle" color="red" leftSection={<IconTrash size={16} />} onClick={resetTx} loading={busy === 'reset'}>Delete all transactions</Button>
              </Group>
            </Card>

            {authMode === 'local' && (
              <Card p="lg">
                <Title order={5} mb="md">Change your password</Title>
                <form onSubmit={(e) => { e.preventDefault(); run('pw', () => api('/auth/password', { method: 'POST', body: pw }).then(() => setPw({ current: '', next: '' })), 'Password changed'); }}>
                  <SimpleGrid cols={{ base: 1, sm: 2 }}>
                    <PasswordInput label="Current password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.currentTarget.value })} required />
                    <PasswordInput label="New password" description="At least 6 characters" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.currentTarget.value })} required />
                  </SimpleGrid>
                  <Button type="submit" mt="md" loading={busy === 'pw'}>Update password</Button>
                </form>
              </Card>
            )}

            <Card p="lg">
              <Title order={5} mb="md">Activity log</Title>
              <Stack gap={8} mah={300} style={{ overflow: 'auto' }}>
                {(audit.data || []).slice(0, 80).map((a, i) => (
                  <Group key={i} justify="space-between" wrap="nowrap" gap="sm">
                    <Text size="sm" truncate>
                      <b>{a.user}</b> {a.action} {a.entity} {a.entityId !== '-' ? a.entityId : ''} {a.detail ? `. ${a.detail}` : ''}
                    </Text>
                    <Text size="xs" c="dimmed" style={{ flexShrink: 0 }}>{dateTime(a.at)}</Text>
                  </Group>
                ))}
              </Stack>
            </Card>
          </Stack>
        </Grid.Col>
      </Grid>
    </>
  );
}
