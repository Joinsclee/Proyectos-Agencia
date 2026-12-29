'use strict';

/**
 * Cómo se ve un inmueble en una lista: con foto, en una fila contra el precio medio o, si es un
 * remate, por los días que faltan para la audiencia.
 *
 * Solo escribe HTML. Lo que depende de la página (la dirección de la ficha, la foto, el corazón) llega
 * en `opciones`. Guion clásico: cuelga de `globalThis` y necesita `nombres.js` y `regla.js` antes.
 *
 * `opciones`: `href`, `foto` (dirección o nada), `corazon` (HTML), `modulos` (qué datos tienen sentido en
 * este tipo), `limite` (oportunidades al mes del plan) y `hoy`.
 */
(function (global) {
  const { ciudad, lugar, clave, tipo, fuente } = global.RadarNombres;
  const { millones, millonesHTML, diferenciaHTML, valoracion, valoracionHTML, nivelDe, precioMedio, lineaDelMedio, chica } = global.RadarRegla;

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const numero = (n, decimales) => Number(n).toLocaleString('es-CO', { maximumFractionDigits: decimales });
  const cuantos = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
  const TOPE_AREA_CON_DECIMALES = 1000;
  const PLAZO_DIAS = 90;
  /** Por debajo, la subasta ya va en segunda o tercera licitación, y se destaca. */
  const POSTURA_HABITUAL_PCT = 69.5;
  const UN_DIA_MS = 86_400_000;

  /* ── Lo que se dice del inmueble ── */

  const area = (p) => (Number(p.area_m2) > 0 ? numero(p.area_m2, p.area_m2 < TOPE_AREA_CON_DECIMALES ? 1 : 0) : '');
  const donde = (p) => {
    const enCiudad = ciudad(p.city);
    const enZona = p.zone && clave(p.zone) !== clave(p.city) ? lugar(p.zone) : '';
    return [enZona, enCiudad].filter(Boolean).join(', ');
  };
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
    vehicle: { habitaciones: false, banos: false, parqueaderos: false, construccion: false, arriendo: false },
    commercial: { habitaciones: false, banos: true, parqueaderos: true, construccion: true, arriendo: true },
    office: { habitaciones: false, banos: true, parqueaderos: true, construccion: true, arriendo: true },
    warehouse: { habitaciones: false, banos: true, parqueaderos: true, construccion: true, arriendo: true },
  };
  const modulosDe = (tipo) => MODULOS_POR_TIPO[tipo] || MODULOS_TODOS;

  const TIPO_SIN_DATO = new Set(['', 'other', 'others', 'unknown']);
  const queEs = (p) => {
    if (!('property_type' in p)) return tipo(p.type);
    return TIPO_SIN_DATO.has(String(p.property_type ?? '').toLowerCase()) ? 'Tipo por confirmar' : tipo(p.property_type);
  };
  const titulo = (p) => [queEs(p), donde(p)].filter(Boolean).join(' en ');

  /** El portal manda −1 cuando no lo sabe, y un lote puede traer habitaciones que no tiene. */
  function medidas(p, modulos = {}, { corta = false } = {}) {
    const { bedrooms, bathrooms } = p.features ?? {};
    const habitaciones = modulos.habitaciones && Number(bedrooms) > 0 ? Number(bedrooms) : 0;
    const banos = modulos.banos && Number(bathrooms) > 0 ? Number(bathrooms) : 0;
    return [
      area(p) && `${area(p)} m²`,
      habitaciones && (corta ? `${habitaciones} hab` : cuantos(habitaciones, 'habitación', 'habitaciones')),
      banos && cuantos(banos, 'baño', 'baños'),
    ].filter(Boolean).map((medida) => medida.replace(' ', '\u00a0')).join(', '); // «72» no se separa de «m²»
  }

  function iguales(p) {
    const n = Number(p._iguales);
    return n >= 2 ? ` <span class="card-iguales" title="Hay ${n} avisos iguales a este, del mismo proyecto">×${n} iguales</span>` : '';
  }

  /** Qué le cuesta abrirla a una cuenta. Sin cuenta no se dice en cada tarjeta: lo dice la invitación. */
  function cupo(p, limite) {
    const { desbloqueada, requiere } = p._acceso ?? {};
    const texto = desbloqueada ? 'Ya la abriste'
      : requiere === 'cupo' && limite ? `Usa 1 de tus ${limite}`
        : requiere === 'suscripcion' ? 'Se abre con Radar Pro' : '';
    return texto && `<p class="card-cupo">${texto}</p>`;
  }

  /* ── Foto ── */

  function sinFoto(p, kind) {
    const m2 = area(p);
    return `<div class="sin-foto">${m2 ? `<b>${m2} <small>m²</small></b> ` : ''}`
      + `<span class="sin-foto-texto">${kind === 'banco' ? 'El banco no envió foto' : 'El aviso no trae foto'}</span></div>`;
  }
  /** Con lo que hace falta para poner la caja sin foto si la imagen no carga. */
  function foto(p, kind, direccion) {
    const imagen = direccion
      ? `<img src="${esc(direccion)}" alt="" width="640" height="480" loading="lazy" decoding="async" data-foto-de="${esc(kind)}" data-area="${esc(p.area_m2 ?? '')}">`
      : sinFoto(p, kind);
    return `<div class="card-img-wrap">${imagen}</div>`;
  }

  /* ── Remates ── */

  /** Días de calendario hasta una fecha `AAAA-MM-DD`. Nada si no hay fecha. */
  function diasHasta(fecha, hoy = new Date()) {
    const partes = /^(\d{4})-(\d{2})-(\d{2})/.exec(fecha ?? '');
    if (!partes) return null;
    const [, anio, mes, dia] = partes.map(Number);
    return Math.round((Date.UTC(anio, mes - 1, dia) - Date.UTC(hoy.getFullYear(), hoy.getMonth(), hoy.getDate())) / UN_DIA_MS);
  }
  const fechaCorta = (fecha) => new Date(`${fecha.slice(0, 10)}T12:00:00`).toLocaleDateString('es-CO', { day: 'numeric', month: 'long' });

  function cuandoEs(dias) {
    if (dias == null) return 'Fecha por confirmar';
    if (dias < 0) return 'Audiencia realizada';
    return dias === 0 ? 'Hoy' : dias === 1 ? 'Mañana' : `En ${dias} días`;
  }
  /** «70% del avalúo de $800 millones». El porcentaje solo, o nada, si el juzgado no publicó el resto. */
  function contraElAvaluo(p) {
    const avaluo = Number(p.appraisal_value) > 0 ? Number(p.appraisal_value) : 0;
    const pct = Number(p.minimum_bid_pct) || (avaluo && Number(p.minimum_bid) > 0 ? Math.round((p.minimum_bid / avaluo) * 100) : 0);
    if (!pct) return avaluo ? `Avalúo de ${millones(avaluo)}` : 'Postura mínima';
    const cuanto = `${numero(pct, 1)}% del avalúo`;
    return `${pct < POSTURA_HABITUAL_PCT ? `<b class="es-baja">${cuanto}</b>` : cuanto}${avaluo ? ` de ${millones(avaluo)}` : ''}`;
  }
  const esSoloUnaParte = (p) => p.cuota_parte != null && Number(p.cuota_parte) !== 100;
  const alerta = (p) => (esSoloUnaParte(p) ? `<p class="card-alerta">Solo se remata el ${esc(numero(p.cuota_parte, 2))}% del bien</p>` : '');

  /* ── Piezas ── */

  function abrir(p, kind, { href }, contenido) {
    return `<a class="card-open" href="${esc(href)}" data-kind="${esc(kind)}" data-id="${esc(p.id)}">${contenido}</a>`;
  }
  const articulo = (p, kind, clases, contenido) => `<article class="${['card', ...clases].filter(Boolean).join(' ')}" `
    + `data-ficha="${esc(`${kind}:${p.id}`)}">${contenido}</article>`;
  const precioDe = (p, kind) => (kind === 'remate' ? p.minimum_bid : p.price);
  const fuenteDe = (p, kind) => (kind === 'remate' ? 'Remate judicial' : fuente(p.source));

  function tarjeta(p, kind, opciones) {
    const remate = kind === 'remate';
    const fuerte = !remate && valoracion(p).fuerte;
    const comparacion = remate
      ? `<p class="card-sub">Postura mínima, ${contraElAvaluo(p)}</p>`
      : `${chica(p)}<p class="card-sub">${lineaDelMedio(p)}</p>`;
    return articulo(p, kind, [fuerte && 'es-fuerte', remate && 'es-remate'], `${foto(p, kind, opciones.foto)}
      <p class="card-valor valor">${remate ? cuandoEs(diasHasta(p.auction_date, opciones.hoy)) : valoracionHTML(p)}</p>
      <div class="card-cifras"><h3 class="card-price">${abrir(p, kind, opciones, `${millonesHTML(precioDe(p, kind))}<span class="sr-only">, ${esc(titulo(p))}</span>`)}</h3>
        <span class="opp-badge">${remate ? '' : diferenciaHTML(p.discount_pct)}</span></div>
      ${comparacion}
      <p class="card-titulo">${esc([queEs(p), medidas(p, opciones.modulos, { corta: true })].filter(Boolean).join(', '))}${iguales(p)}</p>
      <p class="card-ubic"><span>${esc(donde(p) || 'Ciudad por confirmar')}</span><span class="card-fuente">${esc(fuenteDe(p, kind))}</span></p>
      ${alerta(p)}${cupo(p, opciones.limite)}${opciones.corazon ?? ''}`);
  }

  /** «$470», con la palabra «millones» para quien no ve la cabecera de la columna. */
  function precioEnColumna(n) {
    const html = millonesHTML(n);
    const corte = html.indexOf('</b>') + 4;
    return `${html.slice(0, corte)}<span class="fila-unidad">${html.slice(corte)}</span>`;
  }

  /** El precio medio: al lado de la raya en computador, y con su nombre debajo de la regla en celular. */
  function medioEnFila(p) {
    const medio = precioMedio(p);
    const nivel = nivelDe(p.cascada_nivel);
    return medio ? `<p class="fila-medio${p.discount_pct < 0 ? ' es-mas' : ''}"><span class="fila-unidad">Precio medio de su ${nivel}: </span>${precioEnColumna(medio)}</p>` : '';
  }

  function que(p, kind, opciones) {
    return `<div class="fila-que"><h3>${abrir(p, kind, opciones, esc(titulo(p)))}</h3>
      <p>${esc(medidas(p, opciones.modulos))}${iguales(p)}</p>${alerta(p)}${cupo(p, opciones.limite)}</div>`;
  }

  function fila(p, kind, opciones) {
    const remate = kind === 'remate';
    return articulo(p, kind, ['es-fila', !remate && valoracion(p).fuerte && 'es-fuerte'], `${foto(p, kind, opciones.foto)}
      ${que(p, kind, opciones)}
      <p class="fila-precio">${precioEnColumna(precioDe(p, kind))}</p>
      <div class="fila-regla">${remate ? `<p class="fila-nota">${contraElAvaluo(p)}</p>` : chica(p) + (kind === 'remate' ? '' : medioEnFila(p))}</div>
      <p class="opp-badge">${remate ? '' : diferenciaHTML(p.discount_pct)}</p>
      <p class="card-valor valor">${remate ? cuandoEs(diasHasta(p.auction_date, opciones.hoy)) : valoracionHTML(p)}</p>
      <p class="fila-fuente">${esc(fuenteDe(p, kind))}</p>${opciones.corazon ?? ''}`);
  }

  function faltan(dias) {
    if (dias > 1) return `Faltan<b>${numero(dias, 0)} <small>días</small></b>`;
    const clase = dias === 0 || dias === 1 ? 'es-palabra' : 'es-frase';
    return `<b class="${clase}">${cuandoEs(dias)}</b>`;
  }
  function filaDeRemate(p, opciones) {
    const dias = diasHasta(p.auction_date, opciones.hoy);
    const x = Math.min(100, (Math.max(0, dias ?? 0) / PLAZO_DIAS) * 100);
    const plazo = dias == null || dias < 0 ? ''
      : `<div class="plazo" style="--x:${x.toFixed(1)}%"><span class="plazo-tramo"></span><span class="plazo-punto"></span>`
        + `<span class="plazo-fecha">${esc(fechaCorta(p.auction_date))}</span></div>`;
    const modo = p.auction_mode ? esc(String(p.auction_mode).toLowerCase()) : '';
    const donde = [medidas(p, opciones.modulos), p.department && lugar(p.department)].filter(Boolean).map(esc).join(', ');
    // En celular no hay línea de plazo: la fecha va escrita, y cómo es la audiencia se dice con ella.
    const fecha = plazo && `<p class="fila-fecha">Audiencia ${modo ? `${modo} ` : ''}el ${esc(fechaCorta(p.auction_date))}</p>`;
    const enComputador = modo && `<span${plazo ? ' class="solo-computador"' : ''}>${donde ? ', ' : ''}audiencia ${modo}</span>`;
    return articulo(p, 'remate', ['es-fila'], `<p class="fila-faltan">${faltan(dias)}</p>
      <div class="fila-que"><h3>${abrir(p, 'remate', opciones, esc(titulo(p)))}</h3><p>${donde}${enComputador}</p>${fecha}${alerta(p)}${cupo(p, opciones.limite)}</div>
      <p class="fila-precio">${millonesHTML(p.minimum_bid)}<small>${contraElAvaluo(p)}</small></p>
      <div class="fila-regla">${plazo}</div>${opciones.corazon ?? ''}`);
  }

  /** La cabecera de cada vista. Con fotos no hay. */
  function tablero(vista) {
    if (vista === 'dias') {
      return '<div class="tablero-cab" aria-hidden="true"><span>Audiencia</span><span>Inmueble</span><span>Postura mínima</span>'
        + `<span class="tablero-medio"><span>Hoy</span><span>${PLAZO_DIAS} días</span></span></div>`;
    }
    if (vista !== 'lista') return '';
    return '<div class="tablero-cab" aria-hidden="true"><span></span><span>Inmueble</span><span>Precio, en millones</span>'
      + '<span class="tablero-medio"><span>Precio medio de su sector</span></span><span></span><span>Valoración</span><span class="tablero-fuente">Fuente</span></div>';
  }

  function siluetas(n, vista) {
    const lineas = '<div class="silueta es-precio"></div><div class="silueta"></div><div class="silueta es-corta"></div>';
    const una = (i) => (vista === 'fotos'
      ? `<div class="card skeleton-card" aria-hidden="true" style="--turno:${i * 55}ms"><div class="card-img-wrap"></div>${lineas}</div>`
      : `<div class="card skeleton-card es-fila" aria-hidden="true" style="--turno:${i * 55}ms"><div class="card-img-wrap"></div><div class="fila-que">${lineas}</div></div>`);
    return Array.from({ length: n }, (_, i) => una(i)).join('');
  }

  global.RadarTarjetas = { tarjeta, fila, filaDeRemate, tablero, siluetas, foto, sinFoto, titulo, medidas, modulosDe, diasHasta };
})(globalThis);
