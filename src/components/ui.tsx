import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { ActionIcon, Badge, Box, Button, Card, Center, Checkbox, Group, Menu, Pagination, Skeleton, Stack, Table, Text, TextInput, ThemeIcon, Title, Tooltip, UnstyledButton } from '@mantine/core';
import { IconChevronDown, IconChevronUp, IconColumns, IconDeviceFloppy, IconFileSpreadsheet, IconInbox, IconInfoCircle, IconRestore, IconSearch, IconSelector, IconX } from '@tabler/icons-react';
import { useNavigate } from 'react-router-dom';

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <Group justify="space-between" align="flex-end" mb="lg" gap="sm">
      <Box>
        <Title order={2} fz={{ base: 22, sm: 26 }} lh={1.2}>
          {title}
        </Title>
        {subtitle && (
          <Text c="dimmed" size="sm" mt={4}>
            {subtitle}
          </Text>
        )}
      </Box>
      {actions && <Group gap="xs">{actions}</Group>}
    </Group>
  );
}

/** what a KPI card means: shown in its hover / focus tooltip */
export interface CardInfo {
  /** plain-language definition */
  what: string;
  /** how the number is worked out */
  formula?: string;
  /** period and filters the number covers */
  scope?: string;
  /** biggest contributors (label, value), the first 3 are shown */
  top?: [ReactNode, ReactNode][];
  topTitle?: string;
}

/**
 * v4.2.0: the one KPI card used on every page. Every card has a tooltip (definition, formula, period / filters, top
 * contributors) and a drill-down: `href` navigates to the related list with the filter applied, `onClick` opens a
 * breakdown. It is a keyboard-focusable link / button (Enter or Space drills down) and says "Click to see details".
 * Cards with stock figures are only rendered by the pages for roles with stock.view (the server strips the numbers
 * for other roles as well).
 */
export function StatCard({
  label, value, hint, icon: Icon, color = 'indigo', info, tooltip, href, onClick, loading, drillHint = 'Click to see details', active,
}: {
  label: string; value: ReactNode; hint?: ReactNode; icon: any; color?: string; info?: CardInfo; tooltip?: ReactNode;
  href?: string; onClick?: () => void; loading?: boolean; drillHint?: string; active?: boolean;
}) {
  const navigate = useNavigate();
  const drill = onClick || (href ? () => navigate(href) : undefined);
  const tip = (info || tooltip || drill) ? (
    <Box maw={300}>
      <Text size="xs" fw={700} mb={4}>{label}</Text>
      {info && <Text size="xs" style={{ opacity: 0.92 }}>{info.what}</Text>}
      {info?.formula && <Text size="xs" mt={6} style={{ opacity: 0.85 }}><b>Formula:</b> {info.formula}</Text>}
      {info?.scope && <Text size="xs" mt={4} style={{ opacity: 0.85 }}><b>Covers:</b> {info.scope}</Text>}
      {!!info?.top?.length && (
        <Box mt={6}>
          <TipRows title={info.topTitle || 'Top contributors'} rows={info.top.slice(0, 3)} />
        </Box>
      )}
      {tooltip && <Box mt={info ? 6 : 0}>{tooltip}</Box>}
      {drill && <Text size="xs" mt={8} fw={600} c="indigo.2">{drillHint} →</Text>}
    </Box>
  ) : null;
  const card = (
    <Card
      p="md"
      className={`kpi-card${drill ? ' kpi-click' : ''}${active ? ' kpi-active' : ''}`}
      onClick={drill}
      onKeyDown={drill ? (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); drill(); } } : undefined}
      tabIndex={drill ? 0 : -1}
      role={drill ? (href && !onClick ? 'link' : 'button') : undefined}
      aria-label={drill ? `${label}: ${typeof value === 'string' || typeof value === 'number' ? value : ''}. ${drillHint}` : undefined}
      data-stat-card={label}
      data-tooltip={tip ? '1' : '0'}
      data-drill={drill ? '1' : '0'}
      data-href={href || undefined}
      style={{ ['--kpi' as any]: `var(--mantine-color-${color}-6)`, ['--kpi-light' as any]: `var(--mantine-color-${color}-light)` }}
    >
      <div className="kpi-strip" />
      <Group justify="space-between" align="flex-start" wrap="nowrap" gap="sm">
        <Box style={{ minWidth: 0 }}>
          <Group gap={4} wrap="nowrap">
            <Text size="xs" c="dimmed" fw={600} tt="uppercase" style={{ letterSpacing: '0.04em' }} lh={1.25}>
              {label}
            </Text>
            {tip && <IconInfoCircle size={13} className="kpi-info" aria-hidden />}
          </Group>
          {loading ? <Skeleton h={26} w={90} mt={6} /> : (
            <Text fz={{ base: 20, sm: 22 }} fw={750} mt={4} className="num" lh={1.15} style={{ whiteSpace: 'nowrap' }}>
              {value}
            </Text>
          )}
          {hint && (
            <Text size="xs" c="dimmed" mt={4} lineClamp={3} component="div">
              {hint}
            </Text>
          )}
        </Box>
        <Box className="kpi-icon">
          <Icon size={22} stroke={1.8} />
        </Box>
      </Group>
    </Card>
  );
  if (!tip) return card;
  return (
    <Tooltip label={tip} multiline withArrow openDelay={200} position="bottom" transitionProps={{ duration: 120 }} events={{ hover: true, focus: true, touch: true }} zIndex={350}>
      {card}
    </Tooltip>
  );
}
/** the KPI card (kept under its v2 name, it is StatCard) */
export const KpiCard = StatCard;

