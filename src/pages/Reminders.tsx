import { useMemo, useState } from 'react';
import { Badge, Button, Group, Menu, SegmentedControl, Select, SimpleGrid, Text } from '@mantine/core';
import { IconAlertTriangle, IconBell, IconBellOff, IconBellRinging, IconChevronDown, IconClock, IconPlayerPlay, IconRestore, IconX } from '@tabler/icons-react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { notifyError, notifyOk, useApi, useMasters, useRole } from '../data';
import { dateTime } from '../format';
import { DataTable, EmptyState, KpiCard, PageHeader } from '../components/ui';

const SEV: Record<string, string> = { high: 'red', medium: 'orange', low: 'blue' };

export default function Reminders() {
  const nav = useNavigate();
  const role = useRole();
  const { reloadBadges } = useMasters();
  const [state, setState] = useState('active');
  const [type, setType] = useState<string | null>(null);
  const [sev, setSev] = useState<string | null>(null);
  const { data, loading, reload } = useApi<any[]>(`/reminders${state === 'resolved' ? '?all=1' : ''}`, [state]);
  const rows = useMemo(() => (data || []).filter((r) => r.state === state && (!type || r.type === type) && (!sev || r.severity === sev)), [data, state, type, sev]);
  const types = [...new Set((data || []).map((r) => r.type))];
  const byState = (st: string) => (data || []).filter((r) => r.state === st);
  const top3 = (l: any[]): [string, string][] => { const m = new Map<string, number>(); for (const r of l) m.set(r.type || '–', (m.get(r.type || '–') || 0) + 1); return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => [k, String(v)]); };
  const highOpen = byState('active').filter((r) => r.severity === 'high');
  const counts = Object.fromEntries(['active', 'snoozed', 'dismissed', 'resolved'].map((s) => [s, (data || []).filter((r) => r.state === s).length]));
  const act = async (id: string, action: string, body: any = {}) => {
    try {
      await api(`/reminders/${id}/${action}`, { method: 'POST', body });
      reload();
      reloadBadges();
    } catch (e) {
      notifyError(e, 'Could not update the reminder');
    }
  };
  const runNow = async () => {
    try {
      const r = await api('/reminders/run', { method: 'POST' });
      notifyOk('Reminders refreshed', `${r.open} open (${r.opened} new, ${r.closed} closed)`);
      reload();
      reloadBadges();
    } catch (e) {
      notifyError(e);
    }
  };
  return (
    <>
      <PageHeader
        title="Reminders"
        subtitle={`Follow-ups the app raises for you: approvals waiting, requests not accepted or dispatched in time, DCs not acknowledged, returns pending, ${role.canStock ? 'reorder level, POs overdue, ' : ''}budgets and employee entitlements. The 08:00 IST job also mails a daily digest.`}
        actions={role.isAdmin && <Button variant="default" leftSection={<IconPlayerPlay size={16} />} onClick={runNow}>Check now</Button>}
      />
      <SimpleGrid cols={{ base: 2, md: 4 }} mb="md">
        <KpiCard label="Open" value={counts.active || 0} hint="need an action" icon={IconBell} color="orange" loading={loading && !data} active={state === 'active' && !sev}
          info={{ what: 'Reminders for you or your role that are still open: something passed its target time.', formula: 'state = active (not snoozed, dismissed or resolved)', scope: 'Your reminders, now', topTitle: 'By type', top: top3(byState('active')) }}
          onClick={() => { setState('active'); setSev(null); }} drillHint="Click to list them" />
        <KpiCard label="High priority" value={highOpen.length} hint="open and marked high" icon={IconAlertTriangle} color={highOpen.length ? 'red' : 'teal'} loading={loading && !data} active={sev === 'high'}
          info={{ what: 'Open reminders with high priority, for example long-overdue approvals or stock out.', formula: 'state = active and priority = high', scope: 'Your reminders, now', topTitle: 'By type', top: top3(highOpen) }}
          onClick={() => { setState('active'); setSev(sev === 'high' ? null : 'high'); }} drillHint={sev === 'high' ? 'Click to show all again' : 'Click to list only these'} />
        <KpiCard label="Snoozed" value={counts.snoozed || 0} hint="come back later" icon={IconClock} color="blue" loading={loading && !data} active={state === 'snoozed'}
          info={{ what: 'Reminders you put off; they open again when the snooze ends.', formula: 'state = snoozed', scope: 'Your reminders, now', topTitle: 'By type', top: top3(byState('snoozed')) }}
          onClick={() => { setState('snoozed'); setSev(null); }} drillHint="Click to list them" />
        <KpiCard label="Dismissed" value={counts.dismissed || 0} hint="hidden until restored" icon={IconBellOff} color="gray" loading={loading && !data} active={state === 'dismissed'}
          info={{ what: 'Reminders you dismissed. They close by themselves once the cause is fixed.', formula: 'state = dismissed', scope: 'Your reminders, now', topTitle: 'By type', top: top3(byState('dismissed')) }}
          onClick={() => { setState('dismissed'); setSev(null); }} drillHint="Click to list them" />
      </SimpleGrid>
      <Group mb="md" gap="sm">
        <SegmentedControl value={state} onChange={setState} data={[
          { value: 'active', label: `Open (${counts.active || 0})` }, { value: 'snoozed', label: `Snoozed (${counts.snoozed || 0})` },
          { value: 'dismissed', label: `Dismissed (${counts.dismissed || 0})` }, { value: 'resolved', label: 'Resolved' },
        ]} />
        <Select placeholder="All types" data={types} value={type} onChange={setType} clearable w={220} />
      </Group>
      <DataTable
        data={rows}
        loading={loading}
        tableId="reminders"
        exportName="reminders"
        searchKeys={['title', 'detail', 'docNo', 'type']}
        searchPlaceholder="Search reminders"
        onRowClick={(r) => r.link && nav(r.link)}
        defaultSort={{ key: 'severity', dir: 'asc' }}
        columns={[
          { key: 'severity', label: 'Priority', sortValue: (r) => ({ high: 0, medium: 1, low: 2 } as any)[r.severity], render: (r) => <Badge color={SEV[r.severity]} variant={r.severity === 'high' ? 'filled' : 'light'} size="sm">{r.severity}</Badge> },
          { key: 'type', label: 'Type', render: (r) => <Badge variant="outline" size="sm">{r.type}</Badge> },
          { key: 'title', label: 'Reminder', render: (r) => <div><Text size="sm" fw={600}>{r.title}</Text>{r.detail && <Text size="xs" c="dimmed" lineClamp={2}>{r.detail}</Text>}</div> },
          { key: 'createdAt', label: 'Since', render: (r) => <Text size="xs">{dateTime(r.createdAt)}</Text> },
          { key: 'snoozeUntil', label: 'Snoozed until', defaultHidden: true, render: (r) => <Text size="xs">{r.snoozeUntil ? dateTime(r.snoozeUntil) : ''}</Text> },
          {
            key: '_act', label: '', sortable: false,
            render: (r) => r.state === 'resolved' ? <Text size="xs" c="dimmed">Resolved {dateTime(r.resolvedAt)}</Text> : (
              <Group gap={4} wrap="nowrap" onClick={(e) => e.stopPropagation()}>
                {r.state === 'active' ? (
                  <>
                    <Menu position="bottom-end">
                      <Menu.Target><Button size="compact-xs" variant="light" leftSection={<IconClock size={12} />} rightSection={<IconChevronDown size={10} />}>Snooze</Button></Menu.Target>
                      <Menu.Dropdown>
                        {[[4, '4 hours'], [24, '1 day'], [72, '3 days'], [168, '1 week']].map(([h, l]) => <Menu.Item key={h} onClick={() => act(r.id, 'snooze', { hours: h })}>{l}</Menu.Item>)}
                      </Menu.Dropdown>
                    </Menu>
                    <Button size="compact-xs" variant="subtle" color="gray" leftSection={<IconX size={12} />} onClick={() => act(r.id, 'dismiss')}>Dismiss</Button>
                  </>
                ) : <Button size="compact-xs" variant="subtle" leftSection={<IconRestore size={12} />} onClick={() => act(r.id, 'restore')}>Restore</Button>}
              </Group>
            ),
          },
        ]}
        empty={<EmptyState title={state === 'active' ? 'Nothing needs you right now' : 'Nothing here'} message={state === 'active' ? 'Reminders appear when something passes its target time (Settings > SLA).' : undefined} action={<IconBellRinging size={0} />} />}
      />
    </>
  );
}
