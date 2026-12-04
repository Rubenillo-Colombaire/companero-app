const clientSearch = $('clientSearch');
const clientResults = $('clientResults');
const clientCount = $('clientCount');
const clientArchiveToggle = $('clientArchiveToggle');
const clientEditor = $('clientEditor');
const clientDate = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium' });
let clients = [], expandedClient = '';
let directoryData = null, directorySnapshot = null;
let showArchivedClients = false, editingClientKey = '';

const clientNameKey = (value, keepEnye = true) => placeKey(value, keepEnye).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const isClientLetter = letter => Boolean(letter && /^\p{L}$/u.test(letter));
const clientSignature = (label, town) => JSON.stringify([clientNameKey(label), clientNameKey(town)]);

function clientLetterEdit(a, b) {
  const [shorter, longer] = a.length <= b.length ? [a, b] : [b, a];
  if (longer.length - shorter.length > 1 || shorter === longer) return '';
  let i = 0;
  while (i < shorter.length && shorter[i] === longer[i]) i++;
  if (!isClientLetter(longer[i])) return '';
  if (longer.length > shorter.length) {
    if (shorter.slice(i) !== longer.slice(i + 1)) return '';
    return longer[i] === longer[i - 1] || longer[i] === longer[i + 1] ? 'repeat' : 'insert';
  }
  if (!isClientLetter(shorter[i])) return '';
  if (shorter.slice(i + 1) === longer.slice(i + 1)) return 'replace';
  if (shorter[i] === longer[i + 1] && shorter[i + 1] === longer[i]
      && shorter.slice(i + 2) === longer.slice(i + 2)) return 'swap';
  return '';
}

function closeClientNames(a, b) {
  if (!clientLetterEdit(a, b)) return false;
  const tokensA = a.split(' '), tokensB = b.split(' ');
  const changedToken = tokensA.findIndex((token, index) => token !== tokensB[index]);
  if (changedToken < 0 || tokensA.length !== tokensB.length) return false;
  const left = tokensA[changedToken], right = tokensB[changedToken];
  return Math.min(left.length, right.length) >= 3;
}

function closeClientTowns(a, b, towns) {
  const length = Math.min(a.length, b.length);
  const edit = clientLetterEdit(a, b);
  if (edit === 'repeat') return length >= 4;
  if (!edit || length < 6) return false;
  if (edit === 'swap') return true;
  // Para otras erratas, la grafía más habitual debe aparecer también en otros locales.
  const countA = towns.get(a).length, countB = towns.get(b).length;
  return Math.min(countA, countB) === 1 && Math.max(countA, countB) >= 3;
}

function collectClientVariants(data) {
  const variants = new Map();
  const overrides = new Map((data.clientOverrides || []).map(override => [override.id, override]));
  for (const [kind, records] of [['collections', data.collections], ['alerts', data.alerts]]) {
    for (const row of records) {
      const originalLabel = (row.client || '').trim(), originalTown = (row.town || '').trim();
      const source = clientSignature(originalLabel, originalTown);
      const override = overrides.get(source);
      const label = override?.label ?? originalLabel, town = override?.town ?? originalTown;
      const nameKey = clientNameKey(label), townKey = clientNameKey(town);
      if (!nameKey) continue;
      const archived = Boolean(override?.archived);
      const signature = clientSignature(label, town);
      const key = archived ? 'archived:' + signature : signature;
      if (!variants.has(key)) variants.set(key, {
        key, nameKey, townKey, label, town, date: '', archived, manual: false,
        sources: new Map(), collections: [], alerts: [],
      });
      const variant = variants.get(key);
      variant[kind].push(row);
      variant.sources.set(source, { label: originalLabel, town: originalTown });
      if ((override?.manual && !variant.manual) || (Boolean(override?.manual) === variant.manual && row.date > variant.date)) {
        Object.assign(variant, { label, town });
      }
      variant.date = row.date > variant.date ? row.date : variant.date;
      variant.manual ||= Boolean(override?.manual);
    }
  }
  return [...variants.values()];
}

