import { useState } from 'react';
import { Badge, Group, Select, Text } from '@mantine/core';
import { DatePickerInput } from '@mantine/dates';
import dayjs from 'dayjs';
import { useApi } from '../data';
import { dateTime } from '../format';
import { DataTable, PageHeader } from '../components/ui';

const ACTION_COLOR: Record<string, string> = { create: 'teal', update: 'blue', delete: 'red', deactivate: 'orange', approve: 'green', reject: 'red', status: 'violet', acknowledge: 'green', upload: 'grape', import: 'cyan', reset: 'red' };

/** who changed what and when: every master change (with before -> after), document, approval, import and setting */
export default function AuditLog() {
  const [entity, setEntity] = useState<string | null>(null);
  const [range, setRange] = useState<[Date | null, Date | null]>([dayjs().subtract(30, 'day').toDate(), null]);
  const qs = new URLSearchParams({ limit: '2000', ...(entity && { entity }), ...(range[0] && { from: dayjs(range[0]).format('YYYY-MM-DD') }), ...(range[1] && { to: dayjs(range[1]).format('YYYY-MM-DD') }) });
  const { data, loading } = useApi<any[]>(`/audit?${qs}`);
  return (
    <>
      <PageHeader title="Audit log" subtitle="Every change, with who made it and when. Master changes show the old and new value." />
      <Group mb="md" gap="sm">
        <Select placeholder="Everything" data={['items', 'sites', 'vendors', 'employees', 'customers', 'opManagers', 'user', 'roles', 'movement', 'request', 'settings', 'system', 'import']} value={entity} onChange={setEntity} clearable w={200} />
        <DatePickerInput type="range" valueFormat="DD MMM YYYY" value={range} onChange={setRange as any} clearable w={260} />
      </Group>
      <DataTable
        data={data}
        loading={loading}
        tableId="audit"
        exportName="audit-log"
        rowKey="at"
        pageSize={50}
        searchKeys={['user', 'action', 'entity', 'entityId', 'detail']}
        searchPlaceholder="Search user, record, detail"
        defaultSort={{ key: 'at', dir: 'desc' }}
        columns={[
          { key: 'at', label: 'When', render: (a) => <Text size="xs">{dateTime(a.at)}</Text> },
          { key: 'user', label: 'Who' },
          { key: 'action', label: 'Action', render: (a) => <Badge size="sm" variant="light" color={ACTION_COLOR[a.action] || 'gray'}>{a.action}</Badge> },
          { key: 'entity', label: 'Record' },
          { key: 'entityId', label: 'Id / number', render: (a) => <Text size="sm" ff="monospace" truncate maw={160}>{a.entityId}</Text> },
          { key: 'detail', label: 'Detail', render: (a) => <Text size="sm" lineClamp={2} maw={520}>{a.detail}</Text> },
        ]}
      />
    </>
  );
}
