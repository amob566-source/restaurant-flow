// JSON-file storage. Single process only: every write replaces db.json atomically
// (write temp file, then rename). Good for a demo or a one-site pilot, not for scale.
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DEFAULTS = require('./defaults');
const DATA_DIR = path.resolve(ROOT, process.env.DATA_DIR || DEFAULTS.dataDir);
const DB_FILE = path.join(DATA_DIR, 'db.json');
const SEED_FILE = path.resolve(ROOT, process.env.SEED_FILE || DEFAULTS.seedFile);
const SCHEMA_VERSION = 2;

const DEFAULT_STATIONS = [
  { id: 'kitchen', name: 'kitchen' },
  { id: 'bar', name: 'drinks' },
];

let db = null;
let version = 1;
const waiters = new Set();

function readSeed() {
  try { return JSON.parse(fs.readFileSync(SEED_FILE, 'utf8')); } catch { return {}; }
}

function freshFromSeed() {
  const seed = readSeed();
  return migrate({
    schemaVersion: SCHEMA_VERSION,
    settings: seed.settings || { restaurantName: 'Restaurant' },
    categories: seed.categories || [],
    items: seed.items || [],
    modifierGroups: seed.modifierGroups || [],
    tables: seed.tables || [],
    orders: [],
    visits: [],
    requests: [],
    nextOrderNumber: 1001,
  });
}

// Brings an older data file up to the current shape. Never deletes anything.
function migrate(d) {
  const seed = (d.schemaVersion || 1) < SCHEMA_VERSION ? readSeed() : {};
  const seedItems = new Map((seed.items || []).map((i) => [i.id, i]));
  d.settings = d.settings || { restaurantName: 'Restaurant' };
  if (!Array.isArray(d.settings.stations) || !d.settings.stations.length) {
    d.settings.stations = (seed.settings && seed.settings.stations) || DEFAULT_STATIONS;
  }
  if (d.settings.serviceNote === undefined) {
    d.settings.serviceNote = (seed.settings && seed.settings.serviceNote) || 'Dishes come to your table as soon as each one is ready.';
  }
  if (d.settings.demoNotice === undefined) d.settings.demoNotice = (seed.settings && seed.settings.demoNotice) || '';
  if (d.settings.onlinePayment === undefined) d.settings.onlinePayment = 'demo';
  d.modifierGroups = d.modifierGroups || seed.modifierGroups || [];
  d.visits = d.visits || [];
  d.requests = d.requests || [];
  const stationIds = d.settings.stations.map((s) => s.id);
  const drinksCat = (d.categories || []).find((c) => /drink/i.test(c.name));
  for (const item of d.items || []) {
    const s = seedItems.get(item.id) || {};
    if (item.allergens === undefined) item.allergens = s.allergens !== undefined ? s.allergens : null;
    if (item.kcal === undefined) item.kcal = s.kcal !== undefined ? s.kcal : null;
    if (item.tags === undefined) item.tags = s.tags || [];
    if (item.modifierGroupIds === undefined) item.modifierGroupIds = s.modifierGroupIds || [];
    if (!item.station || !stationIds.includes(item.station)) {
      item.station = s.station && stationIds.includes(s.station) ? s.station
        : (drinksCat && item.categoryId === drinksCat.id && stationIds.includes('bar') ? 'bar' : stationIds[0]);
    }
  }
  for (const t of d.tables || []) if (t.seats === undefined) t.seats = 4;
  // Orders from the first version had one status for the whole order and no table visit.
  for (const o of d.orders || []) {
    if (o.source === 'table') o.source = 'guest';
    if (o.visitId === undefined) o.visitId = null;
    if (o.round === undefined) o.round = 1;
    for (const l of o.items || []) {
      if (!l.status) {
        l.status = o.status === 'cancelled' ? 'void' : o.status === 'served' ? 'served' : o.status === 'ready' ? 'ready' : 'todo';
      }
      if (!l.modifiers) l.modifiers = [];
      if (!l.station) l.station = stationIds[0];
      if (l.allergensSnapshot === undefined) l.allergensSnapshot = null;
    }
  }
  d.schemaVersion = SCHEMA_VERSION;
  return d;
}

function load() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(DB_FILE)) {
    db = migrate(JSON.parse(fs.readFileSync(DB_FILE, 'utf8')));
    writeFile();
  } else {
    db = freshFromSeed();
    writeFile();
  }
  return db;
}

function writeFile() {
  const tmp = DB_FILE + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DB_FILE);
}

// Call after any mutation of `db`. Persists and wakes long-poll waiters.
function commit() {
  writeFile();
  version += 1;
  for (const w of waiters) w();
  waiters.clear();
}

function getDb() { return db; }
function getVersion() { return version; }

// Resolves when the data version moves past `since`, or after timeoutMs.
function waitForChange(since, timeoutMs) {
  if (version > since) return Promise.resolve(version);
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      waiters.delete(finish);
      resolve(version);
    };
    const timer = setTimeout(finish, timeoutMs);
    waiters.add(finish);
  });
}

module.exports = { load, commit, getDb, getVersion, waitForChange, DB_FILE, SEED_FILE };
