// Life cycle and document trail: the steps of a record (who / when), every document and mail about it, and the
// record's history. Used on the request and document (DC, return, PO) pages.
import { useEffect, useRef, useState } from 'react';
import { ActionIcon, Badge, Box, Button, Card, FileButton, Group, Loader, Modal, Select, Stack, Stepper, Table, Tabs, Text, TextInput, ThemeIcon, Timeline, Title, Tooltip } from '@mantine/core';
import { IconCheck, IconDownload, IconEye, IconFileTypePdf, IconMail, IconPaperclip, IconPhoto, IconPrinter, IconTrash, IconUpload, IconX, IconCircleDashed, IconHistory } from '@tabler/icons-react';
import { api, blobUrl, download, fileToBase64, openProtected } from '../api';
import { notifyError, notifyOk, useApi, useRole } from '../data';
import { date, dateTime } from '../format';
import { SlaBadge, StatusBadge } from './ui';

export interface Step { key: string; label: string; done: boolean; at: string | null; by: string; detail: string; partial?: boolean; failed?: boolean }

/** horizontal steps with who and when; the first open step is highlighted */
export function LifecycleSteps({ steps, stage, sla, waitingOn }: { steps: Step[]; stage?: string; sla?: any; waitingOn?: string }) {
  const active = steps.findIndex((s) => !s.done);
  const failed = steps.some((s) => s.failed && s.done) || stage === 'Rejected' || stage === 'Cancelled';
  return (
    <Card p="md" mb="lg">
      <Group justify="space-between" mb="sm" gap="xs">
        <Group gap="xs">
          <Text fw={700} size="sm">Life cycle</Text>
          {stage && <StatusBadge status={stage} />}
          <SlaBadge sla={sla} waitingOn={waitingOn} />
        </Group>
        {waitingOn && <Text size="xs" c="dimmed">Waiting on: {waitingOn}</Text>}
      </Group>
      <Stepper active={active < 0 ? steps.length : active} size="xs" color={failed ? 'red' : 'teal'} allowNextStepsSelect={false} styles={{ stepDescription: { maxWidth: 150 } }} wrap>
        {steps.map((s) => (
          <Stepper.Step
            key={s.key}
            label={s.label}
            color={s.failed ? 'red' : undefined}
            completedIcon={s.failed ? <IconX size={14} /> : <IconCheck size={14} />}
            icon={s.partial ? <IconCircleDashed size={16} /> : undefined}
            description={<span>{s.at ? (s.at.length <= 10 ? date(s.at) : dateTime(s.at)) : s.partial ? 'In part' : ''}{s.by ? <><br />{s.by}</> : null}{s.detail ? <><br /><Text span size="xs" c="dimmed">{s.detail}</Text></> : null}</span>}
          />
        ))}
      </Stepper>
    </Card>
  );
}

const TYPE_ICON: Record<string, any> = { attachment: IconPaperclip, mail: IconMail, generated: IconFileTypePdf };
const LABELS = ['Signed DC', 'Delivery photo', 'Vendor invoice', 'Return note (signed)', 'Joining document', 'Other'];

/** upload a PDF or photo to a record (stored through the storage driver) */
export function UploadButton({ refKind, refId, onDone, label = 'Attach file', defaultLabel = 'Attachment', size = 'xs' }: { refKind: string; refId: string; onDone?: (doc: any) => void; label?: string; defaultLabel?: string; size?: any }) {
  const [file, setFile] = useState<File | null>(null);
  const [what, setWhat] = useState(defaultLabel);
  const [busy, setBusy] = useState(false);
  const reset = useRef<() => void>(null);
  const send = async () => {
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) return notifyError({ message: 'The file is larger than 8 MB.' });
    setBusy(true);
    try {
      const d = await api('/documents', { method: 'POST', body: { refKind, refId, name: file.name, mime: file.type, label: what, data: await fileToBase64(file) } });
      notifyOk(`${what} attached`, file.name);
      setFile(null);
      reset.current?.();
      onDone?.(d);
    } catch (e) {
      notifyError(e, 'Could not upload');
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <FileButton onChange={setFile} accept="application/pdf,image/png,image/jpeg,image/webp" resetRef={reset} capture={undefined}>
        {(props) => <Button {...props} size={size} variant="light" leftSection={<IconUpload size={14} />}>{label}</Button>}
      </FileButton>
      <Modal opened={!!file} onClose={() => setFile(null)} title={<Text fw={700}>Attach {file?.name}</Text>}>
        <Stack>
          <Select label="What is it?" data={LABELS} value={what} onChange={(v) => setWhat(v || 'Other')} allowDeselect={false} />
          <Text size="xs" c="dimmed">{file ? `${Math.round(file.size / 1024)} KB, ${file.type || 'unknown type'}` : ''}. PDF, PNG, JPG or WebP up to 8 MB.</Text>
          <Group justify="flex-end"><Button variant="default" onClick={() => setFile(null)}>Cancel</Button><Button onClick={send} loading={busy}>Upload</Button></Group>
        </Stack>
      </Modal>
    </>
  );
}

