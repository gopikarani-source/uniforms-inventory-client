import { useMemo } from 'react';
import { ActionIcon, Badge, Group, SegmentedControl, Select, Text, Tooltip } from '@mantine/core';
import { DatePickerInput } from '@mantine/dates';
import { IconDownload, IconExternalLink, IconFileTypePdf, IconMail, IconPaperclip, IconPrinter } from '@tabler/icons-react';
import { useNavigate } from 'react-router-dom';
import dayjs from 'dayjs';
import { download, openProtected } from '../api';
import { notifyError, useApi, usePersistedParams } from '../data';
import { date, dateTime } from '../format';
import { DataTable, PageHeader, StatusBadge } from '../components/ui';

const KIND_ICON: Record<string, any> = { generated: IconFileTypePdf, attachment: IconPaperclip, mail: IconMail };
const split = (p: string) => [p.split('?')[0], Object.fromEntries(new URLSearchParams(p.split('?')[1] || ''))] as const;

/** every document the user may see: request slips, DCs (with / without value), return notes, POs, GRNs, attachments, mails */
export default function Documents() {
  const nav = useNavigate();
  const [params, setParams] = usePersistedParams('documents');
  const kind = params.get('kind') || '';
  const type = params.get('type') || '';
  const from = params.get('from') || dayjs().subtract(3, 'month').format('YYYY-MM-DD');
  const to = params.get('to') || '';
  const qs = new URLSearchParams({ ...(kind && { kind }), ...(type && { type }), from, ...(to && { to }) });
  const { data, loading } = useApi<any[]>(`/documents?${qs}`);
  const set = (k: string, v: string | null) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    setParams(p, { replace: true });
  };
  const types = useMemo(() => ['Request', 'Delivery challan', 'Return note', 'Purchase order', 'Goods receipt', 'Mail', 'Signed DC', 'Delivery photo', 'Vendor invoice', 'Attachment'], []);
  return (
    <>
      <PageHeader title="Documents" subtitle="Every paper the app makes or holds, in one place: request slips, delivery challans (transport copy with value and site copy without), return notes, purchase orders, goods receipts, mails and uploaded files such as signed DCs. Only your own sites' documents are listed." />
      <Group mb="md" gap="sm" wrap="wrap">
        <SegmentedControl value={kind} onChange={(v) => set('kind', v)} data={[{ value: '', label: 'All' }, { value: 'generated', label: 'Generated' }, { value: 'attachment', label: 'Uploaded' }, { value: 'mail', label: 'Mails' }]} />
        <Select placeholder="All document types" data={types} value={type || null} onChange={(v) => set('type', v)} clearable w={200} />
        <DatePickerInput type="range" placeholder="Date range" valueFormat="DD MMM YYYY" value={[from ? new Date(from) : null, to ? new Date(to) : null]} onChange={([a, b]) => { set('from', a ? dayjs(a).format('YYYY-MM-DD') : null); set('to', b ? dayjs(b).format('YYYY-MM-DD') : null); }} clearable w={260} />
      </Group>
      <DataTable
        data={data}
        loading={loading}
        tableId="documents"
        exportName="documents"
        rowKey="key"
        searchKeys={['name', 'docNo', 'by', 'type']}
        searchPlaceholder="Search document, number, person"
        defaultSort={{ key: 'at', dir: 'desc' }}
        onRowClick={(d) => d.link && nav(d.link)}
        columns={[
          { key: 'kind', label: '', sortable: false, width: 36, render: (d) => { const I = KIND_ICON[d.kind] || IconFileTypePdf; return <I size={18} opacity={0.6} />; } },
          { key: 'type', label: 'Type', render: (d) => <Badge variant="light" size="sm" color={d.kind === 'attachment' ? 'grape' : d.kind === 'mail' ? 'blue' : 'indigo'}>{d.type}</Badge> },
          { key: 'name', label: 'Document', render: (d) => <Text size="sm" fw={500}>{d.name}</Text> },
          { key: 'docNo', label: 'Number', render: (d) => <Text size="sm" ff="monospace">{d.docNo}</Text> },
          { key: 'date', label: 'Date', render: (d) => date(d.date) },
          { key: 'by', label: 'By' },
          { key: 'at', label: 'When', defaultHidden: true, render: (d) => <Text size="xs">{dateTime(d.at)}</Text> },
          { key: 'status', label: 'Status', render: (d) => (d.status ? <StatusBadge status={d.status} size="xs" /> : null) },
          {
            key: '_open', label: '', sortable: false,
            render: (d) => (
              <Group gap={2} wrap="nowrap" onClick={(e) => e.stopPropagation()}>
                {d.pdf && <Tooltip label="Open / print"><ActionIcon variant="subtle" onClick={() => openProtected(...split(d.pdf)).catch((e) => notifyError(e))} aria-label="Open PDF"><IconPrinter size={16} /></ActionIcon></Tooltip>}
                {d.pdf && <Tooltip label="Download"><ActionIcon variant="subtle" onClick={() => { const [p, q] = split(d.pdf); download(p, { ...q, download: '1' }).catch((e) => notifyError(e)); }} aria-label="Download PDF"><IconDownload size={16} /></ActionIcon></Tooltip>}
                {d.file && <Tooltip label="Open"><ActionIcon variant="subtle" onClick={() => openProtected(d.file).catch((e) => notifyError(e))} aria-label="Open file"><IconExternalLink size={16} /></ActionIcon></Tooltip>}
                {d.file && <Tooltip label="Download"><ActionIcon variant="subtle" onClick={() => download(d.file, { download: '1' }).catch((e) => notifyError(e))} aria-label="Download file"><IconDownload size={16} /></ActionIcon></Tooltip>}
              </Group>
            ),
          },
        ]}
      />
    </>
  );
}
