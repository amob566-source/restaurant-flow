// Guest "your table" page: /order?id=<order uuid>
// Shows every round on the table's bill with each dish's progress, what's left to pay,
// and buttons to order more, call a server or ask for the bill.
(function () {
  'use strict';
  const { esc, api, clock, longPoll, toast, uuid } = RF;
  const { formatMoney, parseMoneyToMinor } = Money;
  const R = OrderRules;
  const params = new URLSearchParams(location.search);
  const id = params.get('id') || '';
  const isNew = params.get('new') === '1';
  const main = document.getElementById('main');

  const ORDER_MESSAGES = {
    new: 'A server will check your order shortly, then it goes to the kitchen.',
    accepted: 'Your order is with the kitchen.',
    preparing: 'The kitchen is cooking. Dishes come out as soon as each one is ready.',
    ready: 'Your food is on its way to you.',
    served: 'Everything has been served. Enjoy your meal!',
    cancelled: 'This order was cancelled. Please speak to a member of staff.',
  };

  fetch('/api/menu').then((r) => r.json()).then((m) => {
    document.getElementById('rest-name').textContent = m.restaurantName;
  }).catch(() => {});

  if (!/^[0-9a-f-]{36}$/.test(id)) {
    main.innerHTML = '<div class="state" role="alert"><h2>Order not found</h2><p>Please ask a member of staff.</p></div>';
    return;
  }
  if (isNew) history.replaceState(null, '', '/order?id=' + id);

  let data = null;

  function lineRow(i, orderStatus) {
    // Before a server has checked a guest order, nothing is cooking yet.
    const info = orderStatus === 'new' && i.status === 'todo'
      ? { guestLabel: 'Waiting for a server' }
      : (R.LINE_INFO[i.status] || R.LINE_INFO.todo);
    return `<div class="cart-line line-${i.status}"><div class="row top-row">
        ${UI.dish(i.menuItemId, 'mini')}
        <span class="grow"><strong>${i.quantity} ×</strong> ${esc(i.itemNameSnapshot)}
          ${i.modifiers.length ? `<span class="small mods">${esc(i.modifiers.map((m) => m.name).join(', '))}</span>` : ''}
          ${i.note ? `<span class="line-note">Note: ${esc(i.note)}</span>` : ''}</span>
        <span class="line-right">${i.status === 'void' ? '<s>' : ''}${formatMoney(i.unitPriceSnapshot * i.quantity)}${i.status === 'void' ? '</s>' : ''}
          <span class="dish-status ds-${i.status}">${esc(info.guestLabel)}</span></span>
      </div></div>`;
  }

  function render() {
    const o = data.order;
    const v = data.visit;
    const pill = document.getElementById('table-pill');
    pill.textContent = o.tableName || 'Takeaway';
    pill.classList.remove('hidden');
    const orders = v ? v.orders : [o];
    const latest = orders.find((x) => x.id === o.id) || o;
    const info = R.STATUS_INFO[latest.status];
    const closed = v && v.status === 'closed';
    const reqs = v ? v.openRequests : [];

    if (closed) {
      main.innerHTML = `<section class="confirm-hero"><div class="status-art st-served">${UI.statusIcon('served')}</div>
        <h1>Thank you for visiting</h1><p class="muted" style="margin-top:8px">This bill is closed${v.remaining <= 0 ? ' and paid' : ''}. We hope to see you again soon.</p></section>
        ${o.tableId ? `<p><a class="btn btn-outline btn-block" href="/menu?table=${encodeURIComponent(o.tableId)}">Back to the menu</a></p>` : ''}`;
      return;
    }

    main.innerHTML = `
      <section class="confirm-hero" aria-live="polite">
        <p class="muted">${isNew ? 'Order sent — thank you!' : 'Your latest order'}</p>
        <div class="status-art st-${latest.status}">${UI.statusIcon(latest.status)}</div>
        <div class="big-num">#${latest.orderNumber}</div>
        <p style="margin-top:10px">${RF.statusBadge(latest.status).replace(esc(info.label), esc(info.guestLabel))}</p>
        <p style="margin-top:10px">${esc(ORDER_MESSAGES[latest.status])}</p>
        ${latest.status === 'cancelled' && latest.cancellationReason ? `<p class="cancel-reason" style="margin-top:6px">Reason: ${esc(latest.cancellationReason)}</p>` : ''}
      </section>
      ${data.serviceNote ? `<p class="service-note">${esc(data.serviceNote)}</p>` : ''}
      <section class="panel">
        <h3 style="margin-bottom:6px">${v ? 'Your table\'s bill' : 'Your order'}</h3>
        ${orders.map((x) => `
          <div class="round">
            <div class="round-head"><span>Round ${x.round || 1} · ${clock(x.createdAt)}</span>
              <span class="small muted">${esc(R.STATUS_INFO[x.status].guestLabel)}</span></div>
            ${x.items.map((i) => lineRow(i, x.status)).join('')}
          </div>`).join('')}
        ${v ? `
        <div class="totals"><span>Total</span><span>${formatMoney(v.total)}</span></div>
        ${v.payments.map((p) => `<div class="totals sub"><span>${esc(R.PAYMENT_METHODS[p.method])} · ${clock(p.at)}${p.ref ? ` · <span class="small">${esc(p.ref)}</span>` : ''}</span><span>−${formatMoney(p.amountInMinorUnits)}</span></div>`).join('')}
        ${v.paid ? `<div class="totals"><span>Left to pay</span><span>${formatMoney(Math.max(0, v.remaining))}</span></div>` : ''}
        <p class="small muted">${v.onlinePayment && o.tableId ? 'Pay from your phone with Pay now, or pay your server by card or cash. You can split the bill.' : 'Pay your server at the end, by card or cash. You can split the bill.'}</p>` : ''}
      </section>
      ${v && v.hasAllergy ? '<p class="notice notice-allergy" style="margin-top:14px"><strong>Allergy recorded</strong> for your table. Staff and kitchen can see it on every order.</p>'
        : '<p class="notice notice-allergy" style="margin-top:14px">Allergies or changes? Please speak to your server.</p>'}
      <div class="guest-actions">
        ${v && v.total > 0 && v.remaining <= 0 ? '<p class="notice notice-ok"><strong>Your bill is paid.</strong> Thank you! You can leave whenever you\'re ready.</p>' : ''}
        ${payable(v, o) ? `<button class="btn btn-lg btn-block btn-pay" type="button" id="pay-open" ${v.toCheck ? 'disabled' : ''}>${UI.icon('receipt')} Pay now · ${formatMoney(v.remaining)}</button>
          ${v.toCheck ? '<p class="small muted" style="text-align:center">You can pay once a server has checked your latest order.</p>' : ''}` : ''}
        ${o.tableId ? `<a class="btn ${payable(v, o) ? 'btn-outline' : ''} btn-lg btn-block" href="/menu?table=${encodeURIComponent(o.tableId)}">Order more</a>` : ''}
        ${o.tableId ? `<div class="two-btns">
          <button class="btn btn-outline btn-lg" type="button" data-req="staff" ${reqs.includes('staff') ? 'disabled' : ''}>${UI.icon('hand')} ${reqs.includes('staff') ? 'Server called' : 'Call a server'}</button>
          <button class="btn btn-outline btn-lg" type="button" data-req="bill" ${reqs.includes('bill') ? 'disabled' : ''}>${UI.icon('receipt')} ${reqs.includes('bill') ? 'Bill requested' : 'Ask for the bill'}</button>
        </div>` : ''}
      </div>
      <p class="small muted" style="text-align:center;margin-top:12px" id="conn">This page updates automatically.</p>`;
    document.title = 'Order #' + latest.orderNumber + ' · ' + info.guestLabel;
    if ($pay.open && !payBusy && !$('pay-step-amount').classList.contains('hidden')) syncPay();
  }
  function payable(v, o) { return !!(v && o.tableId && v.onlinePayment && v.status === 'open' && v.remaining > 0); }

  // ---------- pay from your phone (DEMO: nothing is charged) ----------
  const $ = (x) => document.getElementById(x);
  const $pay = $('pay-dlg');
  RF.wireDialogs();
  let splitN = 2;
  let tipPct = 0; // a number from R.TIP_PERCENTS, or 'custom'
  let payReqId = null;
  let payBusy = false;
  let payAmount = 0;
  let payTip = 0;
  $pay.addEventListener('cancel', (e) => { if (payBusy) e.preventDefault(); });

  function showStep(name) {
    ['amount', 'provider', 'done'].forEach((n) => $('pay-step-' + n).classList.toggle('hidden', n !== name));
  }
  function howMuch() { return ($('pay-step-amount').querySelector('[name=howmuch]:checked') || {}).value || 'all'; }
  // Works out what this phone is paying. Returns { amount, tip } in pence, or { error }.
  function computePay() {
    const v = data.visit;
    const left = v.remaining;
    let amount;
    if (howMuch() === 'all') amount = left;
    else if (howMuch() === 'split') amount = Math.min(left, Math.ceil(v.total / splitN));
    else {
      amount = parseMoneyToMinor($('pay-custom').value);
      if (amount === null || amount <= 0) return { error: 'Enter an amount, e.g. 12.50' };
      if (amount > left) return { error: 'That is more than is left to pay (' + formatMoney(left) + ').' };
    }
    let tip = 0;
    if (tipPct === 'custom') {
      const raw = $('pay-tip-custom').value.trim();
      tip = raw ? parseMoneyToMinor(raw) : 0;
      if (tip === null) return { error: 'Tip must look like 2.00' };
    } else tip = Math.round(amount * tipPct / 100);
    return { amount, tip };
  }
  function syncPay() {
    const v = data.visit;
    $('pay-left').textContent = formatMoney(v.remaining);
    $('pay-all-amt').textContent = '(' + formatMoney(v.remaining) + ')';
    $('pay-split-n').textContent = splitN;
    $('pay-split-minus').disabled = splitN <= 2;
    $('pay-split-hint').textContent = formatMoney(Math.ceil(v.total / splitN)) + ' each, from a bill of ' + formatMoney(v.total) + '.';
    $('pay-tips').innerHTML = R.TIP_PERCENTS.map((t) => `<button type="button" data-tip="${t}" aria-pressed="${tipPct === t}">${t ? t + '%' : 'No tip'}</button>`).join('')
      + `<button type="button" data-tip="custom" aria-pressed="${tipPct === 'custom'}">Other</button>`;
    $('pay-tip-custom').classList.toggle('hidden', tipPct !== 'custom');
    const c = computePay();
    $('pay-total').textContent = c.error ? '—' : formatMoney(c.amount + c.tip) + (c.tip ? ' (incl. ' + formatMoney(c.tip) + ' tip)' : '');
  }
  function openPay() {
    if (!data || !payable(data.visit, data.order)) return;
    $('pay-step-amount').reset();
    tipPct = 0; splitN = 2; payReqId = null;
    $('pay-error').classList.add('hidden');
    showStep('amount'); syncPay();
    $pay.showModal();
  }
  $('pay-step-amount').addEventListener('input', (e) => {
    if (e.target.id === 'pay-custom' && e.target.value) $('pay-step-amount').querySelector('[name=howmuch][value=custom]').checked = true;
    syncPay();
  });
  $('pay-step-amount').addEventListener('change', syncPay);
  $('pay-split-minus').onclick = () => { splitN = Math.max(2, splitN - 1); $('pay-step-amount').querySelector('[value=split]').checked = true; syncPay(); };
  $('pay-split-plus').onclick = () => { splitN = Math.min(R.LIMITS.maxCovers, splitN + 1); $('pay-step-amount').querySelector('[value=split]').checked = true; syncPay(); };
  $('pay-tips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tip]'); if (!b) return;
    tipPct = b.dataset.tip === 'custom' ? 'custom' : Number(b.dataset.tip);
    syncPay();
    if (tipPct === 'custom') $('pay-tip-custom').focus();
  });
  $('pay-step-amount').addEventListener('submit', (e) => {
    e.preventDefault();
    const c = computePay();
    if (c.error) { $('pay-error').textContent = c.error; $('pay-error').classList.remove('hidden'); return; }
    // a new attempt if the amount changed; the same id if the guest retries the same payment
    if (!payReqId || c.amount !== payAmount || c.tip !== payTip) payReqId = uuid();
    payAmount = c.amount; payTip = c.tip;
    $('pay-big').innerHTML = `<span class="muted small">${esc(data.order.tableName || '')} · ${esc(document.getElementById('rest-name').textContent)}</span><br>${formatMoney(payAmount + payTip)}`;
    $('pay-error2').classList.add('hidden');
    showStep('provider');
  });
  $('pay-back').onclick = () => { showStep('amount'); syncPay(); };
  $('pay-step-provider').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-demo-pay]');
    if (!b || payBusy) return;
    payBusy = true;
    showStep('done');
    $('pay-done-btn').classList.add('hidden');
    $('pay-done-body').innerHTML = '<div class="spinner"></div><p style="margin-top:10px">Processing payment (demo)…</p>';
    try {
      await new Promise((r) => setTimeout(r, 1200)); // feels like a real payment
      const r = await api('/api/orders/' + id + '/pay', { method: 'POST', body: { amountInMinorUnits: payAmount, tipInMinorUnits: payTip, clientRequestId: payReqId } });
      data.visit = r.visit; render();
      const left = r.visit.remaining;
      $('pay-done-body').innerHTML = `<div class="status-art st-served">${UI.statusIcon('served')}</div>
        <h2 style="margin-top:8px">Paid ${formatMoney(r.payment.amountInMinorUnits + r.payment.tipInMinorUnits)}</h2>
        <p class="muted small">Reference ${esc(r.payment.ref)} · demo, no money taken</p>
        <p style="margin-top:12px">${left > 0 ? formatMoney(left) + ' is left to pay on the table\'s bill.' : 'The bill is fully paid. Thank you! You can leave whenever you\'re ready.'}</p>`;
      payReqId = null;
    } catch (err) {
      showStep('provider');
      $('pay-error2').textContent = err.message + ' Nothing was charged.';
      $('pay-error2').classList.remove('hidden');
    } finally {
      payBusy = false;
      $('pay-done-btn').classList.remove('hidden');
    }
  });

  main.addEventListener('click', async (e) => {
    if (e.target.closest('#pay-open')) return openPay();
    const b = e.target.closest('[data-req]');
    if (!b || !data) return;
    b.disabled = true;
    try {
      await api('/api/tables/' + encodeURIComponent(data.order.tableId) + '/requests', { method: 'POST', body: { type: b.dataset.req } });
      toast(b.dataset.req === 'bill' ? 'Your server will bring the bill.' : 'A server is on their way.');
    } catch (err) { toast(err.message, true); b.disabled = false; }
  });

  let loaded = false;
  longPoll(
    (since, signal) => api('/api/orders/' + id + (since ? '?since=' + since : ''), { signal }),
    (d) => { loaded = true; data = d; render(); },
    (ok, err) => {
      if (!ok && err && err.status === 404) {
        main.innerHTML = '<div class="state" role="alert"><h2>Order not found</h2><p>Please ask a member of staff.</p></div>';
        return;
      }
      const c = document.getElementById('conn');
      if (c) c.textContent = ok ? 'This page updates automatically.' : 'Connection lost — retrying…';
      if (!ok && !loaded) main.innerHTML = '<div class="state" role="alert"><h2>Can\'t load your order</h2><p>Retrying… check your Wi-Fi connection.</p></div>';
    },
  );
})();
