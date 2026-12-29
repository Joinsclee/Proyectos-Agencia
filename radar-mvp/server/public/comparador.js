'use strict';

/**
 * El comparador: hasta tres guardados en la misma regla y, debajo, dato por dato.
 *
 * No inventa: lo que una fuente no entrega dice «Sin dato», y lo que ese inmueble no puede tener, «No aplica».
 */
const token = localStorage.getItem('radar_token');
const MAXIMO = 3;
const SIN_DATO = 'Sin dato';
const NO_APLICA = 'No aplica';
const $ = (id) => document.getElementById(id);

let guardados = [];
let elegidos = [];

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[character]));
}

const claveDe = (p) => `${p._kind}:${p.id}`;
const esRemate = (p) => p._kind === 'remate';
/** Un número que se sabe. El portal rellena con cero lo que no sabe. */
const positivo = (valor) => (Number(valor) > 0 ? Number(valor) : null);
const siHay = (valor, formato) => (positivo(valor) ? formato(Number(valor)) : SIN_DATO);
const modulosDe = (p) => RadarTarjetas.modulosDe(p.type ?? p.property_type);
const porM2 = (p) => positivo(p.price_per_m2) ?? (positivo(p.area_m2) && positivo(p.price) ? p.price / p.area_m2 : null);
const descuento = (p) => (esRemate(p) || p.discount_pct == null ? null : Number(p.discount_pct));

/**
 * La dirección de la foto si es de fiar, o nada.
 *
 * BBVA y Aval no publican fotos: su imagen es la hoja del inmueble, con la dirección impresa. Lo que se enseña
 * es la foto que el servidor recorta de ella. Y las ilustraciones de los avisos sin foto llevan un cartel de
 * «REMATE DE…» que en un aviso cualquiera sería falso.
 */
function fotoDe(p) {
  const direccion = p._foto_banco ?? (['bbva', 'aval'].includes(p.source) ? null : p.image_url);
  if (!direccion || String(direccion).includes('placeholders/ai/')) return '';
  try {
    const leida = new URL(String(direccion), location.origin);
    return ['http:', 'https:'].includes(leida.protocol) ? leida.href : '';
  } catch {
    return '';
  }
}

function audiencia(p) {
  const fecha = /^\d{4}-\d{2}-\d{2}/.exec(p.auction_date ?? '')?.[0];
  return fecha ? new Date(`${fecha}T12:00:00`).toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' }) : 'Por confirmar';
}

/** Un dato que solo tienen los avisos y los bancos: de un remate no hay con qué compararlo. */
const soloEnVenta = (dice) => (p) => (esRemate(p) ? NO_APLICA : dice(p));
const enM2 = (n) => `${n.toLocaleString('es-CO', { maximumFractionDigits: 1 })} m²`;

/**
 * Las filas de la tabla: qué se lee y, si una puede ser mejor que otra, con qué número y cómo se llama.
 *
 * La postura de un remate no compite con los precios: es donde empieza la puja, no lo que cuesta.
 */
const FILAS = [
  ['Precio', (p) => (esRemate(p) ? `${siHay(p.minimum_bid, RadarRegla.millones)}<small>Postura mínima</small>` : siHay(p.price, RadarRegla.millones)),
    { numero: (p) => (esRemate(p) ? null : positivo(p.price)), mejor: Math.min, premio: 'El más bajo' }],
  ['Avalúo', (p) => (esRemate(p) ? siHay(p.appraisal_value, RadarRegla.millones) : NO_APLICA), { soloSi: esRemate }],
  ['Audiencia', (p) => (esRemate(p) ? audiencia(p) : NO_APLICA), { soloSi: esRemate }],
  ['Frente a su sector', soloEnVenta((p) => RadarRegla.diferenciaHTML(p.discount_pct) || SIN_DATO)],
  ['Valoración', soloEnVenta((p) => `<span class="valor">${RadarRegla.valoracionHTML(p)}</span>`)],
  ['Precio por m²', soloEnVenta((p) => siHay(porM2(p), RadarRegla.pesos)),
    { numero: (p) => (esRemate(p) ? null : porM2(p)), mejor: Math.min, premio: 'El más bajo' }],
  ['Área', (p) => siHay(p.area_m2, enM2), { numero: (p) => positivo(p.area_m2), mejor: Math.max, premio: 'La más grande' }],
  ['Habitaciones', (p) => (modulosDe(p).habitaciones ? siHay(p.features?.bedrooms ?? p.bedrooms, String) : NO_APLICA)],
  ['Baños', (p) => (modulosDe(p).banos ? siHay(p.features?.bathrooms ?? p.bathrooms, String) : NO_APLICA)],
  ['Estrato', (p) => siHay(p.features?.stratum, String)],
  ['Fuente', (p) => (esRemate(p) ? 'Remate judicial' : esc(RadarNombres.fuente(p.source)) || SIN_DATO)],
];

