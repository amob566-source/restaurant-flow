// Menu, options, category and table editing (admin) with validation.
'use strict';
const crypto = require('crypto');
const { cleanText } = require('./orders');
const Allergens = require('../shared/allergens');

function sortedMenu(db) {
  const categories = db.categories.slice().sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  return {
    categories,
    items: db.items.slice(),
    modifierGroups: db.modifierGroups.slice(),
    stations: db.settings.stations,
    serviceNote: db.settings.serviceNote || '',
    demoNotice: db.settings.demoNotice || '',
    onlinePayment: db.settings.onlinePayment || 'demo',
  };
}

function validateCategory(body) {
  const name = cleanText(body.name, 60);
  if (!name) return { error: 'Category name is required.' };
  const sortOrder = body.sortOrder === undefined || body.sortOrder === '' ? 0 : Number(body.sortOrder);
  if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 999) return { error: 'Sort order must be a whole number 0–999.' };
  return { value: { name, sortOrder } };
}

function validateItem(db, body) {
  const name = cleanText(body.name, 80);
  if (!name) return { error: 'Dish name is required.' };
  const description = cleanText(body.description, 300);
  const categoryId = cleanText(body.categoryId, 60);
  if (!db.categories.some((c) => c.id === categoryId)) return { error: 'Choose a valid category.' };
  const price = Number(body.priceInMinorUnits);
  if (!Number.isInteger(price) || price < 0 || price > 100000000) return { error: 'Price must be a whole number of pence.' };
  const available = body.available === undefined ? true : body.available === true;
  // null = allergens not entered yet (shown to guests as "ask staff"); [] = contains none of the 14.
  const allergens = body.allergens === null || body.allergens === undefined ? null : Allergens.clean(body.allergens);
  let kcal = null;
  if (body.kcal !== null && body.kcal !== undefined && body.kcal !== '') {
    kcal = Number(body.kcal);
    if (!Number.isInteger(kcal) || kcal < 0 || kcal > 10000) return { error: 'Calories must be a whole number (kcal).' };
  }
  const tags = Array.isArray(body.tags) ? body.tags.filter((t) => t === 'vegan' || t === 'vegetarian') : [];
  if (tags.includes('vegan') && !tags.includes('vegetarian')) tags.push('vegetarian');
  const station = cleanText(body.station, 40);
  if (!db.settings.stations.some((s) => s.id === station)) return { error: 'Choose a kitchen station.' };
  const modifierGroupIds = Array.isArray(body.modifierGroupIds)
    ? db.modifierGroups.filter((g) => body.modifierGroupIds.includes(g.id)).map((g) => g.id) : [];
  return { value: { name, description, categoryId, priceInMinorUnits: price, available, allergens, kcal, tags, station, modifierGroupIds } };
}

function validateModifierGroup(body, existing) {
  const name = cleanText(body.name, 40);
  if (!name) return { error: 'Option group name is required, e.g. "spice level".' };
  const min = Number(body.min); const max = Number(body.max);
  if (!Number.isInteger(min) || min < 0 || min > 10) return { error: 'Minimum must be 0–10.' };
  if (!Number.isInteger(max) || max < 1 || max > 10) return { error: 'Maximum must be 1–10.' };
  if (min > max) return { error: 'Minimum can\'t be more than maximum.' };
  if (!Array.isArray(body.options) || !body.options.length) return { error: 'Add at least one option.' };
  if (body.options.length > 20) return { error: 'Up to 20 options per group.' };
  const options = [];
  for (const o of body.options) {
    const oname = cleanText(o && o.name, 40);
    if (!oname) return { error: 'Every option needs a name.' };
    const delta = Number(o.priceDelta || 0);
    if (!Number.isInteger(delta) || delta < -100000 || delta > 100000) return { error: `Price change for "${oname}" must be in pence.` };
    const keep = existing && existing.options.find((x) => x.id === o.id);
    options.push({ id: keep ? keep.id : newId('o'), name: oname, priceDelta: delta, allergens: Allergens.clean(o.allergens) || [] });
  }
  if (min > options.length) return { error: 'Minimum is more than the number of options.' };
  return { value: { name, min, max: Math.min(max, options.length), options } };
}

function validateTable(body, isNew) {
  const out = {};
  if (isNew) {
    const id = cleanText(body.id, 12).toUpperCase();
    if (!/^[A-Z0-9-]{1,12}$/.test(id)) return { error: 'Table ID must be letters, numbers or dashes, e.g. T08.' };
    out.id = id;
  }
  const displayName = cleanText(body.displayName, 40);
  if (!displayName) return { error: 'Table display name is required.' };
  out.displayName = displayName;
  const seats = body.seats === undefined || body.seats === '' ? 4 : Number(body.seats);
  if (!Number.isInteger(seats) || seats < 1 || seats > 40) return { error: 'Seats must be 1–40.' };
  out.seats = seats;
  out.active = body.active === undefined ? true : body.active === true;
  return { value: out };
}

function newId(prefix) {
  return prefix + '-' + crypto.randomUUID().slice(0, 8);
}

module.exports = { sortedMenu, validateCategory, validateItem, validateModifierGroup, validateTable, newId };
