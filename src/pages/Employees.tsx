import { useEffect, useMemo, useState } from 'react';
import { Badge, Button, Group, Modal, Select, SimpleGrid, Stack, Switch, Text, TextInput, Tooltip } from '@mantine/core';
import { DatePickerInput } from '@mantine/dates';
import { IconAlarm, IconAlertTriangle, IconClipboardList, IconFileImport, IconUserPlus, IconUsers } from '@tabler/icons-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import dayjs from 'dayjs';
import { api } from '../api';
import { notifyError, notifyOk, useApi, useMasters, useRole } from '../data';
import { date } from '../format';
import { DataTable, EmptyState, KpiCard, PageHeader, StatusBadge } from '../components/ui';
import { ImportDialog } from '../components/ImportDialog';
import { ActiveFilters, QuickChips } from '../components/Filters';

const DESIGNATIONS = ['Housekeeping', 'Security', 'Technician', 'Supervisor', 'Gardener', 'Electrician', 'Plumber', 'Driver', 'Front office', 'Other'];
export const SIZE_FIELDS: [string, string][] = [['shirt', 'Shirt'], ['pant', 'Pant'], ['tshirt', 'T-shirt'], ['shoe', 'Shoe'], ['coat', 'Coat']];

/** add or edit an employee / new joiner (HR) */
export function EmployeeForm({ value, onClose, onSaved }: { value: any | null; onClose: () => void; onSaved: (e: any) => void }) {
  const { sites } = useMasters();
  const [e, setE] = useState<any>(value);
  const [busy, setBusy] = useState(false);
  useEffect(() => setE(value), [value]);
  const siteOptions = sites.filter((s) => s.active !== false).map((s) => ({ value: s.id, label: s.name }));
  const save = async () => {
    setBusy(true);
    try {
      const body = { ...e, joiningDate: e.joiningDate ? dayjs(e.joiningDate).format('YYYY-MM-DD') : '' };
      for (const k of ['entitlement', 'dueCount', 'overdueCount', 'nextDue', 'siteName']) delete body[k];
      const r = e.id ? await api(`/employees/${e.id}`, { method: 'PUT', body }) : await api('/employees', { method: 'POST', body });
      notifyOk(e.id ? 'Employee saved' : `${r.name} added${r.status === 'Joining' ? ' as a new joiner' : ''}`);
      onSaved(r);
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal opened={!!value} onClose={onClose} size="lg" title={<Text fw={700}>{e?.id ? `Edit ${e.name}` : 'Add employee / new joiner'}</Text>}>
      {e && (
        <Stack>
          <SimpleGrid cols={{ base: 1, sm: 2 }}>
            <TextInput label="Full name" required value={e.name || ''} onChange={(x) => setE({ ...e, name: x.currentTarget.value })} />
            <TextInput label="Employee ID" description="Your employee code" value={e.employeeId || ''} onChange={(x) => setE({ ...e, employeeId: x.currentTarget.value })} />
            <Select label="Site" required data={siteOptions} value={e.siteId || null} onChange={(v) => setE({ ...e, siteId: v })} searchable />
            <Select label="Designation" data={DESIGNATIONS} value={e.designation || null} onChange={(v) => setE({ ...e, designation: v })} searchable clearable />
            <Select label="Gender" data={['Male', 'Female', 'Other']} value={e.gender || null} onChange={(v) => setE({ ...e, gender: v })} clearable />
            <TextInput label="Phone" value={e.phone || ''} onChange={(x) => setE({ ...e, phone: x.currentTarget.value })} />
            <DatePickerInput label="Joining date" description="A future date makes them a new joiner" valueFormat="DD MMM YYYY" value={e.joiningDate ? new Date(e.joiningDate) : null} onChange={(v) => setE({ ...e, joiningDate: v ? dayjs(v).format('YYYY-MM-DD') : '', status: e.id ? e.status : v && dayjs(v).isAfter(dayjs(), 'day') ? 'Joining' : 'Active' })} clearable />
            <Select label="Status" data={['Joining', 'Active', 'Exited']} value={e.status || 'Active'} onChange={(v) => setE({ ...e, status: v })} allowDeselect={false} />
          </SimpleGrid>
          <Text size="sm" fw={600}>Uniform sizes</Text>
          <SimpleGrid cols={{ base: 2, sm: 5 }}>
            {SIZE_FIELDS.map(([k, l]) => <TextInput key={k} label={l} size="xs" value={e.sizes?.[k] || ''} onChange={(x) => setE({ ...e, sizes: { ...(e.sizes || {}), [k]: x.currentTarget.value } })} />)}
          </SimpleGrid>
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose}>Cancel</Button>
            <Button onClick={save} loading={busy} disabled={!e.name || !e.siteId}>{e.id ? 'Save' : 'Add'}</Button>
          </Group>
        </Stack>
      )}
    </Modal>
  );
}

