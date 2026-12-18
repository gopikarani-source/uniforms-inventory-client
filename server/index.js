// Local / long-running server: `node server/index.js` (Start Uniforms.bat). Serves the built web app and the API.
// In the cloud the same API runs as Azure Static Web Apps managed Functions (see api/).
import { config, VERSION } from './config.js';
import { log } from './log.js';
import * as store from './store.js';

await store.init();
await store.dailyBackup();
const { app, dailyJob } = await import('./app.js');

const tick = () => dailyJob().catch((e) => log.error('daily job failed', { error: String(e.message || e) }));
setInterval(tick, 60e3).unref();
setTimeout(tick, 5e3).unref();

const server = app.listen(config.port, () => {
  log.info(`Uniforms Inventory v${VERSION} is running at http://localhost:${config.port}`, { storage: store.driverName(), data: store.DATA_DIR(), auth: config.authMode, mail: config.mailProvider });
});
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    log.error(`Port ${config.port} is already used by another program. Close it, or start the app with another port (set PORT=3001).`);
  } else {
    log.error('server failed to start', { error: String(e.message || e) });
  }
  process.exit(1);
});

// graceful shutdown: stop taking requests, write anything pending, exit
let stopping = false;
async function shutdown(sig) {
  if (stopping) return;
  stopping = true;
  log.info(`received ${sig}, shutting down`);
  server.close();
  const force = setTimeout(() => process.exit(1), 15000);
  try {
    await store.flush();
  } catch (e) {
    log.error('flush on shutdown failed', { error: String(e.message || e) });
  }
  clearTimeout(force);
  process.exit(0);
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
