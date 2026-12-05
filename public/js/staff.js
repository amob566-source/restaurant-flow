// Floor screen for servers (phone, iPad or till): tables, guest orders to check, the pass, taking orders,
// payments and closing tables. All rules are checked again on the server.
(function () {
  'use strict';
  const { esc, api, toast, uuid, clock, minutesSince, longPoll, setConn, storageGet, storageSet, allergenConflicts, conflictText } = RF;
  const { formatMoney, parseMoneyToMinor, minorToInput } = Money;
  const { dish, icon } = UI;
  const R = OrderRules;
  const $ = (id) => document.getElementById(id);
  RF.wireDialogs();

  let state = { tables: [], visits: [], orders: [], requests: [], menu: { categories: [], items: [], modifierGroups: [], stations: [] } };
  let poller = null;
  let openVisitId = null; // table dialog showing this visit
  let seen = null; // alert ids already beeped for
  let soundOn = !!storageGet('rf-sound');
  const busy = new Set();

  $('server-name').value = storageGet('rf-server-name') || '';
  $('server-name').addEventListener('change', () => storageSet('rf-server-name', $('server-name').value.trim()));

  // ---------- helpers ----------
  const visitById = (id) => state.visits.find((v) => v.id === id);
  const ordersOf = (v) => state.orders.filter((o) => o.visitId === v.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const itemById = (id) => state.menu.items.find((i) => i.id === id);
  const stationName = (id) => (state.menu.stations.find((s) => s.id === id) || { name: id }).name;
  const reqsOf = (v) => state.requests.filter((r) => v.tableId && r.tableId === v.tableId);
  function allergyLabel(a) {
    if (!a || !a.hasAllergy) return '';
    return [Allergens.names(a.allergens).join(', '), a.note].filter(Boolean).join(' · ');
  }
  async function act(key, fn, okMsg) {
    if (busy.has(key)) return false;
    busy.add(key);
    try { await fn(); if (okMsg) toast(okMsg); return true; }
    catch (err) { toast(err.message, true); return false; }
    finally { busy.delete(key); poller.refresh(); }
  }

  // ---------- tabs ----------
  let tab = 'floor';
  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
    tab = t.dataset.tab;
    document.querySelectorAll('.tab').forEach((x) => x.setAttribute('aria-selected', String(x === t)));
    ['floor', 'pass', 'avail', 'closed'].forEach((n) => $('panel-' + n).classList.toggle('hidden', n !== tab));
    if (tab === 'closed') loadClosed();
  }));

  // ---------- sound ----------
  let audioCtx = null;
  function beep() {
    if (!soundOn) return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      [0, 0.25].forEach((t) => {
        const o = audioCtx.createOscillator(); const g = audioCtx.createGain();
        o.frequency.value = 880; o.connect(g); g.connect(audioCtx.destination);
        g.gain.setValueAtTime(0.2, audioCtx.currentTime + t);
        g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + t + 0.2);
        o.start(audioCtx.currentTime + t); o.stop(audioCtx.currentTime + t + 0.2);
      });
    } catch { /* audio not available */ }
  }
  function renderSound() {
    $('sound-btn').innerHTML = soundOn ? icon('bell') + 'Sound on' : icon('bellOff') + 'Sound off';
    $('sound-btn').setAttribute('aria-pressed', String(soundOn));
  }
  $('sound-btn').onclick = () => { soundOn = !soundOn; storageSet('rf-sound', soundOn); renderSound(); if (soundOn) beep(); };
  renderSound();

  // ---------- alerts: calls, bill requests, online payments, guest orders to check ----------
  const reqIcon = (t) => icon(t === 'bill' ? 'receipt' : t === 'staff' ? 'hand' : t === 'paid' ? 'check' : 'sparkle');
  function alertList() {
    const out = [];
    state.requests.forEach((r) => {
      const v = state.visits.find((x) => x.status === 'open' && x.tableId === r.tableId);
      out.push({ id: 'r' + r.id, kind: r.type, at: r.at, label: r.tableName, text: R.REQUEST_TYPES[r.type] + (r.note ? ' · ' + r.note : ''), requestId: r.id, visitId: v && v.id, tableId: r.tableId });
    });
    state.orders.filter((o) => o.status === 'new').forEach((o) => {
      out.push({ id: 'o' + o.id, kind: 'check', at: o.createdAt, label: o.tableName, text: `Guest order #${o.orderNumber} to check${o.allergy.hasAllergy ? ' · ALLERGY' : ''}`, visitId: o.visitId, allergy: o.allergy.hasAllergy });
    });
    return out.sort((a, b) => a.at.localeCompare(b.at));
  }
  function renderAlerts() {
    const list = alertList();
    $('alerts').innerHTML = list.map((a) => `<div class="alert alert-${a.kind}${a.allergy ? ' alert-allergy' : ''}">
      ${reqIcon(a.kind)}
      <strong>${esc(a.label)}</strong><span>${esc(a.text)}</span><span class="muted small">${minutesSince(a.at)} min</span>
      <span class="spacer"></span>
      ${a.visitId ? `<button class="btn btn-sm" data-open-visit="${a.visitId}">${a.kind === 'check' ? 'Check order' : 'Open table'}</button>` : ''}
      ${a.requestId ? `<button class="btn btn-sm btn-plain" data-resolve="${a.requestId}">Done</button>` : ''}
    </div>`).join('');
  }
  $('alerts').addEventListener('click', (e) => {
    const o = e.target.closest('[data-open-visit]');
    if (o) return openTable(o.dataset.openVisit);
    const r = e.target.closest('[data-resolve]');
    if (r) act('req' + r.dataset.resolve, () => api(`/api/staff/requests/${r.dataset.resolve}/resolve`, { method: 'POST' }));
  });

  // ---------- floor ----------
  function tableCard(t, v) {
    if (!v) {
      return `<button class="t-card free${t.active ? '' : ' off'}" data-seat="${esc(t.id)}">
        <span class="t-name">${esc(t.displayName)}</span>
        <span class="t-meta">${t.seats} seats · ${t.active ? 'free' : 'QR ordering off'}</span>
        <span class="t-cta">${icon('users')} Seat</span>
      </button>`;
    }
    const x = v.totals;
    const reqs = reqsOf(v);
    const flags = [];
    if (v.allergy.hasAllergy) flags.push(`<span class="flag flag-allergy">${icon('alert')} Allergy</span>`);
    if (x.toCheck) flags.push(`<span class="flag flag-check">${x.toCheck} to check</span>`);
    if (x.ready) flags.push(`<span class="flag flag-ready">${x.ready} ready</span>`);
    if (x.cooking) flags.push(`<span class="flag">${x.cooking} cooking</span>`);
    reqs.filter((r) => r.type !== 'paid').forEach((r) => flags.push(`<span class="flag flag-req">${esc(R.REQUEST_TYPES[r.type])}</span>`));
    if (x.total > 0 && x.remaining <= 0 && !x.toCheck) flags.push(`<span class="flag flag-paid">${icon('check')} Paid · ready to close</span>`);
    const urgent = x.toCheck || reqs.length || x.ready;
    return `<button class="t-card seated${urgent ? ' urgent' : ''}${v.allergy.hasAllergy ? ' has-allergy' : ''}" data-visit="${v.id}">
      <span class="t-name">${esc(v.label)}</span>
      <span class="t-meta">${v.covers ? v.covers + ' ppl · ' : ''}${minutesSince(v.openedAt)} min</span>
      <span class="t-flags">${flags.join('') || '<span class="flag">No orders yet</span>'}</span>
      <span class="t-bill">${formatMoney(x.total)}${x.paid ? ` · <span class="muted">${formatMoney(x.remaining)} left</span>` : ''}</span>
    </button>`;
  }
  function renderFloor() {
    const open = state.visits.filter((v) => v.status === 'open');
    const cards = state.tables.map((t) => tableCard(t, open.find((v) => v.tableId === t.id)));
    open.filter((v) => !v.tableId).forEach((v) => cards.push(tableCard(null, v)));
    $('floor').innerHTML = cards.join('') || '<div class="state">No tables. Add them in Admin.</div>';
    const seated = open.filter((v) => v.tableId).length;
    const covers = open.reduce((s, v) => s + (v.covers || 0), 0);
    $('floor-summary').textContent = `${seated} of ${state.tables.length} tables seated · ${covers} guests`;
  }
  $('floor').addEventListener('click', (e) => {
    const s = e.target.closest('[data-seat]');
    if (s) return openSeat({ tableId: s.dataset.seat });
    const v = e.target.closest('[data-visit]');
    if (v) openTable(v.dataset.visit);
  });
  $('takeaway-btn').onclick = () => openSeat({ takeaway: true });

  // ---------- seat / edit allergy ----------
  let seatCtx = null; // { tableId, takeaway, visitId }
  let covers = 2;
  $('seat-allergens').innerHTML = Allergens.LIST.map((a) =>
    `<label class="chip-check"><input type="checkbox" name="al" value="${a.key}"><span>${esc(a.label)}</span></label>`).join('');
  function syncCovers() { $('cov-out').textContent = covers; $('cov-minus').disabled = covers <= 1; $('cov-plus').disabled = covers >= R.LIMITS.maxCovers; }
  $('cov-minus').onclick = () => { covers = Math.max(1, covers - 1); syncCovers(); };
  $('cov-plus').onclick = () => { covers = Math.min(R.LIMITS.maxCovers, covers + 1); syncCovers(); };
  $('seat-form').addEventListener('change', (e) => {
    if (e.target.name === 'has') $('seat-allergy').classList.toggle('hidden', e.target.value !== 'yes');
  });
  function openSeat(ctx) {
    seatCtx = ctx;
    const f = $('seat-form');
    f.reset();
    const v = ctx.visitId && visitById(ctx.visitId);
    const t = ctx.tableId && state.tables.find((x) => x.id === ctx.tableId);
    covers = v ? (v.covers || 2) : Math.min(2, t ? t.seats : 2);
    $('seat-title').textContent = v ? `${v.label}: people & allergies` : ctx.takeaway ? 'New takeaway' : `Seat ${t.displayName}`;
    $('seat-submit').textContent = v ? 'Save' : ctx.takeaway ? 'Start takeaway' : 'Open table';
    $('covers-field').classList.toggle('hidden', !!ctx.takeaway || !!(v && !v.tableId));
    if (v && v.allergy.asked) {
      f.querySelector(`[name=has][value=${v.allergy.hasAllergy ? 'yes' : 'no'}]`).checked = true;
      f.querySelectorAll('[name=al]').forEach((c) => { c.checked = v.allergy.allergens.includes(c.value); });
      $('seat-note').value = v.allergy.note || '';
    }
    $('seat-allergy').classList.toggle('hidden', !(v && v.allergy.hasAllergy));
    $('seat-error').classList.add('hidden');
    syncCovers();
    $('seat-dlg').showModal();
  }
  $('seat-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const err = $('seat-error');
    const has = (f.querySelector('[name=has]:checked') || {}).value;
    if (!has) { err.textContent = 'Ask the table about allergies and choose an answer.'; err.classList.remove('hidden'); return; }
    const allergy = { hasAllergy: has === 'yes', allergens: [...f.querySelectorAll('[name=al]:checked')].map((c) => c.value), note: $('seat-note').value.trim() };
    if (allergy.hasAllergy && !allergy.allergens.length && !allergy.note) { err.textContent = 'Tick the allergens or describe the allergy.'; err.classList.remove('hidden'); return; }
    const ctx = seatCtx;
    const showCovers = !$('covers-field').classList.contains('hidden');
    try {
      let visit;
      if (ctx.visitId) {
        visit = (await api(`/api/staff/visits/${ctx.visitId}`, { method: 'PUT', body: { covers: showCovers ? covers : undefined, allergy, replaceAllergy: true } })).visit;
        toast('Saved');
      } else {
        visit = (await api('/api/staff/visits', { method: 'POST', body: { tableId: ctx.tableId || null, covers: showCovers ? covers : '', allergy } })).visit;
      }
      $('seat-dlg').close();
      poller.refresh();
      await waitFor(() => visitById(visit.id));
      openTable(visit.id);
      if (!ctx.visitId) openPad(visit.id);
    } catch (ex) { err.textContent = ex.message; err.classList.remove('hidden'); }
  });
  // wait until the next poll has the new data (max ~3 s)
  async function waitFor(fn) {
    for (let i = 0; i < 30 && !fn(); i++) await new Promise((r) => setTimeout(r, 100));
  }

  // ---------- table dialog ----------
  function lineHtml(o, l, tableAllergens) {
    const c = allergenConflicts(l.allergensSnapshot, tableAllergens);
    const st = o.status === 'new' && l.status === 'todo' ? { label: 'Not sent yet' } : R.LINE_INFO[l.status];
    const key = o.id + l.id;
    const dis = busy.has(key) ? 'disabled' : '';
    return `<li class="line line-${l.status}">
      ${dish(l.menuItemId, 'mini')}
      <span class="qty">${l.quantity}×</span>
      <span class="grow"><strong>${esc(l.itemNameSnapshot)}</strong>
        ${l.modifiers.length ? `<span class="mods">${esc(DishPicker.modsText(l.modifiers))}</span>` : ''}
        ${l.note ? `<span class="item-note">Note: ${esc(l.note)}</span>` : ''}
        ${c.length && l.status !== 'void' ? `<span class="conflict">${icon('alert')} ${esc(conflictText(c))}</span>` : ''}
        ${l.status === 'void' ? `<span class="muted small">Removed: ${esc(l.voidReason || '')}</span>` : ''}
      </span>
      <span class="line-side">
        <span class="dish-status ds-${l.status}">${esc(st.label)}${l.status === 'todo' ? ' · ' + esc(stationName(l.station)) : ''}</span>
        <span class="small">${formatMoney(l.unitPriceSnapshot * l.quantity)}</span>
        <span class="line-btns">
          ${o.status !== 'new' && (l.status === 'ready' || l.status === 'todo') ? `<button class="btn btn-sm${l.status === 'ready' ? '' : ' btn-plain'}" data-line="served" data-o="${o.id}" data-l="${l.id}" ${dis}>Served</button>` : ''}
          ${l.status !== 'void' ? `<button class="btn btn-sm btn-plain" data-line="void" data-o="${o.id}" data-l="${l.id}" ${dis}>Remove</button>` : ''}
        </span>
      </span>
    </li>`;
  }
  function renderTable() {
    const v = visitById(openVisitId);
    if (!v) {
      if ($('table-dlg').open) { $('table-dlg').close(); toast('That table has been closed.'); }
      openVisitId = null; return;
    }
    const x = v.totals;
    const orders = ordersOf(v);
    const tableAllergens = v.allergy.hasAllergy ? v.allergy.allergens : [];
    const pays = v.payments.filter((p) => !p.voided);
    const scroll = $('table-body').querySelector('.dlg-body');
    const top = scroll ? scroll.scrollTop : 0;
    $('table-body').innerHTML = `
      <div class="tv-head">
        <div><h2 id="tv-title">${esc(v.label)}</h2>
          <p class="muted small">${v.covers ? v.covers + ' people · ' : ''}opened ${clock(v.openedAt)} (${minutesSince(v.openedAt)} min)</p></div>
        <span class="spacer"></span>
        <button class="btn btn-plain btn-sm" data-edit-seat>${icon('edit')} People &amp; allergies</button>
        <button class="icon-btn" type="button" data-close aria-label="Close">×</button>
      </div>
      <div class="dlg-body">
        ${v.allergy.hasAllergy
          ? `<div class="allergy-box">${icon('alert')} <div><strong>ALLERGY</strong> · ${esc(allergyLabel(v.allergy))}
              <div class="small">Check every dish against this. Recorded by ${esc(v.allergy.recordedBy || '')} at ${v.allergy.at ? clock(v.allergy.at) : ''}.</div></div></div>`
          : `<p class="small muted allergy-ok">${icon('check')} Asked about allergies: none${v.allergy.at ? ' (' + clock(v.allergy.at) + ')' : ''}.</p>`}
        ${reqsOf(v).map((r) => `<div class="alert alert-${r.type}">${reqIcon(r.type)} <strong>${esc(R.REQUEST_TYPES[r.type])}</strong>${r.note ? ` <span class="small">${esc(r.note)}</span>` : ''} <span class="muted small">${minutesSince(r.at)} min</span><span class="spacer"></span>
          <button class="btn btn-sm btn-plain" data-resolve="${r.id}">Done</button></div>`).join('')}
        ${orders.length ? orders.map((o) => `
          <section class="round${o.status === 'new' ? ' to-check' : ''}">
            <div class="round-head">
              <strong>Round ${o.round}</strong><span class="muted small">#${o.orderNumber} · ${esc(R.SOURCES[o.source] || o.source)}${o.takenBy ? ' (' + esc(o.takenBy) + ')' : ''} · ${clock(o.createdAt)}</span>
              <span class="spacer"></span>${RF.statusBadge(o.status)}
            </div>
            ${o.status === 'new' ? `<div class="check-bar"><span>Guest ordered by QR. Check it with the table${o.allergy.hasAllergy ? ' — <strong>allergy table</strong>' : ''}, then send it.</span>
              <button class="btn" data-send="${o.id}" ${busy.has(o.id) ? 'disabled' : ''}>Send to kitchen</button>
              <button class="btn btn-danger" data-cancel="${o.id}">Cancel order</button></div>` : ''}
            ${o.cancellationReason ? `<p class="cancel-reason">Cancelled: ${esc(o.cancellationReason)}</p>` : ''}
            <ul class="lines">${o.items.map((l) => lineHtml(o, l, tableAllergens)).join('')}</ul>
          </section>`).join('') : '<div class="state" style="padding:24px"><p>No orders yet.</p></div>'}
        <section class="bill">
          <div class="totals"><span>Bill total</span><span>${formatMoney(x.total)}</span></div>
          ${pays.map((p) => `<div class="pay-row"><span>${esc(R.PAYMENT_METHODS[p.method])}${p.demo ? ' (demo)' : ''} · ${clock(p.at)}${p.ref ? ` <span class="muted small">${esc(p.ref)}</span>` : ''}</span>
            <span>${formatMoney(p.amountInMinorUnits)}${p.tipInMinorUnits ? ` <span class="muted small">+ ${formatMoney(p.tipInMinorUnits)} tip</span>` : ''}</span>
            <button class="btn btn-sm btn-plain" data-unpay="${p.id}">${p.method === 'online' ? 'Refund' : 'Undo'}</button></div>`).join('')}
          ${pays.length ? `<div class="totals"><span>Left to pay</span><span>${formatMoney(x.remaining)}</span></div>` : ''}
          ${x.tips ? `<p class="small muted">Tips recorded: ${formatMoney(x.tips)}</p>` : ''}
        </section>
      </div>
      <div class="dlg-actions">
        <button class="btn btn-lg" data-pad>${icon('plus')} Add order</button>
        <button class="btn btn-outline btn-lg" data-pay ${x.remaining > 0 ? '' : 'disabled'}>${icon('pound')} Take payment</button>
        <button class="btn btn-plain btn-lg" data-close-table>Close table</button>
      </div>`;
    const sc = $('table-body').querySelector('.dlg-body');
    if (sc) sc.scrollTop = top;
  }
  function openTable(visitId) {
    openVisitId = visitId;
    renderTable();
    if (openVisitId && !$('table-dlg').open) $('table-dlg').showModal();
  }
  $('table-dlg').addEventListener('close', () => { openVisitId = null; });
  $('table-body').addEventListener('click', (e) => {
    const v = visitById(openVisitId);
    if (!v) return;
    const b = e.target.closest('button');
    if (!b) return;
    if (b.hasAttribute('data-edit-seat')) return openSeat({ visitId: v.id });
    if (b.hasAttribute('data-pad')) return openPad(v.id);
    if (b.hasAttribute('data-pay')) return openPay(v.id);
    if (b.dataset.resolve) return act('req' + b.dataset.resolve, () => api(`/api/staff/requests/${b.dataset.resolve}/resolve`, { method: 'POST' }));
    if (b.dataset.send) {
      return act(b.dataset.send, () => api(`/api/staff/orders/${b.dataset.send}/status`, { method: 'POST', body: { status: 'accepted' } }), 'Sent to the kitchen');
    }
    if (b.dataset.cancel) {
      const o = state.orders.find((x) => x.id === b.dataset.cancel);
      return askReason({ title: `Cancel order #${o.orderNumber}?`, sub: v.label, presets: ['Guest changed their mind', 'Duplicate order', 'Ordered at the wrong table', 'Allergy concern'], ok: 'Cancel order' },
        (reason) => act(o.id, () => api(`/api/staff/orders/${o.id}/status`, { method: 'POST', body: { status: 'cancelled', reason } }), 'Order cancelled'));
    }
    if (b.dataset.line === 'served') {
      return act(b.dataset.o + b.dataset.l, () => api(`/api/staff/orders/${b.dataset.o}/lines/${b.dataset.l}`, { method: 'POST', body: { action: 'served' } }));
    }
    if (b.dataset.line === 'void') {
      const o = state.orders.find((x) => x.id === b.dataset.o);
      const l = o.items.find((x) => x.id === b.dataset.l);
      return askReason({ title: `Remove ${l.itemNameSnapshot}?`, sub: `${formatMoney(l.unitPriceSnapshot * l.quantity)} comes off the bill. The kitchen sees it as removed.`,
        presets: ['Guest changed their mind', 'Entered by mistake', 'Dish not good enough', 'Took too long', 'Allergy concern'], ok: 'Remove dish' },
      (reason) => act(o.id + l.id, () => api(`/api/staff/orders/${o.id}/lines/${l.id}`, { method: 'POST', body: { action: 'void', reason } }), 'Dish removed'));
    }
    if (b.dataset.unpay) {
      const pay = v.payments.find((p) => p.id === b.dataset.unpay);
      if (pay && pay.method === 'online') {
        // A guest's online payment: tap twice. In the demo nothing is refunded for real.
        if (!b.dataset.armed) { b.dataset.armed = '1'; b.textContent = 'Tap again to refund'; return; }
        return act('pay' + b.dataset.unpay, () => api(`/api/staff/visits/${v.id}/payments/${b.dataset.unpay}/void`, { method: 'POST' }), 'Refund recorded (demo)');
      }
      return act('pay' + b.dataset.unpay, () => api(`/api/staff/visits/${v.id}/payments/${b.dataset.unpay}/void`, { method: 'POST' }), 'Payment undone');
    }
    if (b.hasAttribute('data-close-table')) return closeTable(v);
  });

  async function closeTable(v) {
    const x = v.totals;
    if (x.cooking || x.ready) {
      if (!confirmInline(`${x.cooking + x.ready} dish(es) not marked served yet. Close anyway?`)) return;
    }
    try {
      await api(`/api/staff/visits/${v.id}/close`, { method: 'POST', body: {} });
      toast(`${v.label} closed`);
      $('table-dlg').close();
      poller.refresh();
    } catch (err) {
      if (err.code !== 'NOT_PAID') return toast(err.message, true);
      askReason({ title: 'Close an unpaid bill?', sub: `${formatMoney(x.remaining)} is not paid. Only do this with a manager.`, presets: ['Walked out', 'Manager comp', 'Staff meal', 'Training / test'], ok: 'Close unpaid' },
        (reason) => act('close' + v.id, async () => { await api(`/api/staff/visits/${v.id}/close`, { method: 'POST', body: { force: true, reason } }); $('table-dlg').close(); }, `${v.label} closed`));
    }
  }
  // The close-table check uses a second tap instead of a browser pop-up.
  let confirmKey = null;
  function confirmInline(msg) {
    if (confirmKey === msg) { confirmKey = null; return true; }
    confirmKey = msg; toast(msg + ' Tap Close table again to confirm.', true);
    setTimeout(() => { if (confirmKey === msg) confirmKey = null; }, 5000);
    return false;
  }

  // ---------- reason dialog ----------
  let reasonCb = null;
  function askReason(o, cb) {
    reasonCb = cb;
    $('reason-title').textContent = o.title;
    $('reason-sub').textContent = o.sub || '';
    $('reason-preset').innerHTML = o.presets.map((p) => `<option>${esc(p)}</option>`).join('') + '<option value="other">Other (type below)</option>';
    $('reason-text').value = '';
    $('reason-ok').textContent = o.ok || 'Confirm';
    $('reason-error').classList.add('hidden');
    $('reason-dlg').showModal();
  }
  $('reason-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const preset = $('reason-preset').value;
    const extra = $('reason-text').value.trim();
    if (preset === 'other' && !extra) { $('reason-error').textContent = 'Please type a reason.'; $('reason-error').classList.remove('hidden'); return; }
    $('reason-dlg').close();
    if (reasonCb) reasonCb(preset === 'other' ? extra : (extra ? `${preset} — ${extra}` : preset));
  });

  // ---------- payment ----------
  let payVisit = null;
  let splitN = 1;
  function syncSplit() {
    const v = visitById(payVisit);
    if (!v) return;
    const rem = v.totals.remaining;
    const each = Math.ceil(rem / splitN);
    $('split-n').textContent = splitN;
    $('split-minus').disabled = splitN <= 1;
    $('split-use').textContent = splitN > 1 ? `${formatMoney(each)} each · use` : 'Whole bill · use';
    $('split-use').dataset.amount = splitN > 1 ? Math.min(each, rem) : rem;
  }
  // Changing the split fills the amount straight away, so the server can't charge the whole bill by mistake.
  const fillSplit = () => { $('pay-amount').value = minorToInput(Number($('split-use').dataset.amount)); };
  $('split-minus').onclick = () => { splitN = Math.max(1, splitN - 1); syncSplit(); fillSplit(); };
  $('split-plus').onclick = () => { splitN = Math.min(30, splitN + 1); syncSplit(); fillSplit(); };
  $('split-use').onclick = () => { $('pay-amount').value = minorToInput(Number($('split-use').dataset.amount)); };
  function openPay(visitId) {
    const v = visitById(visitId);
    payVisit = visitId;
    splitN = 1;
    $('pay-sub').textContent = `${v.label} · bill ${formatMoney(v.totals.total)} · left to pay ${formatMoney(v.totals.remaining)}`;
    $('pay-form').reset();
    $('pay-amount').value = minorToInput(v.totals.remaining);
    $('pay-error').classList.add('hidden');
    syncSplit();
    $('pay-dlg').showModal();
  }
  $('pay-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const amount = parseMoneyToMinor($('pay-amount').value);
    const tip = $('pay-tip').value.trim() ? parseMoneyToMinor($('pay-tip').value) : 0;
    const err = $('pay-error');
    if (amount === null || tip === null) { err.textContent = 'Amounts must look like 12.50'; err.classList.remove('hidden'); return; }
    const method = (e.target.querySelector('[name=method]:checked') || {}).value;
    try {
      const r = await api(`/api/staff/visits/${payVisit}/payments`, { method: 'POST', body: { amountInMinorUnits: amount, tipInMinorUnits: tip, method } });
      $('pay-dlg').close();
      toast(r.totals.remaining > 0 ? `Recorded. ${formatMoney(r.totals.remaining)} left to pay.` : 'Bill fully paid. You can close the table.');
      poller.refresh();
    } catch (ex) { err.textContent = ex.message; err.classList.remove('hidden'); }
  });

  // ---------- order pad ----------
  let pad = null; // { visitId, lines: [{ key, menuItemId, quantity, note, options }], reqId, cat }
  function openPad(visitId) {
    const v = visitById(visitId);
    if (!v) return;
    if (!pad || pad.visitId !== visitId) pad = { visitId, lines: [], reqId: null, cat: null };
    $('pad-title').textContent = `Add order · ${v.label}`;
    $('pad-allergy').innerHTML = v.allergy.hasAllergy ? `<span class="flag flag-allergy">${icon('alert')} ${esc(allergyLabel(v.allergy))}</span>` : '';
    $('pad-search').value = '';
    $('pad-error').classList.add('hidden');
    renderPad();
    $('pad-dlg').showModal();
  }
  $('pad-close').onclick = () => $('pad-dlg').close();
  function padAllergens() { const v = pad && visitById(pad.visitId); return v && v.allergy.hasAllergy ? v.allergy.allergens : []; }
  function renderPad() {
    const { categories, items } = state.menu;
    const q = $('pad-search').value.trim().toLowerCase();
    if (!pad.cat || !categories.some((c) => c.id === pad.cat)) pad.cat = categories[0] && categories[0].id;
    $('pad-cats').innerHTML = categories.map((c) => `<button type="button" class="pill${!q && c.id === pad.cat ? ' active' : ''}" data-cat="${esc(c.id)}">${esc(c.name)}</button>`).join('');
    const list = q ? items.filter((i) => i.name.toLowerCase().includes(q)) : items.filter((i) => i.categoryId === pad.cat);
    const ta = padAllergens();
    $('pad-items').innerHTML = list.map((i) => {
      const c = allergenConflicts(i.allergens, ta);
      return `<button type="button" class="pad-item${i.available ? '' : ' off'}${c.length ? ' conflict' : ''}" data-pick="${esc(i.id)}" ${i.available ? '' : 'disabled'}>
        <span class="pi-name">${esc(i.name)} ${RF.dietTags(i.tags)}</span>
        <span class="pi-price">${formatMoney(i.priceInMinorUnits)}${(i.modifierGroupIds || []).length ? ' · options' : ''}</span>
        ${i.available ? '' : '<span class="badge soldout">Sold out</span>'}
        ${c.length ? `<span class="conflict">${icon('alert')} ${esc(conflictText(c))}</span>` : ''}
      </button>`;
    }).join('') || '<p class="muted">No dishes found.</p>';
    renderPadLines();
  }
  function padLineInfo(l) {
    const i = itemById(l.menuItemId);
    return i ? Object.assign({ item: i }, DishPicker.describe(i, state.menu.modifierGroups, l.options)) : null;
  }
  function renderPadLines() {
    const ta = padAllergens();
    let total = 0;
    $('pad-lines').innerHTML = pad.lines.map((l, idx) => {
      const x = padLineInfo(l);
      if (!x) return '';
      total += x.unitPrice * l.quantity;
      const c = allergenConflicts(x.allergens, ta);
      return `<div class="cart-line${x.item.available && x.valid ? '' : ' problem'}">
        <div class="row"><strong>${esc(x.item.name)}</strong><span>${formatMoney(x.unitPrice * l.quantity)}</span></div>
        ${x.modifiers.length ? `<div class="small mods">${esc(DishPicker.modsText(x.modifiers))}</div>` : ''}
        ${c.length ? `<div class="conflict">${icon('alert')} ${esc(conflictText(c))}</div>` : ''}
        <div class="row" style="margin-top:6px">
          <div class="stepper"><button type="button" data-pdec="${idx}" aria-label="Decrease">−</button><output>${l.quantity}</output>
          <button type="button" data-pinc="${idx}" aria-label="Increase" ${l.quantity >= R.LIMITS.maxQuantity ? 'disabled' : ''}>+</button></div>
          <button class="btn btn-plain btn-sm" type="button" data-premove="${idx}">Remove</button>
        </div>
        <input type="text" maxlength="140" placeholder="Note (optional)" value="${esc(l.note)}" data-pnote="${idx}" aria-label="Note for ${esc(x.item.name)}" style="margin-top:6px">
      </div>`;
    }).join('') || '<p class="muted">Tap dishes to add them.</p>';
    $('pad-total').textContent = formatMoney(total);
    $('pad-send').disabled = !pad.lines.length;
  }
  $('pad-search').addEventListener('input', renderPad);
  // Quick entry: type a dish number (e.g. "13") and press Enter to add it, or open its options.
  $('pad-search').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const q = $('pad-search').value.trim().toLowerCase();
    if (!q) return;
    const avail = state.menu.items.filter((i) => i.available);
    const exact = /^\d+$/.test(q) ? avail.filter((i) => i.name.toLowerCase().split(' ')[0] === q) : [];
    const matches = exact.length ? exact : avail.filter((i) => i.name.toLowerCase().includes(q));
    if (matches.length !== 1) { toast(matches.length ? 'More than one dish matches. Tap the one you want.' : 'No dish matches.', true); return; }
    const btn = $('pad-items').querySelector(`[data-pick="${CSS.escape(matches[0].id)}"]`);
    $('pad-search').value = '';
    if (btn) btn.click();
    renderPad();
    if (!$('opt-dlg').open) $('pad-search').focus();
  });
  $('pad-cats').addEventListener('click', (e) => {
    const b = e.target.closest('[data-cat]'); if (!b) return;
    pad.cat = b.dataset.cat; $('pad-search').value = ''; renderPad();
  });
  $('pad-items').addEventListener('click', (e) => {
    const b = e.target.closest('[data-pick]'); if (!b) return;
    const item = itemById(b.dataset.pick);
    const c = allergenConflicts(item.allergens, padAllergens());
    if (!(item.modifierGroupIds || []).length && !c.length) return addPadLine(item, [], 1, '');
    openOpt(item, c);
  });
  function addPadLine(item, options, qty, note) {
    const key = item.id + '|' + options.slice().sort().join(',') + '|' + note;
    const line = pad.lines.find((l) => l.key === key);
    if (line) line.quantity = Math.min(R.LIMITS.maxQuantity, line.quantity + qty);
    else pad.lines.push({ key, menuItemId: item.id, quantity: qty, note, options: options.slice().sort() });
    pad.reqId = null;
    renderPadLines();
  }
  $('pad-lines').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset;
    if (d.pinc !== undefined) pad.lines[+d.pinc].quantity = Math.min(R.LIMITS.maxQuantity, pad.lines[+d.pinc].quantity + 1);
    else if (d.pdec !== undefined) { pad.lines[+d.pdec].quantity -= 1; if (pad.lines[+d.pdec].quantity < 1) pad.lines.splice(+d.pdec, 1); }
    else if (d.premove !== undefined) pad.lines.splice(+d.premove, 1);
    else return;
    pad.reqId = null; renderPadLines();
  });
  $('pad-lines').addEventListener('change', (e) => {
    if (e.target.dataset.pnote === undefined) return;
    pad.lines[+e.target.dataset.pnote].note = e.target.value.trim(); pad.reqId = null;
  });
  $('pad-send').onclick = async () => {
    if (!pad.lines.length || busy.has('pad')) return;
    busy.add('pad');
    $('pad-send').disabled = true;
    if (!pad.reqId) pad.reqId = uuid();
    try {
      const r = await api('/api/staff/orders', { method: 'POST', body: {
        visitId: pad.visitId, clientRequestId: pad.reqId, takenBy: $('server-name').value.trim(),
        items: pad.lines.map((l) => ({ menuItemId: l.menuItemId, quantity: l.quantity, note: l.note, options: l.options })),
      } });
      toast(`Round ${r.order.round} sent to the kitchen`);
      pad = null;
      $('pad-dlg').close();
    } catch (err) {
      $('pad-error').textContent = err.message; $('pad-error').classList.remove('hidden');
      if (err.code) pad.reqId = null;
    } finally { busy.delete('pad'); if (pad) $('pad-send').disabled = !pad.lines.length; poller.refresh(); }
  };

  // dish options for the pad
  let optItem = null; let optQty = 1;
  function openOpt(item, conflicts) {
    optItem = item; optQty = 1;
    $('opt-title').textContent = item.name;
    $('opt-facts').textContent = `${formatMoney(item.priceInMinorUnits)}${item.kcal != null ? ' · ' + item.kcal + ' kcal' : ''} · ${RF.allergenText(item.allergens)}`;
    $('opt-warn').innerHTML = conflicts.length ? `${icon('alert')} <strong>Allergy table:</strong> this dish ${esc(conflictText(conflicts))}. Check with the kitchen before adding.` : '';
    $('opt-warn').classList.toggle('hidden', !conflicts.length);
    DishPicker.render($('opt-body'), item, state.menu.modifierGroups);
    $('opt-note').value = '';
    $('opt-error').classList.add('hidden');
    syncOpt();
    $('opt-dlg').showModal();
  }
  function syncOpt() {
    $('opt-qty').textContent = optQty;
    const p = DishPicker.read($('opt-body'), optItem, state.menu.modifierGroups);
    $('opt-add').textContent = `Add ${optQty} · ${formatMoney(optQty * (p.error ? optItem.priceInMinorUnits : p.unitPrice))}`;
  }
  $('opt-body').addEventListener('change', syncOpt);
  $('opt-minus').onclick = () => { optQty = Math.max(1, optQty - 1); syncOpt(); };
  $('opt-plus').onclick = () => { optQty = Math.min(R.LIMITS.maxQuantity, optQty + 1); syncOpt(); };
  $('opt-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const p = DishPicker.read($('opt-body'), optItem, state.menu.modifierGroups);
    if (p.error) { $('opt-error').textContent = p.error; $('opt-error').classList.remove('hidden'); return; }
    addPadLine(optItem, p.options, optQty, $('opt-note').value.trim());
    $('opt-dlg').close();
  });

  // ---------- pass: ready dishes to run ----------
  function renderPass() {
    const groups = [];
    state.visits.filter((v) => v.status === 'open').forEach((v) => {
      const lines = [];
      ordersOf(v).forEach((o) => o.items.forEach((l) => { if (l.status === 'ready') lines.push({ o, l }); }));
      if (lines.length) groups.push({ v, lines, oldest: lines.map((x) => x.l.readyAt).sort()[0] });
    });
    groups.sort((a, b) => a.oldest.localeCompare(b.oldest));
    const n = groups.reduce((s, g) => s + g.lines.length, 0);
    $('pass-count').innerHTML = n ? `<span class="new-flag">${n}</span>` : '';
    $('pass').innerHTML = groups.map((g) => `<section class="pass-group${g.v.allergy.hasAllergy ? ' has-allergy' : ''}">
      <div class="round-head"><strong>${esc(g.v.label)}</strong>
        ${g.v.allergy.hasAllergy ? `<span class="flag flag-allergy">${icon('alert')} ${esc(allergyLabel(g.v.allergy))}</span>` : ''}
        <span class="spacer"></span>
        ${g.v.totals.cooking ? `<span class="muted small">${g.v.totals.cooking} more still cooking</span>` : '<span class="muted small">last dishes for this table</span>'}
        <button class="btn btn-sm" data-serve-all="${g.v.id}">All served</button></div>
      <ul class="lines">${g.lines.map(({ o, l }) => `<li class="line">
        ${dish(l.menuItemId, 'mini')}<span class="qty">${l.quantity}×</span>
        <span class="grow"><strong>${esc(l.itemNameSnapshot)}</strong>${l.modifiers.length ? `<span class="mods">${esc(DishPicker.modsText(l.modifiers))}</span>` : ''}</span>
        <span class="muted small">from ${esc(stationName(l.station))} · ${minutesSince(l.readyAt)} min</span>
        <button class="btn btn-sm" data-pass-serve="${o.id}|${l.id}" ${busy.has(o.id + l.id) ? 'disabled' : ''}>Served</button></li>`).join('')}</ul>
    </section>`).join('') || '<div class="state"><h2>Nothing waiting</h2><p>Dishes appear here as soon as the kitchen marks them ready.</p></div>';
  }
  $('pass').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-pass-serve]');
    if (b) {
      const [o, l] = b.dataset.passServe.split('|');
      return act(o + l, () => api(`/api/staff/orders/${o}/lines/${l}`, { method: 'POST', body: { action: 'served' } }));
    }
    const all = e.target.closest('[data-serve-all]');
    if (all) {
      const v = visitById(all.dataset.serveAll);
      const jobs = [];
      ordersOf(v).forEach((o) => o.items.forEach((l) => { if (l.status === 'ready') jobs.push(api(`/api/staff/orders/${o.id}/lines/${l.id}`, { method: 'POST', body: { action: 'served' } })); }));
      all.disabled = true;
      try { await Promise.all(jobs); toast(`${v.label}: all served`); } catch (err) { toast(err.message, true); }
      poller.refresh();
    }
  });

  // ---------- availability ----------
  function renderAvail() {
    const { categories, items } = state.menu;
    if (!items.length) { $('avail').innerHTML = '<div class="state">No dishes yet. Add some in Admin.</div>'; return; }
    $('avail').innerHTML = categories.map((c) => {
      const its = items.filter((i) => i.categoryId === c.id);
      if (!its.length) return '';
      return `<h3 style="margin:14px 0 8px">${esc(c.name)}</h3><div class="avail-list">
        ${its.map((i) => `<div class="avail-row${i.available ? '' : ' off'}">
          ${dish(i.id, 'mini')}
          <span class="grow"><strong>${esc(i.name)}</strong> <span class="muted small">${formatMoney(i.priceInMinorUnits)}</span>
            ${i.available ? '' : ' <span class="badge soldout">Sold out</span>'}</span>
          <button class="btn ${i.available ? 'btn-outline' : ''}" data-avail="${esc(i.id)}" data-to="${!i.available}">
            ${i.available ? 'Mark sold out' : 'Mark available'}</button>
        </div>`).join('')}</div>`;
    }).join('');
  }
  $('avail').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-avail]'); if (!b) return;
    b.disabled = true;
    try {
      await api(`/api/staff/items/${encodeURIComponent(b.dataset.avail)}/availability`, { method: 'POST', body: { available: b.dataset.to === 'true' } });
      toast(b.dataset.to === 'true' ? 'Dish available again' : 'Dish marked sold out');
    } catch (err) { toast(err.message, true); b.disabled = false; }
    poller.refresh();
  });

  // ---------- closed bills ----------
  async function loadClosed() {
    try {
      const d = await api('/api/staff/state?scope=recent');
      const totals = d.visits.reduce((s, v) => ({ sales: s.sales + v.totals.paid, tips: s.tips + v.totals.tips, covers: s.covers + (v.covers || 0) }), { sales: 0, tips: 0, covers: 0 });
      $('closed').innerHTML = d.visits.length ? `
        <p class="muted" style="margin-bottom:10px">Last ${d.visits.length} closed bills · paid ${formatMoney(totals.sales)} · tips ${formatMoney(totals.tips)} · ${totals.covers} guests</p>
        <table class="edit-table closed-table"><thead><tr><th>Table</th><th>Open</th><th>Closed</th><th>Guests</th><th>Bill</th><th>Paid</th><th>Tips</th><th>How</th></tr></thead><tbody>
        ${d.visits.map((v) => `<tr><td data-label="Table"><strong>${esc(v.label)}</strong>${v.allergy.hasAllergy ? ' <span class="flag flag-allergy">Allergy</span>' : ''}</td>
          <td data-label="Open">${clock(v.openedAt)}</td><td data-label="Closed">${clock(v.closedAt)}</td><td data-label="Guests">${v.covers || '—'}</td>
          <td data-label="Bill">${formatMoney(v.totals.total)}</td><td data-label="Paid">${formatMoney(v.totals.paid)}${v.closeReason ? ` <span class="cancel-reason">(${esc(v.closeReason)})</span>` : ''}</td>
          <td data-label="Tips">${formatMoney(v.totals.tips)}</td>
          <td data-label="How">${esc(Array.from(new Set(v.payments.filter((p) => !p.voided).map((p) => R.PAYMENT_METHODS[p.method]))).join(', ') || '—')}</td></tr>`).join('')}
        </tbody></table>` : '<div class="state"><h2>No closed bills yet</h2></div>';
    } catch (err) { $('closed').innerHTML = `<div class="state">${esc(err.message)}</div>`; }
  }

  // ---------- start ----------
  function renderAll() {
    renderAlerts(); renderFloor(); renderPass(); renderAvail();
    if (openVisitId) renderTable();
    // refresh sold-out state on the pad, but don't redraw while someone is typing in it
    if (pad && $('pad-dlg').open && !(document.activeElement && document.activeElement.tagName === 'INPUT' && $('pad-dlg').contains(document.activeElement))) renderPad();
  }
  async function start() {
    const s = await RF.staffGate($('gate'));
    $('rest-name').textContent = s.restaurantName;
    $('app').classList.remove('hidden');
    poller = longPoll(
      (since, signal) => api(`/api/staff/state${since ? '?since=' + since : ''}`, { signal }),
      (data) => {
        state = data;
        const ids = new Set(alertList().map((a) => a.id));
        // a section sending dishes to the pass also beeps, so servers take them out while hot
        state.orders.forEach((o) => o.items.forEach((l) => { if (l.status === 'ready') ids.add('p' + l.id); }));
        if (seen && [...ids].some((id) => !seen.has(id))) beep();
        seen = new Set([...(seen || []), ...ids]);
        renderAll();
      },
      (ok) => setConn($('conn'), ok),
    );
    // keep "x min" fresh
    setInterval(() => { if (!busy.size) { renderAlerts(); renderFloor(); renderPass(); } }, 30000);
  }
  start().catch((err) => {
    $('gate').innerHTML = `<div class="state" role="alert"><h2>Can't load</h2><p>${esc(err.message)}</p><p style="margin-top:12px"><button class="btn" id="reload-btn">Try again</button></p></div>`;
    $('reload-btn').onclick = () => location.reload();
  });
})();
