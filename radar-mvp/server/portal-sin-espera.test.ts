/**
 * El listado de Portales no hace esperar a nadie por una cifra.
 *
 * Medido en producción el 2026-12-26: la primera visita tras un rato sin tráfico
 * tardaba entre 17 y 36 segundos en ver el listado, y el navegador se rinde a los
 * 25. Las 24 fichas estaban listas en poco más de uno; el resto era esperar a que
 * la base contara las 137.555 del catálogo para escribir el total.
 *
 * Con filtros pasaba lo mismo: el 2026-12-27 la lista de apartamentos salía en 0,3 s
 * y contar los 75.497 que hay costaba entre 13 y 15.
 *
 * La base de aquí es de mentira: contesta como PostgREST y deja decidir cuándo
 * —y si— responde ese recuento. Las cifras son las que daba la base real.
 */
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';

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
const hastaQueLaCorten = (senal?: AbortSignal | null) => new Promise<Response>((_, cortar) => {
  senal?.addEventListener('abort', () => cortar(senal.reason));
});
const agotaElTiempo: Contestar = () => new Response(null, { status: 500 });

/** Lo que contestan las lecturas de fichas; `null` es una base que no contesta. */
type Lectura = unknown[] | null | 'agota el tiempo';
type Leer = (p: Peticion) => Lectura | Promise<Lectura>;
const esUnListado = (p: Peticion) => p.filtros.get('select') === '*';
const fichas = (cuantas: number) => Array.from(
  { length: cuantas }, (_, i) => ({ id: `ficha-${i}`, price: 1, city: 'cali', type: 'house' }),
);
/** El catálogo es grande: cada página que se pide viene llena. */
const paginaLlena: Leer = (p) => fichas(esUnListado(p) ? Number(p.filtros.get('limit')) : 1);
const PAGINA = 24;

