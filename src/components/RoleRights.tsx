// v4.2.0: read-only "what can each role do" matrix, built from the live permission matrix (GET /api/auth/role-rights,
// public, no data). Used on the sign-in page ("Check role rights") and on Roles & permissions (matrix view, Excel,
// print). Pages come from the same list as the menu (nav.ts), so the matrix matches what each role really sees.
import { Fragment, useEffect, useMemo, useState } from 'react';
import { Badge, Button, Group, SegmentedControl, Skeleton, Table, Text, Tooltip } from '@mantine/core';
import { IconCheck, IconFileSpreadsheet, IconMinus, IconPrinter } from '@tabler/icons-react';
import { api } from '../api';
import { PAGES, labelOf, pageAllowed } from '../nav';
import { TableScroll } from './ui';

export interface RoleRightsData {
  permissions: { group: string; key: string; label: string; adminOnly: boolean }[];
  roles: { name: string; builtIn: boolean; scope: 'all' | 'assigned'; help: string; perms: string[] }[];
}

/** the key actions people ask about, each from one or more permissions */
export const KEY_ACTIONS: { label: string; perms: string[]; all?: boolean; note?: string }[] = [
  { label: 'See stock (on hand, available, reorder levels)', perms: ['stock.view'] },
  { label: 'See amounts (rates, values, budgets)', perms: ['amounts.view'] },
  { label: 'Raise requests', perms: ['requests.create'] },
  { label: 'Approve or reject requests', perms: ['requests.approve'] },
  { label: 'Accept and process requests (stores)', perms: ['requests.process'] },
  { label: 'Create and dispatch DCs', perms: ['deliveries.create'] },
  { label: 'Acknowledge DC receipt at site', perms: ['deliveries.acknowledge'] },
  { label: 'Raise returns', perms: ['returns.create'] },
  { label: 'Receive returns into stock', perms: ['returns.receive'] },
  { label: 'Create and mail purchase orders', perms: ['purchases.create'] },
  { label: 'Record goods receipts (GRN)', perms: ['purchases.receive'] },
  { label: 'Post adjustments and stock counts', perms: ['adjustments.create', 'stock.view'], all: true },
  { label: 'Add and edit employees / new joiners', perms: ['employees.edit'] },
  { label: 'Edit items, sites, customers, vendors', perms: ['items.edit', 'sites.edit', 'vendors.edit'] },
  { label: 'Change rates and prices', perms: ['items.price'] },
  { label: 'Export to Excel', perms: ['stock.export', 'requests.export', 'deliveries.export'] },
  { label: 'Upload attachments', perms: ['documents.upload'] },
  { label: 'Users, roles, settings, data import', perms: ['users.manage', 'settings.manage', 'import.manage'], note: 'Admin only' },
];

type Row = { group: string; label: string; hint?: string; has: (perms: Set<string>, role: string) => boolean };

export function useRoleRights(enabled = true) {
  const [data, setData] = useState<RoleRightsData | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!enabled || data) return;
    api<RoleRightsData>('/auth/role-rights').then(setData).catch((e) => setError(e.message || 'Could not load the role rights.'));
  }, [enabled, data]);
  return { data, error };
}

export function buildRows(data: RoleRightsData, mode: 'summary' | 'all'): Row[] {
  if (mode === 'all') {
    return data.permissions.map((p) => ({ group: p.group, label: p.label, hint: p.key + (p.adminOnly ? ' (Admin only)' : ''), has: (s: Set<string>) => s.has(p.key) }));
  }
  const pages: Row[] = PAGES.map((p) => ({
    group: 'Pages (menu)',
    label: labelOf(p, (...k) => k.includes('dashboard.view')),
    hint: p.hint,
    has: (s: Set<string>) => pageAllowed(p, (...k) => k.some((x) => s.has(x))),
  }));
  pages[0].label = 'Dashboard (with dashboard.view) or Home';
  pages[0].has = () => true;
  const actions: Row[] = KEY_ACTIONS.map((a) => ({ group: 'Key actions', label: a.label, hint: a.note || a.perms.join(a.all ? ' + ' : ' or '), has: (s: Set<string>) => (a.all ? a.perms.every((k) => s.has(k)) : a.perms.some((k) => s.has(k))) }));
  return [...pages, ...actions];
}

