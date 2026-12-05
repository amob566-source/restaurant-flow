// End-to-end API test. Starts its own server on port 3199 with a throwaway data folder (.test-data/),
// runs the main flows, then deletes the folder. Your real demo data is not touched.
// Run: npm test
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PORT = 3199;
const BASE = `http://127.0.0.1:${PORT}`;
let passed = 0;
let failed = 0;

function check(name, cond, extra) {
  if (cond) { passed += 1; console.log('  ok   ' + name); }
  else { failed += 1; console.log('  FAIL ' + name + (extra ? ' — ' + JSON.stringify(extra).slice(0, 300) : '')); }
}
async function call(method, p, body) {
  const res = await fetch(BASE + p, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch { /* none */ }
  return { status: res.status, data: data || {} };
}
let n = 0;
const rid = () => 'test-req-' + (++n) + '-' + Date.now();

async function startServer(dataDir, env) {
  fs.rmSync(dataDir, { recursive: true, force: true });
  const child = spawn(process.execPath, ['server.js'], {
    cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), DATA_DIR: dataDir, STAFF_PIN: '' }, env), stdio: ['ignore', 'pipe', 'pipe'],
  });
  let errOut = '';
  child.stderr.on('data', (d) => { errOut += d; });
  for (let i = 0; i < 50; i++) {
    try { await fetch(BASE + '/api/session'); return child; } catch { await new Promise((r) => setTimeout(r, 100)); }
  }
  child.kill();
  throw new Error('Server did not start: ' + errOut);
}

