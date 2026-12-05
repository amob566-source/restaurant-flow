// Kitchen display per station. Each dish is marked ready on its own and goes to the pass straight away.
// Only orders that a server has sent (or checked) appear here; guest QR orders wait for that check.
(function () {
  'use strict';
  const { esc, api, toast, clock, minutesSince, longPoll, setConn, storageGet, storageSet, allergenConflicts, conflictText } = RF;
  const $ = (id) => document.getElementById(id);
  const LATE_MINUTES = 12;
  const RECENT_MINUTES = 30;

  let view = 'active';
  // A section's own link (/kitchen?station=wok) opens this screen on that section and remembers it.
  const fromUrl = new URLSearchParams(location.search).get('station');
  if (fromUrl) storageSet('rf-station', fromUrl);
  let station = fromUrl || storageGet('rf-station') || 'all';
  let soundOn = storageGet('rf-k-sound') === true;
  let seenTodo = null; // line ids already on screen, to beep only for new dishes
  let data = { orders: [], visits: [], menu: { stations: [] } };
  let poller = null;
  const busy = new Set();

  document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => {
    view = b.dataset.view;
    document.querySelectorAll('[data-view]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    render();
  }));

  function renderStations() {
    const list = [{ id: 'all', name: 'all' }].concat(data.menu.stations);
    if (!list.some((s) => s.id === station)) station = 'all';
    $('stations').innerHTML = list.map((s) => {
      const n = countTodo(s.id);
      return `<button type="button" data-station="${esc(s.id)}" aria-pressed="${s.id === station}">${esc(s.name)}${n ? ` <span class="k-count">${n}</span>` : ''}</button>`;
    }).join('');
  }
  $('stations').addEventListener('click', (e) => {
    const b = e.target.closest('[data-station]'); if (!b) return;
    station = b.dataset.station; storageSet('rf-station', station);
    history.replaceState(null, '', station === 'all' ? '/kitchen' : '/kitchen?station=' + encodeURIComponent(station));
    seenTodo = null; render();
  });
  function renderSound() {
    $('k-sound').innerHTML = (soundOn ? UI.icon('bell') + 'Sound on' : UI.icon('bellOff') + 'Sound off');
    $('k-sound').setAttribute('aria-pressed', String(soundOn));
  }
  $('k-sound').onclick = () => { soundOn = !soundOn; storageSet('rf-k-sound', soundOn); renderSound(); if (soundOn) RF.beep(660); };
  renderSound();
  function checkNewDishes() {
    const ids = new Set();
    sentOrders().forEach((o) => o.items.forEach((l) => { if (l.status === 'todo' && inStation(l, station)) ids.add(l.id); }));
    if (seenTodo && soundOn && [...ids].some((x) => !seenTodo.has(x))) RF.beep(660);
    seenTodo = ids;
  }

  const inStation = (l, st) => st === 'all' || l.station === st;
  const sentOrders = () => data.orders.filter((o) => o.status !== 'new' && o.status !== 'cancelled');
  function countTodo(st) {
    return sentOrders().reduce((s, o) => s + o.items.filter((l) => l.status === 'todo' && inStation(l, st)).reduce((a, l) => a + l.quantity, 0), 0);
  }
  const stationName = (id) => (data.menu.stations.find((s) => s.id === id) || { name: id }).name;

  function ticket(o, mode) {
    const mine = o.items.filter((l) => inStation(l, station) && l.status !== 'void');
    const removed = o.items.filter((l) => inStation(l, station) && l.status === 'void' && l.readyAt === null);
    const others = o.items.filter((l) => !inStation(l, station) && l.status !== 'void');
    const since = o.sentAt || o.createdAt;
    const mins = minutesSince(since);
    const todo = mine.filter((l) => l.status === 'todo');
    const late = mode === 'active' && todo.length && mins >= LATE_MINUTES;
    const a = o.allergy || {};
    const allergens = a.hasAllergy ? a.allergens : [];
    return `<article class="k-ticket${late ? ' late' : ''}${a.hasAllergy ? ' allergy' : ''}" data-id="${o.id}" aria-label="Order ${o.orderNumber}">
      <div class="k-head">
        <span class="k-table">${esc(o.tableName || 'Takeaway')}</span>
        <span class="k-num">#${o.orderNumber}${o.round > 1 ? ` · round ${o.round}` : ''}</span>
      </div>
      <div class="k-time${late ? ' late' : ''}">${clock(since)} · ${mins} min${late ? ' ▲ waiting long' : ''}</div>
      ${a.hasAllergy ? `<div class="k-allergy">${UI.icon('alert')} ALLERGY: ${esc([Allergens.names(a.allergens).join(', '), a.note].filter(Boolean).join(' · '))}</div>` : ''}
      <ul>${mine.map((l) => {
        const c = allergenConflicts(l.allergensSnapshot, allergens);
        return `<li class="k-line k-${l.status}" ${l.status === 'todo' || l.status === 'ready' ? `data-line="${l.id}" role="button" tabindex="0" aria-pressed="${l.status !== 'todo'}"` : ''}>
          ${UI.dish(l.menuItemId, 'k-img')}<span class="qty">${l.quantity}×</span>
          <span class="k-name">${esc(l.itemNameSnapshot)}
            ${l.modifiers.length ? `<span class="k-mods">${l.modifiers.map((m) => esc(m.name)).join(' · ')}</span>` : ''}
            ${l.note ? `<span class="k-note">${UI.icon('alert')} ${esc(l.note)}</span>` : ''}
            ${c.length ? `<span class="k-conflict">${UI.icon('alert')} ${esc(conflictText(c))}</span>` : ''}
          </span>
          <span class="k-state">${l.status === 'todo' ? (station === 'all' ? esc(stationName(l.station)) : 'tap when done') : l.status === 'ready' ? '✓ at the pass' : '✔ served'}</span>
        </li>`;
      }).join('')}
      ${removed.map((l) => `<li class="k-line k-void"><span class="qty">${l.quantity}×</span><span class="k-name"><s>${esc(l.itemNameSnapshot)}</s> <span class="k-mods">REMOVED</span></span></li>`).join('')}
      </ul>
      ${others.length ? `<p class="k-others"><strong>Other sections:</strong> ${others.map((l) => `${l.quantity}× ${esc(l.itemNameSnapshot)} (${esc(stationName(l.station))}${l.status === 'todo' ? ', cooking' : ', ✓ sent'})`).join(' · ')}</p>` : ''}
      ${mode === 'active' && todo.length ? `<button class="btn" data-bump ${busy.has(o.id) ? 'disabled' : ''}>${UI.statusIcon('ready')} ${station === 'all' ? 'All ready' : 'Send ' + esc(stationName(station)) + ' dishes'} (${todo.reduce((s, l) => s + l.quantity, 0)})</button>` : ''}
    </article>`;
  }

  function render() {
    renderStations();
    const one = station !== 'all';
    $('k-section').textContent = one ? stationName(station) + ' section' : '';
    $('k-section').classList.toggle('hidden', !one);
    $('k-help').innerHTML = one
      ? "You only see this section’s dishes. Tap each dish when it’s done: it goes to the pass straight away for a server to take out, without waiting for the other sections."
      : "Showing every section. Tap a dish when it’s ready: it goes to the pass straight away, so it doesn’t wait for the rest of the table. Tap a section above to see only its dishes.";
    const all = sentOrders().slice().sort((a, b) => (a.sentAt || a.createdAt).localeCompare(b.sentAt || b.createdAt));
    if (view === 'done') {
      const cutoff = Date.now() - RECENT_MINUTES * 60000;
      const list = all.filter((o) => {
        const mine = o.items.filter((l) => inStation(l, station) && l.status !== 'void');
        return mine.length && mine.every((l) => l.status !== 'todo') && mine.some((l) => l.readyAt && new Date(l.readyAt).getTime() > cutoff);
      }).reverse();
      $('board').innerHTML = list.length
        ? `<div class="k-grid">${list.map((o) => ticket(o, 'done')).join('')}</div>`
        : `<div class="state"><h2>Nothing finished in the last ${RECENT_MINUTES} minutes</h2><p>Tap a ready dish here to send it back to "to cook".</p></div>`;
      return;
    }
    const list = all.filter((o) => o.items.some((l) => l.status === 'todo' && inStation(l, station)));
    $('board').innerHTML = list.length
      ? `<div class="k-grid">${list.map((o) => ticket(o, 'active')).join('')}</div>`
      : '<div class="state"><h2>Nothing to cook</h2><p>New tickets appear here as soon as a server sends them.</p></div>';
  }

  async function lineAction(orderId, lineId, action) {
    const key = orderId + lineId;
    if (busy.has(key)) return;
    busy.add(key);
    try { await api(`/api/staff/orders/${orderId}/lines/${lineId}`, { method: 'POST', body: { action } }); }
    catch (err) { toast(err.message, true); }
    finally { busy.delete(key); poller.refresh(); }
  }
  function onLine(el) {
    const id = el.closest('.k-ticket').dataset.id;
    const o = data.orders.find((x) => x.id === id);
    const l = o && o.items.find((x) => x.id === el.dataset.line);
    if (!l) return;
    if (l.status === 'todo') { el.classList.replace('k-todo', 'k-ready'); lineAction(id, l.id, 'ready'); }
    else if (l.status === 'ready') lineAction(id, l.id, 'unready');
  }
  $('board').addEventListener('click', async (e) => {
    const li = e.target.closest('[data-line]');
    if (li) return onLine(li);
    const b = e.target.closest('[data-bump]'); if (!b) return;
    const id = b.closest('.k-ticket').dataset.id;
    if (busy.has(id)) return;
    busy.add(id); b.disabled = true;
    try { await api(`/api/staff/orders/${id}/bump`, { method: 'POST', body: { station: station === 'all' ? '' : station } }); }
    catch (err) { toast(err.message, true); }
    finally { busy.delete(id); poller.refresh(); }
  });
  $('board').addEventListener('keydown', (e) => {
    const li = e.target.closest('[data-line]');
    if (li && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onLine(li); }
  });

  async function start() {
    await RF.staffGate($('gate'));
    $('app').classList.remove('hidden');
    poller = longPoll(
      (since, signal) => api(`/api/staff/state${since ? '?since=' + since : ''}`, { signal }),
      (d) => { data = d; render(); checkNewDishes(); },
      (ok) => setConn($('conn'), ok),
    );
    setInterval(() => { if (!busy.size) render(); }, 30000);
  }
  start().catch((err) => {
    $('gate').innerHTML = `<div class="state" role="alert"><h2>Can't load</h2><p>${esc(err.message)}</p></div>`;
  });
})();
