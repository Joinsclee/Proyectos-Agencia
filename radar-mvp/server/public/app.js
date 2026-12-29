/* Radar local — consume /api/* en vivo. Look RadarMVP + paginación numerada. */
'use strict';

// iOS 15 no lo trae, y sin él no salían ni la portada ni ningún listado.
AbortSignal.timeout ??= (ms) => {
  const corte = new AbortController();
  setTimeout(() => corte.abort(), ms);
  return corte.signal;
};

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));
const fmtCOP = (n) => (n ? '$' + Number(n).toLocaleString('es-CO') : '—');
/**
 * Un importe dentro de un campo que la persona puede editar.
 *
 * `fmtCOP` devuelve «—» con el cero, y para una cifra de la ficha está bien: ahí
 * el cero suele significar «no tenemos el dato». En un campo editable significa
 * lo contrario —«este inmueble no paga administración», que es el caso normal— y
 * dejar un guion obliga a borrarlo antes de escribir, además de romper la razón
 * por la que ese campo nace con un 0 puesto: que la fórmula no calcule sobre un
 * hueco.
 */
const importeEditable = (n) => '$' + Math.round(Number(n) || 0).toLocaleString('es-CO');
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');
/**
 * Cómo se leen la ciudad, el barrio, el tipo y la fuente: de la tabla común
 * (`nombres.js`), la misma que usan los correos, los reportes y los títulos.
 * `cap` queda para lo que no es un nombre, como la modalidad de una audiencia.
 */
const {
  ciudad: nombreCiudad, lugar: nombreLugar, inmueble: nombreInmueble,
  tipo: typeLbl, tipos: etiquetaDeTipos, fuente: srcLbl,
} = RadarNombres;
/** La escala de la valoración, y cómo se pinta cada inmueble en una lista. */
const { TABLA_CRECE } = RadarRegla;
/**
 * ¿El barrio y la ciudad son el mismo sitio?
 *
 * El municipio pequeño no tiene barrios en la fuente, así que llega con la zona
 * igual al nombre del pueblo. La tarjeta los pintaba los dos y salía «Ricaurte ·
 * Ricaurte»; peor aún cuando solo uno trae tilde —«Medellín · Medellin»,
 * «Cajicá · Cajica»—, porque entonces no se lee como una repetición sino como
 * un fallo de codificación. Pasa en 11 de cada 80 tarjetas.
 *
 * Se comparan sin tildes ni mayúsculas porque la fuente no es consistente en
 * ninguna de las dos: la zona viene capitalizada y acentuada, la ciudad no.
 */
const mismoLugar = (a, b) => !!a && RadarNombres.clave(a) === RadarNombres.clave(b);
/** La zona solo aporta si no repite la ciudad. Devuelve ya el separador. */
const zonaSiAporta = (p, sep) => (p.zone && !mismoLugar(p.zone, p.city) ? esc(nombreLugar(p.zone)) + (nombreCiudad(p.city) ? sep : '') : '');
/**
 * Concuerda el sustantivo con el número, en vez de escribir «2 día(s)».
 *
 * El «(s)» es de formulario: lo pone quien no quiere decidir, y quien lee ve un
 * campo de base de datos en medio de un aviso sobre su dinero. El número ya está
 * ahí, así que no hay nada que decidir.
 */
const plural = (n, singular, varios) => `${n} ${Math.abs(Number(n)) === 1 ? singular : varios}`;
/**
 * Enumera en castellano: «a, b y c», no «a, b, c».
 *
 * La coma final es de lista de la compra; en una frase corrida se lee como si
 * faltara algo. Aquí importa porque la frase enumera lo que se le RESTA a una
 * cifra de dinero, y quien la lee está comprobando si están todos los conceptos.
 */
const enumerar = (partes) => (partes.length < 2
  ? (partes[0] || '')
  : `${partes.slice(0, -1).join(', ')} y ${partes[partes.length - 1]}`);
/** Icono del sprite SVG (index.html). Sustituye a los emoji: hereda color y tamaño del texto. */
const ic = (name, cls) => `<svg class="ic${cls ? ' ' + cls : ''}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
/** Los iconos del sistema visual: rellenos, del mismo sprite. */
const icono = (nombre) => `<svg class="icono" aria-hidden="true"><use href="#s-${nombre}"/></svg>`;
const srcIcon = (s) => ic(s === 'fincaraiz' ? 'home' : 'bank');

/**
 * Una aclaración que solo estorba hasta que hace falta.
 *
 * Hay avisos que son necesarios —quien no ha entendido la diferencia entre los
 * comparables del cálculo y las sugerencias de al lado toma una decisión mala— y
 * que aun así no merecen tres líneas fijas al lado del título: quien ya lo
 * entendió las lee cada vez que abre una ficha, y a fuerza de estar siempre
 * dejan de leerse también para quien las necesitaba.
 *
 * Va en un botón, no en un `title=`: el atributo nativo no aparece al tocar en
 * móvil, no se puede alcanzar con el teclado y no se puede dar estilo. Este se
 * abre al pasar el ratón, al enfocarlo con Tab y al tocarlo con el dedo —los
 * tres, porque cada uno es la única vía de alguien—.
 */
const tip = (texto, etiqueta = 'Más información') => `<button type="button" class="tip" aria-label="${esc(etiqueta)}">${
  ic('info', 'tip-ic')}<span class="tip-burbuja" role="tooltip">${texto}</span></button>`;
/**
 * Cómo se desplaza la página, según lo que haya pedido la persona.
 *
 * `scroll-behavior: auto` en el CSS no basta: un `scrollIntoView({behavior:'smooth'})`
 * escrito en el guion gana siempre sobre la hoja de estilos. Quien activa «reducir
 * movimiento» lo hace por vértigo o migraña, y un desplazamiento animado que no
 * pidió es exactamente lo que quería evitar.
 */
const suave = () => (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');

/** Una lista sin nada: qué pasa, y si se puede, cómo salir (`accion`, HTML ya formado). */
const emptyState = (titulo, detalle, accion = '') => `<div class="h">${esc(titulo)}</div><div>${esc(detalle)}</div>${accion}`;

/** El botón que repite la última carga, para los estados de error. */
const botonReintentar = () => '<button class="boton" type="button" data-reintentar>Reintentar</button>';

const PAGE_SIZE = 24;
/**
 * Cuántos resultados devuelve una búsqueda hecha desde el buscador de arriba.
 *
 * Menos que los 24 de las pestañas, y a propósito: el cliente pidió que buscar
 * «ayude a encontrar» y no que vuelque el inventario. Veinte caben en una pantalla
 * que se lee, y el contador dice cuántos hay en total para que quede claro que la
 * vía de acercarse es afinar la búsqueda, no pasar páginas.
 *
 * No se cambió el 24 de las pestañas: quien entra por ellas no ha pedido nada y
 * está hojeando, que es otra intención.
 */
const PAGE_SIZE_BUSCADOR = 20;

/** Los órdenes de cada sección: valor, nombre y cómo se cuenta junto al total. */
const ORDEN = {
  barato: ['precio_asc', 'Precio menor', 'primero los de menor precio'],
  caro: ['precio_desc', 'Precio mayor', 'primero los de mayor precio'],
  descuento: ['discount_desc', 'Mayor descuento', 'primero los de mayor descuento'],
  metro: ['precio_m2_asc', 'Precio/m² menor', 'primero los de menor precio por m²'],
  reciente: ['recent', 'Más recientes', 'primero los más recientes'],
};
const ORDERS = {
  portal: [ORDEN.barato, ORDEN.descuento, ORDEN.metro, ORDEN.caro, ORDEN.reciente],
  bancos: [ORDEN.barato, ORDEN.metro, ORDEN.caro, ORDEN.reciente],
  remates: [
    ['auction_asc', 'Audiencia próxima', 'primero la audiencia más próxima'],
    ['min_asc', 'Postura menor', 'primero la postura más baja'],
    ['min_desc', 'Postura mayor', 'primero la postura más alta'],
  ],
  // Solo lo que las tres fuentes saben contestar: un remate no siempre publica el área, y ordenar la
  // mezcla por un dato que le falta a un tercio la parte en dos sin que nada lo explique.
  todas: [ORDEN.barato, ORDEN.descuento, ORDEN.caro, ORDEN.reciente],
};

// La portada es la primera pantalla del producto: se entra por ella, no por el
// listado del portal. Debe coincidir con la pestaña marcada `active` en index.html.
// `total` y `mostrados` son el resultado de la última carga. Los pone `load()` y
// los lee `RadarBuscador.aplicar` para poder contestar «hay 84» a quien encargó la
// búsqueda desde fuera. Nulos mientras no se haya cargado nada.
const state = { tab: 'home', page: 1, loading: false, loadSeq: 0, pageSize: PAGE_SIZE, total: null, mostrados: 0, fichas: [] };

/** Las simulaciones de quien no ha entrado. Al entrar pasan a su cuenta. */
const GUEST_SIMULATIONS_KEY = 'radar_guest_simulations_v1';
/** Debe coincidir con CUPO_MENSUAL_FREE de server/cupo.ts. El servidor manda; esto es solo el texto. */
const CUPO_FREE_MENSUAL = 20;
// Expuesto para el recorrido guiado, que se carga después y lo necesita para no
// repetir la cifra a mano. Tenía escrito «20» y habría seguido diciéndolo el día
// que cambie el cupo, que es exactamente donde una cifra vieja se lee como una
// promesa incumplida.
window.CUPO_FREE_MENSUAL = CUPO_FREE_MENSUAL;
/** Ídem con CUPO_REPORTES_FREE de server/cupo-reportes.ts: es un cupo distinto del de fichas. */
const CUPO_REPORTES_MENSUAL = 20;

function readStoredJson(key, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || 'null');
    return value == null ? fallback : value;
  } catch {
    return fallback;
  }
}
/** Dice si pudo: con el navegador lleno no cabe nada más. */
function writeStoredJson(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}

// ---------- La sesión y lo guardado ----------
/*
 * LO QUE SE VE GUARDADO ESTÁ EN LA CUENTA, o en este dispositivo si no se ha entrado.
 *
 * Por eso un cambio se pone cuando la cuenta contesta que lo tiene, y si no pudo ser se dice. Antes se
 * ponía aquí y se subía después: con la red cortada, dos aparatos o dos pestañas, una respuesta perdida
 * o una sesión caducada, lo que llegaba tarde deshacía lo que esa persona había cambiado entre tanto,
 * y nadie se enteraba de lo que no llegaba.
 */
/** El token no se copia aquí: el que vale es el guardado, que pueden renovar otra pestaña o una respuesta tardía. */
const auth = { get token() { return RadarSesion.token(); }, user: null, account: null };
const favKey = (kind, id) => `${kind}:${id}`;
/** Sin respuesta no se sabe si se guardó: decir que no era mentira cuando lo que se perdió fue la respuesta. */
const SIN_CONFIRMAR = 'No pudimos confirmar si el cambio se guardó. En unos segundos verás cómo quedó.';

/** Los corazones encendidos: los de la cuenta y, encima, los que se acaban de tocar. */
const favSet = new Set(); // claves "kind:id"
let corazones = new Set();
/** Los que van de camino a la cuenta: cómo los quiere la persona, y si eso ya se mandó. */
const deCamino = new Map();
/** Los que la cuenta ya confirmó, en orden: una lista que se pidió antes no los trae. */
let confirmados = [];

const savedSimulations = new Map();
let radarPreferences = { complete: false };
let radarAlert = null;
/** Cuántas alertas más tiene, para otras búsquedas. */
let otrasAlertas = 0;

const loQueBusca = ({ budget, type }) => [budget ?? '', ...tiposDePreferencia(type).sort()].join();
/** La alerta de Mi Radar es la que busca lo mismo. Tomando la primera, cambiar Mi Radar cambiaba la de otra búsqueda. */
const esLaDeMiRadar = (una) => mismoLugar(una.city, radarPreferences.city) && loQueBusca(una) === loQueBusca(radarPreferences);

/** Lo mismo que entiende el servidor (`SimulationSchema`): las que él se saltaría no se le mandan. */
const esSimulacion = (una) => [una?.key, una?.id].every((texto) => texto && typeof texto === 'string')
  && ['portal', 'banco', 'remate'].includes(una.kind) && typeof una.base === 'number' && una.base > 0;
/** Lo del navegador puede venir a medias, y una lista rota no puede impedir que la página arranque. */
const comoLista = (valor) => (Array.isArray(valor) ? valor.filter(Boolean) : []);
/** Se leen cada vez: otra pestaña pudo guardar alguna. */
const guestSimulations = () => comoLista(readStoredJson(GUEST_SIMULATIONS_KEY, [])).filter(esSimulacion);
function ponerGuestSimulations(simulations) {
  if (simulations.length) return writeStoredJson(GUEST_SIMULATIONS_KEY, simulations);
  localStorage.removeItem(GUEST_SIMULATIONS_KEY);
  return true;
}
/** Lo guardado que enseña la página, todo a la vez. */
function ponerLoGuardado({ preferences, simulations, alerts }) {
  radarPreferences = normalizeRadarPreferences(preferences);
  radarAlert = comoLista(alerts).find(esLaDeMiRadar) ?? null;
  otrasAlertas = comoLista(alerts).filter((una) => una !== radarAlert).length;
  savedSimulations.clear();
  comoLista(simulations).forEach((una) => savedSimulations.set(una.key, una));
}
// Mientras la cuenta contesta, lo último que se supo de ella.
ponerLoGuardado(auth.token ? RadarSesion.ultimaCuenta() ?? {} : { simulations: guestSimulations() });

const marcar = (conjunto, clave, dentro) => { if (dentro) conjunto.add(clave); else conjunto.delete(clave); };
function pintarCorazones() {
  favSet.clear();
  corazones.forEach((clave) => favSet.add(clave));
  deCamino.forEach(({ quiere }, clave) => marcar(favSet, clave, quiere));
  paintFavs();
  updateFavCount();
}

/** `fetch` con la sesión puesta. Renovarla cuando caduca, a la hora, es cosa de `sesion.js`. */
const fetchConSesion = RadarSesion.fetch;

/**
 * La sesión que ya no se puede renovar se cierra DICIÉNDOLO.
 *
 * Dejarla morir en silencio es lo que producía el desconcierto: la interfaz
 * seguía tratando al usuario como registrado y el servidor no. Mejor decir qué
 * pasó y qué hacer.
 *
 * Lo que era de la cuenta deja de verse: detrás puede sentarse otra persona. Sin recargar, para que
 * lo que se esté escribiendo en otra ficha se pueda guardar en este dispositivo.
 */
RadarSesion.alCaducar = () => {
  const { ventana, ficha } = historial.capaActual() ?? {};
  const muestraLoSuyo = ventana === 'simulaciones' || (ficha && savedSimulations.has(favKey(ficha.kind, ficha.id)));
  auth.user = null;
  auth.account = null;
  corazones = new Set();
  pintarCorazones();
  ponerLoGuardado({ simulations: guestSimulations() });
  renderAuthBar();
  renderRadarSetup();
  if (muestraLoSuyo) closeModal();
  void window.__radarAsistente?.iniciar(); // Se esconde, y con él la conversación.
  showToast('Tu sesión expiró. Vuelve a entrar para seguir con tu cuenta.');
};

/**
 * Lo mismo, pero devolviendo el JSON y cubriendo el caso que NO da 401.
 *
 * Hay rutas que a un token caducado no le responden con error: los listados, la
 * portada y las fichas devuelven **200 con `plan: 'anonimo'`** y lo recortado. El
 * efecto es el peor posible delante de alguien: un suscriptor que deja la pestaña
 * abierta más de una hora pulsa una tarjeta y la ficha se abre TAPADA, pidiéndole
 * que cree una cuenta gratis. Sin aviso, sin gastar cupo, y solo se arregla
 * recargando.
 */
async function pedirJSON(url, opciones) {
  let datos;
  const res = await fetchConSesion(url, opciones, async (r) => {
    datos = r.ok ? await r.json() : null;
    return datos?.plan !== 'anonimo';
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return datos;
}

/**
 * Le pide algo a la cuenta, o le manda un cambio.
 *
 * Devuelve `null` si mientras tanto se cerró la sesión o entró otra persona: ponerlo entonces dejaría
 * en este navegador lo de quien ya se fue. Si el servidor no quiso, el error trae el porqué.
 */
async function pedirALaCuenta(url, cambio) {
  const quien = RadarSesion.persona();
  let res;
  let datos;
  try {
    res = await fetchConSesion(url, cambio && {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cambio),
      keepalive: true, // Llega aunque se cierre la pestaña nada más pulsar.
      plazo: 60_000, // Todos estos cambios se pueden repetir: dicen cómo queda cada cosa.
    });
    datos = await res.json().catch(() => null);
  } catch (error) {
    // Sin respuesta tampoco es un fallo que contar si ya no está quien lo pidió.
    if (RadarSesion.persona() === quien) throw error;
  }
  if (RadarSesion.persona() !== quien) return null;
  // Un 200 que no es del Radar no confirma nada: puede ser la página de un proxy.
  if (res.ok && datos) return datos;
  throw Object.assign(new Error('HTTP ' + res.status), { paraLaPersona: res.status < 500 ? datos?.error : '' });
}

/** Cuánto se espera antes de volver a pedir una cuenta que no cargó. */
const REINTENTOS_DE_LA_CUENTA = [5_000, 20_000, 60_000];

async function initAuth(intento = 0) {
  renderAuthBar();
  // En demo se sigue aunque no haya token: el servidor responde como si fuera
  // un suscriptor, y cortar aquí dejaría la aplicación pintada como anónima
  // —todo con candado— que es justo lo contrario de lo que se va a enseñar.
  if (!auth.token && !window.__radarModoDemo) { paintFavs(); return; }
  try {
    // `fetchConSesion` y no `fetch` a secas: esta es la PRIMERA petición de la
    // página, así que es aquí donde se descubre que el token caducó mientras la
    // pestaña estaba cerrada. Antes se borraba la sesión al primer 401 sin
    // intentar renovarla, y entonces todo lo demás cargaba ya como anónimo.
    if (!await leerLaCuenta()) return;
    if (auth.token) {
      darLaBienvenidaSiHaceFalta();
      void sumarLoDeAntes();
    }
  } catch {
    // No saber quién es no es lo mismo que no tener cuenta: sigue dentro y se vuelve a pedir.
    const espera = REINTENTOS_DE_LA_CUENTA[intento];
    if (auth.token && espera) setTimeout(() => initAuth(intento + 1), espera);
    if (auth.token && intento === 0) showToast('No pudimos cargar tu cuenta. Lo intentamos de nuevo en unos segundos.');
  }
  renderAuthBar();
  paintFavs();
  refrescarMiRadar();
  ponerRadarDeLaCuenta();
}
/** Las listas de guardados que se han pedido, y la última que se puso. */
let listasDeGuardados = 0;
let listaPuesta = 0;
/** Los guardados de la cuenta. Los corazones que se tocaron mientras llegaba la lista van encima. */
async function pedirGuardados(url) {
  const antes = confirmados.length;
  const esta = ++listasDeGuardados;
  const datos = await pedirALaCuenta(url);
  if (!datos) return null;
  if (esta < listaPuesta) return datos; // Se pidió antes que la que ya está puesta.
  listaPuesta = esta;
  corazones = new Set((datos.favorites || []).map((f) => favKey(f.kind, f.id)));
  confirmados.slice(antes).forEach(([clave, dentro]) => marcar(corazones, clave, dentro));
  pintarCorazones();
  return datos;
}
/** Los guardados y la cuenta, tal como están. Dice si sigue delante quien los pidió. */
async function leerLaCuenta() {
  const guardados = await pedirGuardados('/api/favorites');
  if (!guardados) return false;
  auth.user = guardados.user || null;
  if (!auth.token) return true; // En la demo sin elegir persona no hay más.
  const datos = await pedirALaCuenta('/api/account');
  if (!datos) return false;
  ponerLoDeLaCuenta(datos.account);
  return true;
}
/** Cuándo se mira cómo quedó un cambio: la última, a los 145 segundos. El servidor puede tardar 120 en guardarlo. */
const RELECTURAS = [...REINTENTOS_DE_LA_CUENTA, 60_000];
let relectura = 0;
/**
 * Vuelve a mirar cómo quedó la cuenta después de un cambio que no salió, o que no se sabe si salió.
 *
 * Todas las veces, aunque la primera conteste: el servidor puede terminar de guardarlo bastante después
 * de que aquí se dejara de esperar. Y no se vuelve a mandar nada: para cuando llegara, esa persona pudo
 * haberlo cambiado desde otro aparato.
 */
function releerLaCuenta(intento = 0, esta = ++relectura) {
  const espera = RELECTURAS[intento];
  if (espera) setTimeout(async () => {
    if (esta !== relectura || !auth.token) return;
    const guardados = () => [...corazones].sort().join();
    const antes = guardados();
    await leerLaCuenta().catch(() => {}); // Quedan las otras veces, y ya se dijo que no se sabía.
    if (state.tab === 'guardados' && guardados() !== antes) void loadGuardados();
    releerLaCuenta(intento + 1, esta);
  }, espera);
}
function contarQueNoSalio(error) {
  showToast(error.paraLaPersona || SIN_CONFIRMAR);
  releerLaCuenta();
}
/** Pone lo que acaba de contestar la cuenta, o lo que ya se sepa si es más nuevo. */
function ponerLoDeLaCuenta(account) {
  ponerLoGuardado(RadarSesion.recordarCuenta(account) ?? account);
  auth.account = account;
  // Las de este dispositivo que la cuenta ha llegado a tener no están pendientes de pasar. Aunque se
  // perdiera la respuesta que lo decía: si no, una que se borrara después volvería en la próxima visita.
  // Las que no enseñe, o enseñe con números de antes, se quedan: esta es la única copia.
  const enLaCuenta = new Map(comoLista(account.simulations).map((una) => [una.key, una]));
  ponerGuestSimulations(guestSimulations().filter((una) => {
    const laSuya = enLaCuenta.get(una.key);
    return !laSuya || Date.parse(una.savedAt) > Date.parse(laSuya.savedAt); // Como `sumarSimulaciones`.
  }));
  // Lo que ya estaba a la vista: la calculadora de la ficha abierta, la lista y Mi Radar.
  document.querySelectorAll('.calc').forEach(pintarBotonDeGuardar);
  repintarSimulaciones();
  refrescarMiRadar();
}
/** Pasa a la cuenta las simulaciones que se guardaron aquí sin sesión. Si alguna choca, vale la última que se guardó. */
async function sumarLoDeAntes() {
  const deAntes = guestSimulations();
  if (!deAntes.length) return;
  try {
    const datos = await pedirALaCuenta('/api/account/sync', { guestSimulations: deAntes });
    if (!datos) return;
    ponerLoDeLaCuenta(datos.account);
    if (guestSimulations().length) throw new Error('La cuenta contestó sin ellas');
    showToast('Las simulaciones que guardaste en este dispositivo ya están en tu cuenta.');
  } catch (error) {
    showToast(error.paraLaPersona
      || 'No pudimos pasar a tu cuenta las simulaciones de este dispositivo. Lo intentaremos la próxima vez.');
  }
}
/** Manda un cambio a la cuenta. Dice si quedó guardado; si no, ya se le ha contado a la persona. */
async function guardarEnLaCuenta(cambio) {
  try {
    const datos = await pedirALaCuenta('/api/account/sync', cambio);
    if (!datos) return false;
    ponerLoDeLaCuenta(datos.account);
    return true;
  } catch (error) {
    contarQueNoSalio(error);
    return false;
  }
}
/** Guarda una simulación, o la borra si es `null`. Dice si quedó hecho. */
async function cambiarSimulacion(key, simulacion) {
  // Una pestaña que quedó de otra persona tampoco escribe aquí: al pedir, se vuelve a cargar.
  const lasDemas = () => guestSimulations().filter((una) => una.key !== key);
  if (auth.token || !RadarSesion.sigueSiendoSuya()) {
    const guardada = await guardarEnLaCuenta({ simulationChanges: { [key]: simulacion } });
    // Si había una esperando a pasar, esto es posterior: sin quitarla, una borrada volvería en la próxima visita.
    if (guardada) ponerGuestSimulations(lasDemas());
    return guardada;
  }
  if (!ponerGuestSimulations(simulacion ? [...lasDemas(), simulacion] : lasDemas())) {
    showToast('No se pudo guardar en este dispositivo: no queda espacio en el navegador.');
    return false;
  }
  ponerLoGuardado({ simulations: guestSimulations() });
  return true;
}

/**
 * La bienvenida de una cuenta nueva.
 *
 * SE DECIDE CON LA CUENTA, no con el navegador. Antes el recorrido guiado solo
 * salía si `localStorage` estaba limpio, así que quien miraba el Radar como
 * visitante y después se registraba ya lo tenía marcado como visto: se registraba
 * y no pasaba nada. Ni recorrido, ni preferencias, ni aviso de qué acababa de
 * conseguir. Y es al revés de lo que hace falta: al registrarse aparecen cosas que
 * como anónimo no existían —los guardados, las preferencias, el cupo del mes, el
 * asistente—, así que es cuando hay MÁS que explicar.
 *
 * La secuencia es una sola cosa a la vez, con un solo botón principal en cada
 * paso: primero qué acaba de conseguir, luego cómo funciona, luego que lo ajuste a
 * lo suyo. Encadenar los tres a la vez es lo que hace que la gente cierre todo.
 */
async function darLaBienvenidaSiHaceFalta() {
  const hitos = auth.account?.hitos;
  if (!Array.isArray(hitos) || hitos.includes('bienvenida')) return;
  // Se marca ANTES de mostrarla. Si se marcara al cerrarla, quien recarga la
  // página a media bienvenida la volvería a ver cada vez.
  await marcarHito('bienvenida');
  mostrarBienvenida();
}

/**
 * Deja constancia en la cuenta, no en el navegador.
 *
 * Las llamadas se encadenan, y no es un detalle: el servidor lee los hitos, añade
 * el nuevo y los reescribe. Dos peticiones a la vez —cerrar el recorrido marca uno
 * y abrir las preferencias marca otro, casi en el mismo instante— hacen que la
 * segunda lea antes de que la primera haya escrito, y el primer hito se pierde. Lo
 * detectó la prueba: quedaban «bienvenida» y «preferencias», sin «recorrido».
 */
let colaDeHitos = Promise.resolve();
function marcarHito(hito) {
  if (!auth.token) return Promise.resolve();
  colaDeHitos = colaDeHitos.then(async () => {
    try {
      const r = await fetchConSesion('/api/account/hito', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hito }),
      });
      const d = await r.json();
      if (d.ok && auth.account) auth.account.hitos = d.hitos;
    } catch { /* si no se pudo guardar, lo peor que pasa es que se ofrezca otra vez */ }
  });
  return colaDeHitos;
}

/**
 * Qué acaba de conseguir al registrarse.
 *
 * Concreto y con cifras: «20 fichas al mes» dice más que «acceso a oportunidades
 * seleccionadas». Y dice lo que NO incluye, porque enterarse del límite al chocarse
 * con él es lo que hace que la gente se sienta engañada.
 */
function mostrarBienvenida() {
  const nombre = (auth.user?.name || '').split(' ')[0];
  const esPro = planActual() === 'suscrito';
  $('modal').setAttribute('aria-label', 'Tu cuenta está lista');
  $('modal-content').innerHTML = `
    <div class="bienvenida-marco">
    <div class="bienvenida">
      <span class="bv-sello">${ic('check-circle')} Cuenta creada</span>
      <h2>${nombre ? `${esc(nombre)}, tu` : 'Tu'} cuenta ya está lista</h2>
      <p class="bv-sub">${esPro
        ? 'Tienes acceso completo: todas las fichas, sin límite.'
        : 'Esto es lo que incluye tu plan gratuito, cada mes:'}</p>
      ${esPro ? '' : `<ul class="bv-lista">
        <li><strong>${CUPO_FREE_MENSUAL} fichas</strong> de oportunidad para abrir, las que tú elijas · en portales, inmuebles de banco o remates judiciales</li>
        <li><strong>30 preguntas</strong> al asistente, que también revisa documentos y fotos</li>
        <li><strong>Tus guardados</strong> y una alerta semanal por correo</li>
      </ul>
      <p class="bv-nota">Las fichas que abras quedan abiertas todo el mes: volver a mirarlas no gasta otra.</p>`}
      ${/* Aquí había un «Ver cómo funciona en 1 minuto» que abría el recorrido.
             Se retiró con el resto del tutorial: quien acaba de registrarse es
             justo el «nuevo usuario» del que habla la decisión del cliente, así
             que dejarlo aquí habría sido quitar el tutorial de todas partes
             menos de la única pantalla que ve el 100% de los recién llegados.

             Queda una sola acción, y eso mejora la pantalla: antes la primaria
             llevaba al recorrido y la secundaria a personalizar el Radar, que es
             lo que de verdad hace útil la cuenta. */ ''}
      <div class="bv-acciones">
        <button type="button" class="bv-cta" data-bv="cerrar">Empezar a explorar</button>
      </div>
    </div>
    <!-- La misma ilustración del muro de registro, y a propósito: quien llega aquí
         acaba de venir de ahí, así que reconocerla cierra el recorrido en vez de
         presentarle una imagen nueva. Decorativa —lo que cuenta ya está escrito al
         lado—, de ahí el alt vacío: leerle a alguien con lector de pantalla la
         descripción de un adorno solo le hace perder el tiempo. -->
    <div class="bv-lamina" aria-hidden="true">
      <img src="/img/wall-radar.jpg" alt="" width="800" height="1200" loading="eager">
    </div>
    </div>`;
  showModal('bienvenida');
}

/**
 * Al cerrar la bienvenida se ofrece personalizar, no antes.
 *
 * Pedirle tres decisiones a alguien que todavía no sabe qué es el Radar es pedirle
 * que adivine. Después del recorrido ya sabe para qué sirven.
 */
/**
 * Lo llama `tour.js` al cerrarse el recorrido, venga de donde venga.
 *
 * Se marca el hito en la cuenta y se ofrece personalizar. Está aquí y no dentro del
 * recorrido porque el recorrido no sabe nada de cuentas ni de preferencias, y es
 * mejor que siga sin saberlo: es una capa de presentación sobre elementos que ya
 * existen.
 */
window.__alTerminarRecorrido = () => {
  void marcarHito('recorrido');
  invitarAPersonalizar();
};

/** Con una tecla puesta, un enlace se abre donde pidió la persona: en otra pestaña o en otra ventana. */
const conTecla = (e) => e.metaKey || e.ctrlKey || e.shiftKey || e.altKey;

// Reintentar tras un error de carga. Repite lo último que se pidió —la portada o
// el listado de la pestaña activa— sin recargar la página, para no perder los
// filtros que la persona ya había puesto.
document.addEventListener('click', (e) => {
  if (!e.target.closest?.('[data-reintentar]')) return;
  if (state.tab === 'home') { void loadHome(); return; }
  void load(state.page || 1);
});

// El botón de una lista vacía que lleva a otra sección. El foco pasa a la pestaña:
// el botón desaparece con el aviso y quien navega con teclado se quedaría sin sitio.
document.addEventListener('click', (e) => {
  const boton = e.target.closest?.('[data-ir-a]');
  if (!boton || conTecla(e)) return;
  e.preventDefault();
  const pestana = document.querySelector(`.tab-btn[data-tab="${boton.dataset.irA}"]`);
  pestana?.focus();
  pestana?.click();
});

document.addEventListener('click', (e) => {
  const boton = e.target.closest?.('[data-bv]');
  if (!boton) return;
  closeModal();
  // La rama que abría el recorrido se fue con el botón que la disparaba. Se
  // conserva la guarda por si el recorrido vuelve: sin ella, reactivarlo
  // exigiría acordarse de este archivo además del HTML.
  if (boton.dataset.bv === 'recorrido' && window.__radarTour) {
    setTimeout(() => window.__radarTour.abrir(), 250);
    return;
  }
  invitarAPersonalizar();
});

/** Marca de que ya se le ofreció personalizar. Se pregunta una vez, no en cada visita. */
const PERSONALIZACION_OFRECIDA = 'radar_personalizar_ofrecido_v1';

/**
 * Lleva al recién registrado a configurar su Radar.
 *
 * Es el momento correcto y no antes: la personalización se le ocultaba al
 * visitante anónimo —sus preferencias no sobrevivirían al navegador ni servirían
 * para las alertas— así que el registro es la primera vez que pedirle tres
 * decisiones tiene sentido. Y es cuando ya vio para qué sirven.
 *
 * Se ofrece UNA vez. Alguien que decidió no configurarlo no necesita que se lo
 * recuerden en cada visita; lo tiene siempre disponible en la pestaña de Portal.
 */
function invitarAPersonalizar() {
  if (!auth.token || radarPreferences.complete) return;
  // El hito vive en la cuenta; `localStorage` solo evita repetirlo dos veces en la
  // misma visita. Antes era al contrario y por eso quien había mirado el Radar como
  // visitante no recibía la invitación al registrarse: la marca del navegador ya
  // estaba puesta de aquella vez.
  if (auth.account?.hitos?.includes('preferencias')) return;
  try {
    if (sessionStorage.getItem(PERSONALIZACION_OFRECIDA)) return;
    sessionStorage.setItem(PERSONALIZACION_OFRECIDA, '1');
  } catch { /* sin almacenamiento se ofrece igual: es mejor que no ofrecerlo */ }
  void marcarHito('preferencias');
  // Se lleva al Portal, que es donde vive el panel, y se abre solo.
  setTimeout(() => {
    document.querySelector('.tab-btn[data-tab="portal"]')?.click();
    setTimeout(() => {
      radarSetupState.open = true;
      radarSetupState.step = 1;
      renderRadarSetup();
      setFiltersOpen(true);
      $('radar-setup').scrollIntoView({ block: 'start' });
    }, 1400);
  }, 700);
}
/**
 * Lo que le queda del mes a una cuenta gratis, sin tener que gastarlo para saberlo. En Pro no hay límite
 * que contar. Las preguntas al asistente se cuentan dentro del asistente y en «Tu cuenta».
 */
function consumoDelPlan() {
  const cupo = auth.account?.cupo;
  if (!cupo || auth.account.plan === 'pro' || cupo.ilimitado || !Number.isFinite(cupo.restantes)) return '';
  return `<a class="consumo" href="/cuenta">Te quedan <b>${esc(cupo.restantes)} de ${esc(cupo.limite)}</b> oportunidades</a>`;
}

/** El lado derecho de la barra de cuenta: lo de quien entró, o cómo entrar. */
function renderAuthBar() {
  const el = $('authbar'); if (!el) return;
  // Basta con la sesión: hasta que el servidor dice de quién es, «Ingresar» sería mentira.
  const conSesion = Boolean(auth.user || auth.token);
  const hueco = $('consumo-slot');
  if (hueco) hueco.innerHTML = conSesion ? consumoDelPlan() : '';
  if (conSesion) {
    const quien = auth.user?.name || (auth.user?.email || '').split('@')[0];
    const plan = auth.account?.plan === 'pro' ? '<span class="auth-plan">Pro</span>' : '';
    el.innerHTML = `<a class="cuenta-enlace es-icono" href="/cuenta"${quien ? ` title="${esc(quien)}"` : ''}>${icono('persona')}<span>Tu cuenta</span>${plan}</a>`;
  } else {
    // En la demo no hay sesión que iniciar: el servidor ya trata a cualquiera como suscriptor.
    const planes = '<a class="cuenta-enlace solo-computador" href="/planes">Planes</a>';
    el.innerHTML = window.__radarModoDemo ? planes : `${planes}
      <a class="cuenta-enlace auth-link" href="/login#ingresar">Ingresar</a>
      <a class="boton boton-dorado boton-chico solo-computador" href="/login">Crear cuenta gratis</a>`;
  }
  aplicarVisibilidadDeCuenta();
  updateFavCount();
}

/**
 * «Aprende con Andrés Giraldo»: el puente entre la herramienta y lo que enseña.
 *
 * Tres destinos, y el orden importa: primero por tu cuenta, luego acompañado.
 * Es de menos a más compromiso, que es como decide quien todavía está mirando.
 *
 * Nace oculto y solo aparece si hay al menos un destino configurado. Igual que
 * el botón de comunidad: un menú que se abre y no ofrece nada es peor que no
 * tener menú, y así cambiar una landing es cambiar una variable, no desplegar.
 */
function montarMenuDeFormacion(config) {
  const wrap = $('aprende-wrap');
  const panel = $('aprende-menu');
  const btn = $('aprende-btn');
  if (!wrap || !panel || !btn) return;

  // Los nombres son los que usan las propias landings, y el pie dice el FORMATO,
  // que es lo único que de verdad separa a las tres.
  //
  // «3 a 1» NO es una mentoría en grupo, que fue lo que supuse. Son TRES sesiones
  // privadas de 90 minutos, una a una — el 3 son las sesiones, no las personas.
  // Lo dice la propia landing: «Tres (3) Sesiones Privadas de 90 Minutos En vivo,
  // 1 a 1». El nombre invita a leerlo como «tres personas con un mentor», así que
  // el pie tiene que desmentirlo, no repetirlo.
  //
  // Y la de «1 a 1» tampoco era exacta: se llama Sesión de Despegue y es UNA
  // sesión. Decir «con Andrés, a solas» no la distinguía de la otra, que también
  // es a solas. Lo que las separa es cuántas sesiones son.
  const opciones = [
    ['kitUrl', 'Kit de inicio', 'El método, por tu cuenta'],
    ['mentoria1a1Url', 'Sesión de Despegue', 'Una sesión 1 a 1 con Andrés'],
    ['mentoria3a1Url', 'Mentoría de Transformación', 'Tres sesiones 1 a 1 de 90 minutos'],
  ].filter(([clave]) => typeof config[clave] === 'string' && config[clave]);

  // Sin destinos, la marca se queda como marca: visible, sin menú y sin
  // pretender que se puede pulsar. Con destinos, el botón la sustituye.
  if (!opciones.length) return;
  const marca = $('aprende-marca');
  if (marca) marca.hidden = true;
  btn.hidden = false;
  panel.innerHTML = opciones.map(([clave, titulo, pie]) => (
    `<a href="${esc(config[clave])}" target="_blank" rel="noopener noreferrer">${titulo}<small>${pie}</small></a>`)).join('');
  conectarDesplegable(btn, panel);
}

/** Abrir, cerrar con Escape o con un clic fuera, y devolver el foco al botón. */
function conectarDesplegable(btn, panel) {
  if (!btn || !panel) return;
  const cerrar = () => {
    if (panel.hidden) return;
    panel.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
  };
  btn.addEventListener('click', () => {
    const abierto = !panel.hidden;
    panel.hidden = abierto;
    btn.setAttribute('aria-expanded', String(!abierto));
    // El foco entra al menú al abrirlo: si no, tabular desde el botón se lleva a
    // quien navega con teclado al contenido de la página, por detrás del panel.
    if (!abierto) panel.querySelector('a, button')?.focus();
  });
  // SIN `stopPropagation` en el botón, y con el botón excluido aquí.
  //
  // Llevaba `stopPropagation`, que funcionaba mientras hubo un solo desplegable
  // en la barra. Con dos —cuenta y formación— el clic sobre el botón de uno
  // dejaba de llegar a `document`, así que el oyente del OTRO no se enteraba y su
  // panel se quedaba abierto: los dos desplegados a la vez, solapándose.
  //
  // Dejando pasar el clic, cada panel decide por sí mismo: se cierra salvo que el
  // clic haya sido dentro de él o sobre su propio botón. El botón se excluye aquí
  // porque su oyente ya corrió —los eventos burbujean de dentro afuera— y volver
  // a cerrarlo desharía la apertura que acaba de hacer.
  document.addEventListener('click', (e) => {
    if (panel.contains(e.target) || btn.contains(e.target)) return;
    cerrar();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || panel.hidden) return;
    cerrar();
    btn.focus();
  });
}

/**
 * Esconde de la interfaz lo que solo tiene sentido con cuenta.
 *
 * Guardados y la personalización del Radar quedan fuera para un visitante sin
 * registrar. No es una restricción comercial —explorar sigue siendo libre— sino
 * de coherencia: unos favoritos que viven en el navegador se pierden al cambiar
 * de dispositivo, y unas preferencias sin cuenta no pueden alimentar las alertas
 * por correo porque no hay a quién escribirle. Ofrecerlos antes de tiempo es
 * prometer una continuidad que el producto no puede cumplir.
 *
 * La pestaña de Guardados se oculta junto con el corazón de las tarjetas: dejar
 * uno sin el otro sería dar un botón de guardar que no lleva a ninguna parte.
 */
function aplicarVisibilidadDeCuenta() {
  const conCuenta = !!auth.token;
  document.body.classList.toggle('sin-cuenta', !conCuenta);
  const guardados = document.querySelector('.tab-btn[data-tab="guardados"]');
  if (guardados) guardados.hidden = !conCuenta;
  // Si estaba mirando Guardados y cierra sesión, se le devuelve a la portada en
  // vez de dejarlo en una pestaña que ya no existe.
  if (!conCuenta && state.tab === 'guardados') {
    document.querySelector('.tab-btn[data-tab="home"]')?.click();
  }
}
function updateFavCount() { const c = $('c-guardados'); if (c) c.textContent = favSet.size; }
/** Va por encima de todo, también de una ventana abierta: por eso es un `popover`. */
function showToast(message) {
  const toast = $('toast');
  if (!toast) return;
  window.clearTimeout(showToast.timer);
  toast.textContent = message;
  toast.hidePopover?.();
  toast.showPopover?.();
  toast.classList.add('show');
  showToast.timer = window.setTimeout(() => { toast.classList.remove('show'); toast.hidePopover?.(); }, 3200);
}
const CORAZON = '<svg class="corazon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.6 4.2 12.9a5.1 5.1 0 0 1 7.2-7.2l.6.6.6-.6a5.1 5.1 0 0 1 7.2 7.2L12 20.6Z"/></svg>';
function favBtn(kind, id) {
  const on = favSet.has(favKey(kind, id));
  const label = on ? 'Quitar de guardados' : 'Guardar inmueble';
  return `<button class="fav-btn${on ? ' on' : ''}" type="button" data-fav="${esc(favKey(kind, id))}" data-fav-kind="${esc(kind)}" data-fav-id="${esc(id)}" title="${label}" aria-label="${label}">${CORAZON}</button>`;
}
function modalFavBtn(kind, id) {
  const on = favSet.has(favKey(kind, id));
  return `<button class="modal-fav fav-btn ${on ? 'on' : ''}" data-fav="${esc(favKey(kind, id))}" data-fav-kind="${esc(kind)}" data-fav-id="${esc(id)}">${ic('heart')}<span>${on ? 'Guardado' : 'Guardar'}</span></button>`;
}
function paintFavs() {
  document.querySelectorAll('.fav-btn[data-fav]').forEach((b) => {
    const on = favSet.has(b.dataset.fav);
    b.classList.toggle('on', on);
    b.title = on ? 'Quitar de guardados' : 'Guardar inmueble';
    b.setAttribute('aria-label', on ? 'Quitar de guardados' : 'Guardar inmueble');
    const lbl = b.querySelector('span');
    if (lbl) lbl.textContent = on ? 'Guardado' : 'Guardar';
  });
}
window.__toggleFav = async function (ev, kind, id) {
  ev.stopPropagation(); ev.preventDefault();
  const clave = favKey(kind, id);
  const yaVaUno = deCamino.get(clave);
  deCamino.set(clave, { kind, id, quiere: !favSet.has(clave), mandado: false });
  pintarCorazones(); // Se enciende al tocarlo.
  // Dos a la vez podrían llegar cambiados: el que ya va mira, al volver, cómo se quiere ahora.
  if (!yaVaUno) await llevarCorazon(clave);
};
const mandarCorazon = ({ kind, id, quiere }) => pedirALaCuenta('/api/favorites/toggle', { kind, id, favorited: quiere });
const sinMandar = ({ mandado }) => !mandado;
async function llevarCorazon(clave) {
  let fallo = null;
  let algunoFallo = false;
  let algunoSalio = false;
  let sigueDentro = true;
  // Si se tocó otra vez mientras iba se manda también, haya salido bien o mal: es lo último que quiso.
  while (sigueDentro && sinMandar(deCamino.get(clave))) {
    const este = deCamino.get(clave);
    deCamino.set(clave, { ...este, mandado: true });
    try {
      const datos = await mandarCorazon(este);
      fallo = null;
      sigueDentro = !!datos;
      if (!datos) continue;
      algunoSalio = true;
      marcar(corazones, clave, datos.favorited);
      confirmados = [...confirmados, [clave, datos.favorited]];
    } catch (error) {
      fallo = error;
      algunoFallo = true;
    }
  }
  deCamino.delete(clave);
  pintarCorazones();
  if (!sigueDentro) return;
  if (fallo) contarQueNoSalio(fallo); // Apagarse sin decir nada parecía que el corazón no funcionaba.
  else if (algunoFallo) releerLaCuenta(); // El que falló puede guardarse después del que salió.
  if (algunoSalio && state.tab === 'guardados') void loadGuardados();
}
// Quien se arrepiente y cierra la pestaña: el que iba ya no vuelve a mirar. Si la página se recupera
// tal como estaba, se manda otra vez y no cambia nada.
window.addEventListener('pagehide', () => {
  [...deCamino.values()].filter(sinMandar).forEach((uno) => mandarCorazon(uno).catch(() => {}));
});
document.addEventListener('click', (event) => {
  const target = event.target instanceof Element ? event.target.closest('.fav-btn[data-fav-kind]') : null;
  if (!target) return;
  window.__toggleFav(event, target.dataset.favKind, target.dataset.favId);
});

// ---------- Freemium (captura de email) ----------
// Anónimo: ve la grilla y datos básicos de la ficha, pero dirección exacta,
// datos del proceso, descripción completa y análisis con IA quedan bloqueados.
// Registrado: 20 fichas de oportunidad al mes (server/cupo.ts). Suscrito: todo.
//
// El muro NO se dispara por número de vistas. Se decide en el servidor por la
// CATEGORÍA del Índice CRECE de cada ficha (server/acceso.ts) más el cupo mensual,
// que es más difícil de burlar: contar vistas en el navegador se salta borrando
// `localStorage`, y además hacía que los datos de pago viajaran igual al cliente.
// El registro de vistas se conserva solo como señal de uso, no como puerta.
function viewedIds() {
  try { return new Set(JSON.parse(localStorage.getItem('radar_viewed') || '[]')); } catch { return new Set(); }
}
function recordView(id) {
  const s = viewedIds(); s.add(id);
  try { localStorage.setItem('radar_viewed', JSON.stringify([...s].slice(-100))); } catch (e) {}
}
/**
 * Antes había un cupo de 5 fichas por visitante. La spec lo reemplazó: el acceso
 * ya no se mide por cantidad sino por la CATEGORÍA del Índice CRECE, y lo decide
 * el servidor (las fichas de pago llegan ya sin dirección ni enlace). Aquí solo
 * queda el registro de vistas, que sigue sirviendo para la analítica.
 */
function gateFicha(id) {
  if (!auth.token) recordView(id);
  return true;
}
/**
 * Lo que hay detrás del muro, con el precio dicho.
 *
 * El botón decía «Desbloquear» en los tres bloques por igual —análisis, datos
 * del proceso, descripción— sin distinguir si hacía falta una cuenta gratuita o
 * el plan de pago, y sin decir cuánto cupo le queda a quien ya tiene cuenta. Tres
 * botones idénticos que llevan a sitios distintos enseñan a no leerlos.
 *
 * Ahora el botón nombra el paso siguiente y, cuando hay cuenta, se dice cuántas
 * fichas quedan del mes: es el dato que decide si abrir esta o guardarla para
 * después, y hasta ahora solo aparecía cuando ya se había agotado.
 */
function lockBox(label, sub) {
  const cupo = auth.account?.cupo;
  const conCuenta = !!auth.token;
  const restantes = Number(cupo?.restantes);
  const ilimitado = cupo?.ilimitado === true;

  const destino = conCuenta ? '/planes' : '/login';
  const accion = conCuenta
    ? (ilimitado || restantes > 0 ? 'Abrir con tu cupo' : 'Ver el plan sin límite')
    : 'Crear cuenta gratis';
  // El recordatorio del cupo solo tiene sentido para quien lo tiene y no es
  // ilimitado. A quien no ha entrado se le ofrece la cuenta, no un contador que
  // todavía no es suyo.
  const pie = conCuenta && !ilimitado && Number.isFinite(restantes)
    ? `<span class="lock-cupo">Te quedan ${restantes} de ${CUPO_FREE_MENSUAL} fichas este mes</span>`
    : '';
  return `<div class="section"><a class="lockbox" href="${destino}">
    <span class="lock-ic">${ic('lock')}</span>
    <div class="lock-txt"><strong>${esc(label)}</strong><span>${esc(sub || 'Crea tu cuenta gratis para verlo')}</span>${pie}</div>
    <span class="lock-cta">${esc(accion)}</span>
  </a></div>`;
}
function showRegisterWall(count) {
  gImgs = [];
  const total = STATS ? STATS.portal_opps.toLocaleString('es-CO') : 'miles de';
  $('modal-content').innerHTML = `<div class="wall">
    <figure class="wall-art">
      <img src="/img/wall-radar.jpg" alt="Vista aérea de un barrio en penumbra donde un barrido de radar ilumina unas pocas propiedades" width="900" height="1350">
      <figcaption>El radar revisa el barrio entero y solo señala las pocas que están bajo el precio de su zona.</figcaption>
    </figure>
    <div class="wall-body">
      <span class="wall-eyebrow">${ic('lock')} Límite gratuito</span>
      <h2>Ya viste ${count} oportunidades</h2>
      <p>Crea tu cuenta <strong>gratis</strong> y abre ${CUPO_FREE_MENSUAL} fichas completas cada mes, de las ${total} que el radar tiene marcadas hoy.</p>
      <ul class="wall-list">
        <li>${ic('check')} ${CUPO_FREE_MENSUAL} fichas completas al mes, con dirección y fotos</li>
        <li>${ic('check')} Análisis con IA contra los comparables del barrio</li>
        <li>${ic('check')} Guarda tus favoritas y vuelve a ellas</li>
      </ul>
      <a class="wall-cta" href="/login">Crear cuenta gratis</a>
      <a class="wall-alt" href="/login">Ya tengo cuenta · Iniciar sesión</a>
    </div>
  </div>`;
  showModal('muro');
}

// ---------- Onboarding ----------
/**
 * Tutorial de bienvenida.
 *
 * Reusa `#modal` con el mismo molde que `showRegisterWall`: vaciar `gImgs` para
 * neutralizar la galería, inyectar el bloque y llamar a `showModal()`. Así hereda
 * gratis el foco inicial, la trampa de Tab, el cierre con ESC y con el fondo, y la
 * devolución del foco al elemento que lo abrió.
 *
 * Los videos todavía no existen: `src` vacío pinta un marcador. Para publicarlos
 * basta dejar el archivo en `server/public/radar/` y poner su ruta aquí — no hay
 * que tocar nada más.
 */
