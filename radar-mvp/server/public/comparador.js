'use strict';

const token = localStorage.getItem('radar_token');
let properties = [];
const selected = new Set();

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[character]));
}
const SIN_DATO = 'Sin dato';

// Los mismos trazos que usa el listado para banco, portal y remate.
const TRAZOS = {
  banco: '<path d="M3 21h18"/><path d="M6 18v-7"/><path d="M10 18v-7"/><path d="M14 18v-7"/><path d="M18 18v-7"/><path d="m12 3 8 5H4l8-5Z"/>',
  portal: '<path d="M3 9.5 12 3l9 6.5"/><path d="M5 10.5V20a1 1 0 0 0 1 1h3.5v-5.5h5V21H18a1 1 0 0 0 1-1v-9.5"/>',
  remate: '<path d="M12 3v18"/><path d="M7 21h10"/><path d="M3.5 7h3c2 0 4-1 5.5-1.8C13.5 6 15.5 7 17.5 7h3"/><path d="m5 8-3 6.5c1.8 1.3 4.2 1.3 6 0L5 8Z"/><path d="m19 8-3 6.5c1.8 1.3 4.2 1.3 6 0L19 8Z"/>',
};
const dibujo = (kind) => `<span class="compare-thumb compare-thumb-dibujo" aria-hidden="true"><svg viewBox="0 0 24 24">${
  TRAZOS[kind] || TRAZOS.portal}</svg></span>`;

/**
 * La dirección de la foto si es de fiar, o `null`.
 *
 * Duplica el saneado de `app.js` a propósito: esta página no carga la aplicación. Lo
 * que no se puede es saltárselo, porque una `image_url` viene de fuera y un
 * `javascript:` acabaría dentro de un atributo `src`.
 */
function fotoDe(property) {
  // BBVA y Aval no publican fotos: su imagen es la hoja del inmueble, con la dirección
  // impresa. Lo que se enseña es la foto que el servidor recorta de ella.
  const direccion = property._foto_banco ?? (['bbva', 'aval'].includes(property.source) ? null : property.image_url);
  if (!direccion) return null;
  try {
    const parsed = new URL(String(direccion), location.origin);
    return ['http:', 'https:'].includes(parsed.protocol) ? parsed.href : null;
  } catch {
    return null;
  }
}

/**
 * La miniatura de la columna, o un dibujo si no hay foto.
 *
 * Las imágenes genéricas de `/img/ph` no sirven aquí: todas llevan un cartel de
 * «REMATE DE…», que en un aviso o en un inmueble de banco sería falso.
 */
function miniatura(property) {
  const foto = fotoDe(property);
  if (!foto) return dibujo(property._kind);
  return `<img class="compare-thumb" src="${esc(foto)}" data-dibujo="${esc(property._kind)}" alt="" loading="lazy" width="60" height="60">`;
}

/** Un número con su formato. El portal rellena con cero lo que no sabe. */
function siHay(valor, formato) {
  const numero = Number(valor);
  return numero > 0 ? formato(numero) : SIN_DATO;
}
const money = (valor) => siHay(valor, (n) => `$${n.toLocaleString('es-CO')}`);

/** Tipos sin alcobas: los mismos que la ficha (`MODULOS_POR_TIPO` en `app.js`), y los vehículos. */
const SIN_ALCOBAS = ['lot', 'parking', 'rights', 'commercial', 'office', 'warehouse', 'vehicle'];
const tipoDe = (property) => property.type || property.property_type;

/**
 * El precio medio de la zona para un inmueble de este tamaño, o `null`.
 *
 * No se guarda en ninguna columna: sale del precio y de la diferencia que calculó el
 * motor. Va redondeado a cien mil porque es una media, no una tasación.
 */
function referenciaDeMercado(property) {
  const descuento = property.discount_pct;
  if (descuento == null || descuento >= 100) return null;
  return Math.round(Number(property.price) / (1 - descuento / 100) / 100_000) * 100_000;
}

function valueOf(property, field) {
  const features = property.features || {};
  const esRemate = property._kind === 'remate';
  const values = {
    source: esRemate ? 'Remate judicial' : RadarNombres.fuente(property.source) || SIN_DATO,
    price: money(esRemate ? property.minimum_bid : property.price),
    market: money(esRemate ? property.appraisal_value : referenciaDeMercado(property)),
    difference: property.discount_pct != null ? RadarNombres.diferencia(-property.discount_pct) : SIN_DATO,
    area: siHay(property.area_m2, (n) => `${n.toLocaleString('es-CO')} m²`),
    rooms: SIN_ALCOBAS.includes(tipoDe(property)) ? 'No aplica' : siHay(features.bedrooms ?? property.bedrooms, String),
    city: RadarNombres.ciudad(property.city) || SIN_DATO,
    address: property.address || (property._bloqueada ? 'Disponible en Radar Pro' : SIN_DATO),
  };
  return values[field];
}

