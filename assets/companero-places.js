const placeOrder = new Intl.Collator('es-ES', { sensitivity: 'base' });

function placeKey(value) {
  return value.trim().replace(/\s+/gu, ' ').toLocaleLowerCase('es-ES').normalize('NFD').replace(/\p{M}/gu, '');
}

function placeMatches(value, forLocal, currentTown) {
  const prefix = placeKey(value);
  if (!prefix) return [];
  const matches = new Map(), localsWithTown = new Set();
  for (const rows of [db.collections, db.alerts]) {
    for (const row of rows) {
      const town = (row.town || '').trim();
      const label = forLocal ? (row.client || '').trim() : town;
      const nameKey = placeKey(label);
      if (!nameKey.startsWith(prefix)) continue;
      const townKey = forLocal ? placeKey(town) : '';
      const key = JSON.stringify([nameKey, townKey]);
      if (townKey) localsWithTown.add(nameKey);
      const date = row.date || '';
      if (!matches.has(key) || date > matches.get(key).date) {
        matches.set(key, { label, town, nameKey, townKey, date });
      }
    }
  }
  const preferredTown = forLocal ? placeKey(currentTown) : '';
  return [...matches.values()]
    .filter(option => !forLocal || option.townKey || !localsWithTown.has(option.nameKey))
    .sort((a, b) => Number(b.nameKey === prefix) - Number(a.nameKey === prefix)
      || (preferredTown ? Number(b.townKey === preferredTown) - Number(a.townKey === preferredTown) : 0)
      || placeOrder.compare(a.label, b.label)
      || placeOrder.compare(a.town, b.town))
    .slice(0, 12);
}

function bindPlaceSuggestions(input, townInput = null) {
  const wrapper = document.createElement('div');
  wrapper.className = 'place-field';
  input.before(wrapper);
  wrapper.append(input);
  const list = document.createElement('div');
  list.id = input.id + '-suggestions';
  list.className = 'place-suggestions';
  list.hidden = true;
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', townInput ? 'Locales guardados' : 'Poblaciones guardadas');
  wrapper.append(list);

  input.autocomplete = 'off';
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-controls', list.id);
  input.setAttribute('aria-expanded', 'false');
  let matches = [], active = -1;

  function close() {
    list.hidden = true;
    list.replaceChildren();
    matches = [];
    active = -1;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  }

  function show() {
    close();
    matches = placeMatches(input.value, Boolean(townInput), townInput?.value || '');
    if (!matches.length) return;
    list.append(...matches.map((match, index) => {
      const option = document.createElement('div');
      option.id = list.id + '-' + index;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', 'false');
      option.textContent = match.label;
      if (townInput && match.town) {
        const town = document.createElement('small');
        town.textContent = match.town;
        option.append(town);
      }
      option.addEventListener('click', () => select(index));
      return option;
    }));
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  }

  function select(index) {
    const option = matches[index];
    if (!option) return;
    input.value = option.label;
    if (townInput && option.town && !townInput.value.trim()) townInput.value = option.town;
    close();
  }

  // Mantiene el foco del campo hasta que se complete el toque o clic en la opción.
  list.addEventListener('pointerdown', event => { if (event.button === 0) event.preventDefault(); });
  input.addEventListener('input', event => { if (!event.isComposing) show(); });
  input.addEventListener('compositionend', show);
  input.addEventListener('blur', close);
  input.addEventListener('keydown', event => {
    if (event.isComposing) return;
    if (event.key === 'Escape' && !list.hidden) {
      event.preventDefault();
      close();
    } else if (event.key === 'Enter' && active >= 0) {
      event.preventDefault();
      select(active);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (list.hidden) show();
      if (list.hidden) return;
      event.preventDefault();
      if (active >= 0) list.children[active].setAttribute('aria-selected', 'false');
      const step = event.key === 'ArrowDown' ? 1 : -1;
      active = active < 0 ? (step === 1 ? 0 : matches.length - 1) : (active + step + matches.length) % matches.length;
      const option = list.children[active];
      option.setAttribute('aria-selected', 'true');
      input.setAttribute('aria-activedescendant', option.id);
      option.scrollIntoView({ block: 'nearest' });
    }
  });
}

for (const [localId, townId] of [['client', 'town'], ['alertClient', 'alertTown']]) {
  bindPlaceSuggestions($(localId), $(townId));
  bindPlaceSuggestions($(townId));
}
