'use strict';

/**
 * El mapa de «Crea tu cuenta»: Colombia de noche, con una luz por cada oportunidad, y un recorrido que baja a
 * unas cuantas ciudades y enseña el precio de una en cada parada.
 *
 * Se puede pausar y no se mueve para quien pidió menos movimiento. Guion clásico: cuelga de `globalThis` y
 * necesita `regla.js` y `mapa.js` antes.
 */
(function (global) {
  const { traerLibreria, crear, color, segun, sinMovimiento } = global.RadarMapa;
  const { millones, diferenciaHTML } = global.RadarRegla;

  const COLOMBIA = [[-79.2, -4.3], [-66.8, 12.6]];
  const MIRAR_EL_PAIS_MS = 4_000;
  const VIAJE_MS = 5_600;
  const PARADA_MS = 7_000;
  const INCLINACION = 56;
  const GIRO = 16;
  /** Grados de lado de lo que de lejos se ve como una sola ciudad: unos 30 km. */
  const LADO = 0.3;
  const MARGEN_DEL_PAIS = { top: 26, right: 12, bottom: 20, left: 12 };
  /** El precio va encima de su luz: la cámara baja un poco para que quede en medio. */
  const SITIO_DEL_PRECIO = { top: 70, right: 0, bottom: 0, left: 0 };
  const EN_CELULAR = '(max-width: 760px)';

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /** De lejos, las de una misma ciudad son una sola luz, más grande cuantas más tenga. */
  function porCiudad(luces) {
    const cuantas = new Map();
    for (const [lng, lat] of luces) {
      const clave = `${Math.round(lng / LADO)},${Math.round(lat / LADO)}`;
      const [n, x, y] = cuantas.get(clave) ?? [0, 0, 0];
      cuantas.set(clave, [n + 1, x + lng, y + lat]);
    }
    return [...cuantas.values()].map(([n, x, y]) => ({ type: 'Feature', properties: { n }, geometry: { type: 'Point', coordinates: [x / n, y / n] } }));
  }

  /** Las luces van sobre las calles y debajo de los nombres. */
  function encender(mapa, luces) {
    mapa.addSource('ciudades-con-luz', { type: 'geojson', data: { type: 'FeatureCollection', features: porCiudad(luces) } });
    mapa.addSource('luces', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'MultiPoint', coordinates: luces } } });
    const capa = (id, source, paint) => mapa.addLayer({ id, source, type: 'circle', paint: { 'circle-pitch-alignment': 'map', ...paint } }, 'barrios');
    // En un mapa más pequeño las ciudades están más juntas.
    const escala = Math.min(1, Math.max(0.55, mapa.getContainer().clientHeight / 760));
    const tamano = (base, por) => ['*', escala, ['+', base, ['*', por, ['sqrt', ['get', 'n']]]]];
    const seVa = segun(8, 1, 10.5, 0);
    capa('resplandor-de-ciudad', 'ciudades-con-luz', { 'circle-radius': tamano(7, 1.5), 'circle-color': color('dorado'), 'circle-blur': 1, 'circle-opacity': segun(8, 0.6, 10.5, 0) });
    capa('luz-de-ciudad', 'ciudades-con-luz', { 'circle-radius': tamano(1.4, 0.24), 'circle-color': color('dorado-claro'), 'circle-opacity': seVa });
    capa('resplandor', 'luces', { 'circle-radius': segun(9, 5, 14, 30), 'circle-color': color('dorado'), 'circle-blur': 1, 'circle-opacity': segun(8.5, 0, 11, 0.2, 14, 0.42) });
    capa('luz', 'luces', { 'circle-radius': segun(9, 1.2, 14, 4.4), 'circle-color': color('dorado-claro'), 'circle-pitch-scale': 'viewport', 'circle-opacity': segun(8.5, 0, 10.5, 1) });
  }

  function precio({ titulo, precio: pesos, rebaja }) {
    const caja = document.createElement('div');
    caja.className = 'entrada-precio';
    caja.innerHTML = `<p><b>${millones(pesos)}</b> ${diferenciaHTML(rebaja)}</p><p>${esc(titulo)}</p>`;
    return caja;
  }

  /** Va del país a cada parada y vuelve a empezar. `seguir` y `pausar` se pueden llamar en cualquier momento. */
  function recorrido(maplibre, mapa, paradas, alPais) {
    let turno = 0;
    let siguiente = 0;
    let puesta = null;
    const quitarPrecio = () => { puesta?.remove(); puesta = null; };
    const mover = (empezar) => new Promise((listo) => { mapa.once('moveend', listo); empezar(); });

    async function andar(mio) {
      while (mio === turno) {
        const cual = siguiente;
        quitarPrecio();
        const parada = paradas[cual];
        if (parada) {
          await mover(() => mapa.flyTo({
            center: [parada.lng, parada.lat], zoom: global.matchMedia(EN_CELULAR).matches ? 13.4 : 14.1, pitch: INCLINACION, bearing: cual % 2 ? GIRO : -GIRO,
            padding: SITIO_DEL_PRECIO, duration: VIAJE_MS, curve: 1.35, essential: true,
          }));
          if (mio !== turno) return;
          puesta = new maplibre.Marker({ element: precio(parada), anchor: 'bottom', offset: [0, -14] }).setLngLat([parada.lng, parada.lat]).addTo(mapa);
          siguiente = cual + 1;
          await mover(() => mapa.easeTo({ bearing: cual % 2 ? -GIRO : GIRO, duration: PARADA_MS, easing: (t) => t, essential: true }));
        } else {
          await mover(() => alPais(VIAJE_MS));
          if (mio !== turno) return;
          siguiente = 0;
          await new Promise((listo) => { setTimeout(listo, MIRAR_EL_PAIS_MS); });
        }
      }
    }
    return {
      seguir() { turno += 1; void andar(turno); },
      pausar() { turno += 1; mapa.stop(); },
    };
  }

  /** El botón que lo para. Escribir en el formulario también: nada se mueve al lado de lo que se está leyendo. */
  function conBoton(boton, viaje, formulario) {
    let andando = false;
    const poner = (si) => {
      andando = si;
      boton.classList.toggle('es-pausa', !si);
      boton.querySelector('span').textContent = si ? 'Pausar' : 'Seguir';
      if (si) viaje.seguir(); else viaje.pausar();
    };
    boton.hidden = false;
    boton.addEventListener('click', () => poner(!andando));
    formulario.addEventListener('focusin', () => { if (andando) poner(false); });
    poner(!formulario.contains(document.activeElement));
  }

  /** Dice si lo puso: con el ahorro de datos no. Si algo falla, lanza. En los dos casos se queda el dibujo que haya debajo. */
  async function montar({ caja, boton, formulario, luces, paradas }) {
    if (global.navigator.connection?.saveData) return false;
    const maplibre = await traerLibreria();
    const quieto = sinMovimiento();
    const mapa = crear(maplibre, { container: caja, interactive: false, bounds: COLOMBIA, fitBoundsOptions: { padding: MARGEN_DEL_PAIS }, maxPitch: 60 }, 'noche');
    mapa.addControl(new maplibre.AttributionControl({ compact: false }), 'bottom-right');
    let hayCalles = true;
    mapa.on('error', () => { hayCalles = false; });
    await mapa.once('load');
    encender(mapa, luces);
    caja.classList.add('es-listo');
    const alPais = (duration) => mapa.fitBounds(COLOMBIA, { padding: MARGEN_DEL_PAIS, pitch: 0, bearing: 0, duration, essential: true });
    // Si cambia el tamaño mientras se ve el país, se vuelve a encuadrar.
    mapa.on('resize', () => { if (mapa.getPitch() === 0 && !mapa.isMoving()) alPais(0); });
    if (quieto || !paradas.length) return true;
    setTimeout(() => {
      // Sin calles, bajar a una ciudad sería enseñar un fondo vacío.
      if (hayCalles) conBoton(boton, recorrido(maplibre, mapa, paradas, alPais), formulario);
    }, MIRAR_EL_PAIS_MS);
    return true;
  }

  global.RadarMapaAcceso = { montar };
})(globalThis);
