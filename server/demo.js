// Sample transactions so the app can be reviewed before real data is entered.
// Everything created here is flagged demo:true and can be removed from Settings.
import { nextDocNo } from './store.js';
import { localDate } from './dates.js';

function rng(seed) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

const FIRST = ['Arun', 'Bala', 'Karthik', 'Murugan', 'Senthil', 'Vijay', 'Priya', 'Lakshmi', 'Divya', 'Ramesh', 'Suresh', 'Kavitha', 'Anitha', 'Mani', 'Ganesh', 'Selvi', 'Rajesh', 'Deepa', 'Kumar', 'Saravanan'];
const LAST = ['R', 'K', 'S', 'M', 'P', 'V', 'A', 'N'];

export function loadDemo(db, user) {
  const r = rng(42);
  const pick = (arr) => arr[Math.floor(r() * arr.length)];
  const now = new Date();
  const iso = (d) => localDate(d);
  const daysAgo = (n) => new Date(now.getTime() - n * 864e5);
  const stamp = new Date().toISOString();
  const activeItems = db.items.filter((i) => i.active !== false);
  // prefer sites that have contracts and budgets, so budgets and the dashboard have something to show
  const sites = db.sites.filter((s) => s.active !== false && s.name !== 'Head Office' && (s.contracts || []).some((c) => (c.monthlyBudget || 0) > 0)).slice(0, 30);

  // employees
  const emps = [];
  for (let i = 0; i < 24; i++) {
    const site = sites[i % 12];
    emps.push({
      id: `EDEMO${String(i + 1).padStart(2, '0')}`, employeeId: `E${1000 + i}`, name: `${FIRST[i % FIRST.length]} ${pick(LAST)}`,
      siteId: site.id, designation: pick(['Housekeeping', 'Security', 'Technician', 'Supervisor', 'Gardener']),
      gender: i % 4 === 3 ? 'Female' : 'Male', phone: '', active: true, demo: true,
    });
  }
  db.employees.push(...emps);

  const mk = (type, date, extra, lines) => {
    const m = {
      id: `M${Math.floor(r() * 1e9).toString(36)}${db.movements.length}`, docNo: nextDocNo(type, iso(date)), type, date: iso(date),
      lines, remarks: '', createdBy: user?.name || 'Demo', createdAt: stamp, updatedAt: stamp, demo: true, ...extra,
    };
    db.movements.push(m);
    return m;
  };
  const hierarchy = (site) => {
    const c = pick(site.contracts || []);
    return { customerCode: site.customerCode || '', contractCode: c?.code || '', opManager: c?.opManager || site.opManager || '' };
  };

  // opening stock 100 days ago
  mk('Adjustment', daysAgo(100), { status: 'Posted', reason: 'Opening stock', remarks: 'Demo opening stock' },
    activeItems.map((i) => ({ itemId: i.id, qty: Math.max(8, Math.round((i.reorderQty || 10) * (0.9 + r() * 0.8))), unitPrice: i.unitPrice || 0 })));

  // purchases, roughly every 3 weeks; the latest is still on order and one is partly received
  const vendors = db.vendors.filter((v) => v.active !== false);
  for (const d of [80, 58, 35, 12, 3]) {
    const cats = d % 2 ? ['Shirts', 'Pants', 'T-Shirts'] : ['Safety Shoes', 'Chudithar', 'Coats', 'Accessories'];
    const its = activeItems.filter((i) => cats.includes(i.category) && r() > 0.45);
    const lines = its.map((i) => ({ itemId: i.id, qty: Math.max(10, Math.round(((i.reorderQty || 10) * (0.6 + r())) / 10) * 10), unitPrice: i.unitPrice || 0 }));
    const receipts = [];
    let status = 'Ordered';
    if (d > 12) {
      const gd = iso(daysAgo(d - 2));
      receipts.push({ grnNo: nextDocNo('GRN', gd), date: gd, by: 'Demo', lines: lines.map((l) => ({ itemId: l.itemId, qty: l.qty })) });
      status = 'Received';
    } else if (d === 12) {
      const gd = iso(daysAgo(10));
      receipts.push({ grnNo: nextDocNo('GRN', gd), date: gd, by: 'Demo', lines: lines.map((l) => ({ itemId: l.itemId, qty: Math.round(l.qty / 2) })) });
      status = 'Partial';
    }
    mk('Purchase', daysAgo(d), {
      vendorId: pick(vendors).id, invoiceNo: `INV-${Math.floor(1000 + r() * 9000)}`, status, expectedDate: iso(daysAgo(d - 7)),
      receivedOn: status === 'Received' ? receipts[0].date : null, receipts,
    }, lines);
  }

  // deliveries
  const popular = activeItems.filter((i) => (i.reorderLevel || 0) >= 10);
  const sources = ['Mail', 'Mail', 'WhatsApp', 'Direct', 'Phone'];
  const modes = ['Courier', 'Courier', 'Porter', 'By Hand'];
  for (let d = 95; d >= 0; d--) {
    const day = daysAgo(d);
    if (day.getDay() === 0) continue;
    const n = r() < 0.5 ? 1 : r() < 0.8 ? 2 : 0;
    for (let k = 0; k < n; k++) {
      const site = pick(sites);
      const siteEmps = emps.filter((e) => e.siteId === site.id);
      const lines = [];
      const cnt = 2 + Math.floor(r() * 5);
      for (let j = 0; j < cnt; j++) {
        const it = pick(popular);
        if (lines.find((l) => l.itemId === it.id)) continue;
        lines.push({ itemId: it.id, qty: 1 + Math.floor(r() * 6), unitPrice: it.unitPrice || 0, employeeId: siteEmps.length && r() > 0.5 ? pick(siteEmps).id : null });
      }
      const status = d > 6 ? 'Delivered' : d > 2 ? pick(['Dispatched', 'Delivered']) : 'Pending';
      const mode = pick(modes);
      mk('Delivery', day, {
        siteId: site.id, ...hierarchy(site), requesterName: pick(FIRST), requesterRole: pick(['FM', 'Supervisor', 'Admin']), siteManager: site.siteManager || '', requestSource: pick(sources),
        deliveryMode: mode, courierId: mode === 'Courier' ? `CR${Math.floor(r() * 1e8)}` : '', porterCost: mode === 'Porter' ? 150 + Math.floor(r() * 4) * 50 : 0,
        status, deliveredOn: status === 'Delivered' ? iso(new Date(day.getTime() + 2 * 864e5)) : null,
      }, lines);
    }
  }

  // returns
  for (const d of [70, 44, 21, 9]) {
    const site = pick(sites);
    const its = [pick(popular), pick(popular)].filter((v, i, a) => a.indexOf(v) === i);
    mk('Return', daysAgo(d), {
      siteId: site.id, ...hierarchy(site), requesterName: pick(FIRST), siteManager: site.siteManager || '', condition: d === 21 ? 'Damaged' : 'Reusable',
      status: 'Received', reason: d === 21 ? 'Damaged in use' : 'Employee left',
    }, its.map((i) => ({ itemId: i.id, qty: 1 + Math.floor(r() * 3), unitPrice: i.unitPrice || 0 })));
  }

  // open requests (one partly fulfilled by a DC)
  db.requests ||= [];
  for (const [i, d] of [5, 2, 1].entries()) {
    const site = sites[i + 3];
    const lines = [pick(popular), pick(popular), pick(popular)].filter((v, j, a) => a.indexOf(v) === j).map((it) => ({ itemId: it.id, qty: 2 + Math.floor(r() * 5), unitPrice: it.unitPrice || 0 }));
    const req = {
      id: `RDEMO${i + 1}`, docNo: nextDocNo('Request', iso(daysAgo(d))), date: iso(daysAgo(d)), siteId: site.id, ...hierarchy(site),
      requesterName: pick(FIRST), requesterRole: 'FM', kind: 'Replenishment', history: [], channel: pick(['Mail', 'WhatsApp', 'Phone']), lines, remarks: '', createdBy: 'Demo', createdAt: stamp, updatedAt: stamp, demo: true,
    };
    db.requests.push(req);
    if (i === 0) {
      mk('Delivery', daysAgo(d - 1), {
        siteId: site.id, customerCode: req.customerCode, contractCode: req.contractCode, opManager: req.opManager, requestId: req.id, requesterName: req.requesterName,
        requestSource: req.channel, deliveryMode: 'By Hand', status: 'Delivered', deliveredOn: iso(daysAgo(d - 1)),
      }, lines.slice(0, 1).map((l) => ({ ...l, employeeId: null })));
    }
  }
}

export function removeDemo(db) {
  db.movements = db.movements.filter((m) => !m.demo);
  db.employees = db.employees.filter((e) => !e.demo);
  db.requests = (db.requests || []).filter((r) => !r.demo);
}
