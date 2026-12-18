import { useEffect, useState } from 'react';
import { Badge, Button, Card, Group, SegmentedControl, SimpleGrid, Skeleton, Stack, Text, TextInput } from '@mantine/core';
import { IconAlertTriangle, IconCheck, IconCircleCheck, IconCircleX, IconExternalLink, IconHourglass, IconX } from '@tabler/icons-react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { notifyError, notifyOk, useApi, useMasters, usePersistedParams } from '../data';
import { date, dateTime, itemName, money, qty } from '../format';
import type { UniformRequest } from '../types';
import { EmptyState, KpiCard, PageHeader, StatusBadge } from '../components/ui';
import { ConfirmText } from '../components/Confirm';

const DRAFTS = 'uinv.approval.remarks';
const loadDrafts = (): Record<string, string> => {
  try {
    return JSON.parse(sessionStorage.getItem(DRAFTS) || '{}');
  } catch {
    return {};
  }
};

export default function Approvals() {
  const nav = useNavigate();
  const [params, setParams] = usePersistedParams('approvals');
  const state = params.get('state') || 'Pending';
  const { data, loading, reload } = useApi<UniformRequest[]>(`/approvals?state=${state}`);
  const { itemById, reloadBadges } = useMasters();
  // v4.2.0 KPI cards: counts over every approval in your scope; a click switches the list
  const allA = useApi<UniformRequest[]>('/approvals?state=all', [data]);
  // remarks typed per request survive filter changes and page reloads in this session
  const [drafts, setDrafts] = useState<Record<string, string>>(loadDrafts);
  useEffect(() => sessionStorage.setItem(DRAFTS, JSON.stringify(drafts)), [drafts]);
  const [dialog, setDialog] = useState<{ kind: 'approve' | 'reject'; r: UniformRequest } | null>(null);
  const [q, setQ] = useState('');

  const act = async (text: string) => {
    if (!dialog) return;
    const { kind, r } = dialog;
    try {
      await api(`/requests/${r.id}/${kind}`, { method: 'POST', body: kind === 'approve' ? { remark: text } : { reason: text } });
      notifyOk(kind === 'approve' ? `${r.docNo} approved` : `${r.docNo} rejected`, kind === 'approve' ? 'The stores and the requester are informed.' : 'The requester is informed.');
      setDrafts((d) => {
        const n = { ...d };
        delete n[r.id];
        return n;
      });
      setDialog(null);
      reload();
      reloadBadges();
    } catch (e) {
      notifyError(e, 'Could not update the request');
    }
  };

  const every = (allA.data || []).filter((r: any) => !r.cancelled);
  const byState = (st: string) => every.filter((r: any) => r.approval?.state === st);
  const pend = byState('Pending');
  const late = pend.filter((r: any) => r.sla?.state === 'breach');
  const top3 = (l: any[]): [string, string][] => { const m = new Map<string, number>(); for (const r of l) m.set(r.siteName || '–', (m.get(r.siteName || '–') || 0) + 1); return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => [k, String(v)]); };
  const goState = (v: string) => setParams(new URLSearchParams({ state: v }), { replace: true });
  const kl = allA.loading && !allA.data;
  const scopeA = 'All requests that need approval in your scope, cancelled ones not counted';

  const list = (data || []).filter((r) => !q || [r.docNo, r.siteName, r.requesterName, r.customerName].some((v) => String(v || '').toLowerCase().includes(q.toLowerCase())));

  return (
    <>
      <PageHeader title="Approvals" subtitle="Uniform requests that need OP manager approval before the stores can issue them." />
      <SimpleGrid cols={{ base: 2, md: 4 }} mb="md">
        <KpiCard label="Waiting for you" value={pend.length} hint="pending approval" icon={IconHourglass} color="orange" loading={kl} active={state === 'Pending'}
          info={{ what: 'Requests waiting for an approval decision.', formula: 'approval state = Pending', scope: scopeA, topTitle: 'Top sites', top: top3(pend) }}
          onClick={() => goState('Pending')} drillHint="Click to list them" />
        <KpiCard label="Past the SLA" value={late.length} hint="waiting longer than the approval target" icon={IconAlertTriangle} color={late.length ? 'red' : 'teal'} loading={kl}
          info={{ what: 'Pending approvals older than the approval target in Settings > SLA targets.', formula: 'now > raised + approval target hours', scope: scopeA, topTitle: 'Top sites', top: top3(late) }}
          onClick={() => goState('Pending')} drillHint="Click to list the pending ones (oldest first)" />
        <KpiCard label="Approved" value={byState('Approved').length} hint="all time" icon={IconCircleCheck} color="teal" loading={kl} active={state === 'Approved'}
          info={{ what: 'Requests you or another approver approved.', formula: 'approval state = Approved', scope: scopeA, topTitle: 'Top sites', top: top3(byState('Approved')) }}
          onClick={() => goState('Approved')} drillHint="Click to list them" />
        <KpiCard label="Rejected" value={byState('Rejected').length} hint="all time" icon={IconCircleX} color="red" loading={kl} active={state === 'Rejected'}
          info={{ what: 'Requests rejected at approval, with the reason given.', formula: 'approval state = Rejected', scope: scopeA, topTitle: 'Top sites', top: top3(byState('Rejected')) }}
          onClick={() => goState('Rejected')} drillHint="Click to list them" />
      </SimpleGrid>      <Group mb="md" gap="sm">
        <SegmentedControl value={state} onChange={(v) => setParams(new URLSearchParams({ state: v }), { replace: true })} data={['Pending', 'Approved', 'Rejected', { value: 'all', label: 'All' }]} />
        <TextInput placeholder="Search request, site, requester" value={q} onChange={(e) => setQ(e.currentTarget.value)} w={{ base: '100%', xs: 280 }} />
      </Group>
      {loading && !data ? (
        <Skeleton h={220} radius="lg" />
      ) : !list.length ? (
        <Card><EmptyState title={state === 'Pending' ? 'Nothing waiting for approval' : 'No requests here'} message={state === 'Pending' ? 'New requests from your sites will appear here.' : undefined} /></Card>
      ) : (
        <SimpleGrid cols={{ base: 1, lg: 2 }}>
          {list.map((r) => (
            <Card key={r.id} p="lg">
              <Group justify="space-between" align="flex-start" mb="xs" wrap="nowrap">
                <div style={{ minWidth: 0 }}>
                  <Group gap="xs">
                    <Text fw={700} ff="monospace">{r.docNo}</Text>
                    <StatusBadge status={r.status} />
                  </Group>
                  <Text size="sm" fw={500} truncate>{r.siteName}</Text>
                  <Text size="xs" c="dimmed" truncate>{[r.customerName, r.contractName].filter(Boolean).join(' . ')}</Text>
                </div>
                <Button size="xs" variant="subtle" style={{ flexShrink: 0 }} rightSection={<IconExternalLink size={14} />} onClick={() => nav(`/requests/${r.id}`)}>Open</Button>
              </Group>
              <Text size="xs" c="dimmed" mb="sm">
                {date(r.date)} . {[r.requesterName, r.requesterRole].filter(Boolean).join(', ') || 'Requester not given'} . OP manager {r.opManager || 'not set'}
              </Text>
              <Stack gap={2} mb="sm">
                {r.lines.slice(0, 6).map((l) => (
                  <Group key={l.itemId} justify="space-between" gap="xs" wrap="nowrap">
                    <Text size="sm" truncate>{itemName(itemById.get(l.itemId))} <Badge size="xs" variant="default">{itemById.get(l.itemId)?.size}</Badge></Text>
                    <Text size="sm" fw={600} className="num">{l.qty}</Text>
                  </Group>
                ))}
                {r.lines.length > 6 && <Text size="xs" c="dimmed">and {r.lines.length - 6} more lines</Text>}
              </Stack>
              <Group justify="space-between" mb="sm">
                <Text size="sm" c="dimmed">{qty(r.requestedQty)} pcs</Text>
                <Text size="sm" fw={600}>{money(r.amount)}</Text>
              </Group>
              {r.remarks && <Text size="sm" mb="sm" style={{ whiteSpace: 'pre-wrap' }}>Remarks: {r.remarks}</Text>}
              {r.approval?.state === 'Pending' ? (
                <>
                  <TextInput size="xs" placeholder="Remark for approval (optional)" value={drafts[r.id] || ''} onChange={(e) => { const v = e.currentTarget.value; setDrafts((d) => ({ ...d, [r.id]: v })); }} mb="sm" />
                  <Group justify="flex-end" gap="xs">
                    <Button size="sm" variant="light" color="red" leftSection={<IconX size={16} />} onClick={() => setDialog({ kind: 'reject', r })}>Reject</Button>
                    <Button size="sm" color="teal" leftSection={<IconCheck size={16} />} onClick={() => setDialog({ kind: 'approve', r })}>Approve</Button>
                  </Group>
                </>
              ) : (
                <Text size="xs" c="dimmed">
                  {r.approval?.state} by {r.approval?.by} on {dateTime(r.approval?.at)}{r.approval?.remark ? `. Remark: ${r.approval.remark}` : ''}{r.approval?.reason ? `. Reason: ${r.approval.reason}` : ''}
                </Text>
              )}
            </Card>
          ))}
        </SimpleGrid>
      )}
      <ConfirmText
        opened={!!dialog}
        title={dialog?.kind === 'approve' ? `Approve ${dialog?.r.docNo}?` : `Reject ${dialog?.r.docNo}?`}
        message={dialog?.kind === 'approve' ? 'The stores get the request and the requester is told it is approved.' : 'The requester is told it is rejected, with your reason. This cannot be undone; a new request will be needed.'}
        label={dialog?.kind === 'approve' ? 'Remark (optional)' : 'Reason for rejecting'}
        requireText={dialog?.kind === 'reject'}
        initial={dialog ? drafts[dialog.r.id] || '' : ''}
        confirmLabel={dialog?.kind === 'approve' ? 'Approve' : 'Reject'}
        color={dialog?.kind === 'approve' ? 'teal' : 'red'}
        onCancel={() => setDialog(null)}
        onConfirm={act}
      />
    </>
  );
}
