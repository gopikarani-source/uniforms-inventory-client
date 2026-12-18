const TOKEN_KEY = 'uinv.token';

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}
export function setToken(t: string | null) {
  try {
    if (t) localStorage.setItem(TOKEN_KEY, t);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* ignore */
  }
}

export class ApiError extends Error {
  status: number;
  details?: string[];
  code?: string;
  email?: string;
  constructor(message: string, status: number, details?: string[], code?: string, email?: string) {
    super(message);
    this.status = status;
    this.details = details;
    this.code = code;
    this.email = email;
  }
}

// Admin "View as" preview: every request carries the previewed role; the server answers as that role (read-only)
const VIEW_AS_KEY = 'uinv.viewAs';
export function getViewAs(): string {
  try {
    return sessionStorage.getItem(VIEW_AS_KEY) || '';
  } catch {
    return '';
  }
}
export function setViewAs(role: string | null) {
  try {
    if (role) sessionStorage.setItem(VIEW_AS_KEY, role);
    else sessionStorage.removeItem(VIEW_AS_KEY);
  } catch {
    /* ignore */
  }
}
// v4.3.0: Admin "Preview as this user": the server answers with that user's permissions AND sites (read-only)
const VIEW_AS_USER_KEY = 'uinv.viewAsUser';
export function getViewAsUser(): { id: string; name: string } | null {
  try {
    const v = sessionStorage.getItem(VIEW_AS_USER_KEY);
    return v ? JSON.parse(v) : null;
  } catch {
    return null;
  }
}
export function setViewAsUser(u: { id: string; name: string } | null) {
  try {
    if (u) sessionStorage.setItem(VIEW_AS_USER_KEY, JSON.stringify({ id: u.id, name: u.name }));
    else sessionStorage.removeItem(VIEW_AS_USER_KEY);
  } catch {
    /* ignore */
  }
}
const authHeaders = (): Record<string, string> => {
  const vu = getViewAsUser();
  return {
    ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}),
    ...(vu ? { 'X-View-As-User': vu.id } : getViewAs() ? { 'X-View-As': getViewAs() } : {}),
  };
};
// the same POST (same path and body) within 5 seconds gets the same key: a double click creates one document
function postKey(path: string, body: unknown) {
  const s = `${path}|${JSON.stringify(body ?? null)}|${Math.floor(Date.now() / 5000)}`;
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return `k${(h >>> 0).toString(36)}-${s.length}`;
}

let onUnauthorized: () => void = () => {};
export const setUnauthorizedHandler = (fn: () => void) => (onUnauthorized = fn);

export async function api<T = any>(path: string, opts: { method?: string; body?: any; idempotencyKey?: string } = {}): Promise<T> {
  const method = opts.method || 'GET';
  const res = await fetch(`/api${path}`, {
    method,
    redirect: 'manual',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(),
      // a POST that is retried or double-clicked creates the document once (server: Idempotency-Key)
      ...(method === 'POST' ? { 'Idempotency-Key': opts.idempotencyKey || postKey(path, opts.body) } : {}),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  if (res.type === 'opaqueredirect' || (res.redirected && res.url.includes('/.auth/'))) {
    window.location.href = `/.auth/login/aad?post_login_redirect_uri=${encodeURIComponent(window.location.pathname + window.location.search)}`;
    throw new ApiError('Microsoft sign-in required.', 401);
  }
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('text/html')) {
    window.location.href = `/.auth/login/aad?post_login_redirect_uri=${encodeURIComponent(window.location.pathname + window.location.search)}`;
    throw new ApiError('Session expired. Signing in again...', 401);
  }
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    /* empty */
  }
  if (!res.ok) {
    if (res.status === 401 && path !== '/auth/login' && path !== '/auth/me') onUnauthorized();
    throw new ApiError(data?.error || `Request failed (${res.status})`, res.status, data?.details, data?.code, data?.email);
  }
  return data as T;
}

function buildUrl(path: string, params: Record<string, string | undefined> = {}) {
  const q = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => v && q.set(k, v));
  const qs = q.toString();
  return `/api${path}${qs ? `?${qs}` : ''}`;
}

async function fetchBlob(path: string, params: Record<string, string | undefined> = {}) {
  const res = await fetch(buildUrl(path, params), { redirect: 'manual', headers: authHeaders() });
  if (res.type === 'opaqueredirect') {
    window.location.href = `/.auth/login/aad?post_login_redirect_uri=${encodeURIComponent(window.location.pathname + window.location.search)}`;
    throw new ApiError('Microsoft sign-in required.', 401);
  }
  if (!res.ok) {
    let msg = `Download failed (${res.status})`;
    try { msg = (await res.json())?.error || msg; } catch { /* ignore */ }
    throw new ApiError(msg, res.status);
  }
  const disp = res.headers.get('content-disposition') || '';
  const m = /filename="?([^";]+)"?/i.exec(disp);
  return { blob: await res.blob(), filename: m?.[1] || '' };
}

/** open a protected PDF or preview in a new tab using Bearer header (no token in URL) */
export async function openProtected(path: string, params: Record<string, string | undefined> = {}) {
  const { blob } = await fetchBlob(path, params);
  const url = URL.createObjectURL(blob);
  window.open(url, '_blank', 'noopener');
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/** a protected file as an object URL (image preview), revoke it when done */
export async function blobUrl(path: string) {
  const { blob } = await fetchBlob(path);
  return URL.createObjectURL(blob);
}

/** read a File as base64 (for uploads) */
export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

export async function download(path: string, params: Record<string, string | undefined> = {}) {
  const { blob, filename } = await fetchBlob(path, params);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename || path.split('/').pop() || 'download';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
