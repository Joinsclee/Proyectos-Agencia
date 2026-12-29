'use strict';

/**
 * Lo que cuesta comprar un inmueble y lo que deja si se arrienda: las cuentas y cómo se escriben.
 *
 * No toca la página. Los porcentajes de notaría y registro los manda el servidor (`/api/config`) y
 * llegan en `tarifas`. Guion clásico: cuelga de `globalThis` y necesita `regla.js` antes.
 */
(function (global) {
  const { millones, pesos } = global.RadarRegla;

  const VACANCIA = 0.08;
  const MANTENIMIENTO = 0.05;
  /** Lo que deja de arriendo bruto al año, sobre lo que costó, un inmueble normal en Colombia. */
  const HABITUAL_PCT = { desde: 5, hasta: 8 };
  /** Por encima, si lo escribió la persona, casi siempre hay un dato mal puesto. */
  const TOPE_PCT = 12;
  /** El mando crece de cuatro en cuatro puntos hasta aquí: un inmueble muy barato frente a su sector pasa de 12%. */
  const TOPE_MAXIMO_PCT = 24;
  const TRAMO_DEL_TOPE_PCT = 4;
  /** El mando salta de cincuenta mil en cincuenta mil: nadie cobra un arriendo de $2.413.517. */
  const PASO_DEL_ARRIENDO = 50_000;
  const MESES = 12;

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const decimal = (n, cuantos = 1) => Number(n).toLocaleString('es-CO', { minimumFractionDigits: cuantos, maximumFractionDigits: cuantos });
  const porciento = (fraccion) => `${(fraccion * 100).toLocaleString('es-CO', { maximumFractionDigits: 2 })}%`;

  /* ── Comprar ── */

  /** En un remate no hay escritura ante notario: se registra la adjudicación del juez. */
  function gastos(valor, modo, tarifas) {
    const lineas = [
      modo !== 'remate' && { nombre: 'Gastos de notaría', nota: `${porciento(tarifas.notaria)}, la parte de quien compra`, valor: valor * tarifas.notaria },
      { nombre: 'Impuesto de registro', nota: porciento(tarifas.impuesto), valor: valor * tarifas.impuesto },
      { nombre: 'Derechos de registro', nota: porciento(tarifas.derechos), valor: valor * tarifas.derechos },
    ].filter(Boolean);
    const total = lineas.reduce((suma, linea) => suma + linea.valor, 0);
    return { lineas, total, compra: valor + total };
  }

  const fila = (nombre, nota, valor) => `<div><dt>${nombre}${nota ? `<small>${nota}</small>` : ''}</dt><dd>${pesos(valor)}</dd></div>`;
  /** Las tres partes que cambian al escribir otro valor. */
  function escribirGastos(valor, modo, tarifas) {
    const { lineas, total, compra } = gastos(valor, modo, tarifas);
    return {
      rows: lineas.map((l) => fila(l.nombre, l.nota, l.valor)).join(''),
      tot: fila('Gastos aproximados', '', total),
      grand: valor > 0
        ? `${modo === 'remate' ? 'Con la postura mínima' : 'Con ese precio'}, la compra completa rondaría <b>${millones(compra)}</b>.`
        : 'Escribe un valor para calcular los gastos.',
      expenses: total,
      acquisitionTotal: compra,
    };
  }

  function costos({ valor, modo, tarifas, editable, guardar = '' }) {
    const { rows, tot, grand } = escribirGastos(valor, modo, tarifas);
    const remate = modo === 'remate';
    return `<section class="fic-costos" aria-labelledby="fic-costos-t">
      <h2 id="fic-costos-t">${remate ? 'Lo que cuesta registrarlo' : 'Lo que cuesta comprarlo'}</h2>
      <label class="calc-base"><span>${remate ? 'Valor de adjudicación' : 'Precio de compra'}<small>${remate
        ? 'Empieza en la postura mínima. Otro participante puede ofrecer más.' : 'Cámbialo si piensas ofrecer otro valor.'}</small></span>
        <input class="calc-input" type="text" inputmode="numeric" autocomplete="off" value="${esc(editable(valor))}"></label>
      <dl class="calc-rows">${rows}</dl>
      <dl class="calc-total">${tot}</dl>
      <p class="calc-grand" aria-live="polite">${grand}</p>
      <p class="nota">Varía por departamento. No incluye honorarios, hipoteca, administración ni intermediación.</p>${guardar}
    </section>`;
  }

  /* ── Arrendar ── */

  /** Bruta: lo cobrado en un año sobre lo que costó. Neta: sin los meses vacíos, el mantenimiento ni la administración. */
  function rentabilidad(compra, arriendo, administracion = 0) {
    const alAno = arriendo * MESES;
    const neto = Math.max(0, alAno * (1 - VACANCIA - MANTENIMIENTO) - administracion * MESES);
    const sobreLaCompra = (n) => (compra > 0 ? (n / compra) * 100 : 0);
    return { bruta: sobreLaCompra(alAno), neta: sobreLaCompra(neto), neto };
  }
  /** Hasta dónde llega el mando para que ese arriendo quede dentro. */
  const topeDelMando = (bruta) => Math.min(TOPE_MAXIMO_PCT, Math.max(TOPE_PCT, Math.ceil(bruta / TRAMO_DEL_TOPE_PCT) * TRAMO_DEL_TOPE_PCT));
  const arriendoDe = (compra, pct) => Math.round((compra * pct) / 100 / MESES / PASO_DEL_ARRIENDO) * PASO_DEL_ARRIENDO;
  const esHabitual = (bruta) => bruta >= HABITUAL_PCT.desde - 0.05 && bruta <= HABITUAL_PCT.hasta + 0.05;

  /** Lo que deja ese arriendo, al lado de la cifra que se mueve. */
  function deja(compra, arriendo, administracion) {
    if (!(arriendo > 0) || !(compra > 0)) return '';
    const { bruta, neta, neto } = rentabilidad(compra, arriendo, administracion);
    return `<b>${decimal(neta)}%</b> neto al año, ${millones(neto) === 'Sin precio' ? '$0' : millones(neto)}<small>${decimal(bruta)}% bruto</small>`;
  }
  /** De dónde sale la neta, o qué falta por escribir. `estimado`: el arriendo de los avisos parecidos, si es el que hay puesto. */
  function explicacion(compra, arriendo, administracion, estimado = 0) {
    if (!(arriendo > 0)) return 'Escribe cuánto crees que podrías cobrar de arriendo al mes, o mueve el control.';
    if (!(compra > 0)) return 'Escribe arriba el precio de compra para saber qué rentabilidad deja ese arriendo.';
    const conAdministracion = administracion > 0;
    const cuenta = `La neta descuenta 8% de meses vacíos${conAdministracion ? ', 5% de mantenimiento' : ' y 5% de mantenimiento'}`
      + `${conAdministracion ? ` y ${pesos(administracion)} al mes de administración` : ''}. `
      + `${conAdministracion ? 'No incluye predial.' : 'No incluye administración ni predial.'}`;
    if (rentabilidad(compra, arriendo, administracion).bruta <= TOPE_PCT) return cuenta;
    if (arriendo === estimado) {
      return `<strong>Deja más de lo habitual porque aquí se paga poco por la compra frente a lo que se cobra de arriendo cerca.</strong> Confirma ese arriendo antes de contar con él. ${cuenta}`;
    }
    return `<strong class="rent-atipico">Revisa este número: lo habitual es entre 5% y 8% bruto al año.</strong> ${cuenta}`;
  }

  /** `importes`: lo que se escribe en los dos campos. `guardar`: el botón de la simulación. */
  function arriendo({ importes, guardar = '' }) {
    const { desde, hasta } = HABITUAL_PCT;
    return `<section class="mueve fic-arriendo" aria-labelledby="fic-arriendo-t"><div class="ancho">
      <div><h2 class="titulo-2" id="fic-arriendo-t">Si lo arriendas</h2>
        <p>Mueve el arriendo que crees que podrías cobrar. En Colombia lo habitual es que deje entre ${desde}% y ${hasta}% bruto al año.</p>
        <p class="rent-market-status" data-rental-market aria-live="polite">Buscando arriendos parecidos…</p></div>
      <div class="rent-box">
        <div class="rent-cifras"><label class="rent-mes"><input class="rent-input" data-rent type="text" inputmode="numeric" autocomplete="off" placeholder="$ 0" value="${esc(importes.arriendo)}" aria-label="Arriendo al mes"> al mes</label>
          <p class="rent-result" aria-live="polite"></p></div>
        <div class="mueve-eje"><ul class="mueve-zonas" aria-hidden="true"><li style="--parte:${desde}"></li><li class="es-habitual" style="--parte:${hasta - desde}"><span>Lo habitual, de ${desde}% a ${hasta}%</span></li><li data-resto style="--parte:${TOPE_PCT - hasta}"></li></ul>
          <input type="range" data-rent-mando min="0" max="${TOPE_PCT}" step="0.1" value="0" aria-label="Arriendo al mes, según lo que deja al año"></div>
        <p class="nota rent-nota"></p>
        <div class="rent-pie"><label class="rent-admin">Administración al mes <input class="rent-input" data-admin type="text" inputmode="numeric" autocomplete="off" placeholder="$ 0" value="${esc(importes.administracion)}"></label>${guardar}</div>
      </div></div></section>`;
  }

  /** El arriendo con el que empieza el mando, y de dónde sale. Nada, si no hubo parecidos. */
  function arriendoMedio(mercado, ambito) {
    const medio = Number(mercado?.median_monthly_rent);
    if (!mercado?.available || !(medio > 0)) return '';
    const bajo = Number(mercado.p25_monthly_rent) || medio;
    const alto = Number(mercado.p75_monthly_rent) || medio;
    const n = Number(mercado.n) || 0;
    const rango = bajo < alto ? ` La mitad está entre ${pesos(bajo)} y ${pesos(alto)}.` : '';
    return `Valor de arrendamiento estimado: <b>${pesos(medio)}</b> al mes, el medio de ${n} ${n === 1 ? 'aviso parecido' : 'avisos parecidos'} `
      + `(${esc(ambito)}).${rango} Es lo que piden, y puede incluir o no la administración.`;
  }

  global.RadarCompra = {
    HABITUAL_PCT, gastos, escribirGastos, costos, rentabilidad, arriendoDe, topeDelMando, esHabitual, deja, explicacion, arriendo, arriendoMedio,
  };
})(globalThis);