function combineClientVariants(variants, buckets) {
  const links = new Map(variants.map(variant => [variant, new Set()]));
  for (const [groups, isMatch] of buckets) {
    for (const candidates of groups.values()) {
      for (let i = 0; i < candidates.length; i++) {
        const a = candidates[i];
        for (let j = i + 1; j < candidates.length; j++) {
          const b = candidates[j];
          if (a.archived || b.archived || a.manual || b.manual || !isMatch(a, b)) continue;
          links.get(a).add(b);
          links.get(b).add(a);
        }
      }
    }
  }

  const seen = new Set(), groups = [];
  for (const variant of variants) {
    if (seen.has(variant)) continue;
    const component = [variant];
    seen.add(variant);
    for (const member of component) {
      for (const neighbor of links.get(member)) {
        if (seen.has(neighbor)) continue;
        seen.add(neighbor);
        component.push(neighbor);
      }
    }
    // Una cadena de erratas puede unir dos nombres distintos. Solo agrupar coincidencias directas.
    if (component.every(member => links.get(member).size === component.length - 1)) groups.push(component);
    else groups.push(...component.map(member => [member]));
  }
  return groups;
}

function buildClientDirectory(data) {
  const variants = collectClientVariants(data);
  const known = variants.filter(variant => variant.townKey);
  const unlocated = variants.filter(variant => !variant.townKey);
  const towns = groupRows(known, variant => variant.townKey);
  const groups = combineClientVariants(known, [
    [towns, (a, b) => closeClientNames(a.nameKey, b.nameKey)],
    [groupRows(known, variant => variant.nameKey), (a, b) => closeClientTowns(a.townKey, b.townKey, towns)],
  ]);
  const knownNames = new Map();
  for (const group of groups) {
    const names = new Set(group.flatMap(variant => [
      variant.nameKey, ...[...variant.sources.values()].map(({ label }) => clientNameKey(label)),
    ]));
    for (const nameKey of names) {
      if (!knownNames.has(nameKey)) knownNames.set(nameKey, []);
      knownNames.get(nameKey).push(group);
    }
  }

  const unresolved = [];
  for (const variant of unlocated) {
    if (variant.archived || variant.manual) {
      unresolved.push(variant);
      continue;
    }
    let matches = knownNames.get(variant.nameKey);
    if (!matches) {
      matches = [...new Set([...knownNames]
        .filter(([name]) => closeClientNames(variant.nameKey, name)).flatMap(([, groupsForName]) => groupsForName))];
    }
    if (matches.length === 1 && !matches[0][0].archived) matches[0].push(variant);
    else unresolved.push(variant);
  }
  groups.push(...combineClientVariants(unresolved, [
    [groupRows(unresolved, variant => variant.townKey), (a, b) => closeClientNames(a.nameKey, b.nameKey)],
  ]));

  return groups.map(group => {
    const ranked = [...group].sort((a, b) => Number(Boolean(b.townKey)) - Number(Boolean(a.townKey))
      || (b.collections.length + b.alerts.length) - (a.collections.length + a.alerts.length)
      || (towns.get(b.townKey)?.length || 0) - (towns.get(a.townKey)?.length || 0)
      || b.date.localeCompare(a.date)
      || placeOrder.compare(a.label, b.label)
      || placeOrder.compare(a.town, b.town));
    const primary = ranked[0];
    const aliases = new Map(group.flatMap(variant => [...variant.sources]));
    aliases.set(clientSignature(primary.label, primary.town), { label: primary.label, town: primary.town });
    return {
      ...primary,
      sourceIds: [...new Set(group.flatMap(variant => [...variant.sources.keys()]))],
      aliases: [...aliases.values()],
      collections: group.flatMap(variant => variant.collections),
      alerts: group.flatMap(variant => variant.alerts),
    };
  }).sort((a, b) => placeOrder.compare(a.label, b.label) || placeOrder.compare(a.town, b.town));
}

function getClientDirectory() {
  if (db !== directoryData || cloudSnapshot !== directorySnapshot) {
    clients = buildClientDirectory(db);
    directoryData = db;
    directorySnapshot = cloudSnapshot;
  }
  return clients;
}

function renderClients() {
  getClientDirectory();
  renderClientResults();
}

