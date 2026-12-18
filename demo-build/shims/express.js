// A small Express-compatible router for the in-browser demo. It covers what server/app.js uses:
// app.use (with and without a mount path), get/post/put/delete/patch with :params, error middleware,
// req.params/query/body/path/headers, res.status/json/setHeader/write/end and the 'finish' event.
export class Emitter {
  constructor() { this._ev = {}; }
  on(n, f) { (this._ev[n] ||= []).push(f); return this; }
  addListener(n, f) { return this.on(n, f); }
  prependListener(n, f) { (this._ev[n] ||= []).unshift(f); return this; }
  once(n, f) { const w = (...a) => { this.off(n, w); f(...a); }; w.listener = f; return this.on(n, w); }
  prependOnceListener(n, f) { return this.once(n, f); }
  off(n, f) { this._ev[n] = (this._ev[n] || []).filter((x) => x !== f && x.listener !== f); return this; }
  removeListener(n, f) { return this.off(n, f); }
  removeAllListeners(n) { if (n) delete this._ev[n]; else this._ev = {}; return this; }
  emit(n, ...a) { const l = [...(this._ev[n] || [])]; l.forEach((f) => f.apply(this, a)); return l.length > 0; }
  listeners(n) { return [...(this._ev[n] || [])]; }
  listenerCount(n) { return (this._ev[n] || []).length; }
  setMaxListeners() { return this; }
}

function compile(pattern) {
  if (pattern === '*') return { re: /^(.*)$/, keys: ['0'] };
  const keys = [];
  let src = '';
  let i = 0;
  while (i < pattern.length) {
    const ch = pattern[i];
    if (ch === ':') {
      const m = /^:([A-Za-z0-9_]+)(\(([^)]*)\))?(\?)?/.exec(pattern.slice(i));
      keys.push(m[1]);
      const inner = m[3] ? `(${m[3]})` : '([^/]+?)';
      if (m[4]) {
        if (src.endsWith('/')) src = src.slice(0, -1);
        src += `(?:/${inner})?`;
      } else src += inner;
      i += m[0].length;
    } else if (ch === '*') {
      keys.push(String(keys.length));
      src += '(.*)';
      i++;
    } else {
      src += ch.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
      i++;
    }
  }
  return { re: new RegExp(`^${src}/?$`, 'i'), keys };
}

export default function express() {
  const stack = [];
  const app = function handle(req, res, done) {
    let i = 0;
    const fullPath = req.path;
    const next = (err) => {
      req.path = fullPath;
      if (err === 'route') err = undefined;
      while (i < stack.length) {
        const layer = stack[i++];
        if (layer.method && layer.method !== req.method && !(layer.method === 'GET' && req.method === 'HEAD')) continue;
        let params = null;
        let mountedPath = null;
        if (layer.mount !== undefined) {
          if (layer.mount && fullPath !== layer.mount && !fullPath.startsWith(`${layer.mount}/`)) continue;
          mountedPath = layer.mount ? fullPath.slice(layer.mount.length) || '/' : fullPath;
        } else {
          const m = layer.route.re.exec(fullPath);
          if (!m) continue;
          params = {};
          layer.route.keys.forEach((k, j) => { if (m[j + 1] !== undefined) params[k] = decodeURIComponent(m[j + 1]); });
        }
        // a route's handlers run as one chain
        const fns = layer.fns;
        let j = 0;
        const run = (e) => {
          if (e === 'route') return next();
          while (j < fns.length) {
            const fn = fns[j++];
            const isErr = fn.length === 4;
            if (!!e !== isErr) continue;
            if (params) req.params = params;
            if (mountedPath !== null) req.path = mountedPath;
            try {
              const r = isErr ? fn(e, req, res, run) : fn(req, res, run);
              if (r && typeof r.catch === 'function') r.catch((x) => run(x));
            } catch (x) {
              req.path = fullPath;
              return run(x);
            }
            return;
          }
          next(e);
        };
        return run(err);
      }
      done(err);
    };
    next();
  };
  app.use = (...args) => {
    const mount = typeof args[0] === 'string' ? args.shift().replace(/\/$/, '') : '';
    stack.push({ mount, fns: args.flat() });
    return app;
  };
  for (const m of ['get', 'post', 'put', 'delete', 'patch']) {
    app[m] = (pattern, ...fns) => {
      if (m === 'get' && fns.length === 0) return undefined; // app.get('setting')
      stack.push({ method: m.toUpperCase(), route: compile(pattern), fns: fns.flat() });
      return app;
    };
  }
  app.all = (pattern, ...fns) => { stack.push({ route: compile(pattern), fns: fns.flat() }); return app; };
  app.set = () => app;
  app.enable = () => app;
  app.disable = () => app;
  app.listen = () => ({ on() {}, close() {} });
  return app;
}
express.json = () => (req, res, next) => next();
express.urlencoded = () => (req, res, next) => next();
express.static = () => (req, res, next) => next();
express.Router = () => express();

