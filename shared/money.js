// Money helpers shared by the server (require) and the browser (window.Money).
// All prices are stored as integer minor units (pence). Change CURRENCY/LOCALE here only.
(function (root) {
  'use strict';
  const CURRENCY = 'GBP';
  const LOCALE = 'en-GB';
  const formatter = new Intl.NumberFormat(LOCALE, { style: 'currency', currency: CURRENCY });

  function formatMoney(minorUnits) {
    const n = Number.isInteger(minorUnits) ? minorUnits : 0;
    return formatter.format(n / 100);
  }

  // "12.5" / "12.50" / "£12.50" -> 1250. Returns null when invalid. Uses string maths, no floats.
  function parseMoneyToMinor(input) {
    const s = String(input == null ? '' : input).trim().replace(/^£/, '');
    const m = /^(\d{1,6})(?:\.(\d{1,2}))?$/.exec(s);
    if (!m) return null;
    const pence = (m[2] || '').padEnd(2, '0');
    return parseInt(m[1], 10) * 100 + parseInt(pence, 10);
  }

  // 1250 -> "12.50" (for form inputs)
  function minorToInput(minorUnits) {
    const n = Number.isInteger(minorUnits) ? minorUnits : 0;
    return Math.floor(n / 100) + '.' + String(n % 100).padStart(2, '0');
  }

  const api = { CURRENCY, LOCALE, formatMoney, parseMoneyToMinor, minorToInput };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Money = api;
})(typeof self !== 'undefined' ? self : this);
