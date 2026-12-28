/**
 * La lista de barrios ayuda a acotar, pero buscar no puede depender de ella.
 *
 * La búsqueda iba detrás: al recargar con una ciudad puesta, si la lista tardaba la pantalla
 * se quedaba en «Preparando el portal…», y si se caía no salía de ahí nunca.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { leerPublico } from './demo/pagina-de-prueba.js';

/** Un desplegable como el del navegador: al cambiarle la lista se pierde lo elegido. */
function desplegable(id: string, opciones: string) {
  let options: Array<{ value: string; textContent: string }> = [];
  let elegida = 0;
  const sel = {
    id,
    tagName: 'SELECT',
    disabled: true,
    dataset: {} as Record<string, string>,
    get options() { return options; },
    get value() { return options[elegida]?.value ?? ''; },
    set value(valor: string) { elegida = options.findIndex((o) => o.value === valor); },
    get seLee() { return options[elegida]?.textContent ?? ''; },
    set innerHTML(html: string) {
      options = [...html.matchAll(/<option value="([^"]*)">([^<]*)<\/option>/g)]
        .map(([, value, textContent]) => ({ value, textContent }));
      elegida = 0;
    },
    appendChild(opcion: { value: string; textContent: string }) { options.push(opcion); },
  };
  sel.innerHTML = opciones;
  return sel;
}

const conBarrios = (...zones: string[]) => Response.json({ zones });
const paginaDeError = () => new Response('<html>Service is not reachable</html>', { status: 502 });
const nunca = () => new Promise<Response>(() => {});
/** Deja que terminen las respuestas que ya llegaron. */
const alLlegar = () => new Promise((listo) => setTimeout(listo, 5));

/** Los filtros de Portales con el código de `app.js`, y la red en manos de la prueba. */
async function filtrosDePortales(
  responder: (ciudad: string) => Response | Promise<Response>,
  enCamino: (seccion: string | null) => unknown = () => null,
) {
  const app = await leerPublico('app.js');
  const trozo = (patron: RegExp) => patron.exec(app)?.[0] ?? assert.fail(`app.js ya no trae ${patron}`);
  let panel: Array<ReturnType<typeof desplegable>> = [];
  const filtros = {
    set innerHTML(html: string) {
      panel = [...html.matchAll(/<select id="(f-\w+)"[^>]*>([\s\S]*?)<\/select>/g)]
        .map(([, id, opciones]) => desplegable(id, opciones));
    },
    querySelectorAll: () => [],
  };
  const pedidas: string[] = [];
  const state = { tab: 'portal' };
  const contexto = vm.createContext({
    $: (id: string) => (id === 'filters' ? filtros : panel.find((el) => el.id === id) ?? null),
    document: {
      createElement: () => ({ value: '', textContent: '' }),
      querySelector: () => null,
      querySelectorAll: () => panel,
    },
    window: { __radarUrlEstado: { CONTROLES: [['f-city', 'city'], ['f-zone', 'zone']] } },
    state, TABLA_CRECE: [], planActual: () => 'free',
    nombreCiudad: String, nombreLugar: String, typeLbl: String, srcLbl: String, cap: String, esc: String,
    updateFilterCount() {}, console: { warn() {} }, AbortSignal,
    fetch: async (ruta: string) => {
      const { searchParams } = new URL(ruta, 'http://radar.test');
      const ciudad = searchParams.get('city');
      if (!ciudad) {
        // La lista general de la sección, con la que se arma el panel.
        await enCamino(searchParams.get('source'));
        return Response.json({ cities: ['medellin', 'cali'], types: [] });
      }
      pedidas.push(ciudad);
      return responder(ciudad);
    },
  });
  vm.runInContext([
    'let estadoUrlPendiente = null;',
    trozo(/^const ORDERS = \{[\s\S]*?^\};/m),
    ...['fSelect', 'fSelectDependiente', 'fRange', 'fStratum', 'valoresDelPanel']
      .map((nombre) => trozo(new RegExp(`^function ${nombre}\\([\\s\\S]*?^\\}`, 'm'))),
    trozo(/^async function buildFilters\([\s\S]*?^\}/m),
    trozo(/^async function reconstruirFiltrosConservandoValores\([\s\S]*?^\}/m),
    trozo(/^const LECTURA_DE_FILTRO = .*$/m),
    trozo(/^function loOfrece\([\s\S]*?^\}/m),
    trozo(/^function restaurarValorDeFiltro\([\s\S]*?^\}/m),
    trozo(/^const barriosPorCiudad = .*$/m),
    trozo(/^function pedirBarrios\([\s\S]*?^\}/m),
    trozo(/^function ponerBarrios\([\s\S]*?^\}/m),
    trozo(/^function repopZones\([\s\S]*?^\}/m),
    trozo(/^function traerBarrios\([\s\S]*?^\}/m),
    trozo(/^function restaurarFiltrosCompatibles\([\s\S]*?^\}/m),
    trozo(/^function aplicarEstadoDeLaUrl\([\s\S]*?^\}/m),
  ].join('\n'), contexto);
  const web = contexto as unknown as {
    buildFilters(): Promise<unknown>;
    reconstruirFiltrosConservandoValores(): Promise<void>;
    repopZones(ciudad: string, barrio?: string): void;
    traerBarrios(): void;
    restaurarFiltrosCompatibles(previos: Map<string, string>): void;
    aplicarEstadoDeLaUrl(estado: { filtros: Record<string, string> }): void;
  };
  const control = (id: string) => panel.find((el) => el.id === id) ?? assert.fail(`el panel no trae ${id}`);
  /** El panel se arma entero al entrar en una sección. */
  const entrarEn = async (tab: string) => { state.tab = tab; await web.buildFilters(); };
  await entrarEn('portal');
  return {
    ...web,
    pedidas,
    entrarEn,
    get ciudad() { return control('f-city'); },
    get barrio() { return control('f-zone'); },
    /** Lo que pasa al tocar el desplegable de ciudad: se prepara el de barrio y se busca. */
    elegirCiudad(ciudad: string) {
      control('f-city').value = ciudad;
      web.repopZones(ciudad);
      web.traerBarrios();
    },
  };
}

