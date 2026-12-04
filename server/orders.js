// Order validation, creation and dish (line) changes. All checks run on the server;
// prices, names, options and allergens always come from the stored menu, never from the browser.
'use strict';
const crypto = require('crypto');
const Rules = require('../shared/status');
const Allergens = require('../shared/allergens');

const { LIMITS } = Rules;

function cleanText(v, max) {
  if (v == null) return '';
  return String(v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

// raw: [{ menuItemId, quantity, note, options: [optionId, ...] }]
// Returns { lines } or { error, code, details }.
function validateLines(db, raw) {
  if (!Array.isArray(raw) || raw.length === 0) return { error: 'The order is empty.' };
  if (raw.length > LIMITS.maxLines) return { error: `Too many lines in one order (max ${LIMITS.maxLines}).` };
  const lines = [];
  const unavailable = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object') return { error: 'Invalid item in order.' };
    const item = db.items.find((i) => i.id === r.menuItemId);
    if (!item) return { error: 'A dish in the order is no longer on the menu. Please refresh.', code: 'UNKNOWN_ITEM' };
    if (!item.available) { unavailable.push({ menuItemId: item.id, name: item.name }); continue; }
    const quantity = Number(r.quantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > LIMITS.maxQuantity) {
      return { error: `Quantity for ${item.name} must be between 1 and ${LIMITS.maxQuantity}.` };
    }
    const picked = Array.isArray(r.options) ? r.options.map(String) : [];
    const groups = (item.modifierGroupIds || []).map((gid) => db.modifierGroups.find((g) => g.id === gid)).filter(Boolean);
    const modifiers = [];
    const used = new Set();
    for (const g of groups) {
      const chosen = g.options.filter((o) => picked.includes(o.id));
      chosen.forEach((o) => used.add(o.id));
      if (chosen.length < g.min) return { error: `Please choose ${g.name} for ${item.name}.`, code: 'OPTIONS' };
      if (chosen.length > g.max) return { error: `Too many choices for ${g.name} on ${item.name} (max ${g.max}).`, code: 'OPTIONS' };
      chosen.forEach((o) => modifiers.push({ groupId: g.id, groupName: g.name, optionId: o.id, name: o.name, priceDelta: o.priceDelta, allergens: o.allergens || [] }));
    }
    if (picked.some((id) => !used.has(id))) return { error: `An option for ${item.name} is no longer available. Please refresh.`, code: 'OPTIONS' };
    const unit = item.priceInMinorUnits + modifiers.reduce((s, m) => s + m.priceDelta, 0);
    lines.push({
      id: crypto.randomUUID(),
      menuItemId: item.id,
      itemNameSnapshot: item.name,
      basePriceSnapshot: item.priceInMinorUnits,
      unitPriceSnapshot: unit,
      modifiers: modifiers.map(({ allergens, ...m }) => m),
      allergensSnapshot: item.allergens === null ? null : Allergens.union(item.allergens, ...modifiers.map((m) => m.allergens)),
      kcalSnapshot: item.kcal == null ? null : item.kcal,
      station: item.station,
      quantity,
      note: cleanText(r.note, LIMITS.maxNoteLength),
      status: 'todo',
      readyAt: null,
      servedAt: null,
      voidReason: null,
    });
  }
  if (unavailable.length) {
    return {
      error: 'Sorry, some dishes have just sold out: ' + unavailable.map((u) => u.name).join(', ') + '.',
      code: 'SOLD_OUT',
      details: unavailable,
    };
  }
  return { lines };
}

// source: 'guest' (QR, needs a server to check it) | 'server' | 'counter' (both go straight to the kitchen)
function createOrder(db, { visit, source, lines, clientRequestId, takenBy }, now) {
  const round = db.orders.filter((o) => o.visitId === visit.id).length + 1;
  const sendNow = source !== 'guest';
  const order = {
    id: crypto.randomUUID(),
    orderNumber: db.nextOrderNumber++,
    visitId: visit.id,
    round,
    source,
    takenBy: cleanText(takenBy, 40),
    tableId: visit.tableId,
    tableName: visit.label,
    status: sendNow ? 'accepted' : 'new',
    allergy: allergySnapshot(visit),
    createdAt: now,
    sentAt: sendNow ? now : null,
    updatedAt: now,
    cancellationReason: null,
    statusHistory: [{ status: sendNow ? 'accepted' : 'new', at: now }],
    items: lines,
    totalInMinorUnits: Rules.orderTotal(lines),
    clientRequestId,
  };
  db.orders.push(order);
  return order;
}

function allergySnapshot(visit) {
  const a = visit.allergy || {};
  return { hasAllergy: !!a.hasAllergy, allergens: a.allergens || [], note: a.note || '' };
}

// People move an order from "new" to "accepted" (checked, sent to kitchen) or cancel it.
function changeStatus(order, to, reason, now, visit) {
  if (!Rules.STATUS_INFO[to]) return { error: 'Unknown status.' };
  if (!Rules.canTransition(order.status, to)) {
    return {
      error: `Can't change from ${Rules.STATUS_INFO[order.status].label} to ${Rules.STATUS_INFO[to].label}. The screen may be out of date; it will refresh.`,
      code: 'BAD_TRANSITION',
    };
  }
  if (to === 'cancelled') {
    const r = cleanText(reason, LIMITS.maxReasonLength);
    if (!r) return { error: 'Please give a reason for cancelling.' };
    order.cancellationReason = r;
    order.items.forEach((l) => { if (l.status !== 'served') { l.status = 'void'; l.voidReason = r; } });
    order.status = 'cancelled';
  } else {
    order.status = 'accepted';
    order.sentAt = now;
    if (visit) order.allergy = allergySnapshot(visit);
  }
  order.totalInMinorUnits = Rules.orderTotal(order.items);
  order.updatedAt = now;
  order.statusHistory.push({ status: order.status, at: now });
  return { value: order };
}

// action: ready | unready | served | void
function changeLine(order, lineId, action, reason, now) {
  const line = order.items.find((l) => l.id === lineId);
  if (!line) return { error: 'Dish not found on this order.' };
  if (order.status === 'cancelled') return { error: 'This order was cancelled.' };
  const rule = Rules.LINE_ACTIONS[action];
  if (!rule) return { error: 'Unknown action.' };
  if (order.status === 'new' && action !== 'void') return { error: 'Check and send this order to the kitchen first.' };
  if (!rule.from.includes(line.status)) {
    return { error: `This dish is already ${Rules.LINE_INFO[line.status].label.toLowerCase()}. The screen will refresh.`, code: 'BAD_TRANSITION' };
  }
  if (action === 'void') {
    const r = cleanText(reason, LIMITS.maxReasonLength);
    if (!r) return { error: 'Please give a reason for removing this dish.' };
    line.voidReason = r;
  }
  line.status = rule.to;
  if (action === 'ready') line.readyAt = now;
  if (action === 'unready') line.readyAt = null;
  if (action === 'served') { line.servedAt = now; if (!line.readyAt) line.readyAt = now; }
  const before = order.status;
  order.status = Rules.deriveStatus(order);
  order.totalInMinorUnits = Rules.orderTotal(order.items);
  order.updatedAt = now;
  if (order.status !== before) order.statusHistory.push({ status: order.status, at: now });
  return { value: order, line };
}

// What a guest is allowed to see about an order.
function publicView(order) {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    visitId: order.visitId,
    round: order.round,
    source: order.source,
    tableId: order.tableId,
    tableName: order.tableName,
    status: order.status,
    createdAt: order.createdAt,
    cancellationReason: order.cancellationReason,
    items: order.items.map((i) => ({
      id: i.id,
      menuItemId: i.menuItemId,
      itemNameSnapshot: i.itemNameSnapshot,
      unitPriceSnapshot: i.unitPriceSnapshot,
      modifiers: (i.modifiers || []).map((m) => ({ name: m.name, priceDelta: m.priceDelta })),
      quantity: i.quantity,
      note: i.note,
      status: i.status,
    })),
    totalInMinorUnits: order.totalInMinorUnits,
  };
}

module.exports = { validateLines, createOrder, changeStatus, changeLine, publicView, cleanText, allergySnapshot };
