// Runtime configuration from environment variables. See .env.example.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.join(__dirname, '..');
export const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

const env = process.env;
const pick = (v, allowed, dflt) => (allowed.includes(String(v || '').toLowerCase()) ? String(v).toLowerCase() : dflt);

export const config = {
  port: Number(env.PORT) || 3000,
  storage: pick(env.STORAGE, ['file', 'sharepoint'], 'file'),
  authMode: pick(env.AUTH_MODE, ['local', 'swa', 'easyauth'], 'local'),
  mailProvider: pick(env.MAIL_PROVIDER, ['outbox', 'graph'], 'outbox'),
  mailSender: env.MAIL_SENDER || '',
  appUrl: (env.APP_URL || '').replace(/\/$/, ''),
  // SharePoint
  spHost: env.SP_HOST || '', // e.g. contoso.sharepoint.com
  spSitePath: env.SP_SITE_PATH || '', // e.g. /sites/UniformsInventory
  spLibrary: env.SP_LIBRARY || 'Uniforms Data',
  spWriteDebounceMs: Number(env.SP_WRITE_DEBOUNCE_MS) || 1500,
  // Microsoft Graph auth: client secret if set, else managed identity (DefaultAzureCredential)
  tenantId: env.AZURE_TENANT_ID || '',
  clientId: env.AZURE_CLIENT_ID || '',
  clientSecret: env.AZURE_CLIENT_SECRET || '',
  // test-only overrides, honoured only when GRAPH_BASE points at localhost (mock Graph server)
  graphBase: (env.GRAPH_BASE || 'https://graph.microsoft.com/v1.0').replace(/\/$/, ''),
  graphTestToken: env.GRAPH_TEST_TOKEN || '',
  logFormat: env.LOG_FORMAT || (env.WEBSITE_SITE_NAME ? 'json' : 'text'),
};

export const isMockGraph = () => /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(config.graphBase + '/');

export function publicConfig() {
  return {
    version: VERSION,
    storage: config.storage,
    authMode: config.authMode,
    mailProvider: config.mailProvider,
    mailSender: config.mailSender,
    spSite: config.storage === 'sharepoint' ? `${config.spHost}${config.spSitePath}` : '',
    spLibrary: config.storage === 'sharepoint' ? config.spLibrary : '',
  };
}