/** Las estrellas como letras, para donde no cabe un dibujo: la opción de un desplegable. */
const estrellasEnTexto = ({ estrellas, huecas }) => '★'.repeat(estrellas) + '☆'.repeat(huecas);

/**
 * La valoración con estrellas, en la ficha y arriba.
 *
 * Estaba solo en la tarjeta del listado, así que al abrir la ficha desaparecía
 * justo la única cosa que el producto afirma sobre ese inmueble. El cliente lo
 * pidió dos veces: «me harían falta las estrellas» y «eso es lo que realmente aquí
 * se vende, esto se sube».
 *
 * NO se muestra el Índice CRECE numérico. Es interno —«el índice es un índice, es
 * interno»— y un 0,62 no significa nada para quien mira; las estrellas y el nombre
 * de la categoría sí.
 */
/**
 * Contra QUÉ se midió ese porcentaje, según hasta dónde tuvo que abrirse el motor.
 *
 * El sello decía siempre «de su sector», también cuando la comparación había sido
 * contra la ciudad entera —4.271 fichas activas están en ese caso—. Es la misma
 * frase de la portada (`server/destacados.ts`), que sí distingue los tres niveles,
 * y aquí no distinguía ninguno: la ficha prometía una precisión de barrio que el
 * dato no tiene, y unas líneas más abajo el propio análisis de mercado la
 * desmentía. Dos afirmaciones opuestas en la misma pantalla es exactamente lo que
 * hace que se deje de creer a las dos.
 */
function referenciaDeNivel(nivel) {
  if (nivel === 'ciudad') return 'de los precios de su ciudad';
  if (nivel === 'zona_ampliada') return 'de los precios de su zona';
  return 'de los precios de su sector';
}

function selloCreceFicha(p) {
  const c = TABLA_CRECE.find((t) => t.tier === p.crece_tier);
  if (!c) return '';
  const d = p.discount_pct != null ? Math.round(Number(p.discount_pct)) : null;
  return `<div class="ficha-crece${p.crece_tier === 'oportunidad_fuerte' ? ' es-fuerte' : ''}">
    <span class="fc-estrellas" aria-hidden="true">${estrellasEnTexto(c)}</span>
    <span class="fc-lectura">${esc(c.lectura)}</span>
    ${d != null && d > 0 ? `<span class="fc-desc">${d}% por debajo ${referenciaDeNivel(p.cascada_nivel)}</span>` : ''}
  </div>`;
}

const ONBOARDING_KEY = 'radar_onboarding_v1';

/**
 * Pasos del tutorial, en orden.
 *
 * Cada uno es una tarjeta. Los que llevan `video` muestran el reproductor; los
 * demás, una ilustración de texto. `src` vacío pinta un marcador: para publicar un
 * video basta dejar el archivo en `server/public/radar/` y poner aquí su ruta.
 */
/**
 * El tutorial es un RECORRIDO por la herramienta, no una explicación de ella.
 *
 * Cada paso corresponde a un apartado real y termina con un botón que lleva allí,
 * así que quien lo sigue acaba habiendo visitado el producto entero. La versión
 * anterior explicaba conceptos —«mira el descuento, no el precio»— sin enseñar
 * dónde estaba nada, y el cliente lo describió bien en la reunión: quien llega es
 * alguien que «tal vez nunca haya comprado nada, viene y necesita ubicarse».
 *
 * Las cifras salen de `STATS`, es decir del inventario de hoy. Un tutorial que
 * dice «buscamos en varios portales» es un folleto; uno que dice «108.060 avisos
 * del mercado abierto» está enseñando el producto.
 */
const ONBOARDING_PASOS = [
  {
    etiqueta: 'Bienvenido',
    titulo: 'El Radar compara contra el barrio, no contra el país',
    texto: 'Cada inmueble se mide contra el precio real de ofertas parecidas en su propia zona. Por eso un descuento aquí significa algo: no es una rebaja sobre un promedio nacional que no le sirve a nadie.',
    puntos: [
      'Tres mercados distintos en un mismo lugar: Portales, Inmuebles de banco y Remates judiciales',
      'El Índice CRECE dice cuánto está por debajo de su mercado',
    ],
    video: { src: '', poster: '', pie: 'Qué encuentra el Radar y de dónde salen los inmuebles.' },
  },
  {
    etiqueta: 'Inicio',
    titulo: 'Lo mejor de la semana, ya seleccionado',
    texto: 'La portada trae tres listas —portal, bancos y remates— con lo más destacado de cada fuente. Cada ficha dice por qué está ahí, para que puedas discutir el criterio en vez de creértelo.',
    puntos: ['Se renueva cada semana', 'El orden de los remates es por riesgo jurídico, no por descuento'],
    ir: 'home',
  },
  {
    etiqueta: 'Portales',
    titulo: 'El mercado abierto, filtrado con criterio',
    cifra: (s) => (s?.portal_total ? `${s.portal_total.toLocaleString('es-CO')} avisos` : null),
    texto: 'Todo lo que se publica en el portal inmobiliario, con el descuento calculado contra su propia zona. Aquí es donde filtras por ciudad, barrio, precio, área, habitaciones o estrato.',
    puntos: ['El aviso original trae el contacto de quien vende', 'Es la referencia con la que se miden las otras dos fuentes'],
    ir: 'portal',
  },
  {
    etiqueta: 'Inmuebles de banco',
    titulo: 'Inmuebles que los bancos quieren soltar',
    cifra: (s) => (s?.bancos ? `${s.bancos.toLocaleString('es-CO')} activos` : null),
    // Antes seguía «en Colombia el descuento es más moderado…». Se retiró: adelanta
    // un juicio sobre el descuento que le toca al índice inmueble por inmueble, y
    // puede desmentirlo la propia lista que hay debajo.
    texto: 'Propiedades que los bancos recibieron de clientes que no pudieron pagar su crédito y ahora quieren vender.',
    puntos: ['Puedes filtrar por entidad', 'El estrato no excluye: si el banco no lo reporta, la ficha se muestra igual'],
    ir: 'bancos',
  },
  {
    etiqueta: 'Remates judiciales',
    icono: 'scale',
    // El punto 3 del informe: el mismo hecho, dicho desde el control.
    //
    // Decía «con su riesgo a la vista», y luego «lo que cambia es el riesgo del
    // título», y luego «no garantiza que el inmueble esté sin problemas». Tres
    // de cuatro líneas abrían en negativo antes de que nadie hubiera visto qué
    // hace el Radar con eso, y quien lee decide no entrar en la categoría.
    //
    // No se rebaja ni una advertencia: siguen aquí el título, el alcance parcial
    // y el «un banco demandando no es un seguro». Cambia de qué es la frase. El
    // riesgo deja de ser el sujeto —algo que le pasa a quien compra— y pasa a
    // ser el objeto: algo que se mira, con el expediente delante. Que es
    // exactamente lo que esta pestaña sirve para hacer.
    titulo: 'Subastas judiciales, con el expediente a la vista',
    cifra: (s) => (s?.remates ? `${s.remates.toLocaleString('es-CO')} remates` : null),
    texto: 'Inmuebles que un juez va a rematar, con su fecha de audiencia. La postura mínima la fija el juzgado —suele ser un porcentaje del avalúo—, así que el descuento no distingue: lo que separa una de otra es el estado del título, y de eso te mostramos lo que consta en el proceso.',
    puntos: [
      // «Estado del bien» NO. Es lo que proponía la auditoría, `tour.js` ya lo
      // rechazó por escrito —«no es ningún campo que tengamos: prometer en el
      // tutorial un dato que la ficha no da es peor que un copy largo»—, y aquí
      // volvió a colarse. Los cuatro que quedan sí están en «Datos del proceso»,
      // uno por uno, y la matrícula es justamente la que abre el estudio de
      // títulos, que es lo que hay que verificar de verdad.
      'Cada ficha te dice qué verificar antes de participar: juzgado, radicado, demandante y matrícula inmobiliaria',
      // Se retira «título más limpio». Que demande un banco es una señal, no un
      // seguro, y prometerlo aquí rebaja la cautela justo en la categoría donde
      // más falta hace. Es la misma corrección que ya se hizo en la portada.
      'Que el demandante sea un banco es una señal a favor, no una garantía: se verifica igual',
      'Si solo se remata una parte del bien, la ficha lo avisa en amarillo',
    ],
    ir: 'remates',
  },
  {
    etiqueta: 'Tu cuenta',
    titulo: 'Guarda, compara y vuelve',
    texto: `Explorar es libre y sin cuenta. Con una cuenta gratuita abres ${CUPO_FREE_MENSUAL} fichas completas al mes —dirección, fotos, comparables y análisis— y las que abres quedan abiertas.`,
    puntos: [
      'Guarda con el corazón y vuelve desde Guardados',
      'Alertas semanales por correo de lo que aparezca en tu zona',
    ],
    video: { src: '', poster: '', pie: 'Cómo leer una ficha completa y qué revisar antes de decidir.' },
  },
];

/** Paso que se está mostrando. Vive aquí y no en el DOM para poder volver atrás. */
let onboardingPaso = 0;

function onboardingMedia(paso) {
  if (!paso.video) return '';
  const cuerpo = paso.video.src
    ? `<video class="ob-video-player" controls preload="metadata"${paso.video.poster ? ` poster="${esc(paso.video.poster)}"` : ''}>
         <source src="${esc(paso.video.src)}" type="video/mp4">
         Tu navegador no puede reproducir este video.
       </video>`
    : `<div class="ob-video-pendiente">${ic('clock')}<span>Video en preparación</span></div>`;
  return `<figure class="ob-media">${cuerpo}<figcaption>${esc(paso.video.pie)}</figcaption></figure>`;
}

/**
 * Pinta UN paso dentro del diálogo ya abierto.
 *
 * Se repinta solo el interior de la tarjeta, no el diálogo entero: así el modal no
 * se cierra ni parpadea al avanzar, y el foco puede moverse al botón que
 * corresponde sin que el navegador lo pierda entre repintados.
 */
function renderOnboardingPaso() {
  const total = ONBOARDING_PASOS.length;
  const i = Math.min(Math.max(onboardingPaso, 0), total - 1);
  const paso = ONBOARDING_PASOS[i];
  const ultimo = i === total - 1;

  const puntos = paso.puntos
    ? `<ul class="ob-puntos">${paso.puntos.map((x) => `<li>${ic('check')}${esc(x)}</li>`).join('')}</ul>`
    : '';

  // La cifra sale del inventario de hoy. Si las estadísticas aún no han llegado
  // se omite la línea entera: mejor un paso sin número que un número inventado.
  const cifra = typeof paso.cifra === 'function' ? paso.cifra(STATS) : null;

  $('modal-content').innerHTML = `<div class="onboarding">
    <div class="ob-tarjeta">
      <div class="ob-cab">
        <span class="ob-icono">${ic(paso.icono || 'spark')}</span>
        <div class="ob-cab-txt">
          <span class="ob-eyebrow">${esc(paso.etiqueta)}</span>
          ${cifra ? `<span class="ob-cifra">${esc(cifra)} en el Radar hoy</span>` : ''}
        </div>
      </div>
      <h2>${esc(paso.titulo)}</h2>
      ${onboardingMedia(paso)}
      <p class="ob-texto">${esc(paso.texto)}</p>
      ${puntos}
      ${paso.ir ? `<button class="ob-ir" type="button" data-onboarding-ir="${esc(paso.ir)}">${ic('arrow')}Ver esta sección</button>` : ''}
    </div>
    <nav class="ob-nav" aria-label="Avance del tutorial">
      <ol class="ob-puntitos">${ONBOARDING_PASOS.map((p, n) => `<li class="${n === i ? 'is-activo' : n < i ? 'is-visto' : ''}"><span class="sr-only">${esc(p.etiqueta)}: paso ${n + 1} de ${total}</span></li>`).join('')}</ol>
      <div class="ob-botones">
        ${i > 0 ? '<button class="ob-atras" type="button" data-onboarding-atras>Atrás</button>' : '<button class="ob-atras" type="button" data-onboarding-cerrar>Saltar</button>'}
        <button class="ob-cta" type="button" ${ultimo ? 'data-onboarding-cerrar' : 'data-onboarding-siguiente'}>${ultimo ? 'Empezar a explorar' : 'Siguiente'}</button>
      </div>
    </nav>
    <p class="ob-nota">Paso ${i + 1} de ${total}</p>
  </div>`;
}

/** Mueve el foco al botón de avanzar, para poder recorrer el tutorial con Enter. */
function enfocarAvanceOnboarding() {
  requestAnimationFrame(() => document.querySelector('.ob-cta')?.focus({ preventScroll: true }));
}

function abrirOnboarding() {
  gImgs = [];
  onboardingPaso = 0;
  $('modal').setAttribute('aria-label', 'Cómo usar el Radar');
  renderOnboardingPaso();
  showModal('tutorial');
}

function avanzarOnboarding(delta) {
  onboardingPaso = Math.min(Math.max(onboardingPaso + delta, 0), ONBOARDING_PASOS.length - 1);
  renderOnboardingPaso();
  enfocarAvanceOnboarding();
}

/** Marca el tutorial como visto para que no vuelva a salir solo. */
function marcarOnboardingVisto() {
  try { localStorage.setItem(ONBOARDING_KEY, '1'); } catch { /* modo privado */ }
}

/** Lo que cabe en la barra, de lo más usado a lo menos: sin sitio, el filtro está en la ventana. */
const CABE_EN_LA_BARRA = ['(min-width: 761px)', '(min-width: 921px)', '(min-width: 1081px)'].map((q) => window.matchMedia(q));
/** Abre o cierra la ventana con todos los filtros. */
function setFiltersOpen(open) {
  const ventana = $('filters-panel');
  if (ventana.open === open) return;
  if (open) ventana.showModal();
  else ventana.close();
  $('filters-toggle').setAttribute('aria-expanded', String(open));
}
$('filters-panel').addEventListener('close', () => $('filters-toggle').setAttribute('aria-expanded', 'false'));
// Una ventana se cierra con su botón o tocando fuera. Con Escape la cierra el navegador.
document.addEventListener('click', (e) => {
  const ventana = e.target.closest?.('dialog');
  if (ventana && (e.target === ventana || e.target.closest('[data-cerrar-ventana]'))) ventana.close();
});
/** Cuántos filtros hay puestos. El orden no cuenta: no quita ninguna ficha. */
const filtrosPuestos = () => Object.entries(readFilters()).filter(([key, value]) => key !== 'order' && value).length;

function updateFilterCount() {
  const badge = $('filter-count');
  if (!badge) return;
  // El número dice cuántos hay dentro de la ventana: los de la barra ya se ven.
  const precioEnLaBarra = Boolean(document.querySelector('#filtros-barra #precio-rapido'));
  const dentro = [...document.querySelectorAll('#filtros-campos .f')].filter((f) => (
    [...f.querySelectorAll('[id^="f-"]')].some((el) => el.value && !(precioEnLaBarra && /^f-(price|bid)/.test(el.id))))).length;
  badge.textContent = String(dentro);
  badge.hidden = dentro === 0;
  $('clear').hidden = filtrosPuestos() === 0;
  document.querySelectorAll('#filters .f').forEach((f) => {
    f.classList.toggle('es-puesto', [...f.querySelectorAll('[id^="f-"]')].some((el) => el.value));
  });
  ponerPrecioRapido();
}
/** Un botón por cada filtro puesto. Con la lista vacía, quitar uno es lo que la llena. */
function filtrosParaQuitar() {
  const sinNota = (texto) => texto.replace(/ \(.*\)$/, '');
  const leer = (el) => {
    const valor = el.tagName === 'SELECT' ? sinNota(el.selectedOptions[0].textContent) : el.value;
    const lado = el.id.endsWith('Max') ? 'hasta ' : el.tagName === 'INPUT' || el.id === 'f-stratumMin' ? 'desde ' : '';
    return lado + (/^f-(price|bid)/.test(el.id) ? enMillones(valor) : valor);
  };
  const botones = [...document.querySelectorAll('#filters .f[data-turno]')].map((f) => {
    const puestos = [...f.querySelectorAll('[id^="f-"]')].filter((el) => el.value);
    if (!puestos.length) return '';
    const texto = esc(`${sinNota(f.querySelector('label').textContent)}: ${puestos.map(leer).join(' ')}`);
    return `<button class="boton boton-linea boton-chico" type="button" data-quita-filtro="${puestos.map((el) => el.id).join(' ')}" `
      + `aria-label="Quitar ${texto}">${texto}${icono('cerrar')}</button>`;
  }).filter(Boolean);
  const todos = '<button class="enlace" type="button" data-quitar-filtros>Quitar todos</button>';
  return botones.join('') + (botones.length > 1 ? todos : '');
}
document.addEventListener('click', (e) => {
  const boton = e.target.closest?.('[data-quita-filtro]');
  if (!boton) return;
  ponerFiltros(new Map(boton.dataset.quitaFiltro.split(' ').map((id) => [id, ''])));
  $('results').focus({ preventScroll: true });
  load(1);
});

function setResultText(text) { $('count').textContent = text; }

/** Qué dice arriba cada listado. */
const CABECERAS = {
  portal: ['Portales', 'Avisos publicados por inmobiliarias y propietarios.'],
  bancos: ['Inmuebles de banco', 'Los bancos los recibieron de clientes que no pudieron pagar su crédito, y ahora los venden.'],
  remates: ['Remates judiciales', 'Subastas ante un juez. La postura mínima, lo menos que puedes ofrecer, la fija el juzgado. Para participar se consigna antes un depósito, la caución.'],
  todas: ['Resultados en todas las fuentes', 'Portales, inmuebles de banco y remates judiciales en una sola lista.'],
  guardados: ['Guardados', 'Los inmuebles que guardaste. Los tienes en cualquier dispositivo con tu cuenta.'],
};

/** Inicio y los listados no conviven: se ve uno o el otro. El buscador grande es solo de Inicio. */
function aplicarVistaDePestana() {
  const enHome = state.tab === 'home';
  const home = $('home');
  const workspace = $('search-workspace');
  const buscador = $('buscador');
  if (home) home.hidden = !enHome;
  if (workspace) workspace.hidden = enHome;
  if (buscador) buscador.hidden = !enHome;
  const salto = $('skip-link');
  if (salto) {
    salto.setAttribute('href', enHome ? '#home' : '#results');
    salto.textContent = enHome ? 'Saltar al contenido' : 'Saltar a los resultados';
  }
  const [titulo, linea] = CABECERAS[state.tab] ?? ['', ''];
  $('listado-titulo').textContent = titulo;
  $('listado-intro').textContent = linea;
  $('listado-cab').classList.toggle('es-remates', state.tab === 'remates');
  ponerVista();
}

/* ── Fotos o lista ── */

const VISTAS_KEY = 'radar_vista_v1';
/** Los bancos casi nunca mandan foto, y lo guardado se compara: ahí la lista sirve más. */
const VISTA_INICIAL = { bancos: 'lista', guardados: 'lista' };
/** Un remate no se compara con un precio medio: se ordena por lo que falta para la audiencia. */
function vistaElegida() {
  if (state.tab === 'remates') return 'dias';
  const elegida = state.tab === 'guardados' ? null : readStoredJson(VISTAS_KEY, {})[state.tab];
  return ['fotos', 'lista'].includes(elegida) ? elegida : VISTA_INICIAL[state.tab] ?? 'fotos';
}
const CLASES_DE_VISTA = { fotos: 'cards-grid', lista: 'tablero', dias: 'tablero es-dias' };
/** Cómo se ve una caja de resultados, por su clase: la tarjeta que se refresca sale igual que sus vecinas. */
const vistaDe = (caja) => (caja.classList.contains('es-dias') ? 'dias' : caja.classList.contains('tablero') ? 'lista' : 'fotos');

function ponerVista() {
  const vista = vistaElegida();
  $('grid').className = CLASES_DE_VISTA[vista];
  const seElige = vista !== 'dias';
  $('vistas').hidden = !seElige;
  document.querySelectorAll('[name="vista"]').forEach((radio) => { radio.checked = radio.value === vista; });
  const boton = $('vista-una');
  boton.hidden = !seElige;
  boton.innerHTML = icono(vista === 'fotos' ? 'lista' : 'fotos');
  boton.setAttribute('aria-label', vista === 'fotos' ? 'Ver en lista' : 'Ver con fotos');
}
function cambiarVista(vista) {
  writeStoredJson(VISTAS_KEY, { ...readStoredJson(VISTAS_KEY, {}), [state.tab]: vista });
  ponerVista();
  if (!state.loading) pintarFichas(state.fichas);
}
$('vistas').addEventListener('change', (e) => cambiarVista(e.target.value));
$('vista-una').addEventListener('click', () => cambiarVista(vistaElegida() === 'fotos' ? 'lista' : 'fotos'));

/** Lo que el panel tiene puesto ahora mismo, por control. */
function valoresDelPanel() {
  const puestos = new Map();
  document.querySelectorAll('#filters [id^="f-"]').forEach((el) => {
    if (el.value) puestos.set(el.id, el.value);
  });
  return puestos;
}

/** Vacía los campos. La barra, la ventana y sus botones se quedan. */
function vaciarFiltros() {
  ['filtros-barra', 'filtros-orden', 'filtros-campos'].forEach((id) => { $(id).innerHTML = ''; });
}

/**
 * Pinta los filtros de la sección, enteros y sin nada elegido.
 *
 * Salen al momento: lo que viene de la base llega después (ver `traerListas`). Si el panel esperara a
 * esas listas y la búsqueda al panel, con la base lenta lo elegido se perdería sin un control donde quedarse.
 */
function buildFilters() {
  const { tab } = state;
  // Inicio y Guardados no filtran nada.
  const conFiltros = tab !== 'guardados' && tab !== 'home';
  document.querySelector('.controls').hidden = !conFiltros;
  // Lo que se estaba escribiendo no se busca aparte: va en la búsqueda que sale ahora.
  window.clearTimeout(buildFilters.inputTimer);
  entradaEnPortales = null;
  vaciarFiltros();
  if (conFiltros) {
    $('filtros-orden').innerHTML = `<label for="f-order">Orden</label><select id="f-order">`
      + `${ORDERS[tab].map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>`;
    $('filtros-campos').innerHTML = htmlDeFiltros(tab);
    repartirFiltros();
  }
  document.querySelectorAll('#filters [id^="f-"]').forEach((el) => {
    const seEscribe = el.tagName === 'INPUT';
    el.addEventListener(seEscribe ? 'input' : 'change', () => {
      entradaEnPortales = null;
      if (el.id === 'f-city') quitarBarrio();
      updateFilterCount();
      if (!seEscribe) { load(1); return; }
      window.clearTimeout(buildFilters.inputTimer);
      buildFilters.inputTimer = window.setTimeout(() => load(1), 320);
    });
  });
  traerListas($('filters'), tab);
  mostrarMisFichas();
  updateFilterCount();
}

/** Cada filtro, en la barra si cabe y si no en la ventana. Es el mismo control: conserva lo elegido. */
function repartirFiltros() {
  const barra = $('filtros-barra');
  const ventana = $('filtros-campos');
  [...document.querySelectorAll('#filters .f[data-turno]')]
    .sort((a, b) => a.dataset.turno - b.dataset.turno)
    .forEach((f) => (CABE_EN_LA_BARRA[f.dataset.barra]?.matches ? barra : ventana).append(f));
}
CABE_EN_LA_BARRA.forEach((q) => q.addEventListener('change', () => { repartirFiltros(); updateFilterCount(); }));

/** Un campo. `barra`: desde qué ancho de `CABE_EN_LA_BARRA` sale en la barra; sin él, siempre en la ventana. */
const campo = ({ id = '', barra = '', clase = '', oculto = false }, contenido) => (
  `<div class="f${clase ? ` ${clase}` : ''}"${id && ` id="${id}"`} data-barra="${barra}"${oculto ? ' hidden' : ''}>${contenido}</div>`);

