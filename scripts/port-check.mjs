// Used by Start Uniforms.bat / start.sh. Finds the port to use, from PORT (default 3000) up to 10 ports higher.
// Prints "<port>" and exits 10 when Uniforms Inventory is already running there, 0 when the port is free to use,
// 1 when every port in the range is taken by other programs.   node scripts/port-check.mjs [startPort]
import net from 'node:net';

const start = Number(process.argv[2] || process.env.PORT) || 3000;

async function isOurs(port) {
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 1500);
    const r = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: ctl.signal });
    clearTimeout(t);
    const j = await r.json();
    return Boolean(j && j.ok && j.schema && j.version && j.storage);
  } catch {
    return false;
  }
}

// something answers on the port (on Windows a second program can bind the same port on another address)
function isListening(port) {
  return new Promise((resolve) => {
    const c = net.connect({ port, host: '127.0.0.1' });
    c.setTimeout(1000);
    c.once('connect', () => (c.destroy(), resolve(true)));
    c.once('timeout', () => (c.destroy(), resolve(false)));
    c.once('error', () => resolve(false));
  });
}

async function isFree(port) {
  if (await isListening(port)) return false;
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once('error', () => resolve(false));
    s.once('listening', () => s.close(() => resolve(true)));
    s.listen(port);
  });
}

for (let port = start; port <= start + 10; port++) {
  if (await isOurs(port)) {
    console.log(port);
    process.exit(10);
  }
  if (await isFree(port)) {
    console.log(port);
    process.exit(0);
  }
}
console.log(start);
process.exit(1);