/** Cuál gana, o −1. Hacen falta dos que lo sepan, y que ninguno empate con el primero. */
function elMejor(lista, numero, mejor) {
  const valores = lista.map(numero);
  const sabidos = valores.filter((v) => v != null);
  if (sabidos.length < 2) return -1;
  const gana = mejor(...sabidos);
  return sabidos.filter((v) => v === gana).length === 1 ? valores.indexOf(gana) : -1;
}

function filaHTML(lista, [rotulo, dice, { numero, mejor, premio } = {}]) {
  const gana = numero ? elMejor(lista, numero, mejor) : -1;
  return `<tr><th scope="row">${rotulo}</th>${lista.map((p, i) => (
    `<td${i === gana ? ' class="gana"' : ''}>${dice(p)}${i === gana ? `<small>${premio}</small>` : ''}</td>`)).join('')}</tr>`;
}

const ANCHO_SIN_MEDIR = 1200;
/** Los que tienen con qué compararse, cada uno con el número de su columna. */
const enLaRegla = (lista) => lista.map((p, i) => ({ p, numero: i + 1, diferencia: descuento(p) })).filter(({ diferencia }) => diferencia != null);

/** Todos en la misma regla. En un celular no caben, y cada uno lleva la suya. */
function reglasHTML(lista) {
  const medidos = enLaRegla(lista);
  if (!medidos.length) return '';
  const una = ({ p, numero }) => `<li><p><span class="numero">${numero}</span><span>${esc(RadarTarjetas.titulo(p))}</span>${
    RadarRegla.diferenciaHTML(p.discount_pct)}</p>${RadarRegla.chica(p)}</li>`;
  return `<div class="comparar-regla"><div class="regla-grande es-clara solo-computador" id="regla-comun">${RadarRegla.comparada(medidos, ANCHO_SIN_MEDIR)}</div>
    <div class="solo-celular"><p class="comparar-medio"><span>Precio medio</span></p><ul>${medidos.map(una).join('')}</ul></div></div>`;
}

/** Se dibuja al ancho que hay, para que sus letras no encojan con la ventana. */
function dibujarRegla() {
  const caja = $('regla-comun');
  if (caja?.clientWidth) caja.innerHTML = RadarRegla.comparada(enLaRegla(elegidos), caja.clientWidth);
}

function cabezaHTML(lista) {
  const masBarato = elMejor(lista, descuento, Math.max);
  const loEs = masBarato >= 0 && RadarRegla.diferencia(lista[masBarato].discount_pct)?.clase === 'menos';
  return lista.map((p, i) => `<th scope="col"><div class="comparar-foto">${RadarTarjetas.foto(p, p._kind, fotoDe(p))}
    <span class="numero">${i + 1}</span>${loEs && i === masBarato ? '<span class="premio">El mayor descuento</span>' : ''}</div>
    <a href="/?kind=${esc(p._kind)}&id=${encodeURIComponent(p.id)}">${esc(RadarTarjetas.titulo(p))}</a></th>`).join('');
}

