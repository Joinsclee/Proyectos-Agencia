'use strict';

const token = localStorage.getItem('radar_token');
const authHeaders = (json = false) => ({
  ...(json ? { 'Content-Type': 'application/json' } : {}),
  ...(token ? { Authorization: `Bearer ${token}` } : {}),
});
const $ = (id) => document.getElementById(id);
let account = null;
/** La alerta que se está cambiando en la frase. Sin ninguna, lo que se guarde es una nueva. */
let enMano = null;
let ciudadesOfrecidas = null;

function esc(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[character]));
}

/** «27 de diciembre». El año solo si no es este. */
function formatDate(value) {
  const date = new Date(value ?? NaN);
  if (Number.isNaN(date.getTime())) return '';
  const otroAno = date.getFullYear() !== new Date().getFullYear();
  return date.toLocaleDateString('es-CO', { day: 'numeric', month: 'long', ...(otroAno ? { year: 'numeric' } : {}) });
}

const millones = (n) => `$${Number(n).toLocaleString('es-CO')} millones`;
const mayuscula = (frase) => frase.charAt(0).toUpperCase() + frase.slice(1);
const tiposDe = (valor) => (Array.isArray(valor) ? valor : [valor]).filter(Boolean);
const opcion = (valor, nombre) => `<option value="${esc(valor)}">${esc(nombre)}</option>`;

/** Lo que se ofrece en la frase. Lo que la persona ya tenía va también, aunque no esté en la lista. */
const TIPOS = ['apartment', 'house', 'lot', 'commercial', 'office', 'farm', 'warehouse'];
const PRECIOS = [100, 200, 300, 500, 800, 1000, 2000];

function pintarTipos(elegidos) {
  const suyos = tiposDe(elegidos).join(',');
  const valores = TIPOS.includes(suyos) || !suyos ? TIPOS : [suyos, ...TIPOS];
  $('alert-type').innerHTML = valores.map((valor) => opcion(valor, RadarNombres.enPlural(valor.split(',')))).join('')
    + opcion('', RadarNombres.enPlural([]));
  $('alert-type').value = suyos;
}

function pintarPrecios(elegido) {
  const suyo = Number(elegido) || 0;
  const valores = [...new Set([...PRECIOS, ...(suyo ? [suyo] : [])])].sort((a, b) => a - b);
  $('alert-budget').innerHTML = valores.map((valor) => opcion(valor, millones(valor))).join('') + opcion('', 'cualquier precio');
  $('alert-budget').value = suyo ? String(suyo) : '';
}

/**
 * Pinta la lista de ciudades sin perder la que ya estuviera elegida.
 *
 * La lista llega después que la cuenta. Mientras tanto se ofrecen las que la
 * persona ya tiene en sus preferencias o en sus alertas.
 */
function pintarCiudades(elegida) {
  const lista = $('alert-city');
  const clave = RadarNombres.clave(elegida ?? lista.value);
  const propias = [account.preferences?.city, ...account.alerts.map((alert) => alert.city)];
  const opciones = RadarNombres.opciones(ciudadesOfrecidas ?? [], propias);
  lista.innerHTML = opcion('', ciudadesOfrecidas ? 'elige una ciudad' : 'cargando ciudades…')
    + opciones.map(({ valor, nombre }) => opcion(valor, nombre)).join('');
  lista.value = opciones.find(({ valor }) => RadarNombres.clave(valor) === clave)?.valor ?? '';
}

/** Pone en la frase esa alerta, o lo que la persona prefiere si va a crear una. */
function ponerEnLaFrase(alerta) {
  enMano = alerta?.id ?? null;
  const de = alerta ?? account.preferences ?? { type: 'apartment', budget: '500' };
  pintarTipos(de.type);
  pintarPrecios(de.budget);
  pintarCiudades(de.city ?? '');
}

function avisar(tipo, texto, donde = 'alert-message') {
  const message = $(donde);
  message.className = `mensaje ${tipo}`.trim();
  message.textContent = texto;
  message.hidden = !texto;
}

/** Las ciudades donde hoy hay algo publicado, en cualquiera de las tres secciones. */
async function cargarCiudades() {
  try {
    const response = await RadarSesion.fetch('/api/facets?source=todas');
    const { cities } = await response.json();
    if (!response.ok || !cities?.length) throw new Error('sin ciudades');
    ciudadesOfrecidas = cities;
    pintarCiudades();
  } catch {
    ciudadesOfrecidas = [];
    pintarCiudades();
    avisar('error', 'No pudimos cargar la lista de ciudades. Recarga la página para verlas todas.');
  }
}

