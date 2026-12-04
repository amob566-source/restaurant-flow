// Table visits: one open bill per table from seating to payment. Every order (round) belongs to a visit.
// Payments are RECORDED here after staff take them on the restaurant's own card machine or in cash.
// No card data is ever collected or stored. A real payment provider would plug in at addPayment().
'use strict';
const crypto = require('crypto');
const Rules = require('../shared/status');
const Allergens = require('../shared/allergens');
const { cleanText, publicView } = require('./orders');

function findOpen(db, tableId) {
  return db.visits.find((v) => v.status === 'open' && v.tableId === tableId) || null;
}

function openVisit(db, { tableId, label, covers }, now) {
  const visit = {
    id: crypto.randomUUID(),
    tableId: tableId || null,
    label: label || 'Takeaway',
    status: 'open',
    openedAt: now,
    closedAt: null,
    covers: covers || null,
    allergy: { asked: false, hasAllergy: false, allergens: [], note: '', recordedBy: null, at: null },
    payments: [],
  };
  db.visits.push(visit);
  return visit;
}

// body: { hasAllergy: bool, allergens: [keys], note }. Returns { value } or { error }.
function validateAllergy(body) {
  if (!body || typeof body !== 'object' || typeof body.hasAllergy !== 'boolean') {
    return { error: 'Please answer the allergy question.', code: 'ALLERGY_REQUIRED' };
  }
  const allergens = Allergens.clean(body.allergens) || [];
  const note = cleanText(body.note, 200);
  if (body.hasAllergy && !allergens.length && !note) {
    return { error: 'Please choose the allergens, or describe the allergy.', code: 'ALLERGY_DETAIL' };
  }
  return { value: { hasAllergy: body.hasAllergy, allergens: body.hasAllergy ? allergens : [], note: body.hasAllergy ? note : '' } };
}

// Allergy answers only ever ADD to what the table has said. Removing one needs a staff "replace".
function recordAllergy(visit, a, by, now, replace) {
  const cur = visit.allergy;
  if (replace) {
    visit.allergy = { asked: true, hasAllergy: a.hasAllergy, allergens: a.allergens, note: a.note, recordedBy: by, at: now };
    return;
  }
  const notes = [cur.note, a.note].filter(Boolean);
  visit.allergy = {
    asked: true,
    hasAllergy: cur.hasAllergy || a.hasAllergy,
    allergens: Allergens.union(cur.allergens, a.allergens),
    note: Array.from(new Set(notes)).join(' · ').slice(0, 400),
    recordedBy: by,
    at: now,
  };
}

function ordersOf(db, visit) { return db.orders.filter((o) => o.visitId === visit.id); }

function totals(db, visit) {
  const orders = ordersOf(db, visit);
  const total = orders.reduce((s, o) => s + (o.status === 'cancelled' ? 0 : Rules.orderTotal(o.items)), 0);
  const live = visit.payments.filter((p) => !p.voided);
  const paid = live.reduce((s, p) => s + p.amountInMinorUnits, 0);
  const tips = live.reduce((s, p) => s + p.tipInMinorUnits, 0);
  // Guest orders still waiting for a server check are not cooking yet.
  const lines = orders.filter((o) => o.status !== 'cancelled' && o.status !== 'new').flatMap((o) => o.items);
  return {
    total, paid, tips, remaining: total - paid,
    cooking: lines.filter((l) => l.status === 'todo').length,
    ready: lines.filter((l) => l.status === 'ready').length,
    toCheck: orders.filter((o) => o.status === 'new').length,
  };
}

function validatePayment(body, remaining, methods) {
  const allowed = methods || Rules.STAFF_PAYMENT_METHODS;
  const amount = Number(body.amountInMinorUnits);
  const tip = body.tipInMinorUnits === undefined || body.tipInMinorUnits === '' ? 0 : Number(body.tipInMinorUnits);
  if (!Number.isInteger(amount) || amount <= 0) return { error: 'Enter the amount paid.' };
  if (amount > remaining) return { error: 'That is more than is left to pay. Put anything extra in the tip.' };
  if (!Number.isInteger(tip) || tip < 0 || tip > 100000) return { error: 'Tip must be £0 or more.' };
  if (!allowed.includes(body.method)) return { error: 'Choose card, cash or other.' };
  return { value: { amountInMinorUnits: amount, tipInMinorUnits: tip, method: body.method } };
}

function addPayment(visit, v, now) {
  const p = Object.assign({ id: crypto.randomUUID(), at: now, voided: false }, v);
  visit.payments.push(p);
  return p;
}

function canClose(db, visit) {
  const t = totals(db, visit);
  if (t.toCheck) return { error: 'There is a guest order still waiting to be checked.' };
  if (t.remaining > 0) return { error: 'This bill is not fully paid yet.' };
  return { value: t };
}

// What a guest at the table can see: every round, dish progress and what is left to pay.
function publicVisit(db, visit) {
  const t = totals(db, visit);
  return {
    id: visit.id,
    tableId: visit.tableId,
    label: visit.label,
    status: visit.status,
    allergyRecorded: visit.allergy.asked,
    hasAllergy: visit.allergy.hasAllergy,
    orders: ordersOf(db, visit).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map(publicView),
    total: t.total,
    paid: t.paid,
    remaining: t.remaining,
    tips: t.tips,
    toCheck: t.toCheck,
    onlinePayment: (db.settings.onlinePayment || 'demo') !== 'off',
    payments: visit.payments.filter((p) => !p.voided).map((p) => ({
      method: p.method, amountInMinorUnits: p.amountInMinorUnits, tipInMinorUnits: p.tipInMinorUnits, at: p.at, ref: p.method === 'online' ? p.ref : undefined,
    })),
    openRequests: db.requests.filter((r) => !r.resolvedAt && r.tableId && r.tableId === visit.tableId).map((r) => r.type),
  };
}

module.exports = { findOpen, openVisit, validateAllergy, recordAllergy, ordersOf, totals, validatePayment, addPayment, canClose, publicVisit };
