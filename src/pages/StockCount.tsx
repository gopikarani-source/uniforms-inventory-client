import { useMemo, useState } from 'react';
import { Alert, Badge, Box, Button, Card, Group, NumberInput, Select, SimpleGrid, Skeleton, Stack, Table, Text, Textarea, Title } from '@mantine/core';
import { DatePickerInput } from '@mantine/dates';
import { modals } from '@mantine/modals';
import { IconInfoCircle } from '@tabler/icons-react';
import { useNavigate } from 'react-router-dom';
import dayjs from 'dayjs';
import { api } from '../api';
import { notifyError, notifyOk, useApi } from '../data';
import { bySize, itemName, money, productKey, qty, today } from '../format';
import type { Movement, StockRow } from '../types';
import { PageHeader } from '../components/ui';

export default function StockCount() {
  const { data: stock, loading } = useApi<StockRow[]>('/stock');
  const nav = useNavigate();
  const [counts, setCounts] = useState<Record<string, number | ''>>({});
  const [category, setCategory] = useState<string | null>(null);
  const [reason, setReason] = useState<string>('Opening stock');
  const [d, setD] = useState<string | null>(today());
  const [remarks, setRemarks] = useState('');
  const [saving, setSaving] = useState(false);
  const countDate = d ? dayjs(d).format('YYYY-MM-DD') : today();
  const { data: asOf } = useApi<{ onHand: Record<string, number>; futureMovements: number }>(`/stock/as-of?date=${countDate}`, [countDate]);

  const sysQty = (s: StockRow) => (asOf ? (asOf.onHand[s.id] ?? 0) : s.onHand);
  const active = useMemo(() => (stock || []).filter((s) => s.active !== false), [stock]);
  const categories = useMemo(() => [...new Set(active.map((s) => s.category))], [active]);
  const products = useMemo(() => {
    const m = new Map<string, StockRow[]>();
    for (const s of active) {
      if (category && s.category !== category) continue;
      const k = productKey(s);
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(s);
    }
    return [...m.values()].map((l) => l.sort(bySize));
  }, [active, category]);

  const byId = useMemo(() => new Map(active.map((s) => [s.id, s])), [active]);
  const entered = Object.entries(counts).filter(([, v]) => v !== '' && v !== undefined);
  const diffs = entered.map(([id, v]) => {
    const s = byId.get(id);
    return { s: s!, diff: s ? Number(v) - sysQty(s) : 0 };
  }).filter((x) => x.s && x.diff !== 0);
  const plus = diffs.filter((x) => x.diff > 0).reduce((a, x) => a + x.diff, 0);
  const minus = diffs.filter((x) => x.diff < 0).reduce((a, x) => a - x.diff, 0);
  const valueChange = diffs.reduce((a, x) => a + x.diff * (x.s.unitPrice || 0), 0);

  const post = () =>
    modals.openConfirmModal({
      title: 'Post stock count?',
      children: (
        <Text size="sm">
          This creates one adjustment dated {countDate} for {diffs.length} items: +{qty(plus)} and -{qty(minus)} pieces ({money(valueChange)}). Items you left blank are not changed.
        </Text>
      ),
      labels: { confirm: 'Post adjustment', cancel: 'Back' },
      onConfirm: async () => {
        setSaving(true);
        try {
          const m = await api<Movement>('/stock/count', { method: 'POST', body: { counts, reason, date: countDate, remarks } });
          notifyOk(`Adjustment ${m.docNo} posted`, `${m.lines.length} items updated`);
          nav(`/movement/${m.id}`);
        } catch (e) {
          notifyError(e);
        } finally {
          setSaving(false);
        }
      },
    });

  const fillSystem = () => {
    const next: Record<string, number> = { ...counts } as any;
    for (const list of products) for (const s of list) if (next[s.id] === undefined || (next[s.id] as any) === '') next[s.id] = sysQty(s);
    setCounts(next);
  };

  return (
    <>
      <PageHeader title="Stock count" subtitle="Enter what you physically counted. The app compares against system stock on the chosen Count date and posts differences as one adjustment." />

      <Alert variant="light" color="indigo" icon={<IconInfoCircle size={18} />} mb="lg">
        Use <b>Opening stock</b> for your first count. Leave a box empty to skip that size. You can count one category at a time.
      </Alert>

      {!!asOf?.futureMovements && (
        <Alert variant="light" color="orange" icon={<IconInfoCircle size={18} />} mb="lg">
          Showing system stock <b>as on {countDate}</b> ({asOf.futureMovements} later movement{asOf.futureMovements === 1 ? '' : 's'} exist after this date). Posting adjusts against stock on {countDate}.
        </Alert>
      )}

      <SimpleGrid cols={{ base: 1, sm: 2, lg: 4 }} mb="lg">
        <Select label="Reason" data={['Opening stock', 'Physical count']} value={reason} onChange={(v) => setReason(v || 'Physical count')} />
        <DatePickerInput label="Count date" value={d} onChange={setD as any} valueFormat="DD MMM YYYY" maxDate={dayjs(today()).toDate()} />
        <Select label="Category" placeholder="All categories" data={categories} value={category} onChange={setCategory} clearable />
        <Textarea label="Remarks" autosize minRows={1} value={remarks} onChange={(e) => setRemarks(e.currentTarget.value)} />
      </SimpleGrid>

      {loading && !stock ? (
        <Skeleton h={400} radius="lg" />
      ) : (
        <Stack gap="md" pb={100}>
          {products.map((list) => (
            <Card key={productKey(list[0])} p="md">
              <Group justify="space-between" mb="sm">
                <Group gap="xs">
                  <Title order={5}>{itemName(list[0])}</Title>
                  <Badge variant="default" size="sm">
                    {list[0].category}
                  </Badge>
                </Group>
                <Text size="xs" c="dimmed">
                  System total {qty(list.reduce((a, s) => a + sysQty(s), 0))}
                </Text>
              </Group>
              <Table.ScrollContainer minWidth={list.length * 72 + 100}>
                <Table className="matrix size-grid" withRowBorders={false} verticalSpacing={4}>
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th w={90}>
                        <Text size="xs" c="dimmed">Size</Text>
                      </Table.Th>
                      {list.map((s) => (
                        <Table.Th key={s.id}>
                          <Text size="sm" fw={700}>{s.size}</Text>
                        </Table.Th>
                      ))}
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    <Table.Tr>
                      <Table.Td>
                        <Text size="xs" c="dimmed">System</Text>
                      </Table.Td>
                      {list.map((s) => (
                        <Table.Td key={s.id} className="num">
                          <Text size="sm" c="dimmed">{sysQty(s)}</Text>
                        </Table.Td>
                      ))}
                    </Table.Tr>
                    <Table.Tr>
                      <Table.Td>
                        <Text size="xs" fw={600}>Counted</Text>
                      </Table.Td>
                      {list.map((s) => (
                        <Table.Td key={s.id}>
                          <NumberInput size="xs" w={60} mx="auto" min={0} hideControls value={counts[s.id] ?? ''} onChange={(v) => setCounts((c) => ({ ...c, [s.id]: v as any }))} />
                        </Table.Td>
                      ))}
                    </Table.Tr>
                    <Table.Tr>
                      <Table.Td>
                        <Text size="xs" c="dimmed">Difference</Text>
                      </Table.Td>
                      {list.map((s) => {
                        const v = counts[s.id];
                        const diff = v === '' || v === undefined ? null : Number(v) - sysQty(s);
                        return (
                          <Table.Td key={s.id} className="num">
                            <Text size="sm" fw={600} c={!diff ? 'dimmed' : diff > 0 ? 'teal' : 'red'}>
                              {diff === null ? '' : diff > 0 ? `+${diff}` : diff}
                            </Text>
                          </Table.Td>
                        );
                      })}
                    </Table.Tr>
                  </Table.Tbody>
                </Table>
              </Table.ScrollContainer>
            </Card>
          ))}
        </Stack>
      )}

      <Box
        className="count-bar"
        p="md"
        style={{ background: 'var(--mantine-color-body)', borderTop: '1px solid var(--mantine-color-default-border)', zIndex: 150, boxShadow: '0 -4px 16px rgba(0,0,0,0.05)' }}
      >
        <Group justify="flex-end" maw={1440} mx="auto" gap="md">
          <Text size="sm" c="dimmed" mr="auto" visibleFrom="sm">
            {entered.length} sizes entered · {diffs.length} differences · <Text span c="teal" fw={600}>+{qty(plus)}</Text> / <Text span c="red" fw={600}>-{qty(minus)}</Text> · {money(valueChange)}
          </Text>
          <Button variant="default" onClick={fillSystem}>
            Copy system qty to blanks
          </Button>
          <Button variant="default" onClick={() => setCounts({})} disabled={!entered.length}>
            Clear
          </Button>
          <Button onClick={post} disabled={!diffs.length} loading={saving}>
            Post {diffs.length ? `${diffs.length} changes` : ''}
          </Button>
        </Group>
      </Box>
    </>
  );
}
