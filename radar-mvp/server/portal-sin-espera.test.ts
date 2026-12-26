/**
 * El listado de Portales no hace esperar a nadie por una cifra.
 *
 * Medido en producción el 2026-12-26: la primera visita tras un rato sin tráfico
 * tardaba entre 17 y 36 segundos en ver el listado, y el navegador se rinde a los
 * 25. Las 24 fichas estaban listas en poco más de uno; el resto era esperar a que
 * la base contara las 137.555 del catálogo para escribir el total.
 *
 * La base de aquí es de mentira: contesta como PostgREST y deja decidir cuándo
 * —y si— responde ese recuento. Las cifras son las que daba la base real.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

// Antes de cargar nada: aunque haya un `.env` de verdad al lado, estas mandan.
process.env.SUPABASE_URL = 'https://base-de-mentira.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'clave-de-mentira-para-las-pruebas';

const TOTAL_REAL = 137_555;
/** Lo que estima el planificador si se le quita la condición del JSON. */
const ESTIMACION_BUENA = 141_509;
/** Lo que estima con ella: se equivoca por dos órdenes de magnitud. */
const ESTIMACION_CON_JSON = 1_412;

const MINUTO = 60_000;

interface Peticion {
  tabla: string;
  soloContar: boolean;
  conteo: string | undefined;
  filtros: URLSearchParams;
}

type Contestar = () => Response | Promise<Response>;

/** El recuento caro: todas las fichas publicables del portal, una a una. */
const esElRecuentoDelPortal = (p: Peticion) => p.tabla === 'inmuebles'
  && p.soloContar && p.conteo === 'exact'
  && p.filtros.get('source') === 'eq.fincaraiz'
  && !p.filtros.has('is_opportunity') && !p.filtros.has('is_high');

const responder = (filas: unknown[], total: number, soloContar = false) => new Response(
  soloContar ? null : JSON.stringify(filas),
  { status: 200, headers: { 'content-type': 'application/json', 'content-range': `*/${total}` } },
);
const contado = (total: number): Contestar => () => responder([], total, true);
const nuncaContesta: Contestar = () => new Promise<Response>(() => {});
const agotaElTiempo: Contestar = () => new Response(null, { status: 500 });

/** Lo que contestan las lecturas de fichas; `null` es una base que no contesta. */
type Leer = (p: Peticion) => unknown[] | null;
const unaFicha: Leer = (p) => [{ id: `${p.tabla}-1`, price: 1, city: 'cali', type: 'house' }];

function simularBase(recuento: Contestar) {
  const base = {
    recuento, leer: unaFicha, estimacion: contado(ESTIMACION_BUENA), peticiones: [] as Peticion[],
  };
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const destino = new URL(String(url));
    const p: Peticion = {
      tabla: destino.pathname.split('/').pop() ?? '',
      soloContar: init?.method === 'HEAD',
      conteo: /count=(\w+)/.exec(new Headers(init?.headers).get('prefer') ?? '')?.[1],
      filtros: destino.searchParams,
    };
    base.peticiones.push(p);
    if (esElRecuentoDelPortal(p)) return base.recuento();
    if (p.soloContar) return p.conteo === 'planned' ? base.estimacion() : responder([], 7, true);
    const filas = base.leer(p);
    if (!filas) return nuncaContesta();
    const conCondicionJson = p.filtros.getAll('or').some((v) => v.includes('is_project'));
    return responder(filas, conCondicionJson ? ESTIMACION_CON_JSON : filas.length);
  }) as typeof fetch;
  return base;
}

/** El módulo recién cargado: sus memorias viven en él y no pueden pasar de una prueba a otra. */
let carga = 0;
const servidorRecienArrancado = async () => (
  await import(`./queries.js?carga=${carga += 1}`) as typeof import('./queries.js')
);

/** Falla con un motivo legible en vez de quedarse colgada con quien espera. */
async function sinEsperar<T>(respuesta: Promise<T>): Promise<T> {
  let reloj: NodeJS.Timeout | undefined;
  const plazo = new Promise<never>((_, rechazar) => {
    reloj = setTimeout(() => rechazar(new Error('se quedó esperando a la base')), 1_000);
  });
  try { return await Promise.race([respuesta, plazo]); } finally { clearTimeout(reloj); }
}

/** Deja que termine lo que el servidor haya lanzado por detrás. */
const dejarTerminar = () => new Promise((seguir) => { setTimeout(seguir, 50); });

test('el listado sale aunque el recuento del catálogo no termine nunca', async () => {
  simularBase(nuncaContesta);
  const { queryPortal } = await servidorRecienArrancado();

  const r = await sinEsperar(queryPortal({}));

  assert.equal(r.data.length, 1);
  assert.equal(r.total, ESTIMACION_BUENA);
  assert.equal(r.totalAproximado, true, 'una estimación se enseña con su «≈», no como si fuera exacta');
});

