/**
 * Las secciones sin navegador: el código de `app.js` que arma el panel de filtros, cambia de
 * sección y busca, con los controles y la red en manos de la prueba.
 */
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { leerPublico } from './pagina-de-prueba.js';

/** La página escucha el control, y la prueba le avisa de que la persona lo cambió. */
function escuchable() {
  let escuchas: Array<() => void> = [];
  return {
    addEventListener(_: string, escucha: () => void) { escuchas = [...escuchas, escucha]; },
    avisar() { escuchas.forEach((escucha) => escucha()); },
  };
}

const campo = (id: string) => ({ id, tagName: 'INPUT', value: '', ...escuchable() });

/** Un desplegable como el del navegador: al cambiarle la lista se pierde lo elegido. */
function desplegable(id: string, opciones: string) {
  let options: Array<{ value: string; textContent: string }> = [];
  let elegida = 0;
  const pintar = (html: string) => {
    options = [...html.matchAll(/<option value="([^"]*)">([^<]*)<\/option>/g)]
      .map(([, value, textContent]) => ({ value, textContent }));
    elegida = 0;
  };
  pintar(opciones);
  return {
    id,
    tagName: 'SELECT',
    disabled: true,
    dataset: {} as Record<string, string>,
    get options() { return options; },
    get value() { return options[elegida]?.value ?? ''; },
    set value(valor: string) { elegida = options.findIndex((o) => o.value === valor); },
    get seLee() { return options[elegida]?.textContent ?? ''; },
    set innerHTML(html: string) { pintar(html); },
    appendChild(opcion: { value: string; textContent: string }) { options = [...options, opcion]; },
    ...escuchable(),
  };
}

type Desplegable = ReturnType<typeof desplegable>;
type Control = Desplegable | ReturnType<typeof campo>;

type Contestar<T extends string[] = []> = (...de: T) => Response | Promise<Response>;

/** Lo que contesta el servidor. Sin decir nada, cada sección trae las mismas tres ciudades. */
interface Red {
  /** El plan que declara el primer listado; hasta entonces no se sabe. */
  plan?: 'free';
  /** «Mi Radar», ya guardado. */
  radar?: { complete: true; city: string; budget: string; type: string[] };
  seccion?: Contestar<[fuente: string]>;
  barrios?: Contestar<[ciudad: string]>;
  /** El listado de esa búsqueda, si no vale el de siempre: una ficha, y el plan de arriba. */
  listado?(busqueda: string): Promise<Response> | undefined;
  /** Con esto hay sesión: sin ella los guardados no se le piden al servidor. */
  guardados?: Contestar;
}

export const conCiudades = (...cities: string[]): Response => Response.json({ cities, types: [], banks: [] });
export const conBarrios = (...zones: string[]): Response => Response.json({ zones });
/** Lo que pone el proxy en lugar de cualquier error del servidor. */
export const paginaDeError = (): Response => new Response('<html>Service is not reachable</html>', { status: 502 });

/** Deja que terminen las respuestas que ya llegaron. */
export const alLlegar = (): Promise<void> => new Promise((listo) => { setTimeout(listo, 5); });

/** Una respuesta que no llega hasta que la prueba la suelta. */
export function enCamino() {
  let soltar: (respuesta: Response) => void = () => {};
  const respuesta = new Promise<Response>((llega) => { soltar = llega; });
  return { respuesta, soltar: (r: Response) => { soltar(r); return alLlegar(); } };
}

const FUNCIONES = [
  'valoresDelPanel', 'montarPanel', 'fSelect', 'fSelectDependiente', 'fRange', 'fStratum', 'loOfrece',
  'restaurarValorDeFiltro', 'pedirBarrios', 'ponerBarrios', 'repopZones', 'traerBarrios', 'restaurarFiltrosCompatibles',
  'aplicarEstadoDeLaUrl', 'filtrosDeLosControles', 'busquedaComoQuery', 'sincronizarUrl', 'tiposDePreferencia',
  'readFilters',
];
const ASINCRONAS = [
  'buildFilters', 'reconstruirFiltrosConservandoValores', 'completarFiltrosPendientesDeLaUrl',
  'restaurarDesdeUrl', 'activarPestana', 'applyRadarPreferences', 'load', 'loadGuardados',
];
const VARIABLES = [
  'PAGE_SIZE', 'PAGE_SIZE_BUSCADOR', 'state', 'panelEnBlanco', 'planDelServidor', 'planActual', 'radarPrefsYaAplicadas',
  'barriosPorCiudad', 'cambioDeSeccion', 'porPoner', 'cambioSinEscribir', 'empujarProximaUrl', 'estadoUrlPendiente',
];
/** Lo que solo pinta. */
const SIN_EFECTO = [
  'updateFilterCount', 'setFiltersOpen', 'renderLeyenda', 'renderRadarSetup', 'aplicarVistaDePestana', 'showToast',
  'suave', 'renderLoadingSkeletons', 'clearLoadingSkeletons', 'renderCards', 'renderAvisoBloqueo', 'pintarVacio',
  'renderPager', 'renderVecinas', 'emptyState', 'botonReintentar', 'updateFavCount', 'authHeaders', 'loadHome',
];

