import { useMemo, useState } from 'react';
import { Badge, Box, Card, Group, NumberInput, ScrollArea, Table, Tabs, Text, Tooltip } from '@mantine/core';
import type { Item } from '../types';
import { bySize, itemName, money, productKey, qty, sizeRank } from '../format';

export type QtyMap = Record<string, number | ''>;

// Category tabs -> products (rows) x sizes (columns). Live total quantity and amount.
// `avail` shows the stock available per size and, with `blockShort`, marks quantities above it in red.
// `limit` caps a cell (e.g. remaining on a request or pending on a PO) and is shown under the input.
// v4.1: `avail` is passed only for roles with stock.view; `amounts={false}` hides every rate and amount. Without
// them the grid is size boxes only: no stock labels, no red marking, no blocking text.
export default function SizeMatrix({
  items, value, onChange, avail, blockShort, limit, limitLabel = 'left', price, title = 'Items by size', only, amounts = true,
}: {
  items: Item[];
  value: QtyMap;
  onChange: (next: QtyMap) => void;
  avail?: Map<string, number>;
  blockShort?: boolean;
  limit?: Map<string, number>;
  limitLabel?: string;
  price?: (itemId: string) => number;
  title?: string;
  only?: Set<string>; // restrict to these item ids
  amounts?: boolean;
}) {
  const list = useMemo(() => items.filter((i) => (only ? only.has(i.id) : i.active !== false || Number(value[i.id]) > 0)), [items, only, value]);
  const categories = useMemo(() => [...new Set(list.map((i) => i.category))], [list]);
  const [tab, setTab] = useState<string | null>(null);
  const active = tab && categories.includes(tab) ? tab : categories[0];

  const byCat = useMemo(() => {
    const out = new Map<string, { sizes: string[]; products: { key: string; label: string; cells: Map<string, Item> }[] }>();
    for (const c of categories) {
      const its = list.filter((i) => i.category === c);
      const sizes = [...new Set(its.map((i) => i.size))].sort((a, b) => sizeRank(a) - sizeRank(b));
      const prods = new Map<string, { key: string; label: string; cells: Map<string, Item> }>();
      for (const i of [...its].sort(bySize)) {
        const k = productKey(i);
        if (!prods.has(k)) prods.set(k, { key: k, label: itemName(i), cells: new Map() });
        prods.get(k)!.cells.set(i.size, i);
      }
      out.set(c, { sizes, products: [...prods.values()] });
    }
    return out;
  }, [categories, list]);

  const priceOf = (id: string) => (price ? price(id) : list.find((i) => i.id === id)?.unitPrice || 0);
  const entered = Object.entries(value).filter(([, v]) => Number(v) > 0);
  const totalQty = entered.reduce((a, [, v]) => a + Number(v), 0);
  const totalAmt = entered.reduce((a, [id, v]) => a + Number(v) * priceOf(id), 0);
  const catQty = (c: string) => list.filter((i) => i.category === c).reduce((a, i) => a + (Number(value[i.id]) || 0), 0);
  const set = (id: string, v: number | string) => onChange({ ...value, [id]: v === '' ? '' : Math.max(0, Number(v) || 0) });

  const g = active ? byCat.get(active) : undefined;
  return (
    <Card p={0}>
      <Group justify="space-between" p="md" pb="xs" wrap="wrap" gap="xs">
        <Text fw={650}>{title}</Text>
        <Group gap="xs">
          <Badge size="lg" variant="light" color="indigo" className="num">{qty(totalQty)} pcs</Badge>
          {amounts && <Badge size="lg" variant="light" color="teal" className="num">{money(totalAmt)}</Badge>}
        </Group>
      </Group>
      {categories.length === 0 ? (
        <Text c="dimmed" size="sm" ta="center" py="xl">No items.</Text>
      ) : (
        <Tabs value={active} onChange={setTab} keepMounted={false}>
          <ScrollArea type="auto" offsetScrollbars>
            <Tabs.List px="md" style={{ flexWrap: 'nowrap' }}>
              {categories.map((c) => (
                <Tabs.Tab key={c} value={c} rightSection={catQty(c) ? <Badge size="xs" variant="filled" circle={catQty(c) < 10}>{catQty(c)}</Badge> : null}>
                  {c}
                </Tabs.Tab>
              ))}
            </Tabs.List>
          </ScrollArea>
          {g && (
            <ScrollArea type="auto">
              <Table className="matrix size-grid" withRowBorders verticalSpacing={6} miw={160 + g.sizes.length * 66}>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th miw={170}><Text size="xs" c="dimmed" fw={600} tt="uppercase">Item</Text></Table.Th>
                    {g.sizes.map((s) => <Table.Th key={s} miw={62}><Text size="xs" fw={700}>{s}</Text></Table.Th>)}
                    <Table.Th miw={80}><Text size="xs" c="dimmed" fw={600} tt="uppercase">{amounts ? 'Qty · Amount' : 'Qty'}</Text></Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {g.products.map((p) => {
                    const rowQty = [...p.cells.values()].reduce((a, i) => a + (Number(value[i.id]) || 0), 0);
                    const rowAmt = [...p.cells.values()].reduce((a, i) => a + (Number(value[i.id]) || 0) * priceOf(i.id), 0);
                    return (
                      <Table.Tr key={p.key}>
                        <Table.Td>
                          <Text size="sm" fw={500}>{p.label}</Text>
                          {amounts && <Text size="xs" c="dimmed">{money(priceOf([...p.cells.values()][0].id))} each</Text>}
                        </Table.Td>
                        {g.sizes.map((s) => {
                          const it = p.cells.get(s);
                          if (!it) return <Table.Td key={s}><Text size="sm" c="dimmed">–</Text></Table.Td>;
                          const a = avail?.get(it.id) ?? 0;
                          const lim = limit?.get(it.id);
                          const v = value[it.id] ?? '';
                          const short = Number(v) > 0 && ((!!avail && blockShort && Number(v) > a) || (lim !== undefined && Number(v) > lim));
                          return (
                            <Table.Td key={s} p={4}>
                              <Tooltip label={`${itemName(it)} size ${s}${avail ? ` · ${a} available` : ''}${lim !== undefined ? ` · ${lim} ${limitLabel}` : ''}`} openDelay={400} withArrow>
                                <Box>
                                  <NumberInput size="xs" min={0} hideControls value={v} onChange={(x) => set(it.id, x)} error={short} disabled={lim === 0 && !Number(v)} aria-label={`${p.label} ${s}`} />
                                  {avail && <Text size="10px" ta="center" c={a <= 0 ? 'red' : short ? 'red' : 'dimmed'} mt={1}>{a} avail</Text>}
                                  {lim !== undefined && <Text size="10px" ta="center" c={short ? 'red' : 'dimmed'} mt={1}>{lim} {limitLabel}</Text>}
                                </Box>
                              </Tooltip>
                            </Table.Td>
                          );
                        })}
                        <Table.Td>
                          <Text size="sm" fw={rowQty ? 700 : 400} c={rowQty ? undefined : 'dimmed'} className="num">{rowQty}</Text>
                          {amounts && rowQty > 0 && <Text size="10px" c="dimmed" className="num">{money(rowAmt)}</Text>}
                        </Table.Td>
                      </Table.Tr>
                    );
                  })}
                </Table.Tbody>
              </Table>
            </ScrollArea>
          )}
        </Tabs>
      )}
    </Card>
  );
}