function simularBase(recuento: Contestar) {
  const base = {
    recuento, leer: paginaLlena, estimacion: contado(ESTIMACION_BUENA), peticiones: [] as Peticion[],
    /** Las funciones de la base, por su nombre. Las que no están contestan como si faltara la migración. */
    funciones: {} as Record<string, (parametros: Record<string, unknown>, senal?: AbortSignal | null) => unknown>,
  };
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const destino = new URL(String(url));
    const funcion = /\/rpc\/(\w+)$/.exec(destino.pathname)?.[1];
    if (funcion) {
      const contestar = base.funciones[funcion];
      if (!contestar) return Response.json({ code: 'PGRST202', message: `no existe ${funcion}` }, { status: 404 });
      const contestado = await contestar(JSON.parse(String(init?.body)), init?.signal);
      return contestado instanceof Response ? contestado : Response.json(contestado);
    }
    const p: Peticion = {
      tabla: destino.pathname.split('/').pop() ?? '',
      soloContar: init?.method === 'HEAD',
      conteo: /count=(\w+)/.exec(new Headers(init?.headers).get('prefer') ?? '')?.[1],
      filtros: destino.searchParams,
    };
    base.peticiones.push(p);
    if (esElRecuentoDelPortal(p)) return base.recuento();
    const conCondicionJson = p.filtros.getAll('or').some((v) => v.includes('is_project'));
    if (p.soloContar && p.conteo === 'planned') {
      return conCondicionJson ? responder([], ESTIMACION_CON_JSON, true) : base.estimacion();
    }
    if (p.soloContar) return responder([], 7, true);
    const filas = await base.leer(p);
    if (!filas) return hastaQueLaCorten(init?.signal);
    if (filas === 'agota el tiempo') {
      return Response.json({ code: '57014', message: 'canceling statement due to statement timeout' }, { status: 500 });
    }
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
async function sinEsperar<T>(respuesta: Promise<T>, ms = 1_000): Promise<T> {
  let reloj: NodeJS.Timeout | undefined;
  const plazo = new Promise<never>((_, rechazar) => {
    reloj = setTimeout(() => rechazar(new Error('se quedó esperando a la base')), ms);
  });
  try { return await Promise.race([respuesta, plazo]); } finally { clearTimeout(reloj); }
}

/** Deja correr lo que no dependa del reloj. */
async function dejarQueAvance(): Promise<void> {
  for (let vuelta = 0; vuelta < 10; vuelta += 1) await new Promise((seguir) => { setImmediate(seguir); });
}

/**
 * Deja pasar el tiempo de segundo en segundo, sin esperarlo de verdad, y dice cuántos
 * tardó en terminar. Necesita `setTimeout` y `Date` de mentira.
 */
async function segundosHastaTerminar(t: TestContext, respuesta: Promise<unknown>, tope = 60): Promise<number> {
  let terminada = false;
  const marcar = () => { terminada = true; };
  respuesta.then(marcar, marcar);
  for (let segundos = 0; ; segundos += 1) {
    await dejarQueAvance();
    if (terminada || segundos === tope) return segundos;
    t.mock.timers.tick(1_000);
  }
}

/** Deja que termine lo que el servidor haya lanzado por detrás. */
const dejarTerminar = () => new Promise((seguir) => { setTimeout(seguir, 50); });

test('el listado sale aunque el recuento del catálogo no termine nunca', async () => {
  simularBase(nuncaContesta);
  const { queryPortal } = await servidorRecienArrancado();

  const r = await sinEsperar(queryPortal({}));

  assert.equal(r.data.length, PAGINA);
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

  assert.equal(r.data.length, PAGINA);
  assert.equal(r.totalAproximado, true);
});

test('las cifras dicen cuánto hace que se calcularon, también si no se consiguen recalcular', async (t) => {
  t.mock.method(console, 'error', () => {});
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const base = simularBase(contado(TOTAL_REAL));
  const { stats } = await servidorRecienArrancado();
  assert.equal((await stats()).calculadas_hace_min, 0);

  base.recuento = agotaElTiempo;
  t.mock.timers.tick(31 * 24 * 60 * MINUTO);
  await stats();
  await dejarTerminar();

  assert.equal((await stats()).calculadas_hace_min, 31 * 24 * 60);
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
const soloListados: Leer = (p) => (esUnListado(p) ? paginaLlena(p) : null);

// Mientras se leen, quien ha pulsado «Portales» no puede elegir ciudad.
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

const filtrosDe = {
  Portales: (m) => m.facetsDeMemoria('portal'),
  'un barrio de Cali': (m) => m.facetsDeMemoria('portal', 'cali'),
  Bancos: (m) => m.facetsDeMemoria('bancos'),
  Todas: (m) => m.facetsDeMemoria('todas'),
  Remates: (m) => m.facetsRemates(),
  'los demandantes de Remates': (m) => m.remateBankFacets(),
} satisfies Record<string, (m: typeof import('./queries.js')) => Promise<unknown>>;

for (const [de, pedir] of Object.entries(filtrosDe)) {
  test(`con la base muda, los filtros de ${de} se rinden y dejan paso al listado`, async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
    const base = simularBase(contado(TOTAL_REAL));
    base.leer = () => null;
    let fallo = '';

    const pedidos = pedir(await servidorRecienArrancado()).catch((e: Error) => { fallo = e.message; });
    const segundos = await segundosHastaTerminar(t, pedidos);

    assert.ok(segundos <= 11, `retienen la página ${segundos} segundos`);
    assert.match(fallo, /a tiempo|no respondió/);
  });
}

test('unos filtros que llegan tarde quedan listos para la siguiente visita, y se leen una vez', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  const base = simularBase(contado(TOTAL_REAL));
  base.leer = async (p) => {
    await new Promise((seguir) => { setTimeout(seguir, 15_000); });
    return paginaLlena(p);
  };
  const { facetsDeMemoria } = await servidorRecienArrancado();
  const visitas = [facetsDeMemoria('portal'), facetsDeMemoria('portal')];
  await segundosHastaTerminar(t, Promise.allSettled(visitas));
  await assert.rejects(visitas[0], /a tiempo/);

  // Las dos lecturas van una detrás de otra: quince segundos cada una.
  await segundosHastaTerminar(t, new Promise(() => {}), 30);
  base.leer = () => null;

  assert.deepEqual((await facetsDeMemoria('portal')).cities, ['cali']);
  assert.equal(base.peticiones.length, 2, 'una lectura de fichas y otra del catálogo, no dos de cada');
});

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
      return paginaLlena(p);
    };
    await facetsDeMemoria(fuente);

    base.leer = (p) => (p.tabla === 'inmuebles' ? [{ city: 'nilo', type: 'lot' }] : paginaLlena(p));

    const { cities } = await facetsDeMemoria(fuente);
    assert.ok(cities.includes('nilo'), `con la base ya recuperada ofrece solo [${cities}]`);
  });
}