async function mainFlow() {
  console.log('Noodle demo: guest + server ordering, kitchen, pass, bill');
  const menu = (await call('GET', '/api/menu')).data;
  check('menu has option groups and stations', menu.modifierGroups.length >= 5 && menu.stations.length === 4);
  check('dishes carry allergens and kcal', menu.items.every((i) => Array.isArray(i.allergens) && Number.isInteger(i.kcal)));

  const ramen = { menuItemId: 'item-nb-chilliramen', quantity: 1, note: '', options: ['o-hot', 'o-egg'] };
  let r = await call('POST', '/api/orders', { tableId: 'T01', clientRequestId: rid(), items: [ramen] });
  check('guest order without allergy answer is refused', r.status === 400 && r.data.code === 'ALLERGY_REQUIRED', r.data);

  r = await call('POST', '/api/orders', { tableId: 'T01', clientRequestId: rid(), allergy: { hasAllergy: false }, items: [{ menuItemId: 'item-nb-chilliramen', quantity: 1 }] });
  check('missing required option (spice level) is refused', r.status === 400 && r.data.code === 'OPTIONS', r.data);

  r = await call('POST', '/api/orders', { tableId: 'T01', clientRequestId: rid(), allergy: { hasAllergy: true }, items: [ramen] });
  check('"yes, allergy" without details is refused', r.status === 400 && r.data.code === 'ALLERGY_DETAIL', r.data);

  const req1 = rid();
  r = await call('POST', '/api/orders', { tableId: 'T01', clientRequestId: req1, allergy: { hasAllergy: false },
    items: [Object.assign({ priceInMinorUnits: 1 }, ramen), { menuItemId: 'item-nb-juice', quantity: 2, options: ['o-no-ice'] }] });
  check('guest order placed', r.status === 201, r.data);
  const o1 = r.data.order;
  check('price comes from server, options add to price', o1.items[0].unitPriceSnapshot === 1595 && o1.totalInMinorUnits === 1595 + 900, o1 && o1.totalInMinorUnits);
  check('guest order waits for a server check', o1.status === 'new');
  r = await call('POST', '/api/orders', { tableId: 'T01', clientRequestId: req1, items: [ramen] });
  check('same request id returns the same order', r.status === 200 && r.data.order.id === o1.id);

  r = await call('GET', '/api/tables/T01');
  check('table shows an open bill', r.data.visitOpen === true && r.data.allergyAsked === true);

  r = await call('POST', '/api/orders', { tableId: 'T01', clientRequestId: rid(), allergy: { hasAllergy: true, allergens: ['peanuts', 'bogus'], note: 'severe' },
    items: [{ menuItemId: 'item-nb-gyoza', quantity: 1, options: ['o-dip-chilli'] }] });
  check('second guest adds an allergy', r.status === 201);
  const o2 = r.data.order;
  check('both rounds share one bill', o2.visitId === o1.visitId && o2.round === 2);

  r = await call('POST', '/api/orders', { tableId: 'T01', clientRequestId: rid(), items: [{ menuItemId: 'item-nb-cheesecake', quantity: 1 }] });
  check('sold-out dish refused', r.status === 400 && r.data.code === 'SOLD_OUT');

  let st = (await call('GET', '/api/staff/state')).data;
  let v = st.visits.find((x) => x.id === o1.visitId);
  check('staff see the allergy on the table', v.allergy.hasAllergy && v.allergy.allergens.join() === 'peanuts' && v.allergy.note === 'severe', v.allergy);
  check('two guest orders to check', v.totals.toCheck === 2);

  r = await call('POST', `/api/staff/orders/${o1.id}/lines/${o1.items[0].id}`, { action: 'ready' });
  check('kitchen cannot cook an unchecked order', r.status === 409);
  r = await call('POST', `/api/staff/orders/${o1.id}/status`, { status: 'accepted' });
  check('server sends guest order to kitchen', r.status === 200 && r.data.order.status === 'accepted');
  check('kitchen ticket carries the table allergy', r.data.order.allergy.hasAllergy === true);
  await call('POST', `/api/staff/orders/${o2.id}/status`, { status: 'accepted' });

  r = await call('POST', `/api/staff/orders/${o1.id}/bump`, { station: 'wok' });
  check('wok bump marks only wok dishes ready', r.status === 200 && r.data.order.items[0].status === 'ready' && r.data.order.items[1].status === 'todo' && r.data.order.status === 'preparing', r.data.order && r.data.order.items.map((i) => i.status));
  r = await call('POST', `/api/staff/orders/${o1.id}/bump`, { station: 'wok' });
  check('second bump with nothing left is refused', r.status === 409);
  r = await call('POST', `/api/staff/orders/${o1.id}/bump`, { station: 'bar' });
  check('all dishes ready -> order ready', r.data.order.status === 'ready');
  r = await call('POST', `/api/staff/orders/${o1.id}/lines/${o1.items[0].id}`, { action: 'served' });
  check('serve one dish', r.data.order.items[0].status === 'served' && r.data.order.status === 'ready');

  r = await call('POST', `/api/staff/orders/${o2.id}/lines/${o2.items[0].id}`, { action: 'void' });
  check('removing a dish needs a reason', r.status === 409);
  r = await call('POST', `/api/staff/orders/${o2.id}/lines/${o2.items[0].id}`, { action: 'void', reason: 'Guest changed mind' });
  check('removed dish leaves the bill', r.data.order.status === 'cancelled' && r.data.order.totalInMinorUnits === 0, r.data.order && r.data.order.status);

  r = await call('GET', '/api/orders/' + o1.id);
  check('guest sees the whole table bill', r.data.visit && r.data.visit.orders.length === 2 && r.data.visit.total === 2495, r.data.visit && r.data.visit.total);

  r = await call('POST', '/api/tables/T01/requests', { type: 'bill' });
  await call('POST', '/api/tables/T01/requests', { type: 'bill' });
  st = (await call('GET', '/api/staff/state')).data;
  check('bill request appears once', st.requests.filter((x) => x.tableId === 'T01' && x.type === 'bill').length === 1);
  r = await call('POST', '/api/tables/T01/requests', { type: 'pizza' });
  check('unknown request refused', r.status === 400);

  r = await call('POST', `/api/staff/visits/${o1.visitId}/payments`, { amountInMinorUnits: 999999, method: 'card' });
  check('overpayment refused', r.status === 400);
  r = await call('POST', `/api/staff/visits/${o1.visitId}/payments`, { amountInMinorUnits: 1000, tipInMinorUnits: 100, method: 'card' });
  check('split payment recorded', r.status === 201 && r.data.totals.remaining === 1495, r.data);

  // guest pays from their phone (demo mode: nothing is charged)
  r = await call('POST', `/api/staff/visits/${o1.visitId}/payments`, { amountInMinorUnits: 100, method: 'online' });
  check('staff cannot record an "online" payment by hand', r.status === 400);
  const payReq = rid();
  r = await call('POST', '/api/orders/' + o1.id + '/pay', { amountInMinorUnits: 500, tipInMinorUnits: 50, clientRequestId: payReq, method: 'cash' });
  check('guest pays part of the bill online', r.status === 201 && /^DEMO-[0-9A-F]{6}$/.test(r.data.payment.ref) && r.data.visit.remaining === 995, r.data);
  const ref1 = r.data.payment && r.data.payment.ref;
  r = await call('POST', '/api/orders/' + o1.id + '/pay', { amountInMinorUnits: 500, tipInMinorUnits: 50, clientRequestId: payReq });
  check('retrying the same payment does not pay twice', r.status === 200 && r.data.payment.ref === ref1 && r.data.visit.remaining === 995, r.data);
  r = await call('POST', '/api/orders/' + o1.id + '/pay', { amountInMinorUnits: 996, clientRequestId: rid() });
  check('guest cannot pay more than is left', r.status === 400);
  st = (await call('GET', '/api/staff/state')).data;
  const vOnline = st.visits.find((x) => x.id === o1.visitId);
  const onlinePay = vOnline.payments.find((x) => x.method === 'online');
  check('staff see the online payment and an alert', onlinePay && onlinePay.demo === true && st.requests.some((x) => x.type === 'paid' && x.visitId === o1.visitId));
  r = await call('POST', `/api/staff/visits/${o1.visitId}/payments/${onlinePay.id}/void`, {});
  check('staff can refund an online payment', r.status === 200);
  r = await call('POST', '/api/tables/T01/requests', { type: 'paid' });
  check('guests cannot fake a "paid" alert', r.status === 400);
  r = await call('POST', `/api/staff/visits/${o1.visitId}/close`, {});
  check('cannot close a part-paid bill', r.status === 409 && r.data.code === 'NOT_PAID');
  r = await call('POST', `/api/staff/visits/${o1.visitId}/payments`, { amountInMinorUnits: 1495, method: 'cash' });
  const payId = r.data.visit.payments[2].id;
  r = await call('POST', `/api/staff/visits/${o1.visitId}/payments/${payId}/void`, {});
  check('a payment can be undone', r.status === 200 && r.data.visit.payments[2].voided === true);
  await call('POST', `/api/staff/visits/${o1.visitId}/payments`, { amountInMinorUnits: 1495, method: 'cash' });
  r = await call('POST', `/api/staff/visits/${o1.visitId}/close`, {});
  check('paid bill closes', r.status === 200 && r.data.visit.status === 'closed');
  st = (await call('GET', '/api/staff/state')).data;
  check('closing clears the table and its requests', !st.visits.some((x) => x.tableId === 'T01') && !st.requests.some((x) => x.tableId === 'T01'));
  r = await call('GET', '/api/tables/T01');
  check('next guests start a new bill', r.data.visitOpen === false);
  r = await call('POST', '/api/orders/' + o1.id + '/pay', { amountInMinorUnits: 100, clientRequestId: rid() });
  check('a closed bill cannot be paid', r.status === 409);

  r = await call('POST', '/api/orders', { tableId: 'T02', clientRequestId: rid(), allergy: { hasAllergy: false }, items: [{ menuItemId: 'item-nb-juice', quantity: 1, options: ['o-no-ice'] }] });
  r = await call('POST', '/api/orders/' + r.data.order.id + '/pay', { amountInMinorUnits: 100, clientRequestId: rid() });
  check('guest cannot pay before a server checks the order', r.status === 409 && r.data.code === 'TO_CHECK', r.data);
  await call('PUT', '/api/admin/settings', { restaurantName: 'Test', onlinePayment: 'off' });
  r = await call('POST', '/api/orders/' + o1.id + '/pay', { amountInMinorUnits: 100, clientRequestId: rid() });
  check('paying by phone can be switched off', r.status === 403);
  await call('PUT', '/api/admin/settings', { restaurantName: 'Noodle Bench (demo)', onlinePayment: 'demo' });

  console.log('Server ordering and takeaway');
  r = await call('POST', '/api/staff/visits', { tableId: 'T04', allergy: { hasAllergy: false } });
  check('seating a table needs the number of people', r.status === 400);
  r = await call('POST', '/api/staff/visits', { tableId: 'T04', covers: 3 });
  check('seating a table needs the allergy answer', r.status === 400 && r.data.code === 'ALLERGY_REQUIRED');
  r = await call('POST', '/api/staff/visits', { tableId: 'T04', covers: 3, allergy: { hasAllergy: true, allergens: ['milk'] } });
  check('server seats a table', r.status === 201 && r.data.visit.covers === 3);
  const v4 = r.data.visit;
  r = await call('POST', '/api/staff/orders', { visitId: v4.id, clientRequestId: rid(), takenBy: 'Sam',
    items: [{ menuItemId: 'item-nb-katsu', quantity: 2, options: ['o-sauce-side', 'o-swap-noodles'], note: 'extra napkins' }] });
  check('server order goes straight to the kitchen', r.status === 201 && r.data.order.status === 'accepted' && r.data.order.source === 'server');
  check('option allergens are added to the dish', r.data.order.items[0].allergensSnapshot.includes('eggs') && r.data.order.items[0].unitPriceSnapshot === 1495);
  r = await call('POST', '/api/staff/visits', { covers: '', allergy: { hasAllergy: false } });
  check('takeaway opens without a table', r.status === 201 && r.data.visit.tableId === null);
  r = await call('POST', '/api/staff/orders', { visitId: r.data.visit.id, clientRequestId: rid(), items: [{ menuItemId: 'item-nb-water', quantity: 1 }] });
  check('takeaway order marked as counter', r.data.order.source === 'counter');

  console.log('Admin');
  r = await call('GET', '/api/menu');
  const st0 = r.data.stations;
  r = await call('PUT', '/api/admin/stations', { stations: st0.filter((x) => x.id !== 'wok') });
  check('a kitchen section with dishes cannot be removed', r.status === 409, r.data);
  r = await call('PUT', '/api/admin/stations', { stations: st0.map((x) => (x.id === 'bar' ? { id: 'bar', name: 'drinks bar' } : x)).concat([{ name: 'Pastry' }]) });
  const pastry = r.data.stations && r.data.stations.find((x) => x.name === 'Pastry');
  check('sections can be renamed and added', r.status === 200 && r.data.stations.find((x) => x.id === 'bar').name === 'drinks bar' && pastry && pastry.id === 'pastry', r.data);
  r = await call('PUT', '/api/admin/stations', { stations: st0.concat([{ name: 'WOK & noodles' }]) });
  check('duplicate section names refused', r.status === 400);
  r = await call('PUT', '/api/admin/stations', { stations: st0 });
  check('an unused section can be removed', r.status === 200 && r.data.stations.length === st0.length);
  r = await call('POST', '/api/admin/modifier-groups', { name: 'size', min: 1, max: 1, options: [{ name: 'regular', priceDelta: 0 }, { name: 'large', priceDelta: 150 }] });
  check('option group created', r.status === 201 && r.data.group.options.length === 2);
  r = await call('POST', '/api/admin/modifier-groups', { name: 'bad', min: 3, max: 1, options: [{ name: 'x' }] });
  check('bad option group refused', r.status === 400);
  r = await call('POST', '/api/admin/items', { name: 'test dish', categoryId: 'cat-small', priceInMinorUnits: 500, station: 'grill', allergens: null, kcal: '' });
  check('dish without allergen info is stored as "not entered"', r.status === 201 && r.data.item.allergens === null && r.data.item.kcal === null);
  r = await call('POST', '/api/admin/items', { name: 'x', categoryId: 'cat-small', priceInMinorUnits: 500, station: 'nowhere' });
  check('dish needs a real station', r.status === 400);
  r = await call('GET', '/../server.js');
  check('path traversal blocked', r.status !== 200);
}

