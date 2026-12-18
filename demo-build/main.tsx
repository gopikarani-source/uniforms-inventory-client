// Entry of the single-file offline demo. Same app as src/main.tsx, with a hash router (the page is opened
// from a file), the in-browser API and the always-visible demo banner.
import './shims/globals.js';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import { MantineProvider, createTheme, localStorageColorSchemeManager } from '@mantine/core';
import { Notifications } from '@mantine/notifications';
import { ModalsProvider } from '@mantine/modals';
import { DatesProvider } from '@mantine/dates';
import '@fontsource-variable/inter';
import '@mantine/core/styles.css';
import '@mantine/dates/styles.css';
import '@mantine/notifications/styles.css';
import '@mantine/charts/styles.css';
import '../src/styles.css';
import './demo.css';
import { boot, meta } from './api.js';

const theme = createTheme({
  primaryColor: 'indigo',
  primaryShade: { light: 6, dark: 5 },
  fontFamily: "'Inter Variable', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  headings: { fontFamily: "'Inter Variable', system-ui, sans-serif", fontWeight: '650' },
  defaultRadius: 'md',
  cursorType: 'pointer',
  components: {
    Card: { defaultProps: { withBorder: true, radius: 'lg', shadow: 'xs' } },
    Paper: { defaultProps: { radius: 'lg' } },
    Button: { defaultProps: { radius: 'md' } },
    TextInput: { defaultProps: { radius: 'md' } },
    Badge: { defaultProps: { radius: 'sm' } },
    Table: { defaultProps: { verticalSpacing: 'sm', horizontalSpacing: 'md' } },
  },
});

const colorSchemeManager = localStorageColorSchemeManager({ key: 'uinv.scheme' });

function showBanner() {
  const b = document.createElement('div');
  b.id = 'demo-banner';
  b.setAttribute('role', 'note');
  b.textContent = `Demo copy, snapshot dated ${meta.snapshotLabel}, changes are not saved`;
  document.body.appendChild(b);
  document.documentElement.classList.add('demo-mode');
}

async function start() {
  try {
    await boot();
  } catch (e: any) {
    document.getElementById('root')!.innerHTML = `<div style="padding:32px;font-family:system-ui">The demo could not start: ${String(e?.message || e).replace(/</g, '&lt;')}</div>`;
    console.error(e);
    return;
  }
  showBanner();
  const [{ default: App }, { AuthProvider }] = await Promise.all([import('../src/App'), import('../src/data')]);
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <MantineProvider theme={theme} defaultColorScheme="light" colorSchemeManager={colorSchemeManager}>
        <DatesProvider settings={{ locale: 'en', firstDayOfWeek: 1 }}>
          <ModalsProvider>
            <Notifications position="top-right" limit={4} />
            <HashRouter>
              <AuthProvider>
                <App />
              </AuthProvider>
            </HashRouter>
          </ModalsProvider>
        </DatesProvider>
      </MantineProvider>
    </React.StrictMode>,
  );
}
start();