function htmlDeFiltros(tab) {
  const remates = tab === 'remates';
  const deDinero = remates ? ['bid', 'Postura'] : ['price', 'Precio'];
  const opcionesTier = TABLA_CRECE.map((t) => (
    `<option value="${t.tier}">${`${estrellasEnTexto(t)} ${esc(t.lectura)}`.trim()}</option>`)).join('');
  const campos = [
    fLista('city', 'Ciudad', 'ciudades', 'Todas las ciudades', 0),
    fLista('type', 'Tipo', 'tipos', 'Todos los tipos', 0),
    fPrecioRapido(deDinero[1]),
    // Las categorías de la tabla maestra y nada más: un atajo que se solape con ellas obliga a adivinar.
    !remates && campo({ barra: 2 }, `<label for="f-opp">Valoración</label><select id="f-opp">`
      + `<option value="">Cualquier valoración</option>${opcionesTier}</select>`),
    tab === 'bancos' && fLista('bank', 'Banco', 'bancos', 'Todos los bancos', 2),
    remates && fLista('bank', 'Demandante (banco)', 'demandantes', 'Todos los demandantes', 2),
    tab === 'portal' && fLista('zone', 'Barrio', 'barrios', 'Todos los barrios'),
    fRange(deDinero[0], `${deDinero[1]} (millones)`),
    !remates && fRange('area', 'Área (m²)'),
    !remates && campo({}, `<label for="f-bedroomsMin">Habitaciones</label><select id="f-bedroomsMin"><option value="">Cualquier número</option>`
      + `<option value="1">1 o más</option><option value="2">2 o más</option><option value="3">3 o más</option><option value="4">4 o más</option></select>`),
    tab === 'portal' && fStratum(),
    !remates && campo({ id: 'mis-fichas', oculto: true }, `<label for="f-desbloqueadas">Las que ya abriste</label>`
      + `<select id="f-desbloqueadas"><option value="">Todas</option><option value="1">Solo las que ya abrí</option></select>`),
  ].filter(Boolean);
  return campos.map((html, turno) => html.replace('<div class="f', `<div data-turno="${turno}" class="f`)).join('');
}

/**
 * El tope de precio en la barra, con un toque. No es otro filtro: escribe en el de verdad, que está en la
 * ventana con su desde y su hasta, y enseña lo que ese tenga.
 */
const TOPES_MILLONES = [150, 200, 300, 500, 800, 1200];
const enMillones = (n) => `$${Number(n).toLocaleString('es-CO')} ${Number(n) === 1 ? 'millón' : 'millones'}`;
const fPrecioRapido = (que) => campo({ barra: 1, clase: 'f-rapido' }, `<label for="precio-rapido">${que}</label><select id="precio-rapido"></select>`);
const campoDelTope = () => $('f-priceMax') ?? $('f-bidMax');
function ponerPrecioRapido() {
  const sel = $('precio-rapido');
  const tope = campoDelTope();
  if (!sel || !tope) return;
  const hasta = Number(tope.value) > 0 ? Number(tope.value) : 0;
  const desde = Number($(tope.id.replace('Max', 'Min')).value) || 0;
  const opciones = [...new Set([...TOPES_MILLONES, hasta])].filter(Boolean).sort((a, b) => a - b);
  const cualquiera = desde > 0 ? `Desde ${enMillones(desde)}` : tope.id === 'f-bidMax' ? 'Cualquier postura' : 'Cualquier precio';
  sel.innerHTML = `<option value="">${cualquiera}</option>${opciones.map((n) => `<option value="${n}">Hasta ${enMillones(n)}</option>`).join('')}`;
  sel.value = hasta ? String(hasta) : '';
  sel.closest('.f').classList.toggle('es-puesto', hasta > 0 || desde > 0);
}
$('filters').addEventListener('change', (e) => {
  if (e.target.id !== 'precio-rapido') return;
  ponerFiltros(new Map([[campoDelTope().id, e.target.value]]));
  load(1);
});

/** Un desplegable cuyas opciones trae `traerListas`. Mientras no las tiene, dice qué falta. */
function fLista(key, label, lista, todas, barra) {
  return campo({ barra }, `<label for="f-${key}">${label}</label><select id="f-${key}" data-lista="${lista}" data-todas="${todas}"></select>`);
}
function fRange(key, label) {
  return campo({}, `<label for="f-${key}Min">${label}</label><div class="f-range">
    <input type="number" inputmode="numeric" id="f-${key}Min" min="0" placeholder="Desde" aria-label="${esc(label)}, desde">
    <input type="number" inputmode="numeric" id="f-${key}Max" min="0" placeholder="Hasta" aria-label="${esc(label)}, hasta"></div>`);
}
function fStratum() {
  const opts = [1, 2, 3, 4, 5, 6].map((v) => `<option value="${v}">${v}</option>`).join('');
  return campo({}, `<label for="f-stratumMin">Estrato</label><div class="f-range">
    <select id="f-stratumMin" aria-label="Estrato, desde"><option value="">Desde</option>${opts}</select>
    <select id="f-stratumMax" aria-label="Estrato, hasta"><option value="">Hasta</option>${opts}</select></div>`);
}

const facetas = (fuente, ciudad = '') => `/api/facets?source=${fuente}${ciudad && `&city=${encodeURIComponent(ciudad)}`}`;

/**
 * Las listas que vienen de la base: de dónde sale cada una y cómo se lee.
 *
 * Las usan los desplegables que dicen `data-lista`, en el panel y en la caja de la portada. Cada
 * fuente tiene las suyas: hay remates en municipios donde el portal no publica nada, y al revés.
 */
const LISTAS = {
  ciudades: { ruta: (fuente) => facetas(fuente), opciones: ({ cities = [] }) => cities.map((c) => [c, nombreCiudad(c)]) },
  tipos: { ruta: (fuente) => facetas(fuente), opciones: ({ types = [] }) => types.map((t) => [t, typeLbl(t)]) },
  // Los de UNA ciudad. Los de las 77 juntas no acotan nada: salían barrios de Pereira y de Bogotá en
  // la misma lista, y elegir uno sin haber dicho la ciudad no significa nada.
  barrios: {
    ruta: () => { const ciudad = $('f-city').value; return ciudad && facetas('portal', ciudad); },
    vacia: 'Sin barrios en esta ciudad',
    opciones: ({ zones = [] }) => zones.map((z) => [z, nombreLugar(z)]),
  },
  // Con cuántas fichas trae cada uno, para que se vea de antemano si acotar merece la pena.
  bancos: { ruta: (fuente) => facetas(fuente), opciones: ({ banks = [] }) => banks.map((b) => [b.source, `${srcLbl(b.source)} (${b.count})`]) },
  demandantes: {
    ruta: () => '/api/remate-banks',
    siempre: [['1', 'Solo bancos (todos)']],
    opciones: ({ banks = [] }) => banks.map((b) => [b.name, `${b.name} (${b.count})`]),
  },
};

/**
 * Lo mismo que las guarda el servidor. El panel se rearma varias veces por visita.
 * Las de Bancos el servidor no las guarda, y aquí solo valen para una visita: ver `activarPestana`.
 */
const LISTA_VALE_MS = 10 * 60_000;
const listasPedidas = new Map();
function pedirLista(ruta) {
  const pedida = listasPedidas.get(ruta);
  if (pedida && Date.now() - pedida.cuando < LISTA_VALE_MS) return pedida.datos;
  const datos = fetch(ruta, { signal: AbortSignal.timeout(25000) })
    .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  listasPedidas.set(ruta, { cuando: Date.now(), datos });
  datos.catch((error) => {
    console.warn('listas:', ruta, error);
    olvidarLista(ruta, datos);
  });
  return datos;
}
/** No la guarda para la próxima vez. Si entre tanto se volvió a pedir, la que vale es la nueva y se queda. */
function olvidarLista(ruta, datos) {
  if (listasPedidas.get(ruta)?.datos === datos) listasPedidas.delete(ruta);
}

/** Cambia las opciones de una lista y deja puesto lo elegido, venga o no en ella. */
function ponerOpciones(sel, primera, opciones = []) {
  const elegido = sel.value;
  const { siempre = [] } = LISTAS[sel.dataset.lista];
  sel.innerHTML = [['', primera], ...siempre, ...opciones]
    .map(([valor, texto]) => `<option value="${esc(valor)}">${esc(texto)}</option>`).join('');
  sel.disabled = sel.options.length < 2;
  if (elegido) restaurarValorDeFiltro(sel.id, elegido);
}

/**
 * Trae las listas que les falten a los desplegables de `raiz`. No falla nunca y nadie la espera.
 *
 * Ayudan a acotar, pero buscar no depende de ellas. Sale con cada búsqueda, así que la siguiente
 * vuelve a pedir la que se haya caído.
 */
function traerListas(raiz, fuente) {
  raiz.querySelectorAll('[data-lista]').forEach((sel) => {
    const { lista, todas } = sel.dataset;
    const { ruta: rutaPara, opciones: opcionesDe, vacia = todas } = LISTAS[lista];
    const ruta = rutaPara(fuente);
    if (sel.dataset.ruta === ruta) return;
    sel.dataset.ruta = ruta;
    if (!ruta) { ponerOpciones(sel, 'Elige una ciudad primero'); return; }
    // Los barrios de otra ciudad sobran ya. Lo demás sirve hasta que llegue lo nuevo.
    if (lista === 'barrios' || !sel.options.length) ponerOpciones(sel, 'Cargando…');
    // Entretanto se puede haber pasado a otra sección, o elegido otra ciudad.
    const sigueHaciendoFalta = () => $(sel.id) === sel && sel.dataset.ruta === ruta;
    const pedida = pedirLista(ruta);
    pedida.then((datos) => {
      const opciones = opcionesDe(datos);
      // Una lista vacía no se guarda: la próxima vez puede haber algo.
      if (!opciones.length) olvidarLista(ruta, pedida);
      if (!sigueHaciendoFalta()) return;
      ponerOpciones(sel, opciones.length ? todas : vacia, opciones);
      if (sel.id === 'f-city') ponerCiudadesDelRadar();
    }).catch(() => {
      if (!sigueHaciendoFalta()) return;
      ponerOpciones(sel, 'No disponibles');
      delete sel.dataset.ruta;
    });
  });
}

/** El barrio es de UNA ciudad: con «Laureles» puesto se buscaba en Cali, y salía «Sin resultados». */
function quitarBarrio() {
  const barrio = $('f-zone');
  if (barrio) barrio.value = '';
}

/**
 * Enseña «Mis fichas» solo a quien le dice algo: el plan gratuito, que tiene fichas «suyas» que
 * encontrar. Un suscriptor las tiene todas abiertas y un anónimo, ninguna.
 *
 * El plan llega con el primer listado, después que el panel. Por eso el filtro está siempre, aunque
 * no se vea: así un enlace con `mias=1` se busca a la primera. El servidor no lo atiende en los
 * demás planes, y dejarlo puesto sería decir que se está filtrando algo que no se filtra.
 */
function mostrarMisFichas() {
  const caja = $('mis-fichas');
  if (!caja || planDelServidor === null) return;
  caja.hidden = planDelServidor !== 'free';
  const filtro = $('f-desbloqueadas');
  if (!caja.hidden || !filtro.value) return;
  filtro.value = '';
  updateFilterCount();
  sincronizarUrl(state.page);
}

/**
 * Plan que el servidor declaró en la última respuesta.
 *
 * No se deduce de tener sesión: eso ya nos costó que una cuenta gratuita viera
 * los remates de pago enteros. El servidor es la autoridad y aquí solo se lee lo
 * que dijo. `null` mientras no haya hablado.
 */
let planDelServidor = null;
const planActual = () => planDelServidor;

function readFilters() {
  const g = (id) => { const e = $(id); return e && e.value ? e.value : undefined; };
  // Un número negativo no es un filtro: el precio o el área de un inmueble no
  // pueden serlo, y el servidor los descarta. Contarlos como activos hacía que la
  // interfaz dijera «1 filtro» sobre un resultado sin filtrar.
  const gNoNegativo = (id) => {
    const v = g(id);
    return v != null && Number(v) >= 0 ? v : undefined;
  };
  // millones → COP. Un cero NO es un filtro: el servidor lo descarta por falso,
  // pero el contador lo sumaba igual, así que la interfaz decía «1 filtro activo»
  // sobre las 108.060 fichas sin filtrar. Un contador que no cuadra con lo que se
  // ve deja al usuario buscando un filtro invisible que no puede quitar.
  const M = (id) => {
    const n = Number(g(id));
    return Number.isFinite(n) && n > 0 ? String(Math.round(n * 1e6)) : undefined;
  };
  return {
    city: g('f-city'), zone: g('f-zone'), type: g('f-type'),
    priceMin: M('f-priceMin'), priceMax: M('f-priceMax'),
    areaMin: gNoNegativo('f-areaMin'), areaMax: gNoNegativo('f-areaMax'),
    bedroomsMin: gNoNegativo('f-bedroomsMin'), stratumMin: g('f-stratumMin'), stratumMax: g('f-stratumMax'),
    // El desplegable ya solo dice categorías del Índice CRECE, así que su valor
    // ES la categoría. El servidor sigue aceptando el viejo `opp` para no romper
    // enlaces ya compartidos, pero desde aquí no se envía nunca.
    tier: g('f-opp'),
    order: g('f-order'), bank: g('f-bank'),
    bidMin: M('f-bidMin'), bidMax: M('f-bidMax'),
    // El servidor resuelve CUÁLES son: aquí solo se pide el filtro.
    desbloqueadas: g('f-desbloqueadas'),
  };
}
$('filters-toggle').addEventListener('click', () => setFiltersOpen(true));
document.addEventListener('click', (e) => {
  if (!e.target.closest?.('[data-quitar-filtros]')) return;
  buildFilters();
  if (radarPreferences.complete) showToast('Quitamos los filtros. Tu Radar guardado sigue ahí.');
  load(1);
});

// ---------- Mi Radar ----------
function normalizeRadarPreferences(value) {
  if (!value || typeof value !== 'object' || value.complete !== true) return { complete: false };
  return {
    complete: true,
    city: typeof value.city === 'string' ? value.city : '',
    budget: Number.isFinite(Number(value.budget)) ? String(value.budget) : '',
    // Lista O cadena. Desde que se pueden elegir varios tipos, el asistente de
    // preferencias guarda un array —y esta función lo tiraba a la basura por no
    // ser `string`, así que elegir «Casa» y pulsar guardar dejaba «Cualquier
    // tipo» sin decir nada—. Se arrastraba también a las alertas por correo, que
    // leen de aquí: la selección múltiple no llegaba a guardarse nunca.
    // Se acepta la cadena porque es lo que hay en las cuentas de quienes
    // guardaron sus preferencias antes del cambio.
    type: Array.isArray(value.type)
      ? value.type.filter((t) => typeof t === 'string' && t)
      : typeof value.type === 'string' ? value.type : '',
  };
}
/**
 * ¿Ya se aplicó solo el Radar guardado en esta sesión?
 *
 * Se aplicaba en CADA entrada a Portal, y eso convertía una preferencia en una
 * jaula: quien tenía guardada Armenia buscaba en Medellín, se iba a Bancos a
 * mirar algo, volvía a Portal y se encontraba Armenia otra vez, sin haber tocado
 * nada. La preferencia debe proponer el punto de partida, no imponerlo en cada
 * vuelta.
 *
 * Pulsar «Aplicar preferencias» sigue funcionando siempre: eso es una orden, no una
 * suposición. Ver `aplicarRadar`.
 */
let radarPrefsYaAplicadas = false;
/**
 * Lo que se traía al entrar en Portales, mientras nadie toque sus filtros. Con eso se puede entrar
 * otra vez si Mi Radar llega después. Ver `ponerRadarDeLaCuenta`.
 */
let entradaEnPortales = null;
const radarSetupState = {
  open: false,
  step: 1,
  /** La cuenta todavía no ha contestado. */
  guardando: false,
  activando: false,
  draft: {
    city: radarPreferences.city || 'bogota',
    budget: radarPreferences.complete ? radarPreferences.budget : '500',
    // LISTA de tipos, no uno solo: «una persona puede decir, me interesan
    // apartamentos y casas». `tiposDePreferencia` tolera lo guardado antes, que era
    // una cadena.
    type: radarPreferences.complete ? tiposDePreferencia(radarPreferences.type) : ['apartment'],
  },
};

/** Los tipos elegidos, venga como lista o como el valor único que se guardaba antes. */
function tiposDePreferencia(valor) {
  if (Array.isArray(valor)) return valor.filter((t) => t);
  return valor ? [valor] : [];
}

const RADAR_BUDGETS = [
  // El tramo de 200 lo pidió el cliente pensando en quien busca lo más barato:
  // «un parqueadero o algo así no necesita un parqueadero de 300 millones».
  ['200', 'Hasta $200 millones'],
  ['300', 'Hasta $300 millones'],
  ['500', 'Hasta $500 millones'],
  ['800', 'Hasta $800 millones'],
  ['1200', 'Hasta $1.200 millones'],
  ['', 'Sin límite'],
];
/**
 * Los tipos que se ofrecen al personalizar. Parqueadero y oficina los pidió el
 * cliente al ver la lista: «aquí nos haría falta casa, apartamento… parqueadero,
 * lote. Y oficina». Son tipos con inventario real en la base, no hipotéticos.
 */
const RADAR_TYPES = ['apartment', 'house', 'parking', 'office', 'lot', 'commercial', '']
  .map((valor) => [valor, etiquetaDeTipos(valor)]);

/**
 * Pone en «Ciudad principal» las ciudades del panel, y las más grandes mientras no llegan.
 *
 * La que ya tenía va siempre: al no encontrarla en la lista se cambiaba por Bogotá sin decirlo.
 */
function ponerCiudadesDelRadar() {
  const sel = $('setup-city');
  if (!sel) return;
  const { city } = radarSetupState.draft;
  const delPanel = [...($('f-city')?.options ?? [])].map((o) => o.value).filter(Boolean);
  sel.innerHTML = [...new Set([...delPanel, 'bogota', 'medellin', 'cali', 'barranquilla', 'cartagena', city])]
    .map((c) => `<option value="${esc(c)}"${c === city ? ' selected' : ''}>${esc(nombreCiudad(c))}</option>`).join('');
}
function radarBudgetLabel(value) {
  return RADAR_BUDGETS.find(([key]) => key === String(value || ''))?.[1] || 'Sin límite';
}
function radarTypeLabel(value) {
  return RADAR_TYPES.find(([key]) => key === String(value || ''))?.[1] || 'Cualquier tipo';
}
/** El último paso. Se cierra cuando la cuenta lo tiene; si no pudo ser, sigue abierto con lo elegido. */
async function guardarMiRadar() {
  const preferences = normalizeRadarPreferences({ ...radarSetupState.draft, complete: true });
  const { city, budget, type } = preferences;
  radarSetupState.guardando = true;
  renderRadarSetup();
  const guardado = await guardarEnLaCuenta({
    preferences,
    // La alerta sigue a Mi Radar. Lleva su `id` para que no vuelva si se borró desde otro aparato.
    ...(radarAlert && { alert: { id: radarAlert.id, city, budget, type, frequency: 'weekly' } }),
  });
  radarSetupState.guardando = false;
  if (guardado) {
    radarSetupState.open = false;
  }
  renderRadarSetup();
  if (!guardado) return;
  showToast('Tu Radar quedó guardado en tu cuenta.');
  if (state.tab === 'portal') await aplicarRadar();
}
async function activarAlerta() {
  const { city, budget, type } = radarPreferences;
  radarSetupState.activando = true;
  renderRadarSetup();
  const activada = await guardarEnLaCuenta({ alert: { city, budget, type, frequency: 'weekly' } });
  radarSetupState.activando = false;
  refrescarMiRadar();
  if (activada) showToast('Alerta semanal guardada en tu cuenta.');
}

/** Vuelve a pintar Mi Radar, salvo a medio personalizar: se perdería el foco de lo que se está eligiendo. */
function refrescarMiRadar() {
  if (!radarSetupState.open) renderRadarSetup();
}
function renderRadarSetup() {
  const root = $('radar-setup');
  if (!root) return;
  // Sin cuenta no se ofrece: las preferencias no sobrevivirían al navegador ni habría a quién escribirle.
  if (!auth.token || state.tab !== 'portal') { root.innerHTML = ''; return; }
  root.innerHTML = radarSetupState.open ? pasoDeMiRadar(radarSetupState.step)
    : radarPreferences.complete ? resumenDeMiRadar() : invitacionAMiRadar();
  if (radarSetupState.open) ponerCiudadesDelRadar();
}

const eleccion = (atributo, valor, texto, marcado, apagado = '') => (
  `<button class="setup-choice" type="button" ${atributo} data-setup-value="${esc(valor)}" aria-pressed="${marcado}"${apagado}>${esc(texto)}</button>`);

function pasoDeMiRadar(paso) {
  const { draft, guardando } = radarSetupState;
  const apagado = guardando ? ' disabled' : '';
  const elegidos = tiposDePreferencia(draft.type);
  const [pregunta, cuerpo] = {
    1: ['¿En qué ciudad quieres comprar?', '<div class="setup-field"><label class="sr-only" for="setup-city">Ciudad</label><select id="setup-city"></select></div>'],
    2: ['¿Hasta cuánto quieres pagar?', `<div class="setup-choices" role="group" aria-label="Presupuesto máximo">${
      RADAR_BUDGETS.map(([valor, texto]) => eleccion('data-setup-field="budget"', valor, texto, valor === draft.budget)).join('')}</div>`],
    3: ['¿Qué tipo de inmueble buscas?', `<p>Puedes elegir varios.</p><div class="setup-choices" role="group" aria-label="Tipo de inmueble">${
      RADAR_TYPES.map(([valor, texto]) => (
        // «Cualquier tipo» está puesto cuando no hay ninguno elegido.
        eleccion('data-setup-multi="type"', valor, texto, valor === '' ? !elegidos.length : elegidos.includes(valor), apagado))).join('')}</div>`],
  }[paso];
  return `<p class="setup-paso">Paso ${paso} de 3</p><h3 id="setup-pregunta" tabindex="-1">${pregunta}</h3>${cuerpo}
    <div class="setup-actions">
      ${paso > 1 ? `<button class="boton boton-linea boton-chico" type="button" data-setup-back${apagado}>Atrás</button>` : ''}
      <button class="boton boton-chico" type="button" data-setup-next${apagado}>${guardando ? 'Guardando…' : paso === 3 ? 'Guardar y ver resultados' : 'Siguiente'}</button>
      <button class="enlace es-atras" type="button" data-setup-close${apagado}>Cancelar</button>
    </div>`;
}

const botonDeSimulaciones = () => (savedSimulations.size
  ? `<button class="enlace" type="button" data-ver-simulaciones>Ver ${savedSimulations.size === 1 ? 'tu simulación guardada' : `tus ${savedSimulations.size} simulaciones guardadas`}</button>` : '');

function resumenDeMiRadar() {
  const { city, budget, type } = radarPreferences;
  // Una búsqueda guardada desde «Tu cuenta» puede ocupar el sitio de la alerta de este plan.
  const sinSitio = !radarAlert && otrasAlertas >= (auth.account?.entitlements?.maxAlerts ?? Infinity);
  const alerta = sinSitio ? 'Ya usas en otras búsquedas las alertas de tu plan. Para seguir esta, elimina una.'
    : !radarAlert ? 'Recibe un correo a la semana con lo nuevo que encaje.'
      : radarAlert.active ? 'Activa. Te escribimos una vez a la semana si hay algo nuevo.' : 'En pausa: ahora mismo no envía correos.';
  const accion = radarAlert || sinSitio
    ? '<a class="enlace" href="/cuenta">Administrar</a>'
    : `<button class="boton boton-linea boton-chico" type="button" data-setup-alert${radarSetupState.activando ? ' disabled' : ''}>${radarSetupState.activando ? 'Activando…' : 'Activar alerta'}</button>`;
  return `<h3>Tu Radar</h3>
    <p>${esc(etiquetaDeTipos(type))} en ${esc(nombreCiudad(city))}, ${esc(radarBudgetLabel(budget)).toLowerCase()}.</p>
    <div class="setup-actions">
      <button class="boton boton-chico" type="button" data-setup-apply>Aplicar mis preferencias</button>
      <button class="boton boton-linea boton-chico" type="button" data-setup-start>Editar</button>
    </div>
    <div class="setup-alerta"><p><strong>Alerta semanal</strong><span>${alerta}</span></p>${accion}</div>
    ${botonDeSimulaciones()}`;
}

function invitacionAMiRadar() {
  return `<h3>Guarda lo que buscas</h3>
    <p>Elige ciudad, presupuesto y tipo. La próxima vez que entres, Portales se abre con eso puesto.</p>
    <div class="setup-actions"><button class="boton boton-linea boton-chico" type="button" data-setup-start>Personalizar en 3 pasos</button></div>
    ${botonDeSimulaciones()}`;
}
/**
 * Municipios que forman un mismo mercado inmobiliario.
 *
 * Pedido en la reunión: «tener otras ciudades de referencia, pueden ser ciudades
 * que están alrededor de la ciudad que se ha configurado». Y es más que una
 * comodidad — en Colombia el área metropolitana ES el mercado: quien busca en
 * Medellín compra en Envigado o Sabaneta sin pestañear, y quien busca en Bogotá
 * mira Chía y Mosquera. Un filtro por ciudad exacta le esconde justo la mitad de
 * su mercado, y es la mitad donde suele estar el precio.
 *
 * Los nombres van como los guarda el scraping: en minúscula y sin tildes.
 * Las relaciones son simétricas — desde Envigado también se ofrece Medellín—
 * porque `vecinasDisponibles` recorre el grupo entero, no una lista por ciudad.
 */
const AREAS_METROPOLITANAS = [
  // Valle de Aburrá
  ['medellin', 'bello', 'envigado', 'itagui', 'sabaneta', 'la estrella', 'copacabana', 'girardota', 'caldas', 'barbosa'],
  // Sabana de Bogotá
  ['bogota', 'soacha', 'chia', 'cajica', 'cota', 'funza', 'madrid', 'mosquera', 'la calera', 'sopo', 'tocancipa', 'zipaquira', 'facatativa', 'tenjo', 'tabio'],
  ['cali', 'palmira', 'yumbo', 'jamundi', 'candelaria'],
  ['barranquilla', 'soledad', 'malambo', 'puerto colombia', 'galapa'],
  ['bucaramanga', 'floridablanca', 'giron', 'piedecuesta'],
  ['pereira', 'dosquebradas', 'la virginia', 'santa rosa de cabal'],
  ['manizales', 'villamaria', 'chinchina', 'neira'],
  ['cucuta', 'villa del rosario', 'los patios', 'el zulia'],
  ['cartagena', 'turbaco', 'arjona', 'turbana'],
  ['armenia', 'calarca', 'circasia', 'la tebaida', 'montenegro', 'salento'],
  ['villavicencio', 'acacias', 'restrepo', 'cumaral'],
  ['santa marta', 'cienaga'],
];

/** Vecinas de una ciudad que HOY tienen inventario. Sin inventario no se ofrecen. */
function vecinasDisponibles(ciudad) {
  if (!ciudad) return [];
  const grupo = AREAS_METROPOLITANAS.find((g) => g.includes(ciudad));
  if (!grupo) return [];
  const conInventario = new Set((STATS?.perCity ?? []).map((c) => c.city));
  return grupo.filter((c) => c !== ciudad && conInventario.has(c));
}

/**
 * Ofrece las ciudades vecinas bajo los resultados.
 *
 * Solo aparece con un filtro de ciudad puesto y solo lista municipios que hoy
 * tienen inventario: ofrecer una ciudad vacía es ofrecer un clic que deja la
 * pantalla en blanco.
 */
function renderVecinas() {
  const caja = $('vecinas');
  if (!caja) return;
  const ciudad = $('f-city')?.value;
  const vecinas = state.tab === 'portal' ? vecinasDisponibles(ciudad) : [];
  if (!vecinas.length) { caja.innerHTML = ''; caja.hidden = true; return; }
  caja.hidden = false;
  caja.innerHTML = `<span class="vecinas-lbl">Mismo mercado que ${esc(nombreCiudad(ciudad))}:</span>`
    + vecinas.map((c) => `<button class="vecina" type="button" data-vecina="${esc(c)}">${esc(nombreCiudad(c))}</button>`).join('');
  caja.querySelectorAll('[data-vecina]').forEach((b) => {
    b.addEventListener('click', () => {
      ponerFiltros(new Map([['f-city', b.dataset.vecina]]));
      load(1);
    });
  });
}

/**
 * Pone estos valores en el panel y deja como estén los demás.
 *
 * Por aquí pasa todo lo que trae filtros de otro sitio: la sección anterior, la dirección, Mi
 * Radar, la caja de búsqueda y las ciudades vecinas. El que no existe en esta sección se salta, sin
 * lista de equivalencias que mantener: preguntar por el control ES la comprobación.
 */
function ponerFiltros(valores) {
  const ciudad = () => $('f-city')?.value;
  const anterior = ciudad();
  valores.forEach((valor, id) => restaurarValorDeFiltro(id, valor));
  if (!ciudad() || (ciudad() !== anterior && !valores.get('f-zone'))) quitarBarrio();
  entradaEnPortales = null;
  updateFilterCount();
}

/** Cómo se lee el valor de cada desplegable cuando hay que añadirle una opción. */
const LECTURA_DE_FILTRO = { 'f-city': nombreCiudad, 'b-city': nombreCiudad, 'f-zone': nombreLugar, 'f-type': typeLbl, 'b-type': typeLbl, 'f-bank': srcLbl };

/** ¿El desplegable trae ese valor? */
function loOfrece(el, valor) {
  return [...el.options].some((o) => o.value === valor);
}

/** Devuelve un valor a su control, y si el desplegable no lo trae se lo añade. */
function restaurarValorDeFiltro(id, valor) {
  const el = $(id);
  if (!el) return;
  // El orden no: cada sección tiene los suyos, y uno de otra no significa nada aquí. Añadirlo
  // dejaba «Precio_asc» escrito en Remates.
  if (id === 'f-order' && !loOfrece(el, valor)) return;
  // Si el desplegable no ofrece ese valor, se AÑADE en vez de descartarlo.
  //
  // Descartarlo en silencio hacía que un enlace compartido perdiera su filtro sin
  // decir nada: la dirección decía «Nilo» y la pantalla enseñaba las 108.000
  // fichas del país. El catálogo de ciudades ya es estable, pero esto vale igual
  // como red: un municipio con dos fichas, una lista recortada o un enlace de hace
  // meses no pueden convertirse en «te enseño otra cosa sin avisar». Lo que la
  // persona pidió manda sobre lo que la lista traía.
  if (el.tagName === 'SELECT' && !loOfrece(el, valor)) {
    const opcion = document.createElement('option');
    opcion.value = valor;
    opcion.textContent = (LECTURA_DE_FILTRO[id] ?? cap)(valor);
    el.appendChild(opcion);
    // Aunque su lista no haya llegado: lo que está puesto se tiene que poder quitar.
    el.disabled = false;
  }
  el.value = valor;
}

// ---------- La búsqueda, escrita en la dirección del navegador ----------
/**
 * La traducción entre pantalla y URL vive en `url-estado.js`, aparte y sin DOM,
 * para poder probarla. Aquí está solo lo que necesita el navegador: leer los
 * controles, escribir el historial y reconstruir la pantalla al volver.
 */

/**
 * Si el próximo cambio de dirección es un PASO de navegación o una corrección.
 *
 * Cambiar de sección es un paso: la persona espera que «atrás» la devuelva a
 * donde estaba, y hasta hoy «atrás» la sacaba de la aplicación entera. Cambiar un
 * filtro no lo es: quien mueve el precio cuatro veces seguidas no quiere pulsar
 * «atrás» cuatro veces para salir, así que esos se reescriben en el sitio.
 */
let empujarProximaUrl = false;
/** Lo que los controles tienen puesto ahora, con los nombres cortos de la URL. */
function filtrosDeLosControles() {
  const filtros = {};
  for (const [control, parametro] of window.__radarUrlEstado.CONTROLES) {
    const el = $(control);
    if (el && el.value) filtros[parametro] = el.value;
  }
  return filtros;
}

/**
 * La búsqueda que la pantalla está enseñando, escrita como cadena de consulta.
 *
 * Sirve para las dos direcciones: escribir la dirección y comprobar si la que
 * llega ya es la que se ve. El orden inicial de cada sección lo decide `ORDERS`,
 * y no se escribe en la dirección mientras nadie lo haya cambiado.
 */
function busquedaComoQuery(tab, page, filtros) {
  const sinPaginador = tab === 'home' || tab === 'guardados';
  return window.__radarUrlEstado.serializar({
    tab,
    page: sinPaginador ? 1 : page,
    filtros,
    ordenPorDefecto: ORDERS[tab]?.[0]?.[0],
  });
}

/**
 * Deja la dirección diciendo lo que la pantalla enseña.
 *
 * Se llama desde `load()`, que es por donde pasa TODA búsqueda —el panel, el
 * buscador de la portada, el paginador, «aplicar mi Radar» y el asistente—. Tener
 * un solo sitio donde se escribe la URL es lo que impide que mañana una de esas
 * seis vías cambie el listado sin cambiar la dirección.
 */
function sincronizarUrl(page) {
  const empujar = empujarProximaUrl;
  empujarProximaUrl = false;
  historial.escribir(busquedaComoQuery(state.tab, page, filtrosDeLosControles()), empujar);
}

/**
 * Los pasos de «atrás» y «adelante». La cuenta la lleva `historial.js`; aquí se le dice
 * cómo se escribe una dirección y qué se ve en cada paso.
 */
const historial = window.__radarHistorial.crear({
  historia: window.history,
  ruta: {
    ahora: () => location.pathname + location.search,
    con: (ficha, busqueda = location.search) => {
      const query = window.__radarUrlEstado.conFicha(busqueda, ficha);
      return query ? `${location.pathname}?${query}` : location.pathname;
    },
  },
  alAbrir: mostrarCapa,
  alCerrar: ocultarModal,
});

/**
 * Reconstruye la pantalla a partir de la dirección actual.
 *
 * La usan las dos entradas por dirección: abrir un enlace compartido y pulsar
 * «atrás»/«adelante». En ambas la URL es la fuente de verdad, incluso frente al
 * Radar guardado: un enlace es una intención escrita y reciente, y la preferencia
 * es una suposición sobre lo que le interesará a esta persona. Por eso se marca la
 * preferencia como ya aplicada en vez de dejarla pisar la ciudad del enlace.
 */
function restaurarDesdeUrl() {
  const { tab, page, filtros, explicito } = window.__radarUrlEstado.leer(location.search);
  if (explicito) radarPrefsYaAplicadas = true;
  // Lo que hubiera en el panel es de otra búsqueda: «Atrás» se traía a Portales la ciudad
  // elegida después en Bancos.
  vaciarFiltros();
  const delEnlace = new Map(window.__radarUrlEstado.CONTROLES
    .filter(([, parametro]) => filtros[parametro] != null)
    .map(([control, parametro]) => [control, filtros[parametro]]));
  // Volver a un sitio no es ir a otro: la dirección se queda en su paso, escrita en su forma
  // canónica, sin los parámetros que esta sección no usa.
  return activarPestana(tab, () => ponerFiltros(delEnlace), { pagina: page, pasoNuevo: false });
}

// «Atrás» y «adelante» del navegador. Antes no hacían nada dentro de la
// aplicación —«atrás» sacaba del sitio—, que es lo que reportó la auditoría.
window.addEventListener('popstate', (e) => {
  // Primero, lo que hubiera abierto encima. Si lo cerró la propia página, el listado
  // de debajo no ha cambiado y no hay búsqueda que releer.
  if (!historial.alVolver(e.state)) return;
  // Saltar a un ancla —el enlace «Saltar a los resultados»— también deja entrada
  // en el historial, y volver de ella no cambia la búsqueda. Reconstruir el
  // listado entero para acabar enseñando lo mismo sería un parpadeo gratuito.
  const estado = window.__radarUrlEstado.leer(location.search);
  if (busquedaComoQuery(estado.tab, estado.page, estado.filtros)
    === busquedaComoQuery(state.tab, state.page, filtrosDeLosControles())) return;
  void restaurarDesdeUrl();
});

/** Pone en el panel lo que dice Mi Radar. Lo que no dice —habitaciones, estrato— se queda como esté. */
function ponerRadar() {
  if (!radarPreferences.complete) return;
  radarPrefsYaAplicadas = true;
  // El filtro de la pantalla acepta UN tipo, y las preferencias ahora pueden traer
  // varios. Con dos o tres se quitan todos: forzar el primero, o dejar el que hubiera,
  // acotaría la búsqueda a algo que el usuario no pidió y sin decírselo. Los demás
  // sí llegan a las alertas por correo, que es donde se filtra por lista.
  const tipos = tiposDePreferencia(radarPreferences.type);
  ponerFiltros(new Map([
    ['f-city', radarPreferences.city],
    ['f-priceMax', radarPreferences.budget],
    ['f-type', tipos.length === 1 ? tipos[0] : ''],
  ]));
}

/**
 * Mi Radar vive en la cuenta, y la cuenta puede llegar con Portales ya abierto: se veía el país
 * entero debajo de «Casa en Calarcá». Se entra otra vez, como si hubiera llegado a tiempo.
 *
 * Es un punto de partida: a quien ya eligió algo allí no se le toca, y le queda «Aplicar preferencias».
 */