/** Cómo va una alerta, dicho para quien la espera. */
function comoVa(alerta) {
  if (account.alertasSinCubrir?.includes(alerta.id)) return 'En espera. Tu plan no la cubre: vuelve a llegar si pasas a Radar Pro o eliminas otra.';
  if (!alerta.active) return 'En pausa.';
  const cuando = formatDate(alerta.lastSentAt);
  if (alerta.lastDeliveryStatus === 'sent' && cuando) return `Activa. Último correo: ${cuando}.`;
  if (alerta.lastDeliveryStatus === 'no_matches') return `Activa. La revisamos el ${formatDate(alerta.lastCheckedAt)} y no había nada nuevo.`;
  if (alerta.lastDeliveryStatus === 'failed') return 'Activa. El último correo no salió: lo intentamos otra vez.';
  return 'Activa. Todavía no te hemos escrito.';
}

const enPalabras = (alerta) => (
  `${mayuscula(RadarNombres.enPlural(alerta.type))} en ${RadarNombres.ciudad(alerta.city)}${alerta.budget ? `, hasta ${millones(alerta.budget)}` : ''}`);

/**
 * Las alertas guardadas y, encima, la frase.
 *
 * Con sitio para una sola, la frase es esa: guardar la cambia. Con Radar Pro la frase añade, hasta el tope, y
 * «Cambiar» trae a ella la que se quiera tocar.
 */
function renderAlerts() {
  const { alerts } = account;
  const maximo = account.entitlements?.maxAlerts ?? 1;
  const varias = maximo > 1 || alerts.length > 1;
  $('alerta-titulo').textContent = varias ? 'Tus alertas' : 'Tu alerta';
  $('alerts-list').innerHTML = alerts.map((alerta) => `<li><div><h3>${esc(enPalabras(alerta))}</h3><p>${esc(comoVa(alerta))}</p></div>
    <div class="acciones-botones">${varias && alerta.id !== enMano ? `<button class="enlace-boton" type="button" data-edit-alert="${esc(alerta.id)}">Cambiar</button>` : ''}
      <button class="enlace-boton" type="button" data-delete-alert="${encodeURIComponent(alerta.id)}">Eliminar</button></div></li>`).join('');
  const llenas = alerts.length >= maximo;
  $('alert-form').hidden = llenas && !enMano;
  $('alert-new').hidden = !enMano || !varias;
  $('alert-save').textContent = enMano ? 'Guardar el cambio' : 'Guardar alerta';
  $('alert-limit').textContent = maximo === 1
    ? 'El plan Explorador incluye una alerta. Con Radar Pro puedes tener hasta cinco.'
    : llenas ? 'Ya tienes las cinco de Radar Pro. Para crear otra, cambia o elimina una.' : 'Con Radar Pro puedes tener hasta cinco.';
}

/** Lo que se propone después de guardar o de eliminar: la única que cabe, o una nueva. */
function proponerAlerta() {
  ponerEnLaFrase((account.entitlements?.maxAlerts ?? 1) === 1 ? account.alerts[0] : undefined);
  renderAlerts();
}

const ENVIOS_A_LA_VISTA = 5;

function comoFue(envio) {
  const n = Number(envio.matchCount || 0);
  if (envio.status === 'sent') return `Te enviamos ${n === 1 ? 'un inmueble' : `${n.toLocaleString('es-CO')} inmuebles`}`;
  return envio.status === 'failed' ? 'El correo no salió' : 'Nada nuevo que encajara';
}

function renderDeliveryHistory() {
  const envios = (account.deliveryHistory || []).slice(0, ENVIOS_A_LA_VISTA);
  $('delivery-history').innerHTML = envios.length
    ? envios.map((envio) => `<li><span>${esc(mayuscula(formatDate(envio.attemptedAt)))}</span> ${esc(comoFue(envio))}</li>`).join('')
    : '<li>Todavía no hay ninguno. Aquí verás la fecha y cuántos inmuebles te enviamos.</li>';
}

/** El primer día en que vuelve a empezar la cuenta, a partir del mes que lleva el servidor («2026-12»). */
function cuandoVuelve(periodo) {
  const [ano, mes] = String(periodo).split('-').map(Number);
  if (!ano || !mes) return 'Vuelve a empezar cada mes.';
  return `El 1 de ${new Date(ano, mes, 1).toLocaleDateString('es-CO', { month: 'long' })} vuelve a empezar.`;
}

