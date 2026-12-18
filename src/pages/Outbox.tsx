import { useEffect, useState } from 'react';
import { Alert, Anchor, Badge, Button, Drawer, Group, Select, Stack, TagsInput, Text, TextInput, Textarea } from '@mantine/core';
import { modals } from '@mantine/modals';
import { IconBrandWindows, IconCopy, IconDeviceFloppy, IconFileTypePdf, IconMailCheck, IconSend, IconTrash } from '@tabler/icons-react';
import { useNavigate } from 'react-router-dom';
import { api, openProtected } from '../api';
import { notifyError, notifyOk, useApi, useMasters, usePersistedParams, useRole } from '../data';
import { dateTime } from '../format';
import type { Mail } from '../types';
import { DataTable, EmptyState, PageHeader, StatusBadge } from '../components/ui';

const TYPES = [
  { value: 'omApproval', label: 'Approval request to OP manager' },
  { value: 'storeRequest', label: 'Request to stores' },
  { value: 'dispatch', label: 'Dispatch notice with DC' },
  { value: 'vendorPo', label: 'Purchase order to vendor' },
  { value: 'approvalResult', label: 'Approval result to requester' },
  { value: 'rolDigest', label: 'Items reached reorder level' },
];
const refLink = (m: Pick<Mail, 'ref'>) => (m.ref?.kind === 'request' ? `/requests/${m.ref.id}` : m.ref?.kind === 'movement' ? `/movement/${m.ref.id}` : m.ref?.kind === 'reorder' ? '/reorder' : null);

export default function Outbox({ mode }: { mode: 'outbox' | 'log' }) {
  const nav = useNavigate();
  const [params, setParams] = usePersistedParams(mode === 'outbox' ? 'outbox' : 'maillog');
  const role = useRole();
  const status = mode === 'outbox' ? 'outbox' : params.get('status') || '';
  const type = params.get('type') || '';
  const qs = new URLSearchParams();
  if (status) qs.set('status', status);
  if (type) qs.set('type', type);
  const { data, loading, reload } = useApi<Mail[]>(`/mails?${qs}`);
  const openId = params.get('mail');
  const setParam = (k: string, v: string | null) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    setParams(p, { replace: true });
  };

  return (
    <>
      <PageHeader
        title={mode === 'outbox' ? 'Outbox' : role.can('mails.manage') ? 'Email log' : 'My mails'}
        subtitle={mode === 'outbox' ? 'Mails the app prepared. Check and edit them, then send, open in Outlook, or copy. Mail types set to auto-send go out by themselves when the server can send mail.' : 'Every mail the app prepared, with its status, time and recipients.'}
      />
      <Group mb="md" gap="sm">
        <Select placeholder="All mail types" data={TYPES} value={type || null} onChange={(v) => setParam('type', v)} clearable w={{ base: '100%', xs: 280 }} />
        {mode === 'log' && <Select placeholder="All statuses" data={['Draft', 'Queued', 'Sent', 'Failed', 'Discarded']} value={params.get('status')} onChange={(v) => setParam('status', v)} clearable w={160} />}
      </Group>
      <DataTable<Mail>
        data={data}
        loading={loading}
        searchKeys={['subject', (m) => m.to.join(' '), (m) => m.ref?.docNo || '']}
        searchPlaceholder="Search subject, recipient, document"
        onRowClick={(m) => setParam('mail', m.id)}
        defaultSort={{ key: 'createdAt', dir: 'desc' }}
        columns={[
          { key: 'createdAt', label: 'Created', render: (m) => <Text size="sm">{dateTime(m.createdAt)}</Text> },
          { key: 'label', label: 'Type', render: (m) => <Text size="sm">{m.label}</Text> },
          { key: 'subject', label: 'Subject', render: (m) => <div><Text size="sm" fw={500} truncate maw={320}>{m.subject}</Text>{m.warning && <Text size="xs" c="orange" truncate maw={320}>{m.warning}</Text>}</div> },
          { key: 'to', label: 'To', sortValue: (m) => m.to.join(','), render: (m) => <Text size="sm" truncate maw={220}>{m.to.join(', ') || <Text span c="red" size="sm">no recipient</Text>}</Text> },
          {
            key: 'ref', label: 'Document', sortValue: (m) => m.ref?.docNo || '',
            render: (m) => (refLink(m) ? <Anchor size="sm" ff="monospace" onClick={(e) => { e.stopPropagation(); nav(refLink(m)!); }}>{m.ref?.docNo}</Anchor> : ''),
          },
          { key: 'sentAt', label: 'Sent', render: (m) => <Text size="sm" c="dimmed">{m.sentAt ? `${dateTime(m.sentAt)}${m.method ? ` . ${m.method}` : ''}` : ''}</Text> },
          { key: 'status', label: 'Status', render: (m) => <StatusBadge status={m.status} /> },
        ]}
        empty={<EmptyState title={mode === 'outbox' ? 'The outbox is empty' : 'No mails yet'} message={mode === 'outbox' ? 'Approval, stores, dispatch and PO mails appear here when they are created.' : undefined} />}
      />
      <MailDrawer id={openId} onClose={() => setParam('mail', null)} onChanged={reload} />
    </>
  );
}

