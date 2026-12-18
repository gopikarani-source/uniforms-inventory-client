import { type ReactNode, useState } from 'react';
import { ActionIcon, Autocomplete, Badge, Button, Group, Menu, Modal, NumberInput, Select, SimpleGrid, Stack, Switch, Text, TextInput } from '@mantine/core';
import { modals } from '@mantine/modals';
import { IconDots, IconEdit, IconPlus, IconTrash } from '@tabler/icons-react';
import { api } from '../api';
import { notifyError, notifyOk } from '../data';
import { DataTable, PageHeader, type Column } from './ui';

export interface Field {
  key: string;
  label: string;
  type?: 'text' | 'number' | 'select' | 'autocomplete' | 'switch';
  options?: { value: string; label: string }[] | string[];
  required?: boolean;
  placeholder?: string;
  span?: 1 | 2;
  prefix?: string;
}

export default function MasterPage<T extends Record<string, any>>({
  title, subtitle, collection, singular, data, reload, columns, fields, searchKeys, onRowClick, extraActions, defaults = {}, rowMenu, addLabel, onAdd,
}: {
  rowMenu?: (r: T) => ReactNode;
  addLabel?: string;
  onAdd?: () => void;
  title: string;
  subtitle?: string;
  collection: string;
  singular: string;
  data: T[];
  reload: () => Promise<void> | void;
  columns: Column<T>[];
  fields: Field[];
  searchKeys: (keyof T)[];
  onRowClick?: (r: T) => void;
  extraActions?: ReactNode;
  defaults?: Partial<T>;
}) {
  const [editing, setEditing] = useState<Partial<T> | null>(null);
  const [saving, setSaving] = useState(false);
  const [showInactive, setShowInactive] = useState(false);

  const save = async () => {
    if (!editing) return;
    for (const f of fields) if (f.required && (editing[f.key] === undefined || editing[f.key] === '' || editing[f.key] === null)) return notifyError({ message: `${f.label} is required` });
    setSaving(true);
    try {
      if (editing.id) await api(`/${collection}/${editing.id}`, { method: 'PUT', body: editing });
      else await api(`/${collection}`, { method: 'POST', body: editing });
      notifyOk(editing.id ? `${singular} updated` : `${singular} added`);
      setEditing(null);
      await reload();
    } catch (e) {
      notifyError(e);
    } finally {
      setSaving(false);
    }
  };

  const remove = (r: T) =>
    modals.openConfirmModal({
      title: `Remove ${r.name}?`,
      children: <Text size="sm">If this {singular.toLowerCase()} is used in any transaction it will be marked inactive instead of deleted, so history is kept.</Text>,
      labels: { confirm: 'Remove', cancel: 'Keep' },
      confirmProps: { color: 'red' },
      onConfirm: async () => {
        try {
          const res = await api(`/${collection}/${r.id}`, { method: 'DELETE' });
          notifyOk(res.deactivated ? `${singular} marked inactive` : `${singular} deleted`);
          await reload();
        } catch (e) {
          notifyError(e);
        }
      },
    });

  const rows = data.filter((r) => showInactive || r.active !== false);
  const cols: Column<T>[] = [
    ...columns,
    { key: 'active', label: 'Status', render: (r) => (r.active === false ? <Badge color="gray" variant="light">Inactive</Badge> : <Badge color="teal" variant="light">Active</Badge>) },
    {
      key: '_actions', label: '', sortable: false, width: 48,
      render: (r) => (
        <Menu position="bottom-end" withinPortal>
          <Menu.Target>
            <ActionIcon variant="subtle" color="gray" onClick={(e) => e.stopPropagation()} aria-label="Actions">
              <IconDots size={16} />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown onClick={(e) => e.stopPropagation()}>
            <Menu.Item leftSection={<IconEdit size={15} />} onClick={() => setEditing({ ...r })}>Edit</Menu.Item>
            {rowMenu?.(r)}
            {r.active === false ? (
              <Menu.Item onClick={async () => { await api(`/${collection}/${r.id}`, { method: 'PUT', body: { active: true } }); reload(); }}>Reactivate</Menu.Item>
            ) : (
              <Menu.Item color="red" leftSection={<IconTrash size={15} />} onClick={() => remove(r)}>Remove</Menu.Item>
            )}
          </Menu.Dropdown>
        </Menu>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title={title}
        subtitle={subtitle}
        actions={
          <>
            {extraActions}
            <Button leftSection={<IconPlus size={16} />} onClick={() => (onAdd ? onAdd() : setEditing({ ...defaults }))}>
              {addLabel || `Add ${singular.toLowerCase()}`}
            </Button>
          </>
        }
      />
      <DataTable
        data={rows}
        columns={cols}
        searchKeys={searchKeys as any}
        searchPlaceholder={`Search ${title.toLowerCase()}`}
        onRowClick={onRowClick || ((r) => setEditing({ ...r }))}
        toolbar={<Switch label="Show inactive" checked={showInactive} onChange={(e) => setShowInactive(e.currentTarget.checked)} />}
        tableId={collection}
        exportName={collection}
        defaultSort={{ key: 'name', dir: 'asc' }}
      />
      <Modal opened={!!editing} onClose={() => setEditing(null)} title={<Text fw={700}>{editing?.id ? `Edit ${singular.toLowerCase()}` : `Add ${singular.toLowerCase()}`}</Text>} size="lg">
        {editing && (
          <form onSubmit={(e) => { e.preventDefault(); save(); }}>
            <Stack>
              <SimpleGrid cols={{ base: 1, sm: 2 }}>
                {fields.map((f) => {
                  const common = { key: f.key, label: f.label, required: f.required, placeholder: f.placeholder, style: f.span === 2 ? { gridColumn: '1 / -1' } : undefined };
                  if (f.type === 'switch')
                    return <Switch {...common} mt="md" checked={!!editing[f.key]} onChange={(e) => { const v = e.currentTarget.checked; setEditing((x) => ({ ...x, [f.key]: v })); }} />;
                  if (f.type === 'autocomplete')
                    return <Autocomplete {...common} data={(f.options as string[]) || []} value={String(editing[f.key] ?? '')} onChange={(v) => setEditing((x) => ({ ...x, [f.key]: v }))} />;
                  if (f.type === 'select')
                    return <Select {...common} data={f.options as any} value={editing[f.key] ?? null} onChange={(v) => setEditing((x) => ({ ...x, [f.key]: v }))} searchable clearable={!f.required} />;
                  if (f.type === 'number')
                    return <NumberInput {...common} prefix={f.prefix} min={0} value={editing[f.key] ?? ''} onChange={(v) => setEditing((x) => ({ ...x, [f.key]: v === '' ? 0 : Number(v) }))} thousandSeparator="," />;
                  return <TextInput {...common} value={editing[f.key] ?? ''} onChange={(e) => { const v = e.currentTarget.value; setEditing((x) => ({ ...x, [f.key]: v })); }} />;
                })}
              </SimpleGrid>
              <Group justify="flex-end">
                <Button variant="default" onClick={() => setEditing(null)}>Cancel</Button>
                <Button type="submit" loading={saving}>{editing.id ? 'Save' : 'Add'}</Button>
              </Group>
            </Stack>
          </form>
        )}
      </Modal>
    </>
  );
}