const enlaceConBarrio = { filtros: { city: 'medellin', zone: 'laureles' } };

test('un enlace con ciudad y barrio se busca tal cual, sin esperar a la lista', async () => {
  const p = await filtrosDePortales(nunca);
  p.aplicarEstadoDeLaUrl(enlaceConBarrio);
  p.traerBarrios();
  // Sin `await`: es lo que lee la búsqueda, que sale en la línea siguiente.
  assert.deepEqual([p.ciudad.value, p.barrio.value], ['medellin', 'laureles']);
  assert.equal(p.barrio.options[0].textContent, 'Cargando barrios…');
});

test('al llegar la lista se conserva el barrio, y si ya lo quitaron no vuelve', async () => {
  const p = await filtrosDePortales(() => conBarrios('belen', 'laureles'));
  p.aplicarEstadoDeLaUrl(enlaceConBarrio);
  p.traerBarrios();
  await alLlegar();
  assert.deepEqual([p.barrio.value, p.barrio.options.length, p.barrio.disabled], ['laureles', 3, false]);

  const otra = await filtrosDePortales(() => conBarrios('belen', 'laureles'));
  otra.aplicarEstadoDeLaUrl(enlaceConBarrio);
  otra.traerBarrios();
  otra.barrio.value = '';
  await alLlegar();
  assert.equal(otra.barrio.seLee, 'Todos los barrios');
});

test('al cambiar de ciudad, el barrio de la anterior se quita al momento', async () => {
  const p = await filtrosDePortales(nunca);
  p.aplicarEstadoDeLaUrl(enlaceConBarrio);
  p.elegirCiudad('cali');
  // Con él puesto se buscaba «Laureles» en Cali, y salía «Sin resultados».
  assert.equal(p.barrio.value, '');
});

test('los barrios de una ciudad que ya no está puesta no se pintan', async () => {
  let soltarMedellin = (_: Response) => {};
  const p = await filtrosDePortales((ciudad) => (ciudad === 'cali'
    ? conBarrios('granada')
    : new Promise((llega) => { soltarMedellin = llega; })));
  p.elegirCiudad('medellin');
  p.elegirCiudad('cali');
  await alLlegar();
  soltarMedellin(conBarrios('laureles'));
  await alLlegar();
  assert.deepEqual(p.barrio.options.map((o) => o.value), ['', 'granada']);
});

