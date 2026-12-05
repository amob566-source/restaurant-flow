// RestaurantFlow server. Node built-ins only: no npm install, no build step.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const DEFAULTS = require('./server/defaults');
const store = require('./server/store');
const orders = require('./server/orders');
const visits = require('./server/visits');
const menu = require('./server/menu');
const Rules = require('./shared/status');
const Money = require('./shared/money');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const STAFF_PIN = (process.env.STAFF_PIN || '').trim();
const DEMO_MODE = !STAFF_PIN;
const PUBLIC_BASE_URL = (process.env.PUBLIC_BASE_URL || '').replace(/\/+$/, '');
const POLL_TIMEOUT_MS = 25000;
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_BODY = 64 * 1024;

// Look: THEME=classic (default) = the teal look. THEME=noodle adds public/css/theme-noodle.css to every page.
const THEME_ENV = process.env.THEME === undefined ? DEFAULTS.theme : process.env.THEME;
const THEME = /^[a-z0-9-]+$/.test(THEME_ENV) && THEME_ENV !== 'classic' ? THEME_ENV : '';
const THEME_HEAD = THEME
  ? `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wght@400;500;600;700;800&display=swap">\n<link rel="stylesheet" href="/css/theme-${THEME}.css">\n</head>`
  : '';
const PUBLIC_DIR = path.join(__dirname, 'public');
const SHARED_DIR = path.join(__dirname, 'shared');

store.load();

// ---------- staff sessions (in memory; restart = sign in again) ----------
const sessions = new Map(); // token -> expiresAt
const loginAttempts = new Map(); // ip -> { count, resetAt }

function parseCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach((p) => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}
function isStaff(req) {
  if (DEMO_MODE) return true;
  const token = parseCookies(req).rf_staff;
  if (!token) return false;
  const exp = sessions.get(token);
  if (!exp || exp < Date.now()) { sessions.delete(token); return false; }
  return true;
}
function pinMatches(pin) {
  const a = crypto.createHash('sha256').update(String(pin || '')).digest();
  const b = crypto.createHash('sha256').update(STAFF_PIN).digest();
  return crypto.timingSafeEqual(a, b);
}

// ---------- helpers ----------
function send(res, status, body, headers) {
  const data = JSON.stringify(body);
  res.writeHead(status, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  }, headers || {}));
  res.end(data);
}
function fail(res, status, message, extra) {
  send(res, status, Object.assign({ error: message }, extra || {}));
}
function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(Object.assign(new Error('Request too large.'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        const v = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(v && typeof v === 'object' ? v : {});
      } catch { reject(Object.assign(new Error('Invalid JSON.'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}
function nowIso() { return new Date().toISOString(); }

function lanUrls() {
  const urls = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family === 'IPv4' && !a.internal) urls.push(`http://${a.address}:${PORT}`);
    }
  }
  return urls;
}

// Everything the staff, pass and kitchen screens need, in one feed.
function staffState(scope) {
  const db = store.getDb();
  let vs;
  if (scope === 'recent') {
    vs = db.visits.filter((v) => v.status === 'closed').sort((a, b) => b.closedAt.localeCompare(a.closedAt)).slice(0, 30);
  } else {
    vs = db.visits.filter((v) => v.status === 'open');
  }
  const ids = new Set(vs.map((v) => v.id));
  return {
    version: store.getVersion(),
    serverTime: nowIso(),
    tables: db.tables,
    visits: vs.map((v) => Object.assign({}, v, { totals: visits.totals(db, v) })),
    orders: db.orders.filter((o) => ids.has(o.visitId) || (scope !== 'recent' && !o.visitId && Rules.isActive(o.status))),
    requests: db.requests.filter((r) => !r.resolvedAt),
    menu: menu.sortedMenu(db),
  };
}

// ---------- static files ----------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
};
const PAGE_ROUTES = {
  '/': 'index.html',
  '/menu': 'menu.html',
  '/order': 'order.html',
  '/staff': 'staff.html',
  '/kitchen': 'kitchen.html',
  '/admin': 'admin.html',
};
const CSP = [
  "default-src 'self'",
  "script-src 'self' https://cdn.jsdelivr.net",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
].join('; ');

function serveStatic(req, res, pathname) {
  let baseDir = PUBLIC_DIR;
  let rel;
  if (PAGE_ROUTES[pathname]) rel = PAGE_ROUTES[pathname];
  else if (pathname.startsWith('/shared/')) { baseDir = SHARED_DIR; rel = pathname.slice('/shared/'.length); }
  else rel = pathname.slice(1);

  const file = path.resolve(baseDir, rel);
  if (!file.startsWith(baseDir + path.sep)) { res.writeHead(403); return res.end('Forbidden'); }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end('<!doctype html><meta charset="utf-8"><title>Not found</title><p style="font-family:sans-serif;padding:2rem">Page not found. <a href="/">Go to start</a></p>');
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      // Pictures are cached for an hour so menus and live order screens don't fetch them again and again.
      'Cache-Control': ['.jpg', '.svg'].includes(path.extname(file)) ? 'public, max-age=3600' : 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'Content-Security-Policy': CSP,
    });
    res.end(THEME && path.extname(file) === '.html' ? data.toString('utf8').replace('</head>', THEME_HEAD) : data);
  });
}

