// Runs the Express API inside an Azure Functions HTTP trigger (Static Web Apps managed API).
//
// Per request:
//   1. refresh the in-memory copy if the SharePoint file's ETag changed (another instance wrote)
//   2. run the request through Express, capture the response, wait for background work (PDF copies)
//   3. if the data changed, write the whole file with If-Match. On 412 (another instance wrote first)
//      reload and run the request again on the newer data, up to 4 times. Changes are never overwritten.
//   4. only then send any auto mails queued by the request, and record the result (same retry rule).
// Writes inside one instance are serialised with a queue.
import http from 'node:http';
import net from 'node:net';
import * as store from './store.js';
import * as bg from './bg.js';
import { log } from './log.js';

let ready = null;
let expressApp = null;
let mailMod = null;
let queue = Promise.resolve();

async function init() {
  if (!ready) {
    ready = (async () => {
      await store.init(undefined, { serverless: true });
      expressApp = (await import('./app.js')).app;
      mailMod = await import('./mail.js');
    })().catch((e) => {
      ready = null;
      throw e;
    });
  }
  return ready;
}

function runExpress({ method, path, headers, body }) {
  return new Promise((resolve, reject) => {
    const socket = new net.Socket();
    const req = new http.IncomingMessage(socket);
    Object.assign(req, { method, url: path, httpVersion: '1.1', httpVersionMajor: 1, httpVersionMinor: 1, headers: { ...headers, 'content-length': String(body?.length || 0) } });
    if (body?.length) req.push(body);
    req.push(null);
    const res = new http.ServerResponse(req);
    const chunks = [];
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve({ status: res.statusCode || 200, headers: res.getHeaders(), body: Buffer.concat(chunks) });
    };
    res.write = (chunk, enc, cb) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, typeof enc === 'string' ? enc : 'utf8'));
      if (typeof enc === 'function') enc();
      else if (typeof cb === 'function') cb();
      return true;
    };
    res.end = (chunk, enc, cb) => {
      if (chunk && typeof chunk !== 'function') res.write(chunk, enc);
      res.emit('finish');
      finish();
      [chunk, enc, cb].find((f) => typeof f === 'function')?.();
      return res;
    };
    try {
      expressApp(req, res, (err) => (err ? reject(err) : finish()));
    } catch (e) {
      reject(e);
    }
  });
}

async function withRetry(fn, attempts = 4) {
  for (let i = 0; ; i++) {
    await store.refresh();
    const out = await fn();
    try {
      await store.commitStrict();
      return out;
    } catch (e) {
      if (!e.conflict || i >= attempts - 1) {
        store.discard();
        if (e.conflict) throw Object.assign(new Error('The data was changed by several people at the same moment. Please try again.'), { status: 409 });
        throw e;
      }
      log.warn('ETag conflict, reloading and running again', { attempt: i + 1 });
      store.discard();
      await store.load();
    }
  }
}

/** handle one request: { method, path (with query), headers (lower-case object), body (Buffer) } */
export async function handleRequest(input) {
  await init();
  const run = async () => {
    const response = await withRetry(async () => {
      mailMod.takeQueued(); // queued mails of an earlier, conflicted attempt are dropped
      const r = await runExpress(input);
      await bg.drain();
      return r;
    });
    for (const id of mailMod.takeQueued()) {
      const ml = store.get().mails.find((x) => x.id === id);
      if (!ml) continue;
      const actor = ml.queuedBy ? { name: ml.queuedBy } : null;
      const result = await mailMod.deliver(store.get(), ml);
      await withRetry(async () => mailMod.applyResult(store.get(), id, result, actor)).catch((e) => log.error('could not record mail result', { id, error: String(e.message || e) }));
    }
    await bg.drain();
    return response;
  };
  // one request at a time per instance; others queue behind it
  const p = queue.then(run, run);
  queue = p.catch(() => {});
  try {
    return await p;
  } catch (e) {
    log.error('request failed', { path: input.path, error: String(e.message || e) });
    return { status: e.status || 500, headers: { 'content-type': 'application/json' }, body: Buffer.from(JSON.stringify({ error: e.status ? e.message : 'Something went wrong on the server.' })) };
  }
}

/** Azure Functions v4 HttpRequest -> response object */
export async function azureHandler(request) {
  const u = new URL(request.url);
  const headers = {};
  for (const [k, v] of request.headers.entries()) headers[k.toLowerCase()] = v;
  const body = ['GET', 'HEAD'].includes(request.method) ? null : Buffer.from(await request.arrayBuffer());
  const r = await handleRequest({ method: request.method, path: u.pathname + u.search, headers, body });
  const outHeaders = {};
  for (const [k, v] of Object.entries(r.headers)) outHeaders[k] = Array.isArray(v) ? v.join(', ') : String(v);
  return { status: r.status, headers: outHeaders, body: r.body };
}