function ponerRadarDeLaCuenta() {
  const previos = entradaEnPortales;
  if (!previos) return;
  const busqueda = () => busquedaComoQuery(state.tab, 1, filtrosDeLosControles());
  const antes = busqueda();
  ponerRadar();
  ponerFiltros(previos);
  // Sigue sin elegir nadie, y si la cuenta falló todavía puede llegar.
  entradaEnPortales = previos;
  if (busqueda() === antes) return;
  showToast('Preferencias aplicadas a los resultados.');
  load(1);
}

/** «Aplicar preferencias»: pone Mi Radar y busca, las veces que se pulse. */
async function aplicarRadar() {
  ponerRadar();
  setFiltersOpen(false);
  await load(1);
  alPrincipio();
}
/** Cada paso se pinta entero: sin esto, el teclado se quedaría sin sitio. */
const enfocarEnMiRadar = (selector) => $('radar-setup').querySelector(selector)?.focus();
$('radar-setup').addEventListener('change', (event) => {
  if (event.target instanceof HTMLSelectElement && event.target.id === 'setup-city') {
    radarSetupState.draft.city = event.target.value;
  }
});
$('radar-setup').addEventListener('click', async (event) => {
  if (!(event.target instanceof Element)) return;
  // Selección MÚLTIPLE: alterna en vez de reemplazar. «Cualquier tipo» vacía la
  // lista, y elegir un tipo concreto quita «cualquiera»: tenerlos a la vez no
  // significa nada, y era lo que el cliente señaló —«cualquier tipo no dice nada y
  // eso mandará de todos»—.
  const multi = event.target.closest('[data-setup-multi]');
  if (multi) {
    const campo = multi.dataset.setupMulti;
    const valor = multi.dataset.setupValue;
    const actuales = tiposDePreferencia(radarSetupState.draft[campo]);
    if (valor === '') {
      radarSetupState.draft[campo] = [];
    } else {
      radarSetupState.draft[campo] = actuales.includes(valor)
        ? actuales.filter((t) => t !== valor)
        : [...actuales, valor];
    }
    renderRadarSetup();
    enfocarEnMiRadar(`[data-setup-multi][data-setup-value="${valor}"]`);
    return;
  }
  const choice = event.target.closest('[data-setup-field]');
  if (choice) {
    radarSetupState.draft[choice.dataset.setupField] = choice.dataset.setupValue;
    renderRadarSetup();
    enfocarEnMiRadar(`[data-setup-field][data-setup-value="${choice.dataset.setupValue}"]`);
    return;
  }
  if (event.target.closest('[data-setup-start]')) {
    radarSetupState.draft = {
      city: radarPreferences.city || 'bogota',
      budget: radarPreferences.complete ? radarPreferences.budget : '500',
      type: radarPreferences.complete ? tiposDePreferencia(radarPreferences.type) : ['apartment'],
    };
    radarSetupState.step = 1;
    radarSetupState.open = true;
    renderRadarSetup();
    $('setup-city')?.focus();
    return;
  }
  if (event.target.closest('[data-setup-close]')) {
    radarSetupState.open = false;
    renderRadarSetup();
    enfocarEnMiRadar('[data-setup-start]');
    return;
  }
  if (event.target.closest('[data-setup-back]')) {
    radarSetupState.step = Math.max(1, radarSetupState.step - 1);
    renderRadarSetup();
    enfocarEnMiRadar('#setup-pregunta');
    return;
  }
  if (event.target.closest('[data-setup-apply]')) {
    await aplicarRadar();
    showToast('Preferencias aplicadas a los resultados.');
    return;
  }
  if (event.target.closest('[data-setup-alert]')) {
    await activarAlerta();
    return;
  }
  if (event.target.closest('[data-setup-next]')) {
    if (radarSetupState.step < 3) {
      radarSetupState.step += 1;
      renderRadarSetup();
      enfocarEnMiRadar('#setup-pregunta');
      return;
    }
    await guardarMiRadar();
  }
});

const FILAS_MIENTRAS_CARGA = 8;
function renderLoadingSkeletons(count = FILAS_MIENTRAS_CARGA) {
  const grid = $('grid');
  const vista = vistaDe(grid);
  grid.setAttribute('aria-busy', 'true');
  grid.innerHTML = RadarTarjetas.tablero(vista) + RadarTarjetas.siluetas(count, vista);
  $('loading').textContent = 'Cargando resultados…';
}

function clearLoadingSkeletons() {
  $('grid').removeAttribute('aria-busy');
  $('loading').textContent = '';
}

/** El enlace de una ficha: la dirección de verdad, para abrirla en otra pestaña o copiarla. */
const enlaceDeFicha = (kind, id) => `/?${window.__radarUrlEstado.conFicha('', { kind, id })}`;
const enlaceDeSeccion = (tab) => `/?${busquedaComoQuery(tab, 1, {})}`;

/** Lo que va en cada bloque de Inicio, además de sus fichas. `caben`: dos filas justas de tarjetas. */
const BLOQUES_DE_INICIO = {
  portal: { vista: 'fotos', enlace: 'Ver todos en Portales', caben: 8 },
  bancos: { vista: 'lista', enlace: 'Ver todos los de banco', caben: 6 },
  remates: { vista: 'dias', enlace: 'Ver todos los remates', caben: 5 },
};

/** Pinta las primeras y deja un botón para las demás. Volver a plegar quita justo las que añadió. */
function montarGrupoHome(caja, pie, fichas, primeras) {
  const restantes = fichas.length - primeras;
  renderCards(fichas.slice(0, primeras), caja);
  if (restantes <= 0) return;
  const boton = document.createElement('button');
  const rotular = (abierto) => {
    boton.setAttribute('aria-expanded', String(abierto));
    boton.textContent = abierto ? `Ver solo las primeras ${primeras}` : `Ver las ${restantes} restantes`;
  };
  boton.type = 'button';
  boton.className = 'home-mas-btn boton boton-linea';
  boton.addEventListener('click', () => {
    const abierto = boton.getAttribute('aria-expanded') === 'true';
    if (abierto) [...caja.querySelectorAll('article.card')].slice(primeras).forEach((t) => t.remove());
    else renderCards(fichas.slice(primeras), caja);
    rotular(!abierto);
  });
  rotular(false);
  pie.append(boton);
}

function bloqueDeInicio(bloque) {
  const { vista, enlace } = BLOQUES_DE_INICIO[bloque.id] ?? BLOQUES_DE_INICIO.portal;
  const id = `home-bloque-${esc(bloque.id)}`;
  return `<section class="home-bloque ancho" aria-labelledby="${id}">
    <header class="bloque-cab"><h2 id="${id}">${esc(bloque.titulo)}</h2><p class="home-criterio">${esc(bloque.criterio)}</p>
      <a class="enlace" href="${enlaceDeSeccion(bloque.id)}" data-ir-a="${esc(bloque.id)}">${enlace}</a></header>
    <div class="${CLASES_DE_VISTA[vista]}${vista === 'fotos' ? ' carril' : ''}" data-home-grid="${esc(bloque.id)}">${RadarTarjetas.tablero(vista)}</div>
    <div class="home-mas" data-home-mas="${esc(bloque.id)}"></div>
    ${bloque.id === 'remates' ? RadarPiezas.NOTA_DE_REMATES : ''}</section>`;
}

/** Las fotos que se pueden enseñar de una ficha, ya comprobadas. */
const fotosDe = (p) => imgList(p).filter((u) => !ES_ILUSTRACION.test(u) && !ES_HOJA.test(u)).map(safeMediaUrl);

function renderHome({ bloques = [], semanal, plan, bloqueo, cupo }) {
  const raiz = $('home');
  raiz.removeAttribute('aria-busy');
  const apertura = semanal ? RadarPiezas.semana(semanal, {
    href: enlaceDeFicha('portal', semanal.ficha.id), fotos: fotosDe(semanal.ficha), modulos: modulosDe(semanal.ficha.type),
  }) : '';
  const [primero = '', ...resto] = bloques.map(bloqueDeInicio);
  const vacio = bloques.length ? '' : `<div class="ancho"><div class="empty">${emptyState('Todavía no hay destacados', 'Esta semana no hay suficientes para armar la portada. Busca en Portales mientras tanto.')}</div></div>`;
  raiz.innerHTML = apertura + vacio + primero + RadarMueve.html() + resto.join('');

  if (semanal) RadarReglaViva.montar($('semana-regla'), RadarPiezas.datosDeLaRegla(semanal), { animar: true });
  RadarMueve.montar(raiz.querySelector('.mueve'));
  // La invitación ocupa la última casilla de la primera tanda, no una de más.
  const conAviso = plan === 'anonimo' && bloqueo?.bloqueadas > 0;
  bloques.forEach((bloque) => {
    const caja = raiz.querySelector(`[data-home-grid="${bloque.id}"]`);
    const fichas = bloque.grupos.flatMap((grupo) => grupo.fichas);
    const caben = Math.min(bloque.grupos.reduce((n, grupo) => n + grupo.preview, 0), BLOQUES_DE_INICIO[bloque.id]?.caben ?? Infinity);
    const primeras = caben - (conAviso && bloque.id === 'portal' ? 1 : 0);
    montarGrupoHome(caja, raiz.querySelector(`[data-home-mas="${bloque.id}"]`), fichas, Math.min(Math.max(1, primeras), fichas.length));
  });
  const casilla = document.createElement('div');
  casilla.id = 'home-aviso';
  raiz.querySelector('[data-home-grid="portal"]')?.append(casilla);
  renderAvisoBloqueo(plan, bloqueo, cupo, casilla);
}

async function loadHome() {
  const raiz = $('home');
  const loadSeq = ++state.loadSeq;
  state.loading = true;
  raiz.setAttribute('aria-busy', 'true');
  raiz.innerHTML = RadarPiezas.siluetaDeInicio();
  try {
    const res = await pedirJSON('/api/home');
    if (loadSeq !== state.loadSeq) return;
    renderHome(res);
  } catch (e) {
    if (loadSeq !== state.loadSeq) return;
    console.error('home:', e);
    raiz.removeAttribute('aria-busy');
    raiz.innerHTML = `<div class="ancho"><div class="empty">${emptyState('No se pudo cargar la portada', 'Puede ser tu conexión o el servidor.', botonReintentar())}</div></div>`;
  } finally {
    state.loading = false;
  }
}

/** Pide el listado con los filtros puestos. Devuelve si lo que queda en pantalla es suyo. */
async function load(page) {
  // Antes de pedir nada: la dirección tiene que decir lo mismo que se va a
  // enseñar. Va aquí arriba, y no junto al render, porque también pasan por aquí
  // la portada y Guardados, que se cargan por otro camino pero también son sitios
  // a los que se debe poder volver.
  sincronizarUrl(page);
  // El buscador de arriba enseña lo que ESTA búsqueda tiene puesto, y lo lee del
  // panel —la única fuente— justo antes de pedirla. Así da igual por dónde se haya
  // cambiado el filtro (buscador, panel, ciudades vecinas o preferencias): los dos
  // sitios dicen lo mismo.
  window.RadarBuscador?.sincronizar();
  renderVecinas();
  if (state.tab === 'home') return loadHome();
  if (state.tab === 'guardados') return loadGuardados();
  traerListas($('filters'), state.tab);
  const loadSeq = ++state.loadSeq;
  state.loading = true;
  state.page = page;
  setResultText('Buscando…');
  limpiarAlrededor();
  renderLoadingSkeletons();

  const f = readFilters();
  const qs = new URLSearchParams();
  Object.entries(f).forEach(([k, v]) => { if (v) qs.set(k, v); });
  qs.set('page', String(page));
  qs.set('pageSize', String(state.pageSize));

  let res;
  try {
    // La sesión NO es opcional: el servidor decide con `planDe(getUserFromToken(...))`
    // qué campos entrega, así que sin ella un suscriptor se identifica como anónimo y
    // recibe todas las fichas bloqueadas por más que haya pagado.
    res = await pedirJSON(`/api/${state.tab}?${qs}`);
  } catch (e) {
    if (loadSeq !== state.loadSeq) return false;
    console.error('load:', e);
    $('grid').innerHTML = '';
    clearLoadingSkeletons();
    state.loading = false;
    // Nulo, no cero: quien lea esto —`RadarBuscador.aplicar`, y a través de él el
    // asistente— tiene que poder distinguir «no hay resultados» de «no se pudo
    // buscar». Decirle a alguien que no hay nada en Bogotá porque se cayó la red
    // es peor que decirle que falló.
    state.total = null;
    state.mostrados = 0;
    state.fichas = [];
    $('empty').hidden = false;
    $('empty').innerHTML = emptyState('No se pudo cargar', 'Puede ser tu conexión o el servidor. Los filtros que pusiste siguen puestos.', botonReintentar());
    setResultText('No disponible');
    return false;
  }

  if (loadSeq !== state.loadSeq) return false;
  planDelServidor = res.plan ?? planDelServidor;
  mostrarMisFichas();
  clearLoadingSkeletons();
  ultimoAviso = { plan: res.plan, bloqueo: res.bloqueo, cupo: res.cupo, caja: $('aviso-bloqueo') };
  pintarFichas(res.data);
  const cifra = (res.totalAproximado ? '≈ ' : '') + res.total.toLocaleString('es-CO');
  // Lo que cabe en esta página, dicho junto al total: «24» sola no dice cuántos hay.
  const mostrados = res.data.length;
  state.total = res.total;
  state.mostrados = mostrados;
  const orden = ORDERS[state.tab].find(([valor]) => valor === f.order)?.[2];
  setResultText(res.total === 0 ? 'Sin resultados'
    : res.total === 1 ? '1 inmueble'
      : filtrosPuestos() > 0 ? `${mostrados.toLocaleString('es-CO')} de ${cifra} inmuebles`
        : `${cifra} inmuebles${orden ? `, ${orden}` : ''}`);
  $('ver-resultados').textContent = res.total === 0 ? 'Cerrar' : `Ver ${cifra} ${res.total === 1 ? 'inmueble' : 'inmuebles'}`;
  pintarVacio(res.total === 0);
  renderPager(res.total, res.page, res.pages, res);
  state.loading = false;
  return true;
}

/** Quita lo que rodea a la lista de antes: el aviso, el paginador y lo que va debajo. */
function limpiarAlrededor() {
  $('empty').hidden = true;
  ['aviso-bloqueo', 'pager', 'listado-pie'].forEach((id) => { $(id).innerHTML = ''; });
}

/** Pone una tanda en la rejilla, con la vista elegida y el aviso de la cuenta donde le toca. */
function pintarFichas(fichas) {
  const grid = $('grid');
  state.fichas = fichas;
  grid.innerHTML = fichas.length ? RadarTarjetas.tablero(vistaDe(grid)) : '';
  renderCards(fichas);
  if (ultimoAviso) renderAvisoBloqueo(ultimoAviso.plan, ultimoAviso.bloqueo, ultimoAviso.cupo);
}

/**
 * Qué se enseña cuando no sale nada.
 *
 * «Sin resultados · Ajusta los filtros» era la misma frase para dos situaciones
 * que no se parecen: que no haya inventario, y que el filtro sea imposible de
 * cumplir porque el mínimo es mayor que el máximo. En el segundo caso el usuario
 * se queda mirando una pantalla que le dice que no hay casas de 300 a 500
 * millones cuando lo que escribió fue de 500 a 300, y no tiene forma de saberlo.
 */
function avisoDeListaVacia({ seccion, alReves, conFiltros, remates }) {
  if (alReves.length) {
    return {
      titulo: 'El filtro está al revés',
      detalle: `En ${alReves.join(' y ')}, el mínimo es mayor que el máximo, así que ningún inmueble puede cumplirlo. Intercámbialos y vuelve a buscar.`,
      accion: '',
    };
  }
  // Los remates sí se acaban: hay días sin ninguno en todo el país. Ahí ajustar los
  // filtros no arregla nada, así que se dice lo que pasa y se ofrece otra lista.
  if (seccion === 'remates' && (!conFiltros || remates === 0)) {
    return {
      titulo: 'Ahora no hay remates con audiencia próxima',
      detalle: 'Cuando entre uno, aquí verás la fecha, la postura mínima y el avalúo.',
      accion: '<button class="boton" type="button" data-ir-a="bancos">Ver inmuebles de banco</button>',
    };
  }
  return {
    titulo: conFiltros ? 'Ningún inmueble cumple todo eso' : 'Sin resultados',
    detalle: conFiltros ? 'Quita alguno de estos filtros para ver más.' : 'Ahora mismo no hay inmuebles en esta sección.',
    accion: '',
  };
}

/** Lo que se dice cuando no hay nada, y lo que va debajo de la lista en Remates. */
function pintarVacio(vacio) {
  const caja = $('empty');
  if (!caja) return;
  caja.hidden = !vacio;
  document.querySelector('.resultados').classList.toggle('es-vacio', Boolean(vacio));
  const enRemates = state.tab === 'remates';
  if (!vacio) { if (enRemates) $('listado-pie').innerHTML = RadarPiezas.NOTA_DE_REMATES; return; }
  const aviso = avisoDeListaVacia({
    seccion: state.tab,
    alReves: rangosAlReves(),
    conFiltros: filtrosPuestos() > 0,
    remates: STATS?.remates,
  });
  caja.innerHTML = emptyState(aviso.titulo, aviso.detalle, aviso.accion || filtrosParaQuitar());
  const sinRemates = enRemates && aviso.accion !== '';
  // Sin un solo remate en el país, filtrar no lleva a ninguna parte.
  document.querySelector('.controls').hidden = sinRemates;
  if (sinRemates) void mientrasTanto();
}

const CUANTOS_MIENTRAS_TANTO = 4;
/** Sin remates: cómo se lee uno, y los inmuebles de banco con más descuento de la semana. */
async function mientrasTanto() {
  const pie = $('listado-pie');
  const { loadSeq } = state;
  pie.innerHTML = RadarPiezas.comoSeLeeUnRemate();
  let bancos;
  try {
    bancos = (await pedirJSON('/api/home')).bloques?.find((bloque) => bloque.id === 'bancos');
  } catch (e) {
    console.warn('mientras tanto:', e);
  }
  const fichas = bancos?.grupos.flatMap((grupo) => grupo.fichas).slice(0, CUANTOS_MIENTRAS_TANTO) ?? [];
  if (!fichas.length || loadSeq !== state.loadSeq) return;
  pie.insertAdjacentHTML('beforeend', `<section class="home-bloque" aria-labelledby="mientras-titulo">
    <header class="bloque-cab"><h2 id="mientras-titulo">Mientras tanto, de los bancos</h2><p>Los que más descuento tienen esta semana frente a su sector.</p>
      <a class="enlace" href="${enlaceDeSeccion('bancos')}" data-ir-a="bancos">Ver todos los de banco</a></header>
    <div class="cards-grid carril"></div></section>`);
  renderCards(fichas, pie.querySelector('.cards-grid'));
}

/** Qué rangos tienen el mínimo por encima del máximo, con el nombre que el usuario ve. */
function rangosAlReves() {
  const pares = [
    ['precio', 'f-priceMin', 'f-priceMax'],
    ['postura', 'f-bidMin', 'f-bidMax'],
    ['área', 'f-areaMin', 'f-areaMax'],
    ['estrato', 'f-stratumMin', 'f-stratumMax'],
  ];
  return pares
    .filter(([, idMin, idMax]) => {
      const min = Number($(idMin)?.value);
      const max = Number($(idMax)?.value);
      return Number.isFinite(min) && Number.isFinite(max) && $(idMin)?.value !== '' && $(idMax)?.value !== '' && min > max;
    })
    .map(([nombre]) => nombre);
}

/** En qué casilla de la rejilla va la invitación: el final de la segunda fila en un computador. */
const CASILLA_DE_LA_INVITACION = 7;
/** Y detrás de qué fila de una lista: encima de todas empujaría lo que la persona vino a ver. */
const FILAS_ANTES_DE_LA_INVITACION = 4;

/**
 * Lo que le falta a esta cuenta para abrir lo que ve.
 *
 * Sin cuenta, una casilla o una fila más entre las fichas: se ve junto a lo que promete y no empuja nada.
 * Con cuenta gratis, una tira encima. En Inicio solo se avisa cuando se acabó el mes: lo que queda ya lo
 * dice la cabecera.
 */
function renderAvisoBloqueo(plan, bloqueo, cupo, caja = $('aviso-bloqueo')) {
  if (!caja) return;
  ultimoAviso = { plan, bloqueo, cupo, caja };
  caja.innerHTML = '';
  document.querySelector('#grid > .aviso-bloqueo')?.remove();
  if (plan === 'suscrito' || !bloqueo?.bloqueadas) return;

  const enInicio = caja.id === 'home-aviso';
  const sinCupo = Boolean(cupo && !cupo.ilimitado && cupo.restantes === 0);
  if (plan === 'anonimo') {
    if (enInicio) { caja.innerHTML = RadarPiezas.invitacion(CUPO_FREE_MENSUAL); return; }
    const grid = $('grid');
    const enFotos = vistaDe(grid) === 'fotos';
    const invitacion = enFotos ? RadarPiezas.invitacion(CUPO_FREE_MENSUAL)
      : tiraDeAviso(`Descubre ${CUPO_FREE_MENSUAL} oportunidades de inmuebles al mes`,
        'Con tu cuenta gratis ves la dirección, el contacto y el aviso original.', 'Crear cuenta gratis', '/login');
    const fichas = grid.querySelectorAll('article.card');
    if (!fichas.length) return;
    const siguiente = fichas[enFotos ? CASILLA_DE_LA_INVITACION : FILAS_ANTES_DE_LA_INVITACION];
    if (siguiente) siguiente.insertAdjacentHTML('beforebegin', invitacion);
    else grid.insertAdjacentHTML('beforeend', invitacion);
    return;
  }
  if (enInicio && !sinCupo) return;

  const n = bloqueo.bloqueadas;
  const quedan = cupo?.restantes ?? 0;
  const fichas = n === 1 ? '1 ficha de inmueble' : `${n} fichas de inmuebles`;
  const titulo = sinCupo ? `Se te acabó el cupo del mes con ${fichas} todavía ${n === 1 ? 'cerrada' : 'cerradas'}`
    : `Puedes abrir ${quedan === 1 ? '1 inmueble más' : `${quedan} inmuebles más`} este mes`;
  const texto = sinCupo ? 'Son las de mayor descuento de esta búsqueda. Con el plan completo no hay límite.'
    : 'Cada uno te muestra la dirección, el contacto y el aviso original.';
  caja.innerHTML = enInicio ? RadarPiezas.pieza({ titulo: 'Se te acabó el cupo del mes', texto, boton: 'Ver el plan completo', href: '/planes' })
    : tiraDeAviso(titulo, texto, 'Ver el plan completo', '/planes', sinCupo ? '' : ' es-saldo');
}
const tiraDeAviso = (titulo, texto, boton, href, clase = '') => `<aside class="aviso-bloqueo${clase}">
  <div class="aviso-texto"><strong>${esc(titulo)}</strong><p>${esc(texto)}</p></div>
  <a class="boton boton-linea boton-chico" href="${href}">${boton}</a></aside>`;

async function loadGuardados() {
  const loadSeq = ++state.loadSeq;
  const avisar = (...aviso) => { $('empty').hidden = false; $('empty').innerHTML = emptyState(...aviso); };
  setResultText('Buscando…');
  limpiarAlrededor();
  ultimoAviso = null;
  $('legend').innerHTML = '';
  if (!auth.token) {
    pintarFichas([]);
    avisar('Entra para ver tus guardados', 'Con tu cuenta los tienes en cualquier dispositivo.');
    setResultText('');
    return;
  }
  renderLoadingSkeletons(6);
  let props = [];
  try {
    const d = await pedirGuardados('/api/favorites?full=1');
    if (!d || loadSeq !== state.loadSeq) return;
    props = d.properties || [];
  } catch (e) {
    if (loadSeq !== state.loadSeq) return;
    pintarFichas([]);
    clearLoadingSkeletons();
    avisar('No se pudo cargar', 'Puede ser tu conexión o el servidor.', botonReintentar());
    setResultText('No disponible');
    return;
  }
  clearLoadingSkeletons();
  pintarFichas(props);
  setResultText(props.length + ' guardado' + (props.length === 1 ? '' : 's'));
  if (props.length >= 2) {
    $('legend').innerHTML = '<a class="boton boton-linea boton-chico compare-cta" href="/comparador">Compararlos</a>';
  }
  if (props.length === 0) avisar('Sin guardados aún', 'Toca el corazón en cualquier inmueble para guardarlo aquí.');
}

function renderPager(total, page, pages, meta = {}) {
  const el = $('pager');
  if (pages <= 1) { el.innerHTML = ''; return; }
  // Recorrer cientos de páginas cuesta caro en la base y no ayuda a encontrar.
  const aviso = meta.paginasLimitadas
    ? `<p class="pinfo-nota">Se pueden recorrer las primeras ${pages} páginas. Para llegar al resto, filtra por ciudad, precio o tipo.</p>` : '';
  const boton = (p, dentro, extra = '') => `<button type="button" data-page="${p}"${extra}>${dentro}</button>`;
  const cerca = [...new Set([1, 2, pages - 1, pages, page - 1, page, page + 1])].filter((p) => p >= 1 && p <= pages).sort((a, b) => a - b);
  const numeros = cerca.map((p, i) => (
    (i && p - cerca[i - 1] > 1 ? '<span class="ell" aria-hidden="true">…</span>' : '')
    + boton(p, p, p === page ? ' aria-current="page"' : ` aria-label="Página ${p}"`))).join('');
  el.innerHTML = `<p class="pinfo">Página ${page} de ${pages}</p>${aviso}`
    + boton(page - 1, '‹', ` aria-label="Página anterior"${page <= 1 ? ' disabled' : ''}`) + numeros
    + boton(page + 1, '›', ` aria-label="Página siguiente"${page >= pages ? ' disabled' : ''}`);
}
$('pager').addEventListener('click', (e) => {
  const boton = e.target.closest('[data-page]');
  if (!boton || boton.disabled || boton.hasAttribute('aria-current')) return;
  void load(Number(boton.dataset.page));
  $('results').focus({ preventScroll: true });
  $('results').scrollIntoView({ block: 'start', behavior: suave() });
});

/** Qué es cada ficha. Las listas mezcladas lo traen puesto; las demás, por su sección. */
const cardKind = (p) => p._kind ?? { remates: 'remate', bancos: 'banco' }[state.tab] ?? 'portal';
/** Las ilustraciones que se ponen a los avisos sin foto. En una lista no se enseñan: parecerían el inmueble. */
const ES_ILUSTRACION = /placeholders\/ai\//;

/** Lo que `tarjetas.js` necesita saber de esta página para pintar una ficha. */
function opcionesDeTarjeta(p, kind) {
  return {
    href: enlaceDeFicha(kind, p.id),
    foto: fotosDe(p)[0],
    modulos: modulosDe(p.type ?? p.property_type),
    corazon: favBtn(kind, p.id),
    limite: CUPO_FREE_MENSUAL,
  };
}

/** Pone fichas al final de una caja, con la forma que pida su clase. */
function renderCards(items, target = $('grid')) {
  const vista = vistaDe(target);
  const { tarjeta, fila, filaDeRemate } = RadarTarjetas;
  target.insertAdjacentHTML('beforeend', items.map((p) => {
    const kind = cardKind(p);
    const opciones = opcionesDeTarjeta(p, kind);
    if (vista === 'dias') return filaDeRemate(p, opciones);
    return vista === 'lista' ? fila(p, kind, opciones) : tarjeta(p, kind, opciones);
  }).join(''));
}
// Una ficha se abre encima de la página. Con otra tecla puesta, el enlace se abre como cualquier enlace.
document.addEventListener('click', (e) => {
  const enlace = e.target.closest?.('a[data-kind][data-id]');
  if (!enlace || conTecla(e)) return;
  e.preventDefault();
  window.__openRec(enlace.dataset.kind, enlace.dataset.id);
});

/** BBVA y Aval no mandan fotos: mandan una hoja con la dirección, el teléfono y la foto dentro. */
const ES_HOJA = /\/inmuebles-pdf\/(?!placeholders\/)/;
/** Las imágenes de un inmueble. La hoja del banco va la última: es para leerla, no para reconocerlo. */
function imgList(p) {
  const todas = [...new Set([p._foto_banco, p.image_url, ...(Array.isArray(p.features?.images) ? p.features.images : [])])].filter(Boolean);
  return [...todas.filter((u) => !ES_HOJA.test(u)), ...todas.filter((u) => ES_HOJA.test(u))];
}
/** Lo que contesta `/img/banco/…` cuando la hoja no traía foto: una imagen de un punto. */
const esHuecoDeFoto = (imagen) => imagen.naturalWidth === 1 && imagen.src.includes('/img/banco/');

/**
 * (definido arriba) Las fotos "genéricas" de los remates viven en Supabase Storage pesando ~1,9 MB
 * cada una: con 24 tarjetas eran 45 MB por pantalla y las tarjetas salían en
 * blanco mientras descargaban. Las mismas imágenes, optimizadas, se sirven desde
 * /img/ph (~95 KB). Si algún día aparece un tipo nuevo, cae al remoto.
 */
const PH_LOCAL = ['parking', 'apartment', 'house', 'lot', 'vehicle', 'farm', 'office', 'commercial', 'rights', 'unknown'];
function imgSrc(url) {
  if (!url) return url;
  const m = /placeholders\/ai\/([a-z]+)\.png$/.exec(url);
  return m && PH_LOCAL.includes(m[1]) ? `/img/ph/${m[1]}.jpg` : url;
}
function safeMediaUrl(url) {
  try {
    const parsed = new URL(String(imgSrc(url)), location.origin);
    return ['http:', 'https:'].includes(parsed.protocol) ? parsed.href : '/img/ph/unknown.jpg';
  } catch {
    return '/img/ph/unknown.jpg';
  }
}
function safeExternalUrl(url) {
  try {
    const parsed = new URL(String(url), location.origin);
    return ['http:', 'https:'].includes(parsed.protocol) ? parsed.href : '#';
  } catch {
    return '#';
  }
}

const tieneCuotaParte = (p) => p && p.cuota_parte != null && Number(p.cuota_parte) !== 100;
/** ¿El servidor entregó esta ficha recortada por plan? */
const esBloqueada = (p) => p && p._bloqueada === true;

/*
 * Aquí vivía «Verificado hace N días».
 *
 * Se retiró del portal cuando el cliente preguntó qué significaba y, al
 * explicárselo, dijo que no era relevante. Ahora sale también de las fichas de
 * banco, que era donde quedaba, por la misma razón llevada hasta el final: la
 * fecha decía cuándo NUESTRO motor confirmó que el aviso seguía publicado. Es un
 * dato de nuestra operación, no del inmueble, y quien compara tres locales no
 * tiene por qué cargar con él.
 *
 * Lo que el visitante sí necesita saber —que un aviso puede haberse vendido o
 * retirado en su fuente— no depende de esta etiqueta: está dicho en el pie, en
 * una frase, para todas las fichas a la vez.
 */

/**
 * ¿Sabemos qué clase de bien se subasta?
 *
 * Uno de cada seis avisos del juzgado llega sin tipo, y la tarjeta lo titulaba
 * «Inmueble», al lado de las que dicen «Casa» o «Local». Se lee como un dato
 * —vivienda genérica— cuando lo que pasa es que no lo sabemos: ese mismo aviso
 * puede ser un lote, una bodega o hasta un vehículo, y son decisiones de compra
 * distintas. Decir que falta cuesta una línea y no engaña a nadie.
 */
const tipoIdentificado = (t) => Boolean(t) && t !== 'other' && t !== 'others';
const TIPO_POR_CONFIRMAR = 'Tipo por confirmar';

const fmtArea = (a) => (Number.isInteger(+a) ? a : (+a).toFixed(1)) + ' m²';

// Días hasta la audiencia → badge sobre la foto (pedido del cliente).
function daysToAuction(iso) {
  if (!iso) return null;
  const d = new Date(iso + 'T12:00:00');
  return Math.round((d - new Date()) / 86400000);
}

// ── Calculadora de gastos de compra (pedido del cliente) ──
// Tarifas Colombia (estimadas): notaría ~0.54% repartida 50/50 → comprador 0.27%;
// impuesto de registro (beneficencia) ~1%; derechos de registro ~0.5%.
//
// Estos tres porcentajes ya NO son fijos: los edita el administrador desde
// /admin y llegan por `/api/config`. Los de aquí son el valor de arranque y el
// de respaldo — se usan tal cual mientras la respuesta viaja, y para siempre si
// la tabla de parámetros todavía no está aplicada en la base. La calculadora
// nunca se queda sin porcentajes ni muestra ceros.
const GASTOS = { notaria: 0.0027, impuesto: 0.01, derechos: 0.005 };

/** Porcentaje tal como se escribe en Colombia: 0,0027 → «0,27 %». */
const pctGasto = (fraccion) => `${(fraccion * 100).toLocaleString('es-CO', {
  minimumFractionDigits: 0, maximumFractionDigits: 2,
})} %`;

/**
 * Trae los porcentajes vigentes. Cualquier fallo se traga a propósito: los
 * valores de arranque ya son correctos y una ficha sin calculadora sería peor
 * que una calculadora con las tarifas del mes pasado.
 */
async function cargarParametrosGastos() {
  try {
    const r = await fetch('/api/config');
    const config = await r.json();
    const g = config && config.gastos;
    if (!g) return;
    // Se comprueba uno por uno: si el servidor degradó a valores por defecto
    // manda exactamente los mismos números, y si mandara basura no se pisa lo
    // que ya funciona.
    for (const [clave, valor] of [
      ['notaria', g.notaria], ['impuesto', g.impuestoRegistro], ['derechos', g.derechosRegistro],
    ]) {
      if (typeof valor === 'number' && Number.isFinite(valor) && valor >= 0 && valor <= 0.05) {
        GASTOS[clave] = valor;
      }
    }
  } catch { /* se sigue con los valores de arranque */ }
}