// ---------- API ----------
const UUID = '([0-9a-f-]{36})';
function route(p, re) { return p.match(new RegExp('^' + re + '$')); }

async function handleApi(req, res, url) {
  const db = store.getDb();
  const p = url.pathname;
  const m = req.method;
  let match;

  // --- public ---
  if (m === 'GET' && p === '/api/session') {
    return send(res, 200, { demoMode: DEMO_MODE, staff: isStaff(req), restaurantName: db.settings.restaurantName });
  }
  if (m === 'POST' && p === '/api/login') {
    if (DEMO_MODE) return send(res, 200, { ok: true });
    const ip = req.socket.remoteAddress || 'x';
    const rec = loginAttempts.get(ip) || { count: 0, resetAt: Date.now() + 15 * 60 * 1000 };
    if (rec.resetAt < Date.now()) { rec.count = 0; rec.resetAt = Date.now() + 15 * 60 * 1000; }
    if (rec.count >= 10) return fail(res, 429, 'Too many attempts. Wait 15 minutes and try again.');
    const body = await readJson(req);
    if (!pinMatches(body.pin)) {
      rec.count += 1; loginAttempts.set(ip, rec);
      return fail(res, 401, 'Wrong PIN.');
    }
    loginAttempts.delete(ip);
    const token = crypto.randomBytes(32).toString('hex');
    sessions.set(token, Date.now() + SESSION_TTL_MS);
    return send(res, 200, { ok: true }, {
      'Set-Cookie': `rf_staff=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_TTL_MS / 1000}`,
    });
  }
  if (m === 'POST' && p === '/api/logout') {
    const token = parseCookies(req).rf_staff;
    if (token) sessions.delete(token);
    return send(res, 200, { ok: true }, { 'Set-Cookie': 'rf_staff=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' });
  }
  if (m === 'GET' && p === '/api/menu') {
    return send(res, 200, Object.assign({ restaurantName: db.settings.restaurantName }, menu.sortedMenu(db)));
  }
  if (m === 'GET' && (match = route(p, '/api/tables/([^/]+)'))) {
    const t = db.tables.find((x) => x.id === decodeURIComponent(match[1]).toUpperCase());
    if (!t) return fail(res, 404, 'This table code is not recognised. Please ask a member of staff.');
    const v = visits.findOpen(db, t.id);
    return send(res, 200, { id: t.id, displayName: t.displayName, active: t.active, visitOpen: !!v, allergyAsked: !!(v && v.allergy.asked) });
  }
  if (m === 'POST' && (match = route(p, '/api/tables/([^/]+)/requests'))) {
    const t = db.tables.find((x) => x.id === decodeURIComponent(match[1]).toUpperCase());
    if (!t || !t.active) return fail(res, 404, 'This table is not recognised. Please wave to a member of staff.');
    const body = await readJson(req);
    if (!Rules.GUEST_REQUEST_TYPES.includes(body.type)) return fail(res, 400, 'Unknown request.');
    let r = db.requests.find((x) => !x.resolvedAt && x.tableId === t.id && x.type === body.type);
    if (!r) {
      const v = visits.findOpen(db, t.id);
      r = { id: crypto.randomUUID(), tableId: t.id, tableName: t.displayName, visitId: v ? v.id : null, type: body.type, at: nowIso(), resolvedAt: null };
      db.requests.push(r);
      store.commit();
    }
    return send(res, 200, { request: { type: r.type, at: r.at } });
  }
  if (m === 'POST' && p === '/api/orders') {
    return guestOrder(res, await readJson(req));
  }
  if (m === 'POST' && (match = route(p, '/api/orders/' + UUID + '/pay'))) {
    return guestPay(res, match[1], await readJson(req));
  }
  if (m === 'GET' && (match = route(p, '/api/orders/' + UUID))) {
    const since = Number(url.searchParams.get('since')) || 0;
    if (since) await store.waitForChange(since, POLL_TIMEOUT_MS);
    const d = store.getDb();
    const o = d.orders.find((x) => x.id === match[1]);
    if (!o) return fail(res, 404, 'Order not found.');
    const v = o.visitId && d.visits.find((x) => x.id === o.visitId);
    return send(res, 200, {
      version: store.getVersion(),
      order: orders.publicView(o),
      visit: v ? visits.publicVisit(d, v) : null,
      serviceNote: d.settings.serviceNote || '',
    });
  }

  // --- staff only below ---
  if (!p.startsWith('/api/staff/') && !p.startsWith('/api/admin/')) return fail(res, 404, 'Not found.');
  if (!isStaff(req)) return fail(res, 401, 'Staff sign-in required.', { code: 'AUTH' });

  if (m === 'GET' && p === '/api/staff/state') {
    const since = Number(url.searchParams.get('since')) || 0;
    if (since) await store.waitForChange(since, POLL_TIMEOUT_MS);
    return send(res, 200, staffState(url.searchParams.get('scope') === 'recent' ? 'recent' : 'active'));
  }

  // open (seat) a table or a takeaway, with covers and the allergy answer
  if (m === 'POST' && p === '/api/staff/visits') {
    const body = await readJson(req);
    let table = null;
    if (body.tableId) {
      table = db.tables.find((t) => t.id === String(body.tableId));
      if (!table) return fail(res, 404, 'Table not found.');
    }
    const covers = parseCovers(body.covers, !!table);
    if (covers.error) return fail(res, 400, covers.error);
    const a = visits.validateAllergy(body.allergy);
    if (a.error) return fail(res, 400, a.error, { code: a.code });
    const now = nowIso();
    let v = table && visits.findOpen(db, table.id);
    if (!v) v = visits.openVisit(db, { tableId: table && table.id, label: table ? table.displayName : 'Takeaway', covers: covers.value }, now);
    else if (covers.value) v.covers = covers.value;
    visits.recordAllergy(v, a.value, 'staff', now, false);
    store.commit();
    return send(res, 201, { visit: v });
  }
  if ((match = route(p, '/api/staff/visits/' + UUID + '(/[a-z]+)?(/' + UUID + ')?(/void)?'))) {
    const v = db.visits.find((x) => x.id === match[1]);
    if (!v) return fail(res, 404, 'Table bill not found.');
    const sub = match[2] || '';
    const body = await readJson(req);
    const now = nowIso();
    if (m === 'PUT' && !sub) {
      if (body.covers !== undefined) {
        const c = parseCovers(body.covers, !!v.tableId);
        if (c.error) return fail(res, 400, c.error);
        v.covers = c.value;
      }
      if (body.allergy !== undefined) {
        const a = visits.validateAllergy(body.allergy);
        if (a.error) return fail(res, 400, a.error, { code: a.code });
        visits.recordAllergy(v, a.value, 'staff', now, body.replaceAllergy === true);
      }
      store.commit();
      return send(res, 200, { visit: v });
    }
    if (v.status !== 'open') return fail(res, 409, 'This table bill is already closed.');
    // groups: 1 visit id, 2 "/payments" etc., 4 payment id, 5 "/void"
    if (m === 'POST' && sub === '/payments' && !match[4]) {
      const pv = visits.validatePayment(body, visits.totals(db, v).remaining);
      if (pv.error) return fail(res, 400, pv.error);
      visits.addPayment(v, pv.value, now);
      store.commit();
      return send(res, 201, { visit: v, totals: visits.totals(db, v) });
    }
    if (m === 'POST' && sub === '/payments' && match[4] && match[5]) {
      const pay = v.payments.find((x) => x.id === match[4]);
      if (!pay || pay.voided) return fail(res, 404, 'Payment not found.');
      pay.voided = true; pay.voidedAt = now;
      store.commit();
      return send(res, 200, { visit: v });
    }
    if (m === 'POST' && sub === '/close') {
      const c = visits.canClose(db, v);
      if (c.error && body.force !== true) return fail(res, 409, c.error, { code: 'NOT_PAID' });
      if (c.error) {
        const reason = orders.cleanText(body.reason, 200);
        if (!reason) return fail(res, 400, 'Give a reason for closing an unpaid bill.');
        v.closeReason = reason;
      }
      v.status = 'closed'; v.closedAt = now;
      // anything still on the pass or cooking is treated as served when the table leaves
      for (const o of visits.ordersOf(db, v)) {
        if (o.status === 'new') orders.changeStatus(o, 'cancelled', 'Table closed before the order was checked', now);
        o.items.forEach((l) => { if (l.status === 'todo' || l.status === 'ready') { l.status = 'served'; l.servedAt = now; } });
        o.status = Rules.deriveStatus(o);
      }
      db.requests.forEach((r) => { if (!r.resolvedAt && r.tableId && r.tableId === v.tableId) r.resolvedAt = now; });
      store.commit();
      return send(res, 200, { visit: v });
    }
    return fail(res, 404, 'Not found.');
  }

  if (m === 'POST' && p === '/api/staff/orders') {
    const body = await readJson(req);
    const dup = findDuplicate(body);
    if (dup) return send(res, 200, { order: dup, duplicate: true });
    const v = db.visits.find((x) => x.id === body.visitId);
    if (!v || v.status !== 'open') return fail(res, 404, 'Open the table first.');
    if (!v.allergy.asked) return fail(res, 400, 'Ask the table about allergies first.', { code: 'ALLERGY_REQUIRED' });
    const reqId = cleanReqId(body.clientRequestId);
    if (!reqId) return fail(res, 400, 'Missing request id. Please refresh and try again.');
    const lv = orders.validateLines(db, body.items);
    if (lv.error) return fail(res, 400, lv.error, { code: lv.code, details: lv.details });
    const o = orders.createOrder(db, { visit: v, source: v.tableId ? 'server' : 'counter', lines: lv.lines, clientRequestId: reqId, takenBy: body.takenBy }, nowIso());
    store.commit();
    return send(res, 201, { order: o });
  }
  if (m === 'POST' && (match = route(p, '/api/staff/orders/' + UUID + '/status'))) {
    const body = await readJson(req);
    const o = db.orders.find((x) => x.id === match[1]);
    if (!o) return fail(res, 404, 'Order not found.');
    const v = o.visitId && db.visits.find((x) => x.id === o.visitId);
    const r = orders.changeStatus(o, String(body.status || ''), body.reason, nowIso(), v);
    if (r.error) return fail(res, 409, r.error, { code: r.code });
    store.commit();
    return send(res, 200, { order: o });
  }
  if (m === 'POST' && (match = route(p, '/api/staff/orders/' + UUID + '/lines/' + UUID))) {
    const body = await readJson(req);
    const o = db.orders.find((x) => x.id === match[1]);
    if (!o) return fail(res, 404, 'Order not found.');
    const r = orders.changeLine(o, match[2], String(body.action || ''), body.reason, nowIso());
    if (r.error) return fail(res, 409, r.error, { code: r.code });
    if (o.status === 'cancelled' && !o.cancellationReason) o.cancellationReason = 'All dishes removed';
    store.commit();
    return send(res, 200, { order: o });
  }
  // kitchen "bump": every dish of one station on this ticket is ready
  if (m === 'POST' && (match = route(p, '/api/staff/orders/' + UUID + '/bump'))) {
    const body = await readJson(req);
    const o = db.orders.find((x) => x.id === match[1]);
    if (!o) return fail(res, 404, 'Order not found.');
    const now = nowIso();
    let n = 0;
    for (const l of o.items) {
      if (l.status === 'todo' && (!body.station || l.station === body.station)) {
        const r = orders.changeLine(o, l.id, 'ready', '', now);
        if (!r.error) n += 1;
      }
    }
    if (!n) return fail(res, 409, 'Nothing left to cook on this ticket.', { code: 'BAD_TRANSITION' });
    store.commit();
    return send(res, 200, { order: o });
  }
  if (m === 'POST' && (match = route(p, '/api/staff/requests/' + UUID + '/resolve'))) {
    const r = db.requests.find((x) => x.id === match[1]);
    if (!r) return fail(res, 404, 'Request not found.');
    if (!r.resolvedAt) { r.resolvedAt = nowIso(); store.commit(); }
    return send(res, 200, { request: r });
  }
  if (m === 'POST' && (match = route(p, '/api/staff/items/([^/]+)/availability'))) {
    const body = await readJson(req);
    const item = db.items.find((x) => x.id === decodeURIComponent(match[1]));
    if (!item) return fail(res, 404, 'Dish not found.');
    if (typeof body.available !== 'boolean') return fail(res, 400, 'available must be true or false.');
    item.available = body.available;
    store.commit();
    return send(res, 200, { item });
  }

  // --- admin ---
  if (m === 'GET' && p === '/api/admin/info') {
    return send(res, 200, { publicBaseUrl: PUBLIC_BASE_URL, lanUrls: lanUrls(), demoMode: DEMO_MODE, dataFile: path.relative(__dirname, store.DB_FILE) });
  }
  if (m === 'PUT' && p === '/api/admin/settings') {
    const body = await readJson(req);
    const name = orders.cleanText(body.restaurantName, 80);
    if (!name) return fail(res, 400, 'Restaurant name is required.');
    db.settings.restaurantName = name;
    if (body.serviceNote !== undefined) db.settings.serviceNote = orders.cleanText(body.serviceNote, 300);
    if (body.demoNotice !== undefined) db.settings.demoNotice = orders.cleanText(body.demoNotice, 300);
    if (body.onlinePayment !== undefined) db.settings.onlinePayment = body.onlinePayment === 'off' ? 'off' : 'demo';
    store.commit();
    return send(res, 200, { settings: db.settings });
  }
  // Kitchen sections (stations). The whole list is saved at once; a section can't be removed while dishes use it.
  if (m === 'PUT' && p === '/api/admin/stations') {
    const body = await readJson(req);
    const list = Array.isArray(body.stations) ? body.stations : [];
    if (!list.length) return fail(res, 400, 'Keep at least one kitchen section.');
    if (list.length > 12) return fail(res, 400, 'Up to 12 kitchen sections.');
    const out = [];
    for (const s of list) {
      const name = orders.cleanText(s && s.name, 30);
      if (!name) return fail(res, 400, 'Every kitchen section needs a name.');
      if (out.some((x) => x.name.toLowerCase() === name.toLowerCase())) return fail(res, 400, `"${name}" is in the list twice.`);
      let id = s && typeof s.id === 'string' && db.settings.stations.some((x) => x.id === s.id) ? s.id : '';
      if (!id) {
        const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 20) || 'section';
        id = base;
        for (let n = 2; out.some((x) => x.id === id) || db.settings.stations.some((x) => x.id === id); n += 1) id = base + '-' + n;
      }
      out.push({ id, name });
    }
    const removed = db.settings.stations.filter((s) => !out.some((x) => x.id === s.id));
    for (const s of removed) {
      const used = db.items.filter((i) => i.station === s.id);
      if (used.length) {
        return fail(res, 409, `Move ${used.length} dish${used.length === 1 ? '' : 'es'} (e.g. ${used[0].name}) to another section before removing "${s.name}".`);
      }
    }
    db.settings.stations = out;
    store.commit();
    return send(res, 200, { stations: out });
  }
  if (m === 'POST' && p === '/api/admin/categories') {
    const v = menu.validateCategory(await readJson(req));
    if (v.error) return fail(res, 400, v.error);
    const c = Object.assign({ id: menu.newId('cat') }, v.value);
    db.categories.push(c);
    store.commit();
    return send(res, 201, { category: c });
  }
  if ((match = route(p, '/api/admin/categories/([^/]+)'))) {
    const id = decodeURIComponent(match[1]);
    const c = db.categories.find((x) => x.id === id);
    if (!c) return fail(res, 404, 'Category not found.');
    if (m === 'PUT') {
      const v = menu.validateCategory(await readJson(req));
      if (v.error) return fail(res, 400, v.error);
      Object.assign(c, v.value);
      store.commit();
      return send(res, 200, { category: c });
    }
    if (m === 'DELETE') {
      if (db.items.some((i) => i.categoryId === id)) return fail(res, 409, 'Move or delete the dishes in this category first.');
      db.categories = db.categories.filter((x) => x.id !== id);
      store.commit();
      return send(res, 200, { ok: true });
    }
  }
  if (m === 'POST' && p === '/api/admin/items') {
    const v = menu.validateItem(db, await readJson(req));
    if (v.error) return fail(res, 400, v.error);
    const item = Object.assign({ id: menu.newId('item') }, v.value);
    db.items.push(item);
    store.commit();
    return send(res, 201, { item });
  }
  if ((match = route(p, '/api/admin/items/([^/]+)'))) {
    const id = decodeURIComponent(match[1]);
    const item = db.items.find((x) => x.id === id);
    if (!item) return fail(res, 404, 'Dish not found.');
    if (m === 'PUT') {
      const v = menu.validateItem(db, await readJson(req));
      if (v.error) return fail(res, 400, v.error);
      Object.assign(item, v.value);
      store.commit();
      return send(res, 200, { item });
    }
    if (m === 'DELETE') {
      // Past orders keep their own name/price snapshots, so deleting is safe.
      db.items = db.items.filter((x) => x.id !== id);
      store.commit();
      return send(res, 200, { ok: true });
    }
  }
  if (m === 'POST' && p === '/api/admin/modifier-groups') {
    const v = menu.validateModifierGroup(await readJson(req), null);
    if (v.error) return fail(res, 400, v.error);
    const g = Object.assign({ id: menu.newId('mg') }, v.value);
    db.modifierGroups.push(g);
    store.commit();
    return send(res, 201, { group: g });
  }
  if ((match = route(p, '/api/admin/modifier-groups/([^/]+)'))) {
    const g = db.modifierGroups.find((x) => x.id === decodeURIComponent(match[1]));
    if (!g) return fail(res, 404, 'Option group not found.');
    if (m === 'PUT') {
      const v = menu.validateModifierGroup(await readJson(req), g);
      if (v.error) return fail(res, 400, v.error);
      Object.assign(g, v.value);
      store.commit();
      return send(res, 200, { group: g });
    }
    if (m === 'DELETE') {
      db.modifierGroups = db.modifierGroups.filter((x) => x.id !== g.id);
      db.items.forEach((i) => { i.modifierGroupIds = (i.modifierGroupIds || []).filter((x) => x !== g.id); });
      store.commit();
      return send(res, 200, { ok: true });
    }
  }
  if (m === 'POST' && p === '/api/admin/tables') {
    const v = menu.validateTable(await readJson(req), true);
    if (v.error) return fail(res, 400, v.error);
    if (db.tables.some((t) => t.id === v.value.id)) return fail(res, 409, 'A table with that ID already exists.');
    db.tables.push(v.value);
    store.commit();
    return send(res, 201, { table: v.value });
  }
  if (m === 'PUT' && (match = route(p, '/api/admin/tables/([^/]+)'))) {
    const t = db.tables.find((x) => x.id === decodeURIComponent(match[1]));
    if (!t) return fail(res, 404, 'Table not found.');
    const v = menu.validateTable(await readJson(req), false);
    if (v.error) return fail(res, 400, v.error);
    Object.assign(t, v.value);
    if (v.value.displayName) db.visits.forEach((x) => { if (x.status === 'open' && x.tableId === t.id) x.label = t.displayName; });
    store.commit();
    return send(res, 200, { table: t });
  }

  return fail(res, 404, 'Not found.');
}