export function exportRoleRights(data: RoleRightsData, mode: 'summary' | 'all') {
  const rows = buildRows(data, mode);
  const sets = data.roles.map((r) => new Set(r.perms));
  import('../xlsx').then(({ downloadXlsx }) =>
    downloadXlsx(
      `role-rights-${new Date().toISOString().slice(0, 10)}`,
      'Role rights',
      ['Group', 'Page / action', 'Detail', ...data.roles.map((r) => `${r.name} (${r.scope === 'all' ? 'all sites' : 'assigned sites'})`)],
      rows.map((row) => [row.group, row.label, row.hint || '', ...data.roles.map((r, i) => (row.has(sets[i], r.name) ? 'Yes' : 'No'))]),
    ),
  );
}

export default function RoleRightsMatrix({ data, compact, showTools = true }: { data: RoleRightsData | null; compact?: boolean; showTools?: boolean }) {
  const [mode, setMode] = useState<'summary' | 'all'>('summary');
  const rows = useMemo(() => (data ? buildRows(data, mode) : []), [data, mode]);
  if (!data) return <Skeleton h={300} />;
  const sets = data.roles.map((r) => new Set(r.perms));
  const groups = [...new Set(rows.map((r) => r.group))];
  return (
    <>
      {showTools && (
        <Group justify="space-between" mb="sm" gap="xs" wrap="wrap" className="rr-print-hide">
          <SegmentedControl size="xs" value={mode} onChange={(v) => setMode(v as any)} data={[{ value: 'summary', label: 'Pages & key actions' }, { value: 'all', label: 'Every permission' }]} />
          <Group gap="xs">
            <Button size="xs" variant="default" leftSection={<IconFileSpreadsheet size={14} />} onClick={() => exportRoleRights(data, mode)}>Excel</Button>
            <Button size="xs" variant="default" leftSection={<IconPrinter size={14} />} onClick={() => window.print()}>Print</Button>
          </Group>
        </Group>
      )}
      <TableScroll minWidth={260 + data.roles.length * (compact ? 96 : 120)} maxHeight={compact ? '58vh' : undefined}>
        <Table verticalSpacing={compact ? 3 : 5} striped stickyHeader data-role-matrix>
          <Table.Thead>
            <Table.Tr>
              <Table.Th miw={240}>Page / action</Table.Th>
              {data.roles.map((r) => (
                <Table.Th key={r.name} ta="center" miw={compact ? 92 : 116}>
                  <Tooltip label={r.help || r.name} multiline w={280} withArrow zIndex={500}>
                    <div>
                      <Text size="xs" fw={700} lh={1.2}>{r.name}</Text>
                      <Badge size="xs" variant="light" color={r.scope === 'all' ? 'indigo' : 'grape'} mt={2} className="status-chip">{r.scope === 'all' ? 'All sites' : 'Own sites'}</Badge>
                    </div>
                  </Tooltip>
                </Table.Th>
              ))}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {groups.map((g) => (
              <Fragment key={g}>
                <Table.Tr><Table.Td colSpan={data.roles.length + 1} bg="var(--mantine-color-default-hover)"><Text size="xs" fw={700} tt="uppercase" c="dimmed">{g}</Text></Table.Td></Table.Tr>
                {rows.filter((r) => r.group === g).map((row) => (
                  <Table.Tr key={g + row.label}>
                    <Table.Td>
                      <Text size="sm" lh={1.3}>{row.label}</Text>
                      {!compact && row.hint && <Text size="xs" c="dimmed">{row.hint}</Text>}
                    </Table.Td>
                    {data.roles.map((r, i) => {
                      const yes = row.has(sets[i], r.name);
                      return (
                        <Table.Td key={r.name} ta="center" aria-label={`${r.name}: ${yes ? 'yes' : 'no'}`}>
                          {yes ? <IconCheck size={17} className="rr-yes" stroke={2.4} /> : <IconMinus size={15} className="rr-no" />}
                        </Table.Td>
                      );
                    })}
                  </Table.Tr>
                ))}
              </Fragment>
            ))}
          </Table.Tbody>
        </Table>
      </TableScroll>
      <Text size="xs" c="dimmed" mt="xs">
        From the live permission matrix (Roles & permissions). All sites = sees every site; Own sites = only the sites, customers or OP manager linked to the user. Admin always has everything.
      </Text>
    </>
  );
}
