const clientSearch = $('clientSearch');
const clientResults = $('clientResults');
const clientCount = $('clientCount');
const clientDate = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium' });
let clients = [], expandedClient = '';

function clientLookupKey(label, town) {
  // La ñ distingue nombres aunque la búsqueda acepte letras sin tildes.
  return JSON.stringify([placeKey(label, true), placeKey(town, true)]);
}

function renderClients() {
  const groups = new Map();
  for (const [kind, records] of [['collections', db.collections], ['alerts', db.alerts]]) {
    for (const row of records) {
      const label = (row.client || '').trim(), town = (row.town || '').trim();
      if (!label) continue;
      const key = clientLookupKey(label, town);
      if (!groups.has(key)) groups.set(key, { key, label, town, date: '', collections: [], alerts: [] });
      const client = groups.get(key);
      client[kind].push(row);
      if (row.date > client.date) Object.assign(client, { label, town, date: row.date });
    }
  }
  clients = [...groups.values()].sort((a, b) => placeOrder.compare(a.label, b.label) || placeOrder.compare(a.town, b.town));
  renderClientResults();
}

function resetClientDirectory() {
  clients = [];
  expandedClient = '';
  clientSearch.value = '';
  clientCount.textContent = '';
  clientResults.replaceChildren();
}

function renderClientResults() {
  const query = placeKey(clientSearch.value);
  const matches = clients.filter(client => placeKey(client.label + ' ' + client.town).includes(query));
  const historyOpen = clientResults.querySelector('.client-entry[open] .client-history')?.open;
  clientCount.textContent = query ? matches.length + ' de ' + clients.length + ' clientes'
    : clients.length + (clients.length === 1 ? ' cliente' : ' clientes');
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
  if (!matches.length) clientResults.innerHTML = query ? '<p class="muted">No hay clientes que coincidan.</p>' : '<p class="muted">Los clientes aparecerán al guardar recogidas o avisos.</p>';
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
    <dl class="stats">${stats.map(([label, value]) => `<div class="stat"><dt>${label}</dt><dd><strong>${esc(value)}</strong></dd></div>`).join('')}</dl>
    ${paid.length ? `<p class="hint">Media de ${paid.length} ${paid.length === 1 ? 'recogida con pago' : 'recogidas con pago'} · Efectivo ${money(payments.cash)} · Productos ${money(payments.products)} · Vales ${money(payments.vouchers * 5)}</p>` : '<p class="hint">Aún no hay pagos registrados.</p>'}
    ${pendingAlerts ? `<p class="hint">${pendingAlerts} ${pendingAlerts === 1 ? 'aviso pendiente' : 'avisos pendientes'}</p>` : ''}
    ${rows.length ? `<details class="client-history"><summary>Historial de recogidas (${rows.length})</summary>${rows.map(row => `<div class="row">${collectionSummaryHTML(row)}</div>`).join('')}</details>` : '<p class="hint">Aún no hay recogidas.</p>'}
  </div>`;
}

clientSearch.addEventListener('input', renderClientResults);
