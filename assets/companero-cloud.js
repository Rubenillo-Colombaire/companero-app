const CLOUD_URL = 'https://hrmyzsxzpqyiltrvtdjy.supabase.co';
const CLOUD_KEY = 'sb_publishable_rSbAACmvcemTGtAqGSVMUQ_EMSpIwFe';
const AUTH_STORAGE_KEY = 'companero_nube_sesion';
const cloudExtrasPrefix = '[COMPANERO_META_V28]';
const cloudTables = {
  collections: { table: 'recogidas', key: 'id' },
  alerts: { table: 'avisos', key: 'id' },
  closures: { table: 'cierres', key: 'date', column: 'fecha' },
};
const cloudState = message => { $('cloudState').textContent = message; };
const cloneCloud = value => JSON.parse(JSON.stringify(value));
let auth;
let cloudUser = '';
let cloudReady = false;
let cloudSnapshot = null;
let cloudRun = null;
let cloudRequested = false;
let cloudLoadRequested = false;
let lastCloudResume = 0;
let authBusy = false;
let cloudTokenRefresh = null;

function togglePassword(show = $('cloudPassword').type === 'password') {
  const password = $('cloudPassword'), button = $('showPassword');
  password.type = show ? 'text' : 'password';
  button.textContent = show ? 'Ocultar' : 'Mostrar';
  button.setAttribute('aria-pressed', String(show));
}

const timedFetch = async (url, options = {}) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try { return await fetch(url, { ...options, signal: options.signal || controller.signal }); }
  finally { clearTimeout(timer); }
};

function cloudFailure(error) {
  console.warn('Compañero · solicitud a la nube:', error.status || error.name || 'Error');
  return error.status === 401 || error.status === 403
    ? 'No se pudo validar la sesión.'
    : 'No se pudo conectar o completar la operación.';
}

function setCloudAccount(user = '') {
  if (cloudUser === user) return;
  const previous = cloudUser;
  cloudUser = user;
  cloudReady = false;
  cloudSnapshot = null;
  if (previous) {
    finishDictation();
    db = emptyDatabase();
    clearForm();
    resetAlertForm();
    resetClientDirectory();
    $('cloudPassword').value = '';
    togglePassword(false);
    for (const id of ['expenseName', 'expenseAmount', 'closeMessage']) {
      if (id === 'closeMessage') $(id).textContent = '';
      else $(id).value = '';
    }
    $('closeDate').value = iso();
    loadSettings();
    loadClosure();
    tab('inicio');
  }
  $('cloudLogin').classList.remove('hidden');
  $('appWrap').classList.add('hidden');
  $('retryCloudLogin').classList.toggle('hidden', !user);
  $('cloudLoginStatus').textContent = user ? 'Cargando tus datos…' : 'Identifícate para acceder.';
}

function enableCloudApp(owner, data) {
  if (owner !== cloudUser) return;
  db = data;
  cloudSnapshot = cloneCloud(data);
  if (!cloudReady) {
    cloudReady = true;
    loadSettings();
    loadClosure();
    $('cloudLogin').classList.add('hidden');
    $('appWrap').classList.remove('hidden');
    receiveShortcutAlert();
    receiveShortcutCollection();
  }
  render();
}

async function startCloud() {
  if (!window.CompaneroAuth) {
    $('cloudLoginStatus').textContent = 'No se ha podido cargar el inicio de sesión. Recarga la página.';
    $('cloudLoginButton').disabled = true;
    return;
  }
  auth = new CompaneroAuth.GoTrueClient({
    url: CLOUD_URL + '/auth/v1',
    headers: { apikey: CLOUD_KEY, Authorization: 'Bearer ' + CLOUD_KEY },
    storageKey: AUTH_STORAGE_KEY,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
    fetch: timedFetch,
    ...(navigator.locks ? { lock: CompaneroAuth.navigatorLock } : {}),
  });
  auth.onAuthStateChange((event, session) => {
    // Dejar que el cliente libere el bloqueo de autenticación antes de sincronizar.
    if (event === 'SIGNED_OUT' || (session?.user?.id && session.user.id !== cloudUser)) {
      setTimeout(async () => {
        if (authBusy) return;
        try {
          const { data, error } = await auth.getSession();
          if (error) throw error;
          const owner = data.session?.user?.id;
          setCloudAccount(owner);
          if (owner && !cloudReady) await cloudRefresh();
        } catch (error) {
          $('cloudLoginStatus').textContent = cloudFailure(error) + ' Pulsa «Reintentar conexión».';
        }
      }, 0);
    }
  });
  await restoreCloudSession();
}