test('los barrios de una ciudad no salen de la copia del país', async () => {
  const base = simularBase(contado(TOTAL_REAL));
  const { facetsDeMemoria } = await servidorRecienArrancado();
  await facetsDeMemoria('portal');

  base.leer = (p) => (p.filtros.get('city') === 'eq.cali'
    ? [{ city: 'cali', type: 'house', zone: 'Granada' }] : paginaLlena(p));

  assert.deepEqual((await facetsDeMemoria('portal', 'cali')).zones, ['Granada']);
  assert.deepEqual((await facetsDeMemoria('portal')).zones, []);
});

test('lo que se pide a la vez para otra ciudad o para otra fuente es otra lectura', async () => {
  const base = simularBase(contado(TOTAL_REAL));
  const { facetsDeMemoria } = await servidorRecienArrancado();
  base.leer = (p) => {
    const delPortal = p.filtros.get('city') === 'eq.bogota' ? 'Chicó' : 'Granada';
    return [{ city: 'cali', type: 'house', zone: p.filtros.get('source') === 'eq.fincaraiz' ? delPortal : 'Pance' }];
  };

  const pedidos = [['portal', 'cali'], ['portal', 'bogota'], ['bancos', 'cali']] as const;
  const barrios = await Promise.all(pedidos.map(async ([fuente, ciudad]) => (await facetsDeMemoria(fuente, ciudad)).zones));

  assert.deepEqual(barrios, [['Granada'], ['Chicó'], ['Pance']]);
});

test('quien vuelve a pedir los barrios de una ciudad lenta se suma a la lectura que sigue en marcha', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  const base = simularBase(contado(TOTAL_REAL));
  const { facetsDeMemoria } = await servidorRecienArrancado();
  await facetsDeMemoria('portal');
  base.leer = async () => {
    await new Promise((seguir) => { setTimeout(seguir, 15_000); });
    return [{ city: 'cali', type: 'house', zone: 'Granada' }];
  };

  const primera = facetsDeMemoria('portal', 'cali');
  await segundosHastaTerminar(t, primera);
  await assert.rejects(primera, /a tiempo/);
  // La web la repite con la búsqueda siguiente, y la de antes todavía está en la base.
  const segunda = facetsDeMemoria('portal', 'cali');
  await segundosHastaTerminar(t, segunda);

  assert.deepEqual((await segunda).zones, ['Granada']);
  assert.equal(base.peticiones.filter((p) => p.filtros.get('city') === 'eq.cali').length, 1);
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

  assert.equal((await sinEsperar(queryPortal({ city: 'cali' }))).data.length, PAGINA);
});

for (const buscar of ['queryPortal', 'queryBancos', 'queryRemates', 'queryTodas'] as const) {
  test(`${buscar}: si el catálogo de ciudades no llega, se busca por el nombre escrito y por como lo guarda la base`, async (t) => {
    t.mock.method(console, 'warn', () => {});
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
    const base = simularBase(contado(TOTAL_REAL));
    base.leer = soloListados;
    const respuesta = (await servidorRecienArrancado())[buscar]({ city: 'Medellín' });

    const segundos = await segundosHastaTerminar(t, respuesta);

    assert.ok(segundos <= 3, `tarda ${segundos} segundos en enseñar unas fichas que ya estaban`);
    assert.equal((await respuesta).data.length, PAGINA);
    assert.deepEqual([...new Set(base.peticiones.filter(esUnListado).map((p) => p.filtros.get('city')))], ['in.(Medellín,medellin)']);
  });
}

test('quienes buscan por ciudad a la vez comparten una sola lectura del catálogo', async () => {
  const base = simularBase(contado(TOTAL_REAL));
  const { queryPortal } = await servidorRecienArrancado();

  await Promise.all(['cali', 'bogota', 'medellin'].map((city) => queryPortal({ city })));

  assert.equal(base.peticiones.filter((p) => p.filtros.get('select') === 'city').length, 1);
});

