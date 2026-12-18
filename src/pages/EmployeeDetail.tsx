import { useState } from 'react';
import { ActionIcon, Avatar, Badge, Box, Button, Card, Grid, Group, Progress, SimpleGrid, Table, Text, Title, Tooltip } from '@mantine/core';
import { IconArrowLeft, IconClipboardList, IconEdit } from '@tabler/icons-react';
import { useNavigate, useParams } from 'react-router-dom';
import { useApi, useMasters, useRole } from '../data';
import { date, money, qty } from '../format';
import { DataTable, EmptyState, StatusBadge, TypeBadge } from '../components/ui';
import { UploadButton } from '../components/Lifecycle';
import { EmployeeForm, SIZE_FIELDS } from './Employees';

export default function EmployeeDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const role = useRole();
  const { employeeById, siteById, reload } = useMasters();
  const e = employeeById.get(id!);
  const { data, loading } = useApi<any[]>(`/employees/${id}/history`);
  const { data: ent } = useApi<any[]>(`/employees/${id}/entitlement`);
  const [edit, setEdit] = useState<any>(null);
  if (!e) return <Text>Employee not found.</Text>;

  const issued = (data || []).filter((r) => r.type === 'Delivery');
  const returned = (data || []).filter((r) => r.type === 'Return');
  const last = issued[0]?.date;

  return (
    <>
      <Group mb="lg" gap="sm" justify="space-between">
        <Group gap="sm">
          <ActionIcon variant="default" size="lg" onClick={() => nav(-1)} aria-label="Back"><IconArrowLeft size={18} /></ActionIcon>
          <Avatar size={48} radius="xl" color="indigo">{e.name.split(' ').map((s) => s[0]).join('').slice(0, 2)}</Avatar>
          <Box>
            <Title order={2} fz={{ base: 20, sm: 24 }}>{e.name}</Title>
            <Group gap={6}>
              {e.employeeId && <Badge variant="light">{e.employeeId}</Badge>}
              <StatusBadge status={(e as any).status || (e.active === false ? 'Exited' : 'Active')} size="sm" />
              <Text size="sm" c="dimmed">{[e.designation, siteById.get(e.siteId)?.name].filter(Boolean).join(' . ')}</Text>
              {(e as any).joiningDate && <Text size="sm" c="dimmed">Joining {date((e as any).joiningDate)}</Text>}
            </Group>
          </Box>
        </Group>
        <Group gap="xs">
          {role.canRaiseRequest && <Button leftSection={<IconClipboardList size={16} />} onClick={() => nav(`/requests/new?kind=${encodeURIComponent((e as any).status === 'Joining' ? 'New joiner' : 'Replacement')}&employee=${e.id}`)}>{(e as any).status === 'Joining' ? 'New-joiner request' : 'Request uniforms'}</Button>}
          {role.canEditEmployees && <Button variant="default" leftSection={<IconEdit size={16} />} onClick={() => setEdit({ ...e })}>Edit</Button>}
          {role.canUpload && <UploadButton refKind="employee" refId={e.id} label="Attach document" defaultLabel="Joining document" size="sm" />}
        </Group>
      </Group>
      <SimpleGrid cols={{ base: 2, sm: 4 }} mb="lg">
        {[
          ['Pieces issued', qty(issued.reduce((a, r) => a + r.qty, 0))],
          role.amounts ? ['Value issued', money(issued.reduce((a, r) => a + (r.amount || 0), 0))] : ['Documents', qty(new Set(issued.map((r) => r.docNo)).size)],
          ['Pieces returned', qty(returned.reduce((a, r) => a + r.qty, 0))],
          ['Last issue', last ? date(last) : '–'],
        ].map(([l, v]) => (
          <Card key={l} p="md">
            <Text size="xs" c="dimmed" fw={600} tt="uppercase">{l}</Text>
            <Text fz={20} fw={700} className="num">{v}</Text>
          </Card>
        ))}
      </SimpleGrid>
      <Grid gutter="lg" mb="lg">
        <Grid.Col span={{ base: 12, md: 7 }}>
          <Card p={0} h="100%">
            <Title order={5} p="md" pb="xs">Entitlement</Title>
            {ent?.length ? (
              <Table.ScrollContainer minWidth={480}>
                <Table verticalSpacing={6}>
                  <Table.Thead><Table.Tr><Table.Th>Category</Table.Th><Table.Th>Entitled</Table.Th><Table.Th>Issued in cycle</Table.Th><Table.Th>Last issue</Table.Th><Table.Th>Next due</Table.Th></Table.Tr></Table.Thead>
                  <Table.Tbody>
                    {ent.map((x) => (
                      <Table.Tr key={x.category}>
                        <Table.Td><Text size="sm" fw={500}>{x.category}</Text></Table.Td>
                        <Table.Td><Text size="sm">{x.entitled} / {x.months} mo</Text></Table.Td>
                        <Table.Td><Tooltip label={`${x.issuedInCycle} of ${x.entitled} in the last ${x.months} months`}><Progress value={Math.min(100, (x.issuedInCycle / x.entitled) * 100)} w={90} color={x.issuedInCycle >= x.entitled ? 'teal' : 'cyan'} /></Tooltip></Table.Td>
                        <Table.Td><Text size="sm">{x.lastIssue ? date(x.lastIssue) : 'Never'}</Text></Table.Td>
                        <Table.Td><Badge size="sm" variant="light" color={x.state === 'overdue' ? 'red' : x.state === 'soon' ? 'orange' : 'teal'}>{x.state === 'overdue' ? `Due ${date(x.dueOn)}` : x.state === 'soon' ? `Soon ${date(x.dueOn)}` : date(x.dueOn)}</Badge></Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              </Table.ScrollContainer>
            ) : <Text size="sm" c="dimmed" p="md">No entitlement rules yet (Settings &gt; Entitlements).</Text>}
          </Card>
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 5 }}>
          <Card p="md" h="100%">
            <Title order={5} mb="sm">Sizes</Title>
            <SimpleGrid cols={3} spacing="xs">
              {SIZE_FIELDS.map(([k, l]) => (
                <div key={k}><Text size="xs" c="dimmed">{l}</Text><Text fw={600}>{(e as any).sizes?.[k] || '–'}</Text></div>
              ))}
            </SimpleGrid>
            <Text size="xs" c="dimmed" mt="md">{[e.gender, e.phone].filter(Boolean).join(' . ')}</Text>
          </Card>
        </Grid.Col>
      </Grid>
      <DataTable
        data={data}
        loading={loading}
        rowKey="_k"
        tableId="employee-history"
        exportName={`issues-${e.employeeId || e.name}`}
        onRowClick={(r) => nav(`/movement/${r.movementId}`)}
        columns={[
          { key: 'date', label: 'Date', render: (r) => date(r.date) },
          { key: 'docNo', label: 'Doc no', render: (r) => <Text size="sm" ff="monospace">{r.docNo}</Text> },
          { key: 'type', label: 'Type', render: (r) => <TypeBadge type={r.type} /> },
          { key: 'item', label: 'Item', render: (r) => <Text size="sm" fw={500}>{r.item}</Text> },
          { key: 'size', label: 'Size' },
          { key: 'qty', label: 'Qty', align: 'right' },
          ...(role.amounts ? [{ key: 'amount', label: 'Value', align: 'right' as const, render: (r: any) => money(r.amount) }] : []),
          { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} size="xs" /> },
          { key: 'site', label: 'Site' },
        ]}
        empty={<EmptyState title="Nothing issued yet" message="When this employee is on a delivery line, it shows up here." />}
      />
      <EmployeeForm value={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />
    </>
  );
}