/** run one request through the app; resolves with { status, headers, body: Uint8Array } */
export function dispatch(app, { method, url, headers, body }) {
  return new Promise((resolve) => {
    const u = new URL(url, 'http://demo.local');
    const query = {};
    for (const [k, v] of u.searchParams) {
      if (k in query) query[k] = [].concat(query[k], v);
      else query[k] = v;
    }
    const req = new Emitter();
    Object.assign(req, {
      method, url: u.pathname + u.search, originalUrl: u.pathname + u.search, path: u.pathname, query, params: {}, body,
      headers, ip: '127.0.0.1', protocol: 'http', secure: false, hostname: 'localhost',
      get: (h) => headers[String(h).toLowerCase()], header: (h) => headers[String(h).toLowerCase()],
    });
    const res = new Emitter();
    const outHeaders = {};
    const chunks = [];
    let finished = false;
    const te = new TextEncoder();
    const toBytes = (c, enc) => (c instanceof Uint8Array ? c : c instanceof ArrayBuffer ? new Uint8Array(c) : typeof c === 'string' ? (enc && enc !== 'utf8' && enc !== 'utf-8' ? globalThis.Buffer.from(c, enc) : te.encode(c)) : te.encode(String(c)));
    const finish = () => {
      if (finished) return;
      finished = true;
      const n = chunks.reduce((s, c) => s + c.length, 0);
      const out = new Uint8Array(n);
      let o = 0;
      for (const c of chunks) { out.set(c, o); o += c.length; }
      resolve({ status: res.statusCode, headers: { ...outHeaders }, body: out });
      res.emit('finish');
      res.emit('close');
    };
    Object.assign(res, {
      req, statusCode: 200, writable: true, locals: {},
      get headersSent() { return finished; },
      get finished() { return finished; },
      get writableEnded() { return finished; },
      status(c) { res.statusCode = c; return res; },
      sendStatus(c) { res.statusCode = c; return res.end(String(c)); },
      setHeader(k, v) { outHeaders[String(k).toLowerCase()] = v; return res; },
      set(k, v) { if (typeof k === 'object') Object.entries(k).forEach(([a, b]) => res.setHeader(a, b)); else res.setHeader(k, v); return res; },
      header(k, v) { return res.set(k, v); },
      getHeader(k) { return outHeaders[String(k).toLowerCase()]; },
      getHeaders() { return { ...outHeaders }; },
      removeHeader(k) { delete outHeaders[String(k).toLowerCase()]; },
      type(t) { res.setHeader('content-type', t.includes('/') ? t : t === 'json' ? 'application/json' : t === 'html' ? 'text/html' : `application/${t}`); return res; },
      attachment(name) { res.setHeader('content-disposition', `attachment; filename="${name}"`); return res; },
      json(obj) {
        if (!outHeaders['content-type']) res.setHeader('content-type', 'application/json; charset=utf-8');
        return res.end(JSON.stringify(obj));
      },
      send(b) {
        if (b && typeof b === 'object' && !(b instanceof Uint8Array)) return res.json(b);
        if (!outHeaders['content-type']) res.setHeader('content-type', typeof b === 'string' ? 'text/html; charset=utf-8' : 'application/octet-stream');
        return res.end(b);
      },
      sendFile() { res.statusCode = 404; return res.end(); },
      redirect(a, b) { res.statusCode = typeof a === 'number' ? a : 302; res.setHeader('location', b || a); return res.end(); },
      write(c, enc, cb) {
        if (c != null && !finished) chunks.push(toBytes(c, typeof enc === 'string' ? enc : undefined));
        [enc, cb].find((f) => typeof f === 'function')?.();
        return true;
      },
      end(c, enc, cb) {
        if (finished) return res;
        if (c != null && typeof c !== 'function') res.write(c, enc);
        finish();
        [c, enc, cb].find((f) => typeof f === 'function')?.();
        return res;
      },
      cork() {}, uncork() {}, destroy() {}, flushHeaders() {},
    });
    req.res = res;
    try {
      app(req, res, (err) => {
        if (finished) return;
        if (err) {
          res.statusCode = err.status || 500;
          res.json({ error: err.status ? err.message : 'Something went wrong.' });
        } else {
          res.statusCode = 404;
          res.json({ error: 'Not found' });
        }
      });
    } catch (e) {
      res.statusCode = 500;
      res.json({ error: String(e?.message || e) });
    }
  });
}