function resetClientDirectory() {
  clients = [];
  directoryData = null;
  directorySnapshot = null;
  expandedClient = '';
  showArchivedClients = false;
  editingClientKey = '';
  clientArchiveToggle.setAttribute('aria-pressed', 'false');
  if (clientEditor.open) clientEditor.close();
  clientManageMessage('');
  clientSearch.value = '';
  clientCount.textContent = '';
  clientResults.replaceChildren();
}

function renderClientResults() {
  const query = clientNameKey(clientSearch.value, false);
  const visible = clients.filter(client => client.archived === showArchivedClients);
  const matches = visible.filter(client => client.aliases.some(({ label, town }) =>
    clientNameKey(label + ' ' + (town || client.town), false).includes(query)));
  const historyOpen = clientResults.querySelector('.client-entry[open] .client-history')?.open;
  clientCount.textContent = query ? matches.length + ' de ' + visible.length + ' clientes'
    : visible.length + (visible.length === 1 ? ' cliente' : ' clientes');
  const entries = matches.map(client => {
    const entry = document.createElement('details');
    entry.className = 'client-entry';
    entry.open = client.key === expandedClient;
    entry.innerHTML = `<summary><span><strong>${esc(client.label)}</strong><small>${esc(client.town || 'Sin población')}</small></span></summary>`;
    if (entry.open) {
      entry.insertAdjacentHTML('beforeend', clientDetailHTML(client));
      const history = entry.querySelector('.client-history');
      if (history && historyOpen) history.open = true;
    }
    entry.addEventListener('click', event => {
      const action = event.target.closest('button[data-client-action]')?.dataset.clientAction;
      if (action === 'edit') openClientEditor(client);
      if (action === 'archive') archiveClient(client);
      if (action === 'restore') restoreClient(client);
    });
    entry.addEventListener('toggle', () => {
      if (!entry.isConnected) return;
      if (entry.open) {
        expandedClient = client.key;
        for (const other of clientResults.children) {
          if (other !== entry && other.open) other.open = false;
        }
        if (!entry.querySelector('.client-content')) entry.insertAdjacentHTML('beforeend', clientDetailHTML(client));
      } else {
        if (expandedClient === client.key) expandedClient = '';
        entry.querySelector('.client-content')?.remove();
      }
    });
    return entry;
  });
  clientResults.replaceChildren(...entries);
  if (!matches.length) {
    const message = query ? 'No hay clientes que coincidan.'
      : showArchivedClients ? 'No hay clientes eliminados.' : 'Los clientes aparecerán al guardar recogidas o avisos.';
    clientResults.innerHTML = `<p class="muted">${message}</p>`;
  }
}

function clientDetailHTML(client) {
  const rows = [...client.collections].sort((a, b) => b.date.localeCompare(a.date));
  const finished = rows.filter(row => (row.status || 'finalizado') === 'finalizado');
  const collected = totals(finished);
  const paid = finished.filter(row => !row.acc && (Number(row.cash || 0) + Number(row.products || 0) + Number(row.vouchers || 0) * 5) > 0);
  const payments = totals(paid);
  const paidAmount = payments.cash + payments.products + payments.vouchers * 5;
  const last = finished[0]?.date;
  const pendingAlerts = client.alerts.filter(alert => !alert.done).length;
  const stats = [
    ['Recogidas finalizadas', finished.length],
    ['Última recogida', last ? clientDate.format(new Date(last + 'T12:00:00')) : '—'],
    ['Kilos medios por recogida', finished.length ? num(collected.kg / finished.length) + ' kg' : '—'],
    ['Kilos totales', num(collected.kg) + ' kg'],
    ['Pago medio registrado', paid.length ? money(paidAmount / paid.length) : '—'],
    ['Pagos registrados', money(paidAmount)],
  ];
  return `<div class="client-content">
    <div class="client-actions no-print">
      ${client.archived ? '<button type="button" class="secondary" data-client-action="restore">Restaurar</button>'
        : '<button type="button" class="secondary" data-client-action="edit">Editar</button><button type="button" class="danger" data-client-action="archive">Eliminar</button>'}
    </div>
    <dl class="stats">${stats.map(([label, value]) => `<div class="stat"><dt>${label}</dt><dd><strong>${esc(value)}</strong></dd></div>`).join('')}</dl>
    ${paid.length ? `<p class="hint">Media de ${paid.length} ${paid.length === 1 ? 'recogida con pago' : 'recogidas con pago'} · Efectivo ${money(payments.cash)} · Productos ${money(payments.products)} · Vales ${money(payments.vouchers * 5)}</p>` : '<p class="hint">Aún no hay pagos registrados.</p>'}
    ${pendingAlerts ? `<p class="hint">${pendingAlerts} ${pendingAlerts === 1 ? 'aviso pendiente' : 'avisos pendientes'}</p>` : ''}
    ${rows.length ? `<details class="client-history"><summary>Historial de recogidas (${rows.length})</summary>${rows.map(row => `<div class="row">${collectionSummaryHTML(row)}</div>`).join('')}</details>` : '<p class="hint">Aún no hay recogidas.</p>'}
  </div>`;
}

