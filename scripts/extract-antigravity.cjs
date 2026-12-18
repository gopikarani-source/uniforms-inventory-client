// Reads Antigravity/js/data-seed.js (read only) and writes server/seed/antigravity.json.
// Run once: node scripts/extract-antigravity.cjs
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const src = path.join(root, 'Antigravity', 'js', 'data-seed.js');
const out = path.join(root, 'server', 'seed', 'antigravity.json');

const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(src, 'utf8'), sandbox);
const d = sandbox.window.UNIFORMS_SEED_DATA;
if (!d) throw new Error('UNIFORMS_SEED_DATA not found');

const data = {
  extractedAt: new Date().toISOString(),
  source: d.meta,
  catalog: d.catalogItems,
  skus: d.skus,
  customers: d.customers,
  sites: d.sites,
  opManagers: d.opManagers,
  vendors: d.vendors,
  history: { purchaseOrders: d.purchaseOrders, receipts: d.receipts, issues: d.issues, returns: d.returns },
};
fs.writeFileSync(out, JSON.stringify(data));
console.log(`Wrote ${out}: ${d.sites.length} sites, ${d.customers.length} customers, ${d.issues.length} issues, ${d.purchaseOrders.length} POs`);
