// Add-item wizard: product -> sizes -> pricing and tax -> stock, then one SKU per size with optional opening stock.
// New SKUs appear at once everywhere (stock, size matrix, requests, reorder, reports) because every page reads the
// item master.
import { useEffect, useMemo, useState } from 'react';
import { Alert, Autocomplete, Badge, Button, Checkbox, Group, Modal, NumberInput, SegmentedControl, Select, SimpleGrid, Stack, Stepper, Table, TagsInput, Text, Textarea, TextInput } from '@mantine/core';
import { IconCheck, IconInfoCircle } from '@tabler/icons-react';
import { api } from '../api';
import { notifyError, notifyOk, useMasters, useRole } from '../data';
import { money, sizeRank } from '../format';

export interface WizardSeed { category?: string; name?: string; variant?: string; sizes?: string[]; unitPrice?: number; hsn?: string; gstRate?: number; uom?: string; reorderLevel?: number; reorderQty?: number; defaultVendorId?: string | null }
const GST = ['0', '5', '12', '18', '28'];

export default function ItemWizard({ opened, seed, onClose, onDone }: { opened: boolean; seed?: WizardSeed | null; onClose: () => void; onDone: () => void }) {
  const { items, vendors, settings } = useMasters();
  const role = useRole();
  const [step, setStep] = useState(0);
  const [f, setF] = useState<any>({});
  const [busy, setBusy] = useState(false);
  const cats = settings.categories || [];
  const sets = settings.sizeSets || [];
  const categories = useMemo(() => [...new Set([...cats.map((c) => c.name), ...items.map((i) => i.category)])].filter(Boolean), [cats, items]);
  useEffect(() => {
    if (!opened) return;
    setStep(0);
    setF({ oneSize: false, sizes: [], reorderLevel: 5, reorderQty: 10, gstRate: 5, uom: 'Pcs', active: true, openingStock: {}, ...seed, name: seed?.name ? `${seed.name}` : '' });
  }, [opened, seed]);
  const set = (p: any) => setF((x: any) => ({ ...x, ...p }));
  // picking a category fills its HSN, GST, UOM and size set
  const pickCategory = (name: string) => {
    const c = cats.find((x) => x.name === name);
    const s = c && sets.find((x) => x.name === c.sizeSet);
    set({ category: name, ...(c ? { hsn: c.hsn, gstRate: c.gstRate, uom: c.uom } : {}), ...(s && !f.sizes?.length ? { sizes: s.sizes, oneSize: s.sizes.length === 1 && s.sizes[0] === 'Free' } : {}) });
  };
  const sizes: string[] = f.oneSize ? ['Free'] : [...(f.sizes || [])].sort((a: string, b: string) => sizeRank(a) - sizeRank(b));
  const existing = new Set(items.filter((i) => i.name === f.name && (i.variant || '') === (f.variant || '')).map((i) => i.size));
  const newSizes = sizes.filter((s) => !existing.has(s));
  const ok = [
    !!f.category && !!f.name?.trim(),
    sizes.length > 0 && newSizes.length > 0,
    !f.hsn || /^\d{4,8}$/.test(String(f.hsn)),
    true,
  ];
  const save = async () => {
    setBusy(true);
    try {
      const r = await api('/items/wizard', { method: 'POST', body: { ...f, sizes } });
      notifyOk(`${r.created.length} SKU${r.created.length > 1 ? 's' : ''} added`, `${f.name}${f.variant ? ` (${f.variant})` : ''}${r.adjustment ? `, opening stock ${r.adjustment.docNo}` : ''}${r.skipped.length ? `; skipped existing ${r.skipped.join(', ')}` : ''}`);
      onDone();
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal opened={opened} onClose={onClose} size="xl" title={<Text fw={700}>Add item</Text>} closeOnClickOutside={false}>
      <Stepper active={step} onStepClick={(s) => s < step && setStep(s)} size="sm" mb="lg">
        <Stepper.Step label="Product" description="Category, name, colour" />
        <Stepper.Step label="Sizes" description="Size set or one size" />
        <Stepper.Step label="Price & tax" description="Rate, HSN, GST, UOM" />
        <Stepper.Step label="Stock" description="Reorder, vendor, opening" />
      </Stepper>
      {step === 0 && (
        <Stack>
          <SimpleGrid cols={{ base: 1, sm: 2 }}>
            <Autocomplete label="Category" description="Pick one, or type a new category" data={categories} value={f.category || ''} onChange={pickCategory} required />
            <TextInput label="Item name" placeholder="e.g. Shirt, Rain Coat" value={f.name || ''} onChange={(e) => set({ name: e.currentTarget.value })} required />
            <TextInput label="Variant / colour" placeholder="e.g. Half Sleeve Blue" value={f.variant || ''} onChange={(e) => set({ variant: e.currentTarget.value })} />
            <Select label="Active" data={[{ value: 'yes', label: 'Active: can be issued and ordered' }, { value: 'no', label: 'Inactive: kept for later' }]} value={f.active === false ? 'no' : 'yes'} onChange={(v) => set({ active: v !== 'no' })} allowDeselect={false} />
          </SimpleGrid>
          <Textarea label="Description (optional)" autosize minRows={2} value={f.description || ''} onChange={(e) => set({ description: e.currentTarget.value })} />
          {f.category && !cats.some((c) => c.name === f.category) && <Alert color="blue" variant="light" icon={<IconInfoCircle size={16} />}>“{f.category}” is a new category. It is added to the catalogue with the HSN, GST and sizes you give next.</Alert>}
        </Stack>
      )}
      {step === 1 && (
        <Stack>
          <SegmentedControl value={f.oneSize ? 'one' : 'sizes'} onChange={(v) => set({ oneSize: v === 'one' })} data={[{ value: 'sizes', label: 'Several sizes' }, { value: 'one', label: 'One size (Free)' }]} />
          {!f.oneSize && (
            <>
              <Select label="Size set" placeholder="Start from a size set" data={sets.map((s) => ({ value: s.name, label: `${s.name}: ${s.sizes.join(', ')}` }))} onChange={(v) => { const s = sets.find((x) => x.name === v); if (s) set({ sizes: s.sizes }); }} clearable />
              <TagsInput label="Sizes" description="Type a size and press Enter. Remove the ones you do not stock." value={f.sizes || []} onChange={(v) => set({ sizes: v })} />
            </>
          )}
          <Group gap={6}>
            {sizes.map((s) => <Badge key={s} variant={existing.has(s) ? 'outline' : 'light'} color={existing.has(s) ? 'gray' : 'indigo'}>{s}{existing.has(s) ? ' (exists)' : ''}</Badge>)}
          </Group>
          {sizes.length > 0 && !newSizes.length && <Alert color="orange" variant="light">All these sizes already exist for this item.</Alert>}
        </Stack>
      )}
      {step === 2 && (
        <Stack>
          <SimpleGrid cols={{ base: 2, sm: 4 }}>
            <NumberInput label="Unit rate" description={role.canPrice ? 'Cost per piece' : 'Only users who may change prices set this'} prefix="₹" min={0} thousandSeparator="," value={f.unitPrice ?? ''} onChange={(v) => set({ unitPrice: v })} disabled={!role.canPrice} />
            <TextInput label="HSN" description="4 to 8 digits" value={f.hsn || ''} onChange={(e) => set({ hsn: e.currentTarget.value.replace(/\D/g, '') })} error={f.hsn && !/^\d{4,8}$/.test(f.hsn) ? '4 to 8 digits' : undefined} />
            <Select label="GST %" data={GST} value={String(f.gstRate ?? 5)} onChange={(v) => set({ gstRate: Number(v) })} allowDeselect={false} />
            <Select label="UOM" data={['Pcs', 'Pair', 'Set', 'Nos']} value={f.uom || 'Pcs'} onChange={(v) => set({ uom: v })} allowDeselect={false} />
          </SimpleGrid>
          <Text size="xs" c="dimmed">HSN, GST and UOM print on the delivery challan (CGST Rule 55). The rate is the value declared on the DC.</Text>
        </Stack>
      )}
      {step === 3 && (
        <Stack>
          <SimpleGrid cols={{ base: 1, sm: 3 }}>
            <NumberInput label="Reorder level" min={0} value={f.reorderLevel ?? 0} onChange={(v) => set({ reorderLevel: v })} />
            <NumberInput label="Reorder qty" min={0} value={f.reorderQty ?? 0} onChange={(v) => set({ reorderQty: v })} />
            <Select label="Default vendor" data={vendors.filter((v) => v.active !== false).map((v) => ({ value: v.id, label: v.name }))} value={f.defaultVendorId || null} onChange={(v) => set({ defaultVendorId: v })} searchable clearable />
          </SimpleGrid>
          <Checkbox label="Keep these reorder levels when levels are recalculated" checked={!!f.reorderLocked} onChange={(e) => set({ reorderLocked: e.currentTarget.checked })} />
          <Text size="sm" fw={600}>Opening stock (optional)</Text>
          <Table withTableBorder verticalSpacing={4}>
            <Table.Thead><Table.Tr>{newSizes.map((s) => <Table.Th key={s} ta="center">{s}</Table.Th>)}</Table.Tr></Table.Thead>
            <Table.Tbody>
              <Table.Tr>
                {newSizes.map((s) => (
                  <Table.Td key={s}><NumberInput size="xs" min={0} hideControls value={f.openingStock?.[s] ?? ''} onChange={(v) => set({ openingStock: { ...(f.openingStock || {}), [s]: v } })} aria-label={`Opening stock size ${s}`} styles={{ input: { textAlign: 'center' } }} /></Table.Td>
                ))}
              </Table.Tr>
            </Table.Tbody>
          </Table>
          <Alert variant="light" color="teal" icon={<IconCheck size={16} />}>
            {newSizes.length} SKU{newSizes.length > 1 ? 's' : ''}: {f.name}{f.variant ? ` (${f.variant})` : ''} in {newSizes.join(', ')}. {role.amounts && f.unitPrice ? `Rate ${money(f.unitPrice)}. ` : ''}Opening stock is posted as one adjustment dated today.
          </Alert>
        </Stack>
      )}
      <Group justify="space-between" mt="xl">
        <Button variant="default" onClick={() => (step ? setStep(step - 1) : onClose())}>{step ? 'Back' : 'Cancel'}</Button>
        {step < 3 ? <Button onClick={() => setStep(step + 1)} disabled={!ok[step]}>Next</Button> : <Button onClick={save} loading={busy} disabled={!ok.every(Boolean)}>Add {newSizes.length} SKU{newSizes.length > 1 ? 's' : ''}</Button>}
      </Group>
    </Modal>
  );
}