test('si la lista se cae lo dice, y la búsqueda siguiente la vuelve a pedir', async () => {
  let caida = true;
  const p = await filtrosDePortales(() => (caida ? paginaDeError() : conBarrios('belen', 'laureles')));
  p.elegirCiudad('medellin');
  await alLlegar();
  assert.deepEqual([p.barrio.seLee, p.barrio.disabled], ['Barrios no disponibles', true]);

  caida = false;
  p.traerBarrios();
  await alLlegar();
  assert.deepEqual([p.barrio.options.length, p.barrio.disabled], [3, false]);
  p.traerBarrios();
  assert.deepEqual(p.pedidas, ['medellin', 'medellin'], 'con la lista puesta no hay nada que pedir');
});

test('aunque la lista se caiga, el barrio que venía en el enlace se puede quitar', async () => {
  const p = await filtrosDePortales(paginaDeError);
  p.aplicarEstadoDeLaUrl(enlaceConBarrio);
  p.traerBarrios();
  await alLlegar();
  assert.deepEqual([p.barrio.value, p.barrio.disabled], ['laureles', false]);
});

test('si la ciudad cambia antes de buscar, solo se piden los barrios de la definitiva', async () => {
  const p = await filtrosDePortales(() => conBarrios('granada'));
  // De Bancos se trae Medellín, y encima el asistente pide Cali.
  p.restaurarFiltrosCompatibles(new Map([['f-city', 'medellin']]));
  p.aplicarEstadoDeLaUrl({ filtros: { city: 'cali' } });
  p.traerBarrios();
  assert.deepEqual(p.pedidas, ['cali']);
});

test('al entrar en Portales con una ciudad ya elegida se ofrecen sus barrios, pedidos una vez', async () => {
  const p = await filtrosDePortales(() => conBarrios('belen', 'laureles'));
  for (let vez = 0; vez < 2; vez += 1) {
    await p.entrarEn('portal');
    // Desde Bancos no viaja ningún barrio, y el desplegable se quedaba en «Elige una ciudad primero».
    p.restaurarFiltrosCompatibles(new Map([['f-city', 'medellin']]));
    p.traerBarrios();
    await alLlegar();
    assert.equal(p.barrio.options.length, 3);
  }
  assert.deepEqual(p.pedidas, ['medellin']);
});

test('una ciudad sin barrios se vuelve a preguntar cuando se vuelve a elegir', async () => {
  let hay: string[] = [];
  const p = await filtrosDePortales(() => conBarrios(...hay));
  p.elegirCiudad('medellin');
  await alLlegar();
  assert.equal(p.barrio.seLee, 'Sin barrios en esta ciudad');
  hay = ['laureles'];
  p.elegirCiudad('medellin');
  await alLlegar();
  assert.equal(p.barrio.options.length, 2);
});

test('al saberse que la cuenta es gratuita el panel se rearma con lo que hay puesto', async () => {
  const p = await filtrosDePortales(() => conBarrios('belen', 'laureles'));
  p.aplicarEstadoDeLaUrl(enlaceConBarrio);
  p.traerBarrios();
  await p.reconstruirFiltrosConservandoValores();
  assert.deepEqual([p.ciudad.value, p.barrio.value], ['medellin', 'laureles']);

  const rearme = p.reconstruirFiltrosConservandoValores();
  p.barrio.value = '';
  await rearme;
  assert.deepEqual([p.ciudad.value, p.barrio.value], ['medellin', ''], 'volvió el barrio que se acababa de quitar');
  assert.deepEqual(p.pedidas, ['medellin']);
});

test('si el panel se rearma tarde, no toca los filtros de la sección a la que se pasó', async () => {
  let soltar = () => {};
  let listaDeBancos: Promise<void> | null = null;
  const p = await filtrosDePortales(() => conBarrios('granada'), (seccion) => seccion === 'bancos' && listaDeBancos);
  await p.entrarEn('bancos');
  p.ciudad.value = 'medellin';
  listaDeBancos = new Promise((listo) => { soltar = listo; });
  const rearme = p.reconstruirFiltrosConservandoValores();

  await p.entrarEn('portal');
  p.elegirCiudad('cali');
  soltar();
  await rearme;
  // El listado enseñaba Cali y el panel volvía a decir Medellín.
  assert.equal(p.ciudad.value, 'cali');
});