function parseCovers(raw, required) {
  if (raw === undefined || raw === null || raw === '') {
    return required ? { error: 'How many people are at the table?' } : { value: null };
  }
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > Rules.LIMITS.maxCovers) return { error: `Number of people must be 1–${Rules.LIMITS.maxCovers}.` };
  return { value: n };
}
function cleanReqId(v) {
  const s = typeof v === 'string' ? v : '';
  return /^[A-Za-z0-9-]{8,80}$/.test(s) ? s : '';
}
// Repeated submission (double tap, retry after network blip) returns the same order.
function findDuplicate(body) {
  const id = cleanReqId(body && body.clientRequestId);
  return id ? store.getDb().orders.find((o) => o.clientRequestId === id) : null;
}

// Guest pays from their phone. DEMO ONLY: no payment provider is called and no card details are asked for.
// A real version would create a payment with the provider (e.g. Stripe), and record it here only after the
// provider confirms it (webhook). Knowing an order id of the table's bill is what lets a guest pay it.
function guestPay(res, orderId, body) {
  const db = store.getDb();
  if ((db.settings.onlinePayment || 'demo') === 'off') return fail(res, 403, 'Paying by phone is switched off. Please ask your server for the bill.');
  const o = db.orders.find((x) => x.id === orderId);
  const v = o && o.visitId && db.visits.find((x) => x.id === o.visitId);
  if (!v) return fail(res, 404, 'Bill not found. Please ask a member of staff.');
  if (v.status !== 'open') return fail(res, 409, 'This bill is already closed.');
  const reqId = cleanReqId(body.clientRequestId);
  const dup = reqId && v.payments.find((x) => x.clientRequestId === reqId);
  if (dup) return send(res, 200, { payment: { ref: dup.ref, amountInMinorUnits: dup.amountInMinorUnits, tipInMinorUnits: dup.tipInMinorUnits }, visit: visits.publicVisit(db, v) });
  const t = visits.totals(db, v);
  if (t.toCheck) return fail(res, 409, 'A server is still checking your latest order. You can pay once it has gone to the kitchen.', { code: 'TO_CHECK' });
  if (t.remaining <= 0) return fail(res, 409, 'Nothing left to pay on this bill.');
  const pv = visits.validatePayment(Object.assign({}, body, { method: 'online' }), t.remaining, ['online']);
  if (pv.error) return fail(res, 400, pv.error);
  const now = nowIso();
  const ref = 'DEMO-' + crypto.randomBytes(3).toString('hex').toUpperCase();
  const pay = visits.addPayment(v, Object.assign(pv.value, { source: 'guest', demo: true, ref, clientRequestId: reqId }), now);
  const left = visits.totals(db, v).remaining;
  if (left <= 0) db.requests.forEach((r) => { if (!r.resolvedAt && r.tableId === v.tableId && r.type === 'bill') r.resolvedAt = now; });
  const tipText = pay.tipInMinorUnits ? ' + ' + Money.formatMoney(pay.tipInMinorUnits) + ' tip' : '';
  db.requests.push({
    id: crypto.randomUUID(), tableId: v.tableId, tableName: v.label, visitId: v.id, type: 'paid', at: now, resolvedAt: null,
    note: Money.formatMoney(pay.amountInMinorUnits) + tipText + (left <= 0 ? ' · bill fully paid' : ' · ' + Money.formatMoney(left) + ' left'),
  });
  store.commit();
  return send(res, 201, { payment: { ref, amountInMinorUnits: pay.amountInMinorUnits, tipInMinorUnits: pay.tipInMinorUnits }, visit: visits.publicVisit(db, v) });
}

