// Roles & permissions (Admin): the permission matrix stored in the data. The server checks it on every request and
// the menus, routes, dashboard cards and search follow it. Admin always has everything; users and settings stay
// admin-only.
import { Fragment, useEffect, useMemo, useState } from 'react';
import { ActionIcon, Alert, Anchor, Badge, Button, Card, Checkbox, Group, Modal, SegmentedControl, Select, Stack, Table, Text, Textarea, TextInput, Tooltip } from '@mantine/core';
import { TableScroll } from '../components/ui';
import { modals } from '@mantine/modals';
import { IconDeviceFloppy, IconEye, IconInfoCircle, IconLock, IconPlus, IconRestore, IconTrash } from '@tabler/icons-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import RoleRightsMatrix, { useRoleRights } from '../components/RoleRights';
import { api } from '../api';
import { notifyError, notifyOk, useApi, useAuth } from '../data';
import { PageHeader } from '../components/ui';

interface RoleRow { name: string; builtIn: boolean; scope: 'all' | 'assigned'; help: string; perms: string[]; users: number }

export default function Roles() {
  const { data, reload } = useApi<{ permissions: { group: string; key: string; label: string; adminOnly: boolean }[]; roles: RoleRow[] }>('/roles');
  const { setViewAs } = useAuth();
  const nav = useNavigate();
  const [roles, setRoles] = useState<RoleRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState<{ name: string; copyFrom: string } | null>(null);
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'rights' ? 'rights' : 'edit';
  const rights = useRoleRights(view === 'rights');
  useEffect(() => {
    if (data) setRoles(data.roles);
  }, [data]);
  const groups = useMemo(() => {
    const g = new Map<string, typeof data extends any ? any[] : never>();
    for (const p of data?.permissions || []) g.set(p.group, [...(g.get(p.group) || []), p]);
    return [...g.entries()];
  }, [data]);
  const dirty = JSON.stringify(roles) !== JSON.stringify(data?.roles || []);
  const toggle = (role: string, key: string) => setRoles((rs) => rs.map((r) => (r.name !== role ? r : { ...r, perms: r.perms.includes(key) ? r.perms.filter((p) => p !== key) : [...r.perms, key] })));
  const setField = (role: string, patch: Partial<RoleRow>) => setRoles((rs) => rs.map((r) => (r.name === role ? { ...r, ...patch } : r)));
  const save = async () => {
    setSaving(true);
    try {
      await api('/roles', { method: 'PUT', body: { roles: roles.filter((r) => r.name !== 'Admin') } });
      notifyOk('Permissions saved', 'They apply on the next page load of each user.');
      reload();
    } catch (e) {
      notifyError(e);
    } finally {
      setSaving(false);
    }
  };
  const add = async () => {
    try {
      await api('/roles', { method: 'POST', body: adding });
      notifyOk(`Role ${adding!.name} added`);
      setAdding(null);
      reload();
    } catch (e) {
      notifyError(e);
    }
  };
  const remove = (r: RoleRow) => modals.openConfirmModal({
    title: `Delete role ${r.name}?`, labels: { confirm: 'Delete', cancel: 'Keep' }, confirmProps: { color: 'red' },
    children: <Text size="sm">Only possible when no user has this role.</Text>,
    onConfirm: () => api(`/roles/${encodeURIComponent(r.name)}`, { method: 'DELETE' }).then(() => reload()).catch((e) => notifyError(e)),
  });
  const reset = () => modals.openConfirmModal({
    title: 'Reset the built-in roles to the v4 defaults?', labels: { confirm: 'Reset', cancel: 'Back' },
    children: <Text size="sm">Store Manager, Help Desk, Shift Incharge / Supervisor and HR Recruiter get their default permissions back. Custom roles are kept.</Text>,
    onConfirm: () => api('/roles/reset', { method: 'POST' }).then(() => { notifyOk('Defaults restored'); reload(); }).catch((e) => notifyError(e)),
  });

  return (
    <>
      <PageHeader
        title="Roles & permissions"
        subtitle="What each role sees and may do. A page a role cannot use is hidden from its menu, routes, dashboard cards and search, and the server refuses it (403)."
        actions={
          <>
            <Button variant="default" leftSection={<IconRestore size={16} />} onClick={reset}>Reset defaults</Button>
            <Button variant="default" leftSection={<IconPlus size={16} />} onClick={() => setAdding({ name: '', copyFrom: 'Store Manager' })}>Add role</Button>
            <Button leftSection={<IconDeviceFloppy size={16} />} onClick={save} loading={saving} disabled={!dirty}>Save changes</Button>
          </>
        }
      />
      <Alert variant="light" color="blue" icon={<IconInfoCircle size={18} />} mb="md">
        Scope <b>All sites</b> sees every site; <b>Assigned sites</b> sees only the sites in each user's access scope (sites, customers, Segment / Business unit / Region or OP manager), which you set per user on the Users page. Use <b>Preview</b> to see the app as that role, or Users &gt; Preview as this user to see one user's exact view.
        <Group gap={6} mt={6}><Anchor size="sm" fw={600} onClick={() => nav('/users?scope=assigned')} data-assign-sites-link>Assign sites to users →</Anchor><Text size="xs" c="dimmed">(Users page, Access scope)</Text></Group>
      </Alert>
      <SegmentedControl mb="md" value={view} onChange={(v) => setParams(v === 'rights' ? { view: 'rights' } : {}, { replace: true })} data={[{ value: 'edit', label: 'Edit permissions' }, { value: 'rights', label: 'Role rights matrix (read-only, Excel, print)' }]} className="rr-print-hide" />
      {view === 'rights' ? (
        <Card p="md">
          {dirty && <Alert color="orange" variant="light" mb="sm">You have unsaved changes; the matrix shows the saved permissions.</Alert>}
          <RoleRightsMatrix data={rights.data} />
        </Card>
      ) : (
      <Card p={0}>
        <TableScroll minWidth={900}>
          <Table stickyHeader verticalSpacing={6} striped highlightOnHover>
            <Table.Thead>
              <Table.Tr>
                <Table.Th miw={300}>Permission</Table.Th>
                {roles.map((r) => (
                  <Table.Th key={r.name} ta="center" miw={150}>
                    <Stack gap={4} align="center">
                      <Group gap={4} wrap="nowrap">
                        <Text size="sm" fw={700}>{r.name}</Text>
                        {!r.builtIn && <ActionIcon size="xs" variant="subtle" color="red" onClick={() => remove(r)} aria-label={`Delete role ${r.name}`}><IconTrash size={12} /></ActionIcon>}
                      </Group>
                      <Tooltip label={`List the ${r.name} users`}><Badge size="xs" variant="light" className="row-click" style={{ cursor: 'pointer' }} onClick={() => nav(`/users?role=${encodeURIComponent(r.name)}`)} data-role-users={r.name}>{r.users} user{r.users === 1 ? '' : 's'} →</Badge></Tooltip>
                      {r.name === 'Admin' ? <Badge size="xs" color="grape" leftSection={<IconLock size={10} />}>Everything</Badge> : (
                        <Select size="xs" w={130} data={[{ value: 'all', label: 'All sites' }, { value: 'assigned', label: 'Assigned sites' }]} value={r.scope} onChange={(v) => setField(r.name, { scope: (v as any) || 'assigned' })} allowDeselect={false} aria-label={`Scope of ${r.name}`} />
                      )}
                      {r.name !== 'Admin' && r.scope === 'assigned' && <Anchor size="xs" onClick={() => nav(`/users?role=${encodeURIComponent(r.name)}`)}>Assign sites to users</Anchor>}
                      {r.name !== 'Admin' && <Button size="compact-xs" variant="subtle" leftSection={<IconEye size={12} />} onClick={() => setViewAs(r.name).then(() => nav('/'))} disabled={dirty}>Preview</Button>}
                    </Stack>
                  </Table.Th>
                ))}
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {groups.map(([group, perms]) => (
                <Fragment key={group}>
                  <Table.Tr><Table.Td colSpan={roles.length + 1} bg="var(--mantine-color-default-hover)"><Text size="xs" fw={700} tt="uppercase" c="dimmed">{group}</Text></Table.Td></Table.Tr>
                  {perms.map((p: any) => (
                    <Table.Tr key={p.key}>
                      <Table.Td>
                        <Text size="sm">{p.label}</Text>
                        <Text size="xs" c="dimmed" ff="monospace">{p.key}</Text>
                      </Table.Td>
                      {roles.map((r) => (
                        <Table.Td key={r.name} ta="center">
                          <Tooltip label={r.name === 'Admin' ? 'Admin always has every permission' : p.adminOnly ? 'Admin only' : ''} disabled={r.name !== 'Admin' && !p.adminOnly}>
                            <Checkbox mx="auto" w={20} checked={r.name === 'Admin' || r.perms.includes(p.key)} disabled={r.name === 'Admin' || p.adminOnly} onChange={() => toggle(r.name, p.key)} aria-label={`${r.name}: ${p.label}`} />
                          </Tooltip>
                        </Table.Td>
                      ))}
                    </Table.Tr>
                  ))}
                </Fragment>
              ))}
              <Table.Tr>
                <Table.Td><Text size="sm" fw={600}>Role description</Text><Text size="xs" c="dimmed">Shown on the Users page and in the account menu</Text></Table.Td>
                {roles.map((r) => <Table.Td key={r.name}><Textarea size="xs" autosize minRows={3} value={r.help} disabled={r.name === 'Admin'} onChange={(e) => setField(r.name, { help: e.currentTarget.value })} /></Table.Td>)}
              </Table.Tr>
            </Table.Tbody>
          </Table>
        </TableScroll>
      </Card>
      )}
      <Modal opened={!!adding} onClose={() => setAdding(null)} title={<Text fw={700}>Add a role</Text>}>
        {adding && (
          <Stack>
            <TextInput label="Role name" value={adding.name} onChange={(e) => setAdding({ ...adding, name: e.currentTarget.value })} placeholder="e.g. Auditor" required />
            <Select label="Start from the permissions of" data={roles.filter((r) => r.name !== 'Admin').map((r) => r.name)} value={adding.copyFrom} onChange={(v) => setAdding({ ...adding, copyFrom: v || '' })} clearable />
            <Group justify="flex-end"><Button variant="default" onClick={() => setAdding(null)}>Cancel</Button><Button onClick={add} disabled={!adding.name.trim()}>Add role</Button></Group>
          </Stack>
        )}
      </Modal>
    </>
  );
}
