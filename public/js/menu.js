// Guest QR menu: /menu?table=T01
// Browse (with allergens, calories, diet filters), pick options, answer the allergy question, send the order.
(function () {
  'use strict';
  const { esc, api, toast, uuid, kcal, dietTags, allergenText } = RF;
  const { dish, dishSrc, icon } = UI;
  const { formatMoney } = Money;
  const LIMITS = OrderRules.LIMITS;

  const $ = (id) => document.getElementById(id);
  const main = $('main');
  const tableId = (new URLSearchParams(location.search).get('table') || '').trim().toUpperCase();
  const CART_KEY = 'rf-cart-' + tableId;
  const ALLERGY_KEY = 'rf-allergy-' + tableId;
  const FILTER_KEY = 'rf-filter';
  const LAST_ORDER_KEY = 'rf-last-order-' + tableId;

  let table = null;
  let menu = { categories: [], items: [], modifierGroups: [] };
  let cart = sget(CART_KEY) || []; // [{ key, menuItemId, quantity, note, options }]
  let filters = sget(FILTER_KEY) || { diet: [], allergens: [] };
  let allergyAnswer = null; // set by the allergy dialog for the next submission
  let pendingRequestId = null; // reused if the guest retries the same submission
  let submitting = false;

  function sget(k) { try { return JSON.parse(sessionStorage.getItem(k)); } catch { return null; } }
  function sset(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } }
  function saveCart() { sset(CART_KEY, cart); pendingRequestId = null; }
  const itemById = (id) => menu.items.find((i) => i.id === id);
  RF.wireDialogs();

  // ---------- load ----------
  async function init() {
    if (!tableId) return showFatal('No table selected', 'Please scan the QR code on your table, or ask a member of staff for help.');
    try {
      const [t, m] = await Promise.all([api('/api/tables/' + encodeURIComponent(tableId)), api('/api/menu')]);
      table = t; menu = m;
    } catch (err) {
      if (err.status === 404) return showFatal('Table not recognised', 'This QR code doesn\'t match a table. Please ask a member of staff.');
      return showFatal('Can\'t load the menu', err.message, true);
    }
    document.title = 'Menu · ' + menu.restaurantName;
    $('rest-name').textContent = menu.restaurantName;
    $('table-pill').textContent = table.displayName;
    $('table-pill').classList.remove('hidden');
    $('hero').classList.remove('hidden');
    $('hero-table').textContent = 'You are at ' + table.displayName;
    if (!table.active) {
      $('hero-sub').textContent = 'Ordering from your phone is paused here. Browse the menu and a server will take your order.';
    } else {
      $('call-btn').classList.remove('hidden');
    }
    const last = localStorage.getItem(LAST_ORDER_KEY);
    if (last && table.visitOpen) {
      $('bill-link').href = '/order?id=' + encodeURIComponent(last);
      $('bill-link').classList.remove('hidden');
    }
    cart = cart.filter((l) => itemById(l.menuItemId));
    render();
    setInterval(refreshMenu, 30000);
  }

  async function refreshMenu() {
    try { menu = await api('/api/menu'); render(); } catch { /* keep current menu */ }
  }

  function showFatal(title, msg, retry) {
    main.innerHTML = `<div class="state" role="alert"><h2>${esc(title)}</h2><p>${esc(msg)}</p>
      ${retry ? '<p style="margin-top:16px"><button class="btn" id="retry">Try again</button></p>' : ''}</div>`;
    if (retry) $('retry').onclick = () => location.reload();
  }

  // ---------- filters ----------
  function passes(i) {
    if (filters.diet.includes('vegan') && !(i.tags || []).includes('vegan')) return false;
    if (filters.diet.includes('vegetarian') && !(i.tags || []).includes('vegetarian')) return false;
    if (filters.allergens.length) {
      if (i.allergens === null) return false; // unknown: can't promise it's safe
      if (filters.allergens.some((a) => i.allergens.includes(a))) return false;
    }
    return true;
  }
  function filterSummary() {
    const parts = [];
    filters.diet.forEach((d) => parts.push(Allergens.DIETS[d]));
    if (filters.allergens.length) parts.push('no ' + Allergens.names(filters.allergens).join(', '));
    return parts.join(' · ');
  }
  $('filter-allergens').innerHTML = Allergens.LIST.map((a) =>
    `<label class="chip-check"><input type="checkbox" name="allergen" value="${a.key}"><span>${esc(a.label)}</span></label>`).join('');
  function openFilters() {
    const f = $('filter-form');
    f.querySelectorAll('[name=diet]').forEach((c) => { c.checked = filters.diet.includes(c.value); });
    f.querySelectorAll('[name=allergen]').forEach((c) => { c.checked = filters.allergens.includes(c.value); });
    $('filter-dlg').showModal();
  }
  $('filter-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target;
    filters = {
      diet: [...f.querySelectorAll('[name=diet]:checked')].map((c) => c.value),
      allergens: [...f.querySelectorAll('[name=allergen]:checked')].map((c) => c.value),
    };
    sset(FILTER_KEY, filters);
    $('filter-dlg').close();
    render();
  });
  $('filter-clear').onclick = () => { $('filter-form').reset(); };

  // ---------- render menu ----------
  function render() {
    const visible = menu.items.filter(passes);
    const hidden = menu.items.length - visible.length;
    const cats = menu.categories.filter((c) => visible.some((i) => i.categoryId === c.id));
    const pills = $('cat-pills');
    pills.innerHTML = cats.map((c, i) => `<a class="pill${i === 0 ? ' active' : ''}" href="#sec-${esc(c.id)}">${dish(visible.find((x) => x.categoryId === c.id).id, 'pill-img')}${esc(c.name)}</a>`).join('');
    pills.classList.toggle('hidden', !cats.length);

    const counts = {};
    cart.forEach((l) => { counts[l.menuItemId] = (counts[l.menuItemId] || 0) + l.quantity; });
    const summary = filterSummary();

    main.innerHTML = `
      ${menu.demoNotice ? `<p class="notice demo-menu-note">${esc(menu.demoNotice)}</p>` : ''}
      <div class="menu-tools">
        <button class="btn btn-outline" type="button" id="filter-btn">${icon('filter')} Allergens &amp; diet${summary ? ' · on' : ''}</button>
        ${summary ? `<span class="small">Showing: <strong>${esc(summary)}</strong> · ${hidden} hidden · <a href="#" id="filter-off">show all</a></span>` : ''}
      </div>
      ${menu.serviceNote ? `<p class="service-note">${esc(menu.serviceNote)}</p>` : ''}
      <p class="notice notice-allergy"><strong>Allergies?</strong> You'll be asked before you order. Please also tell your server. Tap a dish to see its allergens.</p>
      ${cats.map((c) => `
        <section class="menu-section" id="sec-${esc(c.id)}" aria-labelledby="h-${esc(c.id)}">
          <h2 id="h-${esc(c.id)}">${esc(c.name)}</h2>
          ${visible.filter((i) => i.categoryId === c.id).map((i) => `
            <div class="menu-item${i.available && table.active ? '' : ' unavailable'}" data-open="${esc(i.id)}">
              <div class="info">
                <div class="name">${esc(i.name)} ${dietTags(i.tags)}</div>
                ${i.description ? `<div class="desc">${esc(i.description)}</div>` : ''}
                <div class="price">${formatMoney(i.priceInMinorUnits)}${i.kcal != null ? ` <span class="kcal">${kcal(i.kcal)}</span>` : ''}</div>
                <div class="allergen-mini">${esc(allergenText(i.allergens))}</div>
                ${counts[i.id] ? `<div class="in-cart">${icon('check')} ${counts[i.id]} in your order</div>` : ''}
                ${i.available ? '' : '<span class="badge soldout">Sold out</span>'}
              </div>
              <div class="thumb">
                ${dish(i.id)}
                ${i.available && table.active
                  ? `<button class="add-fab" type="button" data-add="${esc(i.id)}" aria-label="Add ${esc(i.name)}">${icon('plus')}</button>`
                  : ''}
              </div>
            </div>`).join('')}
        </section>`).join('') || '<div class="state"><h2>No dishes match</h2><p>Try fewer filters, or ask your server.</p></div>'}
      <p class="small muted kcal-note">Adults need around 2000 kcal a day. Prices include VAT.</p>`;
    $('filter-btn').onclick = openFilters;
    if ($('filter-off')) $('filter-off').onclick = (e) => { e.preventDefault(); filters = { diet: [], allergens: [] }; sset(FILTER_KEY, filters); render(); };
    renderBasket();
  }

  main.addEventListener('click', (e) => {
    const row = e.target.closest('[data-open]');
    if (row && !e.target.closest('a')) openItem(row.dataset.open);
  });

  // highlight current category pill while scrolling
  window.addEventListener('scroll', () => {
    const secs = Array.from(document.querySelectorAll('.menu-section'));
    let current = secs[0];
    for (const s of secs) if (s.getBoundingClientRect().top < 160) current = s;
    if (!current) return;
    document.querySelectorAll('.cat-pills .pill').forEach((p) => {
      const on = p.getAttribute('href') === '#' + current.id;
      if (on && !p.classList.contains('active')) p.scrollIntoView({ inline: 'nearest', block: 'nearest' });
      p.classList.toggle('active', on);
    });
  }, { passive: true });

  // ---------- dish dialog ----------
  let editing = null; // { item, qty }
  function openItem(id) {
    const item = itemById(id);
    if (!item) return;
    editing = { item, qty: 1 };
    const canOrder = item.available && table.active;
    $('item-dlg-img').src = dishSrc(item.id);
    $('item-dlg-title').innerHTML = esc(item.name) + ' ' + dietTags(item.tags);
    $('item-dlg-desc').textContent = item.description || '';
    $('item-dlg-price').innerHTML = `<strong>${formatMoney(item.priceInMinorUnits)}</strong>${item.kcal != null ? ' · ' + kcal(item.kcal) : ''}`;
    $('item-dlg-allergens').textContent = allergenText(item.allergens);
    $('item-note').value = '';
    $('item-error').classList.add('hidden');
    DishPicker.render($('item-options'), item, menu.modifierGroups);
    $('item-options').classList.toggle('hidden', !canOrder);
    document.querySelectorAll('#item-form .field').forEach((f) => f.classList.toggle('hidden', !canOrder));
    $('item-add-btn').classList.toggle('hidden', !canOrder);
    updateQty();
    $('item-dlg').showModal();
  }
  function currentPick() { return DishPicker.read($('item-options'), editing.item, menu.modifierGroups); }
  function updateQty() {
    $('qty-out').textContent = editing.qty;
    $('qty-minus').disabled = editing.qty <= 1;
    $('qty-plus').disabled = editing.qty >= LIMITS.maxQuantity;
    const p = currentPick();
    const unit = p.error ? editing.item.priceInMinorUnits : p.unitPrice;
    $('item-add-btn').textContent = 'Add ' + editing.qty + ' · ' + formatMoney(editing.qty * unit);
  }
  $('item-options').addEventListener('change', updateQty);
  $('qty-minus').onclick = () => { editing.qty = Math.max(1, editing.qty - 1); updateQty(); };
  $('qty-plus').onclick = () => { editing.qty = Math.min(LIMITS.maxQuantity, editing.qty + 1); updateQty(); };
  $('item-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const p = currentPick();
    if (p.error) { $('item-error').textContent = p.error; $('item-error').classList.remove('hidden'); return; }
    const note = $('item-note').value.trim().slice(0, LIMITS.maxNoteLength);
    const options = p.options.slice().sort();
    const key = editing.item.id + '|' + options.join(',') + '|' + note;
    const line = cart.find((l) => l.key === key);
    if (line) line.quantity = Math.min(LIMITS.maxQuantity, line.quantity + editing.qty);
    else cart.push({ key, menuItemId: editing.item.id, quantity: editing.qty, note, options });
    saveCart();
    $('item-dlg').close();
    toast('Added ' + editing.qty + ' × ' + editing.item.name);
    render();
  });

  // ---------- basket ----------
  function lineInfo(l) {
    const i = itemById(l.menuItemId);
    if (!i) return null;
    return Object.assign({ item: i }, DishPicker.describe(i, menu.modifierGroups, l.options || []));
  }
  function cartTotal() {
    return cart.reduce((s, l) => { const x = lineInfo(l); return s + (x ? x.unitPrice * l.quantity : 0); }, 0);
  }
  function renderBasket() {
    const n = cart.reduce((s, l) => s + l.quantity, 0);
    $('basket-bar').classList.toggle('hidden', n === 0);
    $('basket-count').textContent = n;
    $('basket-total').textContent = formatMoney(cartTotal());
  }
  $('basket-btn').onclick = () => { $('cart-error').classList.add('hidden'); renderCart(); $('cart-dlg').showModal(); };

  function renderCart() {
    $('cart-table').textContent = 'For ' + table.displayName;
    if (!cart.length) {
      $('cart-lines').innerHTML = '<div class="state"><img class="state-art" src="/img/dishes/default.svg" alt=""><p>Your order is empty.</p></div>';
    } else {
      $('cart-lines').innerHTML = cart.map((l, idx) => {
        const x = lineInfo(l);
        const bad = !x || !x.item.available || !x.valid;
        return `<div class="cart-line${bad ? ' problem' : ''}">
          <div class="row top-row">
            ${dish(l.menuItemId, 'mini')}
            <div class="grow"><strong>${esc(x ? x.item.name : 'Unknown dish')}</strong>
              ${bad ? ' <span class="badge soldout">Not available — please remove</span>' : ''}
              ${x && x.modifiers.length ? `<div class="small mods">${esc(DishPicker.modsText(x.modifiers))}</div>` : ''}
              <div class="small muted">${x ? formatMoney(x.unitPrice) + ' each' : ''}</div></div>
            <strong>${x ? formatMoney(x.unitPrice * l.quantity) : ''}</strong>
          </div>
          <input type="text" class="line-note-input" maxlength="${LIMITS.maxNoteLength}" placeholder="Note for the kitchen (optional)" value="${esc(l.note)}" data-note="${idx}" aria-label="Note">
          <div class="row" style="margin-top:8px">
            <div class="stepper">
              <button type="button" data-dec="${idx}" aria-label="Decrease">−</button>
              <output>${l.quantity}</output>
              <button type="button" data-inc="${idx}" aria-label="Increase" ${l.quantity >= LIMITS.maxQuantity || bad ? 'disabled' : ''}>+</button>
            </div>
            <button class="btn btn-plain" type="button" data-remove="${idx}">Remove</button>
          </div>
        </div>`;
      }).join('');
    }
    $('cart-total').textContent = formatMoney(cartTotal());
    $('review-btn').disabled = !cart.length;
  }
  $('cart-lines').addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    const d = t.dataset;
    if (d.inc !== undefined) cart[+d.inc].quantity = Math.min(LIMITS.maxQuantity, cart[+d.inc].quantity + 1);
    else if (d.dec !== undefined) { const l = cart[+d.dec]; l.quantity -= 1; if (l.quantity < 1) cart.splice(+d.dec, 1); }
    else if (d.remove !== undefined) cart.splice(+d.remove, 1);
    else return;
    saveCart(); renderCart(); render();
  });
  $('cart-lines').addEventListener('change', (e) => {
    if (e.target.dataset.note === undefined) return;
    const l = cart[+e.target.dataset.note];
    l.note = e.target.value.trim().slice(0, LIMITS.maxNoteLength);
    l.key = l.menuItemId + '|' + (l.options || []).join(',') + '|' + l.note;
    saveCart();
  });

  // ---------- allergy question ----------
  $('allergy-list').innerHTML = Allergens.LIST.map((a) =>
    `<label class="chip-check"><input type="checkbox" name="al" value="${a.key}"><span>${esc(a.label)}</span></label>`).join('');
  $('allergy-form').addEventListener('change', (e) => {
    if (e.target.name === 'has') $('allergy-detail').classList.toggle('hidden', e.target.value !== 'yes');
  });
  function needAllergyQuestion() {
    const a = sget(ALLERGY_KEY);
    return !(a && a.answered && table.visitOpen);
  }
  function openAllergy() {
    const f = $('allergy-form');
    f.reset();
    // pre-tick anything the guest filtered out
    f.querySelectorAll('[name=al]').forEach((c) => { c.checked = filters.allergens.includes(c.value); });
    $('allergy-detail').classList.add('hidden');
    $('allergy-error').classList.add('hidden');
    $('allergy-dlg').showModal();
  }
  $('allergy-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target;
    const has = (f.querySelector('[name=has]:checked') || {}).value;
    const err = $('allergy-error');
    if (!has) { err.textContent = 'Please choose No allergies or Yes.'; err.classList.remove('hidden'); return; }
    const allergens = [...f.querySelectorAll('[name=al]:checked')].map((c) => c.value);
    const note = $('allergy-note').value.trim();
    if (has === 'yes' && !allergens.length && !note) { err.textContent = 'Please tick the allergens, or describe the allergy.'; err.classList.remove('hidden'); return; }
    allergyAnswer = { hasAllergy: has === 'yes', allergens: has === 'yes' ? allergens : [], note: has === 'yes' ? note : '' };
    pendingRequestId = null;
    $('allergy-dlg').close();
    openConfirm();
  });

  // ---------- review + confirm ----------
  $('review-btn').onclick = () => {
    const bad = cart.filter((l) => { const x = lineInfo(l); return !x || !x.item.available || !x.valid; });
    if (bad.length) {
      $('cart-error').textContent = 'Please remove dishes that are no longer available.';
      $('cart-error').classList.remove('hidden');
      return;
    }
    $('cart-dlg').close();
    allergyAnswer = null;
    if (needAllergyQuestion()) openAllergy(); else openConfirm();
  };

  // Lists dishes in the basket that contain (or may contain) an allergen the guest ticked.
  function conflictWarnings(a) {
    if (!a || !a.hasAllergy || !a.allergens.length) return '';
    const rows = cart.map((l) => {
      const item = menu.items.find((i) => i.id === l.menuItemId);
      if (!item) return '';
      const d = DishPicker.describe(item, menu.modifierGroups, l.options || []);
      const c = RF.allergenConflicts(d.allergens, a.allergens);
      return c.length ? `<li><strong>${esc(item.name)}</strong>: ${esc(RF.conflictText(c))}</li>` : '';
    }).filter(Boolean);
    return rows.length
      ? `<div class="notice notice-error" style="margin-top:10px" role="alert"><strong>Please check before sending:</strong><ul style="margin:6px 0 0 18px">${rows.join('')}</ul></div>`
      : '';
  }

  function openConfirm() {
    const n = cart.reduce((s, l) => s + l.quantity, 0);
    const a = allergyAnswer;
    $('confirm-summary').innerHTML = `<p><strong>${n} item${n === 1 ? '' : 's'}</strong> for <strong>${esc(table.displayName)}</strong> · ${formatMoney(cartTotal())}</p>
      <p class="small muted" style="margin-top:6px">Added to your table's bill. You pay at the end.</p>
      ${a && a.hasAllergy ? `<p class="notice notice-allergy" style="margin-top:10px">Allergy noted: ${esc(Allergens.names(a.allergens).join(', ') || a.note)}. A server will check this order with you before it is cooked.</p>` : ''}
      ${conflictWarnings(a)}`;
    $('confirm-error').classList.add('hidden');
    if (!pendingRequestId) pendingRequestId = uuid();
    $('confirm-dlg').showModal();
  }

  $('place-btn').onclick = async () => {
    if (submitting) return;
    submitting = true;
    const btn = $('place-btn');
    btn.disabled = true; btn.textContent = 'Sending…';
    try {
      const body = {
        tableId: table.id,
        clientRequestId: pendingRequestId,
        items: cart.map((l) => ({ menuItemId: l.menuItemId, quantity: l.quantity, note: l.note, options: l.options || [] })),
      };
      if (allergyAnswer) body.allergy = allergyAnswer;
      const res = await api('/api/orders', { method: 'POST', body });
      cart = []; saveCart();
      if (allergyAnswer) sset(ALLERGY_KEY, { answered: true });
      try { localStorage.setItem(LAST_ORDER_KEY, res.order.id); } catch { /* ignore */ }
      location.href = '/order?id=' + encodeURIComponent(res.order.id) + '&new=1';
    } catch (err) {
      submitting = false;
      btn.disabled = false; btn.textContent = 'Send order';
      if (err.code === 'ALLERGY_REQUIRED') {
        sset(ALLERGY_KEY, null); table.visitOpen = false;
        $('confirm-dlg').close(); openAllergy(); return;
      }
      if (err.code === 'SOLD_OUT' || err.code === 'OPTIONS' || err.code === 'UNKNOWN_ITEM') {
        pendingRequestId = null;
        await refreshMenu();
        $('confirm-dlg').close();
        renderCart();
        $('cart-error').textContent = err.message;
        $('cart-error').classList.remove('hidden');
        $('cart-dlg').showModal();
        return;
      }
      // Network errors keep the same request id, so retrying can't create a duplicate.
      $('confirm-error').textContent = err.message + (err.network ? ' Your order has not been lost. Tap Send order to try again.' : '');
      $('confirm-error').classList.remove('hidden');
    }
  };

  // ---------- call a server ----------
  $('call-btn').onclick = async () => {
    $('call-btn').disabled = true;
    try {
      await api('/api/tables/' + encodeURIComponent(table.id) + '/requests', { method: 'POST', body: { type: 'staff' } });
      toast('A server has been called and will be with you shortly.');
    } catch (err) { toast(err.message, true); }
    setTimeout(() => { $('call-btn').disabled = false; }, 15000);
  };

  init();
})();