const casas = { type: 'house' } as const;
/** Más de lo que se espera por la cifra y bastante menos de lo que aguanta el navegador. */
const conCalma = <T>(respuesta: Promise<T>): Promise<T> => sinEsperar(respuesta, 5_000);

test('con filtros, la lista tampoco espera a que se cuente todo lo que cumple', async () => {
  const base = simularBase(nuncaContesta);
  const { queryPortal } = await servidorRecienArrancado();

  const r = await conCalma(queryPortal(casas));

  assert.equal(r.data.length, PAGINA);
  assert.equal(r.total, ESTIMACION_BUENA);
  assert.equal(r.totalAproximado, true);
  assert.equal(base.peticiones.find(esUnListado)?.conteo, undefined, 'la lista y la cifra se piden por separado');
});

test('lo que cumple un filtro se cuenta una vez para todos los que lo piden', async () => {
  const base = simularBase(nuncaContesta);
  const { queryPortal } = await servidorRecienArrancado();
  let terminarRecuento!: (respuesta: Response) => void;
  const recuentoLento = new Promise<Response>((resolver) => { terminarRecuento = resolver; });
  base.recuento = () => recuentoLento;

  const visitas = [queryPortal(casas), queryPortal({ ...casas, page: 2 }), queryPortal({ ...casas, order: 'recent' })];
  await dejarTerminar();
  assert.equal(base.peticiones.filter(esElRecuentoDelPortal).length, 1);
  terminarRecuento(responder([], 31_208, true));

  for (const r of await Promise.all(visitas)) assert.deepEqual([r.total, r.totalAproximado], [31_208, false]);
  assert.equal((await queryPortal(casas)).total, 31_208);
  assert.equal(base.peticiones.filter(esElRecuentoDelPortal).length, 1, 'y la siguiente visita ya lo tiene en memoria');
});

// Una consulta abandonada sigue corriendo en la base hasta acabar: medido, cortar la
// petición no la para. Lanzar una por visitante es lo que la hunde.
test('nunca hay más de dos recuentos a la vez, pida lo que pida la gente', async () => {
  const base = simularBase(nuncaContesta);
  const { queryPortal } = await servidorRecienArrancado();

  const respuestas = await conCalma(Promise.all(
    ['house', 'apartment', 'lot', 'farm', 'office'].map((type) => queryPortal({ type })),
  ));

  for (const r of respuestas) assert.equal(r.data.length, PAGINA);
  assert.equal(base.peticiones.filter(esElRecuentoDelPortal).length, 2);
});

test('un filtro que no se deja contar no se vuelve a contar con cada visita', async (t) => {
  t.mock.method(console, 'error', () => {});
  t.mock.method(console, 'warn', () => {});
  const base = simularBase(agotaElTiempo);
  const { queryPortal } = await servidorRecienArrancado();

  for (let visita = 0; visita < 3; visita += 1) {
    const r = await queryPortal(casas);
    assert.deepEqual([r.total, r.totalAproximado], [ESTIMACION_BUENA, true]);
  }

  assert.equal(base.peticiones.filter(esElRecuentoDelPortal).length, 1);
});

// Si no lo supiera, contestaría «hay 141.509 casas» como si las hubiera contado.
test('el asistente recibe avisado un total que es una estimación', async () => {
  simularBase(nuncaContesta);
  const { buscarParaAsistente } = await import('./asistente-busqueda.js');

  const r = await conCalma(buscarParaAsistente('00000000-0000-4000-8000-000000000001', { tipo: 'house' }));

  assert.ok(r.ok, 'la búsqueda sale');
  assert.deepEqual([r.total, r.totalAproximado], [ESTIMACION_BUENA, true]);
});

test('a la pantalla le llega la búsqueda que hizo el asistente, no la que le pidieron', async () => {
  simularBase(contado(TOTAL_REAL));
  const { buscarParaAsistente, tomarBusqueda } = await import('./asistente-busqueda.js');
  const ana = '00000000-0000-4000-8000-000000000002';

  // «apartamento» no es un tipo de la base: se buscan todos, y ponerlo de filtro los dejaría en ninguno.
  await conCalma(buscarParaAsistente(ana, { ciudad: 'Calarcá', tipo: 'apartamento' }));

  const { parametros } = tomarBusqueda(ana) ?? assert.fail('la búsqueda no quedó apuntada');
  assert.deepEqual([parametros.ciudad, parametros.tipo], ['calarca', undefined]);
});

