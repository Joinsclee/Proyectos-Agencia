'use strict';

/**
 * Lo que cambia en la ficha después de pintarla: la comparación y el arriendo, que llegan más tarde, y las
 * cuentas que se mueven al escribir.
 *
 * Guion clásico: cuelga de `globalThis` y necesita `ficha.js`, `compra.js`, `regla-viva.js` y `mapa.js` antes.
 */
(function (global) {
  const { pesos } = global.RadarRegla;
  const { HABITUAL_PCT, escribirGastos, rentabilidad, arriendoDe, topeDelMando, esHabitual, deja, explicacion, arriendoMedio } = global.RadarCompra;

  /* ── Las cuentas ── */

  const importe = (campo) => Number(String(campo?.value ?? '').replace(/[^0-9]/g, '')) || 0;
  /** Lo que hay escrito ahora en la calculadora. */
  const escrito = (calc) => ({
    base: importe(calc.querySelector('.calc-input')),
    monthlyRent: importe(calc.querySelector('[data-rent]')),
    monthlyAdmin: importe(calc.querySelector('[data-admin]')),
  });

  function pintar(calc, cual, html) {
    const caja = calc.querySelector(cual);
    if (caja) caja.innerHTML = html;
  }
  /** Rehace los gastos y lo que deja el arriendo. El mando sigue al importe, salvo si es él quien se mueve. */
  function recalcular(calc, tarifas, { mueveElMando = false } = {}) {
    const { base, monthlyRent, monthlyAdmin } = escrito(calc);
    const { rows, tot, grand, acquisitionTotal } = escribirGastos(base, calc.dataset.mode, tarifas);
    pintar(calc, '.calc-rows', rows);
    pintar(calc, '.calc-total', tot);
    pintar(calc, '.calc-grand', grand);
    const mando = calc.querySelector('[data-rent-mando]');
    if (!mando) return;
    const compra = base > 0 ? acquisitionTotal : 0;
    const { bruta } = rentabilidad(compra, monthlyRent, monthlyAdmin);
    if (!mueveElMando) {
      const tope = topeDelMando(bruta);
      mando.max = String(tope);
      calc.querySelector('[data-resto]')?.style.setProperty('--parte', String(tope - HABITUAL_PCT.hasta));
      mando.value = String(Math.min(tope, bruta));
    }
    mando.disabled = !compra;
    mando.setAttribute('aria-valuetext', monthlyRent > 0 ? `${pesos(monthlyRent)} al mes` : 'Sin arriendo');
    calc.querySelector('.es-habitual')?.classList.toggle('es-activa', monthlyRent > 0 && esHabitual(bruta));
    pintar(calc, '.rent-result', deja(compra, monthlyRent, monthlyAdmin));
    pintar(calc, '.rent-nota', explicacion(compra, monthlyRent, monthlyAdmin, Number(calc.dataset.arriendoEstimado) || 0));
  }
  /** El mando va en porcentaje de lo que cuesta la compra; lo que se escribe es el arriendo que sale de ahí. */
  function moverArriendo(mando, tarifas) {
    const calc = mando.closest('.calc');
    const { acquisitionTotal } = escribirGastos(escrito(calc).base, calc.dataset.mode, tarifas);
    calc.querySelector('[data-rent]').value = pesos(arriendoDe(acquisitionTotal, Number(mando.value)));
    recalcular(calc, tarifas, { mueveElMando: true });
  }

  /* ── Lo que llega después ── */

  const PARTES = ['valor', 'diferencia', 'frases', 'enCorto', 'porM2', 'nota'];
  /** Valoración, diferencia, frases, regla y nota cambian de una vez: salen de la misma cuenta. */
  function pintarComparacion(caja, p, contexto, respuesta) {
    const que = global.RadarFicha.comparacion(p, respuesta, contexto);
    PARTES.forEach((cual) => pintar(caja, `[data-fic="${cual}"]`, que[cual]));
    const regla = caja.querySelector('[data-fic="regla"]');
    if (!regla) return;
    regla.classList.toggle('es-silueta', respuesta === undefined);
    regla.hidden = respuesta !== undefined && !que.regla;
    if (!que.regla) return;
    // Un hueco nuevo cada vez: el anterior se queda con lo que escuchaba.
    const dibujo = document.createElement('div');
    dibujo.className = 'fic-regla-dibujo';
    regla.querySelector('.fic-regla-dibujo').replaceWith(dibujo);
    global.RadarReglaViva.montar(dibujo, que.regla, { animar: true });
  }

  /** `pedir`: devuelve la promesa con lo que contestó el servidor. Si falla, la ficha se queda con lo guardado. */
  async function llenarMercado(caja, { p, contexto, pedir, tarjetaDe }) {
    const pintada = caja.firstElementChild;
    pintarComparacion(caja, p, contexto(), undefined);
    const respuesta = await pedir().then((r) => (r?.ok && r.market ? r : null), () => null);
    if (!pintada?.isConnected) return;
    pintarComparacion(caja, p, contexto(), respuesta);
    situar(caja, p, respuesta?.ubicacion);
    otras(caja, respuesta?.recommendations, tarjetaDe);
  }
  /** Los avisos vecinos dicen dónde queda el sector del que no publica su punto. */
  function situar(caja, p, ubicacion) {
    if (!ubicacion) return;
    pintar(caja, '[data-mapa-dice]', global.RadarFicha.loQueMarca(ubicacion.nivel, p._bloqueada));
    global.RadarMapa.situar(caja, ubicacion);
  }
  function otras(caja, sugeridas, tarjetaDe) {
    const cajon = caja.querySelector('#recs-ficha');
    if (cajon && sugeridas?.length) cajon.innerHTML = global.RadarFicha.otras(sugeridas, tarjetaDe);
  }

  /** El arriendo empieza en el de los avisos parecidos, si la persona no ha escrito el suyo. */
  async function llenarArriendo(caja, { pedir, tarifas }) {
    const estado = caja.querySelector('[data-rental-market]');
    const calc = estado?.closest('.calc');
    if (!calc) return;
    recalcular(calc, tarifas);
    const mercado = await pedir().then((r) => r?.rental_market, () => null);
    if (!estado.isConnected) return;
    const dice = arriendoMedio(mercado, global.RadarNombres.ambito(mercado) || 'misma ciudad');
    estado.innerHTML = dice;
    estado.hidden = !dice;
    const campo = calc.querySelector('[data-rent]');
    if (!dice || campo.value) return;
    calc.dataset.arriendoEstimado = String(Math.round(mercado.median_monthly_rent));
    campo.value = pesos(mercado.median_monthly_rent);
    recalcular(calc, tarifas);
  }

  /* ── Las fotos en celular: «2 de 3» mientras se pasan ── */
  function contarFotos(tira) {
    const cuenta = tira.parentElement.querySelector('.fic-cuenta');
    const cuantas = tira.querySelectorAll('[data-foto]').length;
    if (cuenta) cuenta.textContent = `${Math.min(cuantas, Math.round(tira.scrollLeft / (tira.clientWidth || 1)) + 1)} de ${cuantas}`;
  }

  global.RadarFichaViva = { escrito, recalcular, moverArriendo, pintarComparacion, llenarMercado, llenarArriendo, otras, contarFotos };
})(globalThis);
