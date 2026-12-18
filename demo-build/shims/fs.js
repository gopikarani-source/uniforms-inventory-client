// Read-only virtual file system for the in-browser demo: the few files the server reads at run time
// (version, seed lists) are bundled; every write is ignored, nothing is ever stored.
import items from '../../server/seed/items.json';
import sites from '../../server/seed/sites.json';
import vendors from '../../server/seed/vendors.json';
import classification from '../../server/seed/classification.json';
import antigravity from '../../server/seed/antigravity.json';

export const DEMO_VERSION = '4.4.2-demo';
const FILES = {
  'package.json': () => JSON.stringify({ name: 'uniforms-inventory', version: DEMO_VERSION }),
  'seed/items.json': () => JSON.stringify(items),
  'seed/sites.json': () => JSON.stringify(sites),
  'seed/vendors.json': () => JSON.stringify(vendors),
  'seed/classification.json': () => JSON.stringify(classification),
  'seed/antigravity.json': () => JSON.stringify(antigravity),
};
const find = (p) => {
  const s = String(p).replace(/\\/g, '/');
  const k = Object.keys(FILES).find((f) => s === f || s.endsWith(`/${f}`));
  return k ? FILES[k] : null;
};
const enoent = (p) => Object.assign(new Error(`ENOENT: no such file, '${p}' (demo copy)`), { code: 'ENOENT' });

export function existsSync(p) {
  return !!find(p);
}
export function readFileSync(p, enc) {
  const f = find(p);
  if (!f) throw enoent(p);
  const text = f();
  return enc ? text : globalThis.Buffer.from(text, 'utf8');
}
export function writeFileSync() {}
export function mkdirSync() {}
export function renameSync() {}
export function unlinkSync() {}
export function readdirSync() {
  return [];
}
export function statSync(p) {
  if (!find(p)) throw enoent(p);
  return { isFile: () => true, isDirectory: () => false, size: 0, mtime: new Date() };
}
export function createReadStream(p) {
  throw enoent(p);
}
export function createWriteStream() {
  return { write() { return true; }, end() {}, on() { return this; }, once() { return this; } };
}
export const promises = {
  readFile: async (p, enc) => readFileSync(p, enc),
  writeFile: async () => {},
  mkdir: async () => {},
  readdir: async () => [],
  unlink: async () => {},
  stat: async (p) => statSync(p),
};
export default { existsSync, readFileSync, writeFileSync, mkdirSync, renameSync, unlinkSync, readdirSync, statSync, createReadStream, createWriteStream, promises };