/** Lo que queda del mes en el plan gratuito. Con Radar Pro no hay nada que contar. */
function renderLoQueQueda(conMateo) {
  const medidas = [
    ['Oportunidades completas', account.cupo, 'las'],
    ...(conMateo ? [['Preguntas a Mateo', account.consultas, 'las']] : []),
    ['Reportes para descargar', account.cupoReportes, 'los'],
  ].filter(([, cupo]) => cupo && !cupo.ilimitado && cupo.limite > 0);
  $('queda').hidden = !medidas.length;
  if (!medidas.length) return;
  $('queda-vuelve').textContent = cuandoVuelve(account.cupo?.periodo);
  $('queda-lista').innerHTML = medidas.map(([nombre, { limite, restantes }, los]) => `<li>
    <p><span>${nombre}</span> <b>${restantes ? `Te quedan ${restantes} de ${limite}` : `Ya usaste ${los} ${limite}`}</b></p>
    <div class="medida" style="--gastado:${Math.round((1 - restantes / limite) * 100)}%" aria-hidden="true"><i></i></div></li>`).join('');
}

/** Lo que se pagó, con dinero real o de prueba. */
const PAGADO = ['wompi', 'wompi_sandbox'];

/** El nombre del plan y hasta cuándo dura. La fecha solo llega si el plan se acaba ese día. */
function comoSeLlamaElPlan(cuenta) {
  if (cuenta.plan !== 'pro') return { titulo: 'Explorador', vigencia: '' };
  const { subscriptionSource: origen, subscriptionValidUntil: hasta } = cuenta;
  if (origen === 'demo' && !hasta) return { titulo: 'Radar Pro, gratis por ahora', vigencia: '' };
  const comoSeRenueva = PAGADO.includes(origen) ? ' No se renueva solo.' : '';
  return { titulo: 'Radar Pro', vigencia: hasta ? `Activo hasta el ${formatDate(hasta)}.${comoSeRenueva}` : '' };
}

function renderAccount() {
  const statusLabels = {
    interested: 'Recibimos tu solicitud de Radar Pro',
    trialing: 'En prueba',
    past_due: 'Pago pendiente',
    canceled: 'Cancelada',
  };
  $('account-name').textContent = account.name || '';
  $('account-email').textContent = account.email;
  const plan = comoSeLlamaElPlan(account);
  $('plan-title').textContent = plan.titulo;
  // Con fecha se acabó solo; sin ella lo pausó una persona del equipo.
  const seAcabo = account.subscriptionStatus === 'past_due' && Boolean(account.subscriptionValidUntil);
  const loPago = PAGADO.includes(account.subscriptionSource);
  $('plan-link').textContent = (seAcabo && loPago) || account.puedeRenovar ? 'Renovar Radar Pro' : 'Ver planes';
  // «Activa» y «Sin suscripción» ya lo dice el nombre del plan.
  const status = $('subscription-status');
  status.textContent = seAcabo ? 'Terminada' : statusLabels[account.subscriptionStatus] ?? '';
  status.hidden = !status.textContent;
  $('plan-copy').textContent = seAcabo
    ? `${loPago ? 'Se acabaron los 30 días que pagaste.' : 'Se acabó el tiempo de tu Radar Pro.'} Tus guardados siguen aquí.`
    : account.subscriptionStatus === 'past_due'
    ? 'Tu Radar Pro está en pausa por un pago pendiente.'
    : account.subscriptionStatus === 'canceled'
      ? 'Cancelaste Radar Pro y sigues con el plan Explorador.'
      : account.plan === 'pro'
    ? 'Oportunidades, reportes y preguntas sin límite, y hasta cinco alertas.'
    : 'Ves todo lo publicado, y cada mes abres 20 oportunidades completas.';
  const validity = $('plan-validity');
  validity.hidden = !plan.vigencia;
  validity.textContent = plan.vigencia;
  $('admin-link-card').hidden = account.role !== 'admin';
  $('acepta-correos').checked = Boolean(account.consents?.emails);
  $('aviso-remates').checked = Boolean(account.avisoRemates);
  proponerAlerta();
  renderDeliveryHistory();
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

/** Lo que se promete de los correos es lo que de verdad pasa: guardar una alerta no enciende el envío. */
function decirComoLlega(config) {
  $('delivery-note').hidden = !config;
  $('delivery-note').textContent = config?.alertEmailDeliveryReady && config.alertDispatchEnabled
    ? 'Llega por correo una vez por semana, solo si hay algo que encaje.'
    : 'Guardamos lo que buscas. Los correos están en pausa por ahora.';
  // Quien lo tiene puesto lo ve siempre: tiene que poder quitarlo.
  $('casilla-remates').hidden = !config?.avisoRemates && !account.avisoRemates;
}

function pedirEntrar() {
  $('signed-out').hidden = false;
  RadarMarco.pintarCuenta({ conSesion: false });
}

async function init() {
  if (!token) return pedirEntrar();
  const [response, config] = await Promise.all([
    RadarSesion.fetch('/api/account', { headers: authHeaders() }),
    leerConfiguracion(),
  ]);
  if (response.status === 401) return pedirEntrar();
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  if (RadarSesion.pasarPorLasCasillas(data.account)) return;
  ponerCuenta(data.account);
  RadarMarco.pintarCuenta({ conSesion: true, usuario: account, cuenta: account });
  decirComoLlega(config);
  $('account-content').hidden = false;
  $('export-link').addEventListener('click', async (event) => {
    event.preventDefault();
    // Una página para imprimir, y no un volcado: se guarda como PDF desde el propio navegador.
    await downloadAccountExport('/api/account/resumen', `radar-cuenta-${account.id.slice(0, 8)}.html`);
  });
  $('export-csv-link').addEventListener('click', async (event) => {
    event.preventDefault();
    await downloadAccountExport('/api/account/export.csv', `radar-seguimiento-${account.id.slice(0, 8)}.csv`);
  });
  renderLoQueQueda(config?.asistenteReady);
  renderAccount();
  // El contenido estaba oculto cuando el navegador buscó a dónde ir.
  if (location.hash === '#correos') $('correos').scrollIntoView();
  await cargarCiudades();
}

$('alert-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = $('alert-save');
  button.disabled = true;
  const payload = {
    ...(enMano ? { id: enMano } : {}),
    city: $('alert-city').value,
    budget: $('alert-budget').value,
    type: $('alert-type').value.split(',').filter(Boolean),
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
      avisar('error', data.error || 'No se pudo guardar la alerta.');
      return;
    }
    ponerCuenta(data.account);
    avisar('ok', 'Alerta guardada.');
    proponerAlerta();
  } catch {
    avisar('error', 'No pudimos confirmar si la alerta se guardó. Recarga la página para ver cómo quedó.');
  } finally {
    button.disabled = false;
  }
});