function renderPicker() {
  const root = document.getElementById('compare-picker');
  if (!properties.length) {
    root.innerHTML = '<div class="empty-state">Guarda al menos dos inmuebles para compararlos.</div>';
    return;
  }
  root.innerHTML = properties.map((property) => {
    const price = property._kind === 'remate' ? property.minimum_bid : property.price;
    return `<label class="compare-option ${selected.has(property.id) ? 'selected' : ''}">
      <input type="checkbox" value="${esc(property.id)}" ${selected.has(property.id) ? 'checked' : ''}>
      <span><strong>${esc(RadarNombres.tipo(tipoDe(property)))} · ${esc(RadarNombres.ciudad(property.city) || 'Sin ciudad')}</strong>
      <small>${esc(money(price))} · ${esc(valueOf(property, 'source'))}</small></span>
    </label>`;
  }).join('');
}

function renderComparison() {
  const root = document.getElementById('comparison');
  const chosen = properties.filter((property) => selected.has(property.id));
  if (chosen.length < 2) {
    root.hidden = true;
    return;
  }
  const fields = [
    ['Fuente', 'source'], ['Precio o postura', 'price'], ['Referencia de mercado / avalúo', 'market'],
    ['Diferencia', 'difference'], ['Área', 'area'], ['Habitaciones', 'rooms'], ['Ciudad', 'city'], ['Ubicación', 'address'],
  ];
  // La miniatura en la cabecera de cada columna. Sin ella, comparar tres fichas es
  // leer tres columnas de texto y tener que recordar cuál era cuál: la foto es lo
  // que permite reconocer «el del patio» de un vistazo.
  root.innerHTML = `<table class="compare-table"><thead><tr><th>Criterio</th>${chosen.map((property) =>
    `<th>${miniatura(property)}${esc(RadarNombres.tipo(tipoDe(property)))}<small>${esc(RadarNombres.ciudad(property.city))}</small></th>`).join('')}</tr></thead>
    <tbody>${fields.map(([label, field]) => `<tr><th>${label}</th>${chosen.map((property) =>
      `<td>${esc(valueOf(property, field))}</td>`).join('')}</tr>`).join('')}</tbody></table>
    <p class="compare-disclaimer">Comparación orientativa. Verifica documentos, estado jurídico, costos y disponibilidad antes de tomar una decisión.</p>`;
  root.hidden = false;
}

document.getElementById('compare-picker').addEventListener('change', (event) => {
  if (!(event.target instanceof HTMLInputElement)) return;
  const message = document.getElementById('compare-message');
  if (event.target.checked && selected.size >= 3) {
    event.target.checked = false;
    message.className = 'message error';
    message.textContent = 'Puedes comparar máximo tres oportunidades a la vez.';
    return;
  }
  if (event.target.checked) selected.add(event.target.value);
  else selected.delete(event.target.value);
  message.className = 'message';
  message.textContent = selected.size < 2 ? 'Selecciona una oportunidad más para abrir la comparación.' : '';
  // Solo la clase: rehacer la lista le quitaría el foco a quien la recorre con teclado.
  event.target.closest('.compare-option').classList.toggle('selected', event.target.checked);
  renderComparison();
});

// Un portal borra sus fotos cuando retira el aviso. El fallo de una imagen no sube por
// la página, así que se escucha en la bajada (`true`).
function ponerDibujo(event) {
  const foto = event.target;
  if (foto.matches?.('img.compare-thumb')) foto.outerHTML = dibujo(foto.dataset.dibujo);
}
document.getElementById('comparison').addEventListener('error', ponerDibujo, true);
// Una hoja de banco sin foto contesta con una imagen de un punto.
document.getElementById('comparison').addEventListener('load', (event) => {
  if (event.target.naturalWidth === 1) ponerDibujo(event);
}, true);

async function init() {
  if (!token) {
    location.href = '/login';
    return;
  }
  const response = await RadarSesion.fetch('/api/favorites?full=1', { headers: { Authorization: `Bearer ${token}` } });
  if (response.status === 401) {
    location.href = '/login';
    return;
  }
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  properties = data.properties || [];
  properties.slice(0, Math.min(2, properties.length)).forEach((property) => selected.add(property.id));
  renderPicker();
  renderComparison();
}

init().catch(() => {
  document.getElementById('compare-message').className = 'message error';
  document.getElementById('compare-message').textContent = 'No se pudieron cargar tus guardados.';
});

