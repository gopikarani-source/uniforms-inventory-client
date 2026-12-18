import { useEffect, useState, type ReactNode } from 'react';
import { Button, Group, Modal, Stack, Text, Textarea } from '@mantine/core';

/**
 * Confirmation dialog with an optional text field (remark or reason).
 * requireText: the confirm button stays disabled until at least 3 characters are typed.
 */
export function ConfirmText({
  opened, title, message, label, placeholder, requireText, confirmLabel, color = 'indigo', initial = '', onCancel, onConfirm,
}: {
  opened: boolean; title: string; message?: ReactNode; label?: string; placeholder?: string; requireText?: boolean; confirmLabel: string; color?: string; initial?: string;
  onCancel: () => void; onConfirm: (text: string) => Promise<void> | void;
}) {
  const [text, setText] = useState(initial);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (opened) setText(initial);
  }, [opened, initial]);
  const ok = !requireText || text.trim().length >= 3;
  return (
    <Modal opened={opened} onClose={onCancel} title={<Text fw={700}>{title}</Text>} centered>
      <Stack>
        {message && <Text size="sm">{message}</Text>}
        {label && (
          <Textarea label={label} placeholder={placeholder} autosize minRows={2} value={text} onChange={(e) => setText(e.currentTarget.value)} required={requireText} error={requireText && text && !ok ? 'Please write at least a few words.' : undefined} data-autofocus />
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={onCancel}>Back</Button>
          <Button color={color} disabled={!ok} loading={busy} onClick={async () => {
            setBusy(true);
            try {
              await onConfirm(text.trim());
            } finally {
              setBusy(false);
            }
          }}>{confirmLabel}</Button>
        </Group>
      </Stack>
    </Modal>
  );
}