test('la búsqueda en todas las fuentes tampoco espera por él', async () => {
  simularBase(nuncaContesta);
  const { queryTodas } = await servidorRecienArrancado();

  const r = await sinEsperar(queryTodas({}));

  assert.ok(r.total > ESTIMACION_BUENA, 'suma los bancos y los remates al portal');
  assert.equal(r.totalAproximado, true);
});

test('con las cifras ya calculadas, el total es el de la pestaña y no se cuenta dos veces', async () => {
  const base = simularBase(contado(TOTAL_REAL));
  const { stats, queryPortal } = await servidorRecienArrancado();

  const cifras = await stats();
  const r = await queryPortal({});

  assert.equal(cifras.portal_total, TOTAL_REAL);
  assert.equal(r.total, TOTAL_REAL);
  assert.equal(r.totalAproximado, false);
  assert.equal(base.peticiones.filter(esElRecuentoDelPortal).length, 1);
});

test('con las cifras caducadas enseña las últimas que supo y las recalcula por detrás', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const base = simularBase(contado(TOTAL_REAL));
  const { stats, queryPortal } = await servidorRecienArrancado();
  await stats();

  t.mock.timers.tick(11 * MINUTO);
  let terminarRecuento!: (respuesta: Response) => void;
  const recuentoLento = new Promise<Response>((resolver) => { terminarRecuento = resolver; });
  base.recuento = () => recuentoLento;
  const mientras = await sinEsperar(queryPortal({}));
  assert.equal(mientras.total, TOTAL_REAL);
  assert.equal(mientras.totalAproximado, false);

  terminarRecuento(responder([], 140_000, true));
  await dejarTerminar();
  assert.equal((await queryPortal({})).total, 140_000);
});

test('si el recuento agota el tiempo, el total sale aproximado y no disparatado', async (t) => {
  t.mock.method(console, 'error', () => {});
  simularBase(agotaElTiempo);
  const { queryPortal } = await servidorRecienArrancado();

  const r = await queryPortal({});

  assert.equal(r.total, ESTIMACION_BUENA);
  assert.equal(r.totalAproximado, true);
});

test('si tampoco contesta la estimación, las fichas salen igual', async (t) => {
  t.mock.method(console, 'error', () => {});
  t.mock.method(console, 'warn', () => {});
  const base = simularBase(agotaElTiempo);
  base.estimacion = agotaElTiempo;
  const { queryPortal } = await servidorRecienArrancado();

  const r = await queryPortal({});

  assert.equal(r.data.length, 1);
  assert.equal(r.totalAproximado, true);
});

test('un recuento que falla no se vuelve a lanzar con cada visita', async (t) => {
  t.mock.method(console, 'error', () => {});
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const base = simularBase(contado(TOTAL_REAL));
  const { stats, queryPortal } = await servidorRecienArrancado();
  await stats();
  const intentos = () => base.peticiones.filter(esElRecuentoDelPortal).length - 1;
  const visita = async () => { await stats(); await queryPortal({}); await dejarTerminar(); };

  base.recuento = agotaElTiempo;
  t.mock.timers.tick(11 * MINUTO);
  await visita();
  assert.equal(intentos(), 1, 'la primera visita con las cifras caducadas sí lo intenta');

  t.mock.timers.tick(MINUTO);
  await visita();
  assert.equal(intentos(), 1, 'un minuto después no se repite un recuento que acaba de fallar');

  t.mock.timers.tick(10 * MINUTO);
  await visita();
  assert.equal(intentos(), 2, 'pasado el plazo se intenta otra vez');
});

// A la vez se estorban, y acaparan la base mientras alguien navega.
test('las cifras de portada se cuentan de una en una', async () => {
  simularBase(contado(TOTAL_REAL));
  const contestar = globalThis.fetch;
  let enCurso = 0;
  let maximoALaVez = 0;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    if (init?.method !== 'HEAD') return contestar(url, init);
    enCurso += 1;
    maximoALaVez = Math.max(maximoALaVez, enCurso);
    await new Promise((seguir) => { setTimeout(seguir, 5); });
    enCurso -= 1;
    return contestar(url, init);
  }) as typeof fetch;
  const { stats } = await servidorRecienArrancado();

  const cifras = await stats();

  assert.equal(cifras.portal_total, TOTAL_REAL);
  assert.equal(maximoALaVez, 1);
});

/** Una base que solo contesta a los listados: las lecturas para montar los filtros se quedan colgadas. */
const soloListados: Leer = (p) => (p.filtros.get('select') === '*' ? unaFicha(p) : null);

// La página pide los filtros al entrar en la pestaña y solo entonces el listado, así
// que lo que tarden se suma a la espera de quien ha pulsado «Portales».
for (const fuente of ['portal', 'todas'] as const) {
  test(`los filtros de «${fuente}» solo hacen esperar a quien los estrena`, async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    const base = simularBase(contado(TOTAL_REAL));
    const { facetsDeMemoria } = await servidorRecienArrancado();
    const primeros = await facetsDeMemoria(fuente);
    assert.deepEqual(primeros.cities, ['cali']);

    t.mock.timers.tick(11 * MINUTO);
    base.leer = soloListados;

    assert.deepEqual(await sinEsperar(facetsDeMemoria(fuente)), primeros);
  });
}