function pintarComparacion() {
  const caja = $('comparison');
  caja.hidden = elegidos.length < 2;
  if (caja.hidden) return;
  const filas = FILAS.filter(([, , { soloSi } = {}]) => !soloSi || elegidos.some(soloSi));
  caja.innerHTML = `${reglasHTML(elegidos)}
    <div class="comparar-tabla" role="region" aria-label="Dato por dato" tabindex="0"><table class="de-${elegidos.length}">
      <thead><tr><td></td>${cabezaHTML(elegidos)}</tr></thead>
      <tbody>${filas.map((fila) => filaHTML(elegidos, fila)).join('')}</tbody></table></div>
    <p class="nota">Antes de decidir, verifica los documentos, el estado jurídico, los costos y la disponibilidad de cada inmueble.</p>`;
  dibujarRegla();
}

/** Con más de tres guardados se elige cuáles. Con menos no hay nada que elegir. */
function pintarElegir() {
  const caja = $('compare-picker');
  caja.hidden = guardados.length <= MAXIMO;
  if (caja.hidden) return;
  const suyos = new Set(elegidos.map(claveDe));
  caja.innerHTML = `<legend>Elige cuáles comparar</legend>${guardados.map((p) => (
    `<label><input type="checkbox" value="${esc(claveDe(p))}"${suyos.has(claveDe(p)) ? ' checked' : ''}><span>${esc(RadarTarjetas.titulo(p))}
      <small>${siHay(esRemate(p) ? p.minimum_bid : p.price, RadarRegla.millones)}</small></span></label>`)).join('')}`;
}

function avisar(texto, tipo = '') {
  const aviso = $('compare-message');
  aviso.className = `mensaje ${tipo}`.trim();
  aviso.textContent = texto;
}

function faltanGuardados() {
  const [titulo, detalle] = guardados.length
    ? ['Te falta uno para comparar', 'Guarda otro inmueble con el corazón y aquí los verás juntos.']
    : ['Aún no has guardado inmuebles', 'Toca el corazón en cualquier oportunidad para compararla después.'];
  $('comparison').innerHTML = `<div class="aparte"><h2>${titulo}</h2><p>${detalle}</p><a class="boton" href="/?tab=portal">Ver Portales</a></div>`;
  $('comparison').hidden = false;
  $('bajada').hidden = true;
}

$('compare-picker').addEventListener('change', ({ target }) => {
  const cual = guardados.find((p) => claveDe(p) === target.value);
  if (!cual) return;
  if (target.checked && elegidos.length >= MAXIMO) {
    target.checked = false;
    avisar('Caben tres. Quita uno para poner otro.');
    return;
  }
  const quedan = target.checked ? [...elegidos, cual] : elegidos.filter((p) => p !== cual);
  // En el orden de la lista, para que el número de cada uno no dependa de cuál se marcó antes.
  elegidos = guardados.filter((p) => quedan.includes(p));
  avisar(elegidos.length < 2 ? 'Elige al menos dos para compararlos.' : '');
  pintarComparacion();
});

/** Una foto que ya no existe, o la hoja de un banco que no traía (contesta con una imagen de un punto). */
function quitarFoto({ target }) {
  if (target.matches?.('[data-foto-de]')) target.outerHTML = RadarTarjetas.sinFoto({ area_m2: target.dataset.area }, target.dataset.fotoDe);
}
// El fallo de una imagen no sube por la página: se escucha en la bajada (`true`).
$('comparison').addEventListener('error', quitarFoto, true);
$('comparison').addEventListener('load', (evento) => {
  if (evento.target.naturalWidth === 1) quitarFoto(evento);
}, true);
window.addEventListener('resize', dibujarRegla);

const irAEntrar = () => { location.href = '/login?next=/comparador#ingresar'; };

async function init() {
  if (!token) return irAEntrar();
  const response = await RadarSesion.fetch('/api/favorites?full=1', { headers: { Authorization: `Bearer ${token}` } });
  if (response.status === 401) return irAEntrar();
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  guardados = data.properties || [];
  elegidos = guardados.slice(0, MAXIMO);
  if (elegidos.length < 2) return faltanGuardados();
  pintarElegir();
  pintarComparacion();
}

init().catch(() => avisar('No se pudieron cargar tus guardados.', 'error'));
