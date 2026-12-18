import { useMemo, useRef, useState } from 'react';
import { Anchor, Badge, Button, Card, Checkbox, Group, Modal, NumberInput, Select, SimpleGrid, Skeleton, Stack, Switch, Table, Tabs, Text, TextInput, Title } from '@mantine/core';
import { modals } from '@mantine/modals';
import { IconFileTypePdf, IconMail, IconPlayerPlay, IconSearch, IconShoppingCartPlus } from '@tabler/icons-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, openProtected } from '../api';
import { notifyError, notifyOk, useApi, useMasters, useRole } from '../data';
import { dateTime, money, qty } from '../format';
import { DataTable, EmptyState, KpiCard, PageHeader, SizeChip, StatusBadge, TableScroll } from '../components/ui';
import { ActiveFilters, QuickChips } from '../components/Filters';
import { IconAlertTriangle, IconPackageOff, IconReceipt, IconTruckLoading } from '@tabler/icons-react';

/** top N (label, value) by a number, for KPI tooltips */
function topBy<T>(rows: T[], key: (r: T) => string, val: (r: T) => number, fmt: (n: number) => string = String, n = 3): [string, string][] {
  const m = new Map<string, number>();
  for (const r of rows) m.set(key(r) || '–', (m.get(key(r) || '–') || 0) + val(r));
  return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => [k, fmt(v)]);
}

interface Row {
  itemId: string; sku: string; name: string; variant: string; size: string; category: string; unitPrice: number; onHand: number; available: number; onOrder: number;
  reorderLevel: number; reorderQty: number; status: string; suggestedQty: number; estCost: number; vendorId: string | null; vendorName: string; openPos: { id: string; docNo: string; status: string; pending: number }[];
}
interface VendorGroup { vendorId: string | null; vendorName: string; vendorEmail: string; lines: Row[]; qty: number; estCost: number }
interface Data { rows: Row[]; covered: Row[]; groups: VendorGroup[]; summary: { count: number; stockouts: number; low: number; covered: number; noVendor: number; qty: number; estCost: number } }

const label = (r: Row) => `${r.name}${r.variant ? ` (${r.variant})` : ''}`;

