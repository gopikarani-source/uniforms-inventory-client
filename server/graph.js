// Microsoft Graph, app-only. Token from a client secret (AZURE_TENANT_ID / AZURE_CLIENT_ID / AZURE_CLIENT_SECRET)
// or, when no secret is set, from the App Service managed identity through @azure/identity DefaultAzureCredential.
import { config, isMockGraph } from './config.js';
import { log } from './log.js';

const SCOPE = 'https://graph.microsoft.com/.default';
let cached = { token: '', exp: 0 };
let credential = null;

async function getToken() {
  if (isMockGraph() && config.graphTestToken) return config.graphTestToken;
  if (cached.token && cached.exp - 120e3 > Date.now()) return cached.token;
  if (config.clientSecret) {
    if (!config.tenantId || !config.clientId) throw new Error('AZURE_TENANT_ID and AZURE_CLIENT_ID are required with AZURE_CLIENT_SECRET.');
    const r = await fetch(`https://login.microsoftonline.com/${config.tenantId}/oauth2/v2.0/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, scope: SCOPE, grant_type: 'client_credentials' }),
    });
    const j = await r.json();
    if (!r.ok) throw new Error(`Token request failed: ${j.error_description || j.error || r.status}`);
    cached = { token: j.access_token, exp: Date.now() + j.expires_in * 1000 };
    return cached.token;
  }
  if (config.authMode === 'swa') {
    throw new Error('Azure Static Web Apps Managed Functions do not support Managed Identity. Set AZURE_TENANT_ID, AZURE_CLIENT_ID and AZURE_CLIENT_SECRET in SWA Application Settings.');
  }
  if (!credential) {
    const { DefaultAzureCredential } = await import('@azure/identity');
    // with a user-assigned identity, AZURE_CLIENT_ID selects it; system-assigned needs nothing
    credential = new DefaultAzureCredential(config.clientId ? { managedIdentityClientId: config.clientId } : undefined);
  }
  const t = await credential.getToken(SCOPE);
  cached = { token: t.token, exp: t.expiresOnTimestamp };
  return cached.token;
}

export class GraphError extends Error {
  constructor(message, status, body) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

/**
 * Graph request with retry on 429 / 5xx / network errors (3 attempts, backoff).
 * opts: { method, headers, body (Buffer|string|object), raw (return Response) }
 */
export async function graph(pathOrUrl, opts = {}) {
  const url = pathOrUrl.startsWith('http') ? pathOrUrl : config.graphBase + pathOrUrl;
  const attempts = opts.attempts || 3;
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      const headers = { Authorization: `Bearer ${await getToken()}`, ...(opts.headers || {}) };
      let body = opts.body;
      if (body && !(body instanceof Buffer) && typeof body === 'object') {
        body = JSON.stringify(body);
        headers['Content-Type'] ||= 'application/json';
      }
      const r = await fetch(url, { method: opts.method || 'GET', headers, body });
      if (r.status === 429 || r.status >= 500) {
        lastErr = new GraphError(`Graph ${r.status}`, r.status, await r.text().catch(() => ''));
        const wait = Number(r.headers.get('retry-after')) * 1000 || 500 * 2 ** i;
        await new Promise((res) => setTimeout(res, Math.min(wait, 8000)));
        continue;
      }
      if (opts.raw) return r;
      if (!r.ok) {
        const text = await r.text().catch(() => '');
        let msg = text;
        try { msg = JSON.parse(text).error?.message || text; } catch { /* not json */ }
        throw new GraphError(`Graph ${r.status}: ${msg}`.slice(0, 400), r.status, text);
      }
      if (r.status === 204 || r.status === 202) return null;
      const ct = r.headers.get('content-type') || '';
      return ct.includes('json') ? r.json() : Buffer.from(await r.arrayBuffer());
    } catch (e) {
      if (e instanceof GraphError && e.status < 500 && e.status !== 429) throw e;
      lastErr = e;
      if (i < attempts - 1) await new Promise((res) => setTimeout(res, 500 * 2 ** i));
    }
  }
  log.warn('graph request failed', { url: url.replace(/\?.*$/, ''), error: String(lastErr?.message || lastErr) });
  throw lastErr;
}
