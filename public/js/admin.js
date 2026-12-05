// Admin: dishes (allergens, calories, station, options), option groups, categories, tables, QR codes, settings.
(function () {
  'use strict';
  const { esc, api, toast, storageGet, storageSet, kcal } = RF;
  const { formatMoney, parseMoneyToMinor, minorToInput } = Money;
  const $ = (id) => document.getElementById(id);
  RF.wireDialogs();

  let data = { categories: [], items: [], tables: [], modifierGroups: [], stations: [] };
  let info = { lanUrls: [], publicBaseUrl: '' };
  let settings = {};

  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((x) => x.setAttribute('aria-selected', String(x === t)));
    ['menu', 'options', 'kitchen', 'tables', 'settings'].forEach((n) => $('panel-' + n).classList.toggle('hidden', n !== t.dataset.tab));
    if (t.dataset.tab === 'tables') renderQr();
  }));

  async function load() {
    const [m, s] = await Promise.all([api('/api/menu'), api('/api/staff/state?scope=recent')]);
    data = { categories: m.categories, items: m.items, tables: s.tables, modifierGroups: m.modifierGroups, stations: m.stations };
    settings = { restaurantName: m.restaurantName, serviceNote: m.serviceNote, demoNotice: m.demoNotice, onlinePayment: m.onlinePayment };
    $('rest-name').textContent = m.restaurantName;
    const f = $('settings-form');
    f.restaurantName.value = settings.restaurantName;
    f.serviceNote.value = settings.serviceNote || '';
    f.demoNotice.value = settings.demoNotice || '';
    f.onlinePayment.value = settings.onlinePayment || 'demo';
    stationDraft = data.stations.map((s) => ({ id: s.id, name: s.name }));
    renderStations();
    render();
  }
  async function run(fn, msg) {
    try { await fn(); toast(msg); await load(); return true; }
    catch (err) { toast(err.message, true); return false; }
  }

  const stationName = (id) => (data.stations.find((s) => s.id === id) || { name: '—' }).name;
  function allergenCell(a) {
    if (a === null || a === undefined) return '<span class="badge warn-badge">Not entered</span>';
    return a.length ? esc(Allergens.names(a).join(', ')) : '<span class="muted">none of the 14</span>';
  }

  function render() {
    // dishes grouped by category
    $('item-tables').innerHTML = data.categories.map((c) => {
      const its = data.items.filter((i) => i.categoryId === c.id);
      if (!its.length) return '';
      return `<h3 style="margin:14px 0 6px">${esc(c.name)}</h3>
      <table class="edit-table dish-table"><thead><tr><th>Dish</th><th>Price</th><th>kcal</th><th>Allergens</th><th>Options</th><th>Station</th><th>On sale</th><th></th></tr></thead><tbody>
      ${its.map((i) => `<tr data-id="${esc(i.id)}">
        <td data-label="Dish"><div class="name-cell">${UI.dish(i.id, 'mini')}<span><strong>${esc(i.name)}</strong> ${RF.dietTags(i.tags)}<br><span class="small muted">${esc(i.description)}</span></span></div></td>
        <td data-label="Price">${formatMoney(i.priceInMinorUnits)}</td>
        <td data-label="kcal">${i.kcal == null ? '<span class="badge warn-badge">—</span>' : kcal(i.kcal)}</td>
        <td data-label="Allergens" class="small">${allergenCell(i.allergens)}</td>
        <td data-label="Options" class="small">${(i.modifierGroupIds || []).map((g) => esc((data.modifierGroups.find((x) => x.id === g) || {}).name || '')).join(', ') || '—'}</td>
        <td data-label="Station" class="small">${esc(stationName(i.station))}</td>
        <td data-label="On sale">${i.available ? 'Yes' : '<span class="badge soldout">Sold out</span>'}</td>
        <td class="actions"><button class="btn btn-outline" data-edit-item>Edit</button></td>
      </tr>`).join('')}</tbody></table>`;
    }).join('') || '<p class="muted">No dishes yet.</p>';

    // categories
    $('cat-rows').innerHTML = data.categories.map((c) => {
      const n = data.items.filter((i) => i.categoryId === c.id).length;
      return `<tr data-id="${esc(c.id)}">
        <td data-label="Name"><input type="text" value="${esc(c.name)}" data-f="name" maxlength="60" aria-label="Category name"></td>
        <td data-label="Sort order"><input type="number" value="${c.sortOrder}" data-f="sortOrder" min="0" max="999" class="num-input" aria-label="Sort order"></td>
        <td data-label="Dishes">${n}</td>
        <td class="actions"><button class="btn btn-outline" data-save-cat>Save</button>
          <button class="btn btn-danger" data-del-cat ${n ? 'disabled title="Move or delete its dishes first"' : ''}>Delete</button></td>
      </tr>`;
    }).join('') || '<tr><td colspan="4" class="muted">No categories yet.</td></tr>';

    // option groups
    $('group-list').innerHTML = data.modifierGroups.map((g) => {
      const used = data.items.filter((i) => (i.modifierGroupIds || []).includes(g.id)).length;
      return `<div class="group-card" data-gid="${esc(g.id)}">
        <div><strong>${esc(g.name)}</strong> <span class="muted small">· ${g.min ? 'required' : 'optional'} · up to ${g.max} · on ${used} dish${used === 1 ? '' : 'es'}</span>
          <div class="small">${g.options.map((o) => esc(o.name) + (o.priceDelta ? ` (${o.priceDelta > 0 ? '+' : '−'}${formatMoney(Math.abs(o.priceDelta))})` : '')).join(' · ')}</div></div>
        <button class="btn btn-outline" data-edit-group>Edit</button>
      </div>`;
    }).join('') || '<p class="muted">No option groups yet.</p>';

    // tables
    $('table-rows').innerHTML = data.tables.map((t) => `<tr data-id="${esc(t.id)}">
      <td data-label="ID"><strong>${esc(t.id)}</strong></td>
      <td data-label="Display name"><input type="text" value="${esc(t.displayName)}" data-f="displayName" maxlength="40" aria-label="Display name"></td>
      <td data-label="Seats"><input type="number" value="${t.seats || 4}" data-f="seats" min="1" max="40" class="num-input" aria-label="Seats"></td>
      <td data-label="QR ordering on"><input type="checkbox" data-f="active" ${t.active ? 'checked' : ''} aria-label="QR ordering on"></td>
      <td class="actions"><button class="btn btn-outline" data-save-table>Save</button>
        <a class="btn btn-plain" href="/menu?table=${encodeURIComponent(t.id)}" target="_blank" rel="noopener">Open menu</a></td>
    </tr>`).join('');
    if (!$('panel-tables').classList.contains('hidden')) renderQr();
  }

  const rowVal = (tr, f) => tr.querySelector(`[data-f="${f}"]`);

  // ---------- dish editor ----------
  let editingItem = null;
  $('it-allergens').innerHTML = Allergens.LIST.map((a) =>
    `<label class="chip-check"><input type="checkbox" name="al" value="${a.key}"><span>${esc(a.label)}</span></label>`).join('');
  function syncAlMode() {
    const unknown = $('item-form').querySelector('[name=alMode]:checked').value === 'unknown';
    $('it-allergens').classList.toggle('disabled-set', unknown);
    $('it-allergens').querySelectorAll('input').forEach((c) => { c.disabled = unknown; });
  }
  $('item-form').addEventListener('change', (e) => {
    if (e.target.name === 'alMode') syncAlMode();
    if (e.target.name === 'vegan' && e.target.checked) $('item-form').vegetarian.checked = true;
  });
  function openItem(item) {
    editingItem = item;
    const f = $('item-form');
    f.reset();
    $('item-dlg-title').textContent = item ? 'Edit dish' : 'Add dish';
    $('it-cat').innerHTML = data.categories.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
    $('it-station').innerHTML = data.stations.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('');
    $('it-groups').innerHTML = data.modifierGroups.map((g) => `<label class="chip-check"><input type="checkbox" name="grp" value="${esc(g.id)}"><span>${esc(g.name)}</span></label>`).join('') || '<p class="muted small">No option groups yet. Add them in the Dish options tab.</p>';
    const i = item || { name: '', description: '', categoryId: data.categories[0] && data.categories[0].id, station: data.stations[0] && data.stations[0].id, priceInMinorUnits: 0, kcal: null, available: true, tags: [], allergens: null, modifierGroupIds: [] };
    f.elements.namedItem('name').value = i.name; f.description.value = i.description || '';
    f.categoryId.value = i.categoryId; f.station.value = i.station;
    f.price.value = item ? minorToInput(i.priceInMinorUnits) : '';
    f.kcal.value = i.kcal == null ? '' : i.kcal;
    f.available.checked = i.available;
    f.vegetarian.checked = (i.tags || []).includes('vegetarian');
    f.vegan.checked = (i.tags || []).includes('vegan');
    f.querySelector(`[name=alMode][value=${i.allergens === null ? 'unknown' : 'set'}]`).checked = true;
    f.querySelectorAll('[name=al]').forEach((c) => { c.checked = (i.allergens || []).includes(c.value); });
    f.querySelectorAll('[name=grp]').forEach((c) => { c.checked = (i.modifierGroupIds || []).includes(c.value); });
    $('item-delete').classList.toggle('hidden', !item);
    $('item-error').classList.add('hidden');
    syncAlMode();
    $('item-dlg').showModal();
  }
  $('add-item').onclick = () => openItem(null);
  $('item-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const err = $('item-error');
    const price = parseMoneyToMinor(f.price.value);
    if (price === null) { err.textContent = 'Price must look like 12.50'; err.classList.remove('hidden'); return; }
    const unknown = f.querySelector('[name=alMode]:checked').value === 'unknown';
    const tags = [];
    if (f.vegetarian.checked) tags.push('vegetarian');
    if (f.vegan.checked) tags.push('vegan');
    const body = {
      name: f.elements.namedItem('name').value, description: f.description.value, categoryId: f.categoryId.value, station: f.station.value,
      priceInMinorUnits: price, kcal: f.kcal.value === '' ? null : Number(f.kcal.value), available: f.available.checked, tags,
      allergens: unknown ? null : [...f.querySelectorAll('[name=al]:checked')].map((c) => c.value),
      modifierGroupIds: [...f.querySelectorAll('[name=grp]:checked')].map((c) => c.value),
    };
    try {
      if (editingItem) await api('/api/admin/items/' + encodeURIComponent(editingItem.id), { method: 'PUT', body });
      else await api('/api/admin/items', { method: 'POST', body });
      $('item-dlg').close();
      toast(editingItem ? 'Dish saved' : 'Dish added');
      await load();
    } catch (ex) { err.textContent = ex.message; err.classList.remove('hidden'); }
  });
  let delArmed = false;
  $('item-delete').onclick = () => {
    if (!delArmed) { delArmed = true; $('item-delete').textContent = 'Tap again to delete'; setTimeout(() => { delArmed = false; $('item-delete').textContent = 'Delete dish'; }, 4000); return; }
    delArmed = false; $('item-delete').textContent = 'Delete dish';
    $('item-dlg').close();
    run(() => api('/api/admin/items/' + encodeURIComponent(editingItem.id), { method: 'DELETE' }), 'Dish deleted. Past orders keep their details.');
  };

  // ---------- option group editor ----------
  let editingGroup = null;
  function optionRow(o) {
    const al = o.allergens || [];
    return `<tr data-oid="${esc(o.id || '')}">
      <td data-label="Option"><input type="text" data-f="name" maxlength="40" value="${esc(o.name || '')}" aria-label="Option name"></td>
      <td data-label="Price change (£)"><input type="text" data-f="price" inputmode="decimal" class="price-input" value="${o.priceDelta ? (o.priceDelta < 0 ? '-' : '') + minorToInput(Math.abs(o.priceDelta)) : '0.00'}" aria-label="Price change"></td>
      <td data-label="Adds allergens"><details class="al-pick"><summary>${al.length ? esc(Allergens.names(al).join(', ')) : 'none'}</summary>
        <div>${Allergens.LIST.map((a) => `<label class="check-line small"><input type="checkbox" value="${a.key}" ${al.includes(a.key) ? 'checked' : ''}> ${esc(a.label)}</label>`).join('')}</div></details></td>
      <td class="actions"><button class="btn btn-plain btn-sm" type="button" data-remove-opt>Remove</button></td>
    </tr>`;
  }
  function openGroup(g) {
    editingGroup = g;
    $('group-dlg-title').textContent = g ? 'Edit option group' : 'Add option group';
    $('g-name').value = g ? g.name : '';
    $('g-min').value = g ? g.min : 0;
    $('g-max').value = g ? g.max : 1;
    $('g-options').innerHTML = (g ? g.options : [{ name: '', priceDelta: 0 }, { name: '', priceDelta: 0 }]).map(optionRow).join('');
    $('group-delete').classList.toggle('hidden', !g);
    $('group-error').classList.add('hidden');
    $('group-dlg').showModal();
  }
  $('add-group').onclick = () => openGroup(null);
  $('g-add-option').onclick = () => $('g-options').insertAdjacentHTML('beforeend', optionRow({ name: '', priceDelta: 0 }));
  $('g-options').addEventListener('click', (e) => { if (e.target.closest('[data-remove-opt]')) e.target.closest('tr').remove(); });
  $('g-options').addEventListener('change', (e) => {
    const d = e.target.closest('details'); if (!d) return;
    const al = [...d.querySelectorAll('input:checked')].map((c) => c.value);
    d.querySelector('summary').textContent = al.length ? Allergens.names(al).join(', ') : 'none';
  });
  $('group-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('group-error');
    const options = [];
    for (const tr of $('g-options').querySelectorAll('tr')) {
      const name = rowVal(tr, 'name').value.trim();
      if (!name) continue;
      const raw = rowVal(tr, 'price').value.trim();
      const neg = raw.startsWith('-');
      const p = parseMoneyToMinor(raw.replace(/^[-+]/, '') || '0');
      if (p === null) { err.textContent = `Price change for "${name}" must look like 1.00`; err.classList.remove('hidden'); return; }
      options.push({ id: tr.dataset.oid || undefined, name, priceDelta: neg ? -p : p, allergens: [...tr.querySelectorAll('details input:checked')].map((c) => c.value) });
    }
    const body = { name: $('g-name').value, min: Number($('g-min').value), max: Number($('g-max').value), options };
    try {
      if (editingGroup) await api('/api/admin/modifier-groups/' + encodeURIComponent(editingGroup.id), { method: 'PUT', body });
      else await api('/api/admin/modifier-groups', { method: 'POST', body });
      $('group-dlg').close();
      toast('Option group saved');
      await load();
    } catch (ex) { err.textContent = ex.message; err.classList.remove('hidden'); }
  });
  let gDelArmed = false;
  $('group-delete').onclick = () => {
    if (!gDelArmed) { gDelArmed = true; $('group-delete').textContent = 'Tap again to delete'; setTimeout(() => { gDelArmed = false; $('group-delete').textContent = 'Delete group'; }, 4000); return; }
    gDelArmed = false; $('group-delete').textContent = 'Delete group';
    $('group-dlg').close();
    run(() => api('/api/admin/modifier-groups/' + encodeURIComponent(editingGroup.id), { method: 'DELETE' }), 'Option group deleted');
  };

  // ---------- clicks in tables ----------
  document.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const tr = b.closest('tr');
    if (b.hasAttribute('data-edit-item')) return openItem(data.items.find((i) => i.id === tr.dataset.id));
    if (b.hasAttribute('data-edit-group')) return openGroup(data.modifierGroups.find((g) => g.id === b.closest('[data-gid]').dataset.gid));
    if (b.hasAttribute('data-save-cat')) {
      run(() => api('/api/admin/categories/' + encodeURIComponent(tr.dataset.id), { method: 'PUT', body: {
        name: rowVal(tr, 'name').value, sortOrder: Number(rowVal(tr, 'sortOrder').value || 0) } }), 'Category saved');
    } else if (b.hasAttribute('data-del-cat')) {
      run(() => api('/api/admin/categories/' + encodeURIComponent(tr.dataset.id), { method: 'DELETE' }), 'Category deleted');
    } else if (b.hasAttribute('data-save-table')) {
      run(() => api('/api/admin/tables/' + encodeURIComponent(tr.dataset.id), { method: 'PUT', body: {
        displayName: rowVal(tr, 'displayName').value, seats: Number(rowVal(tr, 'seats').value || 4), active: rowVal(tr, 'active').checked } }), 'Table saved');
    }
  });

  $('cat-add').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    if (await run(() => api('/api/admin/categories', { method: 'POST', body: { name: f.elements.namedItem('name').value, sortOrder: Number(f.sortOrder.value || 0) } }), 'Category added')) f.reset();
  });
  $('table-add').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    if (await run(() => api('/api/admin/tables', { method: 'POST', body: { id: f.elements.namedItem('id').value, displayName: f.displayName.value, seats: Number(f.seats.value || 4), active: true } }), 'Table added')) f.reset();
  });
  // ---------- kitchen sections ----------
  let stationDraft = [];
  function renderStations() {
    $('station-rows').innerHTML = stationDraft.map((s, i) => {
      const n = s.id ? data.items.filter((it) => it.station === s.id).length : 0;
      // the tablet at the section needs the Wi-Fi address, not localhost
      const url = s.id ? baseUrl() + '/kitchen?station=' + encodeURIComponent(s.id) : '';
      return `<tr>
        <td><input type="text" maxlength="30" value="${esc(s.name)}" data-st-name="${i}" aria-label="Section name" required></td>
        <td>${s.id ? n : '<span class="muted small">new</span>'}</td>
        <td>${url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(url.replace(/^https?:\/\//, ''))}</a>` : '<span class="muted small">Save first</span>'}</td>
        <td><button class="btn btn-plain btn-sm" type="button" data-st-del="${i}" ${n ? 'disabled title="Move its dishes to another section first"' : ''}>Remove</button></td>
      </tr>`;
    }).join('');
  }
  $('station-rows').addEventListener('input', (e) => { const i = e.target.dataset.stName; if (i !== undefined) stationDraft[+i].name = e.target.value; });
  $('station-rows').addEventListener('click', (e) => {
    const b = e.target.closest('[data-st-del]'); if (!b) return;
    stationDraft.splice(+b.dataset.stDel, 1); renderStations();
  });
  $('station-add').onclick = () => {
    stationDraft.push({ id: '', name: '' }); renderStations();
    const inputs = $('station-rows').querySelectorAll('input'); inputs[inputs.length - 1].focus();
  };
  $('stations-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('stations-error').classList.add('hidden');
    try {
      await api('/api/admin/stations', { method: 'PUT', body: { stations: stationDraft } });
      toast('Kitchen sections saved'); await load();
    } catch (err) { $('stations-error').textContent = err.message; $('stations-error').classList.remove('hidden'); }
  });

  $('settings-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target;
    run(() => api('/api/admin/settings', { method: 'PUT', body: { restaurantName: f.restaurantName.value, serviceNote: f.serviceNote.value, demoNotice: f.demoNotice.value, onlinePayment: f.onlinePayment.value } }), 'Settings saved');
  });

  // ---------- QR ----------
  function baseUrl() { return ($('base-url').value || location.origin).replace(/\/+$/, ''); }
  function renderQr() {
    const tables = data.tables.filter((t) => t.active);
    const err = $('qr-error');
    const haveLib = typeof window.qrcode === 'function';
    err.classList.toggle('hidden', haveLib);
    if (!haveLib) err.textContent = 'The QR code library could not load (needs internet). The web addresses below still work — you can paste them into any QR generator.';
    $('qr-grid').innerHTML = tables.map((t) => {
      const url = baseUrl() + '/menu?table=' + encodeURIComponent(t.id);
      let svg = '';
      if (haveLib) {
        const q = window.qrcode(0, 'M'); q.addData(url); q.make();
        svg = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
      }
      return `<div class="qr-card">
        <h3>${esc(t.displayName)}</h3>
        <div class="qr" role="img" aria-label="QR code for ${esc(t.displayName)}">${svg}</div>
        <p style="font-weight:600">Scan to see the menu and order · ${esc(t.id)}</p>
        <p class="qr-url">${esc(url)}</p>
      </div>`;
    }).join('') || '<p class="muted">No tables with QR ordering on.</p>';
    const isLocal = /localhost|127\.0\.0\.1/.test(baseUrl());
    $('base-hint').innerHTML = (isLocal ? '<strong>“localhost” only works on this computer — phones need this computer\'s Wi-Fi address.</strong> ' : '') +
      (info.lanUrls.length ? 'Addresses on this network: ' + info.lanUrls.map((u) => `<a href="#" data-use-url="${esc(u)}">${esc(u)}</a>`).join(', ') : '') +
      (info.publicBaseUrl ? ` · Configured PUBLIC_BASE_URL: <a href="#" data-use-url="${esc(info.publicBaseUrl)}">${esc(info.publicBaseUrl)}</a>` : '');
  }
  $('base-url').addEventListener('input', () => { storageSet('rf-qr-base', $('base-url').value); renderQr(); renderStations(); });
  $('base-hint').addEventListener('click', (e) => {
    const a = e.target.closest('[data-use-url]'); if (!a) return;
    e.preventDefault(); $('base-url').value = a.dataset.useUrl; storageSet('rf-qr-base', a.dataset.useUrl); renderQr();
  });
  $('print-btn').onclick = () => window.print();

  async function start() {
    const s = await RF.staffGate($('gate'));
    $('app').classList.remove('hidden');
    info = await api('/api/admin/info');
    $('base-url').value = storageGet('rf-qr-base') || info.publicBaseUrl || info.lanUrls[0] || location.origin;
    renderStations();
    $('sys-info').innerHTML = `Data file: <code>${esc(info.dataFile)}</code> · ${s.demoMode ? '<strong>Demo mode</strong> (no STAFF_PIN)' : 'Staff PIN enabled'}`;
    await load();
  }
  start().catch((err) => {
    $('gate').innerHTML = `<div class="state" role="alert"><h2>Can't load admin</h2><p>${esc(err.message)}</p></div>`;
  });
})();