test('si la página no se llena ya se sabe cuántas hay, y no se cuenta nada', async () => {
  const base = simularBase(contado(TOTAL_REAL));
  base.leer = () => fichas(7);
  const { queryPortal } = await servidorRecienArrancado();

  const primera = await queryPortal({ ...casas, bedroomsMin: 5 });
  const tercera = await queryPortal({ ...casas, page: 3 });

  assert.deepEqual([primera.total, primera.pages, primera.totalAproximado], [7, 1, false]);
  assert.deepEqual([tercera.total, tercera.pages, tercera.totalAproximado], [2 * PAGINA + 7, 3, false]);
  assert.equal(base.peticiones.filter((p) => p.soloContar).length, 0);
});

// Medido el 2026-12-27: 16 s en Bogotá y 20 en Medellín, y más de 30 sin ciudad.
test('por habitaciones o estrato no se cuenta: el total es la estimación', async () => {
  const base = simularBase(contado(TOTAL_REAL));
  const { queryPortal } = await servidorRecienArrancado();

  for (const filtro of [{ bedroomsMin: 3 }, { stratumMin: 5 }, { stratumMax: 2 }]) {
    const r = await queryPortal({ city: 'cali', ...filtro });
    assert.deepEqual([r.total, r.totalAproximado], [ESTIMACION_BUENA, true]);
  }

  assert.equal(base.peticiones.filter(esElRecuentoDelPortal).length, 0);
});

test('una estimación que se queda corta no cierra el paso a la página siguiente', async () => {
  const base = simularBase(nuncaContesta);
  base.estimacion = contado(3);
  const { queryPortal } = await servidorRecienArrancado();

  const r = await queryPortal({ ...casas, bedroomsMin: 5, page: 2 });

  assert.equal(r.pages, 3);
});

test('si ordenar agota el tiempo la lista sale sin ordenar, y son dos lecturas como mucho', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const base = simularBase(contado(31_208));
  base.leer = (p) => (p.filtros.has('order') ? 'agota el tiempo' : paginaLlena(p));
  const { queryPortal } = await servidorRecienArrancado();

  const r = await queryPortal({ ...casas, order: 'precio_desc' });

  assert.equal(r.data.length, PAGINA);
  assert.equal(base.peticiones.filter(esUnListado).length, 2);
});

// Al navegador, que aguanta 25 segundos, hay que dejarle los 3,5 que puede costar el total.
for (const [porQue, filtros] of [['tipo', casas], ['ciudad', { city: 'cali' }]] as const) {
  test(`con la base muda, buscar por ${porQue} se rinde antes de que lo haga el navegador`, async (t) => {
    t.mock.method(console, 'warn', () => {});
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
    const base = simularBase(contado(31_208));
    base.leer = () => null;
    const { queryPortal } = await servidorRecienArrancado();
    let fallo = '';

    const segundos = await segundosHastaTerminar(t, queryPortal(filtros).catch((e: Error) => { fallo = e.message; }));

    assert.ok(segundos <= 21, `se rinde a los ${segundos} segundos`);
    assert.match(fallo, /no respondió/);
    assert.equal(base.peticiones.filter(esUnListado).length, 2);
  });
}

// Para servir la página 5.000 Postgres recorre y descarta 120.000 fichas ya ordenadas.
test('una página a la que el paginador no lleva no le cuesta nada a la base', async () => {
  const base = simularBase(contado(TOTAL_REAL));
  const { queryPortal, queryTodas } = await servidorRecienArrancado();

  for (const r of [await queryPortal({ page: 41 }), await queryTodas({ page: 26 })]) {
    assert.deepEqual([r.data, r.total], [[], 0]);
  }
  assert.deepEqual(base.peticiones, []);

  assert.equal((await queryPortal({ page: 40 })).data.length, PAGINA);
  assert.equal((await queryTodas({ page: 25 })).data.length, PAGINA);
});