function guestOrder(res, body) {
  const db = store.getDb();
  const dup = findDuplicate(body);
  if (dup) return send(res, 200, { order: orders.publicView(dup), duplicate: true });
  const reqId = cleanReqId(body.clientRequestId);
  if (!reqId) return fail(res, 400, 'Missing request id. Please refresh and try again.');
  const table = db.tables.find((t) => t.id === orders.cleanText(body.tableId, 20));
  if (!table) return fail(res, 400, 'This table code is not recognised. Please ask a member of staff.', { code: 'BAD_TABLE' });
  if (!table.active) return fail(res, 400, 'This table is not taking orders right now. Please ask a member of staff.', { code: 'BAD_TABLE' });
  const lv = orders.validateLines(db, body.items);
  if (lv.error) return fail(res, 400, lv.error, { code: lv.code, details: lv.details });
  let v = visits.findOpen(db, table.id);
  let allergy = null;
  if (body.allergy !== undefined && body.allergy !== null) {
    const a = visits.validateAllergy(body.allergy);
    if (a.error) return fail(res, 400, a.error, { code: a.code });
    allergy = a.value;
  } else if (!v || !v.allergy.asked) {
    return fail(res, 400, 'Please answer the allergy question before ordering.', { code: 'ALLERGY_REQUIRED' });
  }
  const now = nowIso();
  if (!v) v = visits.openVisit(db, { tableId: table.id, label: table.displayName, covers: null }, now);
  if (allergy) visits.recordAllergy(v, allergy, 'guest', now, false);
  const o = orders.createOrder(db, { visit: v, source: 'guest', lines: lv.lines, clientRequestId: reqId }, now);
  store.commit();
  return send(res, 201, { order: orders.publicView(o) });
}

const server = http.createServer(async (req, res) => {
  let url;
  try { url = new URL(req.url, 'http://localhost'); }
  catch { res.writeHead(400); return res.end(); }
  try {
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
    return serveStatic(req, res, url.pathname);
  } catch (err) {
    if (!res.headersSent) fail(res, err.status || 500, err.status ? err.message : 'Server error. Please try again.');
    if (!err.status) console.error(err);
  }
});
server.requestTimeout = 0; // long-poll requests are held up to 25s
server.headersTimeout = 30000;

server.listen(PORT, HOST, () => {
  console.log(`RestaurantFlow running on http://localhost:${PORT}`);
  for (const u of lanUrls()) console.log(`  On this Wi-Fi: ${u}`);
  console.log(`  Menu: ${store.getDb().settings.restaurantName} · data file: ${store.DB_FILE}`);
  if (DEMO_MODE) console.log('  DEMO MODE: no STAFF_PIN set, staff/kitchen/admin screens are NOT protected.');
});
