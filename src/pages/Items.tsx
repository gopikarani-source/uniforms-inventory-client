import { useEffect, useMemo, useState } from 'react';
import { ActionIcon, Badge, Button, Group, Menu, Modal, ScrollArea, Select, Stack, Table, TagsInput, Tabs, Text, TextInput } from '@mantine/core';
import { modals } from '@mantine/modals';
import { IconCalculator, IconCategory, IconCopy, IconDownload, IconFileSpreadsheet, IconPlus, IconTrash } from '@tabler/icons-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, download } from '../api';
import { notifyError, notifyOk, useMasters, useRole } from '../data';
import { itemName, money, sizeRank } from '../format';
import MasterPage from '../components/MasterPage';
import MastersTabs from '../components/MastersTabs';
import { SizeChip } from '../components/ui';
import ItemWizard, { type WizardSeed } from '../components/ItemWizard';

/** categories (HSN, GST, UOM, size set) and size sets, used by the wizard and the DC */
function Catalogue({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const { settings, items, reload } = useMasters();
  const [cats, setCats] = useState<any[]>([]);
  const [sets, setSets] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (opened) {
      setCats(JSON.parse(JSON.stringify(settings.categories || [])));
      setSets(JSON.parse(JSON.stringify(settings.sizeSets || [])));
    }
  }, [opened, settings]);
  const used = new Set(items.map((i) => i.category));
  const save = async () => {
    setBusy(true);
    try {
      await api('/catalog', { method: 'PUT', body: { categories: cats, sizeSets: sets } });
      notifyOk('Catalogue saved');
      await reload();
      onClose();
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal opened={opened} onClose={onClose} size="xl" title={<Text fw={700}>Categories and size sets</Text>}>
      <Tabs defaultValue="cats">
        <Tabs.List mb="md">
          <Tabs.Tab value="cats">Categories ({cats.length})</Tabs.Tab>
          <Tabs.Tab value="sets">Size sets ({sets.length})</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="cats">
          <ScrollArea.Autosize mah="55vh">
            <Table verticalSpacing={4}>
              <Table.Thead><Table.Tr><Table.Th>Category</Table.Th><Table.Th>HSN</Table.Th><Table.Th>GST %</Table.Th><Table.Th>UOM</Table.Th><Table.Th>Size set</Table.Th><Table.Th /></Table.Tr></Table.Thead>
              <Table.Tbody>
                {cats.map((c, i) => (
                  <Table.Tr key={i}>
                    <Table.Td><TextInput size="xs" value={c.name} onChange={(e) => setCats(cats.map((x, j) => (j === i ? { ...x, name: e.currentTarget.value } : x)))} disabled={used.has(c.name) && !!settings.categories?.some((s) => s.name === c.name)} /></Table.Td>
                    <Table.Td><TextInput size="xs" w={90} value={c.hsn} onChange={(e) => setCats(cats.map((x, j) => (j === i ? { ...x, hsn: e.currentTarget.value.replace(/\D/g, '') } : x)))} /></Table.Td>
                    <Table.Td><Select size="xs" w={80} data={['0', '5', '12', '18', '28']} value={String(c.gstRate)} onChange={(v) => setCats(cats.map((x, j) => (j === i ? { ...x, gstRate: Number(v) } : x)))} /></Table.Td>
                    <Table.Td><Select size="xs" w={90} data={['Pcs', 'Pair', 'Set', 'Nos']} value={c.uom} onChange={(v) => setCats(cats.map((x, j) => (j === i ? { ...x, uom: v } : x)))} /></Table.Td>
                    <Table.Td><Select size="xs" data={sets.map((s) => s.name)} value={c.sizeSet || null} onChange={(v) => setCats(cats.map((x, j) => (j === i ? { ...x, sizeSet: v } : x)))} clearable /></Table.Td>
                    <Table.Td>{!used.has(c.name) && <ActionIcon variant="subtle" color="red" onClick={() => setCats(cats.filter((_, j) => j !== i))} aria-label="Remove category"><IconTrash size={14} /></ActionIcon>}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </ScrollArea.Autosize>
          <Button mt="sm" size="xs" variant="light" leftSection={<IconPlus size={14} />} onClick={() => setCats([...cats, { name: '', hsn: '', gstRate: 5, uom: 'Pcs', sizeSet: '' }])}>Add category</Button>
          <Text size="xs" c="dimmed" mt="xs">A category in use cannot be renamed or removed; deactivate its items first.</Text>
        </Tabs.Panel>
        <Tabs.Panel value="sets">
          <Stack gap="xs">
            {sets.map((s, i) => (
              <Group key={i} align="flex-end" wrap="nowrap">
                <TextInput size="xs" label={i === 0 ? 'Name' : undefined} w={180} value={s.name} onChange={(e) => setSets(sets.map((x, j) => (j === i ? { ...x, name: e.currentTarget.value } : x)))} />
                <TagsInput size="xs" label={i === 0 ? 'Sizes' : undefined} style={{ flex: 1 }} value={s.sizes} onChange={(v) => setSets(sets.map((x, j) => (j === i ? { ...x, sizes: v } : x)))} />
                <ActionIcon variant="subtle" color="red" onClick={() => setSets(sets.filter((_, j) => j !== i))} aria-label="Remove size set"><IconTrash size={14} /></ActionIcon>
              </Group>
            ))}
            <Button size="xs" variant="light" w="fit-content" leftSection={<IconPlus size={14} />} onClick={() => setSets([...sets, { name: '', sizes: [] }])}>Add size set</Button>
          </Stack>
        </Tabs.Panel>
      </Tabs>
      <Group justify="flex-end" mt="lg"><Button variant="default" onClick={onClose}>Cancel</Button><Button onClick={save} loading={busy}>Save catalogue</Button></Group>
    </Modal>
  );
}

export default function Items() {
  const { items, reload, vendors, vendorById, settings } = useMasters();
  const role = useRole();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const categories = useMemo(() => [...new Set([...(settings.categories || []).map((c) => c.name), ...items.map((i) => i.category)])], [items, settings]);
  const [wizard, setWizard] = useState<WizardSeed | null>(null);
  const [catOpen, setCatOpen] = useState(false);
  useEffect(() => {
    if (params.get('wizard') === '1') {
      setWizard({});
      setParams(new URLSearchParams(), { replace: true });
    }
  }, [params, setParams]);

  const recalc = () =>
    modals.openConfirmModal({
      title: 'Recalculate reorder levels?',
      children: <Text size="sm">Uses the last 12 months of deliveries. Reorder level = 1.5 months of average issue, reorder quantity = 2 months. Items you edited by hand keep their values. Items with no issue in 12 months get 0 / 0.</Text>,
      labels: { confirm: 'Recalculate', cancel: 'Cancel' },
      onConfirm: async () => {
        try {
          const r = await api('/admin/recalc-reorder', { method: 'POST' });
          notifyOk(r.updated ? `Updated ${r.updated} items` : 'No delivery history yet', r.updated ? `Based on ${r.months} months of data` : '');
          reload();
        } catch (e) {
          notifyError(e);
        }
      },
    });

  return (
    <>
      <MastersTabs />
      <MasterPage
        title="Items"
        subtitle={`${items.filter((i) => i.active !== false).length} active SKUs in ${categories.length} categories. Each size is its own SKU with its own rate, HSN and reorder level. Items used on a document are never deleted, only deactivated.`}
        collection="items"
        singular="Item"
        data={items}
        reload={reload}
        searchKeys={['sku', 'name', 'variant', 'size', 'category', 'hsn'] as any}
        defaults={{ reorderLevel: 5, reorderQty: 10 } as any}
        addLabel="Add item"
        onAdd={() => setWizard({})}
        rowMenu={(i) => (
          <>
            <Menu.Item leftSection={<IconCopy size={15} />} onClick={() => setWizard({ category: i.category, name: i.name, variant: `${i.variant || ''} (copy)`.trim(), sizes: items.filter((x) => x.name === i.name && (x.variant || '') === (i.variant || '')).map((x) => x.size), unitPrice: i.unitPrice, hsn: i.hsn, gstRate: i.gstRate, uom: i.uom, reorderLevel: i.reorderLevel, reorderQty: i.reorderQty, defaultVendorId: i.defaultVendorId })}>Duplicate as new item</Menu.Item>
            <Menu.Item leftSection={<IconPlus size={15} />} onClick={() => setWizard({ category: i.category, name: i.name, variant: i.variant, sizes: [], unitPrice: i.unitPrice, hsn: i.hsn, gstRate: i.gstRate, uom: i.uom, reorderLevel: i.reorderLevel, reorderQty: i.reorderQty, defaultVendorId: i.defaultVendorId })}>Add more sizes</Menu.Item>
          </>
        )}
        extraActions={
          <>
            <Button variant="default" leftSection={<IconCategory size={16} />} onClick={() => setCatOpen(true)}>Categories & sizes</Button>
            <Menu position="bottom-end">
              <Menu.Target><Button variant="default">More</Button></Menu.Target>
              <Menu.Dropdown>
                <Menu.Item leftSection={<IconDownload size={15} />} onClick={() => download('/export/items-master').catch((e) => notifyError(e))}>Export item master</Menu.Item>
                {role.can('import.manage') && <Menu.Item leftSection={<IconFileSpreadsheet size={15} />} onClick={() => nav('/import?kind=items')}>Bulk add from Excel</Menu.Item>}
                {role.isAdmin && <Menu.Item leftSection={<IconCalculator size={15} />} onClick={recalc}>Recalculate reorder levels</Menu.Item>}
              </Menu.Dropdown>
            </Menu>
          </>
        }
        columns={[
          { key: 'sku', label: 'SKU', render: (i) => <Text size="sm" c="dimmed" ff="monospace">{i.sku}</Text> },
          { key: 'name', label: 'Item', sortValue: (i) => itemName(i) + String(sizeRank(i.size)).padStart(5, '0'), render: (i) => <Text size="sm" fw={500}>{itemName(i)}</Text> },
          { key: 'size', label: 'Size', sortValue: (i) => sizeRank(i.size), render: (i) => <SizeChip size={i.size} /> },
          { key: 'category', label: 'Category' },
          { key: 'hsn', label: 'HSN', render: (i) => <Text size="sm" c={i.hsn ? undefined : 'orange'}>{i.hsn || 'Not set'}</Text> },
          { key: 'gstRate', label: 'GST', align: 'right', defaultHidden: true, render: (i) => `${i.gstRate ?? ''}%` },
          { key: 'uom', label: 'UOM', defaultHidden: true },
          ...(role.amounts ? [{ key: 'unitPrice', label: 'Rate', align: 'right' as const, render: (i: any) => (i.unitPrice ? money(i.unitPrice) : <Text size="sm" c="orange">Not set</Text>) }] : []),
          ...(role.canStock ? [
            { key: 'reorderLevel', label: 'Reorder at', align: 'right' as const, render: (i: any) => <Group gap={4} justify="flex-end" wrap="nowrap">{i.reorderLocked && <Badge size="xs" variant="light" color="gray">manual</Badge>}{i.reorderLevel}</Group> },
            { key: 'reorderQty', label: 'Reorder qty', align: 'right' as const },
          ] : []),
          { key: 'defaultVendorId', label: 'Default vendor', sortValue: (i) => vendorById.get(i.defaultVendorId || '')?.name || '', exportValue: (i) => vendorById.get(i.defaultVendorId || '')?.name || '', render: (i) => <Text size="sm" c={i.defaultVendorId ? undefined : 'dimmed'} truncate maw={160}>{vendorById.get(i.defaultVendorId || '')?.name || 'None'}</Text> },
        ]}
        fields={[
          { key: 'category', label: 'Category', type: 'autocomplete', options: categories, required: true },
          { key: 'name', label: 'Item name', required: true, placeholder: 'e.g. Shirt' },
          { key: 'variant', label: 'Variant / colour', placeholder: 'e.g. Half Sleeve, Blue' },
          { key: 'size', label: 'Size', required: true },
          ...(role.canPrice ? [{ key: 'unitPrice', label: 'Unit rate', type: 'number' as const, prefix: '₹' }] : []),
          { key: 'hsn', label: 'HSN code' },
          { key: 'gstRate', label: 'GST %', type: 'number' },
          { key: 'uom', label: 'UOM', type: 'select', options: ['Pcs', 'Pair', 'Set', 'Nos'] },
          ...(role.canStock ? [{ key: 'reorderLevel', label: 'Reorder level', type: 'number' as const }, { key: 'reorderQty', label: 'Reorder quantity', type: 'number' as const }] : []),
          { key: 'defaultVendorId', label: 'Default vendor (reorder POs)', type: 'select', options: vendors.filter((v) => v.active !== false).map((v) => ({ value: v.id, label: v.name })) },
          ...(role.canStock ? [{ key: 'reorderLocked', label: 'Keep manual ROL on recalculate', type: 'switch' as const }] : []),
        ]}
      />
      <ItemWizard opened={!!wizard} seed={wizard} onClose={() => setWizard(null)} onDone={() => { setWizard(null); reload(); }} />
      <Catalogue opened={catOpen} onClose={() => setCatOpen(false)} />
    </>
  );
}