test('al precalentar las cifras quedan listos también los filtros de Portales', async () => {
  const base = simularBase(contado(TOTAL_REAL));
  const { warmStats, facetsDeMemoria } = await servidorRecienArrancado();
  await warmStats();

  base.leer = soloListados;

  assert.deepEqual((await sinEsperar(facetsDeMemoria('portal'))).cities, ['cali']);
});

test('los filtros caducados se ponen al día por detrás, y una sola vez', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const base = simularBase(contado(TOTAL_REAL));
  const { facetsDeMemoria } = await servidorRecienArrancado();
  await facetsDeMemoria('portal');

  t.mock.timers.tick(11 * MINUTO);
  base.leer = () => [{ city: 'nilo', type: 'lot' }];
  const antes = base.peticiones.length;
  await Promise.all([facetsDeMemoria('portal'), facetsDeMemoria('portal'), facetsDeMemoria('portal')]);
  await dejarTerminar();
  assert.equal(base.peticiones.length - antes, 2, 'una lectura de fichas y otra del catálogo, no tres de cada');

  const puestosAlDia = await facetsDeMemoria('portal');
  assert.deepEqual(puestosAlDia.cities, ['cali', 'nilo'], 'el catálogo de ciudades acumula, no reemplaza');
  assert.deepEqual(puestosAlDia.types, ['lot']);
});

test('al recalcular las cifras, las ciudades se cuentan al día y no una vuelta por detrás', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const base = simularBase(contado(TOTAL_REAL));
  const { stats } = await servidorRecienArrancado();
  assert.equal((await stats()).perCity.length, 1);

  t.mock.timers.tick(11 * MINUTO);
  base.leer = () => [{ city: 'nilo', type: 'lot' }];
  await stats();
  await dejarTerminar();

  assert.deepEqual((await stats()).perCity, [{ city: 'cali' }, { city: 'nilo' }]);
});

// `catalogoDeCiudades` no lanza cuando falla: da lo último que supo o una lista vacía.
for (const fuente of ['portal', 'todas'] as const) {
  test(`un fallo al leer las ciudades no deja sin ellas los filtros de «${fuente}»`, async (t) => {
    t.mock.method(console, 'error', () => {});
    const base = simularBase(contado(TOTAL_REAL));
    const { facetsDeMemoria } = await servidorRecienArrancado();
    base.leer = (p) => {
      if (p.tabla === 'inmuebles' && p.filtros.get('select') === 'city') throw new Error('la base no contesta');
      return unaFicha(p);
    };
    await facetsDeMemoria(fuente);

    base.leer = (p) => (p.tabla === 'inmuebles' ? [{ city: 'nilo', type: 'lot' }] : unaFicha(p));

    const { cities } = await facetsDeMemoria(fuente);
    assert.ok(cities.includes('nilo'), `con la base ya recuperada ofrece solo [${cities}]`);
  });
}

test('los barrios de una ciudad no salen de la copia del país', async () => {
  const base = simularBase(contado(TOTAL_REAL));
  const { facetsDeMemoria } = await servidorRecienArrancado();
  await facetsDeMemoria('portal');

  base.leer = (p) => (p.filtros.get('city') === 'eq.cali'
    ? [{ city: 'cali', type: 'house', zone: 'Granada' }] : unaFicha(p));

  assert.deepEqual((await facetsDeMemoria('portal', 'cali')).zones, ['Granada']);
  assert.deepEqual((await facetsDeMemoria('portal')).zones, []);
});

test('los filtros de Bancos se leen siempre: enseñan un conteo que tiene que cuadrar con el listado', async () => {
  const base = simularBase(contado(TOTAL_REAL));
  const { facetsDeMemoria } = await servidorRecienArrancado();
  base.leer = () => [{ city: 'cali', type: 'house', source: 'aval' }, { city: 'cali', type: 'house', source: 'aval' }];
  assert.deepEqual((await facetsDeMemoria('bancos')).banks, [{ source: 'aval', count: 2 }]);

  base.leer = () => [{ city: 'cali', type: 'house', source: 'aval' }];

  assert.deepEqual((await facetsDeMemoria('bancos')).banks, [{ source: 'aval', count: 1 }]);
});

test('filtrar por ciudad no espera a que se relea el catálogo de ciudades', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const base = simularBase(contado(TOTAL_REAL));
  const { queryPortal } = await servidorRecienArrancado();
  await queryPortal({ city: 'cali' });

  t.mock.timers.tick(11 * MINUTO);
  base.leer = soloListados;

  assert.equal((await sinEsperar(queryPortal({ city: 'cali' }))).data.length, 1);
});