/** small "i" with an explanation on hover / focus / tap */
export function InfoTip({ label, w = 300, size = 15 }: { label: ReactNode; w?: number; size?: number }) {
  return (
    <Tooltip label={label} multiline w={w} withArrow events={{ hover: true, focus: true, touch: true }} zIndex={350}>
      <ActionIcon variant="subtle" color="gray" size="sm" radius="xl" aria-label="What is this?" onClick={(e) => e.stopPropagation()}>
        <IconInfoCircle size={size} />
      </ActionIcon>
    </Tooltip>
  );
}

/** a size value: never cut off */
export function SizeChip({ size }: { size: string | number | null | undefined }) {
  return <Badge variant="default" size="sm" className="size-chip" radius="sm">{size ?? '–'}</Badge>;
}

/**
 * Wrapper for a hand-built table: scrolls both ways inside the page with the header row sticky at the top (the
 * same container DataTable uses). `maxHeight` false lets the page scroll instead (short tables).
 */
export function TableScroll({ children, minWidth, maxHeight = 'var(--dt-max-h)', className }: { children: ReactNode; minWidth?: number; maxHeight?: string | false; className?: string }) {
  return (
    <div className={`dt-scroll${className ? ` ${className}` : ''}`} style={{ maxHeight: maxHeight || undefined }} data-dt-scroll>
      <div style={{ minWidth }}>{children}</div>
    </div>
  );
}

// small table of label/value pairs for tooltips
export function TipRows({ title, rows }: { title?: string; rows: [ReactNode, ReactNode][] }) {
  return (
    <Box>
      {title && <Text size="xs" fw={700} mb={4}>{title}</Text>}
      {rows.map(([l, v], i) => (
        <Group key={i} justify="space-between" gap="md" wrap="nowrap">
          <Text size="xs" style={{ opacity: 0.85 }} truncate>{l}</Text>
          <Text size="xs" fw={600} className="num" style={{ flexShrink: 0 }}>{v}</Text>
        </Group>
      ))}
    </Box>
  );
}

// one colour per status, used by every chip in the app (design system: neutral = gray, waiting = yellow/orange,
// moving = blue, done = teal, problem = red)
const STATUS_COLORS: Record<string, string> = {
  OK: 'teal', Low: 'orange', Out: 'red',
  Pending: 'yellow', Dispatched: 'blue', Delivered: 'teal', Cancelled: 'gray', Acknowledged: 'green',
  Draft: 'gray', Ordered: 'violet', Partial: 'cyan', Received: 'teal', Posted: 'indigo', Fulfilled: 'teal',
  Reusable: 'teal', Damaged: 'red',
  Over: 'red', Near: 'orange', Within: 'teal', 'Within Budget': 'teal', 'Out of Budget': 'red', 'No baseline': 'gray',
  'Pending OM Approval': 'orange', Approved: 'blue', Rejected: 'red', NotRequired: 'gray',
  Queued: 'blue', Sending: 'blue', Sent: 'teal', Failed: 'red', Discarded: 'gray',
  // request life cycle stages
  'Awaiting approval': 'orange', Raised: 'yellow', Accepted: 'cyan', 'DC created': 'indigo', 'Partly issued': 'cyan', Closed: 'green',
  // employees
  Joining: 'violet', Active: 'teal', Exited: 'gray',
};
const STATUS_LABELS: Record<string, string> = { OK: 'In stock', Low: 'Low stock', Out: 'Out of stock', Over: 'Over budget', Near: 'Near limit', Within: 'Within budget', NotRequired: 'Not required', 'Pending OM Approval': 'Awaiting approval' };