test('una página que no es un número es la primera', async () => {
  simularBase(contado(TOTAL_REAL));
  const { queryPortal } = await servidorRecienArrancado();

  const r = await queryPortal({ page: Number('dos'), pageSize: Number('muchas') });

  assert.deepEqual([r.page, r.pageSize, r.data.length], [1, PAGINA, PAGINA]);
});

test('con las listas de la base entera, cada desplegable ofrece todas sus ciudades y ninguna vacía', async () => {
  // Lo que la prueba anterior dejó leyendo por detrás preguntaría a esta base.
  await dejarTerminar();
  const base = simularBase(contado(TOTAL_REAL));
  let preguntas = 0;
  base.funciones.ciudades_con_avisos = () => {
    preguntas += 1;
    return { portal: ['bogota', 'yopal'], bancos: ['bogota d.c.', 'neiva'], remates: ['tunja'] };
  };
  const { facetsDeMemoria } = await servidorRecienArrancado();

  assert.deepEqual((await facetsDeMemoria('todas')).cities, ['bogota', 'neiva', 'tunja', 'yopal']);
  assert.equal(preguntas, 1, 'las tres listas llegan en una sola pregunta');
  assert.deepEqual((await facetsDeMemoria('portal')).cities, ['bogota', 'yopal']);
  assert.deepEqual((await facetsDeMemoria('bancos')).cities, ['bogota d.c.', 'neiva']);
});

test('una ciudad que se queda sin avisos deja de ofrecerse', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const base = simularBase(contado(TOTAL_REAL));
  base.funciones.ciudades_con_avisos = () => ({ portal: ['cali', 'nilo'], bancos: [], remates: [] });
  const { facetsDeMemoria } = await servidorRecienArrancado();
  await facetsDeMemoria('portal');

  base.funciones.ciudades_con_avisos = () => ({ portal: ['cali'], bancos: [], remates: [] });
  t.mock.timers.tick(11 * MINUTO);
  await facetsDeMemoria('portal');
  await dejarTerminar();

  assert.deepEqual((await facetsDeMemoria('portal')).cities, ['cali']);
});

test('los barrios salen de todos los avisos de la ciudad, escrita como esté', async () => {
  const base = simularBase(contado(TOTAL_REAL));
  let pedidas: unknown;
  base.funciones.ciudades_con_avisos = () => ({ portal: ['bogota', 'bogota d.c.'], bancos: [], remates: [] });
  base.funciones.barrios_de_portales = ({ p_ciudades }) => {
    pedidas = p_ciudades;
    return [['Chapinero', 40], ['Usaquén', 3], ['Un edificio suelto', 1], ['Conjunto Los Pinos', 9], ['Bogotá, D.C.', 80]];
  };
  const { facetsDeMemoria } = await servidorRecienArrancado();

  assert.deepEqual((await facetsDeMemoria('portal', 'bogota')).zones, ['Chapinero', 'Usaquén']);
  assert.deepEqual(pedidas, ['bogota', 'bogota d.c.']);
});

test('si la base no da las listas enteras, los filtros salen de una muestra y queda dicho', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  const registro = t.mock.method(console, 'error', () => {});
  const fallos = {
    'falla': () => agotaElTiempo(),
    'contesta otra cosa': () => ({ portal: 'cali' }),
    'no contesta': (_: unknown, senal?: AbortSignal | null) => hastaQueLaCorten(senal),
  };
  for (const [caso, contestar] of Object.entries(fallos)) {
    const base = simularBase(contado(TOTAL_REAL));
    base.funciones.ciudades_con_avisos = contestar;
    base.funciones.barrios_de_portales = contestar;
    base.leer = () => Array.from({ length: 8 }, () => ({ city: 'cali', zone: 'Granada', type: 'house' }));
    const { facetsDeMemoria } = await servidorRecienArrancado();

    const pedidos = facetsDeMemoria('portal', 'cali');
    const segundos = await segundosHastaTerminar(t, pedidos);

    const { cities, zones } = await pedidos;
    assert.deepEqual([cities, zones], [['cali'], ['Granada']], caso);
    assert.ok(segundos < 10, `${caso}: tardó ${segundos} s y a los 10 se rinde el filtro entero`);
  }
  const dicho = registro.mock.calls.map(({ arguments: [linea] }) => String(linea)).join('\n');
  assert.match(dicho, /ciudades_con_avisos: .*Los filtros salen de una muestra/);
});