/** preview an attachment (image inline, PDF in a frame) */
function Preview({ doc, onClose }: { doc: any; onClose: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!doc) return;
    let made = '';
    blobUrl(doc.file).then((u) => { made = u; setUrl(u); }).catch((e) => setErr(e.message));
    return () => { if (made) URL.revokeObjectURL(made); };
  }, [doc]);
  return (
    <Modal opened={!!doc} onClose={() => { setUrl(null); setErr(''); onClose(); }} size="xl" title={<Text fw={700}>{doc?.name}</Text>}>
      {err ? <Text c="red">{err}</Text> : !url ? <Loader /> : doc?.mime?.startsWith('image/') ? <img src={url} alt={doc.name} style={{ maxWidth: '100%' }} /> : <iframe title={doc?.name} src={url} style={{ width: '100%', height: '70vh', border: 0 }} />}
    </Modal>
  );
}

/** the documents and history of one record, filtered to what the user may see */
export function DocumentTrail({ kind, id, reloadKey = 0 }: { kind: 'request' | 'movement'; id: string; reloadKey?: number }) {
  const { data, loading, reload } = useApi<any>(`/trail/${kind}/${id}`, [reloadKey]);
  const role = useRole();
  const [preview, setPreview] = useState<any>(null);
  const [q, setQ] = useState('');
  const docs = (data?.documents || []).filter((d: any) => !q || `${d.name} ${d.type} ${d.by}`.toLowerCase().includes(q.toLowerCase()));
  const removeDoc = async (d: any) => {
    if (!window.confirm(`Remove ${d.name}? It stays in the audit log.`)) return;
    try {
      await api(`/documents/${d.id}`, { method: 'DELETE' });
      reload();
    } catch (e) {
      notifyError(e);
    }
  };
  return (
    <Card p={0} mt="lg">
      <Tabs defaultValue="docs" keepMounted={false}>
        <Group justify="space-between" px="md" pt="sm" wrap="wrap" gap="xs">
          <Tabs.List>
            <Tabs.Tab value="docs" leftSection={<IconPaperclip size={14} />}>Document trail {data ? `(${data.documents.length})` : ''}</Tabs.Tab>
            <Tabs.Tab value="events" leftSection={<IconHistory size={14} />}>History {data ? `(${data.events.length})` : ''}</Tabs.Tab>
            {!!data?.audit?.length && <Tabs.Tab value="audit">Audit ({data.audit.length})</Tabs.Tab>}
          </Tabs.List>
          {role.canUpload && <UploadButton refKind={kind} refId={id} onDone={() => reload()} defaultLabel={kind === 'movement' ? 'Signed DC' : 'Attachment'} />}
        </Group>
        <Tabs.Panel value="docs">
          {loading && !data ? <Group p="lg"><Loader size="sm" /></Group> : (
            <>
              {(data?.documents?.length || 0) > 6 && <TextInput m="sm" size="xs" placeholder="Filter documents" value={q} onChange={(e) => setQ(e.currentTarget.value)} />}
              <Table.ScrollContainer minWidth={520}>
                <Table verticalSpacing={6} highlightOnHover>
                  <Table.Tbody>
                    {docs.map((d: any) => {
                      const Icon = TYPE_ICON[d.kind] || IconFileTypePdf;
                      return (
                        <Table.Tr key={d.key}>
                          <Table.Td w={36}><ThemeIcon size="md" variant="light" color={d.kind === 'attachment' ? 'grape' : d.kind === 'mail' ? 'blue' : 'indigo'}>{d.mime?.startsWith('image/') ? <IconPhoto size={15} /> : <Icon size={15} />}</ThemeIcon></Table.Td>
                          <Table.Td>
                            <Text size="sm" fw={500}>{d.name}</Text>
                            <Text size="xs" c="dimmed">{d.type}{d.by ? ` . ${d.by}` : ''}{d.at ? ` . ${dateTime(d.at)}` : ''}</Text>
                          </Table.Td>
                          <Table.Td>{d.status && <StatusBadge status={d.status} size="xs" />}</Table.Td>
                          <Table.Td>
                            <Group gap={4} justify="flex-end" wrap="nowrap">
                              {d.pdf && <Tooltip label="Open / print"><ActionIcon variant="subtle" onClick={() => openProtected(d.pdf.split('?')[0], Object.fromEntries(new URLSearchParams(d.pdf.split('?')[1] || ''))).catch((e) => notifyError(e, 'Could not open'))} aria-label="Open PDF"><IconPrinter size={16} /></ActionIcon></Tooltip>}
                              {d.pdf && <Tooltip label="Download"><ActionIcon variant="subtle" onClick={() => download(d.pdf.split('?')[0], { ...Object.fromEntries(new URLSearchParams(d.pdf.split('?')[1] || '')), download: '1' }).catch((e) => notifyError(e, 'Could not download'))} aria-label="Download PDF"><IconDownload size={16} /></ActionIcon></Tooltip>}
                              {d.file && <Tooltip label="Preview"><ActionIcon variant="subtle" onClick={() => setPreview(d)} aria-label="Preview"><IconEye size={16} /></ActionIcon></Tooltip>}
                              {d.file && <Tooltip label="Download"><ActionIcon variant="subtle" onClick={() => download(d.file, { download: '1' }).catch((e) => notifyError(e))} aria-label="Download"><IconDownload size={16} /></ActionIcon></Tooltip>}
                              {d.file && role.canUpload && <Tooltip label="Remove"><ActionIcon variant="subtle" color="red" onClick={() => removeDoc(d)} aria-label="Remove attachment"><IconTrash size={16} /></ActionIcon></Tooltip>}
                              {d.mailId && role.can('mails.manage', 'mails.view') && <Badge size="xs" variant="outline">{d.to?.length || 0} recipient{d.to?.length === 1 ? '' : 's'}</Badge>}
                            </Group>
                          </Table.Td>
                        </Table.Tr>
                      );
                    })}
                  </Table.Tbody>
                </Table>
              </Table.ScrollContainer>
              {!docs.length && <Text size="sm" c="dimmed" ta="center" py="md">No documents yet.</Text>}
            </>
          )}
        </Tabs.Panel>
        <Tabs.Panel value="events" p="md">
          {!data?.events?.length ? <Text size="sm" c="dimmed">No history yet.</Text> : (
            <Timeline bulletSize={18} lineWidth={2} active={data.events.length}>
              {data.events.map((e: any, i: number) => (
                <Timeline.Item key={i} title={<Text size="sm" fw={600}>{e.what}{e.docNo ? <Text span size="xs" c="dimmed"> . {e.docNo}</Text> : null}</Text>}>
                  {e.detail && <Text size="xs">{e.detail}</Text>}
                  <Text size="xs" c="dimmed">{e.by} . {dateTime(e.at)}</Text>
                </Timeline.Item>
              ))}
            </Timeline>
          )}
        </Tabs.Panel>
        <Tabs.Panel value="audit" p="md">
          <Stack gap={4}>
            {(data?.audit || []).map((a: any, i: number) => <Text key={i} size="xs"><b>{dateTime(a.at)}</b> {a.user}: {a.action} {a.entityId} {a.detail}</Text>)}
          </Stack>
        </Tabs.Panel>
      </Tabs>
      <Preview doc={preview} onClose={() => setPreview(null)} />
      <Box />
    </Card>
  );
}

export function SectionTitle({ children }: { children: React.ReactNode }) {
  return <Title order={5} mb="sm">{children}</Title>;
}
