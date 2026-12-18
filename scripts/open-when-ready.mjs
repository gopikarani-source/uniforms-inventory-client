// Used by Start Uniforms.bat / start.sh. Waits until the app answers on /api/health, then opens it in the default
// browser, so the browser never shows "can't reach this page" while the server is still starting.
//   node scripts/open-when-ready.mjs [port]
import { spawn } from 'node:child_process';

const port = Number(process.argv[2] || process.env.PORT) || 3000;
const url = `http://localhost:${port}`;
const deadline = Date.now() + 180e3;

function open() {
  const [cmd, args] =
    process.platform === 'win32' ? ['cmd', ['/c', 'start', '""', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try {
    spawn(cmd, args, { stdio: 'ignore', detached: true, windowsHide: true, windowsVerbatimArguments: true }).unref();
  } catch {
    /* no browser: the launcher window shows the address */
  }
}

while (Date.now() < deadline) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/health`);
    if (r.ok) {
      open();
      process.exit(0);
    }
  } catch {
    /* not up yet */
  }
  await new Promise((res) => setTimeout(res, 500));
}
process.exit(1);