async function restoreCloudSession() {
  if (authBusy || !auth) return;
  authBusy = true;
  $('retryCloudLogin').classList.add('hidden');
  try {
    const { data, error } = await auth.getSession();
    if (error) throw error;
    setCloudAccount(data.session?.user?.id);
    if (cloudUser) await cloudRefresh();
    else $('cloudLoginStatus').textContent = 'Identifícate para acceder.';
  } catch (error) {
    $('cloudLoginStatus').textContent = cloudFailure(error) + ' Pulsa «Reintentar conexión».';
    $('retryCloudLogin').classList.remove('hidden');
  } finally { authBusy = false; }
}

async function cloudLogin(event) {
  event.preventDefault();
  if (authBusy || !auth) return;
  authBusy = true;
  const button = $('cloudLoginButton');
  button.disabled = true;
  $('cloudLoginStatus').textContent = 'Iniciando sesión…';
  try {
    const { data, error } = await auth.signInWithPassword({
      email: val('cloudEmail').trim(), password: val('cloudPassword'),
    });
    if (error) throw error;
    $('cloudPassword').value = '';
    togglePassword(false);
    setCloudAccount(data.user.id);
    await cloudRefresh();
  } catch (error) {
    $('cloudLoginStatus').textContent = error.code === 'invalid_credentials'
      ? 'El correo o la contraseña no coinciden.'
      : 'No se ha podido iniciar sesión. Revisa la conexión e inténtalo de nuevo.';
  } finally {
    button.disabled = false;
    authBusy = false;
  }
}

async function cloudLogout() {
  if (authBusy || !cloudUser) return;
  authBusy = true;
  $('cloudLogoutButton').disabled = true;
  try {
    await cloudRun;
    if (pendingChanges(cloudUser).length && !confirm('Hay cambios pendientes de sincronizar. Se conservarán en este dispositivo. ¿Cerrar sesión?')) return;
    const { error } = await auth.signOut({ scope: 'local' });
    if (error) throw error;
    setCloudAccount();
    $('cloudLoginStatus').textContent = 'Sesión cerrada.';
  } catch (error) {
    cloudState(cloudFailure(error) + ' Vuelve a pulsar «Salir».');
  } finally {
    $('cloudLogoutButton').disabled = false;
    authBusy = false;
  }
}

async function cloudRequest(owner, path, options = {}) {
  const request = async ({ data, error }) => {
    if (error) throw error;
    if (owner !== cloudUser || data.session?.user?.id !== owner) {
      throw Object.assign(new Error('Sesión no disponible'), { status: 401 });
    }
    return timedFetch(CLOUD_URL + '/rest/v1/' + path, {
      ...options,
      headers: {
        apikey: CLOUD_KEY, Authorization: 'Bearer ' + data.session.access_token,
        'Content-Type': 'application/json', ...options.headers,
      },
    });
  };
  const initialSession = await auth.getSession();
  let response = await request(initialSession);
  if (response.status === 401) {
    const currentSession = await auth.getSession();
    if (currentSession.data.session?.access_token !== initialSession.data.session?.access_token) {
      response = await request(currentSession);
    } else {
      cloudTokenRefresh ||= auth.refreshSession().finally(() => { cloudTokenRefresh = null; });
      response = await request(await cloudTokenRefresh);
    }
  }
  if (!response.ok) throw Object.assign(new Error('Error de sincronización'), { status: response.status });
  const result = await response.text();
  return result ? JSON.parse(result) : null;
}

function packNotes(notes, extras) {
  return cloudExtrasPrefix + JSON.stringify({ notes: notes || '', ...extras });
}

function unpackNotes(value) {
  if ((value || '').startsWith(cloudExtrasPrefix)) {
    try { return JSON.parse(value.slice(cloudExtrasPrefix.length)); } catch {}
  }
  return { notes: value || '' };
}