function MailDrawer({ id, onClose, onChanged }: { id: string | null; onClose: () => void; onChanged: () => void }) {
  const { data: m, setData, loading } = useApi<Mail>(id ? `/mails/${id}` : null);
  const { reloadBadges } = useMasters();
  const nav = useNavigate();
  const [edit, setEdit] = useState<Partial<Mail>>({});
  const [busy, setBusy] = useState('');
  useEffect(() => setEdit({}), [id]);
  if (!id) return null;
  const v = { ...(m || {}), ...edit } as Mail;
  // only mails.manage may edit, send or discard; others read their own mails
  const editable = m && (m as any).canManage !== false && ['Draft', 'Failed'].includes(m.status);
  const dirty = Object.keys(edit).length > 0;

  const run = async (key: string, fn: () => Promise<any>, ok?: string) => {
    setBusy(key);
    try {
      if (dirty && editable) {
        setData(await api<Mail>(`/mails/${id}`, { method: 'PUT', body: edit }));
        setEdit({});
      }
      const r = await fn();
      if (r) setData(r);
      if (ok) notifyOk(ok);
      onChanged();
      reloadBadges();
    } catch (e) {
      notifyError(e, 'Mail action failed');
    } finally {
      setBusy('');
    }
  };
  const mailto = () => {
    const q = new URLSearchParams();
    if (v.cc?.length) q.set('cc', v.cc.join(','));
    q.set('subject', v.subject);
    q.set('body', v.body || '');
    window.location.href = `mailto:${v.to.join(',')}?${q.toString().replace(/\+/g, '%20')}`;
    if (v.attachments?.length) notifyOk('Opened in Outlook', 'Attach the PDF yourself: use the PDF link in this panel. Then come back and click Mark as sent.');
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`To: ${v.to.join(', ')}\n${v.cc?.length ? `Cc: ${v.cc.join(', ')}\n` : ''}Subject: ${v.subject}\n\n${v.body}`);
      notifyOk('Mail copied', 'Paste it into a new mail, then click Mark as sent.');
    } catch {
      notifyError({ message: 'Copy failed. Select the text and copy it.' });
    }
  };
  const confirm = (title: string, text: string, label: string, fn: () => void, color = 'indigo') =>
    modals.openConfirmModal({ title, children: <Text size="sm">{text}</Text>, labels: { confirm: label, cancel: 'Back' }, confirmProps: { color }, onConfirm: fn });

  return (
    <Drawer opened={!!id} onClose={onClose} position="right" size="xl" title={<Text fw={700}>{m?.label || 'Mail'}</Text>}>
      {loading && !m ? null : m ? (
        <Stack>
          <Group gap="xs">
            <StatusBadge status={m.status} />
            <Badge variant="light" color="gray">{m.mode === 'auto' ? 'Auto-send' : 'Draft first'}</Badge>
            {m.ref && <Anchor size="sm" ff="monospace" onClick={() => { const l = refLink(m); if (l) nav(l); }}>{m.ref.docNo}</Anchor>}
          </Group>
          {m.warning && <Alert color="orange" variant="light">{m.warning}</Alert>}
          {m.error && m.status === 'Failed' && <Alert color="red" variant="light" title="Last send failed">{m.error}</Alert>}
          <TagsInput label="To" value={v.to} onChange={(x) => setEdit((e) => ({ ...e, to: x }))} disabled={!editable} splitChars={[',', ';', ' ']} placeholder="name@company.com" />
          <TagsInput label="Cc" value={v.cc} onChange={(x) => setEdit((e) => ({ ...e, cc: x }))} disabled={!editable} splitChars={[',', ';', ' ']} />
          <TextInput label="Subject" value={v.subject} onChange={(e) => { const x = e.currentTarget.value; setEdit((s) => ({ ...s, subject: x })); }} disabled={!editable} />
          <Textarea label="Message" autosize minRows={10} maxRows={24} value={v.body || ''} onChange={(e) => { const x = e.currentTarget.value; setEdit((s) => ({ ...s, body: x })); }} disabled={!editable} styles={{ input: { fontFamily: 'inherit' } }} />
          {!!m.attachments?.length && (
            <Group gap="xs">
              <Text size="sm" c="dimmed">Attachment:</Text>
              {m.attachments.map((a, i) => (
                <Button key={i} size="xs" variant="light" leftSection={<IconFileTypePdf size={14} />} onClick={() => openProtected(`/mails/${m.id}/attachment/${i}`).catch((e) => notifyError(e, 'Could not open PDF'))}>{a.name}</Button>
              ))}
            </Group>
          )}
          {editable && (
            <Group gap="xs">
              <Button variant="default" leftSection={<IconDeviceFloppy size={16} />} disabled={!dirty} loading={busy === 'save'} onClick={() => run('save', async () => null, 'Mail saved')}>Save</Button>
              {m.canSend && (
                <Button leftSection={<IconSend size={16} />} loading={busy === 'send'} disabled={!v.to.length} onClick={() => confirm('Send this mail now?', `It goes from the shared mailbox to ${v.to.join(', ')}${v.attachments.length ? ', with the PDF attached' : ''}.`, 'Send', () => run('send', () => api(`/mails/${id}/send`, { method: 'POST' }), 'Mail sent'))}>Send</Button>
              )}
              <Button variant="light" leftSection={<IconBrandWindows size={16} />} onClick={() => run('open', async () => { mailto(); return null; })}>Open in Outlook</Button>
              <Button variant="light" leftSection={<IconCopy size={16} />} onClick={copy}>Copy</Button>
              <Button variant="light" color="teal" leftSection={<IconMailCheck size={16} />} loading={busy === 'mark'} onClick={() => confirm('Mark as sent?', 'Use this after you sent the mail yourself from Outlook. A PO mail marks the order as Ordered.', 'Mark as sent', () => run('mark', () => api(`/mails/${id}/mark-sent`, { method: 'POST', body: { method: 'Marked as sent' } }), 'Marked as sent'), 'teal')}>Mark as sent</Button>
              <Button variant="subtle" color="red" leftSection={<IconTrash size={16} />} onClick={() => confirm('Discard this mail?', 'It will not be sent. It stays in the email log as discarded.', 'Discard', () => run('discard', () => api(`/mails/${id}/discard`, { method: 'POST' }), 'Mail discarded'), 'red')}>Discard</Button>
            </Group>
          )}
          {!m.canSend && editable && <Text size="xs" c="dimmed">This server does not send mail itself (outbox mode). Open in Outlook or Copy, send it, then Mark as sent.</Text>}
          <Stack gap={2} mt="sm">
            <Text size="xs" fw={600} c="dimmed">History</Text>
            {(m.history || []).map((h, i) => <Text key={i} size="xs" c="dimmed">{dateTime(h.at)} . {h.by} . {h.what}</Text>)}
          </Stack>
        </Stack>
      ) : null}
    </Drawer>
  );
}