export default function Employees() {
  const nav = useNavigate();
  const role = useRole();
  const [params, setParams] = useSearchParams();
  const { sites, reload: reloadMasters } = useMasters();
  const { data, loading, reload } = useApi<any[]>('/people');
  const [edit, setEdit] = useState<any | null>(null);
  const [importing, setImporting] = useState(false);
  const soon = params.get('soon') === '1';
  const status = params.get('status') || 'current';
  const due = params.get('due') === '1';
  const site = params.get('site');
  useEffect(() => {
    if (params.get('add') === '1' && role.canEditEmployees) {
      setEdit({ status: 'Joining', sizes: {}, siteId: sites.length === 1 ? sites[0].id : null });
      const p = new URLSearchParams(params);
      p.delete('add');
      setParams(p, { replace: true });
    }
  }, [params, role.canEditEmployees, setParams, sites]);
  const set = (k: string, v: string | null) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    setParams(p, { replace: true });
  };
  const rows = useMemo(() => (data || []).filter((e) => (status === 'all' ? true : status === 'current' ? e.status !== 'Exited' : e.status === status) && (!due || e.overdueCount > 0) && (!soon || (!(e.overdueCount > 0) && (e.entitlement || []).some((x: any) => x.state === 'soon'))) && (!site || e.siteId === site)), [data, status, due, soon, site]);
  const counts = useMemo(() => ({ joining: (data || []).filter((e) => e.status === 'Joining').length, due: (data || []).filter((e) => e.overdueCount > 0).length }), [data]);
  // v4.2.0 KPI cards (tooltip + click filters the list)
  const inSite = (data || []).filter((e) => !site || e.siteId === site);
  const current = inSite.filter((e) => e.status !== 'Exited');
  const joiners = inSite.filter((e) => e.status === 'Joining');
  const dueList = current.filter((e) => e.overdueCount > 0);
  const soonList = current.filter((e) => !(e.overdueCount > 0) && (e.entitlement || []).some((x: any) => x.state === 'soon'));
  const top3 = (list: any[]): [string, string][] => { const m = new Map<string, number>(); for (const e of list) m.set(e.siteName || '–', (m.get(e.siteName || '–') || 0) + 1); return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => [k, String(v)]); };
  const scope = `; today`;

  return (
    <>
      <PageHeader
        title="Employees"
        subtitle="Staff who receive uniforms: new joiners with their sizes and joining date, issue history and entitlement (Settings > Entitlements). Open an employee for everything issued to them."
        actions={<>
          {role.can('employees.import') && <Button variant="default" leftSection={<IconFileImport size={16} />} onClick={() => setImporting(true)}>Import employees</Button>}
          {role.canEditEmployees && <Button leftSection={<IconUserPlus size={16} />} onClick={() => setEdit({ status: 'Joining', sizes: {}, siteId: sites.length === 1 ? sites[0].id : null })}>Add employee / joiner</Button>}
        </>}
      />
      <SimpleGrid cols={{ base: 2, md: 4 }} mb="md">
        <KpiCard label="Current employees" value={current.length} hint="joining or active" icon={IconUsers} color="indigo" loading={loading && !data} active={status === 'current' && !due && !soon && !!params.get('status')}
          info={{ what: 'Employees who receive uniforms now or soon (not exited).', formula: 'status Joining or Active', scope, topTitle: 'Top sites', top: top3(current) }}
          onClick={() => setParams(new URLSearchParams(site ? { site } : {}), { replace: true })} drillHint="Click to list them (clears the other filters)" />
        <KpiCard label="New joiners" value={joiners.length} hint="status Joining" icon={IconUserPlus} color="violet" loading={loading && !data} active={status === 'Joining'}
          info={{ what: 'People joining soon, who need a first uniform kit.', formula: 'status = Joining (joining date in the future or kit not issued)', scope, topTitle: 'Top sites', top: top3(joiners) }}
          onClick={() => set('status', status === 'Joining' ? null : 'Joining')} drillHint={status === 'Joining' ? 'Click to clear the filter' : 'Click to list the joiners'} />
        <KpiCard label="Replacement due" value={dueList.length} hint="entitlement cycle passed" icon={IconAlertTriangle} color={dueList.length ? 'red' : 'teal'} loading={loading && !data} active={due}
          info={{ what: 'Employees with at least one uniform category past its replacement cycle (Settings > Entitlements).', formula: 'last issue + cycle months < today', scope, topTitle: 'Top sites', top: top3(dueList) }}
          onClick={() => set('due', due ? null : '1')} drillHint={due ? 'Click to show all again' : 'Click to list them'} />
        <KpiCard label="Due soon" value={soonList.length} hint="within the next month" icon={IconAlarm} color="orange" loading={loading && !data} active={soon}
          info={{ what: 'Employees whose next replacement is coming up soon but not passed yet.', formula: 'entitlement state = soon', scope, topTitle: 'Top sites', top: top3(soonList) }}
          onClick={() => set('soon', soon ? null : '1')} drillHint={soon ? 'Click to clear the filter' : 'Click to list them'} />
      </SimpleGrid>
      <Group mb="md" gap="sm" wrap="wrap">
        <QuickChips label="Status" value={status === 'current' ? '' : status} onChange={(v) => set('status', v || null)} options={[{ value: '', label: 'Current' }, { value: 'Joining', label: 'Joining', count: counts.joining, color: 'violet' }, { value: 'Active', label: 'Active', color: 'teal' }, { value: 'Exited', label: 'Exited', color: 'gray' }, { value: 'all', label: 'All' }]} />
        {sites.length > 1 && <Select placeholder="All my sites" data={sites.filter((s) => s.active !== false).map((s) => ({ value: s.id, label: s.name }))} value={site} onChange={(v) => set('site', v)} searchable clearable w={240} />}
        <Switch label={`Replacement due (${counts.due})`} checked={due} onChange={(e) => set('due', e.currentTarget.checked ? '1' : null)} />
      </Group>
      <ActiveFilters params={params} setParams={setParams} defs={[{ key: 'status', label: 'Status' }, { key: 'site', label: 'Site', format: (v) => sites.find((s) => s.id === v)?.name || v }, { key: 'due', label: 'Replacement due', format: () => 'yes' }, { key: 'soon', label: 'Due soon', format: () => 'yes' }]} />
      <DataTable
        data={rows}
        loading={loading}
        tableId="employees"
        exportName="employees"
        searchKeys={['name', 'employeeId', 'siteName', 'designation', 'phone']}
        searchPlaceholder="Search name, ID, site"
        onRowClick={(e) => nav(`/employees/${e.id}`)}
        defaultSort={{ key: 'name', dir: 'asc' }}
        columns={[
          { key: 'employeeId', label: 'Emp ID', render: (e) => <Text size="sm" ff="monospace">{e.employeeId}</Text> },
          { key: 'name', label: 'Name', render: (e) => <Text size="sm" fw={500}>{e.name}</Text> },
          { key: 'siteName', label: 'Site' },
          { key: 'designation', label: 'Designation' },
          { key: 'status', label: 'Status', render: (e) => <StatusBadge status={e.status || 'Active'} size="xs" /> },
          { key: 'joiningDate', label: 'Joining', render: (e) => (e.joiningDate ? date(e.joiningDate) : '') },
          { key: 'sizes', label: 'Sizes', sortable: false, defaultHidden: true, exportValue: (e) => SIZE_FIELDS.map(([k, l]) => (e.sizes?.[k] ? `${l} ${e.sizes[k]}` : '')).filter(Boolean).join(', '), render: (e) => <Text size="xs">{SIZE_FIELDS.map(([k, l]) => (e.sizes?.[k] ? `${l} ${e.sizes[k]}` : '')).filter(Boolean).join(' . ')}</Text> },
          {
            key: 'nextDue', label: 'Entitlement', sortValue: (e) => e.nextDue || '9999',
            exportValue: (e) => e.entitlement?.filter((x: any) => x.state !== 'ok').map((x: any) => `${x.category} ${x.state}`).join(', '),
            render: (e) => {
              const bad = (e.entitlement || []).filter((x: any) => x.state === 'overdue' || x.state === 'soon');
              if (!bad.length) return <Text size="xs" c="dimmed">{e.nextDue ? `Next ${date(e.nextDue)}` : ''}</Text>;
              return <Group gap={4}>{bad.slice(0, 3).map((x: any) => <Tooltip key={x.category} label={`${x.category}: ${x.entitled} every ${x.months} months. Last issue ${x.lastIssue ? date(x.lastIssue) : 'never'}, due ${date(x.dueOn)}`}><Badge size="xs" color={x.state === 'overdue' ? 'red' : 'orange'} variant="light">{x.category}</Badge></Tooltip>)}</Group>;
            },
          },
          { key: 'phone', label: 'Phone', defaultHidden: true },
          {
            key: '_act', label: '', sortable: false,
            render: (e) => role.canRaiseRequest && e.status !== 'Exited' ? (
              <Tooltip label={e.status === 'Joining' ? 'Raise the new-joiner uniform request' : 'Raise a replacement request'}>
                <Button size="compact-xs" variant="light" leftSection={<IconClipboardList size={12} />} onClick={(x) => { x.stopPropagation(); nav(`/requests/new?kind=${encodeURIComponent(e.status === 'Joining' ? 'New joiner' : 'Replacement')}&employee=${e.id}`); }}>Request</Button>
              </Tooltip>
            ) : null,
          },
        ]}
        empty={<EmptyState title="No employees" message={role.canEditEmployees ? 'Add employees and new joiners here, or load them from Excel with Import employees.' : 'No employee at your sites yet.'} />}
      />
      <ImportDialog kind="employees" title="Import employees and new joiners" opened={importing} onClose={() => setImporting(false)} onDone={reload} matchLabel="Emp ID"
        help="Download the template, fill one row per employee (Emp ID, name, site, designation, joining date, status, sizes) and upload it. Site names are matched to your sites, with suggestions for typing mistakes. Rows with an Emp ID that already exists update that employee, or are skipped if you choose so. The whole import can be undone." />
      <EmployeeForm value={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); reloadMasters(); }} />
    </>
  );
}
