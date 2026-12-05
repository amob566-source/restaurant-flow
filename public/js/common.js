// Small shared browser helpers: API calls, escaping, toasts, staff sign-in gate, long-polling.
(function () {
  'use strict';

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  async function api(path, opts) {
    opts = opts || {};
    const init = { method: opts.method || 'GET', headers: {}, credentials: 'same-origin' };
    if (opts.body !== undefined) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(opts.body);
    }
    if (opts.signal) init.signal = opts.signal;
    let res;
    try { res = await fetch(path, init); }
    catch (e) {
      if (e.name === 'AbortError') throw e;
      const err = new Error('Can\'t reach the restaurant system. Check the Wi-Fi and try again.');
      err.network = true; throw err;
    }
    let data = null;
    try { data = await res.json(); } catch (e) { if (e.name === 'AbortError') throw e; data = null; }
    if (!res.ok) {
      const err = new Error((data && data.error) || `Something went wrong (${res.status}).`);
      err.status = res.status; err.code = data && data.code; err.details = data && data.details;
      throw err;
    }
    return data;
  }

  let toastTimer;
  function toast(msg, isError) {
    let el = document.getElementById('toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'toast'; el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite');
      document.body.appendChild(el);
    }
    el.className = 'toast' + (isError ? ' error' : '');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), isError ? 6000 : 3000);
  }

  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'r' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
  }

  function clock(iso) {
    return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  }
  function minutesSince(iso) {
    return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  }
  function ago(iso) {
    const m = minutesSince(iso);
    if (m < 1) return 'just now';
    if (m < 60) return m + ' min ago';
    return Math.floor(m / 60) + ' h ' + (m % 60) + ' min ago';
  }

  function statusBadge(status) {
    const info = OrderRules.STATUS_INFO[status] || { label: status, symbol: '' };
    return `<span class="badge st-${esc(status)}">${UI.statusIcon(status)}${esc(info.label)}</span>`;
  }

  function storageGet(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } }
  function storageSet(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch { /* ignore */ } }

  // Shows a PIN form if the server requires staff sign-in. Resolves with session info.
  async function staffGate(rootEl) {
    const s = await api('/api/session');
    if (s.demoMode) {
      const bar = document.createElement('div');
      bar.className = 'notice notice-demo';
      bar.innerHTML = '<strong>DEMO MODE</strong> — no STAFF_PIN set. Staff, kitchen and admin screens are open to anyone on this network.';
      document.body.prepend(bar);
    }
    if (s.staff) return s;
    return new Promise((resolve) => {
      rootEl.innerHTML = `
        <form class="gate" id="gate-form">
          <h1>Staff sign-in</h1>
          <div class="field">
            <label for="pin">Staff PIN</label>
            <input id="pin" type="password" inputmode="numeric" autocomplete="current-password" required>
          </div>
          <p id="gate-err" class="notice notice-error hidden" role="alert"></p>
          <button class="btn btn-block btn-lg" type="submit">Sign in</button>
        </form>`;
      const form = rootEl.querySelector('#gate-form');
      const errEl = rootEl.querySelector('#gate-err');
      rootEl.querySelector('#pin').focus();
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = form.querySelector('button');
        btn.disabled = true;
        try {
          await api('/api/login', { method: 'POST', body: { pin: form.pin.value } });
          rootEl.innerHTML = '';
          resolve(Object.assign(s, { staff: true }));
        } catch (err) {
          errEl.textContent = err.message; errEl.classList.remove('hidden');
          btn.disabled = false;
        }
      });
    });
  }

  // Long-poll loop. fetchFn(since) must return { version, ... }. onData called on each change.
  function longPoll(fetchFn, onData, onConn) {
    let since = 0;
    let stopped = false;
    let failures = 0;
    let controller = null;
    async function loop() {
      while (!stopped) {
        try {
          controller = new AbortController();
          const data = await fetchFn(since, controller.signal);
          failures = 0;
          onConn && onConn(true);
          if (data.version !== since) { since = data.version; onData(data); }
        } catch (err) {
          if (stopped) return;
          if (err.name === 'AbortError') continue; // refresh() was called
          if (err.status === 401 && err.code === 'AUTH') { location.reload(); return; }
          failures += 1;
          onConn && onConn(false, err);
          await new Promise((r) => setTimeout(r, Math.min(15000, 1000 * 2 ** Math.min(failures, 4))));
        }
      }
    }
    loop();
    return {
      // Force an immediate refresh (e.g. after the user changes filters).
      refresh() { since = 0; if (controller) controller.abort(); },
      stop() { stopped = true; if (controller) controller.abort(); },
    };
  }

  function setConn(el, ok) {
    if (!el) return;
    el.classList.toggle('offline', !ok);
    el.textContent = ok ? 'Live' : 'Offline — retrying…';
  }

  // ---------- allergens, calories, diet ----------
  function kcal(n) { return n === null || n === undefined ? '' : `${n} kcal`; }
  function dietTags(tags) {
    if (!tags || !tags.length) return '';
    if (tags.includes('vegan')) return '<span class="diet" title="Vegan">VG</span>';
    if (tags.includes('vegetarian')) return '<span class="diet" title="Vegetarian">V</span>';
    return '';
  }
  // Allergen keys -> "Contains: gluten, soya". null = not entered.
  function allergenText(list) {
    if (list === null || list === undefined) return 'Allergen information: please ask a member of staff.';
    if (!list.length) return 'Contains none of the 14 main allergens.';
    return 'Contains: ' + Allergens.names(list).join(', ') + '.';
  }
  // Which of the table's allergens a dish contains. Unknown dish allergens = treat as a conflict.
  function allergenConflicts(dishAllergens, tableAllergens) {
    if (!tableAllergens || !tableAllergens.length) return [];
    if (dishAllergens === null || dishAllergens === undefined) return ['unknown'];
    return tableAllergens.filter((a) => dishAllergens.includes(a));
  }
  function conflictText(c) {
    return c.includes('unknown') ? 'allergens not entered' : 'contains ' + Allergens.names(c).join(', ');
  }

  // Short alert sound. Browsers only allow sound after the user has tapped something on the page.
  let audioCtx = null;
  function beep(freq, times) {
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      for (let k = 0; k < (times || 2); k += 1) {
        const t = k * 0.25;
        const o = audioCtx.createOscillator(); const g = audioCtx.createGain();
        o.frequency.value = freq || 880; o.connect(g); g.connect(audioCtx.destination);
        g.gain.setValueAtTime(0.2, audioCtx.currentTime + t);
        g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + t + 0.2);
        o.start(audioCtx.currentTime + t); o.stop(audioCtx.currentTime + t + 0.2);
      }
    } catch { /* audio not available */ }
  }

  // Close <dialog>s on backdrop click or [data-close]
  function wireDialogs(root) {
    (root || document).querySelectorAll('dialog').forEach((d) => {
      if (d.dataset.wired) return;
      d.dataset.wired = '1';
      d.addEventListener('click', (e) => {
        if (e.target.closest('[data-close]') || (e.target === d && !d.hasAttribute('data-sticky'))) d.close();
      });
    });
  }

  window.RF = {
    esc, api, toast, uuid, clock, ago, minutesSince, statusBadge, storageGet, storageSet, staffGate, longPoll, setConn,
    kcal, dietTags, allergenText, allergenConflicts, conflictText, wireDialogs, beep,
  };
})();
