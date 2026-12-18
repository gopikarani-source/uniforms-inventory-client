// Node globals the server code expects, for the in-browser demo.
import { Buffer } from 'buffer';

const g = globalThis;
if (!g.Buffer) g.Buffer = Buffer;
if (!g.process || !g.process.versions) {
  g.process = {
    env: {},
    argv: [],
    platform: 'browser',
    version: 'v20.0.0',
    versions: {},
    exit() {},
    on() {},
    once() {},
    off() {},
    cwd: () => '/',
    nextTick: (fn, ...a) => Promise.resolve().then(() => fn(...a)),
    stdout: { write() {} },
    stderr: { write() {} },
    memoryUsage: () => ({ rss: 0, heapUsed: 0, heapTotal: 0 }),
    uptime: () => performance.now() / 1000,
    hrtime: Object.assign(() => [0, 0], { bigint: () => BigInt(Math.round(performance.now() * 1e6)) }),
  };
}
if (!g.setImmediate) g.setImmediate = (fn, ...a) => setTimeout(fn, 0, ...a);
if (!g.clearImmediate) g.clearImmediate = (t) => clearTimeout(t);
if (!g.global) g.global = g;
