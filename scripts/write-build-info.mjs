// Writes dist/build-info.json so Start Uniforms.bat can tell whether the web build matches package.json.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
fs.writeFileSync(path.join(root, 'dist', 'build-info.json'), JSON.stringify({ version, builtAt: new Date().toISOString() }) + '\n');
console.log(`dist/build-info.json: v${version}`);
