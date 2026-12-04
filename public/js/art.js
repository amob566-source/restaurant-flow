// Dish pictures and line icons.
// Demo dishes use stock photos (see PHOTO-SOURCES.md); the icons and default.svg were drawn for this app.
// To use the restaurant's own photos: replace the .jpg files in public/img/dishes/ or change DISH_FILES.
(function () {
  'use strict';
  const DISH_FILES = {};
  ['soup', 'calamari', 'halloumi', 'fishchips', 'burger', 'pie', 'curry', 'steak', 'fries', 'salad',
    'onionrings', 'toffee', 'brownie', 'cola', 'lemonade', 'tea', 'flatwhite']
    .forEach((n) => { DISH_FILES['item-' + n] = 'item-' + n + '.jpg'; });

  ['gyoza', 'edamame', 'bao', 'chickenramen', 'misoramen', 'chilliramen', 'katsu', 'potatokatsu', 'yakisoba',
    'donburi', 'udon', 'mochi', 'cheesecake', 'greentea', 'juice', 'water']
    .forEach((n) => { DISH_FILES['item-nb-' + n] = 'item-nb-' + n + '.svg'; });

  function dishSrc(itemId) { return '/img/dishes/' + (DISH_FILES[itemId] || 'default.svg'); }
  // Decorative: the dish name is always written next to the picture.
  function dish(itemId, cls) {
    return `<img class="dish ${cls || ''}" src="${dishSrc(itemId)}" alt="" width="240" height="240">`;
  }

  const P = {
    receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
    chef: '<path d="M7 14a4 4 0 1 1 1-7.9 4 4 0 0 1 8 0A4 4 0 1 1 17 14v6H7z"/><path d="M7 17h10"/>',
    sliders: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
    phone: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18h2"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    checkCircle: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l3 3 5-6"/>',
    flame: '<path d="M12 3c1 4 6 5.5 6 11a6 6 0 0 1-12 0c0-2.5 1.2-4 2.5-5 .2 1.6 1 2.4 2 2.8C10 8.5 10.5 5.5 12 3z"/>',
    dish: '<path d="M4 16a8 8 0 0 1 16 0z"/><path d="M12 8V5.5M10.5 5.5h3M3 19h18"/>',
    sparkle: '<path d="M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2z"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    xCircle: '<circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/>',
    bell: '<path d="M6 17V11a6 6 0 0 1 12 0v6l1.5 1.5h-15z"/><path d="M10 21h4"/>',
    bellOff: '<path d="M8 6.5A6 6 0 0 1 18 11v4M6 10v7l-1.5 1.5H16"/><path d="M10 21h4M4 4l16 16"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
    bag: '<path d="M5 8h14l-1 13H6z"/><path d="M9 10V7a3 3 0 0 1 6 0v3"/>',
    pound: '<path d="M16 7.5A3.5 3.5 0 0 0 9.5 9v5c0 2.5-1 4-2.5 5h10M7 13h7"/>',
    table: '<path d="M3 9h18M5 9v11M19 9v11M7 5h10l2 4H5z"/>',
    printer: '<path d="M7 9V3h10v6M7 17H4v-7h16v7h-3"/><rect x="7" y="14" width="10" height="7"/>',
    alert: '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17v.5"/>',
    qr: '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM18 14h2M14 20h1"/>',
    hand: '<path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V11M11 10.5V4a1.5 1.5 0 0 1 3 0v7M14 10.5V5.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7h-.5a6 6 0 0 1-4.6-2.2L2.5 15.5a1.6 1.6 0 0 1 2.4-2.1L8 16"/>',
    filter: '<path d="M4 5h16l-6 7.5V19l-4 2v-8.5z"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
    pass: '<path d="M3 11h18M5 11V7h14v4M6 11v8M18 11v8"/>',
  };
  function icon(name, cls) {
    return `<svg class="ic ${cls || ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${P[name] || ''}</svg>`;
  }
  const STATUS_ICONS = { new: 'sparkle', accepted: 'check', preparing: 'flame', ready: 'bell', served: 'checkCircle', cancelled: 'xCircle' };
  function statusIcon(status, cls) { return icon(STATUS_ICONS[status] || 'receipt', cls); }

  // Fills <span data-icon="name"></span> placeholders in static HTML.
  function hydrate(root) {
    (root || document).querySelectorAll('[data-icon]').forEach((el) => { el.innerHTML = icon(el.dataset.icon); });
  }

  window.UI = { dish, dishSrc, icon, statusIcon, hydrate };
  hydrate(document);
})();
