/**
 * Las secciones sin navegador: el código de `app.js` que arma el panel de filtros, cambia de
 * sección y busca, con los controles y la red en manos de la prueba.
 */
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { nombreDeCiudad } from '../nombres.js';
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
function desplegable(id: string, opciones: string, atributos = '') {
  let options: Array<{ value: string; textContent: string }> = [];
  let elegida = 0;
  const pintar = (html: string) => {
    const leidas = [...html.matchAll(/<option value="([^"]*)"( selected)?>([^<]*)<\/option>/g)];
    options = leidas.map(([, value, , textContent]) => ({ value, textContent }));
    elegida = Math.max(0, leidas.findIndex(([, , selected]) => selected));
  };
  pintar(opciones);
  return {
    id,
    tagName: 'SELECT',
    disabled: false,
    dataset: Object.fromEntries([...atributos.matchAll(/data-(\w+)="([^"]*)"/g)].map(([, dato, valor]) => [dato, valor])),
    get options() { return options; },
    get value() { return options[elegida]?.value ?? ''; },
    set value(valor: string) { elegida = options.findIndex((o) => o.value === valor); },
    get seLee() { return options[elegida]?.textContent ?? ''; },
    set innerHTML(html: string) { pintar(html); },
    appendChild(opcion: { value: string; textContent: string }) { options = [...options, opcion]; },
    ...escuchable(),
  };
}

/** Los desplegables escritos en un trozo de página. */
const DESPLEGABLE = '<select id="([\\w-]+)"([^>]*)>([\\s\\S]*?)</select>';

type Desplegable = ReturnType<typeof desplegable>;
type Control = Desplegable | ReturnType<typeof campo>;

type Contestar<T extends string[] = []> = (...de: T) => Response | Promise<Response>;

interface MiRadar { complete: true; city: string; budget: string; type: string[] }

/** Lo que contesta el servidor. Sin decir nada, cada sección trae las mismas tres ciudades. */
interface Red {
  /** El plan que declara cada listado; hasta el primero no se sabe. */
  plan?: 'free';
  /** «Mi Radar», ya guardado en este navegador. */
  radar?: MiRadar;
  /** Con esto hay sesión, y su cuenta se pide al abrir la página. */
  cuenta?: Contestar;
  seccion?: Contestar<[fuente: string]>;
  barrios?: Contestar<[ciudad: string]>;
  /** El listado de esa búsqueda, si no vale el de siempre: una ficha, y el plan de arriba. */
  listado?(busqueda: string): Response | Promise<Response> | undefined;
  /** Con esto hay sesión: sin ella los guardados no se le piden al servidor. */
  guardados?: Contestar;
}

export const conCiudades = (...cities: string[]): Response => (
  Response.json({ cities, types: ['house'], banks: [{ source: 'bbva', count: 1 }] })
);
export const conBarrios = (...zones: string[]): Response => Response.json({ zones });
export const conListado = (plan = 'pro', total = 1): Response => Response.json({ data: [], total, page: 1, pages: 1, plan });
export const conCuenta = (preferences: MiRadar | null): Response => (
  Response.json({ ok: true, user: {}, favorites: [], account: { preferences, simulations: [], alerts: [] } })
);
/** La base muda. */
export const nunca = (): Promise<Response> => new Promise(() => {});
/** Lo que pone el proxy en lugar de cualquier error del servidor. */
export const paginaDeError = (): Response => new Response('<html>Service is not reachable</html>', { status: 502 });

/** Los que esperan opciones de la base. */
const conLista = (controles: Control[]) => controles.filter((el) => 'dataset' in el && el.dataset.lista);

/** Deja que terminen las respuestas que ya llegaron. */
export const alLlegar = (): Promise<void> => new Promise((listo) => { setTimeout(listo, 5); });

/** Una respuesta que no llega hasta que la prueba la suelta. */
export function enCamino() {
  let soltar: (respuesta: Response) => void = () => {};
  const respuesta = new Promise<Response>((llega) => { soltar = llega; });
  return { respuesta, soltar: (r: Response) => { soltar(r); return alLlegar(); } };
}

/** Las ciudades que hoy tienen inventario, según las cifras generales. */
const CON_FICHAS = ['medellin', 'envigado', 'cali', 'yumbo'];

/** Los filtros que la API llama de otra forma que la dirección. */
const EN_LA_DIRECCION: Record<string, string> = { bedroomsMin: 'beds', desbloqueadas: 'mias' };

const FUNCIONES = [
  'valoresDelPanel', 'vaciarFiltros', 'buildFilters', 'htmlDeFiltros', 'fLista', 'fRange', 'fStratum', 'pedirLista', 'olvidarLista', 'ponerOpciones',
  'traerListas', 'quitarBarrio', 'mostrarMisFichas', 'readFilters', 'tiposDePreferencia', 'ponerCiudadesDelRadar',
  'ponerFiltros', 'loOfrece', 'restaurarValorDeFiltro', 'filtrosDeLosControles', 'busquedaComoQuery', 'sincronizarUrl',
  'restaurarDesdeUrl', 'ponerRadar', 'vecinasDisponibles', 'renderVecinas', 'normalizeRadarPreferences',
  'ponerRadarDeLaCuenta', 'ponerLoDeLaCuenta', 'ponerLoGuardado', 'pintarCorazones', 'marcarPestana',
];
const ASINCRONAS = [
  'aplicarRadar', 'activarPestana', 'load', 'loadGuardados', 'pedirJSON', 'initAuth', 'pedirALaCuenta', 'pedirGuardados',
  'leerLaCuenta',
];
const VARIABLES = [
  'PAGE_SIZE', 'PAGE_SIZE_BUSCADOR', 'state', 'facetas', 'LISTA_VALE_MS', 'listasPedidas', 'planDelServidor', 'planActual',
  'radarPrefsYaAplicadas', 'entradaEnPortales', 'empujarProximaUrl', 'REINTENTOS_DE_LA_CUENTA', 'favKey',
  'corazones', 'deCamino', 'confirmados', 'marcar', 'comoLista', 'listasDeGuardados', 'listaPuesta',
  'fPrecioRapido', 'filtrosPuestos', 'ultimoAviso',
];
/** Lo que solo pinta. */
const SIN_EFECTO = [
  'updateFilterCount', 'repartirFiltros', 'setFiltersOpen', 'limpiarAlrededor', 'pintarFichas', 'alPrincipio', 'renderLeyenda', 'renderRadarSetup', 'refrescarMiRadar', 'aplicarVistaDePestana', 'showToast',
  'suave', 'renderLoadingSkeletons', 'clearLoadingSkeletons', 'renderCards', 'renderAvisoBloqueo', 'pintarVacio',
  'renderPager', 'emptyState', 'botonReintentar', 'updateFavCount', 'loadHome', 'renderAuthBar', 'paintFavs',
  'sumarLoDeAntes', 'ponerGuestSimulations', 'darLaBienvenidaSiHaceFalta', 'esSimulacion', 'esLaDeMiRadar', 'pintarBotonDeGuardar',
  'repintarSimulaciones',
];

export async function abrirPanel(red: Red = {}) {
  const [app, urlEstado, pagina] = await Promise.all(['app.js', 'url-estado.js', 'index.html'].map(leerPublico));
  const trozo = (patron: string) => new RegExp(patron, 'm').exec(app)?.[0] ?? assert.fail(`app.js ya no trae ${patron}`);

  /** Lo que hay en cada caja de los filtros. En qué caja cae cada uno depende del ancho, y aquí da igual. */
  let panel: Control[] = [];
  const cajaDeFiltros = () => {
    let suyos: Control[] = [];
    return {
      set innerHTML(html: string) {
        panel = panel.filter((el) => !suyos.includes(el));
        suyos = [...html.matchAll(new RegExp(`${DESPLEGABLE}|<input [^>]*id="([\\w-]+)"`, 'g'))]
          .filter(([, id, , , deEscribir]) => (id ?? deEscribir).startsWith('f-'))
          .map(([, id, atributos, opciones, deEscribir]) => (deEscribir ? campo(deEscribir) : desplegable(id, opciones, atributos)));
        panel = [...panel, ...suyos];
        if (html.includes('id="mis-fichas"')) misFichas = { hidden: /id="mis-fichas"[^>]* hidden/.test(html) };
        else if (!panel.some((el) => el.id === 'f-desbloqueadas')) misFichas = null;
      },
    };
  };
  const filtros = {
    querySelectorAll: (selector: string) => (selector === '[data-lista]' ? conLista(panel) : panel),
  };
  /** La caja de «Mis fichas»: está siempre en el panel, y se enseña o no. */
  let misFichas: { hidden: boolean } | null = null;
  /** Las ciudades vecinas que se ofrecen encima del listado, y lo que hace pulsar cada una. */
  let vecinas = new Map<string, () => void>();
  let limpiar = () => {};
  let volver = (_: { state: null }) => {};
  /** La búsqueda que sale cuando se deja de escribir. */
  let alDejarDeEscribir: (() => void) | null = null;
  /** Volver a pedir la cuenta que no cargó, que la página hace pasado un rato. */
  let reintentarLaCuenta = () => {};
  /** Lo que se lee encima del listado. */
  let resultado = '';
  /** La caja de búsqueda de la portada. */
  const caja = [...pagina.matchAll(new RegExp(DESPLEGABLE, 'g'))]
    .map(([, id, atributos, opciones]) => desplegable(id, opciones, atributos));
  const otros: Record<string, object> = {
    filters: filtros,
    'filtros-barra': cajaDeFiltros(),
    'filtros-orden': cajaDeFiltros(),
    'filtros-campos': cajaDeFiltros(),
    ...Object.fromEntries(caja.map((el) => [el.id, el])),
    'buscador-form': { addEventListener() {}, querySelectorAll: () => conLista(caja) },
    'setup-city': desplegable('setup-city', ''),
    vecinas: {
      set innerHTML(html: string) {
        vecinas = new Map([...html.matchAll(/data-vecina="([^"]*)"/g)].map(([, ciudad]) => [ciudad, () => {}]));
      },
      querySelectorAll: () => [...vecinas.keys()].map((vecina) => ({
        dataset: { vecina },
        addEventListener: (_: string, alPulsar: () => void) => { vecinas.set(vecina, alPulsar); },
      })),
    },
    'b-price': campo('b-price'),
  };
  const elResto = { style: {}, classList: { toggle() {} }, scrollIntoView() {}, addEventListener() {} };
  const location = { search: '', pathname: '/' };
  /** Las listas de los desplegables: `bancos`, `portal/medellin` si son sus barrios. */
  const listasPedidas: string[] = [];
  const direcciones: Array<{ busqueda: string; pasoNuevo: boolean }> = [];
  /** Los listados tal como se le piden a la API, en orden y escritos como la dirección. */
  const busquedas: string[] = [];
  /** Lo que se pidió sin decir cuánto se espera: con la base muda, no acabaría nunca. */
  const sinPlazo: string[] = [];
  const comoDireccion = (seccion: string, pedido: URLSearchParams) => web.busquedaComoQuery(
    seccion,
    Number(pedido.get('page')),
    Object.fromEntries([...pedido].map(([filtro, valor]) => (
      [EN_LA_DIRECCION[filtro] ?? filtro, /^(price|bid)/.test(filtro) ? String(Number(valor) / 1e6) : valor]
    ))),
  );
  const contestar = (ruta: string): Response | Promise<Response> => {
    const { pathname, searchParams } = new URL(ruta, 'http://radar.test');
    const [fuente, ciudad] = [searchParams.get('source') ?? '', searchParams.get('city')];
    if (pathname === '/api/remate-banks') return Response.json({ banks: [{ name: 'Banco de ejemplo', count: 3 }] });
    // La cuenta se pide en varios pasos, y lo que se diga vale para todos.
    if (pathname.startsWith('/api/account') || (pathname === '/api/favorites' && !searchParams.has('full'))) {
      return Promise.resolve(red.cuenta?.() ?? assert.fail('nadie esperaba la cuenta')).then((r) => r.clone());
    }
    if (pathname === '/api/favorites') return red.guardados?.() ?? assert.fail('nadie esperaba guardados');
    if (pathname !== '/api/facets') {
      const busqueda = comoDireccion(pathname.replace('/api/', ''), searchParams);
      busquedas.push(busqueda);
      return red.listado?.(busqueda) ?? conListado(red.plan);
    }
    listasPedidas.push(ciudad ? `${fuente}/${ciudad}` : fuente);
    if (!ciudad) return red.seccion?.(fuente) ?? conCiudades('medellin', 'cali', 'bogota');
    return red.barrios?.(ciudad) ?? conBarrios('belen', 'laureles');
  };
  const contexto = vm.createContext({
    $: (id: string) => (id === 'mis-fichas' ? misFichas
      : panel.find((el) => el.id === id) ?? otros[id] ?? (id.startsWith('f-') ? null : elResto)),
    document: {
      createElement: () => ({ value: '', textContent: '' }),
      querySelector: () => elResto,
      addEventListener: (_: string, alPulsar: (e: object) => void) => {
        limpiar = () => alPulsar({ target: { closest: () => ({}) } });
      },
      querySelectorAll: (selector: string) => (selector.startsWith('#filters') ? panel : []),
    },
    window: {
      setTimeout: (buscar: () => void) => { alDejarDeEscribir = buscar; },
      clearTimeout: () => { alDejarDeEscribir = null; },
      addEventListener: (_: string, alVolver: typeof volver) => { volver = alVolver; },
    },
    location, URLSearchParams, AbortSignal, console: { warn() {}, error() {} },
    setTimeout: (reintentar: () => void) => { reintentarLaCuenta = reintentar; },
    radarPreferences: red.radar ?? {}, radarSetupState: { draft: { city: red.radar?.city ?? 'bogota' } },
    auth: { token: red.guardados || red.cuenta ? 'con-sesion' : null },
    RadarSesion: { persona: () => 'quien-sea', recordarCuenta() {}, pasarPorLasCasillas: () => false },
    savedSimulations: new Map(), radarAlert: null, otrasAlertas: 0, guestSimulations: () => [],
    STATS: { perCity: CON_FICHAS.map((city) => ({ city })) },
    favSet: new Set(), TABLA_CRECE: [],
    historial: {
      escribir: (busqueda: string, pasoNuevo: boolean) => { direcciones.push({ busqueda, pasoNuevo }); },
      alVolver: () => true,
    },
    nombreCiudad: nombreDeCiudad, nombreLugar: String, typeLbl: String, srcLbl: String, esc: String,
    cap: (texto: string) => texto.charAt(0).toUpperCase() + texto.slice(1),
    ...Object.fromEntries(SIN_EFECTO.map((nombre) => [nombre, () => {}])),
    setResultText: (texto: string) => { resultado = texto; },
    fetch: async (ruta: string, opciones?: RequestInit) => {
      if (!opciones?.signal) sinPlazo.push(ruta);
      return contestar(ruta);
    },
    // El plazo de lo que va con la sesión lo pone `sesion.js`, que tiene sus propias pruebas.
    fetchConSesion: async (ruta: string, _?: RequestInit, laReconoce?: (r: Response) => Promise<boolean>) => {
      const respuesta = await contestar(ruta);
      await laReconoce?.(respuesta);
      return respuesta;
    },
  });
  vm.runInContext(urlEstado, contexto);
  vm.runInContext([
    trozo('^const ORDEN = \\{[\\s\\S]*?^\\};'),
    trozo('^const ORDERS = \\{[\\s\\S]*?^\\};'),
    trozo('^const LISTAS = \\{[\\s\\S]*?^\\};'),
    trozo('^const LECTURA_DE_FILTRO = .*$'),
    trozo('^const AREAS_METROPOLITANAS = \\[[\\s\\S]*?^\\];'),
    ...VARIABLES.map((nombre) => trozo(`^(?:let|const) ${nombre} = .*;$`)),
    ...FUNCIONES.map((nombre) => trozo(`^function ${nombre}\\([\\s\\S]*?^\\}`)),
    ...ASINCRONAS.map((nombre) => trozo(`^async function ${nombre}\\([\\s\\S]*?^\\}`)),
    trozo('^const campo = \\([\\s\\S]*?^ {2}`.*\\);$'),
    trozo("^document\\.addEventListener\\('click', \\(e\\) => \\{\\n  if \\(!e\\.target\\.closest\\?\\.\\('\\[data-quitar-filtros\\]'\\)[\\s\\S]*?^\\}\\);"),
    trozo("^window\\.addEventListener\\('popstate'[\\s\\S]*?^\\}\\);"),
    'this.buscado = () => busquedaComoQuery(state.tab, state.page, filtrosDeLosControles());',
    `this.montarBuscador = () => ${trozo('^\\(function buscadorPrincipal\\(\\) \\{[\\s\\S]*?^\\}\\)\\(\\);')}`,
  ].join('\n'), contexto);
  const web = contexto as unknown as {
    window: { RadarBuscador: { aplicar(peticion: { fuente?: string; ciudad?: string; tipo?: string }): Promise<{ ok: boolean }> } };
    montarBuscador(): void;
    buscado(): string;
    busquedaComoQuery(seccion: string, pagina: number, filtros: Record<string, string>): string;
    aplicarRadar(): Promise<void>;
    ponerCiudadesDelRadar(): void;
    activarPestana(seccion: string): Promise<boolean>;
    restaurarDesdeUrl(): Promise<void>;
    initAuth(): Promise<void>;
  };
  if (red.cuenta) void web.initAuth();

  const control = (id: string) => (panel.find((el) => el.id === id) ?? otros[id] ?? assert.fail(`no está ${id}`)) as Control;
  /** Lo que hace la persona: cambia el control y la página se entera. */
  const cambiar = (id: string, valor: string) => {
    const el = control(id);
    el.value = valor;
    el.avisar();
  };
  /** El mismo control se pide después de cada paso: al cambiar de sección es otro. */
  const lista = (id: string) => control(id) as Desplegable;
  return {
    listasPedidas, busquedas, sinPlazo, direcciones, cambiar, lista,
    /** Los controles que hay ahora mismo. */
    get controles() { return panel.map((el) => el.id); },
    get ciudad() { return lista('f-city'); },
    get barrio() { return lista('f-zone'); },
    get misFichasALaVista() { return panel.some((el) => el.id === 'f-desbloqueadas') && !misFichas?.hidden; },
    get resultado() { return resultado; },
    get vecinas() { return [...vecinas.keys()]; },
    pulsarVecina: (ciudad: string) => (vecinas.get(ciudad) ?? assert.fail(`no se ofrece ${ciudad}`))(),
    /** La búsqueda que dicen los filtros, escrita como la dirección. */
    get puesto() { return web.buscado(); },
    ir: (seccion: string) => web.activarPestana(seccion),
    aplicarRadar: () => web.aplicarRadar(),
    /** El primer paso de «Personalizar en 3 pasos». */
    personalizar: () => { web.ponerCiudadesDelRadar(); },
    elegirCiudad: (ciudad: string) => cambiar('f-city', ciudad),
    /** Pasa el rato que la página espera antes de buscar lo que se escribe. */
    dejarDeEscribir: () => { alDejarDeEscribir?.(); return alLlegar(); },
    limpiar: () => { limpiar(); return alLlegar(); },
    reintentarLaCuenta: () => { reintentarLaCuenta(); return alLlegar(); },
    /** Pone en marcha la caja de búsqueda de la portada. */
    abrirPortada: () => { web.montarBuscador(); return web.activarPestana('home'); },
    /** Buscar desde la portada o por encargo del asistente: es el mismo camino. */
    buscar(peticion: { fuente?: string; ciudad?: string; tipo?: string }) {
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
