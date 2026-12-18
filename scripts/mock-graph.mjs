// A small in-memory stand-in for the parts of Microsoft Graph the app uses: a SharePoint site and document
// library (files with eTags, If-Match, conflictBehavior=fail) and /users/{mailbox}/sendMail. For tests only.
import http from 'node:http';
import crypto from 'node:crypto';

export async function startMockGraph({ token = 'test-token', host = 'contoso.sharepoint.com', sitePath = '/sites/Uniforms', library = 'Uniforms Data' } = {}) {
  const files = new Map(); // path -> { id, eTag, body: Buffer }
  const sent = [];
  const calls = [];
  const hooks = { beforePut: null };
  const newTag = () => `"{${crypto.randomUUID()}},1"`;
  const put = (p, body) => {
    const cur = files.get(p);
    const f = { id: cur?.id || crypto.randomUUID(), eTag: newTag(), body: Buffer.from(body) };
    files.set(p, f);
    return f;
  };
  let base = '';
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    const url = new URL(req.url, 'http://x');
    const p = decodeURIComponent(url.pathname);
    calls.push(`${req.method} ${p}`);
    const json = (status, obj, headers = {}) => {
      res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
      res.end(obj === undefined ? '' : JSON.stringify(obj));
    };
    if (p.startsWith('/dl/')) {
      const f = files.get(p.slice(4));
      if (!f) return json(404, { error: { message: 'gone' } });
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
      return res.end(f.body);
    }
    if (req.headers.authorization !== `Bearer ${token}`) return json(401, { error: { code: 'InvalidAuthenticationToken', message: 'bad token' } });
    if (req.method === 'GET' && p === `/sites/${host}:${sitePath}`) return json(200, { id: 'site-1', webUrl: `https://${host}${sitePath}` });
    if (req.method === 'GET' && p === '/sites/site-1/drives') return json(200, { value: [{ id: 'drive-docs', name: 'Documents' }, { id: 'drive-1', name: library }] });
    let m = /^\/drives\/drive-1\/root:\/(.+?)(:\/content|:\/children)?$/.exec(p);
    if (m) {
      const fp = m[1];
      if (m[2] === ':/children' && req.method === 'GET') {
        const list = [...files.entries()].filter(([k]) => k.startsWith(fp + '/')).map(([k, f]) => ({ id: f.id, name: k.slice(fp.length + 1) }));
        return json(200, { value: list });
      }
      if (m[2] === ':/content' && req.method === 'PUT') {
        if (hooks.beforePut && fp === 'Data/uniforms-db.json') {
          const h = hooks.beforePut;
          hooks.beforePut = null;
          h({ files, put });
        }
        const cur = files.get(fp);
        const ifMatch = req.headers['if-match'];
        if (ifMatch && (!cur || cur.eTag !== ifMatch)) return json(412, { error: { code: 'resourceModified', message: 'ETag does not match' } });
        if (!ifMatch && cur && url.searchParams.get('@microsoft.graph.conflictBehavior') === 'fail') return json(409, { error: { code: 'nameAlreadyExists', message: 'exists' } });
        const f = put(fp, body);
        return json(cur ? 200 : 201, { id: f.id, name: fp.split('/').pop(), eTag: f.eTag, size: f.body.length });
      }
      if (!m[2] && req.method === 'GET') {
        const f = files.get(fp);
        if (!f) return json(404, { error: { code: 'itemNotFound', message: 'not found' } });
        return json(200, { id: f.id, name: fp.split('/').pop(), eTag: f.eTag, size: f.body.length, '@microsoft.graph.downloadUrl': `${base}/dl/${encodeURIComponent(fp)}` });
      }
    }
    m = /^\/drives\/drive-1\/items\/([^/]+)$/.exec(p);
    if (m && req.method === 'DELETE') {
      for (const [k, f] of files) if (f.id === m[1]) files.delete(k);
      res.writeHead(204);
      return res.end();
    }
    m = /^\/users\/([^/]+)\/sendMail$/.exec(p);
    if (m && req.method === 'POST') {
      sent.push({ from: m[1], ...JSON.parse(body.toString()) });
      res.writeHead(202);
      return res.end();
    }
    json(404, { error: { message: `mock: no route ${req.method} ${p}` } });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  return {
    base, files, sent, calls, hooks, put,
    read: (fp) => (files.has(fp) ? JSON.parse(files.get(fp).body.toString()) : null),
    /** change a JSON file as if someone (another instance or a person) wrote it */
    edit: (fp, fn) => {
      const obj = JSON.parse(files.get(fp).body.toString());
      fn(obj);
      return put(fp, JSON.stringify(obj));
    },
    close: () => new Promise((r) => server.close(r)),
  };
}
