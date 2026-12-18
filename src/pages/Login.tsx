import { useState } from 'react';
import { Alert, Box, Button, Divider, Group, Modal, Paper, PasswordInput, Select, SimpleGrid, Stack, Text, TextInput, ThemeIcon, Title } from '@mantine/core';
import { IconAlertCircle, IconChartBar, IconLock, IconPackages, IconShirt, IconTable, IconTruckDelivery, IconUserShield } from '@tabler/icons-react';
import { DEFAULT_ROLE_NAMES, useAuth } from '../data';
import RoleRightsMatrix, { useRoleRights } from '../components/RoleRights';

export default function Login() {
  const { login, version, roles, companyName } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  // v4.2.0: the preview choice is visible by default. It only takes effect for an Admin account: the server ignores a
  // role sent with any other account, which simply signs in with its own role.
  const [role, setRole] = useState<string>('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [rightsOpen, setRightsOpen] = useState(false);
  const rights = useRoleRights(rightsOpen);

  const roleList = roles?.length ? roles : DEFAULT_ROLE_NAMES;
  const roleData = [
    { value: '', label: 'My own role (no preview)' },
    ...roleList.filter((r) => r !== 'Admin').map((r) => ({ value: r, label: `Preview as ${r}` })),
  ];

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await login(email, password, role || undefined);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <SimpleGrid cols={{ base: 1, md: 2 }} spacing={0} mih="100vh">
      <Box
        visibleFrom="md"
        p={56}
        style={{ background: 'linear-gradient(160deg,#111827 0%,#1e1b4b 100%)', color: 'white', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}
      >
        <Group gap={12}>
          <Box w={42} h={42} style={{ borderRadius: 11, background: 'linear-gradient(135deg,#6366f1,#4338ca)', display: 'grid', placeItems: 'center' }}>
            <IconShirt size={24} color="white" />
          </Box>
          <Text fw={700} size="lg">
            {companyName || 'Uniforms Inventory'}
          </Text>
        </Group>
        <Box maw={460}>
          <Title order={1} c="white" fz={38} lh={1.15}>
            Every uniform, every site, accounted for.
          </Title>
          <Text mt="md" size="lg" style={{ color: '#a5b4fc' }}>
            Track stock by size, issue to sites and employees, handle returns and reorder before you run out.
          </Text>
          <Stack mt={40} gap="md">
            {[
              [IconPackages, 'Live stock by item and size'],
              [IconTruckDelivery, 'Deliveries, returns and purchases in one place'],
              [IconChartBar, 'Site-wise and month-wise reports, Excel export'],
            ].map(([Icon, t]: any) => (
              <Group key={t} gap="sm">
                <ThemeIcon variant="light" color="indigo" radius="md" size={34}>
                  <Icon size={18} />
                </ThemeIcon>
                <Text style={{ color: '#e0e7ff' }}>{t}</Text>
              </Group>
            ))}
          </Stack>
        </Box>
        <Text size="xs" style={{ color: '#64748b' }}>
          v{version || '4.3.0'}
        </Text>
      </Box>

      <Box p={{ base: 'md', sm: 56 }} style={{ display: 'grid', placeItems: 'center' }}>
        <Stack w="100%" maw={440} gap="md">
          <Paper w="100%" p={{ base: 'lg', sm: 36 }} radius="lg" withBorder shadow="sm">
            <form onSubmit={submit}>
              <Stack gap="md">
                <Box>
                  <Title order={2} fz={24}>
                    Sign in
                  </Title>
                  <Text c="dimmed" size="sm" mt={4}>
                    Local account on this computer. The cloud version uses your Microsoft work account.
                  </Text>
                </Box>
                {error && (
                  <Alert color="red" variant="light" icon={<IconAlertCircle size={18} />}>
                    {error}
                  </Alert>
                )}
                <TextInput label="Username or e-mail" placeholder="admin" value={email} onChange={(e) => setEmail(e.currentTarget.value)} required autoFocus autoComplete="username" />
                <PasswordInput label="Password" value={password} onChange={(e) => setPassword(e.currentTarget.value)} required autoComplete="current-password" />
                <Select
                  data-preview-role
                  label="Sign in to preview a role (administrators)"
                  description="An administrator can open the app as another role, read-only, to test what it sees. Any other account signs in with its own role; this choice is ignored."
                  leftSection={<IconUserShield size={16} />}
                  data={roleData}
                  value={role}
                  onChange={(v) => setRole(v ?? '')}
                  allowDeselect={false}
                  comboboxProps={{ withinPortal: true, zIndex: 400 }}
                />
                <Button type="submit" loading={busy} fullWidth size="md">
                  {role ? `Sign in and preview as ${role}` : 'Sign in'}
                </Button>
                <Text size="xs" c="dimmed" ta="center">
                  You sign in with the role on your account. First-time setup asks to change the default password.
                </Text>
              </Stack>
            </form>
          </Paper>
          <Paper withBorder radius="lg" p="md">
            <Group justify="space-between" wrap="nowrap" gap="sm">
              <Group gap="sm" wrap="nowrap">
                <ThemeIcon variant="light" color="grape" radius="md" size={36}><IconLock size={18} /></ThemeIcon>
                <Box>
                  <Text fw={650} size="sm">Check role rights</Text>
                  <Text size="xs" c="dimmed">What each role can open and do. No sign-in needed, no data shown.</Text>
                </Box>
              </Group>
              <Button variant="light" color="grape" leftSection={<IconTable size={16} />} onClick={() => setRightsOpen(true)} style={{ flexShrink: 0 }}>
                Check role rights
              </Button>
            </Group>
          </Paper>
          <Text size="xs" c="dimmed" ta="center" hiddenFrom="md">v{version || '4.3.0'}</Text>
        </Stack>
      </Box>

      <Modal opened={rightsOpen} onClose={() => setRightsOpen(false)} size="90rem" title={<Text fw={700}>Role rights: what each role can access</Text>} fullScreen={typeof window !== 'undefined' && window.innerWidth < 640}>
        {rights.error ? <Alert color="red" variant="light">{rights.error}</Alert> : <RoleRightsMatrix data={rights.data} compact />}
        <Divider my="sm" />
        <Text size="xs" c="dimmed">Administrators can test a role for real: choose it in "Sign in to preview a role" and sign in with the admin account. The app then opens as that role, read-only, with a banner to switch roles or exit.</Text>
      </Modal>
    </SimpleGrid>
  );
}