export const REQUEST_LABELS: Record<string, string> = { Pending: 'Pending (with store)' };
/** full meaning of each status, shown on hover (v4.2.0) */
export const STATUS_HELP: Record<string, string> = {
  OK: 'In stock: available is above the reorder level.',
  Low: 'Low stock: available plus on order is at or below the reorder level. Reorder soon.',
  Out: 'Out of stock: nothing available to issue.',
  Pending: 'Pending: created, waiting for the next step.',
  Dispatched: 'Dispatched: left the stores, on the way to the site.',
  Delivered: 'Delivered at site, waiting for or past the site acknowledgement.',
  Acknowledged: 'Acknowledged: the site confirmed receipt.',
  Cancelled: 'Cancelled: no stock effect.',
  Draft: 'Draft purchase order, not yet sent to the vendor.',
  Ordered: 'Ordered: sent to the vendor, nothing received yet.',
  Partial: 'Partly received or partly issued: some quantity still pending.',
  Received: 'Fully received.',
  Posted: 'Posted: the stock change is booked.',
  Fulfilled: 'Fulfilled: everything requested has been issued.',
  Reusable: 'Returned in reusable condition: back into stock.',
  Damaged: 'Returned damaged: logged, not added to stock.',
  Over: 'Over budget: actual spend is above 100% of the budget.',
  Near: 'Near the limit: 85% or more of the budget used.',
  Within: 'Within budget: below 85% of the budget.',
  'Within Budget': 'Within budget: stock value is at or below the inventory budget cap.',
  'Out of Budget': 'Out of budget: stock value is above the inventory budget cap.',
  'No baseline': 'No budget or issue history to compare with.',
  'Pending OM Approval': 'Awaiting approval by the OP manager / approver.',
  Approved: 'Approved, waiting for the stores to accept.',
  Rejected: 'Rejected by the approver.',
  NotRequired: 'No approval needed for this request.',
  Queued: 'Mail queued, waiting to be sent.', Sending: 'Mail being sent.', Sent: 'Mail sent.', Failed: 'Mail failed: open it to retry.', Discarded: 'Mail discarded.',
  'Awaiting approval': 'Waiting for the approver (approval SLA).',
  Raised: 'Raised, waiting for the stores to accept (acceptance SLA).',
  Accepted: 'Accepted by the stores, DC to be made and dispatched (dispatch SLA).',
  'DC created': 'Delivery challan made, not yet dispatched.',
  'Partly issued': 'Some lines issued, the rest still to issue.',
  Closed: 'Closed: delivered and acknowledged.',
  Joining: 'New joiner: joining date ahead.', Active: 'Active employee.', Exited: 'Left the company.',
};
export function StatusBadge({ status, size = 'sm', label }: { status: string; size?: string; label?: string }) {
  const help = STATUS_HELP[status];
  const badge = (
    <Badge color={STATUS_COLORS[status] || 'gray'} variant="light" size={size as any} className="status-chip">
      {label || STATUS_LABELS[status] || status}
    </Badge>
  );
  return help ? <Tooltip label={help} withArrow openDelay={300} multiline maw={280} zIndex={350}>{badge}</Tooltip> : badge;
}

