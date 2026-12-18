import { type ReactNode, useEffect, useState } from 'react';
import { api } from '../api';
import { ActionIcon, Alert, AppShell, Avatar, Box, Burger, Button, Group, Kbd, Menu, Modal, PasswordInput, ScrollArea, Select, Stack, Text, Tooltip, UnstyledButton, useMantineColorScheme } from '@mantine/core';
import { useDisclosure, useMediaQuery } from '@mantine/hooks';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  IconTruckDelivery, IconArrowBackUp, IconShoppingCart, IconAdjustmentsHorizontal, IconShirt, IconSettings, IconLogout, IconMoon, IconSun,
  IconPlus, IconChevronDown, IconClipboardCheck, IconClipboardList, IconAlertTriangle, IconSearch, IconEye, IconKey, IconKeyboard, IconUserPlus,
} from '@tabler/icons-react';
import { DEFAULT_ROLE_NAMES, notifyError, notifyOk, useAuth, useCan, useMasters, useRole } from '../data';
import { PAGES, labelOf, pageAllowed } from '../nav';
import { Crumbs, GlobalSearch, ReminderBell, ShortcutsHelp, useShortcuts } from './Shell';
import RoleRightsMatrix, { useRoleRights } from './RoleRights';

function Brand() {
  return (
    <Group gap={10} wrap="nowrap">
      <Box w={34} h={34} style={{ borderRadius: 9, background: 'linear-gradient(135deg,#6366f1,#4338ca)', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
        <IconShirt size={20} color="white" stroke={1.8} />
      </Box>
      <Box>
        <Text fw={700} size="sm" c="white" lh={1.2}>Uniforms</Text>
        <Text size="xs" lh={1.2} style={{ color: '#94a3b8' }}>Inventory</Text>
      </Box>
    </Group>
  );
}

function ChangePassword({ opened, onClose, forced }: { opened: boolean; onClose: () => void; forced?: boolean }) {
  const { refreshMe } = useAuth();
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api('/auth/password', { method: 'POST', body: { current: cur, next } });
      notifyOk('Password changed');
      setCur('');
      setNext('');
      await refreshMe();
      onClose();
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal opened={opened} onClose={onClose} title={<Text fw={700}>Change password</Text>} closeOnClickOutside={!forced}>
      <Stack>
        {forced && <Alert color="orange" variant="light">You are using the default password. Choose your own now.</Alert>}
        <PasswordInput label="Current password" value={cur} onChange={(e) => setCur(e.currentTarget.value)} autoComplete="current-password" />
        <PasswordInput label="New password" description="At least 8 characters" value={next} onChange={(e) => setNext(e.currentTarget.value)} autoComplete="new-password" />
        <Group justify="flex-end"><Button onClick={save} loading={busy} disabled={next.length < 8}>Change password</Button></Group>
      </Stack>
    </Modal>
  );
}

export default function AppLayout({ children }: { children: ReactNode }) {
  const [opened, { toggle, close }] = useDisclosure();
  const { user, logout, version, authMode, roles, setViewAs } = useAuth();
  const { badges, settings } = useMasters();
  const r = useRole();
  const can = useCan();
  const [storage, setStorage] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const [rightsOpen, setRightsOpen] = useState(false);
  const rights = useRoleRights(rightsOpen);
  useShortcuts(() => setSearchOpen(true), () => setHelpOpen(true));
  useEffect(() => {
    api<any>('/health').then((h) => setStorage(h.storage)).catch(() => {});
  }, []);
  useEffect(() => {
    if (user?.mustChangePassword && authMode === 'local') setPwOpen(true);
  }, [user?.mustChangePassword, authMode]);
  const { colorScheme, toggleColorScheme } = useMantineColorScheme();
  const navigate = useNavigate();
  const location = useLocation();
  const mobile = useMediaQuery('(max-width: 48em)');
  useEffect(() => close(), [location.pathname, close]);
  // v4.2.0: links like /settings#sla scroll to that section once the page has drawn
  useEffect(() => {
    if (!location.hash) return;
    const t = setTimeout(() => document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 700);
    return () => clearTimeout(t);
  }, [location.pathname, location.hash]);
  const roleChoices = (settings.roles?.length ? settings.roles : roles?.length ? roles : DEFAULT_ROLE_NAMES);

  // only the pages this role may use; section headings only where they have pages
  const pages = PAGES.filter((p) => pageAllowed(p, can));
  const sections: { name: string; pages: typeof pages }[] = [];
  for (const p of pages) {
    const s = sections.find((x) => x.name === p.section);
    if (s) s.pages.push(p);
    else sections.push({ name: p.section, pages: [p] });
  }
  const initials = (user?.name || 'A').split(' ').map((s) => s[0]).slice(0, 2).join('').toUpperCase();
  const newItems = [
    { show: can('requests.create'), label: can('employees.edit') && !can('requests.process') ? 'New-joiner request' : 'Request', icon: IconClipboardList, to: can('employees.edit') && !can('requests.process') ? '/requests/new?kind=New%20joiner' : '/requests/new' },
    { show: can('deliveries.create'), label: 'Delivery challan', icon: IconTruckDelivery, to: '/new/Delivery' },
    { show: can('returns.create', 'returns.receive'), label: 'Return', icon: IconArrowBackUp, to: '/new/Return' },
    { show: can('purchases.create'), label: 'Purchase order', icon: IconShoppingCart, to: '/new/Purchase' },
    { show: can('adjustments.create') && can('stock.view'), label: 'Adjustment', icon: IconAdjustmentsHorizontal, to: '/new/Adjustment' },
    { show: can('adjustments.create') && can('stock.view'), label: 'Stock count', icon: IconClipboardCheck, to: '/stock/count' },
    { show: can('employees.edit'), label: 'Employee / new joiner', icon: IconUserPlus, to: '/employees?add=1' },
    { show: can('items.edit'), label: 'Item (add-item wizard)', icon: IconShirt, to: '/items?wizard=1' },
  ].filter((x) => x.show);
  const isRealAdmin = user?.role === 'Admin';

  return (
    <AppShell header={{ height: 60 }} navbar={{ width: 252, breakpoint: 'sm', collapsed: { mobile: !opened } }} padding={mobile ? 'sm' : 'lg'}>
      <a href="#main" className="skip-link">Skip to content</a>
      <AppShell.Header style={{ borderBottom: '1px solid var(--mantine-color-default-border)', display: 'flex' }}>
        <Box visibleFrom="sm" w={252} h="100%" px="md" style={{ background: 'var(--nav-bg)', display: 'flex', alignItems: 'center', flexShrink: 0 }}>
          <Brand />
        </Box>
        <Group h="100%" justify="space-between" wrap="nowrap" px="md" style={{ flex: 1 }} gap="xs">
          <Group gap="sm" wrap="nowrap" style={{ flex: 1, minWidth: 0 }}>
            <Burger opened={opened} onClick={toggle} hiddenFrom="sm" size="sm" aria-label="Open menu" />
            <UnstyledButton onClick={() => setSearchOpen(true)} className="search-trigger" aria-label="Search (Ctrl+K)">
              <Group gap={8} wrap="nowrap">
                <IconSearch size={16} />
                <Text size="sm" c="dimmed" visibleFrom="sm" truncate>Search requests, DCs, employees...</Text>
                <Kbd size="xs" visibleFrom="md">Ctrl K</Kbd>
              </Group>
            </UnstyledButton>
          </Group>
          <Group gap="xs" wrap="nowrap">
            {!!newItems.length && (
              <Menu position="bottom-end" shadow="md" width={230}>
                <Menu.Target>
                  {mobile ? <ActionIcon variant="filled" size="lg" aria-label="New"><IconPlus size={18} /></ActionIcon> : <Button leftSection={<IconPlus size={16} />} rightSection={<IconChevronDown size={14} />}>New</Button>}
                </Menu.Target>
                <Menu.Dropdown>
                  {newItems.map((x) => <Menu.Item key={x.to} leftSection={<x.icon size={16} />} onClick={() => navigate(x.to)}>{x.label}</Menu.Item>)}
                </Menu.Dropdown>
              </Menu>
            )}
            <ReminderBell />
            <Tooltip label={colorScheme === 'dark' ? 'Light mode' : 'Dark mode'}>
              <ActionIcon variant="default" size="lg" onClick={toggleColorScheme} aria-label="Toggle colour scheme" visibleFrom="xs">
                {colorScheme === 'dark' ? <IconSun size={18} /> : <IconMoon size={18} />}
              </ActionIcon>
            </Tooltip>
            <Menu position="bottom-end" shadow="md" width={260}>
              <Menu.Target>
                <UnstyledButton aria-label="Account">
                  <Group gap={8} wrap="nowrap">
                    <Avatar color={r.previewing ? 'orange' : 'indigo'} radius="xl" size={34}>{initials}</Avatar>
                    <Box visibleFrom="md">
                      <Text size="sm" fw={600} lh={1.2}>{user?.name}</Text>
                      <Text size="xs" c={r.previewing ? 'orange' : 'dimmed'} lh={1.2}>{r.previewing ? `Viewing as ${user?.viewAsUser ? user.viewAsUser.name : user?.viewAs}` : user?.role}</Text>
                    </Box>
                  </Group>
                </UnstyledButton>
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Label>{user?.email}</Menu.Label>
                {user?.roleHelp && <Text size="xs" c="dimmed" px="sm" pb={6}>{user.roleHelp}</Text>}
                {authMode === 'local' && <Menu.Item leftSection={<IconKey size={16} />} onClick={() => setPwOpen(true)}>Change password</Menu.Item>}
                <Menu.Item leftSection={<IconKeyboard size={16} />} onClick={() => setHelpOpen(true)}>Keyboard shortcuts</Menu.Item>
                <Menu.Item leftSection={colorScheme === 'dark' ? <IconSun size={16} /> : <IconMoon size={16} />} onClick={toggleColorScheme} hiddenFrom="xs">{colorScheme === 'dark' ? 'Light mode' : 'Dark mode'}</Menu.Item>
                {can('settings.manage') && <Menu.Item leftSection={<IconSettings size={16} />} onClick={() => navigate('/settings')}>Settings</Menu.Item>}
                <Menu.Divider />
                <Menu.Item color="red" leftSection={<IconLogout size={16} />} onClick={logout}>Sign out</Menu.Item>
              </Menu.Dropdown>
            </Menu>
          </Group>
        </Group>
      </AppShell.Header>

      <AppShell.Navbar style={{ background: 'var(--nav-bg)', border: 'none' }} aria-label="Main menu">
        <ScrollArea px="sm" pb="md" style={{ flex: 1 }}>
          {sections.map((s) => (
            <div key={s.name}>
              <div className="nav-section">{s.name}</div>
              {s.pages.map((p) => {
                const n = p.badge ? p.badge(badges, can) : 0;
                const label = labelOf(p, can);
                return (
                  <NavLink key={p.path} to={p.path} end={p.end || p.path === '/stock'} title={p.hint} className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}>
                      <p.icon size={18} stroke={1.7} />
                      {label}
                      {n > 0 && <span className="nav-badge" style={{ background: p.color }} title={p.title} aria-label={`${n} ${p.title || ''}`}>{n > 99 ? '99+' : n}</span>}
                  </NavLink>
                );
              })}
            </div>
          ))}
        </ScrollArea>
        {isRealAdmin && (
          <Box px="md" pt="xs" style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }}>
            <Select
              size="xs"
              label={<Text size="xs" style={{ color: '#94a3b8' }}>View as role (preview)</Text>}
              leftSection={<IconEye size={14} />}
              data={roleChoices.map((x) => ({ value: x, label: x }))}
              value={user?.viewAs || 'Admin'}
              onChange={(v) => setViewAs(!v || v === 'Admin' ? null : v).then(() => navigate('/'))}
              allowDeselect={false}
              comboboxProps={{ position: 'top', zIndex: 400, withinPortal: true }}
            />
          </Box>
        )}
        <Box px="md" py="sm">
          <Text size="xs" style={{ color: '#64748b' }}>
            v{version || '4.3.0'} · {storage === 'sharepoint' ? 'SharePoint' : storage === 'file' ? 'Local data' : ''}
          </Text>
        </Box>
      </AppShell.Navbar>

      <AppShell.Main id="main">
        <Box maw={1440} mx="auto">
          {r.previewing && (
            <Alert color="orange" variant="filled" mb="md" icon={<IconEye size={18} />} title={user?.viewAsUser ? `Previewing as ${user.viewAsUser.name} (${user.viewAs}), read-only` : `Previewing as ${user?.viewAs}, read-only`} className="no-print preview-banner" data-preview-banner>
              <Group justify="space-between" gap="xs" wrap="wrap">
                <Text size="sm">{user?.viewAsUser ? `Menus, pages and data are exactly what ${user.viewAsUser.name} gets: their role's permissions and only the sites in their access scope (${user.siteIds?.length || 0} linked sites${user.customerCodes?.length ? `, ${user.customerCodes.length} customers` : ''}). Changes are blocked while previewing.` : 'Menus, pages, data and amounts are exactly what this role gets. Changes are blocked while previewing.'}</Text>
                <Group gap="xs" wrap="nowrap">
                  {!user?.viewAsUser && <Select
                    size="xs"
                    w={210}
                    aria-label="Switch preview role"
                    data={roleChoices.filter((x) => x !== 'Admin').map((x) => ({ value: x, label: `Switch to ${x}` }))}
                    value={user?.viewAs || null}
                    onChange={(v) => v && setViewAs(v).then(() => navigate('/'))}
                    allowDeselect={false}
                    comboboxProps={{ zIndex: 400, withinPortal: true }}
                  />}
                  {user?.viewAsUser && <Button size="xs" variant="white" color="orange" onClick={() => { const id = user.viewAsUser!.id; setViewAs(null).then(() => navigate(`/users?edit=${id}`)); }}>Back to this user</Button>}
                  <Button size="xs" variant="white" color="orange" onClick={() => setRightsOpen(true)}>Role rights</Button>
                  <Button size="xs" variant="white" color="dark" onClick={() => setViewAs(null).then(() => navigate('/'))}>Exit preview</Button>
                </Group>
              </Group>
            </Alert>
          )}
          {badges.storage?.conflict && (
            <Alert color="red" mb="md" icon={<IconAlertTriangle size={18} />} title="Data conflict">{badges.storage.conflict.message}</Alert>
          )}
          <Crumbs />
          {children}
        </Box>
      </AppShell.Main>
      <GlobalSearch opened={searchOpen} onClose={() => setSearchOpen(false)} />
      <ShortcutsHelp opened={helpOpen} onClose={() => setHelpOpen(false)} />
      <Modal opened={rightsOpen} onClose={() => setRightsOpen(false)} size="90rem" title={<Text fw={700}>Role rights: what each role can access</Text>}>
        <RoleRightsMatrix data={rights.data} compact />
      </Modal>
      <ChangePassword opened={pwOpen} onClose={() => setPwOpen(false)} forced={user?.mustChangePassword} />
    </AppShell>
  );
}
