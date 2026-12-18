// App shell helpers: global search (Ctrl+K), the reminders bell, keyboard shortcuts and breadcrumbs.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActionIcon, Anchor, Badge, Box, Breadcrumbs, Button, Group, Indicator, Kbd, Loader, Modal, Popover, ScrollArea, Stack, Table, Text, TextInput, Tooltip, UnstyledButton } from '@mantine/core';
import { useDebouncedValue, useHotkeys } from '@mantine/hooks';
import { IconBell, IconBellOff, IconChevronRight, IconClock, IconSearch, IconX } from '@tabler/icons-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { notifyError, useCan, useMasters } from '../data';
import { PAGES, crumbs, labelOf, pageAllowed } from '../nav';
import { dateTime } from '../format';

const KIND_COLOR: Record<string, string> = { Request: 'orange', DC: 'blue', PO: 'violet', Return: 'grape', Adjustment: 'gray', Employee: 'teal', Item: 'indigo', Site: 'cyan', Page: 'dark' };

/** one search box for pages, requests, DCs, POs, employees, items and sites (results cut to the user's access) */
export function GlobalSearch({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const nav = useNavigate();
  const can = useCan();
  const [q, setQ] = useState('');
  const [dq] = useDebouncedValue(q, 220);
  const [rows, setRows] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const pages = useMemo(() => PAGES.filter((p) => pageAllowed(p, can)).map((p) => ({ kind: 'Page', id: p.path, title: labelOf(p, can), subtitle: p.hint || '', link: p.path })), [can]);
  useEffect(() => {
    if (!opened) return;
    setQ('');
    setRows([]);
    setActive(0);
    setTimeout(() => input.current?.focus(), 50);
  }, [opened]);
  useEffect(() => {
    if (dq.trim().length < 2) return setRows([]);
    let live = true;
    setBusy(true);
    api<any[]>(`/search?q=${encodeURIComponent(dq.trim())}`)
      .then((r) => live && setRows(r))
      .catch(() => live && setRows([]))
      .finally(() => live && setBusy(false));
    return () => {
      live = false;
    };
  }, [dq]);
  const s = q.trim().toLowerCase();
  const list = [...(s ? pages.filter((p) => p.title.toLowerCase().includes(s) || p.subtitle.toLowerCase().includes(s)) : pages.slice(0, 8)), ...rows];
  const go = (r: any) => {
    onClose();
    nav(r.link);
  };
  return (
    <Modal opened={opened} onClose={onClose} withCloseButton={false} size="lg" padding={0} yOffset="10vh" radius="lg" aria-label="Search">
      <TextInput
        ref={input}
        size="lg"
        variant="unstyled"
        px="md"
        leftSection={busy ? <Loader size={18} /> : <IconSearch size={20} />}
        placeholder="Search requests, DCs, POs, employees, items, sites or pages"
        value={q}
        onChange={(e) => { setQ(e.currentTarget.value); setActive(0); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(list.length - 1, a + 1)); }
          if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
          if (e.key === 'Enter' && list[active]) go(list[active]);
        }}
        style={{ borderBottom: '1px solid var(--mantine-color-default-border)' }}
        aria-label="Search everything"
      />
      <ScrollArea.Autosize mah="55vh">
        <Stack gap={0} p={6} role="listbox">
          {list.map((r, i) => (
            <UnstyledButton key={`${r.kind}:${r.id}`} onClick={() => go(r)} onMouseEnter={() => setActive(i)} className={`search-row${i === active ? ' active' : ''}`} role="option" aria-selected={i === active}>
              <Group gap="sm" wrap="nowrap">
                <Badge size="sm" variant="light" color={KIND_COLOR[r.kind] || 'gray'} w={84}>{r.kind}</Badge>
                <Box style={{ minWidth: 0, flex: 1 }}>
                  <Text size="sm" fw={600} truncate>{r.title}</Text>
                  {r.subtitle && <Text size="xs" c="dimmed" truncate>{r.subtitle}</Text>}
                </Box>
                <IconChevronRight size={14} opacity={0.4} />
              </Group>
            </UnstyledButton>
          ))}
          {!list.length && <Text c="dimmed" size="sm" ta="center" py="lg">{s.length < 2 ? 'Type at least 2 letters' : busy ? 'Searching...' : 'Nothing found'}</Text>}
        </Stack>
      </ScrollArea.Autosize>
      <Group gap="md" px="md" py={8} style={{ borderTop: '1px solid var(--mantine-color-default-border)' }}>
        <Text size="xs" c="dimmed"><Kbd size="xs">Enter</Kbd> open</Text>
        <Text size="xs" c="dimmed"><Kbd size="xs">↑</Kbd> <Kbd size="xs">↓</Kbd> move</Text>
        <Text size="xs" c="dimmed"><Kbd size="xs">Esc</Kbd> close</Text>
      </Group>
    </Modal>
  );
}