/** SLA chip: on time / due soon / overdue, with the due time in the tooltip */
export function SlaBadge({ sla, waitingOn, size = 'xs' }: { sla?: { state: string; dueAt: string; overdueHours: number } | null; waitingOn?: string; size?: string }) {
  if (!sla) return null;
  const hoursLeft = Math.round((new Date(sla.dueAt).getTime() - Date.now()) / 3600e3);
  const span = (h: number) => (h >= 48 ? `${Math.round(h / 24)}d` : h >= 24 ? '1d' : `${Math.max(h, 0)}h`);
  const label = sla.state === 'breach' ? `${span(sla.overdueHours || -hoursLeft)} overdue` : `${span(hoursLeft)} left`;
  const color = sla.state === 'breach' ? 'red' : sla.state === 'soon' ? 'orange' : 'green';
  const due = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Calcutta', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(sla.dueAt));
  const meaning = sla.state === 'breach' ? 'Overdue: past the SLA target for this stage.' : sla.state === 'soon' ? 'Due soon: in the last quarter of the target time.' : 'On time: within the target time.';
  return (
    <Tooltip label={<Box maw={260}><Text size="xs" fw={700}>{meaning}</Text><Text size="xs">Target for this stage: {due}{waitingOn ? `, waiting on ${waitingOn}` : ''}.</Text><Text size="xs" mt={4} style={{ opacity: 0.8 }}>SLA = the target time a request may stay in each stage (Settings &gt; SLA targets).</Text></Box>} withArrow multiline zIndex={350}>
      <Badge color={color} variant={sla.state === 'breach' ? 'filled' : 'light'} size={size as any} className="status-chip" leftSection={<span className="sla-dot" />}>{label}</Badge>
    </Tooltip>
  );
}

export const TYPE_COLORS: Record<string, string> = { Delivery: 'blue', Return: 'grape', Purchase: 'teal', Adjustment: 'gray' };
const TYPE_HELP: Record<string, string> = { Delivery: 'Delivery challan (DC): stock out to a site', Return: 'Return from a site', Purchase: 'Purchase order / goods receipt: stock in', Adjustment: 'Stock adjustment or physical count' };
export function TypeBadge({ type }: { type: string }) {
  return (
    <Tooltip label={TYPE_HELP[type] || type} withArrow openDelay={300} zIndex={350}>
      <Badge color={TYPE_COLORS[type]} variant="dot" size="sm" className="status-chip">
        {type}
      </Badge>
    </Tooltip>
  );
}

/** stock register line type (v4.2.0): short label, full meaning on hover, never cut off */
export const KIND_META: Record<string, { color: string; label: string; help: string }> = {
  Opening: { color: 'indigo', label: 'Opening', help: 'Opening stock (go-live balance)' },
  Adjustment: { color: 'gray', label: 'Adjust', help: 'Adjustment or physical stock count difference' },
  Receipt: { color: 'teal', label: 'Receipt', help: 'Goods receipt (GRN) against a purchase order: stock in (+)' },
  Issue: { color: 'blue', label: 'Issue', help: 'Issue on a delivery challan (DC): stock out (−)' },
  Return: { color: 'grape', label: 'Return', help: 'Reusable return from a site: stock in (+)' },
  'Return (damaged)': { color: 'red', label: 'Damaged', help: 'Damaged return: logged only, not added to stock' },
};
export function KindBadge({ kind }: { kind: string }) {
  const m = KIND_META[kind] || { color: 'gray', label: kind, help: kind };
  return (
    <Tooltip label={m.help} withArrow openDelay={250} zIndex={350}>
      <Badge size="sm" variant="light" color={m.color} className="status-chip">{m.label}</Badge>
    </Tooltip>
  );
}

export function EmptyState({ title, message, action }: { title: string; message?: string; action?: ReactNode }) {
  return (
    <Center py={48}>
      <Stack align="center" gap={6} maw={360}>
        <ThemeIcon size={52} radius="xl" variant="light" color="gray">
          <IconInbox size={26} />
        </ThemeIcon>
        <Text fw={600} mt={6}>
          {title}
        </Text>
        {message && (
          <Text size="sm" c="dimmed" ta="center">
            {message}
          </Text>
        )}
        {action && <Box mt="sm">{action}</Box>}
      </Stack>
    </Center>
  );
}

export interface Column<T> {
  key: string;
  label: string;
  render?: (row: T) => ReactNode;
  sortValue?: (row: T) => any;
  /** value written to Excel (default: sortValue, then the raw field) */
  exportValue?: (row: T) => any;
  align?: 'left' | 'right' | 'center';
  width?: number | string;
  sortable?: boolean;
  hideOnMobile?: boolean;
  /** hidden until switched on in the column chooser */
  defaultHidden?: boolean;
  /** header tooltip */
  title?: string;
}

