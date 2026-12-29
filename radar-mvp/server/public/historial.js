'use strict';

/**
 * El botón «atrás» cuando hay algo abierto encima del listado.
 *
 * En un celular la ficha ocupa la pantalla entera, y de una pantalla se sale con «atrás».
 * Eso sacaba de Radar: abrir una ficha no dejaba paso en el historial, así que detrás de
 * ella estaba la página de la que venía la persona. Aquí cada ficha, y cada ventana que
 * tapa la página, es un paso, y volver la cierra.
 *
 * Este archivo lleva la cuenta y nada más: no toca el DOM ni sabe pintar una ficha. Quien
 * lo usa le pasa el historial, cómo se escribe una dirección y qué hacer al llegar a un
 * paso. Por eso se prueba sin navegador, en `server/historial.test.ts`.
 *
 * Cada paso guarda en su `state` qué había abierto y a cuántos pasos queda el listado
 * (`nivel`). Ese número es lo que deja cerrar dos fichas de una vez con la X, y como lo
 * conserva el navegador sigue valiendo después de recargar.
 */
(function () {
  /** Lo que se espera a que el navegador vuelva antes de seguir sin él. Suele tardar milisegundos. */
  const PLAZO_PARA_VOLVER_MS = 1000;

  const nivelDe = (estado) => Number(estado?.radar?.nivel) || 0;

  /** Qué había abierto en ese paso, o `null` si era el listado. */
  function capaDe(estado) {
    if (!nivelDe(estado)) return null;
    const { ficha, ventana } = estado.radar;
    return { ficha: ficha || null, ventana: ventana || null };
  }

  function mismaCapa(a, b) {
    if (!a || !b) return a === b;
    return a.ventana === b.ventana && a.ficha?.kind === b.ficha?.kind && a.ficha?.id === b.ficha?.id;
  }

  function crear({ historia, ruta, alAbrir, alCerrar, esperar = (seguir, ms) => setTimeout(seguir, ms) }) {
    /** Lo que hay encima del listado: `{ ficha, ventana }`, o `null`. */
    let capa = null;
    /** Si ya se ve. Entre el toque en la tarjeta y la ficha pasa cerca de un segundo. */
    let vista = false;
    /** Se pidió volver y el navegador no ha llegado: lo que se escriba ahora caería en el paso equivocado. */
    let volviendo = false;
    let vuelta = 0;
    /** La búsqueda que se hizo con algo abierto encima y que el paso del listado aún no conoce. */
    let busquedaNueva = null;

    function escribirPaso(metodo, estado, url) {
      try {
        historia[metodo](estado, '', url);
      } catch { /* Safari lanza a partir de cien pasos en medio minuto: la ficha se abre igual, sin su paso */ }
    }

    function apuntar(nueva, metodo) {
      const nivel = nivelDe(historia.state) + (metodo === 'pushState' ? 1 : 0);
      escribirPaso(metodo, { radar: { nivel, ficha: nueva.ficha, ventana: nueva.ventana } }, ruta.con(nueva.ficha));
    }

    /** Lleva al paso donde se está la búsqueda que se hizo con algo abierto encima. */
    function asentarBusqueda(aqui) {
      if (!busquedaNueva) return;
      const { query, empujar } = busquedaNueva;
      if (!aqui) busquedaNueva = null;
      const url = ruta.con(aqui?.ficha ?? null, query);
      if (url === ruta.ahora()) return;
      escribirPaso(empujar && !aqui ? 'pushState' : 'replaceState', aqui ? historia.state : null, url);
    }

    function irAtras(pasos) {
      volviendo = true;
      vuelta += 1;
      const esta = vuelta;
      historia.go(-pasos);
      esperar(() => {
        if (!volviendo || esta !== vuelta) return;
        // No contestó: el paso en el que se está pasa a ser el del listado.
        escribirPaso('replaceState', null, ruta.con(null));
        alVolver(null);
      }, PLAZO_PARA_VOLVER_MS);
    }

    /**
     * Apunta que se abre una ficha (`{ kind, id }`) o una ventana (`{ ventana }`).
     *
     * Devuelve lo que queda encima, para comprobar con `capaActual()` si sigue siendo lo
     * que se espera cuando llegue la respuesta. Devuelve `null` si ya lo estaba: el segundo
     * toque en la misma tarjeta ni suma un paso ni pide otra ficha.
     */
    function abrir({ kind, id, ventana = null }) {
      // Una ventana encima de una ficha conserva la dirección de la ficha.
      const ficha = kind && id ? { kind, id: String(id) } : capa?.ficha ?? null;
      const nueva = { ficha, ventana };
      if (mismaCapa(capa, nueva)) return null;
      // Si la ficha de encima no ha llegado a verse, la nueva ocupa su paso. Sumando otro,
      // «atrás» llevaría a una ficha que la persona nunca vio.
      const ocupaSuPaso = Boolean(capa) && !vista && !capa.ventana && !ventana;
      capa = nueva;
      vista = false;
      if (!volviendo) apuntar(nueva, ocupaSuPaso ? 'replaceState' : 'pushState');
      return nueva;
    }

    /** Un paso atrás, como el botón. Lo usa una ficha que no se pudo abrir. */
    function volver() {
      if (volviendo) return;
      capa = null;
      const nivel = nivelDe(historia.state);
      if (nivel <= 1) alCerrar(); // Debajo está el listado: se ve ya, sin esperar al navegador.
      if (nivel) irAtras(1);
    }

    /** La X, Escape y tocar fuera. Cierra todo, salvo un aviso encima de una ficha: ahí vuelve la ficha. */
    function cerrar() {
      if (capa?.ventana && capa.ficha) { volver(); return; }
      capa = null;
      alCerrar();
      const pasos = nivelDe(historia.state);
      if (pasos && !volviendo) irAtras(pasos);
    }

    /**
     * Deja la dirección diciendo qué búsqueda se ve, sin sacar de ella la ficha abierta.
     *
     * Con algo abierto encima nunca suma un paso: quedaría por encima de la ficha, y «atrás»
     * no la cerraría.
     */
    function escribir(query, empujar = false) {
      if (volviendo) { busquedaNueva = { query, empujar }; return; }
      const url = ruta.con(capa?.ficha ?? null, query);
      if (url === ruta.ahora()) return;
      if (capa) busquedaNueva = { query, empujar: false };
      escribirPaso(empujar && !capa ? 'pushState' : 'replaceState', capa ? historia.state : null, url);
    }

    /**
     * Lo que la página traía abierto, antes de la primera búsqueda.
     *
     * Al recargar, el navegador conserva el paso y no hay nada que sumar. Con un enlace
     * directo a una ficha se pone el listado debajo, para que cerrarla deje en Radar y no
     * en la web de la que se venía.
     */
    function arrancar(ficha) {
      capa = capaDe(historia.state);
      if (capa || !ficha) return capa;
      escribirPaso('replaceState', null, ruta.con(null));
      return abrir(ficha);
    }

    /**
     * El navegador llegó a un paso (`popstate`). Devuelve si lo movió la persona: cuando fue
     * la página la que cerró algo, la búsqueda de debajo no ha cambiado y no hay que releerla.
     */
    function alVolver(estado) {
      const fueLaPersona = !volviendo;
      volviendo = false;
      const destino = capaDe(estado);
      if (!fueLaPersona && capa) {
        // Se abrió algo mientras se volvía. Ahora sí se apunta, encima de donde se llegó.
        asentarBusqueda(destino);
        apuntar(capa, 'pushState');
        return false;
      }
      const cambia = !mismaCapa(capa, destino);
      if (cambia) { capa = destino; vista = false; }
      asentarBusqueda(destino);
      if (cambia && capa) alAbrir(capa);
      else if (cambia) alCerrar();
      return fueLaPersona;
    }

    return {
      abrir, volver, cerrar, escribir, arrancar, alVolver,
      mostrada: () => { vista = true; },
      capaActual: () => capa,
    };
  }

  window.__radarHistorial = { crear };
})();
