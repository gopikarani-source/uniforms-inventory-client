// Used by Start Uniforms.bat. Exit code: 0 ready, 2 needs npm install, 3 needs a web build.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const missing = Object.keys(pkg.dependencies).filter((d) => !fs.existsSync(path.join(root, 'node_modules', d, 'package.json')));
if (missing.length) {
  console.log(`Missing packages: ${missing.join(', ')}`);
  process.exit(2);
}
let built = null;
try {
  built = JSON.parse(fs.readFileSync(path.join(root, 'dist', 'build-info.json'), 'utf8')).version;
} catch {
  /* no build yet */
}
if (built !== pkg.version) {
  console.log(built ? `Web build is v${built}, app is v${pkg.version}.` : 'No web build yet.');
  process.exit(3);
}
process.exit(0);