export default function Reorder() {
  const nav = useNavigate();
  const role = useRole();
  const { vendors, vendorById, reloadBadges } = useMasters();
  const { data, loading, reload } = useApi<Data>('/reorder');
  const settings = useApi<any>(role.isAdmin ? '/settings' : null);
  const [qtyEdit, setQtyEdit] = useState<Record<string, number | ''>>({});
  const [vendorEdit, setVendorEdit] = useState<Record<string, string | null>>({});
  const [rateEdit, setRateEdit] = useState<Record<string, number | ''>>({});
  const [skip, setSkip] = useState<Record<string, boolean>>({});
  const [assign, setAssign] = useState<string | null>(null);
  const [mailOnCreate, setMailOnCreate] = useState(true);
  const [createdPos, setCreatedPos] = useState<any[] | null>(null);
  const [createdMails, setCreatedMails] = useState<any[] | null>(null);
  const [busy, setBusy] = useState('');
  // v4.2.0: filters live in the URL so a KPI card (here or on the dashboard) can open the list already filtered
  const [params, setParams] = useSearchParams();
  const search = params.get('q') || '';
  const catFilter = params.get('category') || null;
  const statusFilter = (['Out', 'Low'].includes(params.get('status') || '') ? params.get('status') : 'all') as 'all' | 'Out' | 'Low';
  // v4.3.0: "Add to reorder" on the Stock page opens this list with the chosen SKUs only (and only they are ticked)
  const skuFilter = useMemo(() => new Set((params.get('skus') || '').split(',').filter(Boolean)), [params]);
  const setFilter = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v && v !== 'all' ? p.set(k, v) : p.delete(k));
    setParams(p, { replace: true });
  };
  const setSearch = (v: string) => setFilter({ q: v });
  const setCatFilter = (v: string | null) => setFilter({ category: v });
  const setStatusFilter = (v: string) => setFilter({ status: v });
  const [costOpen, setCostOpen] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const coveredRef = useRef<HTMLDivElement>(null);
  const toList = (patch: Record<string, string | null>) => { setFilter(patch); setTimeout(() => listRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50); };
  const [bulkVendor, setBulkVendor] = useState<string | null>(null);

  const canOrder = role.can('reorder.create') || role.isAdmin;
  const canMail = role.can('purchases.create') || role.isAdmin;
  const canPrice = role.canPrice || role.isAdmin;
  const canEditItems = role.can('items.edit') || role.isAdmin;

  const vendorOpts = useMemo(() => vendors.filter((v) => v.active !== false).map((v) => ({ value: v.id, label: v.name })), [vendors]);
  const categoryOpts = useMemo(() => [...new Set((data?.rows || []).map((r) => r.category).filter(Boolean))].sort().map((c) => ({ value: c, label: c })), [data?.rows]);

  const visibleGroups = useMemo(() => {
    const qLower = search.trim().toLowerCase();
    return (data?.groups || [])
      .map((g) => {
        const lines = g.lines.filter((r) => {
          if (catFilter && r.category !== catFilter) return false;
          if (statusFilter !== 'all' && r.status !== statusFilter) return false;
          if (skuFilter.size && !skuFilter.has(r.sku)) return false;
          if (qLower && !`${r.name} ${r.variant || ''} ${r.sku} ${r.size}`.toLowerCase().includes(qLower)) return false;
          return true;
        });
        return { ...g, lines };
      })
      .filter((g) => g.lines.length > 0);
  }, [data?.groups, search, catFilter, statusFilter, skuFilter]);

  if (loading && !data) return <Skeleton h={400} radius="lg" />;
  if (!data) return null;
  const s = data.summary;
  const q = (r: Row) => (qtyEdit[r.itemId] === undefined ? r.suggestedQty : qtyEdit[r.itemId] === '' ? 0 : Number(qtyEdit[r.itemId]) || 0);
  const vIdOf = (r: Row) => (r.itemId in vendorEdit ? vendorEdit[r.itemId] : r.vendorId);
  const rateOf = (r: Row) => (rateEdit[r.itemId] === undefined || rateEdit[r.itemId] === '' ? r.unitPrice : Number(rateEdit[r.itemId]) || 0);

  const inBasket = (r: Row) => !skip[r.itemId] && (!skuFilter.size || skuFilter.has(r.sku));
  const chosen = data.rows.filter((r) => !!vIdOf(r) && inBasket(r) && q(r) > 0);
  const missingVendorChosen = data.rows.filter((r) => !vIdOf(r) && inBasket(r) && q(r) > 0);
  const notOnList = [...skuFilter].filter((k) => !data.rows.some((r) => r.sku === k));
  const visibleRows = visibleGroups.flatMap((g) => g.lines);
  const visibleSelectedRows = visibleRows.filter((r) => !skip[r.itemId]);
  const byVendorMap = new Map<string, { vendorId: string; name: string; email: string; skus: number; qty: number; amount: number }>();
  for (const r of chosen) {
    const vid = vIdOf(r)!;
    const v = vendorById.get(vid);
    const cur = byVendorMap.get(vid) || { vendorId: vid, name: v?.name || r.vendorName || vid, email: v?.email || '', skus: 0, qty: 0, amount: 0 };
    cur.skus += 1;
    cur.qty += q(r);
    cur.amount += q(r) * rateOf(r);
    byVendorMap.set(vid, cur);
  }
  const vendorSummary = [...byVendorMap.values()].sort((a, b) => b.amount - a.amount);

  const selectAllVisible = () => {
    const next = { ...skip };
    for (const r of visibleRows) next[r.itemId] = false;
    setSkip(next);
  };
  const clearAllVisible = () => {
    const next = { ...skip };
    for (const r of visibleRows) next[r.itemId] = true;
    setSkip(next);
  };
  const applyBulkVendor = () => {
    if (!bulkVendor || !visibleSelectedRows.length) return;
    const next = { ...vendorEdit };
    for (const r of visibleSelectedRows) next[r.itemId] = bulkVendor;
    setVendorEdit(next);
    notifyOk(`Vendor set on ${visibleSelectedRows.length} selected SKU(s) for PO creation`);
    setBulkVendor(null);
  };

  const createPos = () =>
    modals.openConfirmModal({
      title: `Create ${vendorSummary.length} ROL PO${vendorSummary.length > 1 ? 's' : ''}?`,
      children: (
        <Stack gap="xs">
          <Text size="sm">
            Generates one purchase order per selected vendor across {chosen.length} SKUs ({qty(chosen.reduce((a, r) => a + q(r), 0))} pcs, {money(chosen.reduce((a, r) => a + q(r) * rateOf(r), 0))}).
          </Text>
          {vendorSummary.map((v) => (
            <Group key={v.vendorId} justify="space-between">
              <Text size="xs" fw={600}>{v.name}{!v.email ? ' (no vendor e-mail)' : ''}</Text>
              <Text size="xs" className="num">{v.skus} SKUs · {qty(v.qty)} pcs · {money(v.amount)}</Text>
            </Group>
          ))}
          {mailOnCreate && canMail && <Text size="xs" c="dimmed">Vendor PO emails will also be prepared/sent automatically as configured in Settings &gt; Mail.</Text>}
        </Stack>
      ),
      labels: { confirm: mailOnCreate && canMail ? 'Create POs & prepare vendor mail' : 'Create draft POs', cancel: 'Back' },
      onConfirm: async () => {
        setBusy('create');
        try {
          const wantMail = mailOnCreate && canMail;
          const created = await api<any[]>('/reorder/create-pos', {
            method: 'POST',
            body: {
              mailNow: wantMail,
              lines: chosen.map((r) => ({ itemId: r.itemId, qty: q(r), vendorId: vIdOf(r), unitPrice: rateOf(r) })),
            },
          });
          const mailsRes = wantMail ? created.filter((c) => c.mail).map((c) => c.mail) : null;
          notifyOk(`${created.length} ROL PO${created.length > 1 ? 's' : ''} created`, created.map((c) => c.docNo).join(', '));
          setQtyEdit({});
          setVendorEdit({});
          setRateEdit({});
          setSkip({});
          setCreatedPos(created);
          setCreatedMails(mailsRes && mailsRes.length ? mailsRes : null);
          reload();
          reloadBadges();
        } catch (e) {
          notifyError(e, 'Could not create the POs');
        } finally {
          setBusy('');
        }
      },
    });

  const mailCreatedBatch = async () => {
    if (!createdPos?.length) return;
    setBusy('mail');
    try {
      const mr = await api<{ mails: any[] }>('/reorder/mail-pos', { method: 'POST', body: { ids: createdPos.map((c) => c.id) } });
      setCreatedMails(mr.mails);
      notifyOk(`Vendor mail prepared for ${mr.mails.length} PO(s)`);
      reloadBadges();
    } catch (e) {
      notifyError(e, 'Could not prepare vendor mails');
    } finally {
      setBusy('');
    }
  };

  const assignVendor = async (ids: string[]) => {
    if (!assign) return;
    setBusy('assign');
    try {
      await api('/items/assign-vendor', { method: 'POST', body: { itemIds: ids, vendorId: assign } });
      notifyOk(`Default vendor set on ${ids.length} SKUs`);
      setAssign(null);
      reload();
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy('');
    }
  };
  const runCheck = async () => {
    setBusy('check');
    try {
      const r = await api<any>('/reorder/run-check', { method: 'POST' });
      notifyOk(`Reorder check done: ${r.count} SKUs`, r.mail ? `Digest mail ${r.mail.status === 'Sent' ? 'sent' : 'is in the Outbox'}.` : settings.data?.mail?.rolDigest ? '' : 'The daily digest mail is off (Settings > Mail).');
      reloadBadges();
      settings.reload();
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy('');
    }
  };

  return (
    <>
      <PageHeader
        title="Reorder (ROL)"
        subtitle="SKUs where available plus on order is at or below the reorder level. Suggested quantity = reorder level + reorder qty - available - on order, rounded up to 5. Select items, override vendor or rate per line, and generate separate multi-vendor POs."
        actions={role.isAdmin ? (
          <Button variant="default" leftSection={<IconPlayerPlay size={16} />} loading={busy === 'check'} onClick={runCheck}>Run daily check now</Button>
        ) : undefined}
      />

      <SimpleGrid cols={{ base: 1, xs: 2, md: 4 }} mb="lg" spacing="sm">
        <KpiCard label="Reached ROL" value={s.count} hint={`${qty(s.qty)} pcs suggested`} icon={IconAlertTriangle} color="orange" active={statusFilter === 'all' && !catFilter && !search}
          info={{ what: 'SKUs whose stock has fallen to their reorder level and that are not yet on an open purchase order.', formula: 'available + on order ≤ reorder level (ROL), with no Draft, Ordered or Partial PO pending', scope: 'Today, all active SKUs', topTitle: 'Most SKUs by category', top: topBy(data.rows, (r) => r.category, () => 1, (n) => `${n} SKUs`) }}
          onClick={() => toList({ status: null, category: null, q: null })} drillHint="Click to show the whole reorder list" />
        <KpiCard label="Out of stock" value={s.stockouts} hint={`${s.low} more are low`} icon={IconPackageOff} color="red" active={statusFilter === 'Out'}
          info={{ what: 'SKUs on the reorder list with nothing available to issue.', formula: 'available ≤ 0 (available = on hand − pending DCs)', scope: 'Today, reorder list only', topTitle: 'Out of stock by category', top: topBy(data.rows.filter((r) => r.status === 'Out'), (r) => r.category, () => 1, (n) => `${n} SKUs`) }}
          onClick={() => toList({ status: statusFilter === 'Out' ? null : 'Out' })} drillHint={statusFilter === 'Out' ? 'Click to clear the filter' : 'Click to filter the list to out of stock'} />
        <KpiCard label="Estimated cost" value={money(s.estCost)} hint="Suggested qty x item price" icon={IconReceipt} color="violet"
          info={{ what: 'What it would cost to order the suggested quantity of every SKU on the reorder list.', formula: 'Σ suggested qty × item rate; suggested qty = ROL + reorder qty − available − on order, rounded up to 5', scope: 'Today, reorder list (before your edits below)', topTitle: 'Largest by vendor', top: topBy(data.rows, (r) => r.vendorName || 'No vendor', (r) => r.estCost, money) }}
          onClick={() => setCostOpen(true)} drillHint="Click for the cost by vendor and category" />
        <KpiCard label="Already on an open PO" value={s.covered} hint={s.noVendor ? `${s.noVendor} SKUs have no default vendor` : 'All have a vendor'} icon={IconTruckLoading} color="blue"
          info={{ what: 'SKUs at reorder level that are not raised again because an open purchase order still has quantity pending.', formula: 'reached ROL and a Draft, Ordered or Partial PO with pending qty > 0', scope: 'Today', topTitle: 'Open POs covering them', top: topBy(data.covered.flatMap((r) => r.openPos), (p) => p.docNo, (p) => p.pending, (n) => `${qty(n)} pcs pending`) }}
          onClick={() => (data.covered.length ? coveredRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) : nav('/purchases?status=open'))} drillHint={data.covered.length ? 'Click to see the SKUs and their open POs' : 'Click to open the open purchase orders'} />
      </SimpleGrid>

      <Modal opened={costOpen} onClose={() => setCostOpen(false)} size="lg" title={<Text fw={700}>Estimated cost {money(s.estCost)}</Text>}>
        <Tabs defaultValue="vendor">
          <Tabs.List mb="sm"><Tabs.Tab value="vendor">By vendor</Tabs.Tab><Tabs.Tab value="category">By category</Tabs.Tab></Tabs.List>
          {(['vendor', 'category'] as const).map((by) => {
            const m = new Map<string, { key: string; skus: number; qty: number; cost: number }>();
            for (const r of data.rows) {
              const k = by === 'vendor' ? r.vendorName || 'No default vendor' : r.category;
              const cur = m.get(k) || { key: k, skus: 0, qty: 0, cost: 0 };
              cur.skus += 1; cur.qty += r.suggestedQty; cur.cost += r.estCost;
              m.set(k, cur);
            }
            return (
              <Tabs.Panel key={by} value={by}>
                <DataTable<any> bare data={[...m.values()]} rowKey="key" minWidth={420} defaultSort={{ key: 'cost', dir: 'desc' }}
                  onRowClick={by === 'category' ? (r) => { setCostOpen(false); toList({ category: r.key, status: null }); } : (r) => { setCostOpen(false); toList({ q: null, status: null, category: null }); setTimeout(() => document.getElementById(`rol-vendor-${r.key}`)?.scrollIntoView({ behavior: 'smooth' }), 120); }}
                  columns={[
                    { key: 'key', label: by === 'vendor' ? 'Vendor' : 'Category', render: (r) => <Text size="sm" fw={600}>{r.key}</Text> },
                    { key: 'skus', label: 'SKUs', align: 'right' },
                    { key: 'qty', label: 'Suggested pcs', align: 'right', render: (r) => qty(r.qty) },
                    { key: 'cost', label: 'Est. cost', align: 'right', render: (r) => money(r.cost) },
                  ]} />
              </Tabs.Panel>
            );
          })}
        </Tabs>
      </Modal>

      {canOrder && data.rows.length > 0 && (
        <Card p="md" mb="md" style={{ borderColor: 'var(--mantine-color-indigo-3)', background: 'var(--mantine-color-indigo-light)' }}>
          <Group justify="space-between" align="center" wrap="wrap" gap="md">
            <div>
              <Title order={5}>Raise multi-vendor ROL PO{canMail ? ' & vendor mail' : ''}</Title>
              <Text size="xs" c="dimmed">
                {chosen.length} SKUs across <b>{vendorSummary.length} vendor{vendorSummary.length === 1 ? '' : 's'}</b> ({qty(chosen.reduce((a, r) => a + q(r), 0))} pcs · {money(chosen.reduce((a, r) => a + q(r) * rateOf(r), 0))}).
                {missingVendorChosen.length > 0 && ` ${missingVendorChosen.length} checked SKU(s) still need a vendor selected below.`}
              </Text>
              {vendorSummary.length > 0 && (
                <Group gap={6} mt={6} wrap="wrap">
                  {vendorSummary.map((v) => (
                    <Badge key={v.vendorId} variant="white" color="indigo">
                      {v.name}: {v.skus} SKUs · {qty(v.qty)} pcs · {money(v.amount)}
                    </Badge>
                  ))}
                </Group>
              )}
            </div>
            <Group gap="md" align="center" wrap="wrap">
              {canMail && <Switch size="sm" label="Send / queue vendor PO mail on creation" checked={mailOnCreate} onChange={(e) => setMailOnCreate(e.currentTarget.checked)} />}
              <Button leftSection={<IconShoppingCartPlus size={16} />} disabled={!chosen.length} loading={busy === 'create'} onClick={createPos}>
                {mailOnCreate && canMail ? `Raise ${vendorSummary.length || ''} POs & Mail Vendors` : `Create Draft POs (${vendorSummary.length})`}
              </Button>
            </Group>
          </Group>
        </Card>
      )}

      <div ref={listRef} style={{ scrollMarginTop: 72 }} />
      {data.rows.length > 0 && (
        <Card p="sm" mb="md" className="no-print">
          <Group justify="space-between" gap="sm" wrap="wrap">
            <Group gap="sm" wrap="wrap">
              <TextInput size="xs" placeholder="Search SKU, item, variant..." leftSection={<IconSearch size={14} />} value={search} onChange={(e) => setSearch(e.currentTarget.value)} w={220} />
              <Select size="xs" placeholder="All categories" data={categoryOpts} value={catFilter} onChange={setCatFilter} clearable w={160} />
              <QuickChips label="Status" value={statusFilter === 'all' ? '' : statusFilter} onChange={(v) => setStatusFilter(v || 'all')} options={[{ value: '', label: 'All', count: data.rows.length }, { value: 'Out', label: 'Out', color: 'red', count: data.rows.filter((r) => r.status === 'Out').length }, { value: 'Low', label: 'Low', color: 'orange', count: data.rows.filter((r) => r.status === 'Low').length }]} />
            </Group>
            {canOrder && (
              <Group gap="xs" wrap="wrap">
                <Button size="xs" variant="subtle" onClick={selectAllVisible} disabled={!visibleRows.length}>Select all visible</Button>
                <Button size="xs" variant="subtle" color="gray" onClick={clearAllVisible} disabled={!visibleRows.length}>Clear visible</Button>
                <Select size="xs" placeholder="Bulk override PO vendor..." data={vendorOpts} value={bulkVendor} onChange={setBulkVendor} searchable clearable w={200} />
                <Button size="xs" variant="light" disabled={!bulkVendor || !visibleSelectedRows.length} onClick={applyBulkVendor}>Apply ({visibleSelectedRows.length})</Button>
              </Group>
            )}
          </Group>
        </Card>
      )}

      <ActiveFilters params={params} setParams={setParams} defs={[{ key: 'q', label: 'Search' }, { key: 'category', label: 'Category' }, { key: 'status', label: 'Status' }, { key: 'skus', label: 'Chosen on Stock', format: (v) => `${v.split(',').length} SKUs` }]} />
      {notOnList.length > 0 && <Text size="xs" c="dimmed" mb="sm">{notOnList.length} of the SKUs chosen on the Stock page are not at their reorder level ({notOnList.slice(0, 6).join(', ')}{notOnList.length > 6 ? '...' : ''}). Use Raise PO on the Stock page to order them anyway.</Text>}
      {settings.data?.rolCheck && <Text size="xs" c="dimmed" mb="sm">Last daily check: {dateTime(settings.data.rolCheck.at)}, {settings.data.rolCheck.count} SKUs. The check runs every day at 08:00 IST.</Text>}

      {!data.groups.length ? (
        <Card><EmptyState title="Nothing to reorder" message="No SKU is at or below its reorder level without an open purchase order." /></Card>
      ) : !visibleGroups.length ? (
        <Card><EmptyState title="No matching reorder items" message="Clear the search, category or status filter to view all ROL SKUs." /></Card>
      ) : (
        <Stack>
          {visibleGroups.map((g) => (
            <Card key={g.vendorId || 'none'} p={0} id={`rol-vendor-${g.vendorName}`} style={{ scrollMarginTop: 72 }}>
              <Group justify="space-between" p="md" pb="xs" wrap="wrap">
                <div>
                  <Title order={5}>{g.vendorName}</Title>
                  <Text size="xs" c={g.vendorId && !g.vendorEmail ? 'orange' : 'dimmed'}>
                    {g.vendorId ? g.vendorEmail || 'No e-mail on this vendor. Add it in Vendors before mailing the PO.' : 'These SKUs have no default vendor. Choose one per row below, or assign a permanent default vendor to all of them.'}
                  </Text>
                </div>
                {!g.vendorId && canEditItems ? (
                  <Group gap="xs">
                    <Select size="xs" placeholder="Default vendor for group" data={vendorOpts} value={assign} onChange={setAssign} searchable w={220} />
                    <Button size="xs" disabled={!assign} loading={busy === 'assign'} onClick={() => assignVendor(g.lines.map((l) => l.itemId))}>Assign permanent default ({g.lines.length})</Button>
                  </Group>
                ) : (
                  <Badge variant="light" size="lg">{qty(g.lines.reduce((sum, l) => sum + q(l), 0))} pcs · {money(g.lines.reduce((sum, l) => sum + q(l) * rateOf(l), 0))}</Badge>
                )}
              </Group>
              <TableScroll minWidth={980}>
                <Table verticalSpacing={6} stickyHeader>
                  <Table.Thead>
                    <Table.Tr>
                      {canOrder && <Table.Th w={36} />}
                      <Table.Th miw={200}>Item</Table.Th><Table.Th w={72} miw={72}>Size</Table.Th><Table.Th w={118} miw={118}>Status</Table.Th>
                      <Table.Th ta="right">Available</Table.Th><Table.Th ta="right">On order</Table.Th><Table.Th ta="right" title="Reorder level">ROL</Table.Th>
                      {canOrder && <Table.Th w={190}>PO Vendor</Table.Th>}
                      <Table.Th w={100}>Unit rate</Table.Th>
                      <Table.Th w={100}>Order qty</Table.Th><Table.Th ta="right">Est. cost</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {g.lines.map((r) => {
                      const activeVid = vIdOf(r);
                      const included = !skip[r.itemId] && !!activeVid && q(r) > 0;
                      return (
                        <Table.Tr key={r.itemId} style={{ opacity: skip[r.itemId] ? 0.5 : 1 }}>
                          {canOrder && (
                            <Table.Td>
                              <Checkbox checked={!skip[r.itemId]} onChange={(e) => { const v = e.currentTarget.checked; setSkip((x) => ({ ...x, [r.itemId]: !v })); }} aria-label="Include" />
                            </Table.Td>
                          )}
                          <Table.Td><Text size="sm" fw={500}>{label(r)}</Text><Text size="xs" c="dimmed">{r.sku}</Text></Table.Td>
                          <Table.Td><SizeChip size={r.size} /></Table.Td>
                          <Table.Td><StatusBadge status={r.status} /></Table.Td>
                          <Table.Td ta="right" className="num">{r.available}</Table.Td>
                          <Table.Td ta="right" className="num">{r.onOrder}</Table.Td>
                          <Table.Td ta="right" className="num">{r.reorderLevel}</Table.Td>
                          {canOrder && (
                            <Table.Td>
                              <Select
                                size="xs"
                                placeholder="Choose vendor"
                                data={vendorOpts}
                                value={activeVid || null}
                                onChange={(v) => setVendorEdit((x) => ({ ...x, [r.itemId]: v }))}
                                searchable
                                clearable
                                error={!skip[r.itemId] && !activeVid ? 'Pick vendor' : undefined}
                              />
                            </Table.Td>
                          )}
                          <Table.Td>
                            {canOrder && canPrice ? (
                              <NumberInput size="xs" min={0} prefix="₹" hideControls thousandSeparator="," value={rateEdit[r.itemId] ?? r.unitPrice} onChange={(v) => setRateEdit((x) => ({ ...x, [r.itemId]: v === '' ? '' : Number(v) }))} />
                            ) : <Text size="sm" className="num">{money(r.unitPrice)}</Text>}
                          </Table.Td>
                          <Table.Td>
                            {canOrder ? (
                              <NumberInput size="xs" min={0} step={5} hideControls value={qtyEdit[r.itemId] ?? r.suggestedQty} onChange={(v) => setQtyEdit((x) => ({ ...x, [r.itemId]: v === '' ? '' : Number(v) }))} />
                            ) : <Text size="sm" fw={600}>{r.suggestedQty}</Text>}
                          </Table.Td>
                          <Table.Td ta="right" className="num"><Text size="sm" fw={included ? 600 : 400}>{money(q(r) * rateOf(r))}</Text></Table.Td>
                        </Table.Tr>
                      );
                    })}
                  </Table.Tbody>
                </Table>
              </TableScroll>
            </Card>
          ))}
        </Stack>
      )}

      <div ref={coveredRef} style={{ scrollMarginTop: 72 }} />
      {!!data.covered.length && (
        <Card p={0} mt="lg">
          <Title order={5} p="md" pb="xs">Already covered by an open PO ({data.covered.length})</Title>
          <Text size="xs" c="dimmed" px="md" pb="xs">These SKUs are at reorder level but a Draft, Ordered or Partial PO still has quantity pending, so they are not raised again.</Text>
          <TableScroll minWidth={620}>
            <Table stickyHeader>
              <Table.Thead>
                <Table.Tr><Table.Th>Item</Table.Th><Table.Th w={72}>Size</Table.Th><Table.Th ta="right">Available</Table.Th><Table.Th>Open purchase orders</Table.Th></Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {data.covered.map((r) => (
                  <Table.Tr key={r.itemId}>
                    <Table.Td><Text size="sm" fw={500}>{label(r)}</Text><Text size="xs" c="dimmed">{r.sku}</Text></Table.Td>
                    <Table.Td><SizeChip size={r.size} /></Table.Td>
                    <Table.Td ta="right" className="num">{r.available}</Table.Td>
                    <Table.Td>{r.openPos.map((p) => <Anchor key={p.id} size="sm" ff="monospace" mr="sm" onClick={() => nav(`/movement/${p.id}`)}>{p.docNo} ({p.status}, {p.pending} pending)</Anchor>)}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </TableScroll>
        </Card>
      )}

      <Modal opened={!!createdPos} onClose={() => { setCreatedPos(null); setCreatedMails(null); }} size="lg" title={<Text fw={700}>Created {createdPos?.length || 0} Purchase Order{(createdPos?.length || 0) > 1 ? 's' : ''}</Text>}>
        {createdPos && (
          <Stack>
            <Table withTableBorder>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>PO no</Table.Th><Table.Th>Vendor</Table.Th><Table.Th ta="right">Qty</Table.Th><Table.Th ta="right">Amount</Table.Th><Table.Th>Mail status</Table.Th><Table.Th />
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {createdPos.map((po) => {
                  const ml = createdMails?.find((m) => m.poId === po.id);
                  return (
                    <Table.Tr key={po.id}>
                      <Table.Td><Anchor size="sm" ff="monospace" fw={600} onClick={() => { setCreatedPos(null); nav(`/movement/${po.id}`); }}>{po.docNo}</Anchor></Table.Td>
                      <Table.Td><Text size="sm">{vendorById.get(po.vendorId)?.name || po.vendorId}</Text></Table.Td>
                      <Table.Td ta="right" className="num">{qty(po.totalQty)}</Table.Td>
                      <Table.Td ta="right" className="num">{money(po.totalAmount)}</Table.Td>
                      <Table.Td>{ml ? <StatusBadge status={ml.status} /> : <Badge variant="light" color="gray">Not queued</Badge>}</Table.Td>
                      <Table.Td ta="right">
                        <Button size="xs" variant="subtle" leftSection={<IconFileTypePdf size={14} />} onClick={() => openProtected(`/movements/${po.id}/pdf`).catch((e) => notifyError(e))}>PDF</Button>
                      </Table.Td>
                    </Table.Tr>
                  );
                })}
              </Table.Tbody>
            </Table>
            <Group justify="space-between">
              <Group gap="xs">
                {!createdMails && canMail && (
                  <Button size="xs" variant="light" leftSection={<IconMail size={14} />} loading={busy === 'mail'} onClick={mailCreatedBatch}>Prepare mails for all POs</Button>
                )}
                {createdMails && (
                  <Button size="xs" variant="light" leftSection={<IconMail size={14} />} onClick={() => { setCreatedPos(null); nav('/outbox?type=vendorPo'); }}>Open Outbox</Button>
                )}
              </Group>
              <Group gap="xs">
                <Button size="xs" variant="default" onClick={() => { setCreatedPos(null); nav('/purchases'); }}>View Purchases</Button>
                <Button size="xs" onClick={() => setCreatedPos(null)}>Done</Button>
              </Group>
            </Group>
          </Stack>
        )}
      </Modal>
    </>
  );
}