export async function abrirPanel(red: Red = {}) {
  const [app, urlEstado] = await Promise.all([leerPublico('app.js'), leerPublico('url-estado.js')]);
  const trozo = (patron: string) => new RegExp(patron, 'm').exec(app)?.[0] ?? assert.fail(`app.js ya no trae ${patron}`);

  let panel: Control[] = [];
  const filtros = {
    set innerHTML(html: string) {
      panel = [...html.matchAll(/<select id="(f-\w+)"[^>]*>([\s\S]*?)<\/select>|<input [^>]*id="(f-\w+)"/g)]
        .map(([, id, opciones, deEscribir]) => (deEscribir ? campo(deEscribir) : desplegable(id, opciones)));
    },
    querySelectorAll: () => panel,
  };
  let limpiar = () => {};
  let volver = (_: { state: null }) => {};
  /** La búsqueda que sale cuando se deja de escribir. */
  let alDejarDeEscribir: (() => void) | null = null;
  /** Lo que se lee encima del listado. */
  let resultado = '';
  const otros: Record<string, object> = {
    filters: filtros,
    clear: { addEventListener: (_: string, alPulsar: () => void) => { limpiar = alPulsar; } },
    ...Object.fromEntries(['b-city', 'b-type'].map((id) => [id, desplegable(id, '')])),
    'b-fuente': desplegable('b-fuente', '<option value="todas">Todas las fuentes</option>'),
    'b-price': campo('b-price'),
  };
  const elResto = { style: {}, classList: { toggle() {} }, scrollIntoView() {}, addEventListener() {} };
  const location = { search: '', pathname: '/' };
  const barriosPedidos: string[] = [];
  const direcciones: Array<{ busqueda: string; pasoNuevo: boolean }> = [];
  /** Los listados pedidos, en orden: la sección y los filtros que había puestos. */
  const busquedas: string[] = [];
  const contestar = (ruta: string): Response | Promise<Response> => {
    const { pathname, searchParams } = new URL(ruta, 'http://radar.test');
    const [fuente, ciudad] = [searchParams.get('source') ?? '', searchParams.get('city')];
    if (pathname === '/api/remate-banks') return Response.json({ banks: [] });
    if (pathname === '/api/favorites') return red.guardados?.() ?? assert.fail('nadie esperaba guardados');
    if (pathname !== '/api/facets') {
      const busqueda = web.buscado();
      busquedas.push(busqueda);
      return red.listado?.(busqueda) ?? Response.json({ data: [], total: 1, page: 1, pages: 1, plan: red.plan ?? 'pro' });
    }
    if (!ciudad) return red.seccion?.(fuente) ?? conCiudades('medellin', 'cali', 'bogota');
    barriosPedidos.push(ciudad);
    return red.barrios?.(ciudad) ?? conBarrios('belen', 'laureles');
  };
  const contexto = vm.createContext({
    $: (id: string) => panel.find((el) => el.id === id) ?? otros[id] ?? (id.startsWith('f-') ? null : elResto),
    document: {
      createElement: () => ({ value: '', textContent: '' }),
      querySelector: () => null,
      querySelectorAll: (selector: string) => (selector.startsWith('#filters') ? panel : []),
    },
    window: {
      setTimeout: (buscar: () => void) => { alDejarDeEscribir = buscar; },
      clearTimeout: () => { alDejarDeEscribir = null; },
      addEventListener: (_: string, alVolver: typeof volver) => { volver = alVolver; },
    },
    location, URLSearchParams, AbortSignal, console: { warn() {}, error() {} },
    radarPreferences: red.radar ?? {}, auth: { token: red.guardados ? 'con-sesion' : null },
    guestFavorites: new Map(), favSet: new Set(), TABLA_CRECE: [], mobileQuery: { matches: false },
    historial: {
      escribir: (busqueda: string, pasoNuevo: boolean) => { direcciones.push({ busqueda, pasoNuevo }); },
      alVolver: () => true,
    },
    nombreCiudad: String, nombreLugar: String, typeLbl: String, srcLbl: String, cap: String, esc: String,
    ...Object.fromEntries(SIN_EFECTO.map((nombre) => [nombre, () => {}])),
    setResultText: (texto: string) => { resultado = texto; },
    fetch: async (ruta: string) => contestar(ruta),
    fetchConSesion: async (ruta: string) => contestar(ruta),
  });
  vm.runInContext(urlEstado, contexto);
  vm.runInContext([
    trozo('^const ORDERS = \\{[\\s\\S]*?^\\};'),
    trozo('^const LECTURA_DE_FILTRO = .*$'),
    ...VARIABLES.map((nombre) => trozo(`^(?:let|const) ${nombre} = .*;$`)),
    ...FUNCIONES.map((nombre) => trozo(`^function ${nombre}\\([\\s\\S]*?^\\}`)),
    ...ASINCRONAS.map((nombre) => trozo(`^async function ${nombre}\\([\\s\\S]*?^\\}`)),
    trozo("^\\$\\('clear'\\)\\.addEventListener\\([\\s\\S]*?^\\}\\);"),
    trozo("^window\\.addEventListener\\('popstate'[\\s\\S]*?^\\}\\);"),
    'this.buscado = () => busquedaComoQuery(state.tab, state.page, filtrosDeLosControles());',
    'this.aplicarRadar = () => applyRadarPreferences(radarPreferences, true);',
    `this.montarBuscador = () => ${trozo('^\\(function buscadorPrincipal\\(\\) \\{[\\s\\S]*?^\\}\\)\\(\\);')}`,
  ].join('\n'), contexto);
  const web = contexto as unknown as {
    window: { RadarBuscador: { aplicar(peticion: { fuente?: string; ciudad: string }): Promise<{ ok: boolean }> } };
    montarBuscador(): void;
    buscado(): string;
    aplicarRadar(): Promise<void>;
    traerBarrios(): void;
    activarPestana(seccion: string): Promise<boolean>;
    restaurarFiltrosCompatibles(previos: Map<string, string>): void;
    aplicarEstadoDeLaUrl(estado: { filtros: Record<string, string> }): void;
    reconstruirFiltrosConservandoValores(): Promise<void>;
    restaurarDesdeUrl(): Promise<void>;
  };

  const control = (id: string) => panel.find((el) => el.id === id) ?? assert.fail(`el panel no trae ${id}`);
  /** Lo que hace la persona: cambia el control y la página se entera. */
  const cambiar = (id: string, valor: string) => {
    const el = control(id);
    el.value = valor;
    el.avisar();
  };
  return {
    web, barriosPedidos, busquedas, direcciones, cambiar,
    /** Los controles que hay ahora mismo. */
    get controles() { return panel.map((el) => el.id); },
    get ciudad() { return control('f-city') as Desplegable; },
    get barrio() { return control('f-zone') as Desplegable; },
    get resultado() { return resultado; },
    elegirCiudad: (ciudad: string) => cambiar('f-city', ciudad),
    /** Pasa el rato que la página espera antes de buscar lo que se escribe. */
    dejarDeEscribir: () => { alDejarDeEscribir?.(); return alLlegar(); },
    limpiar: () => { limpiar(); return alLlegar(); },
    /** Buscar desde la portada o por encargo del asistente: es el mismo camino. */
    buscar(peticion: { fuente?: string; ciudad: string }) {
      web.montarBuscador();
      return web.window.RadarBuscador.aplicar(peticion);
    },
    abrirEnlace(busqueda: string) {
      location.search = busqueda;
      return web.restaurarDesdeUrl();
    },
    /** «Atrás» o «adelante» hasta esa dirección. */
    volverA(busqueda: string) {
      location.search = busqueda;
      volver({ state: null });
      return alLlegar();
    },
  };
}
