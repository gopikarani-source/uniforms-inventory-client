// Prepares the Static Web Apps deployment (run by the GitHub workflow after `npm run build`):
//   api/server/        copy of server/ (the same API code the local server runs)
//   api/package.json   runtime dependencies + the app version
//   checks dist/staticwebapp.config.json fits the Static Web Apps FREE plan (no custom identity provider)
// Then the workflow runs `npm install --omit=dev` in api/, checks the total size (250 MB limit) and deploys dist/ + api/.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const RUNTIME = ['express', 'exceljs', 'pdfkit', '@azure/identity'];

const dest = path.join(root, 'api', 'server');
fs.rmSync(dest, { recursive: true, force: true });
fs.cpSync(path.join(root, 'server'), dest, { recursive: true, filter: (src) => !src.includes(`${path.sep}node_modules`) });

const apiPkg = {
  name: 'uniforms-inventory-api',
  version: pkg.version,
  private: true,
  type: 'module',
  main: 'src/functions/*.js',
  engines: { node: '>=20' },
  dependencies: { '@azure/functions': '^4.5.0', ...Object.fromEntries(RUNTIME.map((d) => [d, pkg.dependencies[d]])) },
};
fs.writeFileSync(path.join(root, 'api', 'package.json'), JSON.stringify(apiPkg, null, 2) + '\n');

// Free plan: staticwebapp.config.json must not have a custom identity provider (that needs the Standard plan).
const swa = path.join(root, 'dist', 'staticwebapp.config.json');
if (fs.existsSync(swa) && JSON.parse(fs.readFileSync(swa, 'utf8')).auth?.identityProviders) {
  console.error('dist/staticwebapp.config.json has auth.identityProviders: custom sign-in providers need the Standard plan. Remove it for the Free plan.');
  process.exit(1);
}

// Free plan limit: 250 MB for the whole app (static files + api). Warn early.
const size = (p) => (fs.statSync(p).isDirectory() ? fs.readdirSync(p).reduce((s, f) => s + size(path.join(p, f)), 0) : fs.statSync(p).size);
const distMb = fs.existsSync(path.join(root, 'dist')) ? size(path.join(root, 'dist')) / 1048576 : 0;
const apiMb = size(path.join(root, 'api')) / 1048576;
console.log(`api/ prepared for v${pkg.version}. dist ${distMb.toFixed(1)} MB, api (before npm install) ${apiMb.toFixed(1)} MB; Free plan limit 250 MB in total.`);