$('alert-new').addEventListener('click', () => {
  proponerAlerta();
  avisar('', '');
});

$('alerts-list').addEventListener('click', (event) => {
  const id = event.target.closest('[data-edit-alert]')?.dataset.editAlert;
  if (!id) return;
  ponerEnLaFrase(account.alerts.find((alerta) => alerta.id === id));
  renderAlerts();
  avisar('', '');
  $('alert-type').focus();
});

/** Una casilla de correos. Si no se guarda, vuelve a como estaba: no puede enseñar un permiso que no hay. */
const alMarcar = (ruta, campo, alPonerla, alQuitarla) => async ({ target }) => {
  const quiere = target.checked;
  target.disabled = true;
  try {
    const response = await RadarSesion.fetch(ruta, {
      method: 'POST',
      plazo: 90_000, // Marcarla dos veces igual no hace daño.
      headers: authHeaders(true),
      body: JSON.stringify({ [campo]: quiere }),
    });
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error(`HTTP ${response.status}`);
    ponerCuenta(data.account);
    avisar('ok', quiere ? alPonerla : alQuitarla, 'correos-message');
  } catch {
    target.checked = !quiere;
    avisar('error', 'No pudimos guardar el cambio. Inténtalo de nuevo.', 'correos-message');
  } finally {
    target.disabled = false;
  }
};
$('acepta-correos').addEventListener('change', alMarcar(
  '/api/account/consents', 'emails', 'Listo, te escribiremos.', 'Listo, no te enviaremos esos correos.'));
$('aviso-remates').addEventListener('change', alMarcar(
  '/api/account/aviso-remates', 'active', 'Listo, te escribiremos cuando entre un remate.', 'Listo, no te avisaremos de los remates.'));

$('alerts-list').addEventListener('click', async (event) => {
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
    proponerAlerta();
  } catch {
    avisar('error', 'No pudimos confirmar si la alerta se eliminó. Recarga la página para ver cómo quedó.');
  } finally {
    button.disabled = false;
  }
});

$('logout').addEventListener('click', () => {
  RadarSesion.salir();
  location.href = '/';
});

$('retry').addEventListener('click', () => location.reload());

// Un fallo del servicio o de la red no quiere decir que haya que volver a entrar.
init().catch(() => {
  $('load-failed').hidden = false;
});