function calcGastos(valor, mode) {
  const lines = [];
  // La etiqueta lleva el porcentaje que se está aplicando de verdad. Antes era
  // texto fijo («1%»): con las tarifas editables, un rótulo que no siguiera al
  // número sería una mentira sobre la propia cuenta que muestra al lado.
  if (mode !== 'remate') lines.push([`Gastos de notaría (comprador ~${pctGasto(GASTOS.notaria)})`, valor * GASTOS.notaria]);
  lines.push([`Impuesto de registro (${pctGasto(GASTOS.impuesto)})`, valor * GASTOS.impuesto]);
  lines.push([`Derechos de registro (${pctGasto(GASTOS.derechos)})`, valor * GASTOS.derechos]);
  const total = lines.reduce((a, [, v]) => a + v, 0);
  return { lines, total, pct: valor ? (total / valor) * 100 : 0 };
}
function renderCalc(valor, mode) {
  const { lines, total, pct } = calcGastos(valor, mode);
  const rows = lines.map(([l, v]) => `<div class="calc-row"><span>${l}</span><strong>${fmtCOP(Math.round(v))}</strong></div>`).join('');
  const tot = `Gastos estimados: <strong>${fmtCOP(Math.round(total))}</strong> <span>(~${pct.toFixed(1)}% del valor)</span>`;
  const grand = `<span>${mode === 'remate' ? 'Base + registro estimado' : 'Costo estimado de adquisición'}</span><strong>${fmtCOP(Math.round(valor + total))}</strong>`;
  return { rows, tot, grand, expenses: total, acquisitionTotal: valor + total };
}
function calcRentalYield(acquisitionTotal, monthlyRent, monthlyAdmin = 0) {
  const annualGross = monthlyRent * 12;
  const vacancy = annualGross * 0.08;
  const maintenance = annualGross * 0.05;
  const annualNet = Math.max(0, annualGross - vacancy - maintenance - monthlyAdmin * 12);
  return {
    grossYield: acquisitionTotal > 0 ? (annualGross / acquisitionTotal) * 100 : 0,
    netYield: acquisitionTotal > 0 ? (annualNet / acquisitionTotal) * 100 : 0,
    annualNet,
  };
}
function renderRentalYield(acquisitionTotal, monthlyRent, monthlyAdmin) {
  // «Canon» es palabra de abogado y el campo de arriba ya se llama «Valor de
  // arrendamiento mensual»: la ayuda pedía en otro idioma lo mismo que el campo.
  // `.rent-desglose` y no un `<span>` pelado: al rediseñar el bloque se retiraron
  // `.rent-result span { color:#6b7280; font-size:.74rem }` dándolas por
  // huérfanas, y no lo eran —esta frase es el estado con el que ARRANCA el
  // bloque en toda ficha—. Sin regla que la alcance heredaba el cuerpo de la
  // ficha: 16 px casi negros, el texto más grande del recuadro, una pista
  // gritando más que el dato al que ayuda. Es la misma clase que viste el
  // desglose de debajo, que es exactamente lo que esta frase es.
  if (!monthlyRent) return '<p class="rent-desglose">Escribe cuánto crees que podrías cobrar de arriendo al mes para calcular la rentabilidad.</p>';
  // Sin valor base no hay porcentaje que dar, y callarlo salía peor que decirlo.
  //
  // `calcRentalYield` devuelve 0 en los dos rendimientos cuando no hay sobre qué
  // dividir, pero `annualNet` solo depende del arriendo y sobrevive intacto. Al
  // subir esa cifra al mismo recuadro que el porcentaje —antes iba al pie del
  // bloque— la tarjeta pasó a decir «0.0 %» y dos renglones más abajo
  // «$26.100.000 al año», una encima de otra y sin nada que las reconcilie.
  //
  // Y no es un caso raro: se ve cada vez que alguien BORRA el valor base para
  // escribir otro, porque el recálculo va en cada pulsación.
  if (!(acquisitionTotal > 0)) return '<p class="rent-desglose">Escribe el valor base de la compra, arriba, para saber qué rentabilidad deja ese arriendo.</p>';
  const result = calcRentalYield(acquisitionTotal, monthlyRent, monthlyAdmin);
  // Un 31% bruto anual sale de la calculadora sin que nada avise de que es
  // extraordinario, y quien no ha invertido nunca no tiene con qué compararlo:
  // se lo lleva como expectativa. Casi siempre viene de un precio de oferta
  // atípico o de un arriendo estimado de más, no de un negocio irrepetible.
  const fueraDeRango = result.grossYield > 12;
  const aviso = fueraDeRango
    ? `<p class="rent-atipico">${ic('alert')}<span><strong>Revisa este número.</strong> En Colombia lo habitual
       es entre 5% y 8% bruto anual. Uno muy por encima suele venir de un precio de oferta atípico o de un
       arriendo estimado de más.</span></p>`
    : '';
  // Las dos cifras van juntas y en su orden de importancia: la NETA primero,
  // porque es la que queda después de vacancia, mantenimiento y administración
  // —o sea, la que se cobra—, y la bruta al lado como referencia de mercado.
  // Antes salían en diagonal y se leían como dos datos sueltos: el aviso era el
  // primer hijo del grid de dos columnas, así que ocupaba media celda y empujaba
  // la bruta a la derecha y la neta a la fila de abajo. De ahí los renglones de
  // veinte caracteres y el hueco.
  const descuentos = ['8% de vacancia', '5% de mantenimiento']
    .concat(monthlyAdmin > 0 ? [`${fmtCOP(Math.round(monthlyAdmin))}/mes de administración`] : []);
  return `${aviso}
    <div class="rent-cifras">
      <div class="rent-cifra es-principal">
        <span>Rentabilidad neta estimada</span>
        <strong>${result.netYield.toFixed(1)}%</strong>
        <em>${fmtCOP(Math.round(result.annualNet))} al año</em>
      </div>
      <div class="rent-cifra">
        <span>Bruta anual</span>
        <strong>${result.grossYield.toFixed(1)}%</strong>
        <em>antes de gastos</em>
      </div>
    </div>
    <p class="rent-desglose">La neta descuenta ${enumerar(descuentos)}.${
      monthlyAdmin > 0 ? '' : ' No incluye administración ni predial: si los hay, escríbelos arriba.'
    }</p>`;
}
window.__recalcGastos = function (input) {
  const calc = input.closest('.calc');
  const valor = Number((input.value || '').replace(/[^0-9]/g, '')) || 0;
  const { rows, tot, grand } = renderCalc(valor, calc.dataset.mode);
  calc.querySelector('.calc-rows').innerHTML = rows;
  calc.querySelector('.calc-total').innerHTML = tot;
  calc.querySelector('.calc-grand').innerHTML = grand;
  pintarBotonDeGuardar(calc);
  const rentResult = calc.querySelector('.rent-result');
  if (rentResult) {
    const rent = Number((calc.querySelector('[data-rent]')?.value || '').replace(/[^0-9]/g, '')) || 0;
    const admin = Number((calc.querySelector('[data-admin]')?.value || '').replace(/[^0-9]/g, '')) || 0;
    rentResult.innerHTML = renderRentalYield(valor + renderCalc(valor, calc.dataset.mode).expenses, rent, admin);
  }
};
window.__recalcRent = function (input) {
  const calc = input.closest('.calc');
  const valor = Number((calc.querySelector('.calc-input')?.value || '').replace(/[^0-9]/g, '')) || 0;
  const rent = Number((calc.querySelector('[data-rent]')?.value || '').replace(/[^0-9]/g, '')) || 0;
  const admin = Number((calc.querySelector('[data-admin]')?.value || '').replace(/[^0-9]/g, '')) || 0;
  const { acquisitionTotal } = renderCalc(valor, calc.dataset.mode);
  calc.querySelector('.rent-result').innerHTML = renderRentalYield(acquisitionTotal, rent, admin);
  pintarBotonDeGuardar(calc);
};
/** Lo que hay escrito en la calculadora, que es lo que se guarda. */
function simulacionEscrita(calc) {
  const numero = (campo) => Number((calc.querySelector(campo)?.value || '').replace(/[^0-9]/g, '')) || 0;
  return { base: numero('.calc-input'), monthlyRent: numero('[data-rent]'), monthlyAdmin: numero('[data-admin]') };
}
/** «Guardada» solo si lo que hay escrito es lo que está guardado. */
function pintarBotonDeGuardar(calc) {
  const boton = calc.querySelector('[data-save-simulation]');
  if (!boton) return;
  const guardada = savedSimulations.get(favKey(calc.dataset.kind, calc.dataset.id));
  const esLaEscrita = guardada && Object.entries(simulacionEscrita(calc)).every(([campo, valor]) => Number(guardada[campo] || 0) === valor);
  boton.textContent = calc.dataset.guardando ? 'Guardando…'
    : esLaEscrita ? 'Simulación guardada ✓'
      : guardada ? 'Actualizar simulación' : 'Guardar simulación';
}

/**
 * La lista de simulaciones guardadas (B1).
 *
 * El panel decía «3 simulaciones» y no había dónde verlas: los números vivían
 * dentro de la ficha que los originó, y para recuperarlos había que acordarse de
 * qué inmueble era y volver a buscarlo. Guardar algo que luego no se encuentra
 * es la peor forma de ofrecer que se guarde.
 *
 * Cada fila lleva lo que pide el requisito —inmueble, fecha, canon simulado y
 * rentabilidad— y la acción de volver a la ficha.
 */
function abrirSimulaciones() {
  pintarSimulaciones();
  showModal('simulaciones');
}
/** Las que se están borrando: su botón lo dice mientras la cuenta contesta. */
const borrando = new Set();
function pintarSimulaciones() {
  const lista = [...savedSimulations.values()]
    .sort((a, b) => String(b.savedAt || '').localeCompare(String(a.savedAt || '')));

  const filas = lista.map((s) => {
    // La rentabilidad se recalcula con lo guardado en vez de guardarse aparte:
    // así una simulación vieja se lee con las reglas de gastos de HOY, que es lo
    // que el usuario vería si volviera a abrir la ficha.
    const anual = Number(s.monthlyRent) > 0 && Number(s.acquisitionTotal) > 0
      ? ((Number(s.monthlyRent) - Number(s.monthlyAdmin || 0)) * 12) / Number(s.acquisitionTotal) * 100
      : null;
    const fecha = s.savedAt
      ? new Date(s.savedAt).toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' })
      : '—';
    return `<article class="sim-fila">
      <div class="sim-datos">
        <h4>${esc(s.title || 'Inmueble')}</h4>
        <p class="sim-meta">${s.city ? esc(nombreCiudad(s.city)) + ' · ' : ''}Simulada el ${esc(fecha)}</p>
        <dl class="sim-cifras">
          <div><dt>Valor simulado</dt><dd>${fmtCOP(Number(s.base) || 0)}</dd></div>
          <div><dt>Costo total estimado</dt><dd>${fmtCOP(Number(s.acquisitionTotal) || 0)}</dd></div>
          <div><dt>Arriendo mensual</dt><dd>${Number(s.monthlyRent) > 0 ? fmtCOP(Number(s.monthlyRent)) : 'sin simular'}</dd></div>
          <div><dt>Rentabilidad anual</dt><dd>${anual != null ? `${anual.toFixed(1)}%` : '—'}</dd></div>
        </dl>
      </div>
      <div class="sim-acciones">
        <button type="button" class="sim-abrir" data-sim-abrir data-kind="${esc(s.kind)}" data-id="${esc(s.id)}">Abrir la ficha</button>
        <button type="button" class="sim-borrar" data-sim-borrar data-key="${esc(s.key)}"${borrando.has(s.key) ? ' disabled>Borrando…' : '>Borrar'}</button>
      </div>
    </article>`;
  }).join('');

  $('modal-content').innerHTML = `<div class="simulaciones">
    <h2>Tus simulaciones guardadas</h2>
    <p class="sim-intro">Los números que ajustaste en cada ficha. Se guardan con tu cuenta, así que
      los tienes en cualquier dispositivo donde inicies sesión.</p>
    ${lista.length ? filas : '<p class="sim-vacio">Todavía no has guardado ninguna. En la calculadora de cualquier ficha, ajusta el valor y pulsa «Guardar simulación».</p>'}
  </div>`;
}
/** Solo si es lo que hay abierto: mientras la cuenta contestaba se pudo pasar a otra cosa. */
function repintarSimulaciones() {
  if (historial.capaActual()?.ventana !== 'simulaciones') return;
  pintarSimulaciones();
  // Con la fila se va el botón que tenía el foco, y el teclado se quedaba detrás de la ventana.
  if (!$('modal').contains(document.activeElement)) $('modal-close').focus({ preventScroll: true });
}
async function borrarSimulacion(key) {
  borrando.add(key);
  repintarSimulaciones();
  await cambiarSimulacion(key, null);
  borrando.delete(key);
  repintarSimulaciones();
  refrescarMiRadar();
}

document.addEventListener('click', (e) => {
  if (e.target.closest?.('[data-ver-simulaciones]')) { abrirSimulaciones(); return; }

  const borrar = e.target.closest?.('[data-sim-borrar]');
  if (borrar) { void borrarSimulacion(borrar.dataset.key); return; }

  const abrir = e.target.closest?.('[data-sim-abrir]');
  if (abrir) void abrirFichaDeSimulacion(abrir.dataset.kind, abrir.dataset.id);
});

/**
 * Vuelve a la ficha desde la lista de simulaciones.
 *
 * Se pide al servidor en vez de guardarse la ficha entera con la simulación: el
 * precio, el descuento y hasta la disponibilidad cambian, y devolver una copia
 * de hace tres semanas sería enseñar un inmueble que quizá ya no existe. Y el
 * servidor aplica el muro igual que en cualquier otra vía.
 */
async function abrirFichaDeSimulacion(kind, id) {
  if (!kind || !id) return;
  if (!auth.token) { showToast('Inicia sesión para volver a la ficha.'); return; }
  // La lista se queda debajo: «atrás» vuelve a ella, para abrir la siguiente.
  const capa = historial.abrir({ kind, id });
  if (!capa) return;
  await ensenarFicha(capa, recordarFicha(capa.ficha, pedirJSON('/api/propiedades', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refs: [{ kind, id }] }),
    plazo: 25_000, // Es una lectura, aunque vaya por POST.
  }).then((r) => {
    if (!r.properties?.length) throw new Error(FICHA_QUE_NO_ESTA);
    return { data: r.properties[0] };
  })));
}

async function saveSimulation(calc) {
  const { kind, id, mode } = calc.dataset;
  const escrita = simulacionEscrita(calc);
  if (!escrita.base || !kind || !id || calc.dataset.guardando) return;
  const { expenses, acquisitionTotal } = renderCalc(escrita.base, mode);
  const key = favKey(kind, id);
  const enLaCuenta = !!auth.token;
  const estado = calc.querySelector('.calc-save-status');
  // Sin apagar el botón: quien va con el teclado perdería el sitio.
  calc.dataset.guardando = '1';
  if (estado) estado.textContent = '';
  pintarBotonDeGuardar(calc);
  const guardada = await cambiarSimulacion(key, {
    key,
    kind,
    id,
    title: calc.dataset.title || 'Inmueble',
    city: calc.dataset.city || '',
    mode: mode || 'compra',
    ...escrita,
    expenses: Math.round(expenses),
    acquisitionTotal: Math.round(acquisitionTotal),
    savedAt: new Date().toISOString(),
  });
  delete calc.dataset.guardando;
  pintarBotonDeGuardar(calc);
  if (!guardada) return;
  refrescarMiRadar();
  if (estado) {
    // Donde se acabó la sesión de alguien solo pasa a su cuenta.
    const alEntrar = RadarSesion.ultimaCuenta()?.de ? 'Si entras con la misma cuenta de antes' : 'Al entrar en tu cuenta';
    estado.textContent = enLaCuenta
      ? 'Guardada en tu cuenta: la tienes en cualquier dispositivo.'
      : `Guardada en este dispositivo. ${alEntrar}, pasa a ella.`;
  }
  showToast(enLaCuenta ? 'Simulación guardada en tu cuenta.' : 'Simulación guardada en este dispositivo.');
}
// ── Análisis preliminar automático del aviso (pedido del cliente) ──
// Rule-based: escanea la publicación + tipo + números y señala banderas para
// el inversionista. NO sustituye asesoría legal. Upgradeable a IA real luego.
function analisisRemate(p) {
  const f = p.features || {};
  const text = `${f.copia_publicacion || ''} ${p.description || ''} ${f.title_raw || ''}`.toLowerCase();
  const flags = [];
  const pct = p.minimum_bid && p.appraisal_value ? Math.round((p.minimum_bid / p.appraisal_value) * 100) : (p.minimum_bid_pct || null);
  // Positivos (+)
  //
  // La base del 70% NO es un punto a favor de este remate: es la ley, y sale
  // igual en todos. Presentarla como «margen estimado bajo el valor comercial»,
  // con el visto verde de los aciertos, le vendía al aficionado un 30% que nadie
  // le garantiza —el avalúo del juzgado puede estar por encima o por debajo del
  // precio real—. La propia portada llama «ruido» a ordenar por ese número. Es el
  // error más caro que alguien puede cometer con esta pantalla, así que pasa a
  // ser un dato neutro y explicado, no un premio.
  if (pct && pct < 70) {
    flags.push(['pos', `Postura al ${pct}% del avalúo: por debajo del 70% habitual, porque esta subasta ya va en segunda o tercera licitación.`]);
  } else if (pct) {
    flags.push(['info', `La postura mínima es el ${pct}% del avalúo fijado por el juzgado. Es la base legal de todas las subastas, no un descuento de este bien: el avalúo puede estar por encima o por debajo del precio de mercado.`]);
  }
  // El dato sin la conclusión, y como dato neutro, no como punto a favor.
  //
  // Decía «suelen tener título limpio y bien documentado» y sumaba a los positivos
  // que ascienden la ficha a «buena». Es la misma afirmación que el cliente mandó
  // quitar de la portada: se lee como una garantía jurídica y rebaja la cautela
  // justo donde más cara sale. Que el demandante sea un banco no dice nada sobre
  // los gravámenes, la posesión ni la entrega — eso solo lo dice el expediente.
  if (f.is_bank_plaintiff) {
    flags.push(['info', 'El demandante es un banco, así que el proceso es una ejecución hipotecaria. '
      + 'Eso no garantiza que el inmueble esté libre de riesgos: revisa el expediente, la tradición '
      + 'y las condiciones de entrega antes de participar.']);
  }
  if (/(remate|venta).{0,20}(del|sobre el)\s*100\s*%/.test(text) && !/proindiviso|cuota parte/.test(text)) flags.push(['pos', 'Se remata el 100% del inmueble (no una cuota parte).']);
  // Riesgo alto (!)
  if (/proindiviso|cuota parte|derechos?\s+(de\s+cuota|herenciales|y\s+acciones)|cuota\s+proindiviso|porcentaje\s+del\s+derecho/.test(text) || p.property_type === 'rights') flags.push(['warn', 'Podría rematarse solo una CUOTA/derechos (no el 100%): confirma qué porcentaje se adjudica.']);
  if (/ocupad|arrendad|poseedor|habitad|inquilino|en posesi/.test(text)) flags.push(['warn', 'El inmueble podría estar ocupado/arrendado: la entrega material puede demorar.']);
  const dias = daysToAuction(p.auction_date);
  if (dias != null && dias >= 0 && dias <= 3) flags.push(['warn', `Audiencia ${dias === 0 ? 'HOY' : 'en ' + plural(dias, 'día', 'días')}: poco margen para revisar los documentos del inmueble y hacer el depósito bancario.`]);
  // Cautela (-)
  if (p.property_type === 'lot' || p.property_type === 'farm' || /\bbald[ií]o|predio rural|vereda\b/.test(text)) flags.push(['neg', 'Bien rural/lote: menor liquidez y avalúo más variable.']);
  if (/servidumbre/.test(text)) flags.push(['neg', 'Menciona servidumbre: revisar afectaciones al predio.']);
  if (p.property_type === 'vehicle' || /\bautomotor|n[uú]mero de placa\b/.test(text)) flags.push(['neg', 'Es un vehículo, no un inmueble.']);
  // Nivel global
  const n = (t) => flags.filter((x) => x[0] === t).length;
  let nivel = 'media';
  if (n('warn') >= 1) nivel = 'precaucion';
  else if (n('pos') >= 2 && n('neg') === 0) nivel = 'buena';
  return { nivel, flags };
}
function analisisSection(p) {
  const { nivel, flags } = analisisRemate(p);
  if (!flags.length) return '';
  const meta = {
    buena: [ic('check-circle', 'ic-reicon analysis-icon is-positive'), 'Oportunidad atractiva'],
    media: [ic('magnifier', 'analysis-icon is-review'), 'Requiere revisión'],
    // «Revisar detalladamente» y no «con cuidado», con icono de información y no
    // de alerta. Es lo único que el cliente pidió cambiar aquí por ahora, y va en
    // la dirección del informe: la comunicación de remates debe hablar desde el
    // control y la verificación, no desde el miedo. «Cuidado» y un triángulo rojo
    // dicen «esto es peligroso»; «detalladamente» dice «esto se mira despacio»,
    // que es exactamente lo que hay que hacer y lo que el Radar ayuda a hacer.
    precaucion: [ic('info', 'analysis-icon is-review'), 'Revisar detalladamente'],
  }[nivel];
  const icon = {
    pos: ic('check-circle', 'ic-reicon analysis-icon is-positive'),
    warn: ic('alert-triangle', 'ic-reicon analysis-icon is-warning'),
    neg: ic('magnifier', 'analysis-icon is-review'),
    // Ni acierto ni riesgo: contexto. La balanza —la misma de la pestaña de
    // remates— dice «esto lo fija la ley», que es justo lo que hay que entender
    // para no leer la base del 70% como un descuento conseguido.
    info: ic('scale', 'analysis-icon is-review'),
  };
  return `<div class="section"><h3>Análisis preliminar automático</h3>
    <div class="analisis analisis-${nivel}">
      <div class="analisis-head">${meta[0]} <strong>${meta[1]}</strong></div>
      <ul class="analisis-list">${flags.map(([t, txt]) => `<li>${icon[t]} ${txt}</li>`).join('')}</ul>
      ${/* La coletilla «Análisis automático orientativo… no sustituye el estudio
            de títulos ni la asesoría legal» se retiró por decisión del cliente.
            El propio título ya dice «preliminar automático», y la advertencia de
            comprobar el expediente tiene su propia sección, además del pie legal
            y la política. Repetirla aquí no añadía cautela: la diluía, y restaba
            crédito a las señales que la lista acababa de dar. */ ''}
    </div></div>`;
}

// ---------- Análisis con IA (OpenAI, bajo demanda) ----------
function aiSection(kind, id) {
  if (!id) return '';
  return `<div class="section"><h3>Análisis con IA</h3>
    <div class="ai-wrap">
      <button class="ai-btn" data-ai-kind="${esc(kind)}" data-ai-id="${esc(id)}">${ic('spark')} Analizar esta oportunidad con IA</button>
      <p class="ai-hint">Compara contra el mercado de la zona (FincaRaíz) y da una opinión preliminar de inversión.</p>
    </div></div>`;
}
const COPn = (n) => (n == null ? '—' : '$' + Math.round(n).toLocaleString('es-CO'));

/**
 * Aquí vivía el aviso «Confianza baja».
 *
 * Se retiró por decisión del cliente: en pantalla se leía como una advertencia
 * sobre el propio dato que acompañaba, y en fichas donde el porcentaje era el
 * único argumento acababa desarmando la ficha entera.
 *
 * Lo que sostiene la comparación —contra qué se comparó y con cuántos
 * comparables— sigue estando, en «Comparado contra …» y en el contador. Son los
 * mismos dos hechos, dichos sin alarma. Si en algún momento se quiere volver a
 * limitar el alcance, el camino no es el aviso: es subir el umbral para que una
 * comparación contra la ciudad entera no llegue a llamarse «Oportunidad Fuerte».
 */

function marketCtxHtml(m) {
  if (!m || !m.n) return '';
  const scopeIcon = ic(m.scope === 'ciudad' ? 'map' : 'pin');
  const scopeLbl = m.scope === 'ciudad' ? `${esc(nombreCiudad(m.city))} · toda la ciudad` : esc(m.scope_label || 'sector');
  const criterios = criteriosDelTipo(m.criteria, m.type ?? fichaEnPantalla?.tipo);
  const crit = criterios.length
    ? `<div class="crit-chips" style="margin-bottom:10px">${criterios.map((c) => `<span class="crit-chip">${esc(c)}</span>`).join('')}</div>`
    : '';
  return `<div class="ai-scope">${scopeIcon} Comparado contra <strong>${scopeLbl}</strong></div>
  ${crit}
  <div class="ai-mkt">
    <div><span class="l">Precio medio de comparables</span><strong>${COPn(m.median_total)}</strong>${m.median_ppm2 ? `<span class="sub">${COPn(m.median_ppm2)}/m²</span>` : ''}</div>
    <!-- «Cuartil bajo (P25)» decía lo mismo en estadístico. Quien compra un
         apartamento no tiene por qué saber qué es un percentil, y aquí sobra:
         el dato es «el 25% más barato de la zona empieza en esta cifra». -->
    <div><span class="l">El 25% más barato</span><strong>${COPn(m.p25_total)}</strong></div>
    <div><span class="l">Comparables</span><strong>${m.n}</strong><span class="sub">${m.matched_type ? 'mismo tipo' : 'tipos mezclados'}</span></div>
  </div>`;
}
/**
 * Cómo se llama aquí el paso de comprobar antes de comprometerse.
 *
 * Solo en un remate se puja. Un activo de banco se negocia y se firma, así que
 * «Verificar antes de pujar» sobre una ficha de Bancos le hace creer al lector
 * que ese inmueble también sale a subasta —y con ello, que hay una fecha, un
 * depósito previo y otros postores compitiendo—. Nada de eso existe ahí.
 */
const tituloDueDiligence = (kind) => (kind === 'remate' ? 'Verificar antes de pujar' : 'Verificar antes de comprar');

