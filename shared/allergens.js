// The 14 allergens UK food businesses must declare (FSA). Shared by server (require) and browser (window.Allergens).
// An item's `allergens` is an array of these keys. `null` means "not entered yet" — never treat that as "none".
(function (root) {
  'use strict';
  const LIST = [
    { key: 'celery', label: 'Celery' },
    { key: 'gluten', label: 'Cereals containing gluten' },
    { key: 'crustaceans', label: 'Crustaceans' },
    { key: 'eggs', label: 'Eggs' },
    { key: 'fish', label: 'Fish' },
    { key: 'lupin', label: 'Lupin' },
    { key: 'milk', label: 'Milk' },
    { key: 'molluscs', label: 'Molluscs' },
    { key: 'mustard', label: 'Mustard' },
    { key: 'nuts', label: 'Tree nuts' },
    { key: 'peanuts', label: 'Peanuts' },
    { key: 'sesame', label: 'Sesame' },
    { key: 'soya', label: 'Soya' },
    { key: 'sulphites', label: 'Sulphur dioxide / sulphites' },
  ];
  const SHORT = {
    celery: 'celery', gluten: 'gluten', crustaceans: 'crustaceans', eggs: 'egg', fish: 'fish', lupin: 'lupin',
    milk: 'milk', molluscs: 'molluscs', mustard: 'mustard', nuts: 'tree nuts', peanuts: 'peanuts',
    sesame: 'sesame', soya: 'soya', sulphites: 'sulphites',
  };
  const KEYS = LIST.map((a) => a.key);
  const DIETS = { vegan: 'Vegan', vegetarian: 'Vegetarian' };

  function isKey(k) { return KEYS.includes(k); }
  function clean(list) {
    if (list === null || list === undefined) return null;
    if (!Array.isArray(list)) return null;
    return KEYS.filter((k) => list.includes(k));
  }
  function names(list) { return (list || []).map((k) => SHORT[k] || k); }
  function union(...lists) {
    const set = new Set();
    lists.forEach((l) => (l || []).forEach((k) => set.add(k)));
    return KEYS.filter((k) => set.has(k));
  }

  const api = { LIST, KEYS, SHORT, DIETS, isKey, clean, names, union };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Allergens = api;
})(typeof self !== 'undefined' ? self : this);