function collectionToRow(x, owner) {
  return {
    id: x.id, usuario_id: owner, fecha: x.date, establecimiento: x.client, localidad: x.town || '',
    kilos: Number(x.kg || 0), efectivo: Number(x.cash || 0), productos: Number(x.products || 0),
    vales: Number(x.vouchers || 0), filtros_malla: Number(x.mesh || 0), filtros_inox: Number(x.inox || 0),
    observaciones: packNotes(x.notes, { filters: x.filters, status: x.status, acc: x.acc }),
  };
}

function collectionFromRow(row) {
  const extras = unpackNotes(row.observaciones);
  const mesh = Number(row.filtros_malla || 0), inox = Number(row.filtros_inox || 0);
  return {
    id: row.id, date: row.fecha, client: row.establecimiento, town: row.localidad || '',
    kg: Number(row.kilos || 0), cash: Number(row.efectivo || 0), products: Number(row.productos || 0),
    vouchers: Number(row.vales || 0), mesh, inox, filters: Number(extras.filters ?? (mesh + inox)),
    status: extras.status || 'finalizado', acc: !!extras.acc, notes: extras.notes || '',
  };
}

function alertToRow(alert, owner) {
  return {
    id: alert.id, usuario_id: owner, fecha_recepcion: alert.date, fecha_prevista: alert.plannedDate || null,
    establecimiento: alert.client, localidad: alert.town || '', observaciones: alert.notes || '', realizado: !!alert.done,
  };
}

function alertFromRow(row) {
  return {
    id: row.id, date: row.fecha_recepcion, plannedDate: row.fecha_prevista || '', client: row.establecimiento,
    town: row.localidad || '', notes: row.observaciones || '', done: !!row.realizado,
  };
}

const scopedQuery = owner => 'usuario_id=eq.' + encodeURIComponent(owner);
const outboxPrefix = owner => 'companero_nube_pendiente:' + owner + ':';
const cacheKey = owner => 'companero_nube_cache:' + owner;

function pendingChanges(owner) {
  const prefix = outboxPrefix(owner);
  return Object.keys(localStorage).filter(key => key.startsWith(prefix)).sort()
    .map(key => {
      const value = localStorage.getItem(key);
      return value ? { key, changes: JSON.parse(value) } : null;
    }).filter(Boolean);
}

const cloudLists = { collections: 'id', alerts: 'id', closures: 'date', expenses: 'id', clientOverrides: 'id' };

function listChanges(before = [], after = [], key) {
  const prior = new Map(before.map(value => [value[key], value]));
  const next = new Map(after.map(value => [value[key], value]));
  const upsert = after.filter(value => JSON.stringify(value) !== JSON.stringify(prior.get(value[key])));
  const remove = before.filter(value => !next.has(value[key])).map(value => value[key]);
  return upsert.length || remove.length ? { upsert, remove } : null;
}

function applyListChanges(list = [], changes, key) {
  if (!changes) return list;
  const values = new Map(list.map(value => [value[key], value]));
  for (const id of changes.remove) values.delete(id);
  for (const value of changes.upsert) values.set(value[key], value);
  return [...values.values()];
}

function changeSet(before, after) {
  const result = {};
  for (const [name, key] of Object.entries(cloudLists)) {
    const changes = listChanges(before[name], after[name], key);
    if (changes) result[name] = changes;
  }
  const settings = Object.fromEntries(Object.entries(after.settings).filter(([key, value]) => before.settings[key] !== value));
  if (Object.keys(settings).length) result.settings = settings;
  return result;
}

function persist() {
  if (!cloudReady || !cloudSnapshot) return false;
  const changes = changeSet(cloudSnapshot, db);
  if (!Object.keys(changes).length) return true;
  const key = outboxPrefix(cloudUser) + String(Date.now()).padStart(14, '0') + ':' + changeSequence() + ':' + crypto.randomUUID();
  try {
    // El borrador solo se vacía cuando el cambio está guardado en el dispositivo.
    localStorage.setItem(key, JSON.stringify(changes));
  } catch {
    db = cloneCloud(cloudSnapshot);
    render();
    alert('El dispositivo no ha podido guardar el cambio. Conserva el formulario y vuelve a intentarlo.');
    return false;
  }
  cloudSnapshot = cloneCloud(db);
  render();
  cloudState('Cambios guardados en este dispositivo · sincronizando…');
  requestCloudRun(false);
  return true;
}

