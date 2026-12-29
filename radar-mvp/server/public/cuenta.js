'use strict';

const token = localStorage.getItem('radar_token');
const authHeaders = (json = false) => ({
  ...(json ? { 'Content-Type': 'application/json' } : {}),
  ...(token ? { Authorization: `Bearer ${token}` } : {}),
});
let account = null;

function esc(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[character]));
}

function formatDate(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('es-CO', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function alertOperationalCopy(alert) {
  if (alert.lastDeliveryStatus === 'sent') return `Último envío: ${formatDate(alert.lastSentAt)}`;
  if (alert.lastDeliveryStatus === 'no_matches') return `Revisada sin nuevas coincidencias: ${formatDate(alert.lastCheckedAt)}`;
  if (alert.lastDeliveryStatus === 'failed') {
    return `Entrega pendiente · próximo reintento: ${formatDate(alert.nextRetryAt) || 'por programar'}`;
  }
  return 'Aún no se ha procesado';
}

/**
 * Pinta la lista de ciudades sin perder la que ya estuviera elegida.
 *
 * `ciudades` llega después que la cuenta. Mientras tanto se ofrecen las que la
 * persona ya tiene en sus preferencias o en sus alertas.
 */
function pintarCiudades(ciudades) {
  const lista = document.getElementById('alert-city');
  const clave = RadarNombres.clave(lista.value || account.preferences?.city);
  const propias = [account.preferences?.city, ...account.alerts.map((alert) => alert.city)];
  const opciones = RadarNombres.opciones(ciudades ?? [], propias);
  lista.innerHTML = `<option value="">${ciudades ? 'Elige una ciudad' : 'Cargando ciudades…'}</option>`
    + opciones.map(({ valor, nombre }) => `<option value="${esc(valor)}">${esc(nombre)}</option>`).join('');
  lista.value = opciones.find(({ valor }) => RadarNombres.clave(valor) === clave)?.valor ?? '';
}

function avisar(tipo, texto, donde = 'alert-message') {
  const message = document.getElementById(donde);
  message.className = `message ${tipo}`;
  message.textContent = texto;
  message.hidden = !texto;
}

/** Las ciudades donde hoy hay algo publicado, en cualquiera de las tres secciones. */
async function cargarCiudades() {
  try {
    const response = await RadarSesion.fetch('/api/facets?source=todas');
    const { cities } = await response.json();
    if (!response.ok || !cities?.length) throw new Error('sin ciudades');
    pintarCiudades(cities);
  } catch {
    pintarCiudades([]);
    avisar('error', 'No pudimos cargar la lista de ciudades. Recarga la página para verlas todas.');
  }
}

function renderAlerts() {
  const root = document.getElementById('alerts-list');
  if (!account.alerts.length) {
    root.innerHTML = '<div class="empty-state">Aún no tienes alertas activas.</div>';
    return;
  }
  const enEspera = (alert) => account.alertasSinCubrir?.includes(alert.id);
  const estado = (alert) => (enEspera(alert) ? 'En espera' : alert.active ? 'Activa' : 'Pausada');
  root.innerHTML = account.alerts.map((alert) => `<article class="alert-item">
    <div><strong>${esc(RadarNombres.tipos(alert.type))} en ${esc(RadarNombres.ciudad(alert.city))}</strong>
      <span>${alert.budget ? `Hasta $${Number(alert.budget).toLocaleString('es-CO')} millones · ` : ''}Resumen semanal · ${estado(alert)}</span>
      <small class="operational-copy">${esc(enEspera(alert) ? 'Tu plan no la cubre: no te llegará hasta que vuelvas a Radar Pro o elimines otra.' : alertOperationalCopy(alert))}</small>
    </div>
    <button class="danger-link" type="button" data-delete-alert="${encodeURIComponent(alert.id)}">Eliminar</button>
  </article>`).join('');
}

function renderDeliveryHistory() {
  const root = document.getElementById('delivery-history');
  const deliveries = account.deliveryHistory || [];
  if (!deliveries.length) {
    root.innerHTML = '<div class="empty-state">El historial aparecerá después del primer ciclo de revisión.</div>';
    return;
  }
  root.innerHTML = deliveries.slice(0, 8).map((delivery) => {
    const labels = {
      sent: ['Enviado', 'history-ok'],
      no_matches: ['Sin coincidencias', 'history-neutral'],
      failed: ['Reintento pendiente', 'history-error'],
    };
    const [label, className] = labels[delivery.status] || ['Procesado', 'history-neutral'];
    return `<article class="history-item">
      <div><strong>${esc(label)}</strong><span>${esc(formatDate(delivery.attemptedAt))}</span></div>
      <div class="history-result ${className}">${Number(delivery.matchCount || 0).toLocaleString('es-CO')} coincidencias</div>
    </article>`;
  }).join('');
}

function renderSubscriptionHistory() {
  const root = document.getElementById('subscription-history');
  const history = account.subscriptionHistory || [];
  if (!history.length) {
    root.innerHTML = '';
    return;
  }
  const labels = {
    none: 'Sin suscripción',
    trialing: 'Prueba iniciada',
    active: 'Suscripción activa',
    past_due: 'Pago pendiente',
    canceled: 'Suscripción cancelada',
  };
  const latest = history[0];
  root.innerHTML = `<small>Último cambio</small><strong>${esc(labels[latest.toStatus] || latest.toStatus)}</strong>
    <span>${esc(formatDate(latest.at))}${latest.note ? ` · ${esc(latest.note)}` : ''}</span>`;
}

/** Lo que se pagó, con dinero real o de prueba. */
const PAGADO = ['wompi', 'wompi_sandbox'];

/** El nombre del plan y hasta cuándo dura. La fecha solo llega si el plan se acaba ese día. */
function comoSeLlamaElPlan(cuenta) {
  if (cuenta.plan !== 'pro') return { titulo: 'Explorador', vigencia: '' };
  const { subscriptionSource: origen, subscriptionValidUntil: hasta } = cuenta;
  if (origen === 'demo' && !hasta) return { titulo: 'Radar Pro, gratis por ahora', vigencia: '' };
  const comoSeRenueva = PAGADO.includes(origen) ? ' · renovación manual' : '';
  return { titulo: 'Radar Pro', vigencia: hasta ? `Activo hasta el ${formatDate(hasta)}${comoSeRenueva}` : '' };
}

function renderAccount() {
  const statusLabels = {
    none: 'Sin suscripción',
    interested: 'Solicitud recibida',
    trialing: 'En prueba',
    active: 'Activa',
    past_due: 'Pago pendiente',
    canceled: 'Cancelada',
  };
  document.getElementById('account-name').textContent = account.name || 'Mi cuenta';
  document.getElementById('account-email').textContent = account.email;
  document.getElementById('account-plan').textContent = account.plan === 'pro' ? 'Radar Pro' : 'Explorador';
  const plan = comoSeLlamaElPlan(account);
  document.getElementById('plan-title').textContent = plan.titulo;
  // Con fecha se acabó solo; sin ella lo pausó una persona del equipo.
  const seAcabo = account.subscriptionStatus === 'past_due' && Boolean(account.subscriptionValidUntil);
  const loPago = PAGADO.includes(account.subscriptionSource);
  document.getElementById('plan-link').textContent = (seAcabo && loPago) || account.puedeRenovar ? 'Renovar Radar Pro' : 'Ver planes';
  const status = document.getElementById('subscription-status');
  status.textContent = seAcabo ? 'Terminada' : statusLabels[account.subscriptionStatus] || 'Sin suscripción';
  status.className = `status-chip status-${account.subscriptionStatus || 'none'}`;
  document.getElementById('plan-copy').textContent = seAcabo
    ? `${loPago ? 'Se acabaron los 30 días que pagaste.' : 'Se acabó el tiempo de tu Radar Pro.'} Tus guardados siguen aquí.`
    : account.subscriptionStatus === 'past_due'
    ? 'El acceso Pro está pausado hasta regularizar el pago con el equipo comercial.'
    : account.subscriptionStatus === 'canceled'
      ? 'La suscripción está cancelada y la cuenta conserva el acceso Explorador.'
      : account.plan === 'pro'
    ? 'Tienes acceso a fichas completas y hasta cinco alertas.'
    : 'Puedes explorar el mercado y mantener una alerta semanal.';
  const validity = document.getElementById('plan-validity');
  validity.hidden = !plan.vigencia;
  validity.textContent = plan.vigencia;
  document.getElementById('admin-link-card').hidden = account.role !== 'admin';
  const preferences = account.preferences;
  pintarCiudades(null);
  if (preferences) {
    document.getElementById('alert-budget').value = preferences.budget || '';
    document.getElementById('alert-type').value = preferences.type || '';
  }
  renderAlerts();
  renderDeliveryHistory();
  renderSubscriptionHistory();
}

async function downloadAccountExport(path, filename) {
  avisar('', 'Preparando la descarga…', 'export-message');
  try {
    const result = await RadarSesion.fetch(path, { headers: authHeaders(), plazo: 90_000 });
    if (!result.ok) throw new Error(`HTTP ${result.status}`);
    const url = URL.createObjectURL(await result.blob());
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(url);
    avisar('', '', 'export-message');
  } catch {
    avisar('error', 'No se pudo preparar la descarga. Inténtalo otra vez.', 'export-message');
  }
}

/** Cómo van los correos. Si no se puede saber, la cuenta se enseña igual y de eso no se dice nada. */
async function leerConfiguracion() {
  try {
    const response = await RadarSesion.fetch('/api/config');
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

/** De lo guardado vale lo más nuevo que se sepa: dos respuestas se pueden cruzar. */
function ponerCuenta(nueva) {
  account = { ...nueva, ...RadarSesion.recordarCuenta(nueva) };
}

async function init() {
  if (!token) {
    document.getElementById('signed-out').hidden = false;
    document.getElementById('logout').hidden = true;
    return;
  }
  const [response, config] = await Promise.all([
    RadarSesion.fetch('/api/account', { headers: authHeaders() }),
    leerConfiguracion(),
  ]);
  if (response.status === 401) {
    document.getElementById('signed-out').hidden = false;
    return;
  }
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  ponerCuenta(data.account);
  const deliveryNote = document.getElementById('delivery-note');
  deliveryNote.hidden = !config;
  // Tres estados reales, no dos: el proveedor de correo puede estar listo y el
  // despachador semanal seguir apagado. Prometer envíos que no salen es la forma
  // más rápida de perder la confianza en el Radar.
  if (!config?.alertEmailDeliveryReady) {
    deliveryNote.textContent = 'La alerta se guardará, pero el envío por correo seguirá pendiente hasta configurar el proveedor y el ciclo programado.';
  } else if (config.alertDispatchEnabled) {
    deliveryNote.textContent = 'El canal de correo está configurado. Las alertas se procesan en el ciclo semanal.';
  } else {
    deliveryNote.textContent = 'El canal de correo está configurado y tu alerta queda guardada. El envío automático está en pausa hasta que se apruebe la activación.';
  }
  document.getElementById('account-content').hidden = false;
  const exportLink = document.getElementById('export-link');
  exportLink.addEventListener('click', async (event) => {
    event.preventDefault();
    // Hoja imprimible en vez del volcado JSON: el usuario la guarda como PDF
    // desde el propio navegador. Decisión de la reunión del 28-jul.
    await downloadAccountExport('/api/account/resumen', `radar-cuenta-${account.id.slice(0, 8)}.html`);
  });
  document.getElementById('export-csv-link').addEventListener('click', async (event) => {
    event.preventDefault();
    await downloadAccountExport('/api/account/export.csv', `radar-seguimiento-${account.id.slice(0, 8)}.csv`);
  });
  renderAccount();
  await cargarCiudades();
}

document.getElementById('alert-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = event.submitter;
  button.disabled = true;
  const payload = {
    city: document.getElementById('alert-city').value,
    budget: document.getElementById('alert-budget').value,
    type: document.getElementById('alert-type').value,
    frequency: 'weekly',
    active: true,
  };
  try {
    const response = await RadarSesion.fetch('/api/account/alerts', {
      method: 'POST',
      headers: authHeaders(true),
      body: JSON.stringify(payload),
    });
    const data = await response.json();
    if (!response.ok || !data.ok) {
      avisar('error', data.error || 'No se pudo crear la alerta.');
      return;
    }
    ponerCuenta(data.account);
    avisar('ok', 'Alerta guardada en tu cuenta.');
    renderAlerts();
  } catch {
    avisar('error', 'No pudimos confirmar si la alerta se guardó. Recarga la página para ver cómo quedó.');
  } finally {
    button.disabled = false;
  }
});

document.getElementById('alerts-list').addEventListener('click', async (event) => {
  const button = event.target.closest('[data-delete-alert]');
  if (!button) return;
  button.disabled = true;
  try {
    const response = await RadarSesion.fetch(`/api/account/alerts/${button.dataset.deleteAlert}`, {
      method: 'DELETE',
      plazo: 90_000, // Borrar dos veces la misma no hace daño.
      headers: authHeaders(),
    });
    const data = await response.json();
    if (!response.ok || !data.ok) {
      avisar('error', data.error || 'No se pudo eliminar la alerta.');
      return;
    }
    ponerCuenta(data.account);
    avisar('ok', 'Alerta eliminada.');
    renderAlerts();
  } catch {
    avisar('error', 'No pudimos confirmar si la alerta se eliminó. Recarga la página para ver cómo quedó.');
  } finally {
    button.disabled = false;
  }
});

document.getElementById('logout').addEventListener('click', () => {
  RadarSesion.salir();
  location.href = '/';
});

document.getElementById('retry').addEventListener('click', () => location.reload());

// Un fallo del servicio o de la red no quiere decir que haya que volver a entrar.
init().catch(() => {
  document.getElementById('load-failed').hidden = false;
});
