// Structured logs. JSON lines on Azure (App Service log stream / Log Analytics), readable text locally.
import { config } from './config.js';

function write(level, msg, data = {}) {
  if (config.logFormat === 'json') {
    process.stdout.write(JSON.stringify({ t: new Date().toISOString(), level, msg, ...data }) + '\n');
  } else {
    const extra = Object.keys(data).length ? ' ' + JSON.stringify(data) : '';
    (level === 'error' ? console.error : console.log)(`  [${level}] ${msg}${extra}`);
  }
}
export const log = {
  info: (msg, data) => write('info', msg, data),
  warn: (msg, data) => write('warn', msg, data),
  error: (msg, data) => write('error', msg, data),
};