let cloudSequence = 0;
function changeSequence() {
  cloudSequence = (cloudSequence + 1) % 1000000;
  return String(cloudSequence).padStart(6, '0');
}

async function cloudRows(owner, table, ordering) {
  const all = [], pageSize = 500;
  while (true) {
    const query = scopedQuery(owner) + '&select=*&order=' + ordering + '&limit=' + pageSize + '&offset=' + all.length;
    const page = await cloudRequest(owner, table + '?' + query);
    all.push(...page);
    if (page.length < pageSize) return all;
  }
}

async function readCloudConfiguration(owner) {
  const rows = await cloudRequest(owner, 'configuracion?' + scopedQuery(owner) + '&select=datos,actualizado_en&limit=1');
  return rows[0];
}

async function readCloud(owner) {
  const [collections, alerts, closures, configurationRow] = await Promise.all([
    cloudRows(owner, 'recogidas', 'id.asc'), cloudRows(owner, 'avisos', 'id.asc'),
    cloudRows(owner, 'cierres', 'fecha.asc'), readCloudConfiguration(owner),
  ]);
  const configuration = configurationRow?.datos || {};
  const server = {
    collections: collections.map(collectionFromRow), alerts: alerts.map(alertFromRow),
    closures: closures.map(x => ({ ...(x.datos || {}), date: x.fecha })),
    settings: { ...emptyDatabase().settings, ...configuration.settings },
    expenses: configuration.expenses || [],
    clientOverrides: configuration.clientOverrides || [],
  };
  try { localStorage.setItem(cacheKey(owner), JSON.stringify(server)); } catch {}
  overlayOutbox(owner, server);
  enableCloudApp(owner, server);
}

function overlayOutbox(owner, data) {
  for (const { changes } of pendingChanges(owner)) {
    for (const [name, key] of Object.entries(cloudLists)) {
      data[name] = applyListChanges(data[name], changes[name], key);
    }
    Object.assign(data.settings, changes.settings);
  }
  return data;
}

function cloudUpsert(owner, table, row, conflict) {
  return cloudRequest(owner, table + '?on_conflict=' + encodeURIComponent(conflict), {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(row),
  });
}

async function updateCloudConfiguration(owner, changes) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const row = await readCloudConfiguration(owner);
    const configuration = row?.datos || {};
    const datos = {
      ...configuration,
      settings: { ...emptyDatabase().settings, ...configuration.settings, ...changes.settings },
      expenses: applyListChanges(configuration.expenses || [], changes.expenses, 'id'),
      clientOverrides: applyListChanges(configuration.clientOverrides || [], changes.clientOverrides, 'id'),
    };
    const version = row?.actualizado_en;
    const nextVersion = new Date(Math.max(Date.now(), (Date.parse(version) || 0) + 1)).toISOString();
    // Releer y aplicar solo los cambios locales si otro dispositivo actualizó la configuración.
    const updated = row
      ? await cloudRequest(owner, 'configuracion?' + scopedQuery(owner) + '&actualizado_en='
          + (version ? 'eq.' + encodeURIComponent(version) : 'is.null') + '&select=actualizado_en', {
          method: 'PATCH', headers: { Prefer: 'return=representation' },
          body: JSON.stringify({ datos, actualizado_en: nextVersion }),
        })
      : await cloudRequest(owner, 'configuracion?on_conflict=usuario_id&select=actualizado_en', {
          method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
          body: JSON.stringify({ usuario_id: owner, datos, actualizado_en: nextVersion }),
        });
    if (updated?.length) return;
  }
  throw new Error('La configuración cambió en otro dispositivo.');
}