function clientManageMessage(message) {
  const status = $('clientManageStatus');
  status.textContent = message;
  status.classList.toggle('hidden', !message);
}

function openClientEditor(client) {
  editingClientKey = client.key;
  $('clientEditName').value = client.label;
  $('clientEditTown').value = client.town;
  $('clientEditStatus').textContent = '';
  clientManageMessage('');
  clientEditor.showModal();
  $('clientEditName').focus();
}

function saveClientOverrides(sourceClients, label, town, archived, manual) {
  const overrides = new Map((db.clientOverrides || []).map(override => [override.id, override]));
  for (const client of sourceClients) {
    for (const id of client.sourceIds) overrides.set(id, { id, label, town, archived, manual });
  }
  db.clientOverrides = [...overrides.values()];
  return persist();
}

function saveClientEdit(event) {
  event.preventDefault();
  const current = getClientDirectory();
  const client = current.find(item => item.key === editingClientKey && !item.archived);
  if (!client) {
    $('clientEditStatus').textContent = 'La ficha ha cambiado. Cierra el editor y vuelve a abrirla.';
    return;
  }
  const label = val('clientEditName').trim(), town = val('clientEditTown').trim();
  if (!clientNameKey(label)) {
    $('clientEditStatus').textContent = 'Escribe el nombre del local.';
    $('clientEditName').focus();
    return;
  }
  if (label === client.label && town === client.town) {
    clientEditor.close();
    return;
  }
  const targetKey = clientSignature(label, town);
  const target = current.find(item => item !== client && !item.archived && item.key === targetKey);
  if (target && !confirm(`Ya existe «${target.label}» ${target.town ? 'en ' + target.town : 'sin población'}. ¿Unir las dos fichas y sus historiales?`)) return;
  expandedClient = targetKey;
  if (!saveClientOverrides(target ? [client, target] : [client], label, town, false, true)) {
    expandedClient = client.key;
    return;
  }
  if (!clientResults.querySelector('details[open]')) {
    clientSearch.value = '';
    renderClientResults();
  }
  clientEditor.close();
  clientManageMessage(target ? 'Fichas unidas.' : 'Cliente actualizado.');
  clientResults.querySelector('details[open] > summary')?.focus();
}

function archiveClient(client) {
  const name = client.town ? `«${client.label}» (${client.town})` : `«${client.label}»`;
  if (!confirm(`¿Eliminar ${name} de Clientes? Su historial seguirá disponible en Eliminados y podrás restaurarlo.`)) return;
  if (saveClientOverrides([client], client.label, client.town, true, client.manual)) {
    expandedClient = '';
    clientManageMessage('Cliente eliminado. Puedes recuperarlo en Eliminados.');
  }
}

function restoreClient(client) {
  if (saveClientOverrides([client], client.label, client.town, false, client.manual)) {
    expandedClient = '';
    clientManageMessage('Cliente restaurado en el directorio.');
  }
}

clientSearch.addEventListener('input', renderClientResults);
clientArchiveToggle.addEventListener('click', () => {
  showArchivedClients = !showArchivedClients;
  expandedClient = '';
  clientArchiveToggle.setAttribute('aria-pressed', String(showArchivedClients));
  renderClientResults();
});
$('clientEditForm').addEventListener('submit', saveClientEdit);
$('clientEditCancel').addEventListener('click', () => clientEditor.close());
clientEditor.addEventListener('close', () => { if (!clientEditor.open) editingClientKey = ''; });