function renderAI(result, kind) {
  const m = result.market;
  if (!result.ok) {
    if (result.needs_key) {
      return `${marketCtxHtml(m)}<div class="ai-note">${ic('alert-triangle', 'ic-reicon analysis-icon is-warning')}<span>La opinión con IA aún no está activa: falta configurar la clave de OpenAI en el servidor. Arriba ves los comparables de mercado de la zona.</span></div>`;
    }
    // Un análisis retirado por no cuadrar con el motor no es una avería, y
    // presentarlo como tal («No se pudo generar…») invita a recargar esperando
    // que aparezca. El servidor lo distingue y manda el texto ya redactado.
    if (result.sin_verificar) {
      return `${marketCtxHtml(m)}<div class="ai-note">${ic('magnifier', 'analysis-icon is-review')}<span>${esc(result.error)}</span></div>`;
    }
    // Tampoco lo es que la ficha esté cerrada para esta cuenta.
    if (result.requiere) return `<div class="ai-note">${ic('lock')}<span>${esc(result.error)}</span></div>`;
    return `${marketCtxHtml(m)}<div class="ai-note">No se pudo generar el análisis: ${esc(result.error || 'error')}.</div>`;
  }
  const ai = result.ai;
  const meta = {
    atractiva: [ic('check-circle', 'ic-reicon analysis-icon is-positive'), 'Atractiva', 'ai-buena'],
    neutral: [ic('magnifier', 'analysis-icon is-review'), 'Neutral', 'ai-media'],
    riesgosa: [ic('alert-triangle', 'ic-reicon analysis-icon is-warning'), 'Riesgosa', 'ai-precaucion'],
  }[ai.veredicto] || [ic('magnifier', 'analysis-icon is-review'), ai.veredicto, 'ai-media'];
  const li = (arr) => (arr && arr.length ? `<ul class="ai-list">${arr.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '<p class="ai-empty">—</p>');
  // La diferencia se calcula AQUÍ, con el precio de la ficha y el estimado del
  // propio modelo. Antes se usaba el `descuento_estimado_pct` que él devuelve, y
  // el signo de ese campo venía invertido en dos de cada tres análisis: la ficha
  // mostraba «Descuento estimado −40%» en verde mientras el resumen del mismo
  // modelo decía, dos líneas más abajo, que el precio está «significativamente
  // superior al estimado de mercado». Restar dos números que ya están en pantalla
  // no puede contradecirlos.
  const precioFicha = Number(fichaEnPantalla?.kind === 'remate' ? result?.property?.minimum_bid : result?.property?.price)
    || Number(result?.property?.price) || null;
  const estimado = Number(ai.estimado_mercado_cop) || null;
  const difPct = precioFicha && estimado ? Math.round(((estimado - precioFicha) / estimado) * 1000) / 10 : null;
  const masBarato = difPct != null && difPct >= 0;
  const estim = ai.estimado_mercado_cop != null
    ? `<div class="ai-estim"><div><span class="l">Valor de mercado estimado</span><strong>${COPn(ai.estimado_mercado_cop)}</strong></div>${difPct != null ? `<div><span class="l">${masBarato ? 'Por debajo del estimado' : 'Por encima del estimado'}</span><strong style="color:${masBarato ? '#16a34a' : '#dc2626'}">${masBarato ? '−' : '+'}${Math.abs(difPct)}%</strong></div>` : ''}</div>`
    : '';
  return `<div class="aiblock ${meta[2]}">
      <div class="ai-head">${meta[0]} <strong>${esc(meta[1])}</strong> <span class="ai-score">${Number(ai.puntaje) || 0}/100</span></div>
      <p class="ai-resumen">${esc(ai.resumen)}</p>
      ${estim}
      ${marketCtxHtml(m)}
      <div class="ai-cols">
        <div><h4>${ic('check-circle', 'ic-reicon analysis-icon is-positive')} A favor</h4>${li(ai.a_favor)}</div>
        <div><h4>${ic('alert-triangle', 'ic-reicon analysis-icon is-warning')} En contra</h4>${li(ai.en_contra)}</div>
      </div>
      <h4>${ic('magnifier', 'analysis-icon is-review')} ${tituloDueDiligence(kind)}</h4>${li(ai.riesgos_due_diligence)}
      <p class="ai-reco"><strong>Recomendación:</strong> ${esc(ai.recomendacion)}</p>
      <p class="ai-meta">Generado por IA (${esc(ai._meta?.model || 'modelo')}) · ${ai._meta?.comparables_n ?? m?.n ?? 0} comparables${result.cached ? ' · cacheado' : ''}. Opinión orientativa; no sustituye estudio de títulos ni asesoría profesional.</p>
    </div>`;
}
// Recomendaciones: otras oportunidades en la misma ciudad (cruzando fuentes).
// Los mismos nombres que las pestañas. Estas etiquetas aparecen en «Otras
// oportunidades cercanas», dentro de una ficha: con los nombres viejos se leía
// «Banco» a dos dedos de una barra que dice «Inmuebles de banco», y el usuario
// no tiene por qué deducir que son lo mismo.
const RKIND = { portal: ['home', 'Portales'], banco: ['bank', 'Inmuebles de banco'], remate: ['scale', 'Remates judiciales'] };
window.__recFallback = (foto) => { foto.outerHTML = `<div class="rec-ph">${ic('home', 'ic-lg')}</div>`; };
function recCard(r) {
  const k = RKIND[r.kind] || ['home', r.kind];
  const ph = `<div class="rec-ph">${ic(k[0], 'ic-lg')}</div>`;
  const img = r.image
    ? `<img src="${esc(safeMediaUrl(r.image))}" loading="lazy" alt="${esc(nombreInmueble(r.type, r.city))}" data-rec-image>`
    : ph;
  const disc = r.discount_pct != null ? `${Math.round(r.discount_pct)}% ${esc(r.metric_label || '')}` : '';
  // El tipo del inmueble se lee en la línea de abajo: repetirlo aquí solo hacía
  // que la etiqueta se cortara a media palabra.
  const zoneBadge = r.same_zone ? `<span class="rec-zone">${ic('pin')}mismo barrio</span>` : '';
  const loc = `${zonaSiAporta(r, ', ')}${esc(nombreCiudad(r.city))}`;
  return `<button class="rec-card" data-rec-kind="${esc(r.kind)}" data-rec-id="${esc(r.id)}">
    <div class="rec-img">${img}<span class="rec-disc">−${Math.round(r.discount_pct || 0)}%</span>${zoneBadge}</div>
    <div class="rec-body">
      <div class="rec-kind">${ic(k[0])}${esc(k[1])}</div>
      <div class="rec-type">${esc(typeLbl(r.type))} · ${loc}</div>
      <div class="rec-price">${fmtCOP(r.price)}</div>
      <div class="rec-meta">${disc}</div>
    </div></button>`;
}
/**
 * Otras oportunidades cercanas. NO son los comparables del cálculo.
 *
 * Este bloque se llamaba «Mejores oportunidades en la zona» y aparecía justo
 * debajo del análisis de mercado, que unas líneas más arriba afirma haber
 * comparado contra inmuebles del mismo tipo. En una ficha de lote la fila salía
 * llena de casas y apartamentos, y la lectura natural —la que hizo la auditoría—
 * es que el porcentaje de arriba se calculó con eso. No es así: el motor no relaja
 * el tipo en ningún nivel de la cascada (engine/comparables.ts).
 *
 * Son dos cosas distintas y ahora se llaman distinto. Los comparables SOSTIENEN el
 * precio y tienen que ser equivalentes; estas son SUGERENCIAS de qué mirar después,
 * y pueden ser de otro tipo perfectamente. Lo único que no puede pasar es que se
 * confundan, porque entonces no se cree ninguna de las dos.
 */
function renderRecs(recs, tipoFicha = fichaEnPantalla?.tipo ?? null) {
  if (!recs || !recs.length) return '';
  // `same_type` lo calcula el servidor contra el tipo de la ficha abierta; sin tipo
  // conocido no se puede partir la lista y se enseña entera bajo el mismo rótulo.
  const mismos = tipoFicha ? recs.filter((r) => r.same_type) : recs;
  const otros = tipoFicha ? recs.filter((r) => !r.same_type) : [];
  const nombreTipo = tipoFicha ? typeLbl(tipoFicha).toLowerCase() : null;
  const grid = (lista) => `<div class="rec-grid">${lista.map(recCard).join('')}</div>`;
  const bloque = (titulo, nota, lista) => (lista.length
    ? `<h4 class="rec-sub">${titulo}</h4><p class="rec-hint">${nota}</p>${grid(lista)}`
    : '');

  // La aclaración pasó de párrafo fijo a tooltip por decisión del cliente. El
  // hecho que evita la confusión —que son sugerencias y no el cálculo— queda en
  // el propio título, que es lo primero que se lee; el porqué completo vive a un
  // clic, para quien dude.
  return `<div class="section"><h3 class="con-tip">Otras oportunidades cercanas
    ${tip('Estas <strong>no</strong> son las que se usaron para calcular el precio de esta ficha. '
      + 'Aquéllas aparecen arriba, en «Análisis de mercado», y son todas del mismo tipo de inmueble. '
      + 'Éstas son sugerencias de qué mirar después.', 'Qué son estas oportunidades')}</h3>
    ${bloque(
      nombreTipo ? `Del mismo tipo (${esc(nombreTipo)})` : 'Cerca de aquí',
      recs.some((r) => r.same_zone)
        ? 'Priorizadas por cercanía (mismo barrio) y por su descuento.'
        : 'De la misma ciudad, ordenadas por su descuento.',
      mismos,
    )}
    ${bloque(
      'De otro tipo de inmueble',
      'Buenas oportunidades de la misma zona, pero no comparables con esta ficha: '
      + 'un local y un apartamento no se valoran con la misma vara.',
      otros,
    )}</div>`;
}
/** Lo que contesta `pedirJSON` cuando el inmueble ya no está publicado. */
const FICHA_QUE_NO_ESTA = 'HTTP 404';

/**
 * Las fichas que el servidor ya contestó en esta visita.
 *
 * Son para «atrás» y «adelante»: volver a una ficha ya vista es inmediato y funciona sin
 * conexión. Tocar una tarjeta pregunta siempre, porque el precio y la disponibilidad cambian.
 */
const fichasTraidas = new Map();

function recordarFicha({ kind, id }, peticion) {
  const clave = favKey(kind, id);
  fichasTraidas.set(clave, peticion);
  peticion.catch(() => { if (fichasTraidas.get(clave) === peticion) fichasTraidas.delete(clave); });
  return peticion;
}

function pedirFicha({ kind, id }) {
  // `pedirJSON` y no `fetch`: esta es LA acción del producto, y con el token
  // caducado `/api/property` no da 401 sino 200 con plan anónimo, así que la
  // ficha se abría tapada a quien ya había pagado.
  return recordarFicha({ kind, id }, pedirJSON(`/api/property?kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(id)}`)
    .then((r) => {
      if (!r.ok) throw new Error('El servidor no devolvió la ficha');
      return r;
    }));
}

/**
 * Cupo agotado. El servidor no rechaza la petición —devuelve la ficha recortada, que es
 * lo correcto— así que el caso se reconoce por sus tres señales: llega bloqueada, el plan
 * es gratuito y no quedan fichas. Es el momento exacto en que la suscripción significa
 * algo para esta persona, y por eso el aviso va aquí y no en un banner permanente.
 */
function esCupoAgotado({ data, plan, cupo }) {
  return Boolean(data?._bloqueada && plan === 'free' && cupo && !cupo.ilimitado && cupo.restantes === 0);
}

/**
 * Enseña una ficha cuando llega, si sigue siendo lo que la persona espera.
 *
 * Entre el toque y la respuesta puede pasar un segundo, y en ese rato se puede volver
 * atrás, tocar otra tarjeta o recibir la bienvenida. `capa` es el paso que se abrió al
 * tocar: si ya no es el de encima, lo que llega no se pone delante de nadie.
 */
async function ensenarFicha(capa, peticion) {
  const { kind, id } = capa.ficha;
  try {
    const r = await peticion;
    if (historial.capaActual() !== capa) return;
    if (esCupoAgotado(r)) { mostrarCupoAgotado(r.cupo, kind, id, r.data); return; }
    pintarFicha(kind, r.data);
  } catch (error) {
    if (historial.capaActual() !== capa) return;
    showToast(error.message === FICHA_QUE_NO_ESTA
      ? 'Esta ficha ya no está disponible en el Radar.'
      : 'No se pudo abrir la ficha. Inténtalo de nuevo.');
    historial.volver();
  }
}

/** Pide la ficha, la enseña y pone al día su tarjeta y el cupo. */
async function abrirFicha(capa) {
  const { kind, id } = capa.ficha;
  const peticion = pedirFicha(capa.ficha);
  await ensenarFicha(capa, peticion);
  const r = await peticion.catch(() => null);
  if (!r || esCupoAgotado(r)) return;
  // La tarjeta del listado tiene que enterarse AHORA, no al recargar. Antes el
  // candado seguía puesto hasta que el usuario refrescaba la página: acababa de
  // gastar una de sus veinte fichas y la pantalla seguía diciéndole que estaba
  // cerrada, que es la peor forma posible de cobrar algo. Vale también si ya se
  // volvió atrás: la ficha se gastó igual.
  refrescarTarjeta(kind, id, r.data);
  if (r.cupo) actualizarContadorCupo(r.cupo);
}

window.__openRec = async function (kind, id) {
  // Sin paso nuevo es que ya se está abriendo: el segundo toque no pide otra.
  const capa = historial.abrir({ kind, id });
  if (capa) await abrirFicha(capa);
};

/** Las ventanas que «adelante» puede volver a abrir. */
const VENTANAS = { simulaciones: abrirSimulaciones, bienvenida: mostrarBienvenida };

/** El navegador llegó a un paso que tenía algo abierto: se vuelve a poner. */
function mostrarCapa(capa) {
  if (capa.ventana) {
    const abrirVentana = VENTANAS[capa.ventana];
    if (abrirVentana) abrirVentana();
    else historial.volver();
    return;
  }
  const { kind, id } = capa.ficha;
  // La que se pidió desde esta ficha no llegó a abrirse, y esta sigue puesta.
  if (fichaEnPantalla?.kind === kind && fichaEnPantalla.id === id) { historial.mostrada(); return; }
  // Lo que hubiera se quita ya: si esta ficha tarda, «atrás» tiene que haber hecho algo.
  ocultarModal();
  const guardada = fichasTraidas.get(favKey(kind, id));
  if (guardada) void ensenarFicha(capa, guardada);
  else void abrirFicha(capa);
}

/** Las tarjetas de una ficha: la misma puede estar en el listado y en la portada. */
const tarjetasDe = (clave) => [...document.querySelectorAll(`article.card[data-ficha="${CSS.escape(clave)}"]`)];

/** La ficha se acaba de abrir: su tarjeta deja de decir lo que cuesta abrirla. */
function refrescarTarjeta(kind, id, ficha) {
  if (ficha._bloqueada) return;
  const abierta = { ...ficha, _kind: kind };
  // También en lo que se pintará al cambiar entre fotos y lista.
  state.fichas = state.fichas.map((p) => (cardKind(p) === kind && String(p.id) === String(id) ? { ...p, ...abierta } : p));
  tarjetasDe(favKey(kind, id)).forEach((vieja) => {
    const caja = document.createElement('div');
    caja.className = vieja.parentElement.className;
    renderCards([abierta], caja);
    const nueva = caja.firstElementChild;
    const teniaElFoco = vieja.contains(document.activeElement);
    vieja.replaceWith(nueva);
    if (teniaElFoco) nueva.querySelector('.card-open').focus({ preventScroll: true });
  });
  paintFavs();
}

/**
 * Estado del último aviso pintado, para poder repintarlo tras gastar una ficha.
 *
 * Sin esto habría que volver a pedir el listado entero solo para actualizar un
 * número, y el usuario vería la pantalla recargarse por haber abierto una ficha.
 */
let ultimoAviso = null;

/** Repinta el aviso con el cupo nuevo y una ficha bloqueada menos. */
function actualizarContadorCupo(cupo) {
  if (!ultimoAviso || !cupo || cupo.ilimitado) return;
  const bloqueo = ultimoAviso.bloqueo
    ? { ...ultimoAviso.bloqueo, bloqueadas: Math.max(0, ultimoAviso.bloqueo.bloqueadas - 1) }
    : ultimoAviso.bloqueo;
  renderAvisoBloqueo(ultimoAviso.plan, bloqueo, cupo, ultimoAviso.caja);
}

/**
 * Aviso de cupo agotado.
 *
 * Aparece en el momento exacto en que el usuario intenta abrir la ficha veintiuna
 * — que es cuando la suscripción significa algo para él, y no antes. Dice tres
 * cosas y en este orden: que puede seguir usando el Radar, cuándo vuelve su cupo,
 * y qué le costaría no esperar.
 */
function mostrarCupoAgotado(cupo, kind, id, ficha) {
  const dias = Number(cupo?.diasParaReinicio) || null;
  const cuando = dias === 1 ? 'mañana' : dias ? `en ${dias} días` : 'el día 1 del próximo mes';
  const cuerpo = `
    <div class="cupo-agotado">
      <span class="cupo-ic">${ic('lock')}</span>
      <h2>Se te acabaron las ${CUPO_FREE_MENSUAL} fichas de este mes</h2>
      <p>Puedes seguir explorando el Radar con normalidad: los listados, los filtros
      y las fichas abiertas siguen ahí. Lo que no podrás hasta que vuelva tu cupo es
      abrir nuevas oportunidades de descuento alto.</p>
      <p class="cupo-reinicio">${ic('calendar')}<span>Tu cupo se reinicia <strong>${esc(cuando)}</strong></span></p>
      ${avisoPiloto()}
      <div class="cupo-acciones">
        <a class="wall-cta" href="/planes">Desbloquear todo</a>
        <button class="cupo-seguir" id="cupo-seguir" type="button">Seguir explorando</button>
      </div>
    </div>`;
  $('modal-content').innerHTML = cuerpo;
  // La ficha no llegó a abrirse, pero es exactamente la que el usuario quería:
  // si desde aquí se va a suscribirse, volver al listado sería hacerle repetir la
  // búsqueda que acaba de pagar.
  if (kind && id) recordarFichaEnPantalla(kind, id, tituloFicha(ficha), ficha?.type ?? ficha?.property_type ?? null, ficha?.area_m2 ?? null);
  showModal();
  $('cupo-seguir')?.addEventListener('click', closeModal);
}
window.__analyzeAI = async function (btn, kind, id) {
  const wrap = btn.closest('.ai-wrap');
  if (!wrap) return;
  btn.disabled = true;
  wrap.innerHTML = '<div class="ai-loading"><span class="spinner"></span> Analizando contra el mercado de la zona…</div>';
  try {
    const res = await fetchConSesion('/api/analyze', {
      plazo: 90_000, // El servidor espera a la IA 40 s.
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, id }),
    });
    const data = await res.json();
    // El análisis va en su desplegable; las recomendaciones, al cajón del final.
    // Iban las dos juntas dentro de `wrap`, así que abrir la IA arrastraba consigo
    // media docena de inmuebles ajenos al sitio donde alguien lee la opinión sobre
    // ESTE. Escribir en el cajón —en vez de añadir— es además lo que evita
    // duplicarlas cuando el mercado ya las había pintado.
    wrap.innerHTML = renderAI(data, kind);
    const cajon = $('recs-ficha');
    if (cajon && data.recommendations && data.recommendations.length) {
      cajon.innerHTML = renderRecs(data.recommendations);
    }
  } catch (e) {
    wrap.innerHTML = `<div class="ai-note">No se pudo conectar con el análisis: ${esc(String(e))}.</div>`;
  }
};

function gastosSection(valor, mode, context) {
  if (!valor || valor <= 0) return '';
  const key = context?.kind && context?.id ? favKey(context.kind, context.id) : '';
  const saved = key ? savedSimulations.has(key) : false;
  // Lo que esta persona ya había simulado para ESTE inmueble manda sobre el
  // precio del anuncio (B2).
  //
  // Antes la calculadora arrancaba siempre en el precio publicado, así que quien
  // había ajustado el valor a lo que pensaba ofrecer —o escrito el arriendo que
  // esperaba— volvía a la ficha y se lo encontraba todo en blanco. La simulación
  // se guardaba de verdad, pero la ficha no la miraba: guardar algo que no se
  // recupera es peor que no ofrecer guardarlo.
  const previa = key ? savedSimulations.get(key) : null;
  if (previa && Number(previa.base) > 0) valor = Number(previa.base);
  const { rows, tot, grand, acquisitionTotal } = renderCalc(valor, mode);
  const titulo = mode === 'remate' ? 'Calculadora de gastos (registro de la adjudicación)' : 'Calculadora de gastos de compra';
  const contextData = key
    ? ` data-kind="${esc(context.kind)}" data-id="${esc(context.id)}" data-title="${esc(context.title || 'Inmueble')}" data-city="${esc(context.city || '')}"`
    : '';
  return `<div class="section"><h3>${titulo}</h3>
    <div class="calc" data-mode="${mode || 'compra'}"${contextData}>
      <label class="calc-label">Valor base (editable)</label>
      <input class="calc-input" type="text" inputmode="numeric" value="${fmtCOP(valor)}" aria-label="Valor base para calcular gastos">
      <div class="calc-rows">${rows}</div>
      <div class="calc-total">${tot}</div>
      <div class="calc-grand">${grand}</div>
      ${mode !== 'remate' && context?.arriendo !== false ? `<div class="rent-box">
        <div class="rent-head"><span class="calc-label">Rentabilidad por arriendo</span><small data-rent-origin>Buscando arriendos comparables…</small></div>
        <div class="rent-market-status" data-rental-market aria-live="polite">
          <span class="spinner"></span> Estimando el valor del arriendo con avisos similares de la zona…
        </div>
        <div class="rent-inputs">
          <label>Valor de arrendamiento mensual<input class="rent-input" data-rent type="text" inputmode="numeric" placeholder="$ 2.500.000"${Number(previa?.monthlyRent) > 0 ? ` value="${fmtCOP(Math.round(Number(previa.monthlyRent)))}"` : ''}></label>
          ${/* Con 0 escrito, no solo como sugerencia: la mayoría de los inmuebles no
                tiene administración y dejar el campo vacío hacía que la rentabilidad
                se calculara sobre un dato ausente. Lo pidió el cliente por eso mismo,
                «para que la fórmula no le vaya a generar un error». */ ''}
          <label>Administración mensual<input class="rent-input" data-admin type="text" inputmode="numeric" placeholder="$ 0" value="${importeEditable(previa?.monthlyAdmin ?? context?.admin)}"></label>
        </div>
        <div class="rent-result">${renderRentalYield(acquisitionTotal, 0, 0)}</div>
      </div>` : ''}
      ${key ? `<div class="calc-save-row">
        <button class="calc-save" type="button" data-save-simulation>${saved ? 'Actualizar simulación' : 'Guardar simulación'}</button>
        ${/* Se dice que los números son suyos y no los del anuncio. Sin avisarlo,
              alguien que ajustó el valor a lo que pensaba ofrecer vuelve semanas
              después, ve esa cifra y la toma por el precio publicado. */ ''}
        <span class="calc-save-status" aria-live="polite">${previa
          ? `Recuperada tu simulación del ${new Date(previa.savedAt).toLocaleDateString('es-CO', { day: 'numeric', month: 'long' })}.`
          : 'No necesitas crear una cuenta.'}</span>
      </div>` : ''}
      <p class="calc-note">Estimado de gastos en Colombia${mode === 'remate' ? ' (la postura mínima puede no ser el precio final; el auto de adjudicación se registra)' : ''}. Varía por departamento; no incluye honorarios, hipoteca, administración ni intermediación.</p>
    </div></div>`;
}

function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso + 'T12:00:00');
  return d.toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' });
}
// Placeholder branded para activos de banco sin foto real (Aval/AV Villas vienen de PDF).
function bankPlaceholder(p) {
  return `<div class="bank-ph"><div class="bank-ph-icon">${srcIcon(p.source)}</div><div class="bank-ph-label">Activo de banco</div><div class="bank-ph-type">${esc(typeLbl(p.type))}</div></div>`;
}

// ---------- Modal ----------
let gImgs = [], gIdx = 0;
/** Qué se enseña si la ficha abierta se queda sin imágenes. */
let gSinImagenes = '';

/**
 * Qué ficha hay ahora mismo en el diálogo, para poder guardarla si el usuario se
 * va desde ella a registrarse o a ver los planes. Es `null` con el diálogo
 * cerrado: sin eso, un enlace pulsado media hora después guardaría una ficha que
 * el usuario ya había abandonado.
 */
let fichaEnPantalla = null;

/** Cómo se llama una ficha para una persona. Solo para texto, nunca para decidir. */
function tituloFicha(p) {
  return nombreInmueble(p?.type || p?.property_type, p?.city);
}

function recordarFichaEnPantalla(kind, id, titulo, tipo = null, area = null) {
  // El tipo viaja porque las respuestas que llegan después —mercado, comparables,
  // recomendaciones— tienen que saber contra qué se está comparando para poder
  // decir si lo que enseñan es del mismo tipo de inmueble o no.
  // El área entra aquí porque el análisis de mercado la necesita para saber si la
  // culpa de no tener veredicto es del aviso —que no la publica— o de que en su
  // zona no hay comparables con área. Sin ella la comprobación daba NaN y la ficha
  // acusaba SIEMPRE al aviso, incluso con el área impresa cuatro líneas más arriba
  // en la misma pantalla.
  fichaEnPantalla = { kind, id: String(id), titulo, tipo, area_m2: area };
}

/** Palabras con las que ninguna frase queda cerrada: si el texto acaba aquí, venía a medias. */
const PALABRAS_COLGANTES = new Set([
  'de', 'del', 'la', 'el', 'los', 'las', 'un', 'una', 'unos', 'unas', 'y', 'e', 'o', 'u',
  'en', 'con', 'por', 'para', 'que', 'se', 'su', 'sus', 'al', 'a', 'como', 'sobre',
  'desde', 'hasta', 'entre', 'sin', 'tras', 'lo', 'le', 'les',
]);
/** Letras con las que sí termina una palabra en español; el resto delata un corte. */
const FINALES_DE_PALABRA = 'nrsldzjxym';

/**
 * ¿La descripción llegó cortada desde la fuente?
 *
 * Varios bancos publican la descripción dentro de un PDF y el texto se corta
 * donde se acaba la caja, a media palabra: «…esquinero de la urbani». Mostrarla
 * tal cual hace creer que el aviso dice exactamente eso, y quien lee se queda
 * buscando el resto de una frase que aquí no existe. Cuatro de cada diez avisos
 * de Aval llegan así.
 *
 * Se detecta por la forma del final, no por la longitud: el corte no cae en una
 * cifra fija de caracteres sino donde termina la caja del PDF. Un texto completo
 * cierra con puntuación; uno cortado termina en una palabra que se queda a medias
 * («urbani», «locali») o en una que no puede cerrar nada («…de la», «…por una»).
 *
 * Es deliberadamente prudente: prefiere callar antes que acusar de incompleta una
 * descripción que sí está entera, porque un aviso falso enseña a desconfiar de los
 * verdaderos. Contrastada contra 826 avisos reales de las cinco fuentes, marcó 101
 * y ninguno estaba completo. Por eso se descartan los nombres propios («…en Cali»),
 * los códigos y los enlaces, donde la forma de la palabra no dice nada.
 */
function descripcionIncompleta(texto) {
  const limpio = String(texto ?? '').trim();
  if (limpio.length < 12) return false;
  if (/[.!?…»”’")\]]$/.test(limpio)) return false;
  // Nadie termina de describir su inmueble con una coma. Cuando la frase acaba en
  // un separador —«…Sala-comedor, cocina,», «…contáctanos:»— lo que venía después
  // no cabía en la caja del PDF.
  if (/[,;:—–-]$/.test(limpio)) return true;
  const ultima = limpio.split(/\s+/).pop() ?? '';
  if (/[./:@]|\d/.test(ultima)) return false;
  const letras = ultima.toLowerCase().replace(/[^a-záéíóúüñ]/g, '');
  if (!letras) return false;
  if (PALABRAS_COLGANTES.has(letras)) return true;
  if (ultima[0] !== ultima[0].toLowerCase()) return false;
  if (letras.endsWith('ing')) return false; // «leasing», «parking»: préstamos completos
  const fin = letras.slice(-1);
  if ('aeoáéíóúü'.includes(fin)) return false;
  if (fin === 'i' || fin === 'u') return letras.length >= 4;
  return !FINALES_DE_PALABRA.includes(fin);
}

/** Hasta dónde se enseña la descripción del aviso dentro de la ficha. */
const LARGO_MAXIMO_DESCRIPCION = 900;

/**
 * La descripción del aviso, diciendo cuándo no está entera.
 *
 * Son dos cortes distintos y hasta ahora los dos se hacían en silencio: el de la
 * fuente y el nuestro, que pasado el largo máximo dejaba la frase a la mitad sin
 * más. Da igual quién cortó: quien lee necesita saber que lo que tiene delante no
 * es todo lo que decía el aviso, y a dónde ir por el resto.
 */
function bloqueDescripcion(texto) {
  const completo = String(texto ?? '').trim();
  if (!completo) return '';
  const recortada = completo.length > LARGO_MAXIMO_DESCRIPCION;
  // El corte cae en un espacio: partir la última palabra sería reproducir aquí el
  // mismo defecto que estamos señalando en la fuente.
  const corte = completo.lastIndexOf(' ', LARGO_MAXIMO_DESCRIPCION);
  const visible = recortada
    ? `${completo.slice(0, corte > 400 ? corte : LARGO_MAXIMO_DESCRIPCION)}…`
    : completo;
  let aviso = '';
  if (recortada) aviso = 'Descripción recortada aquí; el aviso original la trae completa.';
  else if (descripcionIncompleta(completo)) aviso = 'Texto incompleto en la fuente original.';
  return `<div class="section"><h3>Descripción</h3><p>${esc(visible)}</p>${
    aviso ? `<p class="desc-aviso">${aviso}</p>` : ''
  }</div>`;
}

/**
 * Qué módulos de la ficha tienen sentido según QUÉ es el inmueble.
 *
 * La ficha era una sola plantilla para todo. En un lote acababa mostrando la
 * antigüedad de lo construido, el criterio «sin parqueadero» y una calculadora de
 * rentabilidad por arriendo — de un terreno. Cada cosa por separado es un detalle;
 * juntas hacen que la ficha se lea como un formulario rellenado a la fuerza, y
 * quien la lee deja de creerse también lo que sí aplica.
 *
 * Se decide por TIPO y no por «trae el dato o no», que es lo que se hacía antes y
 * por eso fallaba: el portal rellena habitaciones y parqueaderos con 0 en 8.215 de
 * los 8.773 lotes activos, y la antigüedad en 8.715 de ellos. Preguntar por el
 * dato no distingue nada; lo que distingue es qué es la cosa.
 *
 *  · construccion → antigüedad, piso y área privada: hablan de algo edificado.
 *  · habitaciones → alcobas. Un local no las tiene; sus baños sí son reales.
 *  · arriendo     → la calculadora de rentabilidad. Un lote no se arrienda por m²
 *                   como un apartamento, y un parqueadero tampoco: el mercado de
 *                   arriendo que tenemos son avisos de vivienda y locales.
 */
const MODULOS_TODOS = { habitaciones: true, banos: true, parqueaderos: true, construccion: true, arriendo: true };
const MODULOS_POR_TIPO = {
  lot: { habitaciones: false, banos: false, parqueaderos: false, construccion: false, arriendo: false },
  parking: { habitaciones: false, banos: false, parqueaderos: false, construccion: false, arriendo: false },
  rights: { habitaciones: false, banos: false, parqueaderos: false, construccion: false, arriendo: false },
  commercial: { habitaciones: false, banos: true, parqueaderos: true, construccion: true, arriendo: true },
  office: { habitaciones: false, banos: true, parqueaderos: true, construccion: true, arriendo: true },
  warehouse: { habitaciones: false, banos: true, parqueaderos: true, construccion: true, arriendo: true },
};
const modulosDe = (tipo) => MODULOS_POR_TIPO[tipo] || MODULOS_TODOS;

/**
 * Criterios de comparación que significan algo para ESTE tipo de inmueble.
 *
 * El motor declara «sin parqueadero» y «0 habitaciones» también en lotes, porque
 * el portal publica esos campos en cero por defecto y el motor no puede distinguir
 * un cero publicado de un campo vacío. En la ficha de un terreno esa etiqueta
 * afirma que comparamos parcelas por su parqueadero, que es absurdo y resta
 * credibilidad a los criterios que sí sostienen el cálculo (tipo, zona, área).
 *
 * Aquí solo se OCULTAN de la lista visible. Que el motor además deje de usarlos
 * para elegir comparables es una decisión aparte —cambia la valoración de fichas
 * ya publicadas— y está medida y propuesta al cliente.
 */
function criteriosDelTipo(criterios, tipo) {
  const mod = modulosDe(tipo);
  if (mod.habitaciones && mod.parqueaderos) return criterios || [];
  return (criterios || []).filter((c) => {
    const t = String(c).toLowerCase();
    if (!mod.habitaciones && /habitacion/.test(t)) return false;
    if (!mod.parqueaderos && /parqueadero/.test(t)) return false;
    return true;
  });
}

function pintarFicha(kind, p) {
  if (kind === 'remate') openRemate(p);
  else openInmueble(p);
}
/**
 * Un bloque de la ficha que se abre solo si el usuario lo pide.
 *
 * La ficha reunía análisis, otras oportunidades, calculadora, rentabilidad, IA,
 * mapa, descripción, reporte y fuente en un recorrido largo, todo al mismo peso.
 * El efecto es que la metodología compite visualmente con el hallazgo, y quien
 * baja se pierde por qué merecía la pena mirar este inmueble.
 *
 * Lo que decide —precio, porcentaje, comparables, alertas y la acción siguiente—
 * se queda arriba y a la vista. Lo que profundiza pasa aquí dentro: sigue
 * estando entero, a un clic, y deja de disputarle la atención a lo primero.
 *
 * `<details>` y no un acordeón propio: lo abre el teclado, lo lee un lector de
 * pantalla, y el buscador del navegador (Ctrl+F) encuentra el texto de dentro.
 */
function bloqueSecundario(titulo, contenido, icono) {
  const cuerpo = String(contenido ?? '').trim();
  if (!cuerpo) return '';
  // Varios de estos bloques ya traen su propio `<h3>`. Al meterlos aquí dentro
  // el título se vería dos veces —una en el desplegable y otra al abrirlo—, así
  // que el primero se absorbe: el `<summary>` pasa a ser ese encabezado en vez
  // de sumarse a él.
  const sinTitulo = cuerpo.replace(/<h3[^>]*>[\s\S]*?<\/h3>/i, '');
  return `<details class="bloque-sec"><summary>${icono ? ic(icono) : ''}<span>${esc(titulo)}</span></summary>`
    + `<div class="bloque-sec-cuerpo">${sinTitulo}</div></details>`;
}

function openInmueble(p) {
  if (!gateFicha(p.id)) return; // muro de registro si el anónimo superó el cupo
  const anon = !auth.token;
  const f = p.features || {};
  const mod = modulosDe(p.type);
  gImgs = imgList(p); gIdx = 0;
  const feats = [];
  if (p.area_m2) feats.push(['Área', fmtArea(p.area_m2)]);
  if (mod.habitaciones && f.bedrooms) feats.push(['Habitaciones', f.bedrooms]);
  if (mod.banos && f.bathrooms) feats.push(['Baños', f.bathrooms]);
  if (mod.parqueaderos && f.garages) feats.push(['Garajes', f.garages]);
  if (f.stratum) feats.push(['Estrato', f.stratum]);
  if (mod.construccion && f.floor) feats.push(['Piso', f.floor]);
  if (mod.construccion && f.m2_private) feats.push(['Área priv.', fmtArea(f.m2_private)]);
  // Un terreno no tiene antigüedad. El portal rellena el campo igual —dos de cada
  // tres lotes traen «1 a 8 años»—, y en la ficha se lee como si algo se hubiera
  // construido ahí; en realidad describe el conjunto o la urbanización, cuando
  // describe algo. Un dato que no se puede interpretar resta más de lo que suma.
  if (mod.construccion && f.antiguedad) feats.push(['Antigüedad', f.antiguedad]);
  // «Admin» abreviado no decía de qué: la cifra parecía un gasto del inmueble sin
  // aclarar que es la cuota mensual que cobra el conjunto o el edificio. Se
  // conserva en lotes: un lote dentro de un conjunto cerrado sí paga administración.
  //
  // Pero «del conjunto» sobra: lo que le faltaba a «Admin» era la palabra entera,
  // no el complemento —en Colombia «administración» ya ES la cuota del conjunto, y
  // el «/mes» del valor lo remata—. Con 27 caracteres era la única etiqueta que no
  // cabía de una línea en las cajas de características, y por ella sola la rejilla
  // habría tenido que ensancharse hasta caber tres por fila en vez de cinco.
  if (f.administracion) feats.push(['Administración', fmtCOP(f.administracion) + '/mes']);

  const amen = Array.isArray(f.amenities) && f.amenities.length ? `<div class="section"><h3>Características</h3><div class="amenities">${f.amenities.slice(0, 30).map((x) => `<span class="chip">${esc(x)}</span>`).join('')}</div></div>` : '';
  const desc = bloqueDescripcion(f.description);
  const addr = p.address ? `<div class="section"><h3>Dirección</h3><p>${esc(p.address)}</p></div>` : '';
  // Bloqueos para anónimo (freemium)
  // El servidor ya recortó lo que el plan no cubre; aquí solo se explica por qué.
  const bloq = esBloqueada(p);
  const aiBlock = bloq ? '' : aiSection('banco', p.id);
  const addrBlock = bloq ? '' : addr;
  const mapBlock = bloq ? '' : mapSection(p);
  const descBlock = bloq ? '' : desc;
  const muro = bloq ? panelSuscripcion(p) : '';
  const kind = p.source === 'fincaraiz' ? 'portal' : 'banco';
  // El reporte solo se ofrece sobre una ficha que este usuario ya puede ver
  // entera: el servidor lo rechazaría igual, y un botón que falla es peor que
  // ninguno. En la ficha bloqueada el muro de al lado ya dice qué falta.
  const reporte = bloq ? '' : reporteSection(kind, p);
  const fav = anon ? '' : modalFavBtn(kind, p.id);
  // Los avisos del portal cambian con frecuencia y pueden traer un análisis
  // persistido de semanas atrás. Siempre recalculamos sus comparables al abrir
  // la ficha para que la cifra visible coincida con /api/market. En bancos sí
  // usamos el análisis persistido porque su inventario cambia con otra cadencia.
  const mkt = kind === 'portal' ? '' : marketSection(p);
  const acquisition = gastosSection(p.price, 'compra', {
    kind,
    id: p.id,
    title: nombreInmueble(p.type, p.city),
    city: p.city,
    // Un terreno o un parqueadero no se arriendan por metro cuadrado como una
    // vivienda: la calculadora de rentabilidad no aplica y no se pinta.
    arriendo: mod.arriendo,
    // La administración que el propio aviso declara. La ficha ya la enseña unas
    // líneas más abajo, así que empezar la calculadora en 0 no era «no saberlo»:
    // era ignorar un dato que teníamos, y encima diciendo debajo que se había
    // descontado. Sobre un arriendo de 1,3 millones, olvidar 150.000 de
    // administración infla la rentabilidad neta dos puntos largos.
    admin: Number((p.features || {}).administracion) || 0,
  });

  // ── El orden de la ficha, alrededor de la decisión ──
  //
  // Lo pidió el informe y sigue su lista: qué es y cuánto cuesta, cuánto se
  // separa del mercado, con qué respaldo, qué habría que verificar, y qué hacer
  // ahora. Todo lo demás pasa a desplegables.
  //
  // Dos cambios de fondo respecto a lo que había:
  //
  //  · El PRECIO sube por delante del sello de oportunidad. Un «-22%» antes de
  //    saber sobre cuánto se aplica no significa nada; con el precio delante, el
  //    porcentaje ya cae sobre una cifra que la persona acaba de leer.
  //  · «Ver en la fuente» sube al cuerpo. Estaba al final del todo, después de
  //    la descripción, las características y el reporte: la acción que cierra la
  //    visita quedaba detrás de lo que menos decide, y había que recorrer la
  //    ficha entera para encontrarla.
  const accionSiguiente = `<div class="ficha-accion">
    <a class="cta" href="${esc(safeExternalUrl(p.source_url))}" target="_blank" rel="noopener noreferrer">Ver en ${esc(srcLbl(p.source))} ↗</a>
    <p class="ficha-accion-nota">El aviso original tiene las fotos completas, la descripción del anunciante y sus datos de contacto. Verifica ahí precio y disponibilidad antes de decidir.</p>
  </div>`;

  gSinImagenes = p._hoja_reservada ? hojaReservada(p) : gallery([]);
  $('modal-content').innerHTML = `${gImgs.length ? gallery() : gSinImagenes}
    <div class="detail">
      <div class="detail-top"><span class="pill-src">${esc(srcLbl(p.source))}</span>${fav}</div>
      <h2>${esc(nombreInmueble(p.type, p.city))}</h2>
      <div class="loc">${ic('pin')}${zonaSiAporta(p, ', ')}<strong>${esc(nombreCiudad(p.city))}</strong></div>
      ${/* La valoración SUBE por delante del precio.
             Estaba detrás del precio y de las características, y esa posición
             venía de un razonamiento que sigue siendo bueno —«un -19% antes de
             saber sobre cuánto se aplica no significa nada»—; solo que ahí
             llegaba tarde. Quien abre una ficha ya vio el porcentaje y las
             estrellas en la tarjeta que pulsó: no es un dato nuevo que haya que
             preparar, es la razón por la que está aquí, y sirve de encabezado
             del precio en vez de comentario suyo. El precio queda inmediatamente
             debajo, así que la cifra sobre la que se aplica se sigue leyendo
             junto al porcentaje. */''}
      ${selloCreceFicha(p)}
      <div class="priceblock"><div class="p">${fmtCOP(p.price)}</div><div class="s">${p.price_per_m2 ? '$' + Math.round(p.price_per_m2).toLocaleString('es-CO') + ' por m²' : ''}</div></div>
      <div class="feats">${feats.map(([l, v]) => `<div class="feat"><div class="l">${esc(l)}</div><div class="v">${esc(v).replace('/mes', '<wbr>/mes')}</div></div>`).join('')}</div>
      ${/* La descripción sube a continuación de las características, antes del
             análisis. Es lo que el anunciante cuenta del inmueble —si tiene
             ascensor, si está arrendado, en qué piso— y estaba en el quinto
             desplegable, después de la calculadora, la IA y el mapa: hay que
             saber QUÉ es el inmueble antes de que nada opine sobre su precio.
             Sigue plegada, como sus hermanas: cambia dónde está, no cuánto
             ocupa. */''}
      ${bloqueSecundario('Descripción del anuncio', descBlock + amen, 'home')}
      ${mkt || marketLazyBox()}
      ${muro}
      ${bloq ? '' : accionSiguiente}
      ${bloqueSecundario('Costos de compra y rentabilidad', acquisition, 'chart')}
      ${bloqueSecundario('Análisis con IA', aiBlock, 'spark')}
      ${bloqueSecundario('Ubicación en el mapa', addrBlock + mapBlock, 'map')}
      ${bloqueSecundario('Descargar el reporte', reporte, 'arrow')}
      ${/* El cajón de «Otras oportunidades cercanas», siempre el último.
             Antes no tenía sitio propio: el mercado lo insertaba con un
             `afterend` justo debajo de sí mismo y la IA lo volvía a pintar
             dentro de su propio bloque, así que acababa colándose entre el
             análisis y la acción —irse a mirar otro inmueble ofrecido justo
             antes de decidir sobre este—. Y según cuál de las dos peticiones
             respondiera primero, salía en un sitio distinto. Ahora hay un ancla
             fija y las dos escriben aquí. */''}
      <div id="recs-ficha"></div>
    </div>`;
  recordarFichaEnPantalla(kind, p.id, tituloFicha(p), p.type, p.area_m2 ?? null);
  showModal();
  // El motor sólo persiste el mercado en fichas de banco; en las del portal se
  // calcula bajo demanda (gratis, sin IA) para justificar el −X% de la tarjeta.
  if (!mkt) fillMarketLazy(p.source === 'fincaraiz' ? 'portal' : 'banco', p.id, p.discount_pct);
  // Sin calculadora de arriendo no hay dónde pintar el resultado, y la consulta
  // cuesta el pool de arriendos de la ciudad entera: no se pide.
  if (mod.arriendo) fillRentalMarket(kind, p.id);
}

// Ficha abierta actualmente: si el usuario abre otra mientras el mercado carga, la
// respuesta vieja llega tarde y no debe pintarse sobre la ficha nueva.
let gFichaSeq = 0;
let gRentalSeq = 0;

/**
 * Panel de la ficha de pago. Enseña exactamente lo que la spec permite (precio,
 * descuento, unas fotos) y nombra lo que falta, para que el usuario sepa qué
 * está comprando en vez de encontrarse un hueco sin explicación.
 */
function panelSuscripcion(p) {
  const d = p.discount_pct != null ? Math.round(p.discount_pct) : null;
  // Qué le falta a ESTE usuario, que es lo que el servidor ya calculó en
  // `_acceso.requiere`. El sello de la tarjeta lo respetaba y este muro no: a un
  // anónimo —que solo tiene que registrarse— se le pedía pagar una suscripción, y
  // a un registrado con cupo disponible también. Pedir dinero a quien no lo
  // necesita es la peor forma posible de perder un registro.
  const requiere = p?._acceso?.requiere ?? 'suscripcion';
  const COPY = {
    registro: {
      cuerpo: 'Ya viste los comparables y el costo estimado. Crea tu cuenta gratis y abre esta ficha con tu cupo del mes.',
      cta: 'Crear cuenta gratis',
      href: '/login',
    },
    cupo: {
      cuerpo: 'Ya viste los comparables y el costo estimado. Ábrela con una de las fichas de tu cupo de este mes.',
      cta: 'Abrir con mi cupo',
      href: null,
    },
    suscripcion: {
      cuerpo: 'Ya viste los comparables y el costo estimado. La suscripción desbloquea los datos necesarios para profundizar la evaluación.',
      cta: 'Desbloquear con suscripción',
      href: '/planes',
    },
  };
  const t = COPY[requiere] ?? COPY.suscripcion;
  // Al que le queda cupo no se le manda a ninguna parte: el clic en la tarjeta ya
  // gasta la ficha, así que un enlace aquí solo lo sacaría de donde está.
  const cta = t.href
    ? `<a class="wall-cta" href="${t.href}">${t.cta}</a>`
    : `<span class="wall-cta wall-cta-inerte">${t.cta}</span>`;
  return `<div class="section"><div class="muro-sus">
    <div class="muro-cab">${ic('lock')}<strong>${d != null && d >= 20 ? `${d}% bajo ofertas similares` : 'Oportunidad destacada'}</strong></div>
    <p>${t.cuerpo}</p>
    <ul class="muro-lista">
      <li>${ic('lock')} Dirección exacta y ubicación en el mapa</li>
      <li>${ic('lock')} Descripción completa y todas las fotos</li>
      <li>${ic('lock')} Fuente original y datos de contacto</li>
      <li>${ic('lock')} Análisis detallado de la oportunidad</li>
    </ul>
    ${cta}
  </div></div>`;
}

// ---------- Reporte descargable de la ficha ----------

/** Texto del cupo de reportes. El servidor es la autoridad; esto solo lo explica. */
function textoCupoReportes(estado) {
  if (!estado) return `El plan gratuito incluye ${CUPO_REPORTES_MENSUAL} reportes al mes.`;
  if (estado.ilimitado) return 'Tu plan incluye descargas ilimitadas.';
  const quedan = Number(estado.restantes ?? 0);
  if (quedan <= 0) return `Agotaste los ${CUPO_REPORTES_MENSUAL} reportes de este mes. El plan de pago los deja sin límite.`;
  return `Te ${quedan === 1 ? 'queda 1 reporte' : `quedan ${quedan} reportes`} de ${CUPO_REPORTES_MENSUAL} este mes.`;
}

/**
 * Qué trae el reporte, según la categoría.
 *
 * El texto era uno solo y prometía «descuento frente a su zona» y «los
 * comparables que lo respaldan» también en remates, donde esa comparación no
 * existe: un remate se mide contra el avalúo del juzgado, no contra el mercado.
 * Ofrecer en la descarga algo que la ficha no tiene es la forma más rápida de
 * que alguien pague por un documento y se sienta engañado al abrirlo.
 */
function textoDelReporte(kind) {
  if (kind === 'remate') {
    return 'Postura mínima, avalúo del juzgado, fecha de audiencia, los datos visibles del proceso '
      + 'y las alertas preliminares del aviso.';
  }
  return 'Precio, descuento frente a ofertas similares de su zona, categoría del Índice CRECE, los '
    + 'comparables que lo respaldan y las características del inmueble.';
}

/**
 * Bloque del reporte descargable.
 *
 * Enseña el cupo ANTES de que el usuario pulse, no después: descubrir un límite
 * al chocarse con él es lo que hace que un plan gratuito se sienta una trampa. Al
 * anónimo no se le ofrece un botón que va a fallar — se le ofrece la cuenta, que
 * es lo que de verdad le falta.
 *
 * Solo se dibuja en fichas que el usuario ya puede ver completas: si la ficha
 * está bloqueada, el servidor rechazaría el reporte y el botón sería una promesa
 * falsa (el muro de al lado ya explica qué falta).
 */
function reporteSection(kind, p) {
  if (!auth.token) {
    return `<div class="section"><div class="reporte-box">
      <h3>Reporte descargable</h3>
      <p class="reporte-txt">${textoDelReporte(kind)} Se abre en cualquier navegador y se guarda como PDF
      al imprimirlo.</p>
      <a class="reporte-cta" href="/login">Crear cuenta gratis para descargarlo</a>
      <p class="reporte-hint">El plan gratuito incluye ${CUPO_REPORTES_MENSUAL} reportes al mes.</p>
    </div></div>`;
  }
  const estado = auth.account?.cupoReportes || null;
  const agotado = !!estado && !estado.ilimitado && Number(estado.restantes ?? 0) <= 0 && !p._reporteSinGastar;
  const cupo = p._reporteSinGastar && !estado?.ilimitado ? 'Este no gasta de tus reportes del mes.' : textoCupoReportes(estado);
  const accion = agotado
    ? `<a class="reporte-cta" href="/planes">Ver el plan sin límite</a>`
    : `<button class="reporte-cta" type="button" data-reporte-kind="${esc(kind)}" data-reporte-id="${esc(p.id)}">
        ${ic('down')}<span>Descargar reporte</span>
      </button>`;
  return `<div class="section"><div class="reporte-box">
    <h3>Reporte descargable</h3>
    <p class="reporte-txt">${textoDelReporte(kind)} Se descarga como archivo y se guarda como PDF al imprimirlo.</p>
    ${accion}
    <p class="reporte-hint" data-reporte-cupo aria-live="polite">${esc(cupo)}</p>
  </div></div>`;
}

/** Nombre que propuso el servidor en `Content-Disposition`, si es utilizable. */
function nombreDeCabecera(cabecera) {
  const m = /filename="([^"]+)"/.exec(cabecera || '');
  return m && /^[\w.-]+$/.test(m[1]) ? m[1] : null;
}

/** Refresca el contador de reportes en la ficha abierta y en la cuenta en memoria. */
function pintarCupoReportes(estado) {
  if (estado && auth.account) auth.account.cupoReportes = estado;
  const hint = document.querySelector('[data-reporte-cupo]');
  if (hint) hint.textContent = textoCupoReportes(estado);
}

/**
 * Descarga el reporte.
 *
 * Va por `fetch` y no por un enlace directo porque la ruta exige el token de la
 * sesión en la cabecera `Authorization`, y un `<a href>` no la lleva. El archivo
 * llega como blob y se entrega al navegador con un ancla temporal; el objeto se
 * revoca después para no dejar el blob retenido en memoria toda la sesión.
 */
async function descargarReporte(boton) {
  const kind = boton.dataset.reporteKind;
  const id = boton.dataset.reporteId;
  const etiqueta = boton.querySelector('span');
  const textoOriginal = etiqueta ? etiqueta.textContent : '';
  boton.disabled = true;
  if (etiqueta) etiqueta.textContent = 'Generando reporte…';
  try {
    // Se prepara al momento, con dos consultas pesadas: tarda más que una lectura.
    const respuesta = await fetchConSesion(`/api/reporte?kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(id)}`, { plazo: 90_000 });
    if (!respuesta.ok) {
      const detalle = await respuesta.json().catch(() => ({}));
      if (detalle.cupo) pintarCupoReportes(detalle.cupo);
      showToast(detalle.error || 'No se pudo generar el reporte en este momento.');
      return;
    }
    const archivo = await respuesta.blob();
    const enlace = document.createElement('a');
    enlace.href = URL.createObjectURL(archivo);
    enlace.download = nombreDeCabecera(respuesta.headers.get('Content-Disposition'))
      || `radar-reporte-${kind}.html`;
    document.body.appendChild(enlace);
    enlace.click();
    enlace.remove();
    setTimeout(() => URL.revokeObjectURL(enlace.href), 30000);

    const restantes = respuesta.headers.get('X-Reportes-Restantes');
    if (restantes === 'ilimitado') pintarCupoReportes({ ilimitado: true, restantes: null });
    else if (restantes != null) pintarCupoReportes({ ilimitado: false, restantes: Number(restantes) });
    showToast('Reporte descargado. Ábrelo e imprímelo a PDF si lo necesitas en papel.');
  } catch {
    showToast('No se pudo descargar el reporte. Revisa tu conexión e inténtalo de nuevo.');
  } finally {
    boton.disabled = false;
    if (etiqueta) etiqueta.textContent = textoOriginal;
  }
}

function marketLazyBox() {
  return `<div class="section" id="mkt-lazy"><h3>Análisis de mercado</h3>
    <div class="market"><p class="market-note">Comparando contra inmuebles similares de la zona…</p></div></div>`;
}
async function fillMarketLazy(kind, id, disc) {
  const box = $('mkt-lazy');
  if (!box) return;
  const seq = ++gFichaSeq;
  try {
    // El servidor sigue comparando aunque la página se canse: al reintentar ya está hecho.
    const r = await fetch(`/api/market?kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(25000) }).then((x) => x.json());
    const el = $('mkt-lazy'); // pudo cerrarse el modal mientras cargaba
    if (!el || seq !== gFichaSeq) return; // el usuario ya está mirando otra ficha
    if (!r.ok || !r.market) throw new Error('sin mercado'); // → caja de reintento
    // Sin comparables suficientes se dice, no se esconde: una ficha muda parece rota
    // y el usuario merece saber que aquí no hay evidencia para estimar el mercado.
    if (r.market.n < 4) {
      const n = r.market.n;
      el.innerHTML = `<h3>Análisis de mercado</h3><div class="market">
        <p class="market-note">No hay suficientes avisos comparables publicados en esta zona
        (${n} encontrado${n === 1 ? '' : 's'}) para estimar un precio de mercado fiable.
        Suele pasar con lotes, bodegas y municipios pequeños: hay que valorarla con un avalúo en campo.</p></div>`;
      return;
    }
    // Si el motor pudo evaluarla (precio + área + comparables), se muestra SU
    // veredicto: precio/m² del inmueble, mediana/m² de los comparables y la
    // posición entre ambos. Los tres números salen del mismo conjunto, así que la
    // evidencia sostiene el porcentaje en vez de contradecirlo.
    const v = r.verdict;
    // Datos que no pueden ser ciertos: se dice, en vez de dar un porcentaje. El
    // motor lo detecta (`engine/plausibilidad.ts`) y aquí se nombra el dato que
    // falla, que además es el que el usuario puede verificar mirando el aviso.
    if (v?.datos_implausibles) {
      const porQue = {
        area_minima: 'El área publicada no encaja con el tipo de inmueble que dice ser',
        area_maxima: 'El área publicada no encaja con el tipo de inmueble que dice ser',
        ppm2_alto: 'El precio por metro cuadrado que resulta del aviso está fuera de lo razonable',
        ppm2_bajo: 'El precio por metro cuadrado que resulta del aviso está fuera de lo razonable',
      }[v.datos_implausibles] || 'Los datos del aviso no permiten comparar este inmueble';
      // «Datos por verificar» y no un párrafo explicativo a secas: es un SELLO, y
      // tiene que leerse antes que el precio. La auditoría encontró una «oficina de
      // 5 m²» descrita como vivienda de tres habitaciones; el problema de esa ficha
      // no es que le falte un porcentaje, es que su clasificación está mal y quien
      // la mira necesita saberlo antes de compararla con nada.
      // El texto va dentro de UN solo <span>: `.market-aviso` es un contenedor
      // flex y sin envolverlo el «Datos por verificar» quedaba como una columna
      // aparte, partido en tres renglones al lado del párrafo.
      el.innerHTML = `<h3>Análisis de mercado</h3><div class="market">
        <p class="market-aviso">${ic('alert')} <span><strong>Datos por verificar.</strong> ${esc(porQue)},
        así que no calculamos su posición frente al mercado y esta ficha no entra en los destacados.</span></p>
        <p class="market-note">Suele ser un error de publicación en la fuente: el tipo, el área o el precio
        no coinciden entre sí. Verifícalo en el aviso original antes de sacar cualquier conclusión.</p>
        ${auditoriaComparables && fichaEnPantalla?.id ? botonComparables(fichaEnPantalla.id, 0) : ''}</div>`;
    } else if (v && v.market_ppm2 != null && v.candidate_ppm2 != null) {
      el.innerHTML = `<h3>Análisis de mercado</h3>${marketBody({
        ...v,
        type: fichaEnPantalla?.tipo ?? r.market?.type ?? null,
        __ciudad: r.market?.city ?? null,
        __id: fichaEnPantalla?.id,
      }, v.criteria)}`;
    } else {
      // El botón va también aquí. La pregunta «contra qué compara» es más urgente
      // cuando NO hay veredicto, no menos: es el caso en que el usuario ve una
      // referencia de zona sin saber de dónde sale.
      // Aquí se decía SIEMPRE «falta el área», y muchas veces el área estaba a
      // cuatro líneas de distancia, en la cabecera de la misma ficha. Una
      // contradicción así, dentro de la misma pantalla, no se lee como un matiz
      // técnico: se lee como que el motor no sabe lo que dice, y arrastra consigo
      // la credibilidad del resto de los números.
      //
      // La causa real casi nunca es el área del inmueble, sino que en su zona no
      // hay suficientes avisos parecidos CON área publicada para sacar una
      // mediana por metro cuadrado. Se dice esa, y solo se culpa al área cuando
      // de verdad falta.
      const areaFicha = Number(fichaEnPantalla?.area_m2);
      const sinArea = !Number.isFinite(areaFicha) || areaFicha <= 0;
      const porQueNoHayVeredicto = sinArea
        ? 'Este aviso no publica el área, así que no se puede calcular su precio por m² ni compararlo.'
        : 'No hay suficientes inmuebles parecidos con área publicada en su zona para comparar por metro cuadrado, así que no se estima descuento.';
      el.innerHTML = `<h3>Análisis de mercado</h3><div class="market">${marketCtxHtml(r.market)}
        <p class="market-note">Referencia de precios de OFERTA de ${r.market.n} inmuebles de la zona.
        ${porQueNoHayVeredicto}</p>
        ${auditoriaComparables && fichaEnPantalla?.id ? botonComparables(fichaEnPantalla.id, r.market.n) : ''}</div>`;
    }
    // Al ancla del final de la ficha, no `afterend` del mercado. Ver el comentario
    // de `#recs-ficha` en el ensamblado: este bloque es lo último que se mira.
    const cajon = $('recs-ficha');
    if (cajon && r.recommendations && r.recommendations.length) {
      cajon.innerHTML = renderRecs(r.recommendations);
    }
  } catch {
    const el = $('mkt-lazy');
    if (!el || seq !== gFichaSeq) return;
    el.innerHTML = `<h3>Análisis de mercado</h3><div class="market">
      <p class="market-note">No se pudo calcular el mercado en este momento.</p>
      <button class="ai-btn retry-market" data-market-kind="${esc(kind)}" data-market-id="${esc(id)}" data-market-disc="${disc == null ? '' : Number(disc)}">Reintentar</button></div>`;
  }
}