const qtyFmt = new Intl.NumberFormat('en-IN');
const readJson = (k: string, d: any) => {
  try {
    return JSON.parse(localStorage.getItem(k) || '') ?? d;
  } catch {
    return d;
  }
};
const writeJson = (k: string, v: any) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* ignore */
  }
};

/**
 * The table used everywhere: search, sort, paging, sticky header, column chooser, saved views and Excel export
 * of exactly what is filtered (all pages). tableId keeps the user's columns and views in this browser.
 */
export function DataTable<T extends Record<string, any>>({
  data, columns, searchKeys, onRowClick, pageSize = 25, loading, empty, toolbar, defaultSort, searchPlaceholder = 'Search', rowKey = 'id', footer, bare, minWidth = 600, rowTitle, tableId, exportName, rowStyle,
  maxHeight, groupBy, groupHeader, compact, totalRow, selected, onSelectedChange, selectedOnly,
}: {
  /** v4.3.0: row checkboxes (keys = row[rowKey]); the header box selects every filtered row */
  selected?: Set<string>;
  onSelectedChange?: (next: Set<string>) => void;
  /** v4.3.0: show only the selected rows */
  selectedOnly?: boolean;
  /** v4.2.0: a sticky total row under the table, per column key, over all filtered rows */
  totalRow?: (rows: T[]) => Partial<Record<string, ReactNode>>;
  /** max height of the scrolling body (header stays sticky); false = no limit. Default: the viewport below the top bar */
  maxHeight?: string | false;
  /** v4.2.0: collapsible groups (rows sorted by the group key first) */
  groupBy?: (r: T) => string;
  groupHeader?: (key: string, rows: T[], collapsed: boolean) => ReactNode;
  compact?: boolean;
  bare?: boolean;
  minWidth?: number;
  rowTitle?: (r: T) => string;
  data: T[] | null;
  columns: Column<T>[];
  searchKeys?: (keyof T | ((r: T) => string))[];
  onRowClick?: (r: T) => void;
  pageSize?: number;
  loading?: boolean;
  empty?: ReactNode;
  toolbar?: ReactNode;
  defaultSort?: { key: string; dir: 'asc' | 'desc' };
  searchPlaceholder?: string;
  rowKey?: string;
  footer?: ReactNode;
  /** keeps column choice and saved views (localStorage) */
  tableId?: string;
  /** shows "Excel" and names the file */
  exportName?: string;
  rowStyle?: (r: T) => any;
}) {
  const id = tableId || (exportName ? `t.${exportName}` : '');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState(defaultSort || null);
  const [page, setPage] = useState(1);
  const [hidden, setHidden] = useState<string[]>(() => (id ? readJson(`uinv.cols.${id}`, null) : null) ?? columns.filter((c) => c.defaultHidden).map((c) => c.key));
  const [views, setViews] = useState<{ name: string; q: string; sort: any; hidden: string[] }[]>(() => (id ? readJson(`uinv.views.${id}`, []) : []));
  // back to page 1 when the data set changes size (new filter), not on every refresh
  const len = data?.length ?? 0;
  useEffect(() => {
    setPage(1);
  }, [len]);
  useEffect(() => {
    if (id) writeJson(`uinv.cols.${id}`, hidden);
  }, [hidden, id]);

  const shown = columns.filter((c) => !hidden.includes(c.key));
  const selectable = !!(selected && onSelectedChange);
  const rows = useMemo(() => {
    let r = data || [];
    if (selectedOnly && selected) r = r.filter((row) => selected.has(String(row[rowKey])));
    if (q && searchKeys) {
      const s = q.toLowerCase();
      r = r.filter((row) => searchKeys.some((k) => String(typeof k === 'function' ? k(row) : row[k] ?? '').toLowerCase().includes(s)));
    }
    if (sort) {
      const col = columns.find((c) => c.key === sort.key);
      const val = (row: T) => (col?.sortValue ? col.sortValue(row) : row[sort.key]);
      r = [...r].sort((a, b) => {
        const x = val(a), y = val(b);
        const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x ?? '').localeCompare(String(y ?? ''), undefined, { numeric: true });
        return sort.dir === 'asc' ? c : -c;
      });
    }
    if (groupBy) {
      // keep groups together, in the order their first row appears in the sort
      const order = new Map<string, number>();
      r.forEach((row) => { const k = groupBy(row); if (!order.has(k)) order.set(k, order.size); });
      r = r.map((row, i) => [row, i] as const).sort((a, b) => order.get(groupBy(a[0]))! - order.get(groupBy(b[0]))! || a[1] - b[1]).map(([row]) => row);
    }
    return r;
  }, [data, q, sort, columns, searchKeys, groupBy, selectedOnly, selected, rowKey]);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const groupRows = useMemo(() => {
    if (!groupBy) return null;
    const m = new Map<string, T[]>();
    for (const row of rows) { const k = groupBy(row); if (!m.has(k)) m.set(k, []); m.get(k)!.push(row); }
    return m;
  }, [rows, groupBy]);

  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const current = Math.min(page, pages);
  const visible = rows.slice((current - 1) * pageSize, current * pageSize);

  const toggleSort = (key: string) =>
    setSort((s) => (!s || s.key !== key ? { key, dir: 'asc' } : s.dir === 'asc' ? { key, dir: 'desc' } : null));

  const exportNow = async () => {
    const { downloadXlsx } = await import('../xlsx');
    const cols = shown.filter((c) => !c.key.startsWith('_') && c.label);
    const value = (c: Column<T>, r: T) => {
      const v = c.exportValue ? c.exportValue(r) : c.sortValue ? c.sortValue(r) : r[c.key];
      return v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : v;
    };
    downloadXlsx(`${exportName || 'export'}-${new Date().toISOString().slice(0, 10)}`, exportName || 'Data', cols.map((c) => c.label), rows.map((r) => cols.map((c) => value(c, r))));
  };
  const saveView = () => {
    const name = window.prompt('Name this view (search, sort and columns are saved in this browser):', q ? `Search: ${q}` : 'My view');
    if (!name) return;
    const next = [...views.filter((v) => v.name !== name), { name, q, sort, hidden }];
    setViews(next);
    writeJson(`uinv.views.${id}`, next);
  };
  const applyView = (v: (typeof views)[number]) => {
    setQ(v.q);
    setSort(v.sort);
    setHidden(v.hidden);
    setPage(1);
  };
  const dropView = (name: string) => {
    const next = views.filter((v) => v.name !== name);
    setViews(next);
    writeJson(`uinv.views.${id}`, next);
  };

  const Wrap: any = bare ? Box : Card;
  const tools = (
    <>
      {toolbar}
      {id && (
        <Menu shadow="md" width={240} position="bottom-end" closeOnItemClick={false}>
          <Menu.Target>
            <Tooltip label="Columns and saved views"><ActionIcon variant="default" size="lg" aria-label="Columns and views"><IconColumns size={16} /></ActionIcon></Tooltip>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Label>Columns</Menu.Label>
            {columns.filter((c) => c.label && !c.key.startsWith('_')).map((c) => (
              <Menu.Item key={c.key} leftSection={<Checkbox size="xs" readOnly checked={!hidden.includes(c.key)} tabIndex={-1} />} onClick={() => setHidden((h) => (h.includes(c.key) ? h.filter((x) => x !== c.key) : [...h, c.key]))}>{c.label}</Menu.Item>
            ))}
            <Menu.Divider />
            <Menu.Label>Saved views</Menu.Label>
            {views.map((v) => (
              <Menu.Item key={v.name} onClick={() => applyView(v)} rightSection={<ActionIcon size="xs" variant="subtle" color="gray" onClick={(e) => { e.stopPropagation(); dropView(v.name); }} aria-label={`Delete view ${v.name}`}><IconX size={12} /></ActionIcon>}>{v.name}</Menu.Item>
            ))}
            <Menu.Item leftSection={<IconDeviceFloppy size={14} />} onClick={saveView}>Save current view</Menu.Item>
            <Menu.Item leftSection={<IconRestore size={14} />} onClick={() => { setHidden(columns.filter((c) => c.defaultHidden).map((c) => c.key)); setSort(defaultSort || null); setQ(''); }}>Reset</Menu.Item>
          </Menu.Dropdown>
        </Menu>
      )}
      {exportName && (
        <Tooltip label={`Export ${rows.length} rows to Excel`}>
          <Button variant="default" leftSection={<IconFileSpreadsheet size={16} />} onClick={exportNow} disabled={!rows.length}>Excel</Button>
        </Tooltip>
      )}
    </>
  );
  return (
    <Wrap p={0} style={bare ? { border: '1px solid var(--mantine-color-default-border)', borderRadius: 'var(--mantine-radius-md)', overflow: 'hidden' } : undefined}>
      {(searchKeys || toolbar || id || exportName) && (
        <Group p="md" gap="sm" justify="space-between" style={{ borderBottom: '1px solid var(--mantine-color-default-border)' }}>
          {searchKeys ? (
            <TextInput
              placeholder={searchPlaceholder}
              leftSection={<IconSearch size={16} />}
              value={q}
              onChange={(e) => {
                setQ(e.currentTarget.value);
                setPage(1);
              }}
              rightSection={q ? <ActionIcon size="sm" variant="subtle" color="gray" onClick={() => setQ('')} aria-label="Clear search"><IconX size={14} /></ActionIcon> : null}
              w={{ base: '100%', sm: 300 }}
              aria-label={searchPlaceholder}
            />
          ) : (
            <span />
          )}
          <Group gap="xs">{tools}</Group>
        </Group>
      )}
      <div className="dt-scroll" style={{ maxHeight: maxHeight === false ? undefined : maxHeight || (bare ? 'min(var(--dt-max-h), 60vh)' : 'var(--dt-max-h)') }} data-dt-scroll>
        <Table highlightOnHover={!!onRowClick} stickyHeader stickyHeaderOffset={0} miw={minWidth} verticalSpacing={compact ? 4 : undefined} className="dt-table">
          <Table.Thead>
            <Table.Tr>
              {selectable && (() => {
                const keys = rows.map((r) => String(r[rowKey]));
                const n = keys.filter((k) => selected!.has(k)).length;
                return (
                  <Table.Th style={{ width: 36 }}>
                    <Checkbox size="xs" aria-label={n === keys.length ? 'Clear the selection' : `Select all ${keys.length} rows`} checked={n > 0 && n === keys.length} indeterminate={n > 0 && n < keys.length}
                      onChange={() => { const next = new Set(selected); if (n === keys.length) keys.forEach((k) => next.delete(k)); else keys.forEach((k) => next.add(k)); onSelectedChange!(next); }} />
                  </Table.Th>
                );
              })()}
              {shown.map((c) => (
                <Table.Th key={c.key} style={{ textAlign: c.align || 'left', width: c.width, minWidth: c.width, whiteSpace: 'nowrap' }} aria-sort={sort?.key === c.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                  {c.sortable === false ? (
                    <Text size="xs" fw={600} c="dimmed" tt="uppercase">
                      {c.label}
                    </Text>
                  ) : (
                    <Tooltip label={c.title} disabled={!c.title} withArrow>
                      <UnstyledButton onClick={() => toggleSort(c.key)} aria-label={`Sort by ${c.label}`}>
                        <Group gap={4} wrap="nowrap" justify={c.align === 'right' ? 'flex-end' : 'flex-start'}>
                          <Text size="xs" fw={600} c="dimmed" tt="uppercase">
                            {c.label}
                          </Text>
                          {sort?.key === c.key ? (
                            sort.dir === 'asc' ? <IconChevronUp size={13} /> : <IconChevronDown size={13} />
                          ) : (
                            <IconSelector size={13} opacity={0.35} />
                          )}
                        </Group>
                      </UnstyledButton>
                    </Tooltip>
                  )}
                </Table.Th>
              ))}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {loading && !data
              ? Array.from({ length: 6 }).map((_, i) => (
                  <Table.Tr key={i}>
                    {selectable && <Table.Td />}
                    {shown.map((c) => (
                      <Table.Td key={c.key}>
                        <Skeleton h={14} />
                      </Table.Td>
                    ))}
                  </Table.Tr>
                ))
              : visible.flatMap((row, i) => {
                  const out: ReactNode[] = [];
                  const gk = groupBy ? groupBy(row) : '';
                  if (groupBy && (i === 0 || groupBy(visible[i - 1]) !== gk)) {
                    const isC = collapsed.has(gk);
                    out.push(
                      <Table.Tr key={`g:${gk}`} className="dt-group-row" onClick={() => setCollapsed((s) => { const n = new Set(s); if (n.has(gk)) n.delete(gk); else n.add(gk); return n; })} tabIndex={0}
                        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setCollapsed((s) => { const n = new Set(s); if (n.has(gk)) n.delete(gk); else n.add(gk); return n; }); } }} aria-expanded={!isC}>
                        <Table.Td colSpan={shown.length + (selectable ? 1 : 0)}>
                          <Group gap={8} wrap="nowrap">
                            {isC ? <IconChevronDown size={14} style={{ transform: 'rotate(-90deg)' }} /> : <IconChevronDown size={14} />}
                            {groupHeader ? groupHeader(gk, groupRows?.get(gk) || [], isC) : <Text size="sm" fw={700}>{gk}</Text>}
                          </Group>
                        </Table.Td>
                      </Table.Tr>,
                    );
                  }
                  if (groupBy && collapsed.has(gk)) return out;
                  out.push(
                    <Table.Tr
                      key={row[rowKey] ?? i}
                      className={onRowClick ? 'row-click' : undefined}
                      onClick={onRowClick ? () => onRowClick(row) : undefined}
                      onKeyDown={onRowClick ? (e) => { if (e.key === 'Enter') onRowClick(row); } : undefined}
                      tabIndex={onRowClick ? 0 : undefined}
                      title={rowTitle ? rowTitle(row) : onRowClick ? 'Click to open' : undefined}
                      style={rowStyle?.(row)}
                      data-selected={selectable && selected!.has(String(row[rowKey])) ? '1' : undefined}
                    >
                      {selectable && (
                        <Table.Td style={{ width: 36 }} onClick={(e) => e.stopPropagation()}>
                          <Checkbox size="xs" aria-label={`Select ${rowTitle ? rowTitle(row) : String(row[rowKey])}`} checked={selected!.has(String(row[rowKey]))}
                            onChange={() => { const k = String(row[rowKey]); const next = new Set(selected); if (next.has(k)) next.delete(k); else next.add(k); onSelectedChange!(next); }} />
                        </Table.Td>
                      )}
                      {shown.map((c) => (
                        <Table.Td key={c.key} style={{ textAlign: c.align || 'left', width: c.width, minWidth: c.width }} className={c.align === 'right' ? 'num' : undefined}>
                          {c.render ? c.render(row) : row[c.key]}
                        </Table.Td>
                      ))}
                    </Table.Tr>,
                  );
                  return out;
                })}
          </Table.Tbody>
          {totalRow && rows.length > 0 && (() => {
            const t = totalRow(rows);
            return (
              <Table.Tfoot className="dt-total">
                <Table.Tr>
                  {selectable && <Table.Td />}
                  {shown.map((c, i) => (
                    <Table.Td key={c.key} style={{ textAlign: c.align || 'left' }} className={c.align === 'right' ? 'num' : undefined}>
                      {t[c.key] ?? (i === 0 ? <Text size="sm" fw={700}>Total ({qtyFmt.format(rows.length)})</Text> : null)}
                    </Table.Td>
                  ))}
                </Table.Tr>
              </Table.Tfoot>
            );
          })()}
          {footer}
        </Table>
      </div>
      {!loading && rows.length === 0 && (empty || <EmptyState title={q ? 'No matches' : 'Nothing here yet'} message={q ? 'Try a different search.' : undefined} />)}
      {rows.length > pageSize && (
        <Group justify="space-between" p="md" style={{ borderTop: '1px solid var(--mantine-color-default-border)' }}>
          <Text size="sm" c="dimmed">
            {(current - 1) * pageSize + 1} to {Math.min(current * pageSize, rows.length)} of {rows.length}
          </Text>
          <Pagination size="sm" total={pages} value={current} onChange={setPage} />
        </Group>
      )}
      {rows.length > 0 && rows.length <= pageSize && (
        <Text size="xs" c="dimmed" px="md" py="xs" style={{ borderTop: '1px solid var(--mantine-color-default-border)' }}>
          {rows.length} {rows.length === 1 ? 'record' : 'records'}
        </Text>
      )}
    </Wrap>
  );
}

/** label / value list for detail cards */
export function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <Stack gap={10}>
      {rows.map(([l, v]) => (
        <Group key={l} justify="space-between" align="flex-start" wrap="nowrap" gap="md">
          <Text size="sm" c="dimmed" style={{ flexShrink: 0 }}>{l}</Text>
          <Text size="sm" fw={500} ta="right" component="div">{v === '' || v === null || v === undefined ? '–' : v}</Text>
        </Group>
      ))}
    </Stack>
  );
}
