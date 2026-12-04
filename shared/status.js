// Order, dish and payment rules shared by server and browser (window.OrderRules).
//
// Service model: dishes are cooked fresh and go out as soon as each one is ready, not by course.
// - An ORDER is one round sent for a table. Guest (QR) orders arrive as "new" and a server checks them
//   before they go to the kitchen. Orders taken by a server go straight to the kitchen ("sent").
// - Each DISH LINE moves on its own: todo (cooking) -> ready (at the pass) -> served. A line can be voided.
// - The order's status is worked out from its lines (see deriveStatus).
(function (root) {
  'use strict';

  const STATUS = {
    NEW: 'new', ACCEPTED: 'accepted', PREPARING: 'preparing', READY: 'ready', SERVED: 'served', CANCELLED: 'cancelled',
  };

  // Label + a text symbol so status never relies on colour alone.
  const STATUS_INFO = {
    new:       { label: 'To check',   guestLabel: 'Received',  symbol: '●', step: 0 },
    accepted:  { label: 'Sent',       guestLabel: 'With the kitchen', symbol: '✓', step: 1 },
    preparing: { label: 'Cooking',    guestLabel: 'Cooking',   symbol: '◐', step: 2 },
    ready:     { label: 'Ready',      guestLabel: 'On its way', symbol: '★', step: 3 },
    served:    { label: 'Served',     guestLabel: 'Served',    symbol: '✔', step: 4 },
    cancelled: { label: 'Cancelled',  guestLabel: 'Cancelled', symbol: '✕', step: -1 },
  };

  // Order-level moves made by people. Everything after "accepted" follows from the dish lines.
  const TRANSITIONS = {
    new:       ['accepted', 'cancelled'],
    accepted:  ['cancelled'],
    preparing: ['cancelled'],
    ready:     ['cancelled'],
    served:    [],
    cancelled: [],
  };

  const LINE_STATUS = { TODO: 'todo', READY: 'ready', SERVED: 'served', VOID: 'void' };
  const LINE_INFO = {
    todo:   { label: 'Cooking', guestLabel: 'Cooking' },
    ready:  { label: 'Ready',   guestLabel: 'On its way' },
    served: { label: 'Served',  guestLabel: 'Served' },
    void:   { label: 'Removed', guestLabel: 'Removed' },
  };
  // Allowed dish moves: who uses them is checked on the server.
  const LINE_ACTIONS = {
    ready:   { from: ['todo'], to: 'ready' },     // kitchen: dish is on the pass
    unready: { from: ['ready'], to: 'todo' },     // kitchen: tapped by mistake
    served:  { from: ['ready', 'todo'], to: 'served' }, // floor: dish is at the table
    void:    { from: ['todo', 'ready', 'served'], to: 'void' }, // remove from bill, needs a reason
  };

  const ACTIVE_STATUSES = ['new', 'accepted', 'preparing', 'ready'];

  const PAYMENT_METHODS = { card: 'Card', cash: 'Cash', other: 'Other', online: 'Paid online' };
  // Staff record these after taking payment themselves. 'online' is only set by the guest pay flow.
  const STAFF_PAYMENT_METHODS = ['card', 'cash', 'other'];
  const SOURCES = { guest: 'Guest QR', server: 'Server', counter: 'Takeaway' };
  const REQUEST_TYPES = { staff: 'Needs a server', bill: 'Bill requested', paid: 'Paid online' };
  const GUEST_REQUEST_TYPES = ['staff', 'bill'];
  // Tip suggestions on the guest pay screen, in percent of the amount being paid.
  const TIP_PERCENTS = [0, 10, 12.5, 15];

  const LIMITS = {
    maxLines: 40,
    maxQuantity: 20,
    maxNoteLength: 140,
    maxReasonLength: 200,
    maxCovers: 30,
  };

  function canTransition(from, to) { return (TRANSITIONS[from] || []).includes(to); }
  function isActive(status) { return ACTIVE_STATUSES.includes(status); }
  function liveLines(order) { return (order.items || []).filter((l) => l.status !== 'void'); }

  // Work out the order status from its lines. "new" and "cancelled" are set by people and stay.
  function deriveStatus(order) {
    if (order.status === 'new' || order.status === 'cancelled') return order.status;
    const lines = liveLines(order);
    if (!lines.length) return 'cancelled';
    if (lines.every((l) => l.status === 'served')) return 'served';
    if (lines.every((l) => l.status === 'ready' || l.status === 'served')) return 'ready';
    if (lines.some((l) => l.status === 'ready' || l.status === 'served')) return 'preparing';
    return 'accepted';
  }

  function lineTotal(l) { return l.unitPriceSnapshot * l.quantity; }
  function orderTotal(items) {
    return (items || []).reduce((sum, l) => sum + (l.status === 'void' ? 0 : lineTotal(l)), 0);
  }

  const api = {
    STATUS, STATUS_INFO, TRANSITIONS, LINE_STATUS, LINE_INFO, LINE_ACTIONS, ACTIVE_STATUSES,
    PAYMENT_METHODS, STAFF_PAYMENT_METHODS, SOURCES, REQUEST_TYPES, GUEST_REQUEST_TYPES, TIP_PERCENTS, LIMITS,
    canTransition, isActive, liveLines, deriveStatus, lineTotal, orderTotal,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.OrderRules = api;
})(typeof self !== 'undefined' ? self : this);