function rentalConfidenceLabel(value) {
  return { high: 'Alta', medium: 'Media', low: 'Exploratoria', insufficient: 'Sin datos' }[value] || 'Exploratoria';
}

function applyRentalMarket(market) {
  const status = document.querySelector('[data-rental-market]');
  const calc = status?.closest('.calc');
  if (!status || !calc) return;
  const origin = calc.querySelector('[data-rent-origin]');
  const rentInput = calc.querySelector('[data-rent]');

  if (!market?.available || !market.median_monthly_rent) {
    // Sin aviso. Antes se explicaba que no había suficientes arriendos comparables,
    // y el cliente lo pidió quitar: «no se preocupe, que el usuario lo ponga, porque
    // se supone que si yo estoy buscando en Buga, en el barrio tal, yo más o menos sé
    // cuánto vale un arriendo ahí». Un cartel disculpándose por un dato que el
    // usuario puede poner él mismo solo llama la atención sobre lo que falta.
    //
    // El campo sigue ahí y editable, que es lo que resuelve el caso.
    status.classList.add('is-empty');
    status.innerHTML = '';
    status.hidden = true;
    if (origin) origin.textContent = 'Valor de arrendamiento ajustable por el usuario';
    return;
  }

  status.hidden = false;
  const median = Number(market.median_monthly_rent);
  const low = Number(market.p25_monthly_rent) || median;
  const high = Number(market.p75_monthly_rent) || median;
  const ppm2 = Number(market.median_rent_per_m2) || 0;
  const criteria = Array.isArray(market.criteria) ? market.criteria : [];
  status.classList.remove('is-empty');
  status.innerHTML = `<div class="rent-market-title">
      <span>Valor de arrendamiento estimado</span>
      <strong>${fmtCOP(median)}/mes</strong>
    </div>
    <div class="rent-market-grid">
      <div><span>Rango central</span><strong>${fmtCOP(low)} – ${fmtCOP(high)}</strong></div>
      <div><span>Arrendamiento por m²</span><strong>${ppm2 ? `${fmtCOP(ppm2)}/m²` : '—'}</strong></div>
      <div><span>Comparables</span><strong>${Number(market.n) || 0}</strong></div>
    </div>
    ${criteria.length ? `<div class="crit-chips">${criteria.map((item) => `<span class="crit-chip">${esc(item)}</span>`).join('')}</div>` : ''}
    <p>Referencia basada en precios de oferta, no en contratos cerrados. El valor mensual del arriendo publicado puede incluir o no la cuota de administración.</p>`;
  if (origin) origin.textContent = `${Number(market.n) || 0} avisos similares · ${RadarNombres.ambito(market) || 'misma ciudad'}`;
  if (rentInput && (!rentInput.value || rentInput.dataset.rentSource === 'market')) {
    rentInput.value = fmtCOP(median);
    rentInput.dataset.rentSource = 'market';
    window.__recalcRent(rentInput);
  }
}

async function fillRentalMarket(kind, id) {
  const seq = ++gRentalSeq;
  try {
    const result = await fetch(`/api/rental-market?kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(25000) }).then((response) => response.json());
    if (seq !== gRentalSeq) return;
    applyRentalMarket(result.rental_market);
  } catch {
    if (seq !== gRentalSeq) return;
    applyRentalMarket({ available: false, reason: 'source_unavailable', n: 0 });
  }
}
window.__retryMarket = (kind, id, disc) => {
  const el = $('mkt-lazy');
  if (el) el.innerHTML = '<h3>Análisis de mercado</h3><div class="market"><p class="market-note">Comparando contra inmuebles similares de la zona…</p></div>';
  gFichaSeq--; // fillMarketLazy vuelve a incrementarlo: este reintento sigue siendo la ficha vigente
  fillMarketLazy(kind, id, disc);
}
/** A partir de aquí un dato del proceso deja de ser un dato y es un párrafo. */
const LARGO_MAXIMO_DATO = 220;

/**
 * Repliega un valor desmedido.
 *
 * Los remates traen campos que el portal rellenó a granel: el "Secuestre" de
 * algunos incluye dirección, teléfono, correo y notas al comprador, y llega a
 * pasar de cuatro mil caracteres. Mostrarlo entero convierte la ficha en un muro
 * de texto. Se enseña el principio y el resto queda a un clic, sin recortar nada:
 * el dato completo sigue estando.
 *
 * Recibe HTML YA ESCAPADO, así que aquí no se vuelve a escapar; el corte se hace
 * en un espacio para no partir una entidad HTML por la mitad.
 */
function valorLargo(html) {
  if (html.length <= LARGO_MAXIMO_DATO) return html;
  const corte = html.lastIndexOf(' ', LARGO_MAXIMO_DATO);
  const inicio = html.slice(0, corte > 80 ? corte : LARGO_MAXIMO_DATO);
  return `<details class="kv-largo"><summary>${inicio}… <em>ver completo</em></summary><p>${html}</p></details>`;
}

/**
 * Qué significa cada palabra del expediente.
 *
 * Una ficha de remate suelta «dominio pleno», «radicado», «secuestre» y
 * «demandante» sin definir ninguna, y el público de esto es alguien que nunca ha
 * invertido: la parte más arriesgada del producto era la que hablaba más difícil.
 *
 * Va plegado y al final, no como aviso: quien ya sabe lo salta sin que le
 * estorbe, y quien no sabe lo encuentra donde le surgió la duda, sin salir de la
 * ficha ni perder lo que estaba mirando.
 */
function glosarioRemate() {
  const terminos = [
    ['Postura mínima', 'La cantidad mínima con la que puedes participar. Otros participantes pueden ofrecer más.'],
    ['Avalúo del juzgado', 'Valor de referencia usado en el proceso. Puede ser distinto del precio actual de mercado.'],
    ['Audiencia', 'Fecha y hora en que se realiza la subasta.'],
    ['Radicado', 'Número que identifica el proceso judicial.'],
    ['Demandante', 'Persona o entidad que inició el proceso.'],
    ['Secuestre', 'Auxiliar designado para custodiar o administrar el bien mientras dura el proceso.'],
    ['Derechos', 'Que se subasta solo una participación del inmueble y no la propiedad completa.'],
    ['Título / dominio pleno', 'Los papeles que prueban quién es el dueño legal. Un título «más limpio» tiene menos riesgo de líos legales después de comprar.'],
    ['Estudio de títulos', 'Revisión legal de los papeles del inmueble para confirmar que no tiene deudas, embargos o dueños en disputa.'],
  ];
  const filas = terminos.map(([t, d]) => `<div class="glos-t">${esc(t)}</div><div class="glos-d">${esc(d)}</div>`).join('');
  return `<div class="section"><details class="glosario">
    <summary class="glos-titulo">${ic('chart')} ¿Qué significa esto?</summary>
    <div class="glos-body">${filas}</div>
  </details></div>`;
}

function openRemate(p) {
  if (!gateFicha(p.id)) return; // muro de registro si el anónimo superó el cupo
  const anon = !auth.token;
  // Lo que se cobra se decide por el VEREDICTO DEL SERVIDOR, no por tener sesión.
  // Con `anon` a secas, cualquiera con cuenta gratuita veía enteros los datos del
  // proceso —nombre y cédula del demandado, correo y celular del secuestre— de un
  // remate que la tarjeta marcaba como de pago, y además sin gastar cupo. Todos
  // los remates de suscripción eran gratis para cualquiera registrado.
  const bloq = esBloqueada(p);
  gImgs = p.image_url ? [p.image_url] : []; gIdx = 0;
  const pct = p.minimum_bid && p.appraisal_value ? Math.round((p.minimum_bid / p.appraisal_value) * 100) : (p.minimum_bid_pct || null);
  const f = p.features || {};
  const isBank = f.is_bank_plaintiff;
  // El portal a veces devuelve placeholders ("No se menciona… en el texto") cuando
  // el dato no está claro → no los mostramos como si fueran datos reales.
  const hasData = (v) => v && !/no se menciona|no se especific|no aparece|no se indica|no se identific/i.test(String(v));
  const datos = [];
  if (hasData(p.plaintiff)) datos.push(['Demandante', esc(p.plaintiff) + (f.bank_name ? ` <span class="bank-tag">${ic('bank')}${esc(f.bank_name)}</span>` : '')]);
  if (hasData(p.defendant)) datos.push(['Demandado', esc(p.defendant)]);
  if (hasData(p.court)) datos.push(['Juzgado', esc(p.court)]);
  if (hasData(p.case_number)) datos.push(['Radicado del proceso', esc(p.case_number)]);
  if (hasData(p.trustee)) datos.push(['Secuestre', valorLargo(esc(p.trustee).replace(/^secuestre:?\s*/i, ''))]);
  if (hasData(p.matricula_inmobiliaria)) datos.push(['Matrícula inmobiliaria', esc(p.matricula_inmobiliaria)]);
  if (p.deposit_pct) datos.push(['Depósito para participar', p.deposit_pct + '%']);
  const datosHtml = datos.length
    ? `<div class="section"><h3>Datos del proceso</h3><div class="kv">${datos.map(([k, v]) => `<div class="kv-k">${k}</div><div class="kv-v">${v}</div>`).join('')}</div></div>`
    : '';
  // Copia exacta de la publicación (texto oficial completo) tras un botón (pedido del cliente).
  const copiaHtml = f.copia_publicacion
    ? `<div class="section"><h3>Publicación oficial</h3>
        <button class="pub-toggle" aria-expanded="false">Ver copia exacta de la publicación</button>
        <div class="pub-full"><p class="pub">${esc(String(f.copia_publicacion))}</p></div>
      </div>`
    : '';
  const descHtml = p.description
    ? `<div class="section"><h3>Descripción del bien</h3><p class="pub">${esc(String(p.description))}</p>${
      descripcionIncompleta(p.description) ? '<p class="desc-aviso">Texto incompleto en la fuente original.</p>' : ''
    }</div>`
    : '';
  // Bloqueos para anónimo (freemium). El análisis preliminar (semáforo) y la
  // calculadora quedan visibles como gancho; lo sensible/valioso se bloquea.
  // `bloq` gobierna todo lo que es contenido de pago. `anon` solo gobierna lo que
  // necesita una cuenta para existir —los favoritos—, que es otra cosa.
  const tapado = bloq || anon;
  const aiBlock = tapado ? lockBox('Análisis con IA', 'Opinión de inversión + comparables del barrio.') : aiSection('remate', p.id);
  const datosBlock = tapado ? lockBox('Datos del proceso', 'Demandante, juzgado, radicado, secuestre y más.') : datosHtml;
  const copiaBlock = tapado ? (f.copia_publicacion ? lockBox('Copia exacta de la publicación') : '') : copiaHtml;
  const descBlock = tapado ? (p.description ? lockBox('Descripción del bien') : '') : descHtml;
  const fav = anon ? '' : modalFavBtn('remate', p.id);
  // Igual que en la ficha de inmueble: sin acceso completo no se ofrece el botón,
  // y se explica qué falta para abrirla en vez de dejar huecos sin motivo.
  const reporte = bloq ? '' : reporteSection('remate', p);
  const muro = bloq ? panelSuscripcion(p) : '';

  $('modal-content').innerHTML = `${gallery()}
    <div class="detail">
      <div class="detail-top"><span class="pill-src">${ic('scale')}Remate judicial</span>${fav}</div>
      ${tieneCuotaParte(p) ? `<div class="alerta-legal">${ic('alert')}<div><strong>Se remata solo el ${Number(p.cuota_parte)}% del bien</strong><span>${TEXTO_CUOTA_PARTE}</span></div></div>` : ''}
      <h2>${esc(nombreInmueble(p.property_type, p.city))}</h2>
      ${tipoIdentificado(p.property_type) ? '' : `<p class="tipo-sin-confirmar">${TIPO_POR_CONFIRMAR}: el aviso del juzgado no dice qué clase de bien se subasta.</p>`}
      <div class="loc">${ic('pin')}<strong>${esc(nombreCiudad(p.city))}</strong>${p.department ? ', ' + esc(nombreLugar(p.department)) : ''}</div>
      <div class="priceblock remate">
        <div class="pb-row">
          <div><div class="pb-label">Postura mínima</div><div class="pb-amount">${fmtCOP(p.minimum_bid)}</div></div>
          ${p.appraisal_value ? `<div class="pb-side"><div class="pb-label">Avalúo</div><div class="pb-aval">${fmtCOP(p.appraisal_value)}</div>${pct ? `<div class="pb-pct">postura al ${pct}%</div>` : ''}</div>` : ''}
        </div>
        ${p.auction_date ? `<div class="pb-auction">${ic('calendar')} Audiencia: <strong>${fmtDate(p.auction_date)}</strong>${p.auction_time ? ' · ' + esc(p.auction_time) : ''} ${countdownBadge(p.auction_date)}</div>` : ''}
        <!-- La postura mínima no la fija quien publica: la fija la ley. Sin decirlo,
             el porcentaje se lee como un descuento negociado, y no lo es. Se dice el
             caso general y el de ESTA ficha, porque el 70% no es universal: en
             segunda o tercera licitación la base baja. -->
        <div class="pb-base">${ic('scale')} <span>Base de licitación: el <strong>70% del avalúo</strong> oficial fijado por el juzgado${pct && Math.abs(Number(pct) - 70) >= 1 ? ` · en esta subasta, el <strong>${pct}%</strong>` : ''}.</span></div>
      </div>
      ${analisisSection(p)}
      ${muro}
      ${aiBlock}
      ${datosBlock}
      ${glosarioRemate()}
      ${gastosSection(p.minimum_bid, 'remate', {
        kind: 'remate',
        id: p.id,
        title: nombreInmueble(p.property_type, p.city),
        city: p.city,
      })}
      ${descBlock}
      ${copiaBlock}
      ${reporte}
      ${mapSection({ address: null, city: p.city })}
      <p class="src-note">Fuente: Rama Judicial de Colombia · aviso de remate publicado por el juzgado.</p>
    </div>`;
  recordarFichaEnPantalla('remate', p.id, tituloFicha(p), p.property_type ?? null, p.area_m2 ?? null);
  showModal();
}
/**
 * El sitio de la hoja del banco mientras la ficha está cerrada.
 *
 * La hoja no llega porque trae la dirección y el teléfono de quien vende. Se pinta la
 * misma portada que la tarjeta y no una imagen de `/img/ph`: en todas ellas sale
 * alguien con un cartel de «REMATE DE…», y esto no es un remate.
 */
function hojaReservada(p) {
  return `<div class="gallery"><div class="gallery-main">${bankPlaceholder(p)}</div>
    <p class="gallery-nota">${ic('lock')}<span>La hoja del banco se ve al abrir la ficha</span></p></div>`;
}
function gallery(imagenes = gImgs) {
  if (!imagenes.length) return `<div class="gallery"><div class="gallery-main"><div class="card-ph">${ic('home', 'ic-xl')}</div></div></div>`;
  return `<div class="gallery"><div class="gallery-main" id="gmain"></div>
    ${gImgs.length > 1 ? `<button class="gnav prev" data-gallery-move="-1" aria-label="Foto anterior">‹</button><button class="gnav next" data-gallery-move="1" aria-label="Foto siguiente">›</button><div class="gcounter" id="gcount"></div><div class="gthumbs" id="gthumbs"></div>` : ''}</div>`;
}
function gRender() {
  const m = $('gmain'); if (!m) return;
  m.innerHTML = `<img src="${esc(safeMediaUrl(gImgs[gIdx]))}" alt="Foto del inmueble">`;
  if ($('gcount')) $('gcount').textContent = `${gIdx + 1} / ${gImgs.length}`;
  const t = $('gthumbs');
  if (t && !t.dataset.built) {
    t.innerHTML = gImgs.map((u, i) => `<div class="gthumb ${i === 0 ? 'active' : ''}" data-i="${i}"><img src="${esc(safeMediaUrl(u))}" loading="lazy" alt=""></div>`).join('');
    t.dataset.built = '1';
    t.querySelectorAll('.gthumb').forEach((th) => th.addEventListener('click', () => { gIdx = Number(th.dataset.i); gRender(); }));
  }
  if (t) t.querySelectorAll('.gthumb').forEach((th, i) => th.classList.toggle('active', i === gIdx));
}
/** La hoja no traía foto: se quita de la ficha y se enseña lo siguiente, o el recuadro sin imagen. */
function quitarDeLaGaleria(direccion) {
  const galeria = document.querySelector('#modal-content .gallery');
  if (!galeria) return;
  gImgs = gImgs.filter((u) => safeMediaUrl(u) !== direccion);
  gIdx = 0;
  galeria.outerHTML = gImgs.length ? gallery() : gSinImagenes;
  gRender();
}
window.gMove = (d) => { gIdx = (gIdx + d + gImgs.length) % gImgs.length; gRender(); };

/**
 * Traduce el método del motor (ej. "geo:estricto") a los criterios REALES que se
 * usaron para elegir los comparables. Transparencia = credibilidad, y sin costo
 * de IA: el usuario ve exactamente contra qué se comparó su inmueble.
 */
function criteriosComparacion(method, radiusKm) {
  if (!method) return [];
  const [regime, level] = String(method).split(':');
  const loc = regime === 'geo'
    ? `mismo sector (${radiusKm || 1.5} km a la redonda)`
    : 'misma ciudad / barrio';
  // SOLO lo que se puede afirmar mirando el nivel. Los atributos (habitaciones,
  // parqueadero, estrato) NO se listan aquí: el nivel dice que se exigieron, pero
  // si el inmueble no traía el dato la condición pasó vacía y afirmarlo sería
  // mentir. Esos criterios los reporta el motor en market.criteria; esta función es
  // solo el respaldo para fichas evaluadas antes de que existiera ese campo.
  const porNivel = {
    'area-amplia':    ['área similar (banda amplia)'],
    'radio-2x':       ['área similar', 'radio ampliado 2×'],
    'radio-3x':       ['área similar', 'radio ampliado 3×'],
    'solo-localidad': ['comparación amplia (pocos similares en la zona)'],
  };
  return ['mismo tipo de inmueble', loc].concat(porNivel[level] || ['área similar']);
}

/**
 * Cuerpo del análisis de mercado. Lo comparten la ficha de banco (veredicto que el
 * motor ya guardó) y el cálculo bajo demanda del portal, para que los dos caminos
 * no puedan mostrar cifras distintas de lo mismo.
 * `m` = { candidate_ppm2, market_ppm2, discount_pct, n_comparables, confidence }.
 */
/**
 * ¿Está encendida la verificación de comparables? Lo dice el servidor.
 *
 * Es una herramienta para comprobar el motor, no una función del producto: cuando
 * el interruptor está apagado la ruta ni existe, así que el botón tampoco.
 */
let auditoriaComparables = false;
/** ¿El plan completo se activa gratis por ser piloto? Lo dice el servidor, no el navegador. */
let planDemoActivo = false;

/**
 * «Ver los N comparables»: contra qué se calculó este veredicto.
 *
 * Se carga al pulsar y no antes. Cada apertura recalcula la cascada con el pool de
 * la ciudad entera, y el cliente puso el dedo en el coste: cien personas mirando
 * comparables a la vez es un problema de procesamiento, no de interfaz.
 */
function botonComparables(id, n) {
  return `<button type="button" class="comp-ver" data-comparables="${esc(id)}">`
    + `${ic('chart')}Ver los ${Number(n) || 0} comparables usados</button>`
    + `<div class="comp-lista" id="comp-lista-${esc(id)}" hidden></div>`;
}

/** Pinta la lista, marcando lo que no cuadra. */
function pintarComparables(caja, d) {
  // Que no haya comparables NO es un error: es el veredicto «no se pudo comparar»,
  // y explicarlo vale más que una tabla vacía. Pasa con inmuebles atípicos para su
  // zona —un parqueadero de 11 m², un lote suelto— donde el motor no reúne el
  // mínimo de similares y por eso la ficha no lleva porcentaje.
  if (!d.comparables.length) {
    caja.innerHTML = `
      <p class="comp-aviso">El motor no encontró suficientes inmuebles similares para comparar este.</p>
      <p class="comp-nota">Por eso esta ficha no lleva un porcentaje frente al mercado. Se buscaron del
      mismo tipo, en la misma zona y de área parecida, ampliando el radio por pasos, y en ningún paso se
      alcanzó el mínimo que hace fiable la comparación.
      ${d.candidato.ppm2 ? ` Su precio es de $${Number(d.candidato.ppm2).toLocaleString('es-CO')}/m².` : ''}</p>`;
    return;
  }
  const fila = (c) => `<tr${c.esDeOtroTipo ? ' class="es-ajeno"' : ''}>
    <td>${esc(typeLbl(c.type))}${c.esDeOtroTipo ? ' <span class="comp-alerta" title="No es del mismo tipo que el inmueble">≠</span>' : ''}</td>
    <td>${fmtArea(c.area_m2)}</td>
    <td>${fmtCOP(c.price)}</td>
    <td><strong>$${Number(c.ppm2).toLocaleString('es-CO')}</strong></td>
    <td>${esc(nombreLugar(c.zone) || '—')}</td>
  </tr>`;
  const ajenos = d.comparables.filter((c) => c.esDeOtroTipo).length;
  caja.innerHTML = `
    <div class="comp-cab">
      <span>Precio por m² de este inmueble: <strong>$${Number(d.candidato.ppm2 || 0).toLocaleString('es-CO')}/m²</strong></span>
      <span>Precio medio de los ${d.veredicto.n_comparables}: <strong>$${Number(d.veredicto.ppm2_mercado || 0).toLocaleString('es-CO')}/m²</strong></span>
      <span>Ámbito: <strong>${esc(d.veredicto.nivel || '—')}</strong></span>
    </div>
    ${ajenos ? `<p class="comp-aviso">${ajenos} de ${d.comparables.length} no son del mismo tipo de inmueble.</p>` : ''}
    <div class="comp-scroll"><table class="comp-tabla">
      <thead><tr><th>Tipo</th><th>Área</th><th>Precio</th><th>Por m²</th><th>Zona</th></tr></thead>
      <tbody>${d.comparables.map(fila).join('')}</tbody>
    </table></div>
    ${d.omitidos ? `<p class="comp-aviso">Se muestran ${d.comparables.length}; hay ${d.omitidos} más que no caben en la lista.</p>` : ''}
    <p class="comp-nota">Ordenados del más barato al más caro por metro cuadrado. El precio medio de esta lista es contra lo que se mide el inmueble.</p>`;
}

document.addEventListener('click', async (e) => {
  const boton = e.target.closest?.('[data-comparables]');
  if (!boton) return;
  const id = boton.dataset.comparables;
  const caja = $(`comp-lista-${id}`);
  if (!caja) return;
  if (!caja.hidden) { caja.hidden = true; boton.classList.remove('abierto'); return; }
  caja.hidden = false;
  boton.classList.add('abierto');
  if (caja.dataset.cargado) return;
  caja.innerHTML = '<p class="comp-nota">Recalculando la comparación…</p>';
  try {
    const d = await fetch(`/api/comparables?id=${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(25000) }).then((r) => r.json());
    if (!d.ok) { caja.innerHTML = `<p class="comp-aviso">${esc(d.error || 'No se pudo cargar')}</p>`; return; }
    pintarComparables(caja, d);
    caja.dataset.cargado = '1';
  } catch {
    caja.innerHTML = '<p class="comp-aviso">No se pudo cargar la comparación.</p>';
  }
});

/**
 * Cuánto se aparta del precio medio, con palabras.
 *
 * El rótulo decía «Oportunidad» también encima de «+129% vs mercado», que es lo
 * contrario de una oportunidad. El color acompaña, pero lo que se entiende es el texto.
 */
function diferenciaDeMercado(descuento) {
  const texto = RadarNombres.diferencia(-descuento);
  if (!texto.includes('%')) return `<strong>${texto}</strong>`;
  return `<strong class="${descuento > 0 ? 'es-mejor' : 'es-peor'}">${texto}</strong><span class="sub">del precio medio</span>`;
}

function marketBody(m, criteria) {
  const d = m.discount_pct;
  const pos = d != null ? diferenciaDeMercado(d) : '—';
  const tipo = m.type ?? fichaEnPantalla?.tipo ?? null;
  const crit = criteriosDelTipo(Array.isArray(criteria) ? criteria : [], tipo);
  const n = Number(m.n_comparables) || 0;
  // El título de este bloque es la mitad del arreglo del hallazgo: estos son los
  // comparables que SOSTIENEN el porcentaje —mismo tipo de inmueble, el motor no
  // relaja esa condición en ningún nivel—, y no tienen nada que ver con las
  // sugerencias que aparecen más abajo, que sí pueden ser de otro tipo. Mezclar
  // ambas cosas bajo un mismo rótulo era lo que hacía dudar de las dos.
  const critHtml = crit.length
    ? `<div class="market-crit"><span class="crit-title">Comparables usados para calcular el precio</span>
        <div class="crit-chips">${crit.map((c) => `<span class="crit-chip">${esc(c)}</span>`).join('')}</div></div>`
    : '';
  // «Este inmueble» y «Mediana comparables», renombradas en la reunión.
  //
  // La primera no decía de qué cifra hablaba: «este inmueble: $1.772.043/m²» son
  // dos datos pegados sin que nada diga que el segundo es el precio del metro.
  // Basta con nombrarlo — «le falta un textico adelante», fue la corrección.
  //
  // Y «mediana» es palabra de estadístico. Quien compra un apartamento no tiene
  // por qué saber qué es, y es justo la cifra contra la que se mide todo lo
  // demás: si esa no se entiende, no se entiende el porcentaje ni las estrellas.
  // «Precio medio de comparables» dice lo mismo y no hay que haber estudiado
  // para leerlo. La mediana sigue siendo lo que se calcula por dentro —resiste
  // los atípicos, que es justo lo que hace falta con precios de oferta—; lo que
  // cambia es cómo se llama en pantalla.
  return `<div class="market"><div class="market-grid">
    <div><span class="l">Precio por m² de este inmueble</span><strong>$${Number(m.candidate_ppm2 || 0).toLocaleString('es-CO')}/m²</strong></div>
    <div><span class="l">Precio medio de comparables en la zona</span><strong>$${Number(m.market_ppm2).toLocaleString('es-CO')}/m²</strong></div>
    <div><span class="l">Diferencia</span>${pos}</div>
    <div><span class="l">Comparables</span><strong>${n}</strong></div>
  </div>${critHtml}<p class="market-note">El precio por m² de este inmueble comparado contra el de ${n} inmuebles
  ${tipo ? `del mismo tipo (${esc(typeLbl(tipo).toLowerCase())})` : 'del mismo tipo'} en su zona. Son precios de OFERTA:
  lo que piden, no lo que se pagó.</p>${auditoriaComparables && m.__id ? botonComparables(m.__id, n) : ''}</div>`;
}

function marketSection(p) {
  const m = p.features?.market;
  if (!m || m.market_ppm2 == null) return '';
  // Criterios que el motor REALMENTE aplicó. Solo si la ficha es vieja (evaluada
  // antes de que el motor los guardara) se deducen del nombre del método.
  const crit = Array.isArray(m.criteria) && m.criteria.length ? m.criteria : criteriosComparacion(m.method, m.radius_km);
  // `cascada_nivel` vive en la fila, no dentro de `features.market`: es la columna
  // que el motor escribe para poder auditar hasta dónde tuvo que abrirse.
  // discount_pct de la fila y market.* salen del mismo evaluate() del motor.
  return `<div class="section"><h3>Análisis de mercado</h3>${marketBody({
    ...m,
    discount_pct: p.discount_pct,
    cascada_nivel: p.cascada_nivel,
    type: p.type,
    __ciudad: p.city,
    __id: p.id,
  }, crit)}</div>`;
}
function mapSection(p) {
  const f = p.features || {};
  let q;
  if (f.lat != null && f.lng != null) q = f.lat + ',' + f.lng;
  else if (p.address || p.city) q = [p.address, p.city, 'Colombia'].filter(Boolean).join(', ');
  else {
    // Sin coordenadas ni dirección no se devolvía nada, y en la ficha quedaba un
    // hueco donde debía ir el mapa. Un espacio en blanco bajo un título se lee
    // como que algo no cargó, no como que el dato no existe: se dice cuál de las
    // dos cosas es.
    return `<div class="section"><h3>Ubicación aproximada</h3>
      <p class="market-note">Este aviso no publica una dirección que podamos ubicar en el mapa.
      Verifícala en la fuente original antes de desplazarte.</p></div>`;
  }
  // El iframe se pinta SIN `src`: la URL viaja en `data-mapa-src` y solo pasa a
  // `src` si hay consentimiento (cookies.js). Cargarlo antes de preguntar sería
  // dejar que Google ponga sus cookies y vea la IP del visitante mientras el
  // banner todavía le está pidiendo permiso — que es la trampa más común de los
  // avisos de cookies, y la que los vuelve papel mojado.
  const src = `https://www.google.com/maps?q=${encodeURIComponent(q)}&z=16&output=embed`;
  return `<div class="section"><h3>Ubicación aproximada</h3>
    <iframe class="mapframe" loading="lazy" data-mapa-src="${esc(src)}" title="Mapa de la ubicación aproximada"></iframe>
    <div class="mapa-bloqueado">
      <p>${ic('map')}<span>El mapa lo sirve <strong>Google</strong>, que al cargarlo puede instalar
      sus cookies y ver tu dirección IP. Como no lo has autorizado, no lo mostramos.</span></p>
      <div class="mapa-bloqueado-acciones">
        <button type="button" class="mapa-btn" data-cargar-mapa>Ver el mapa solo esta vez</button>
        <button type="button" class="mapa-btn-sec" data-cookie="abrir-preferencias">Cambiar mis preferencias</button>
      </div>
    </div></div>`;
}
/**
 * Desde dónde se abrió la ventana: ahí vuelve el teclado al cerrarla.
 *
 * Con el elemento no basta. Al abrir una ficha bloqueada su tarjeta se repinta entera, y el
 * nodo que tenía el foco ya no está en la página: por eso se guarda también de qué ficha es.
 * Sin eso el foco caía al principio, y había que recorrer la rejilla otra vez.
 */
