import { useEffect, useMemo, useState } from 'react';
import { Alert, Badge, Button, Card, Group, Modal, MultiSelect, PasswordInput, Select, SimpleGrid, Stack, Switch, Text, TextInput, Tooltip } from '@mantine/core';
import { modals } from '@mantine/modals';
import { IconAlertTriangle, IconEye, IconFileImport, IconInfoCircle, IconLock, IconMapPin, IconUserPlus } from '@tabler/icons-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { DEFAULT_ROLE_NAMES, notifyError, notifyOk, useApi, useAuth, useMasters } from '../data';
import { dateTime } from '../format';
import { DataTable, PageHeader } from '../components/ui';
import { ImportDialog } from '../components/ImportDialog';
import { ActiveFilters, QuickChips } from '../components/Filters';

const ROLE_COLOR: Record<string, string> = { Admin: 'grape', 'Store Manager': 'orange', 'Help Desk': 'teal', 'Shift Incharge / Supervisor': 'blue', 'HR Recruiter': 'violet' };

export default function Users() {
  const { data, loading, reload } = useApi<any[]>('/users');
  const { data: rolesData } = useApi<{ roles: { name: string; help: string; scope: string; perms: string[]; users: number }[] }>('/roles');
  const { user, authMode, setViewAs, setViewAsUser } = useAuth();
  const { opManagers, sites, customers, settings, siteById, org } = useMasters();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const [edit, setEdit] = useState<any | null>(null);
  const [importing, setImporting] = useState(false);
  const [preview, setPreview] = useState<{ count: number; all: boolean; sites: any[] } | null>(null);
  const roleFilter = params.get('role') || '';
  const scopeFilter = params.get('scope') || '';
  // ?edit=USERID opens that user (Roles page "Assign sites to users", the preview banner "Back to this user")
  useEffect(() => {
    const id = params.get('edit');
    if (id && data) {
      const u = data.find((x) => x.id === id);
      if (u) setEdit({ ...u, password: '' });
      const p = new URLSearchParams(params);
      p.delete('edit');
      setParams(p, { replace: true });
    }
  }, [params, data, setParams]);
  // v4.3.0: live count of the sites the scope being edited covers
  const scopeKey = edit ? JSON.stringify([edit.role, edit.siteIds, edit.customerCodes, edit.segments, edit.businessUnits, edit.regions, edit.opManagerId]) : '';
  useEffect(() => {
    if (!edit) return setPreview(null);
    const t = setTimeout(() => {
      api<any>('/users/scope-preview', { method: 'POST', body: { role: edit.role, siteIds: edit.siteIds || [], customerCodes: edit.customerCodes || [], segments: edit.segments || [], businessUnits: edit.businessUnits || [], regions: edit.regions || [], opManagerId: edit.opManagerId || null } })
        .then(setPreview).catch(() => setPreview(null));
    }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopeKey]);
  const setP = (k: string, v: string | null) => { const p = new URLSearchParams(params); if (v) p.set(k, v); else p.delete(k); setParams(p, { replace: true }); };
  const previewAs = (u: any) => setViewAsUser({ id: u.id, name: u.name }).then(() => nav('/'));
  const [busy, setBusy] = useState(false);
  const local = authMode === 'local';
  const roles = rolesData?.roles || [];
  const roleNamesList = roles.length ? roles.map((r) => r.name) : (settings.roles?.length ? settings.roles : DEFAULT_ROLE_NAMES);
  const roleOf = (name: string) => roles.find((r) => r.name === name);
  const siteOptions = useMemo(() => sites.filter((s) => s.active !== false).map((s) => ({ value: s.id, label: `${s.name}${s.siteCode ? ` (${s.siteCode})` : ''}` })), [sites]);
  const custOptions = useMemo(() => customers.filter((c) => c.active !== false).map((c) => ({ value: c.code, label: c.name })), [customers]);

  const save = async () => {
    setBusy(true);
    try {
      const body = { ...edit };
      if (!body.password) delete body.password;
      for (const k of ['perms', 'scope', 'roleHelp', 'viewAs', 'hasPassword', 'lastLogin', 'opManagerName', 'scopeSites', 'scopeAll', 'viewAsUser']) delete body[k];
      if (edit.id) await api(`/users/${edit.id}`, { method: 'PUT', body });
      else await api('/users', { method: 'POST', body });
      notifyOk(edit.id ? 'User saved' : 'User added');
      setEdit(null);
      reload();
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  };
  const toggle = (u: any, active: boolean) =>
    modals.openConfirmModal({
      title: `${active ? 'Enable' : 'Disable'} ${u.name}?`,
      children: <Text size="sm">{active ? 'They can sign in again.' : 'They can no longer sign in. Their history is kept.'}</Text>,
      labels: { confirm: active ? 'Enable' : 'Disable', cancel: 'Back' },
      confirmProps: { color: active ? 'teal' : 'red' },
      onConfirm: async () => {
        try {
          await api(`/users/${u.id}`, { method: 'PUT', body: { active } });
          reload();
        } catch (e) {
          notifyError(e);
        }
      },
    });
  const isAll = (u: any) => u.role === 'Admin' || roleOf(u.role)?.scope === 'all' || u.scopeAll;
  const scopeParts = (u: any) => [
    u.siteIds?.length ? `${u.siteIds.length} site${u.siteIds.length > 1 ? 's' : ''} picked` : '',
    u.customerCodes?.length ? `${u.customerCodes.length} customer${u.customerCodes.length > 1 ? 's' : ''}` : '',
    u.segments?.length ? `Segment ${u.segments.join(', ')}` : '',
    u.businessUnits?.length ? `BU ${u.businessUnits.join(', ')}` : '',
    u.regions?.length ? `Region ${u.regions.join(', ')}` : '',
    u.opManagerName ? `OP manager ${u.opManagerName}` : '',
  ].filter(Boolean);
  const scopeText = (u: any) => {
    if (isAll(u)) return <Tooltip label="This role sees every site"><Badge color="gray" variant="light">All sites</Badge></Tooltip>;
    if (!u.scopeSites) return <Tooltip label="An assigned-sites role with nothing linked: the user sees no requests, DCs, employees or budgets. Open the user and pick sites, customers or Segment / BU / Region." multiline w={300}><Badge color="red" variant="light" leftSection={<IconAlertTriangle size={10} />} data-scope-warning>No sites assigned: sees nothing</Badge></Tooltip>;
    return <Tooltip label={scopeParts(u).join(' · ')} multiline w={300}><Badge color="indigo" variant="light" leftSection={<IconMapPin size={10} />} data-scope-chip>{u.scopeSites} site{u.scopeSites === 1 ? '' : 's'}</Badge></Tooltip>;
  };
  const rows = (data || []).filter((u) => (!roleFilter || u.role === roleFilter) && (!scopeFilter || (scopeFilter === 'none' ? !isAll(u) && !u.scopeSites : scopeFilter === 'assigned' ? !isAll(u) : isAll(u))));
  const noScope = (data || []).filter((u) => u.active !== false && !isAll(u) && !u.scopeSites);
  const multi = (label: string, key: 'segments' | 'businessUnits' | 'regions', opts: string[], desc: string) => (
    <MultiSelect label={label} description={desc} data={[...new Set([...opts, ...(edit?.[key] || [])])]} value={edit?.[key] || []} onChange={(v) => setEdit({ ...edit, [key]: v })} searchable clearable />
  );
  const er = edit ? roleOf(edit.role) : null;

  return (
    <>
      <PageHeader title="Users" subtitle="Who can sign in, their role, and for assigned-sites roles the access scope: the sites they look after. The server checks the role and the sites on every action." actions={<>
        <Button variant="default" leftSection={<IconFileImport size={16} />} onClick={() => setImporting(true)}>User-site mapping (Excel)</Button>
        <Button leftSection={<IconUserPlus size={16} />} onClick={() => setEdit({ name: '', email: '', role: 'Shift Incharge / Supervisor', opManagerId: null, siteIds: [], customerCodes: [], segments: [], businessUnits: [], regions: [], approver: false, password: '' })}>Add user</Button>
      </>} />
      <Alert variant="light" color="blue" icon={<IconInfoCircle size={18} />} mb="md">
        {local ? 'Local mode: users sign in with the username and password set here (at least 8 characters; 5 wrong attempts lock the account for 15 minutes).' : 'Microsoft sign-in: a user signs in with their work account; the e-mail here must match it. Anyone not listed here (or disabled) sees an Access denied page.'}{' '}
        Change what each role can do in <b>Roles & permissions</b>. You can also load users from Excel in Data import.
        <Text size="sm" mt={6}><b>All sites</b> roles (Admin, Store Manager, Help Desk) see every site. <b>Assigned sites</b> roles (Shift Incharge / Supervisor, HR Recruiter and any role set so) see only the sites in the user's access scope: sites picked one by one, every site of the customers picked, every site of a Segment, Business unit or Region, and every site of an OP manager.</Text>
      </Alert>
      {noScope.length > 0 && (
        <Alert variant="light" color="red" icon={<IconAlertTriangle size={18} />} mb="md" title={`${noScope.length} active user${noScope.length === 1 ? '' : 's'} with no sites assigned`}>
          <Group justify="space-between" gap="xs"><Text size="sm">{noScope.map((u) => u.name).join(', ')}: they see nothing until sites are linked.</Text><Button size="xs" variant="light" color="red" onClick={() => setP('scope', 'none')}>Show them</Button></Group>
        </Alert>
      )}
      <SimpleGrid cols={{ base: 1, sm: 2, lg: 4 }} mb="md" spacing="sm">
        {roles.map((r) => (
          <Card key={r.name} p="sm">
            <Group justify="space-between" gap={4}>
              <Badge color={ROLE_COLOR[r.name] || 'gray'} variant="light">{r.name}</Badge>
              <Group gap={4}>
                <Tooltip label={roleFilter === r.name ? 'Click to show every user' : `Click to list the ${r.name} users`}><Button size="compact-xs" variant={roleFilter === r.name ? 'filled' : 'subtle'} color="gray" onClick={() => setP('role', roleFilter === r.name ? null : r.name)} data-role-count={r.name}>{r.users} user{r.users === 1 ? '' : 's'}</Button></Tooltip>
                {r.name !== 'Admin' && <Tooltip label="Preview the app as this role"><Button size="compact-xs" variant="subtle" leftSection={<IconEye size={12} />} onClick={() => setViewAs(r.name).then(() => nav('/'))}>Preview</Button></Tooltip>}
              </Group>
            </Group>
            <Text size="xs" c="dimmed" mt={6}>{r.help}</Text>
            <Text size="xs" mt={4}>{r.name === 'Admin' ? 'All permissions · all sites' : `${r.perms.length} permissions · ${r.scope === 'all' ? 'all sites' : 'assigned sites only'}`}</Text>
          </Card>
        ))}
      </SimpleGrid>
      <Group gap="sm" mb="sm" wrap="wrap">
        <QuickChips label="Access scope" value={scopeFilter} onChange={(v) => setP('scope', v || null)} options={[
          { value: '', label: 'All users' },
          { value: 'all', label: 'All sites' },
          { value: 'assigned', label: 'Assigned sites' },
          { value: 'none', label: 'No sites assigned', color: 'red', count: noScope.length },
        ]} />
      </Group>
      <ActiveFilters params={params} setParams={setParams} defs={[{ key: 'role', label: 'Role' }, { key: 'scope', label: 'Access scope', format: (v) => ({ all: 'All sites', assigned: 'Assigned sites', none: 'No sites assigned' } as any)[v] || v }]} />
      <DataTable
        data={data ? rows : null}
        loading={loading}
        tableId="users"
        exportName="users"
        searchKeys={['name', 'email', 'role', 'opManagerName']}
        onRowClick={(u) => setEdit({ ...u, password: '' })}
        defaultSort={{ key: 'name', dir: 'asc' }}
        columns={[
          { key: 'name', label: 'Name', render: (u) => <div><Text size="sm" fw={500}>{u.name}</Text><Text size="xs" c="dimmed">{u.email}</Text></div> },
          { key: 'role', label: 'Role', render: (u) => <Group gap={4}><Badge color={ROLE_COLOR[u.role] || 'gray'} variant="light">{u.role}</Badge>{u.approver && u.role !== 'Admin' && <Badge size="xs" color="orange" variant="outline">Approver</Badge>}</Group> },
          { key: 'scope', label: 'Access scope', sortValue: (u) => (isAll(u) ? 1e6 : u.scopeSites || 0), render: scopeText, exportValue: (u) => (isAll(u) ? 'All sites' : `${u.scopeSites || 0} sites: ${scopeParts(u).join('; ')}`) },
          { key: 'lastLogin', label: 'Last sign in', render: (u) => <Text size="xs" c="dimmed">{u.lastLogin ? dateTime(u.lastLogin) : 'Never'}</Text> },
          ...(local ? [{ key: 'hasPassword', label: 'Password', render: (u: any) => (u.hasPassword ? <Text size="xs">Set</Text> : <Text size="xs" c="orange">Not set</Text>) }] : []),
          {
            key: '_preview', label: '', sortable: false,
            render: (u) => (u.role !== 'Admin' && u.active !== false ? <Tooltip label={`See the app exactly as ${u.name} sees it (read-only)`}><Button size="compact-xs" variant="subtle" leftSection={<IconEye size={12} />} onClick={(e) => { e.stopPropagation(); previewAs(u); }}>Preview</Button></Tooltip> : null),
          },
          {
            key: 'active', label: 'Active', sortable: false,
            render: (u) => (u.id === user?.id ? <Badge variant="light">You</Badge> : <Switch size="xs" checked={u.active} onClick={(e) => e.stopPropagation()} onChange={(e) => toggle(u, e.currentTarget.checked)} aria-label={`${u.name} active`} />),
          },
        ]}
      />
      <Modal opened={!!edit} onClose={() => setEdit(null)} size="lg" title={<Text fw={700}>{edit?.id ? 'Edit user' : 'Add user'}</Text>}>
        {edit && (
          <Stack>
            <SimpleGrid cols={{ base: 1, sm: 2 }}>
              <TextInput label="Full name" required value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.currentTarget.value })} />
              <TextInput label={local ? 'Username or e-mail' : 'Work e-mail'} description={local ? 'Used to sign in. An e-mail address also receives mails.' : 'Must match the Microsoft sign-in address.'} required value={edit.email} onChange={(e) => setEdit({ ...edit, email: e.currentTarget.value })} />
            </SimpleGrid>
            <Select label="Role" data={roleNamesList} value={edit.role} onChange={(v) => setEdit({ ...edit, role: v })} disabled={edit.id === user?.id} allowDeselect={false} leftSection={edit.id === user?.id ? <IconLock size={14} /> : undefined} />
            {er && <Alert variant="light" color={ROLE_COLOR[edit.role] || 'gray'} p="xs"><Text size="xs">{er.help}</Text><Text size="xs" mt={4} fw={600}>{edit.role === 'Admin' || er.scope === 'all' ? 'Sees all sites.' : 'Sees only the sites linked below.'}</Text></Alert>}
            {(edit.role === 'Admin' || er?.scope === 'all') && <Text size="sm" c="dimmed">Access scope: <b>All sites</b> (set by the role). Change the role's scope in Roles &amp; permissions to limit it.</Text>}
            {edit.role !== 'Admin' && er?.scope !== 'all' && (
              <Card withBorder p="sm" radius="md" data-access-scope>
                <Group justify="space-between" mb={6}>
                  <Text size="sm" fw={600}>Access scope</Text>
                  {preview && (preview.count ? <Tooltip label={preview.sites.slice(0, 12).map((s: any) => s.name).join(', ') + (preview.sites.length > 12 ? '…' : '')} multiline w={320}><Badge color="indigo" variant="light" leftSection={<IconMapPin size={10} />}>{preview.count} site{preview.count === 1 ? '' : 's'}</Badge></Tooltip>
                    : <Badge color="red" variant="light" leftSection={<IconAlertTriangle size={10} />}>No sites assigned: sees nothing</Badge>)}
                </Group>
                <Text size="xs" c="dimmed" mb="xs">The user sees a site when it matches any line below. Segment, Business unit and Region work together: Residential + TN = Residential sites in TN.</Text>
                <Stack gap="xs">
                  <MultiSelect label="Sites" placeholder="Pick the sites this user looks after" data={siteOptions} value={edit.siteIds || []} onChange={(v) => setEdit({ ...edit, siteIds: v })} searchable clearable maxDropdownHeight={260} />
                  <MultiSelect label="Customers" description="All sites of these customers, now and in future" data={custOptions} value={edit.customerCodes || []} onChange={(v) => setEdit({ ...edit, customerCodes: v })} searchable clearable />
                  <SimpleGrid cols={{ base: 1, sm: 3 }}>
                    {multi('Segments', 'segments', org.segment, 'Every site of these segments')}
                    {multi('Business units', 'businessUnits', org.businessUnit, 'Every site of these BUs')}
                    {multi('Regions', 'regions', org.region, 'Every site in these regions')}
                  </SimpleGrid>
                  <Select label="OP manager (optional)" description="Also every site of this OP manager. Used for migrated Operations Managers." data={opManagers.filter((o) => o.active !== false).map((o) => ({ value: o.id, label: o.name }))} value={edit.opManagerId || null} onChange={(v) => setEdit({ ...edit, opManagerId: v })} searchable clearable />
                  {preview && !preview.count && <Text size="xs" c="red">No sites assigned: this user sees nothing (no requests, DCs, employees or budgets) until something is picked here.</Text>}
                </Stack>
              </Card>
            )}
            {edit.role !== 'Admin' && (
              <Switch label="Approver" description="May approve or reject requests for their sites (in addition to the role's permissions)" checked={!!edit.approver} onChange={(e) => setEdit({ ...edit, approver: e.currentTarget.checked })} />
            )}
            <TextInput label="Phone" value={edit.phone || ''} onChange={(e) => setEdit({ ...edit, phone: e.currentTarget.value })} />
            {local && <PasswordInput label={edit.id ? 'New password' : 'Password'} description={edit.id ? 'Leave blank to keep the current password' : 'At least 8 characters'} value={edit.password} onChange={(e) => setEdit({ ...edit, password: e.currentTarget.value })} autoComplete="new-password" />}
            <Group justify="space-between">
              {edit.id && edit.role !== 'Admin' && edit.active !== false ? <Button variant="subtle" leftSection={<IconEye size={14} />} onClick={() => { const u = edit; setEdit(null); previewAs(u); }}>Preview as this user</Button> : <span />}
              <Group gap="xs">
                <Button variant="default" onClick={() => setEdit(null)}>Cancel</Button>
                <Button onClick={save} loading={busy}>{edit.id ? 'Save' : 'Add'}</Button>
              </Group>
            </Group>
            {edit.id && <Text size="xs" c="dimmed">Preview shows the saved settings; save first if you changed the scope.</Text>}
          </Stack>
        )}
      </Modal>
      <ImportDialog kind="usersites" title="User-site mapping (bulk)" opened={importing} onClose={() => setImporting(false)} onDone={reload} duplicates={false}
        help="One row per user (by e-mail): the sites (names or codes), customers, segments, business units, regions and OP manager they may see. Mode Add (default) adds to what the user has; Replace makes the row the user's whole scope. The whole import can be undone." />
    </>
  );
}