async function pushCloudChanges(owner, changes) {
  const rowFor = {
    collections: collectionToRow,
    alerts: alertToRow,
    closures: x => ({ usuario_id: owner, fecha: x.date, datos: x }),
  };
  for (const [name, { table, key, column = key }] of Object.entries(cloudTables)) {
    const batch = changes[name];
    if (!batch) continue;
    const conflict = name === 'closures' ? 'usuario_id,fecha' : 'id';
    for (const value of batch.upsert) await cloudUpsert(owner, table, rowFor[name](value, owner), conflict);
    for (const id of batch.remove) {
      await cloudRequest(owner, table + '?' + scopedQuery(owner) + '&' + column + '=eq.' + encodeURIComponent(id), { method: 'DELETE' });
    }
  }
  if (changes.settings || changes.expenses || changes.clientOverrides) {
    await updateCloudConfiguration(owner, changes);
  }
}

async function flushCloud(owner, reload) {
  if (owner !== cloudUser) return;
  let sent = false;
  try {
    const queued = pendingChanges(owner);
    if (queued.length) cloudState('Sincronizando cambios…');
    for (const entry of queued) {
      await pushCloudChanges(owner, entry.changes);
      // Actualizar la copia antes de quitar el cambio permite reabrir sin cobertura.
      const cached = JSON.parse(localStorage.getItem(cacheKey(owner)) || 'null');
      if (cached) {
        const { changes } = entry;
        for (const [name, key] of Object.entries(cloudLists)) {
          cached[name] = applyListChanges(cached[name], changes[name], key);
        }
        Object.assign(cached.settings, changes.settings);
        try { localStorage.setItem(cacheKey(owner), JSON.stringify(cached)); }
        catch { localStorage.removeItem(cacheKey(owner)); }
      }
      localStorage.removeItem(entry.key);
      sent = true;
    }
    if (reload || !cloudReady) await readCloud(owner);
    if (owner === cloudUser) {
      const pending = pendingChanges(owner).length;
      cloudState(pending ? 'Cambios pendientes de sincronizar' : sent ? 'Cambios sincronizados' : 'Nube conectada');
    }
  } catch (error) {
    if (owner !== cloudUser) return;
    const message = cloudFailure(error);
    if (!cloudReady && error.status !== 401 && error.status !== 403) {
      const cached = JSON.parse(localStorage.getItem(cacheKey(owner)) || 'null');
      if (cached) enableCloudApp(owner, overlayOutbox(owner, cached));
    }
    if (cloudReady) {
      cloudState(message + (pendingChanges(owner).length
        ? ' Los cambios siguen guardados aquí y se volverán a enviar.' : ' Puedes reintentar con «Actualizar».'));
    } else {
      $('cloudLoginStatus').textContent = message;
      $('retryCloudLogin').classList.remove('hidden');
    }
  }
}

function requestCloudRun(reload) {
  if (!cloudUser) return Promise.resolve();
  cloudRequested = true;
  cloudLoadRequested ||= reload;
  if (cloudRun) return cloudRun;
  cloudRun = (async () => {
    while (cloudRequested) {
      const owner = cloudUser, load = cloudLoadRequested;
      cloudRequested = false;
      cloudLoadRequested = false;
      if (!owner) continue;
      const run = () => flushCloud(owner, load);
      if (navigator.locks) await navigator.locks.request('companero-sync:' + owner, run);
      else await run();
    }
  })().catch(error => cloudState(cloudFailure(error))).finally(() => {
    cloudRun = null;
    if (cloudRequested) requestCloudRun(cloudLoadRequested);
  });
  return cloudRun;
}

function cloudRefresh() {
  return requestCloudRun(true);
}

function resumeCloud(force = false) {
  if (document.visibilityState === 'hidden') return;
  updateWorkday();
  if (!force && Date.now() - lastCloudResume < 15000) return;
  lastCloudResume = Date.now();
  if (cloudUser) cloudRefresh();
  else if (auth) restoreCloudSession();
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') finishDictation();
  else resumeCloud();
});
window.addEventListener('pageshow', event => { if (event.persisted) resumeCloud(true); });
window.addEventListener('online', () => resumeCloud(true));
window.addEventListener('offline', () => {
  if (cloudReady) cloudState('Sin conexión · los cambios se guardarán en este dispositivo');
});
setInterval(() => {
  if (document.visibilityState === 'visible' && cloudUser) {
    updateWorkday();
    if (!cloudReady || pendingChanges(cloudUser).length) requestCloudRun(false);
  }
}, 30000);

startCloud();
