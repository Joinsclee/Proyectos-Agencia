'use strict';

/**
 * «Mueve el precio y mira cuándo gana estrellas»: la escala explicada con las manos.
 *
 * Los cortes son los del motor (`engine/crece.ts`); lo vigila `crece-tabla.test.ts`.
 * Guion clásico: cuelga de `globalThis` y necesita `regla.js` antes.
 */
(function (global) {
  const { millonesHTML, diferenciaHTML, valoracion, valoracionHTML, estrellasHTML } = global.RadarRegla;
  const MILLON = 1e6;
  const MEDIO = 300;
  const DESDE = 90;
  const HASTA = 390;
  const AL_ABRIR = 195;
  const CASI_IGUAL_PCT = 7;
  /** De más barato a más caro: desde qué descuento empieza cada categoría y en qué tramo del control cae. */
  const CORTES = [
    [25, 'oportunidad_fuerte', 0], [20, 'oportunidad', 1], [10, 'interesante', 2], [CASI_IGUAL_PCT, 'abajo_mercado', 3],
    [4, 'mercado_borde_bajo', -1], [1 - CASI_IGUAL_PCT, 'mercado', -1],
  ];
  /** El recorrido del control: de 70% menos que el precio medio a 30% más. */
  const TRAMOS = [
    { parte: 45, estrellas: 3, rotulo: '25%' },
    { parte: 5, estrellas: 2, rotulo: '20%' },
    { parte: 10, estrellas: 1, rotulo: '10%' },
    { parte: 10, estrellas: 0, rotulo: 'Precio medio' },
    { parte: 30, estrellas: null, rotulo: '' },
  ];

  /** Qué diría Radar de un precio, en millones: descuento, categoría y tramo (−1 si está casi en el medio). */
  function lectura(precio) {
    const descuento = Math.round(((MEDIO - precio) / MEDIO) * 100);
    const [, tier, tramo] = CORTES.find(([desde]) => descuento >= desde) ?? [0, 'arriba_mercado', TRAMOS.length - 1];
    return { descuento, tier, tramo };
  }

  function html() {
    const tramos = TRAMOS.map(({ parte, estrellas, rotulo }) => `<li style="--parte:${parte}">`
      + `${estrellas === null ? '' : estrellasHTML(estrellas, estrellas ? 0 : 1)}${rotulo && `<span>${rotulo}</span>`}</li>`).join('');
    return `<section class="mueve" aria-labelledby="mueve-titulo"><div class="ancho">
      <div><h2 class="titulo-2" id="mueve-titulo">Mueve el precio y mira cuándo gana estrellas</h2>
        <p>Los apartamentos parecidos de este sector de ejemplo piden $${MEDIO} millones. Las estrellas dependen de cuánto menos pida el tuyo.</p></div>
      <div><output for="mueve-precio"></output>
        <div class="mueve-eje"><ul class="mueve-zonas" aria-hidden="true">${tramos}</ul>
          <input type="range" id="mueve-precio" min="${DESDE}" max="${HASTA}" step="5" value="${AL_ABRIR}" aria-label="Precio que pide el inmueble, en millones"></div>
      </div></div></section>`;
  }

  function montar(seccion) {
    const control = seccion.querySelector('input');
    const salida = seccion.querySelector('output');
    const tramos = [...seccion.querySelectorAll('.mueve-zonas li')];
    const pintar = () => {
      const { descuento, tier, tramo } = lectura(Number(control.value));
      const ficha = { crece_tier: tier };
      salida.innerHTML = `<span class="precio">${millonesHTML(control.value * MILLON)}</span>${diferenciaHTML(descuento)}`
        + `<span class="valor">${valoracionHTML(ficha)}</span>`;
      tramos.forEach((li, i) => {
        li.classList.toggle('es-activa', i === tramo);
        li.classList.toggle('es-caro', i === tramo && descuento < 0);
      });
      control.setAttribute('aria-valuetext', `${control.value} millones, ${valoracion(ficha).nombre}`);
    };
    control.addEventListener('input', pintar);
    pintar();
  }

  global.RadarMueve = { html, montar, lectura };
})(globalThis);
