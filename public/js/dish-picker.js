// Dish options picker shared by the guest menu and the server order pad.
// Renders a dish's option groups (radio when only one choice, tick boxes otherwise), reads the choice,
// and works out the price and allergens. The server checks everything again.
(function () {
  'use strict';
  const { esc } = RF;
  const { formatMoney } = Money;

  function groupsFor(item, allGroups) {
    return (item.modifierGroupIds || []).map((id) => allGroups.find((g) => g.id === id)).filter(Boolean);
  }

  function rule(g) {
    if (g.min === 1 && g.max === 1) return 'choose 1';
    if (g.min === 0 && g.max === 1) return 'optional';
    if (g.min === 0) return `optional · up to ${g.max}`;
    if (g.min === g.max) return `choose ${g.min}`;
    return `choose ${g.min}–${g.max}`;
  }

  // selected: array of option ids to pre-tick (when editing)
  function render(container, item, allGroups, selected) {
    const groups = groupsFor(item, allGroups);
    const sel = new Set(selected || []);
    container.innerHTML = groups.map((g) => {
      const single = g.max === 1;
      const firstDefault = single && g.min === 1 && !g.options.some((o) => sel.has(o.id));
      return `<fieldset class="opt-group" data-group="${esc(g.id)}">
        <legend><span>${esc(g.name)}</span> <span class="opt-rule${g.min ? ' req' : ''}">${rule(g)}</span></legend>
        ${g.options.map((o, i) => `<label class="opt">
          <input type="${single ? 'radio' : 'checkbox'}" name="opt-${esc(g.id)}" value="${esc(o.id)}"
            ${sel.has(o.id) || (firstDefault && i === 0) ? 'checked' : ''}>
          <span class="grow">${esc(o.name)}${o.allergens && o.allergens.length ? ` <span class="opt-allergen">contains ${esc(Allergens.names(o.allergens).join(', '))}</span>` : ''}</span>
          ${o.priceDelta ? `<span class="opt-price">${o.priceDelta > 0 ? '+' : '−'}${formatMoney(Math.abs(o.priceDelta))}</span>` : ''}
        </label>`).join('')}
      </fieldset>`;
    }).join('');
    // enforce "up to N" on tick boxes
    container.querySelectorAll('.opt-group').forEach((fs) => {
      const g = groups.find((x) => x.id === fs.dataset.group);
      if (g.max === 1) return;
      const sync = () => {
        const boxes = [...fs.querySelectorAll('input')];
        const n = boxes.filter((b) => b.checked).length;
        boxes.forEach((b) => { b.disabled = !b.checked && n >= g.max; });
      };
      fs.addEventListener('change', sync);
      sync();
    });
    return groups.length > 0;
  }

  // Returns { options, modifiers, unitPrice, allergens, error }
  function read(container, item, allGroups) {
    const groups = groupsFor(item, allGroups);
    const options = [];
    const modifiers = [];
    for (const g of groups) {
      const ids = [...container.querySelectorAll(`[data-group="${CSS.escape(g.id)}"] input:checked`)].map((i) => i.value);
      if (ids.length < g.min) return { error: `Please choose ${g.name}.` };
      if (ids.length > g.max) return { error: `Up to ${g.max} for ${g.name}.` };
      g.options.filter((o) => ids.includes(o.id)).forEach((o) => { options.push(o.id); modifiers.push(o); });
    }
    return {
      options,
      modifiers: modifiers.map((o) => ({ name: o.name, priceDelta: o.priceDelta })),
      unitPrice: item.priceInMinorUnits + modifiers.reduce((s, o) => s + o.priceDelta, 0),
      allergens: item.allergens === null ? null : Allergens.union(item.allergens, ...modifiers.map((o) => o.allergens)),
    };
  }

  // Works out modifiers/price/allergens for a saved selection (cart lines).
  function describe(item, allGroups, optionIds) {
    const groups = groupsFor(item, allGroups);
    const mods = [];
    groups.forEach((g) => g.options.forEach((o) => { if (optionIds.includes(o.id)) mods.push(o); }));
    return {
      modifiers: mods.map((o) => ({ name: o.name, priceDelta: o.priceDelta })),
      unitPrice: item.priceInMinorUnits + mods.reduce((s, o) => s + o.priceDelta, 0),
      allergens: item.allergens === null ? null : Allergens.union(item.allergens, ...mods.map((o) => o.allergens)),
      valid: mods.length === optionIds.length,
    };
  }

  function modsText(mods) {
    return (mods || []).map((m) => m.name).join(', ');
  }

  window.DishPicker = { groupsFor, render, read, describe, modsText };
})();