let origenDeLaVentana = null;
/**
 * Abre el diálogo con lo que ya se pintó dentro.
 *
 * `ventana` es el nombre de lo que no es una ficha (la bienvenida, las simulaciones): con
 * él tiene su propio paso en el historial. El de una ficha lo apunta quien la pide.
 */
function showModal(ventana = null) {
  if (ventana) {
    fichaEnPantalla = null;
    historial.abrir({ ventana });
  }
  historial.mostrada();
  // De una ficha se puede pasar a otra: se vuelve a donde se empezó.
  if (!ventanaAbierta()) apuntarOrigen();
  $('modal').classList.add('open');
  $('modal').setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
  if (gImgs.length) gRender();
  requestAnimationFrame(() => {
    const detail = document.querySelector('.detail');
    if (detail) detail.scrollTop = 0;
    $('modal-close').focus({ preventScroll: true });
  });
}
const ventanaAbierta = () => $('modal').classList.contains('open');

/** La X, Escape y tocar fuera. Quita también el paso del historial; `ocultarModal` hace lo que se ve. */
function closeModal() {
  if (ventanaAbierta()) historial.cerrar();
}
function ocultarModal() {
  if (!ventanaAbierta()) return;
  // El diálogo se comparte entre ficha, muro y tutorial: si no se restituye la
  // etiqueta, el lector de pantalla anunciaría la anterior sobre el contenido nuevo.
  $('modal').setAttribute('aria-label', 'Detalle del inmueble');
  $('modal').classList.remove('open');
  $('modal').setAttribute('aria-hidden', 'true');
  document.body.style.overflow = '';
  fichaEnPantalla = null;
  devolverFoco();
}

function apuntarOrigen() {
  const activo = document.activeElement;
  const boton = activo instanceof HTMLElement && activo !== document.body ? activo : null;
  // Sin botón (un enlace directo, o Safari, que no enfoca lo que se toca) vale su tarjeta.
  const abierta = fichaEnPantalla && favKey(fichaEnPantalla.kind, fichaEnPantalla.id);
  origenDeLaVentana = { boton, ficha: boton?.closest('article.card')?.dataset.ficha ?? abierta };
}

/** Devuelve el foco a donde estaba, aunque la tarjeta se haya repintado entretanto. */
function devolverFoco() {
  const { boton, ficha } = origenDeLaVentana ?? {};
  origenDeLaVentana = null;
  const destino = boton?.isConnected ? boton : ficha && tarjetasDe(ficha).find(seVe)?.querySelector('.card-open');
  destino?.focus({ preventScroll: true });
}

// ---------- El teclado dentro de la ventana ----------
const SE_ENFOCAN = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), '
  + 'textarea:not([disabled]), summary, iframe, video[controls], [tabindex]:not([tabindex="-1"])';

/** Se abren encima de la ficha y llevan su propio teclado. */
const ENCIMA_DE_LA_FICHA = '#asistente-panel, #cookie-panel';

/** También distingue lo que hay dentro de un desplegable cerrado, que ocupa sitio y no se ve. */
function seVe(elemento) {
  return elemento.checkVisibility
    ? elemento.checkVisibility({ visibilityProperty: true })
    : elemento.getClientRects().length > 0;
}

/** A lo que se llega con Tab dentro de la ventana, en orden. */
const paradasDeLaVentana = () => [...$('modal').querySelectorAll(SE_ENFOCAN)].filter(seVe);

/** Tab da la vuelta en los extremos, y recoge el foco si se había quedado detrás. */
function moverseConTab(e) {
  const paradas = paradasDeLaVentana();
  const [extremo, contrario] = e.shiftKey ? [paradas.at(0), paradas.at(-1)] : [paradas.at(-1), paradas.at(0)];
  const activo = document.activeElement;
  if (activo !== extremo && $('modal').contains(activo)) return;
  e.preventDefault();
  contrario?.focus();
}

// Del mapa se sale sin que la página vea la tecla, y al volver de la barra del navegador se
// entra por el principio: en los dos casos el foco caía detrás de la ficha.
document.addEventListener('focusin', ({ target }) => {
  if (!ventanaAbierta() || $('modal').contains(target) || target.closest?.(ENCIMA_DE_LA_FICHA)) return;
  paradasDeLaVentana()[0]?.focus();
});

// ---------- Stats + leyenda + tabs ----------
let STATS = null;
function renderStatsUnavailable() {
  // Sin contadores en el encabezado no hay nada que pintar aquí: escribir en
  // `$('summary')` ahora sería leer `null.innerHTML` y llevarse por delante el
  // resto del archivo. `STATS = null` sigue importando —el buscador del inicio
  // consulta esa variable— y los resultados no dependen de esto.
  STATS = null;
}
/** Un solo viaje por la configuración: la usan el asistente y la verificación. */
async function cargarConfig() {
  try {
    const c = await fetch('/api/config').then((r) => r.json());
    auditoriaComparables = c.auditoriaComparables === true;
    planDemoActivo = c.demoPlanActivation === true;
    // El botón de comunidad nace oculto en el HTML y solo se enciende si hay
    // adónde ir. Así el día que cambie de plataforma —o que la comunidad se
    // abra— basta con la variable de entorno, sin desplegar código.
    // En el celular la barra no da para otro enlace: allí queda el del pie.
    if (typeof c.comunidadUrl === 'string' && c.comunidadUrl) {
      for (const enlace of document.querySelectorAll('[data-comunidad]')) {
        enlace.href = c.comunidadUrl;
        enlace.hidden = false;
      }
    }
    montarMenuDeFormacion(c.formacion || {});
  } catch { /* sin config, la verificación queda apagada */ }
}

/**
 * El texto que quita el miedo a un cobro, cuando toca decirlo.
 *
 * Durante el piloto el plan completo se activa sin pasar por caja, pero eso solo
 * se cuenta en la página de planes: en el momento de pulsar «desbloquear» —que es
 * cuando la persona duda— la palabra «suscripción» es justo la que la frena.
 *
 * Va atado a la variable del servidor y no escrito a mano: el día que se apague
 * el piloto, este texto tiene que desaparecer solo. Un «sin tarjeta de crédito»
 * que sobreviva al cobro real sería una promesa falsa, y de las caras.
 */
function avisoPiloto() {
  if (!planDemoActivo) return '';
  return '<p class="aviso-piloto">Durante el piloto se activa gratis y al instante: '
    + 'sin cobros ni datos de pago.</p>';
}

async function loadStats() {
  const response = await fetch('/api/stats');
  if (!response.ok) throw new Error(`stats HTTP ${response.status}`);
  const payload = await response.json();
  if (payload.available === false) {
    renderStatsUnavailable();
    return;
  }
  STATS = payload;
  // Los tres contadores del encabezado se retiraron por decisión del cliente.
  //
  // Fueron perdiendo función por su cuenta: primero eran cifras de tipos
  // distintos, luego las tres de oportunidades, después botones para saltar a su
  // sección. Al mirarlos por última vez la conclusión fue la más simple —«si no
  // nos parece demasiado relevante a ninguno, hasta eliminémoslo»— y coincide con
  // dos cosas del informe: ocupaban justo la altura que impedía ver una tarjeta
  // completa sin desplazar, y eran una de las TRES formas de cambiar de fuente
  // que el punto 6 pide reducir a una sola.
  //
  // `STATS` se sigue guardando: lo usan la leyenda y las ciudades vecinas, que solo ofrecen las que
  // hoy tienen inventario. Lo normal es que se esté buscando ya cuando llegan estas cifras.
  renderLeyenda();
  renderVecinas();
}

/** Las estrellas, a la derecha del total. En Remates no hay: no se comparan con un precio medio. */
function renderLeyenda() {
  $('legend').innerHTML = ['portal', 'bancos', 'todas'].includes(state.tab) ? RadarPiezas.leyenda() : '';
}
document.addEventListener('click', (e) => {
  if (!e.target.closest?.('[data-abre-estrellas]')) return;
  const ventana = $('estrellas-ventana');
  ventana.innerHTML ||= RadarPiezas.estrellas();
  ventana.showModal();
});

/** Una sección nueva se ve desde su título. */
const alPrincipio = () => window.scrollTo(0, 0);

/**
 * Cambia de sección: marca la pestaña, pone sus filtros y busca. Todo en el momento, sin esperar
 * a nada: así manda siempre lo último que se pidió, tarde lo que tarde la base.
 *
 * `antesDeCargar` corre con los filtros ya pintados y antes de pedir resultados: es donde la caja
 * de búsqueda y la dirección ponen lo suyo.
 *
 * `pagina` y `pasoNuevo` solo los usa la reconstrucción desde la dirección: quien comparte la
 * página 3 de una búsqueda comparte la página 3, y volver atrás no es un paso más. Por lo demás,
 * entrar en una sección empieza por el principio y es lo que hace que «atrás» devuelva a la
 * pantalla anterior en vez de sacar de la aplicación.
 *
 * Devuelve si lo que queda en pantalla es la búsqueda de este cambio.
 */
async function activarPestana(tab, antesDeCargar, { pagina = 1, pasoNuevo = true } = {}) {
  // Lo que la persona ya eligió se lleva a la sección nueva. Comparar la misma búsqueda entre las
  // tres fuentes es una tarea central del producto, y buscar «Medellín» en Portales y pasar a Bancos
  // obligaba a volver a elegir Medellín. Si allí no hay nada, se dice «sin resultados», que es la
  // verdad, en vez de quitarla sin avisar y enseñar el país entero.
  const previos = valoresDelPanel();
  // El banco no: en Bancos es quien vende y en Remates quien demanda. «Aval» de una dejaba vacía la otra.
  if (tab !== state.tab) previos.delete('f-bank');

  document.querySelectorAll('.tab-btn[data-tab]').forEach((x) => {
    const active = x.dataset.tab === tab;
    x.classList.toggle('active', active);
    if (active) x.setAttribute('aria-current', 'page');
    else x.removeAttribute('aria-current');
  });
  state.tab = tab;
  state.fichas = [];
  ultimoAviso = null;
  if (pasoNuevo) alPrincipio();
  // Cada sección arranca con el tamaño de página de las pestañas. Si la búsqueda
  // viene del buscador, su `antesDeCargar` lo baja a 20 justo después.
  state.pageSize = PAGE_SIZE;
  aplicarVistaDePestana();
  setFiltersOpen(false);
  renderLeyenda();
  // Las fichas de cada banco se leen en cada visita, como en el servidor: tienen que cuadrar con el listado.
  if (tab === 'bancos') listasPedidas.delete(facetas(tab));
  buildFilters();
  // Mi Radar propone y lo que ya se había elegido manda.
  const proponeElRadar = tab === 'portal' && !radarPrefsYaAplicadas;
  if (proponeElRadar) ponerRadar();
  ponerFiltros(previos);
  if (proponeElRadar) entradaEnPortales = previos;
  antesDeCargar?.();
  renderRadarSetup();
  empujarProximaUrl = pasoNuevo;
  return load(pagina);
}
document.querySelectorAll('.tab-btn[data-tab]').forEach((b) => b.addEventListener('click', () => {
  void activarPestana(b.dataset.tab);
}));
$('modal-close').addEventListener('click', closeModal);

/**
 * La rueda desplaza la ficha desde cualquier punto, no solo sobre la columna
 * derecha.
 *
 * El recorrido vive en `.detail`, que es la única con `overflow-y: auto`; la
 * galería de la izquierda no desplaza nada porque `.modal-box` está en
 * `overflow: hidden`. Así que con el cursor sobre la foto la rueda no hacía nada
 * —ni movía la ficha ni la página— y eso se lee como «se acabó» o «está
 * bloqueado», cuando debajo quedaban el análisis, la calculadora y la fuente.
 *
 * Se reenvía en vez de mover el scroll a `.modal-box` porque la galería debe
 * quedarse quieta mientras el texto avanza: es lo que permite mirar la foto y
 * leer los datos a la vez, y es el motivo del diseño en dos columnas.
 *
 * `preventDefault` solo cuando el reenvío sirve de algo. Si la ficha ya está
 * arriba del todo y el gesto es hacia arriba, se deja pasar para que el gesto de
 * «volver» del navegador siga funcionando.
 */
$('modal').addEventListener('wheel', (e) => {
  const detalle = document.querySelector('.detail');
  if (!detalle || detalle.contains(e.target)) return; // ya desplaza sola
  const arriba = detalle.scrollTop <= 0;
  const abajo = Math.ceil(detalle.scrollTop + detalle.clientHeight) >= detalle.scrollHeight;
  if ((e.deltaY < 0 && arriba) || (e.deltaY > 0 && abajo)) return;
  e.preventDefault();
  detalle.scrollTop += e.deltaY;
}, { passive: false });
// El manejador de «Ver tutorial» se retiró con el botón. Iba sin `?.`, así que
// dejarlo mirando un elemento que ya no existe habría lanzado un TypeError aquí
// mismo —y con él se caía el resto del archivo: los filtros, las pestañas y el
// paginador se quedan sin manejadores, y la página parece cargada pero no
// responde a nada.
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-onboarding-siguiente]')) { avanzarOnboarding(1); return; }
  if (e.target.closest('[data-onboarding-atras]')) { avanzarOnboarding(-1); return; }
  // «Ver esta sección»: cierra el tutorial y lleva al apartado del que acaba de
  // hablar. Es lo que lo convierte en un recorrido y no en una explicación —quien
  // lo sigue termina habiendo visitado el producto, no habiendo leído sobre él—.
  // Se marca como visto: quien llegó hasta aquí ya sabe dónde encontrarlo.
  const ir = e.target.closest('[data-onboarding-ir]');
  if (ir) {
    marcarOnboardingVisto();
    closeModal();
    document.querySelector(`.tab-btn[data-tab="${ir.dataset.onboardingIr}"]`)?.click();
    return;
  }
  if (e.target.closest('[data-onboarding-cerrar]')) { marcarOnboardingVisto(); closeModal(); }
});
$('modal').addEventListener('click', (e) => { if (e.target === $('modal')) closeModal(); });

/**
 * Anota la ficha antes de que el usuario salga de ella hacia /login o /planes.
 *
 * Se hace por delegación y mirando el destino del enlace —no marcando cada CTA—
 * porque los muros son cuatro y crecen: el de suscripción, el de cupo agotado, el
 * del reporte descargable y los candados de los remates. Cualquier enlace nuevo
 * dentro de una ficha que lleve a registrarse o a pagar queda cubierto sin que
 * nadie tenga que acordarse de esto.
 *
 * Solo cuenta dentro del diálogo: los enlaces de la barra superior son la vía por
 * la que alguien entra a /login por su cuenta, y a ese no hay que devolverlo a
 * ninguna parte.
 */
document.addEventListener('click', (event) => {
  if (!fichaEnPantalla || !(event.target instanceof Element)) return;
  const enlace = event.target.closest('#modal a[href]');
  if (!enlace) return;
  let destino;
  try { destino = new URL(enlace.getAttribute('href'), location.origin); } catch { return; }
  if (destino.origin !== location.origin) return;
  if (destino.pathname !== '/login' && destino.pathname !== '/planes') return;
  window.__fichaPendiente?.guardar(fichaEnPantalla.kind, fichaEnPantalla.id, fichaEnPantalla.titulo);
});

/**
 * La ficha que quedó a medias al irse a registrarse, a entrar o a activar plan.
 *
 * La nota se consume SIEMPRE, se reabra o no: es un billete de un solo viaje. Si
 * el usuario volvió sin sesión —se arrepintió del registro— la nota ya no
 * significa nada, y dejarla ahí haría que la ficha le saltara en la cara la
 * próxima vez que entrara por cualquier otro camino.
 */
function tomarFichaPendiente() {
  const pendiente = window.__fichaPendiente?.leer();
  if (!pendiente) return null;
  window.__fichaPendiente.olvidar();
  return auth.token ? pendiente : null;
}

/**
 * Abre lo que la página traía: la ficha de un enlace directo (`/?kind=banco&id=…`, el que
 * reparte el asistente), la que estaba puesta al recargar, o la que quedó a medias.
 *
 * `kind` e `id` no describen una búsqueda, así que el listado de debajo es el que digan los
 * demás parámetros. La ficha sigue en la dirección mientras esté abierta: recargar la
 * vuelve a poner, y el servidor no gasta otra del cupo.
 */
function abrirLoDeEntrada(capa) {
  const pendiente = tomarFichaPendiente();
  // Mientras contestaba la sesión, la persona pudo volver atrás o tocar una tarjeta.
  if (historial.capaActual() !== capa) return;
  // El recorrido guiado va encima de la página: una ficha lo taparía a media frase.
  if (window.__radarTour?.activo) { if (capa) historial.volver(); return; }
  // La ficha a medias manda sobre el enlace: es de hace minutos y de esta persona.
  const nueva = pendiente ? historial.abrir(pendiente) : null;
  if (nueva) { void abrirFicha(nueva); return; }
  if (!capa) return;
  // La bienvenida y las simulaciones no se vuelven a poner solas al recargar.
  if (capa.ventana) historial.volver();
  else mostrarCapa(capa);
}
document.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return;
  const aiButton = event.target.closest('.ai-btn[data-ai-kind]');
  if (aiButton) {
    window.__analyzeAI(aiButton, aiButton.dataset.aiKind, aiButton.dataset.aiId);
    return;
  }
  const recommendation = event.target.closest('.rec-card[data-rec-kind]');
  if (recommendation) {
    window.__openRec(recommendation.dataset.recKind, recommendation.dataset.recId);
    return;
  }
  const retry = event.target.closest('.retry-market');
  if (retry) {
    const disc = retry.dataset.marketDisc === '' ? null : Number(retry.dataset.marketDisc);
    window.__retryMarket(retry.dataset.marketKind, retry.dataset.marketId, disc);
    return;
  }
  const reporteButton = event.target.closest('button[data-reporte-id]');
  if (reporteButton) {
    descargarReporte(reporteButton);
    return;
  }
  const saveSimulationButton = event.target.closest('[data-save-simulation]');
  if (saveSimulationButton) {
    const calc = saveSimulationButton.closest('.calc');
    if (calc) saveSimulation(calc);
    return;
  }
  const publication = event.target.closest('.pub-toggle');
  if (publication) {
    const content = publication.nextElementSibling;
    const open = content?.classList.toggle('open') || false;
    publication.setAttribute('aria-expanded', String(open));
    publication.textContent = open ? 'Ocultar copia exacta' : 'Ver copia exacta de la publicación';
    return;
  }
  const galleryButton = event.target.closest('[data-gallery-move]');
  if (galleryButton) window.gMove(Number(galleryButton.dataset.galleryMove));
});
document.addEventListener('input', (event) => {
  if (event.target instanceof Element && event.target.matches('.calc-input')) {
    window.__recalcGastos(event.target);
  } else if (event.target instanceof Element && event.target.matches('.rent-input')) {
    if (event.target.matches('[data-rent]')) {
      event.target.dataset.rentSource = 'custom';
      const origin = event.target.closest('.calc')?.querySelector('[data-rent-origin]');
      if (origin) origin.textContent = 'Valor de arrendamiento ajustado por ti';
    }
    window.__recalcRent(event.target);
  }
});
/** Una imagen que no se puede enseñar deja paso al recuadro sin foto de su sitio. */
function sinImagen(image) {
  if (image.matches('[data-foto-de]')) {
    image.outerHTML = RadarTarjetas.sinFoto({ area_m2: image.dataset.area }, image.dataset.fotoDe);
  } else if (image.matches('[data-foto-semana]')) {
    image.remove();
  } else if (image.matches('[data-rec-image]')) {
    window.__recFallback(image);
  } else if (esHuecoDeFoto(image) && image.closest('#modal-content .gallery')) {
    quitarDeLaGaleria(image.src);
  }
}
document.addEventListener('error', (event) => {
  if (event.target instanceof HTMLImageElement) sinImagen(event.target);
}, true);
document.addEventListener('load', (event) => {
  if (event.target instanceof HTMLImageElement && esHuecoDeFoto(event.target)) sinImagen(event.target);
}, true);
document.addEventListener('keydown', (e) => {
  if (!ventanaAbierta()) return;
  // Lo que se teclea en el asistente es para el asistente: Escape cerraba también la ficha.
  if (e.target instanceof Element && e.target.closest('#asistente-panel')) return;
  if (e.key === 'Escape') closeModal();
  // Las flechas sirven a la galería de una ficha o al avance del tutorial, según
  // qué haya abierto. Nunca a los dos: el tutorial vacía `gImgs` al abrirse.
  const enTutorial = !!document.querySelector('.onboarding');
  // Las flechas NO son de la galería cuando el foco está en un campo: ahí mueven
  // el cursor dentro de lo que se está escribiendo. Sin esta salida, corregir una
  // cifra en la calculadora de gastos cambiaba la foto a cada pulsación —que es el
  // «al mover el valor numérico se disparan las fotos» que reportó la auditoría—.
  const enCampo = e.target instanceof Element
    && (e.target.matches('input, textarea, select') || e.target.isContentEditable);
  const flechasParaGaleria = !enCampo;
  if (e.key === 'ArrowLeft' && flechasParaGaleria) { if (enTutorial) avanzarOnboarding(-1); else if (gImgs.length > 1) window.gMove(-1); }
  if (e.key === 'ArrowRight' && flechasParaGaleria) { if (enTutorial) avanzarOnboarding(1); else if (gImgs.length > 1) window.gMove(1); }
  if (e.key === 'Tab') moverseConTab(e);
});

// El tutorial se abre solo la primera vez de un VISITANTE. Va antes de cargar
// resultados porque no depende de ellos, y el fondo bloqueado evita que el usuario
// empiece a tocar filtros con el diálogo abierto. En modo privado `localStorage`
// puede lanzar: si no se puede recordar la visita, es mejor no mostrarlo que
// mostrarlo siempre.
//
// Con sesión NO se abre por su cuenta, y esto es lo que evita que dos cosas se
// peleen por la pantalla: quien acaba de registrarse recibe la bienvenida, y el
// recorrido lo lanza ella cuando el usuario lo pide. Sin esta condición se abrían
// las dos a la vez —el recorrido encima de la bienvenida— porque una la decide el
// navegador y la otra la cuenta.
/**
 * El recorrido de 5 pasos, en pausa.
 *
 * Decisión del cliente (3 de agosto de 2026): no se abre solo hasta tener
 * feedback de usuarios reales. La duda que la motiva es razonable — cinco pasos
 * encima de la pantalla, antes de que nadie haya visto un solo inmueble, es una
 * apuesta a que la gente no entiende el producto sin que se lo expliquen; y esa
 * apuesta se comprueba mirando, no adivinando.
 *
 * Se apaga el arranque automático, y el botón «Ver tutorial» se retiró de la barra
 * en la misma tanda, así que hoy el recorrido no tiene entrada: sigue en el código,
 * intacto y con los nombres de sección al día, esperando la decisión. Reactivarlo
 * son dos cosas, no una: poner esta constante en `true` Y devolver el botón.
 */
const ONBOARDING_AUTOMATICO = false;

try {
  if (ONBOARDING_AUTOMATICO
    && !localStorage.getItem(ONBOARDING_KEY) && !localStorage.getItem('radar_token')) {
    marcarOnboardingVisto();
    // El recorrido guiado necesita que la página ya tenga contenido que iluminar,
    // así que espera a que las pestañas estén pintadas. Si `tour.js` no cargó por
    // lo que sea, se abre el tutorial en diálogo: nadie se queda sin bienvenida.
    setTimeout(() => {
      if (window.__radarTour) window.__radarTour.abrir();
      else abrirOnboarding();
    }, 900);
  }
} catch { /* sin almacenamiento no se insiste */ }

/* ───── EL BUSCADOR DE ARRIBA ─────
 *
 * Va envuelto porque estos archivos son scripts clásicos que comparten un mismo
 * ámbito global con `tour.js` y `asistente.js`: cualquier nombre suelto aquí es un
 * nombre que otro archivo ya no puede usar.
 *
 * La regla que lo gobierna: el buscador NO es un segundo cliente de la API. No
 * conoce `/api/portal`, no arma consultas y no sabe nada del muro de pago. Lo
 * único que hace es escribir en el panel de filtros —la única fuente— y pedir que
 * se cargue. Todo lo demás (identificación, plan, redacción de las fichas
 * bloqueadas) sigue pasando exactamente por donde pasaba.
 */
(function buscadorPrincipal() {
  const form = $('buscador-form');
  if (!form) return;
  const FUENTES = ['todas', 'portal', 'bancos', 'remates'];
  const selCiudad = $('b-city');
  const selTipo = $('b-type');
  const campoPrecio = $('b-price');
  const etiquetaPrecio = $('b-price-label');
  // Un desplegable, no tres píldoras.
  //
  // Las píldoras eran el SEGUNDO control para elegir fuente en la misma pantalla
  // —el otro es la barra de pestañas, ochenta píxeles más arriba, con los mismos
  // tres nombres—, que es lo que el punto 6 del informe pide reducir a uno.
  // Además ocupaban una fila entera del buscador para una pregunta que la mayoría
  // no necesita contestar: quien busca «apartamento en Bogotá hasta 300 millones»
  // no está pensando en si el vendedor es una inmobiliaria, un banco o un juzgado.
  //
  // Por eso el defecto es «Todas las fuentes». Y por eso es un campo más, con la
  // misma altura y la misma flecha que ciudad, tipo y precio: elegir fuente pasa
  // de ser una decisión previa a ser un filtro como los demás.
  const selFuente = $('b-fuente');
  const fuenteElegida = () => selFuente.value || 'todas';

  function ajustarEtiquetaPrecio() {
    // En un remate no hay precio de venta: hay una POSTURA con la que arranca la
    // subasta. Llamarla «precio» sería prometer otra cosa, y es el número por el
    // que el servidor filtra (`bidMax`), no el mismo campo.
    etiquetaPrecio.textContent = fuenteElegida() === 'remates' ? 'Postura máxima (millones)' : 'Precio máximo (millones)';
  }

  /**
   * Vuelca el buscador en el panel de filtros.
   *
   * Esta es la única dirección en la que el buscador escribe, y escribe en los
   * MISMOS controles que ya existían: así la petición la sigue armando `load()`
   * con `readFilters()`, y no hay una segunda forma de decir «filtrado por Bogotá»
   * que pueda contradecir a la primera.
   *
   * `extras` son los filtros que el buscador no ofrece en su caja pero el panel sí
   * —precio mínimo y valoración del Índice CRECE—. Los usa `aplicar()`, que recibe
   * búsquedas de fuera; lo que no venga no se toca.
   */
  function volcarEnPanel(fuente, extras = {}) {
    const enRemates = fuente === 'remates';
    const puestos = new Map([
      ['f-city', selCiudad.value],
      ['f-type', selTipo.value],
      [enRemates ? 'f-bidMax' : 'f-priceMax', campoPrecio.value],
    ]);
    if (extras.precioMin != null) puestos.set(enRemates ? 'f-bidMin' : 'f-priceMin', extras.precioMin);
    // La valoración no existe en remates: ahí el veredicto del Índice CRECE no se
    // calcula, y el desplegable ni se pinta. Se ignora en vez de fallar.
    // `!= null` y no a secas: la cadena vacía es una orden —quita la valoración—,
    // no la ausencia de orden. Ver el mismo criterio en `aplicar()`.
    const valoracion = $('f-opp');
    if (extras.tier != null && valoracion && loOfrece(valoracion, extras.tier)) puestos.set('f-opp', extras.tier);
    ponerFiltros(puestos);
    state.pageSize = PAGE_SIZE_BUSCADOR;
  }

  /** Trae a la caja lo que el panel tiene puesto ahora mismo, y las listas que le falten. */
  function sincronizar() {
    if (FUENTES.includes(state.tab)) {
      selFuente.value = state.tab;
      const { ciudad, tipo, precioMaxMillones } = filtrosAplicados(state.tab);
      restaurarValorDeFiltro('b-city', ciudad);
      restaurarValorDeFiltro('b-type', tipo);
      campoPrecio.value = precioMaxMillones;
    }
    ajustarEtiquetaPrecio();
    traerListas(form, fuenteElegida());
  }

  /**
   * Ejecuta la búsqueda. ÚNICO camino: lo usan igual el botón y `aplicar()`.
   *
   * Que haya una sola forma de buscar no es limpieza, es lo que impide que el día
   * de mañana la búsqueda del chat y la del botón se comporten distinto sin que
   * nadie lo note hasta que un usuario lo cuenta.
   */
  async function ejecutar(fuente, extras) {
    let enPantalla;
    if (state.tab === fuente) {
      // Ya estamos en la sección. Se escribe sobre el panel que ya está pintado en
      // vez de reconstruirlo, y así sobreviven los filtros de abajo que el buscador
      // no ofrece —estrato, habitaciones, banco—: buscar otra vez no es motivo para
      // borrar lo que la persona afinó a mano.
      volcarEnPanel(fuente, extras);
      enPantalla = await load(1);
    } else {
      enPantalla = await activarPestana(fuente, () => volcarEnPanel(fuente, extras));
    }
    if (state.tab === fuente) alPrincipio();
    return enPantalla;
  }

  form.addEventListener('submit', (evento) => {
    // Sin esto el formulario navegaría y la página se recargaría entera. Es además
    // lo que hace que la tecla Enter dentro de cualquier campo busque.
    evento.preventDefault();
    void ejecutar(fuenteElegida(), {});
  });
  // Cambiar de fuente reconfigura el formulario, no busca: son otras ciudades y
  // otro campo de precio, pero la persona todavía no ha dicho que quiera irse.
  // En celular el buscador es un renglón hasta que se toca: así lo primero que se ve es un inmueble.
  $('buscador-abrir').addEventListener('click', () => {
    form.classList.add('es-abierto');
    selFuente.focus();
  });

  selFuente.addEventListener('change', () => {
    ajustarEtiquetaPrecio();
    traerListas(form, fuenteElegida());
  });

  /** Lo que el asistente llama «banco» o «remate» son aquí pestañas en plural. */
  function fuenteDesde(valor) {
    const dicho = String(valor || '').trim().toLowerCase();
    const equivalencias = { portal: 'portal', banco: 'bancos', bancos: 'bancos', remate: 'remates', remates: 'remates' };
    return equivalencias[dicho] || null;
  }

  /**
   * Millones, que es la unidad de los campos de precio de toda la interfaz.
   *
   * Se acepta la cifra en pesos porque es como habla el servidor —`ParametrosBusqueda`
   * del asistente lleva COP— y como la escribiría cualquiera que copie un precio de
   * una ficha. Nadie busca un inmueble de 300 pesos ni uno de 300 billones, así que
   * el corte en un millón separa las dos unidades sin ambigüedad posible.
   */
  function aMillones(valor) {
    const numero = Number(valor);
    if (!Number.isFinite(numero) || numero <= 0) return null;
    return numero >= 1e6 ? Math.round(numero / 1e6) : Math.round(numero);
  }

  /** Como lo guarda la base: minúsculas y sin tildes. El modelo escribe «Bogotá». */
  const normalizarCiudad = (valor) => String(valor)
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

  /** Lo que quedó puesto de verdad, leído del panel, no de lo que se pidió. */
  function filtrosAplicados(fuente) {
    const valor = (id) => $(id)?.value || '';
    return {
      ciudad: valor('f-city'),
      tipo: valor('f-type'),
      precioMinMillones: valor(fuente === 'remates' ? 'f-bidMin' : 'f-priceMin'),
      precioMaxMillones: valor(fuente === 'remates' ? 'f-bidMax' : 'f-priceMax'),
      tier: valor('f-opp'),
    };
  }

  /**
   * Aplica una búsqueda desde código. Es el enganche del asistente del chat.
   *
   * Hace lo mismo que pulsar «Buscar» y por el mismo camino: lleva a la sección
   * donde se ven propiedades, deja los filtros PUESTOS Y A LA VISTA en los
   * controles, y devuelve qué salió. Que se vean es la mitad del asunto: si el
   * listado cambiara sin que los controles lo cuenten, la persona vería otra
   * pantalla sin saber por qué ni cómo deshacerlo.
   *
   * Lo que no venga en la petición no se toca: una llamada parcial no borra en
   * silencio lo que el usuario ya tenía puesto. Y no espera a ninguna lista: con la
   * base lenta salía después, y pisaba lo que se hubiera buscado entretanto.
   */
  async function aplicar(peticion = {}) {
    const fuente = fuenteDesde(peticion.fuente) || (FUENTES.includes(state.tab) ? state.tab : fuenteElegida());
    if (peticion.ciudad != null) restaurarValorDeFiltro('b-city', normalizarCiudad(peticion.ciudad));
    if (peticion.tipo != null) restaurarValorDeFiltro('b-type', String(peticion.tipo));
    // Vacío EXPLÍCITO significa quitar el filtro, no «no lo toques». La diferencia
    // importa porque el asistente manda siempre todos los campos: si al pedir
    // «remates en Medellín» sobreviviera el tope de precio de la búsqueda
    // anterior, la pantalla mostraría un filtro que nadie pidió y el número que
    // el chat acaba de decir —«hay 84»— no cuadraría con lo que hay debajo.
    // «No viene» sigue siendo no tocar: eso es `null`/`undefined`, no cadena vacía.
    if (peticion.precioMax != null) {
      const tope = aMillones(peticion.precioMax);
      campoPrecio.value = tope ? String(tope) : '';
    }

    const extras = {};
    if (peticion.precioMin != null) {
      const piso = aMillones(peticion.precioMin);
      extras.precioMin = piso ? String(piso) : '';
    }
    if (peticion.tier != null) extras.tier = String(peticion.tier);

    const enPantalla = await ejecutar(fuente, extras);
    return {
      // Quien pregunte tiene que poder distinguir «no hay resultados» de «no se pudo
      // buscar». Y si entretanto se pasó a otra sección, el total que hay es de esa.
      ok: enPantalla === true,
      fuente,
      total: state.total,
      mostrados: state.mostrados,
      filtros: filtrosAplicados(fuente),
    };
  }

  /**
   * Contrato público, con nombre propio y sin guiones bajos a propósito: esto lo
   * llama código de fuera (el asistente), no es plomería interna como
   * `window.__radarTour`. `sincronizar` viaja al lado porque `load()` la necesita.
   */
  window.RadarBuscador = { aplicar, sincronizar };
})();

// init — las propiedades cargan en PARALELO con las stats (no esperan a stats).
// Tolerante a fallos: si stats o filtros fallan, igual cargan las propiedades.
aplicarVistaDePestana();
// Qué pidió la dirección con la que se abrió la página. Se lee ANTES que nada
// porque la primera búsqueda ya la reescribe.
const estadoInicialDeLaUrl = window.__radarUrlEstado.leer(location.search);
// El paso de la ficha se apunta ahora, con el listado debajo, y la ficha se pide
// DESPUÉS de `initAuth`: hasta que no vuelve /api/favorites no se sabe si el token
// sigue siendo válido, y abrirla con una sesión caducada la mostraría bloqueada
// justo a quien acaba de entrar.
const capaDeEntrada = historial.arrancar(estadoInicialDeLaUrl.ficha);
/**
 * En modo demo no hay sesión que iniciar: el servidor trata a cualquiera como
 * suscriptor. Se pregunta ANTES de `initAuth` porque es `renderAuthBar` quien
 * decide si pinta «Ingresar», y pintarlo para quitarlo medio segundo después
 * se ve como un parpadeo en mitad de una presentación.
 *
 * Si `/api/config` no responde, se sigue por el camino normal: un fallo de red
 * no debe convertir la aplicación de verdad en una demo.
 */
async function detectarModoDemo() {
  try {
    // Con plazo: de esto cuelga el arranque, la cuenta y la ficha del enlace.
    const r = await fetch('/api/config', { signal: AbortSignal.timeout(10_000) });
    if (!r.ok) return;
    window.__radarModoDemo = (await r.json()).modoDemo === true;
  } catch { /* sin config, camino normal */ }
}

detectarModoDemo().then(() => initAuth()).catch(() => { /* sin red se sigue como anónimo */ })
  .then(() => abrirLoDeEntrada(capaDeEntrada));
// Sin `await` y sin bloquear nada: la calculadora solo aparece al abrir una
// ficha, muchísimo después de que esto resuelva, y mientras tanto ya tiene los
// valores de arranque.
void cargarParametrosGastos();
void cargarConfig();
loadStats().catch(() => renderStatsUnavailable());
if (estadoInicialDeLaUrl.explicito) {
  // La dirección trae una búsqueda: se reconstruye tal cual, y el Radar guardado
  // no propone nada esta vez. Ver `restaurarDesdeUrl`.
  void restaurarDesdeUrl();
} else {
  buildFilters();
  renderRadarSetup();
  load(1);
}

/**
 * Los importes de la calculadora se ven como importes.
 *
 * «343000» y «$3.000.000» en dos campos contiguos delatan que uno lo escribió el
 * sitio y el otro una persona, y obligan a contar ceros para compararlos. Se
 * formatea al salir del campo y no mientras se teclea: reformatear en cada tecla
 * mueve el cursor de sitio y hace imposible corregir un dígito del medio.
 */
document.addEventListener('blur', (event) => {
  const el = event.target;
  if (!(el instanceof Element) || !el.matches('.rent-input, .calc-input')) return;
  const n = Number(String(el.value || '').replace(/[^0-9]/g, '')) || 0;
  el.value = n > 0 ? importeEditable(n) : (el.matches('[data-admin]') ? importeEditable(0) : '');
}, true);