const SEV_COLOR: Record<string, string> = { high: 'red', medium: 'orange', low: 'blue' };
/** the bell: open reminders for the signed-in user, with snooze and dismiss */
export function ReminderBell() {
  const { badges, reloadBadges } = useMasters();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<any[] | null>(null);
  const load = () => api<any[]>('/reminders').then((r) => setList(r.filter((x) => x.state === 'active'))).catch(() => setList([]));
  useEffect(() => {
    if (open) load();
  }, [open]);
  const act = async (id: string, action: 'snooze' | 'dismiss') => {
    try {
      await api(`/reminders/${id}/${action}`, { method: 'POST', body: action === 'snooze' ? { hours: 24 } : {} });
      setList((l) => (l || []).filter((x) => x.id !== id));
      reloadBadges();
    } catch (e) {
      notifyError(e, 'Could not update the reminder');
    }
  };
  return (
    <Popover opened={open} onChange={setOpen} width={380} position="bottom-end" shadow="lg" radius="md">
      <Popover.Target>
        <Tooltip label="Reminders" openDelay={300}>
          <Indicator label={badges.reminders > 99 ? '99+' : badges.reminders} size={17} color="red" disabled={!badges.reminders} offset={5}>
            <ActionIcon variant="default" size="lg" onClick={() => setOpen((o) => !o)} aria-label={`Reminders (${badges.reminders || 0} open)`}>
              <IconBell size={18} />
            </ActionIcon>
          </Indicator>
        </Tooltip>
      </Popover.Target>
      <Popover.Dropdown p={0}>
        <Group justify="space-between" px="md" py="xs" style={{ borderBottom: '1px solid var(--mantine-color-default-border)' }}>
          <Text fw={700} size="sm">Reminders</Text>
          <Anchor size="xs" onClick={() => { setOpen(false); nav('/reminders'); }}>Open all</Anchor>
        </Group>
        <ScrollArea.Autosize mah={420}>
          {list === null ? <Group justify="center" p="lg"><Loader size="sm" /></Group> : !list.length ? (
            <Stack align="center" gap={4} p="lg"><IconBellOff size={26} opacity={0.4} /><Text size="sm" c="dimmed">Nothing needs you right now.</Text></Stack>
          ) : list.slice(0, 12).map((r) => (
            <Box key={r.id} px="md" py={8} className="bell-row" style={{ borderLeft: `3px solid var(--mantine-color-${SEV_COLOR[r.severity] || 'gray'}-6)` }}>
              <UnstyledButton onClick={() => { setOpen(false); nav(r.link || '/reminders'); }} style={{ display: 'block', width: '100%' }}>
                <Group gap={6} wrap="nowrap"><Badge size="xs" variant="light" color={SEV_COLOR[r.severity]}>{r.type}</Badge><Text size="xs" c="dimmed">{dateTime(r.createdAt)}</Text></Group>
                <Text size="sm" fw={600} mt={2}>{r.title}</Text>
                {r.detail && <Text size="xs" c="dimmed" lineClamp={2}>{r.detail}</Text>}
              </UnstyledButton>
              <Group gap={4} mt={4}>
                <Button size="compact-xs" variant="subtle" leftSection={<IconClock size={12} />} onClick={() => act(r.id, 'snooze')}>Snooze 1 day</Button>
                <Button size="compact-xs" variant="subtle" color="gray" leftSection={<IconX size={12} />} onClick={() => act(r.id, 'dismiss')}>Dismiss</Button>
              </Group>
            </Box>
          ))}
        </ScrollArea.Autosize>
      </Popover.Dropdown>
    </Popover>
  );
}

/** keyboard shortcuts: Ctrl/Cmd+K or / search, g d home, g r requests, g s stock, n r new request, ? this list */
export function useShortcuts(openSearch: () => void, openHelp: () => void) {
  const nav = useNavigate();
  const can = useCan();
  const seq = useRef('');
  useHotkeys([
    ['mod+K', (e) => { e.preventDefault(); openSearch(); }],
    ['/', () => openSearch()],
    ['shift+?', () => openHelp()],
  ]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      seq.current = (seq.current + e.key.toLowerCase()).slice(-2);
      const map: Record<string, [string, string[]]> = {
        gd: ['/', []], gr: ['/requests', ['requests.view']], gs: ['/stock', ['stock.view']], gc: ['/deliveries', ['deliveries.view', 'deliveries.acknowledge']],
        gm: ['/reminders', []], ge: ['/employees', ['employees.view']], go: ['/documents', ['documents.view']], nr: ['/requests/new', ['requests.create']], nd: ['/new/Delivery', ['deliveries.create']],
      };
      const hit = map[seq.current];
      if (hit && (!hit[1].length || can(...hit[1]))) {
        seq.current = '';
        nav(hit[0]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [nav, can]);
}
export function ShortcutsHelp({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const rows: [string, string][] = [
    ['Ctrl + K  or  /', 'Search everything'], ['g then d', 'Home / dashboard'], ['g then r', 'Requests'], ['g then c', 'Deliveries (DC)'], ['g then s', 'Stock'],
    ['g then e', 'Employees'], ['g then o', 'Documents'], ['g then m', 'Reminders'], ['n then r', 'New request'], ['n then d', 'New delivery challan'], ['?', 'This list'],
  ];
  return (
    <Modal opened={opened} onClose={onClose} title={<Text fw={700}>Keyboard shortcuts</Text>}>
      <Table>
        <Table.Tbody>
          {rows.map(([k, v]) => <Table.Tr key={k}><Table.Td><Kbd>{k}</Kbd></Table.Td><Table.Td>{v}</Table.Td></Table.Tr>)}
        </Table.Tbody>
      </Table>
      <Text size="xs" c="dimmed" mt="sm">Shortcuts only open pages your role can use.</Text>
    </Modal>
  );
}

export function Crumbs() {
  const { pathname } = useLocation();
  const nav = useNavigate();
  const can = useCan();
  const list = crumbs(pathname, can);
  if (list.length < 2) return null;
  return (
    <Breadcrumbs mb="sm" separator={<IconChevronRight size={12} />} className="no-print" aria-label="Breadcrumb">
      {list.map((c, i) => (c.to && i < list.length - 1 ? <Anchor key={i} size="xs" c="dimmed" onClick={() => nav(c.to!)}>{c.label}</Anchor> : <Text key={i} size="xs" c="dimmed">{c.label}</Text>))}
    </Breadcrumbs>
  );
}
