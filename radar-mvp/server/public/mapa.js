'use strict';

/**
 * Los mapas de Radar: el de cada ficha y el de «Crea tu cuenta».
 *
 * Las calles son de OpenStreetMap y las sirve OpenFreeMap, sin llave y sin cookies, así que el mapa sale siempre
 * y no hay que pedir permiso. Se pintan con los colores y la letra de `sistema.css`. MapLibre, que las dibuja,
 * pesa: baja solo cuando hay un mapa que enseñar.
 *
 * Guion clásico: cuelga de `globalThis`.
 */
(function (global) {
  const VERSION = '/vendor/maplibre-6.23.1/';
  const CALLES = 'https://tiles.openfreemap.org/planet';
  const ATRIBUCION = '© <a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> '
    + '<a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a> '
    + '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';

  const sinMovimiento = () => global.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let libreria = null;
  function traerLibreria() {
    libreria ??= (async () => {
      const hoja = document.createElement('link');
      hoja.rel = 'stylesheet';
      hoja.href = `${VERSION}maplibre-gl.css`;
      // Delante de las demás: lo que ajusta Radar tiene que ganar.
      document.head.prepend(hoja);
      const maplibre = await import(`${VERSION}maplibre-gl.mjs`);
      maplibre.setWorkerUrl(`${VERSION}maplibre-gl-worker.mjs`);
      return maplibre;
    })().catch((error) => { libreria = null; throw error; });
    return libreria;
  }

  /* ── El dibujo ── */

  const color = (nombre) => getComputedStyle(document.documentElement).getPropertyValue(`--${nombre}`).trim();
  /** Los de día son los de la ficha y los de noche los de la portada. */
  const COLORES = {
    dia: { suelo: 'lavanda', agua: 'lila-claro', parque: 'lavanda-2', edificio: 'linea', borde: 'linea', calle: 'blanco', via: 'blanco', letra: 'gris', letraFuerte: 'tinta', halo: 'lavanda' },
    noche: { suelo: 'noche', agua: 'negro', parque: 'noche', edificio: 'noche-2', borde: 'negro', calle: 'noche-3', via: 'lila', letra: 'lila-claro', letraFuerte: 'blanco', halo: 'noche' },
  };
  const LETRA = ['Barlow Semi Condensed Medium', 'Barlow Semi Condensed'];
  const NOMBRE = ['coalesce', ['get', 'name:es'], ['get', 'name']];
  /** Un valor que cambia con el acercamiento: `segun(8, 1, 16, 12)`. */
  const segun = (...pares) => ['interpolate', ['exponential', 1.5], ['zoom'], ...pares];
  const lineas = (...clases) => ['all', ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false], ['match', ['get', 'class'], clases, true, false]];

  /** Desde esta altura se piden calles en el mapa de noche. Más lejos basta la silueta, que ya está aquí. */
  const CON_CALLES = 12;
  /** La silueta es de trazo grueso: de cerca se le ven los picos. Entre estas dos alturas se va, y quedan las luces. */
  const [SE_VE_EL_PAIS, YA_NO_SE_VE] = [6.4, 8.2];

  function estilo(momento) {
    const c = Object.fromEntries(Object.entries(COLORES[momento]).map(([que, nombre]) => [que, color(nombre)]));
    const deNoche = momento === 'noche';
    const calles = { source: 'calles', type: 'line', layout: { 'line-cap': 'round', 'line-join': 'round' } };
    const letras = (talla, orden) => ({ 'text-font': LETRA, 'text-size': talla, 'text-max-width': 7, 'symbol-sort-key': orden });
    const tinta = (fuerte) => ({ 'text-color': fuerte ? c.letraFuerte : c.letra, 'text-halo-color': c.halo, 'text-halo-width': 1.6 });
    // De noche el nombre va encima de su sitio: ahí es donde caen las luces.
    const encima = deNoche ? { 'text-anchor': 'bottom', 'text-offset': [0, -0.7], 'text-padding': 22 } : { 'text-padding': 8 };
    const rotulo = (id, clases, desde, talla, fuerte = false) => ({
      id, source: 'calles', 'source-layer': 'place', type: 'symbol', minzoom: desde, filter: ['match', ['get', 'class'], clases, true, false],
      layout: { 'text-field': NOMBRE, ...letras(talla, ['coalesce', ['get', 'rank'], 99]), ...encima }, paint: tinta(fuerte),
    });
    const delPais = (que) => ({ source: 'pais', maxzoom: YA_NO_SE_VE, filter: ['==', ['get', 'que'], que] });
    const seVa = ['interpolate', ['linear'], ['zoom'], SE_VE_EL_PAIS, 1, YA_NO_SE_VE, 0];
    return {
      version: 8,
      sources: {
        calles: { type: 'vector', url: CALLES, attribution: ATRIBUCION, ...(deNoche ? { minzoom: CON_CALLES } : {}) },
        ...(deNoche ? { pais: { type: 'geojson', data: '/colombia.json' } } : {}),
      },
      layers: [
        // De lejos el fondo es el mar; de cerca, el suelo.
        { id: 'suelo', type: 'background', paint: { 'background-color': deNoche ? ['interpolate', ['linear'], ['zoom'], SE_VE_EL_PAIS, c.agua, YA_NO_SE_VE, c.suelo] : c.suelo } },
        ...(deNoche ? [
          { id: 'tierra', type: 'fill', ...delPais('tierra'), paint: { 'fill-color': c.suelo } },
          { id: 'pais', type: 'fill', ...delPais('pais'), paint: { 'fill-color': color('noche-2'), 'fill-opacity': seVa } },
          { id: 'frontera', type: 'line', ...delPais('pais'), paint: { 'line-color': color('noche-3'), 'line-width': 1, 'line-opacity': seVa } },
        ] : []),
        { id: 'parques', source: 'calles', 'source-layer': 'park', type: 'fill', paint: { 'fill-color': c.parque } },
        { id: 'zonas-verdes', source: 'calles', 'source-layer': 'landcover', type: 'fill', filter: ['match', ['get', 'class'], ['wood', 'grass'], true, false], paint: { 'fill-color': c.parque } },
        { id: 'agua', source: 'calles', 'source-layer': 'water', type: 'fill', paint: { 'fill-color': c.agua, 'fill-opacity': deNoche ? 1 : 0.55 } },
        { id: 'rios', source: 'calles', 'source-layer': 'waterway', type: 'line', paint: { 'line-color': c.agua, 'line-width': segun(9, 0.6, 16, 4), 'line-opacity': deNoche ? 1 : 0.55 } },
        ...(deNoche ? [] : [{ id: 'borde-de-calle', ...calles, 'source-layer': 'transportation', minzoom: 13, filter: lineas('minor', 'service', 'tertiary', 'secondary', 'primary', 'trunk', 'motorway'), paint: { 'line-color': c.borde, 'line-width': segun(13, 2.4, 18, 24) } }]),
        { id: 'calles', ...calles, 'source-layer': 'transportation', minzoom: 12, filter: lineas('minor', 'service'), paint: { 'line-color': c.calle, 'line-width': deNoche ? segun(12, 0.5, 16, 3) : segun(13, 1.2, 18, 20), 'line-opacity': segun(12, 0, 13, 1) } },
        { id: 'vias', ...calles, 'source-layer': 'transportation', filter: lineas('tertiary', 'secondary', 'primary'), paint: { 'line-color': c.via, 'line-width': deNoche ? segun(9, 0.5, 16, 4) : segun(9, 0.8, 18, 24), 'line-opacity': deNoche ? segun(12, 0, 13, 0.62) : 1 } },
        { id: 'autopistas', ...calles, 'source-layer': 'transportation', filter: lineas('trunk', 'motorway'), paint: { 'line-color': c.via, 'line-width': deNoche ? segun(6, 0.5, 16, 6) : segun(6, 0.8, 18, 28), 'line-opacity': deNoche ? segun(12, 0, 13, 0.8) : 1 } },
        deNoche
          ? { id: 'edificios', source: 'calles', 'source-layer': 'building', type: 'fill-extrusion', minzoom: 13, paint: { 'fill-extrusion-color': c.edificio, 'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 6], 'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0], 'fill-extrusion-opacity': 0.9 } }
          : { id: 'edificios', source: 'calles', 'source-layer': 'building', type: 'fill', minzoom: 15, paint: { 'fill-color': c.edificio, 'fill-opacity': 0.7 } },
        ...(deNoche ? [] : [{
          id: 'nombres-de-calle', source: 'calles', 'source-layer': 'transportation_name', type: 'symbol', minzoom: 14,
          layout: { 'symbol-placement': 'line', 'text-field': NOMBRE, ...letras(13, 0), 'symbol-spacing': 320 },
          paint: { 'text-color': c.letra, 'text-halo-color': c.calle, 'text-halo-width': 1.6 },
        }]),
        rotulo('barrios', deNoche ? ['suburb'] : ['suburb', 'neighbourhood', 'quarter'], deNoche ? 13 : 12.5, 14),
        ...(deNoche
          ? [{ id: 'ciudades', type: 'symbol', ...delPais('ciudad'), maxzoom: CON_CALLES - 1, layout: { 'text-field': ['get', 'nombre'], ...letras(segun(4, 13, 10, 19), ['get', 'orden']), ...encima, 'text-padding': 3 }, paint: tinta(true) }]
          : [rotulo('pueblos', ['town', 'village'], 10, 14), rotulo('ciudades', ['city'], 4, segun(4, 13, 12, 22), true)]),
      ],
    };
  }

  /** Lanza si el navegador no puede dibujarlo: algunos equipos lo traen apagado. */
  function crear(maplibre, opciones, momento) {
    return new maplibre.Map({ style: estilo(momento), attributionControl: false, dragRotate: false, pitchWithRotate: false, fadeDuration: sinMovimiento() ? 0 : 300, ...opciones });
  }

  /* ── El de una ficha ── */

  const TEXTOS = {
    'NavigationControl.ZoomIn': 'Acercar', 'NavigationControl.ZoomOut': 'Alejar', 'AttributionControl.ToggleAttribution': 'De dónde sale el mapa',
    'Map.Title': 'Mapa', 'CooperativeGesturesHandler.WindowsHelpText': 'Usa Ctrl y la rueda para acercar el mapa',
    'CooperativeGesturesHandler.MacHelpText': 'Usa ⌘ y la rueda para acercar el mapa', 'CooperativeGesturesHandler.MobileHelpText': 'Usa dos dedos para mover el mapa',
  };
  /** Lo que abarca el círculo y desde qué altura se mira, según lo que se sepa del sitio. */
  const VISTAS = {
    punto: { radio: 200, acercar: 15.2 },
    kilometro: { radio: 800, acercar: 13.4 },
    sector: { radio: 800, acercar: 13.4 },
    municipio: { radio: 0, acercar: 11.4 },
    'municipio-probable': { radio: 0, acercar: 11.4 },
  };
  const METROS_POR_GRADO = 111_320;
  function circulo({ lat, lng }, metros) {
    const lados = 72;
    const alto = metros / METROS_POR_GRADO;
    const ancho = alto / Math.cos((lat * Math.PI) / 180);
    const puntos = Array.from({ length: lados + 1 }, (_, i) => {
      const giro = (i / lados) * 2 * Math.PI;
      return [lng + ancho * Math.cos(giro), lat + alto * Math.sin(giro)];
    });
    return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [puntos] } };
  }
  const deLaCaja = ({ dataset }) => ({ lat: Number(dataset.lat), lng: Number(dataset.lng), nivel: dataset.nivel });

  function marcar(mapa, donde) {
    const { radio } = VISTAS[donde.nivel];
    const figuras = {
      type: 'FeatureCollection',
      features: [
        ...(radio ? [circulo(donde, radio)] : []),
        ...(donde.nivel === 'punto' ? [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [donde.lng, donde.lat] } }] : []),
      ],
    };
    if (mapa.getSource('donde')) { mapa.getSource('donde').setData(figuras); return; }
    mapa.addSource('donde', { type: 'geojson', data: figuras });
    mapa.addLayer({ id: 'donde-area', source: 'donde', type: 'fill', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': color('morado'), 'fill-opacity': 0.16 } }, 'barrios');
    mapa.addLayer({ id: 'donde-borde', source: 'donde', type: 'line', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'line-color': color('morado'), 'line-width': 2 } }, 'barrios');
    // El mismo punto que marca el precio en la regla.
    mapa.addLayer({ id: 'donde-punto', source: 'donde', type: 'circle', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 8, 'circle-color': color('dorado'), 'circle-stroke-color': color('morado-oscuro'), 'circle-stroke-width': 3 } });
  }

  let puesto = null;
  /** Quita el de la ficha anterior: el navegador solo aguanta unos cuantos abiertos. */
  function quitar() {
    puesto?.vigia?.disconnect();
    puesto?.mapa?.remove();
    puesto = null;
  }

  async function dibujar(este) {
    const { caja } = este;
    try {
      const maplibre = await traerLibreria();
      if (puesto !== este) return;
      const donde = deLaCaja(caja);
      const mapa = crear(maplibre, {
        container: caja, center: [donde.lng, donde.lat], zoom: VISTAS[donde.nivel].acercar, minZoom: 5, maxZoom: 17,
        // Con un dedo o con la rueda se baja por la página. El mapa pide dos dedos.
        cooperativeGestures: true, locale: TEXTOS,
      }, 'dia');
      este.mapa = mapa;
      mapa.addControl(new maplibre.NavigationControl({ showCompass: false }), 'top-right');
      mapa.addControl(new maplibre.AttributionControl({ compact: false }), 'bottom-right');
      mapa.touchZoomRotate.disableRotation();
      // MapLibre se da por cargado aunque no haya llegado ninguna calle, así que se mira si llegó alguna.
      let hayCalles = false;
      const decir = () => {
        caja.classList.toggle('es-listo', hayCalles);
        caja.classList.toggle('es-fallo', !hayCalles);
      };
      mapa.on('error', decir);
      mapa.on('sourcedata', ({ sourceId, tile }) => {
        if (hayCalles || sourceId !== 'calles' || !tile) return;
        hayCalles = true;
        if (caja.classList.contains('es-fallo')) decir();
      });
      mapa.once('load', () => { marcar(mapa, deLaCaja(caja)); decir(); });
    } catch {
      caja.classList.add('es-fallo');
    }
  }

  const ANTES_DE_LLEGAR = '900px 0px';
  /** Pone el mapa de la ficha que haya en `raiz`. Empieza a bajar un poco antes de que se vea. */
  function montar(raiz) {
    quitar();
    const caja = raiz.querySelector('[data-mapa]');
    if (!caja) return;
    const este = { caja, mapa: null, vigia: null };
    puesto = este;
    este.vigia = new IntersectionObserver((vistos) => {
      if (!vistos.some((v) => v.isIntersecting)) return;
      este.vigia.disconnect();
      void dibujar(este);
    }, { rootMargin: ANTES_DE_LLEGAR });
    este.vigia.observe(caja);
  }

  /** Se supo más tarde dónde queda: los avisos vecinos sitúan el sector del que solo publica el municipio. */
  function situar(raiz, ubicacion) {
    const caja = raiz.querySelector('[data-mapa]');
    if (!caja || !ubicacion || !VISTAS[ubicacion.nivel]) return;
    Object.assign(caja.dataset, { lat: ubicacion.lat, lng: ubicacion.lng, nivel: ubicacion.nivel });
    const mapa = puesto?.caja === caja ? puesto.mapa : null;
    if (!mapa) return;
    mapa.jumpTo({ center: [ubicacion.lng, ubicacion.lat], zoom: VISTAS[ubicacion.nivel].acercar });
    if (mapa.getSource('donde')) marcar(mapa, ubicacion);
  }

  global.RadarMapa = { montar, situar, quitar, traerLibreria, crear, color, segun, sinMovimiento };
})(globalThis);
