'use strict';

/**
 * Las fotos a pantalla completa: se pasan con el dedo, con las flechas del teclado o con los botones.
 *
 * `caja` es un `<dialog>`: el foco y Escape los lleva el navegador. Guion clásico: cuelga de `globalThis`.
 */
(function (global) {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icono = (cual) => `<svg class="icono" aria-hidden="true"><use href="#s-${cual}"/></svg>`;
  const reducirMovimiento = () => global.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  /** `fotos`: `[{ url }]`. `cual`: por la que se empieza. */
  function abrir(caja, fotos, cual = 0) {
    const varias = fotos.length > 1;
    const paso = (hacia, dice, dibujo) => `<button class="visor-paso es-${hacia}" type="button" data-paso="${hacia === 'antes' ? -1 : 1}" aria-label="${dice}">${icono(dibujo)}</button>`;
    caja.innerHTML = `<div class="visor-barra"><p aria-live="polite"></p>
        <button class="ventana-cerrar" type="button" data-cerrar-ventana aria-label="Cerrar las fotos">${icono('cerrar')}</button></div>
      <div class="visor-tira" tabindex="0" aria-label="Fotos del inmueble">${fotos.map(({ url }, i) => (
        `<figure><img src="${esc(url)}" alt="Foto ${i + 1} del inmueble"${Math.abs(i - cual) > 1 ? ' loading="lazy"' : ''}></figure>`)).join('')}</div>
      ${varias ? paso('antes', 'Foto anterior', 'volver') + paso('despues', 'Foto siguiente', 'seguir') : ''}`;
    if (!caja.open) caja.showModal();
    const tira = caja.querySelector('.visor-tira');
    const cuenta = caja.querySelector('.visor-barra p');
    let aqui = cual;

    const decir = () => { cuenta.textContent = varias ? `${aqui + 1} de ${fotos.length}` : 'Foto del inmueble'; };
    function ir(i, deGolpe = false) {
      aqui = (i + fotos.length) % fotos.length;
      tira.scrollTo({ left: aqui * tira.clientWidth, behavior: deGolpe || reducirMovimiento() ? 'instant' : 'smooth' });
      decir();
    }
    // Al pasar con el dedo, la cuenta sigue a la foto que queda en medio.
    tira.addEventListener('scrollend', () => { aqui = Math.round(tira.scrollLeft / (tira.clientWidth || 1)); decir(); });
    caja.querySelectorAll('[data-paso]').forEach((boton) => boton.addEventListener('click', () => ir(aqui + Number(boton.dataset.paso))));
    caja.onkeydown = (e) => {
      const hacia = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!hacia || !varias) return;
      e.preventDefault();
      ir(aqui + hacia);
    };
    ir(cual, true);
  }

  global.RadarVisor = { abrir };
})(globalThis);
