'use strict';

/**
 * Las piezas de Inicio y de los listados que solo son texto y datos: la oportunidad de la semana, la
 * invitación, la leyenda de las estrellas y cómo se lee un remate.
 *
 * Guion clásico: cuelga de `globalThis` y necesita `regla.js` y `tarjetas.js` antes.
 */
(function (global) {
  const { TABLA_CRECE, millones, millonesHTML, diferenciaHTML, estrellasHTML, nivelDe, precioMedio, fraseDeParecidos, unParecido } = global.RadarRegla;
  const { titulo, medidas, siluetas } = global.RadarTarjetas;

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const CON_ESTRELLAS = TABLA_CRECE.filter((t) => t.estrellas || t.huecas);

  /** La celda oscura de la rejilla: invita a crear la cuenta, o dice que se acabó el mes. */
  function pieza({ titulo: encabezado, texto, lista = [], boton, href }) {
    const loQueTrae = lista.length ? `<ul class="pieza-lista">${lista.map((l) => `<li>${l}</li>`).join('')}</ul>` : '';
    return `<div class="pieza aviso-bloqueo"><div><p class="pieza-titulo">${encabezado}</p><p class="pieza-texto">${texto}</p>${loQueTrae}</div>
      <a class="boton boton-dorado" href="${esc(href)}">${boton}</a></div>`;
  }
  const invitacion = (cupo) => pieza({
    titulo: `Descubre <b>${cupo} oportunidades</b> de inmuebles al mes`,
    texto: 'Con tu cuenta gratis, de cada una ves:',
    lista: ['La dirección y el mapa', 'El contacto de quien vende', 'El aviso original'],
    boton: 'Crear cuenta gratis',
    href: '/login',
  });

  /* ── Inicio ── */

  /** Lo que `RadarRegla.grande` necesita, de lo que manda `/api/home`. */
  const datosDeLaRegla = ({ ficha, parecidos, ppm2_medio: medio, ppm2 }) => ({
    ...parecidos, tipo: ficha.type, nivel: ficha.cascada_nivel, diferencia: ficha.discount_pct, medio, propio: ppm2,
  });

  function semana(elegida, { href, fotos, modulos }) {
    const { ficha, parecidos } = elegida;
    const abre = `href="${esc(href)}" data-kind="portal" data-id="${esc(ficha.id)}"`;
    const medio = precioMedio(ficha);
    const frases = [
      medio && `Al precio medio de su ${nivelDe(ficha.cascada_nivel)} costaría unos <strong>${millones(medio)}</strong>.`,
      fraseDeParecidos({ ...parecidos, tipo: ficha.type }),
    ].filter(Boolean).map((f) => `<span>${f}</span>`).join(' ');
    // La primera foto es lo más grande de la pantalla: se pide antes que nada.
    const imagenes = fotos.slice(0, 2).map((url, i) => (
      `<img src="${esc(url)}" alt="" width="840" height="560" decoding="async"${i ? '' : ' fetchpriority="high"'} data-foto-semana>`)).join('');
    return `<div class="noche"><section class="semana" aria-labelledby="semana-titulo">
        <a class="semana-fotos" ${abre} tabindex="-1" aria-hidden="true">${imagenes}</a>
        <div class="semana-lee">
          <p class="valor">${estrellasHTML(3)}Oportunidad Fuerte de la semana</p>
          <p class="precio"><span>${millonesHTML(ficha.price)}</span>${diferenciaHTML(ficha.discount_pct)}</p>
          <h2 id="semana-titulo">${esc(titulo(ficha))}</h2>
          <p class="semana-texto">${frases}</p>
          <p class="semana-pie"><a class="boton boton-dorado" ${abre}>Ver esta oportunidad</a><span>${esc(medidas(ficha, modulos))}</span></p>
        </div>
      </section>
      <div class="ancho regla-portada"><div id="semana-regla"></div><p>Cada punto es ${unParecido(ficha.type)}.</p></div></div>`;
  }

  /** Mientras llega la portada: la misma forma, para que nada salte al cambiar. */
  function siluetaDeInicio() {
    return `<div class="noche es-silueta" aria-hidden="true"><div class="semana"><div class="semana-fotos"></div>
        <div class="semana-lee"><div class="silueta es-precio"></div><div class="silueta"></div><div class="silueta es-corta"></div></div></div>
        <div class="regla-portada"></div></div>
      <div class="ancho"><div class="home-bloque"><div class="cards-grid carril">${siluetas(4, 'fotos')}</div></div></div>`;
  }

  /* ── Estrellas ── */

  function leyenda() {
    return `<ul>${CON_ESTRELLAS.map((t) => `<li>${estrellasHTML(t.estrellas, t.huecas)}${t.lectura}</li>`).join('')}</ul>
      <button class="enlace" type="button" data-abre-estrellas>Qué significan las estrellas</button>`;
  }

  function estrellas() {
    const filas = CON_ESTRELLAS.map((t) => (
      `<tr><th scope="row">${estrellasHTML(t.estrellas, t.huecas)}</th><td>${t.lectura}</td><td>${t.umbral}</td></tr>`)).join('');
    return `<button class="ventana-cerrar" type="button" data-cerrar-ventana aria-label="Cerrar"><svg class="icono" aria-hidden="true"><use href="#s-cerrar"/></svg></button>
      <h2 id="estrellas-titulo">Qué significan las estrellas</h2>
      <p>Radar compara el precio por m² de cada inmueble con el de otros parecidos de su sector. Más estrellas, más por debajo del precio medio.</p>
      <table class="categorias"><tbody>${filas}</tbody></table>
      <p>Si en el sector no hay suficientes, se compara con una zona más amplia o con la ciudad, y lo dice. Si tampoco alcanza, el inmueble sale sin valoración.</p>
      <p>Son precios de aviso. El de cierre puede ser distinto.</p>`;
  }

  /* ── Remates ── */

  const NOTA_DE_REMATES = '<p class="nota">Antes de participar, revisa el expediente, la historia de dueños (la tradición) y las condiciones de entrega.</p>';

  const MUESTRA = [
    ['$800 millones', 'El avalúo del inmueble en el expediente.'],
    ['$560 millones', 'La postura mínima, el 70% del avalúo. Desde ahí se puede ofrecer.'],
    ['36 días', 'Lo que falta para la audiencia. La lista empieza por la más próxima.'],
  ];
  const comoSeLeeUnRemate = () => `<section class="remate-muestra" aria-labelledby="muestra-titulo">
      <h2 class="titulo-2" id="muestra-titulo">Cómo se lee un remate</h2><p>Ejemplo con cifras inventadas.</p>
      <dl>${MUESTRA.map(([cifra, dice]) => `<div><dt>${cifra}</dt><dd>${dice}</dd></div>`).join('')}</dl>
      <ol class="remate-hitos"><li>Hoy</li><li>Consignas la caución</li><li>Audiencia</li></ol>
      ${NOTA_DE_REMATES}</section>`;

  global.RadarPiezas = { pieza, invitacion, semana, datosDeLaRegla, siluetaDeInicio, leyenda, estrellas, comoSeLeeUnRemate, NOTA_DE_REMATES };
})(globalThis);
