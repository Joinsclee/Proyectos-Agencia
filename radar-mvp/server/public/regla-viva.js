'use strict';

/**
 * La regla grande en la página: se dibuja al ancho que haya, dice qué es cada punto al señalarlo con el
 * ratón, el dedo o las flechas, y la primera vez se anima.
 *
 * Guion clásico: cuelga de `globalThis` y necesita `regla.js` antes.
 */
(function (global) {
  const { grande, millones, pesos } = global.RadarRegla;
  const ANIMACION_MS = 2200;
  const RADIO_RATON = 22;
  const RADIO_DEDO = 34;
  const ANCHO_CELULAR = 700;
  /** Lo que ocupa medio globo: no se sale por los lados. */
  const MEDIO_GLOBO = 80;

  const reducirMovimiento = () => global.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  /** `datos`, los de `RadarRegla.grande`. Con `animar`, corre una vez al entrar en pantalla. */
  function montar(caja, datos, { animar = false } = {}) {
    let puntos = [];
    let anchoDibujado = 0;
    let elegido = -1;
    let corriendo = false;

    const cambioElAncho = () => Math.round(caja.clientWidth) !== anchoDibujado;

    function dibujar() {
      const ancho = Math.round(caja.clientWidth);
      if (!ancho || corriendo) return;
      const dibujo = grande(datos, ancho);
      puntos = dibujo.puntos;
      anchoDibujado = ancho;
      elegido = -1;
      caja.innerHTML = `${dibujo.svg}<div class="regla-aviso" hidden></div>`;
      caja.classList.toggle('es-angosta', ancho < ANCHO_CELULAR);
      if (puntos.length) caja.firstElementChild.setAttribute('tabindex', '0');
    }

    function senalar(i) {
      if (i === elegido) return;
      caja.querySelector('.es-senalado')?.classList.remove('es-senalado');
      elegido = i;
      const globo = caja.querySelector('.regla-aviso');
      const p = puntos[i];
      if (!globo) return;
      globo.hidden = !p;
      if (!p) return;
      caja.querySelector(`[data-i="${i}"]`)?.classList.add('es-senalado');
      const m2 = Number(p.area).toLocaleString('es-CO', { maximumFractionDigits: 1 });
      globo.innerHTML = `<b>${millones(p.precio)}</b> por ${m2} m²<br>${pesos(p.ppm2)} por m²`;
      globo.style.left = `${Math.max(MEDIO_GLOBO, Math.min(anchoDibujado - MEDIO_GLOBO, p.x))}px`;
      globo.style.top = `${p.y - 12}px`;
    }

    function masCercano(evento) {
      const { left, top } = caja.getBoundingClientRect();
      const x = evento.clientX - left;
      const y = evento.clientY - top;
      let mejor = -1;
      let distancia = evento.pointerType === 'mouse' ? RADIO_RATON : RADIO_DEDO;
      puntos.forEach((p, i) => {
        const d = Math.hypot(p.x - x, p.y - y);
        if (d < distancia) { mejor = i; distancia = d; }
      });
      return mejor;
    }

    /** De izquierda a derecha, como se ven, y no en el orden en que se colocaron. */
    function vecino(paso) {
      const orden = puntos.map((_, i) => i).sort((a, b) => puntos[a].x - puntos[b].x || puntos[b].y - puntos[a].y);
      const ahora = orden.indexOf(elegido);
      if (ahora < 0) return paso > 0 ? orden[0] : orden[orden.length - 1];
      return orden[(ahora + paso + orden.length) % orden.length];
    }

    function correr() {
      corriendo = true;
      caja.classList.add('corre');
      setTimeout(() => {
        caja.classList.remove('corre');
        corriendo = false;
        if (cambioElAncho()) dibujar();
      }, ANIMACION_MS);
    }

    caja.classList.add('regla-grande');
    caja.addEventListener('pointermove', (e) => senalar(masCercano(e)));
    caja.addEventListener('pointerdown', (e) => senalar(masCercano(e)));
    // Con el dedo se queda: quien toca un punto quiere leerlo después de levantarlo.
    caja.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') senalar(-1); });
    caja.addEventListener('focusout', () => senalar(-1));
    caja.addEventListener('keydown', (e) => {
      // El primer Escape quita el globo; el siguiente ya es de la página.
      if (e.key === 'Escape' && elegido >= 0) { e.stopPropagation(); senalar(-1); }
      const paso = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!paso || !puntos.length) return;
      e.preventDefault();
      senalar(vecino(paso));
    });

    dibujar();
    if (global.ResizeObserver) new global.ResizeObserver(() => { if (cambioElAncho()) dibujar(); }).observe(caja);
    if (!animar || reducirMovimiento() || !global.IntersectionObserver) return;
    const vigia = new global.IntersectionObserver((entradas) => {
      if (!entradas.some((e) => e.isIntersecting)) return;
      vigia.disconnect();
      correr();
    }, { threshold: 0.4 });
    vigia.observe(caja);
  }

  global.RadarReglaViva = { montar };
})(globalThis);
