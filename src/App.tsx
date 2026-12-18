import { type ReactNode, useEffect } from 'react';
import { Button, Center, Loader, Paper, Stack, Text, ThemeIcon, Title } from '@mantine/core';
import { IconLock } from '@tabler/icons-react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { notifications } from '@mantine/notifications';
import { MastersProvider, useAuth, useCan, useRole } from './data';
import { pathAllowed } from './nav';
import Home from './pages/Home';
import Reminders from './pages/Reminders';
import Documents from './pages/Documents';
import AuditLog from './pages/AuditLog';
import Roles from './pages/Roles';
import AppLayout from './components/AppLayout';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Stock from './pages/Stock';
import Movements from './pages/Movements';
import MovementEdit from './pages/MovementEdit';
import MovementView from './pages/MovementView';
import StockCount from './pages/StockCount';
import Items from './pages/Items';
import Sites from './pages/Sites';
import Contracts from './pages/Contracts';
import BillingImport from './pages/BillingImport';
import Vendors from './pages/Vendors';
import Employees from './pages/Employees';
import EmployeeDetail from './pages/EmployeeDetail';
import Reports from './pages/Reports';
import Settings from './pages/Settings';
import Requests from './pages/Requests';
import RequestEdit from './pages/RequestEdit';
import RequestView from './pages/RequestView';
import Register from './pages/Register';
import Budgets from './pages/Budgets';
import Customers from './pages/Customers';
import Approvals from './pages/Approvals';
import Reorder from './pages/Reorder';
import Outbox from './pages/Outbox';
import Users from './pages/Users';
import DataImport from './pages/DataImport';

export function AccessDenied({ message, email, onSignOut }: { message: string; email?: string; onSignOut?: () => void }) {
  return (
    <Center h="100vh" p="md">
      <Paper withBorder p="xl" maw={460} radius="lg">
        <Stack align="center" gap="sm">
          <ThemeIcon size={54} radius="xl" color="red" variant="light"><IconLock size={28} /></ThemeIcon>
          <Title order={3}>Access denied</Title>
          <Text size="sm" ta="center" c="dimmed">{message}</Text>
          {email && <Text size="sm" fw={600}>{email}</Text>}
          <Text size="sm" ta="center">Ask the administrator to add your work e-mail in Users and roles.</Text>
          {onSignOut && <Button variant="default" onClick={onSignOut}>Sign out</Button>}
        </Stack>
      </Paper>
    </Center>
  );
}

// A page the role cannot use is hidden everywhere: a deep link to it lands on the home page with a short note
// (the server answers 403 for its data in any case).
function Guarded({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const can = useCan();
  const ok = pathAllowed(pathname, can);
  useEffect(() => {
    if (!ok) notifications.show({ color: 'gray', title: 'Not available for your role', message: 'That page is not part of your menu.', autoClose: 4000 });
  }, [ok, pathname]);
  return ok ? <>{children}</> : <Navigate to="/" replace />;
}

export default function App() {
  const { user, ready, denied, logout } = useAuth();
  const r = useRole();
  if (!ready)
    return (
      <Center h="100vh">
        <Loader />
      </Center>
    );
  if (denied) return <AccessDenied message={denied.message} email={denied.email} onSignOut={logout} />;
  if (!user) return <Login />;
  return (
    <MastersProvider key={`${user.id}|${user.viewAs || ''}|${user.viewAsUser?.id || ''}`}>
      <AppLayout>
        <Guarded>
          <Routes>
            <Route path="/" element={r.canDashboard ? <Dashboard /> : <Home />} />
            <Route path="/home" element={<Home />} />
            <Route path="/reminders" element={<Reminders />} />
            <Route path="/stock" element={<Stock />} />
            <Route path="/stock/count" element={<StockCount />} />
            <Route path="/register" element={<Register />} />
            <Route path="/reorder" element={<Reorder />} />
            <Route path="/approvals" element={<Approvals />} />
            <Route path="/requests" element={<Requests />} />
            <Route path="/requests/new" element={<RequestEdit />} />
            <Route path="/requests/:id" element={<RequestView />} />
            <Route path="/requests/:id/edit" element={<RequestEdit />} />
            <Route path="/budgets" element={<Budgets />} />
            <Route path="/customers" element={<Customers />} />
            <Route path="/deliveries" element={<Movements type="Delivery" />} />
            <Route path="/returns" element={<Movements type="Return" />} />
            <Route path="/purchases" element={<Movements type="Purchase" />} />
            <Route path="/adjustments" element={<Movements type="Adjustment" />} />
            <Route path="/new/:type" element={<MovementEdit />} />
            <Route path="/movement/:id" element={<MovementView />} />
            <Route path="/movement/:id/edit" element={<MovementEdit />} />
            <Route path="/documents" element={<Documents />} />
            <Route path="/items" element={<Items />} />
            <Route path="/sites" element={<Sites />} />
            <Route path="/contracts" element={<Contracts />} />
            <Route path="/billing-import" element={<BillingImport />} />
            <Route path="/vendors" element={<Vendors />} />
            <Route path="/employees" element={<Employees />} />
            <Route path="/employees/:id" element={<EmployeeDetail />} />
            <Route path="/users" element={<Users />} />
            <Route path="/roles" element={<Roles />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/outbox" element={<Outbox mode="outbox" />} />
            <Route path="/email-log" element={<Outbox mode="log" />} />
            <Route path="/import" element={<DataImport />} />
            <Route path="/audit" element={<AuditLog />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Guarded>
      </AppLayout>
    </MastersProvider>
  );
}
