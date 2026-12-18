// Minimal posix path for the in-browser demo.
const norm = (p) => {
  const abs = p.startsWith('/');
  const out = [];
  for (const s of p.split('/')) {
    if (!s || s === '.') continue;
    if (s === '..') {
      if (out.length && out[out.length - 1] !== '..') out.pop();
      else if (!abs) out.push('..');
    } else out.push(s);
  }
  return (abs ? '/' : '') + out.join('/') || (abs ? '/' : '.');
};
const fix = (p) => String(p ?? '').replace(/\\/g, '/');
export const sep = '/';
export const delimiter = ':';
export const normalize = (p) => norm(fix(p));
export const join = (...parts) => norm(parts.map(fix).filter(Boolean).join('/'));
export const resolve = (...parts) => {
  let r = '';
  for (const p of parts.map(fix)) r = p.startsWith('/') ? p : `${r}/${p}`;
  return norm(r.startsWith('/') ? r : `/${r}`);
};
export const dirname = (p) => {
  const s = fix(p).replace(/\/+$/, '');
  const i = s.lastIndexOf('/');
  return i < 0 ? '.' : i === 0 ? '/' : s.slice(0, i);
};
export const basename = (p, ext) => {
  const b = fix(p).replace(/\/+$/, '').split('/').pop() || '';
  return ext && b.endsWith(ext) ? b.slice(0, -ext.length) : b;
};
export const extname = (p) => {
  const b = basename(p);
  const i = b.lastIndexOf('.');
  return i > 0 ? b.slice(i) : '';
};
export const isAbsolute = (p) => fix(p).startsWith('/');
export const relative = (a, b) => b;
export const parse = (p) => ({ root: isAbsolute(p) ? '/' : '', dir: dirname(p), base: basename(p), ext: extname(p), name: basename(p, extname(p)) });
const path = { sep, delimiter, normalize, join, resolve, dirname, basename, extname, isAbsolute, relative, parse };
path.posix = path;
path.win32 = path;
export const posix = path;
export default path;