async function migrationFlow() {
  console.log('Old data file is upgraded (classic demo)');
  const src = path.join(ROOT, 'data', 'db.json');
  if (!fs.existsSync(src)) { console.log('  skip (no data/db.json)'); return; }
  const dir = path.join(ROOT, '.test-data-classic');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(src, path.join(dir, 'db.json'));
  const child = spawn(process.execPath, ['server.js'], {
    cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), DATA_DIR: dir, SEED_FILE: 'seed/seed.json', THEME: 'classic', STAFF_PIN: '' }), stdio: 'ignore',
  });
  try {
    for (let i = 0; i < 50; i++) { try { await fetch(BASE + '/api/session'); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
    const m = (await call('GET', '/api/menu')).data;
    check('old menu loads with stations', m.items.length > 0 && m.stations.length >= 1 && m.items.every((i) => i.station));
    const r = await call('POST', '/api/orders', { tableId: 'T02', clientRequestId: rid(), allergy: { hasAllergy: false }, items: [{ menuItemId: m.items[0].id, quantity: 1 }] });
    check('old demo still takes orders', r.status === 201, r.data);
  } finally { child.kill(); fs.rmSync(dir, { recursive: true, force: true }); }
}

(async () => {
  const dir = path.join(ROOT, '.test-data');
  let child;
  try {
    child = await startServer(dir, { SEED_FILE: 'seed/noodle.json' });
    await mainFlow();
  } catch (err) {
    failed += 1; console.error(err);
  } finally {
    if (child) child.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
  await new Promise((r) => setTimeout(r, 300));
  try { await migrationFlow(); } catch (err) { failed += 1; console.error(err); }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
