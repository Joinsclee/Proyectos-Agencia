/**
 * Con la base saturada, la página dice que no pudo leer: ni da por retirado lo que
 * no llegó, ni se queda esperándolo.
 *
 * Cualquier fallo al leer una ficha contestaba «no encontrado» y la persona leía que ya
 * no estaba en el Radar. Los guardados salían vacíos, como si se hubieran borrado. Y la
 * caja de comparables se quedaba en «Comparando…» hasta dos minutos, sin ofrecer nada.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, test } from 'node:test';
import vm from 'node:vm';
import { abrirPagina, GUIONES_DE_LA_FICHA, leerLaFicha } from './demo/pagina-de-prueba.js';

process.env.VERCEL = '1';
process.env.SUPABASE_URL = 'https://base-de-mentira.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'clave-de-mentira-para-las-pruebas';
const { manejarPeticion } = await import('./index.js');

// ─────────────────────────────  lo que contesta el servidor  ─────────────────────────────

const FICHA = { id: '11111111-1111-4111-8111-111111111111', source: 'fincaraiz', type: 'apartment', price: 300_000_000, city: 'cali', crece_tier: 'sin', features: {} };
const RETIRADA = '22222222-2222-4222-8222-222222222222';
const ANA = { id: '33333333-3333-4333-8333-333333333333', email: 'ana@ejemplo.test', app_metadata: {}, user_metadata: { favorites: [{ kind: 'portal', id: FICHA.id, at: '2026-12-01T00:00:00Z' }] } };

type Contesta = () => Response;
const sana: Contesta = () => Response.json([FICHA]);
/** Las respuestas de PostgREST 14 a una lectura que no se pudo hacer. */
const AVERIAS: Record<string, Contesta> = {
  'una consulta cortada por lenta': () => Response.json({ code: '57014', message: 'canceling statement due to statement timeout' }, { status: 500 }),
  'la cola de conexiones llena': () => Response.json({ code: 'PGRST003', message: 'Timed out acquiring connection from connection pool.' }, { status: 504 }),
  'un corte de red': () => { throw new TypeError('fetch failed'); },
};

const irDeVerdad = globalThis.fetch;
const servidor = createServer(manejarPeticion);
let radar = '';
let base: Contesta = sana;
let cuenta: Contesta = () => Response.json(ANA);

before(async () => {
  await new Promise<void>((listo) => { servidor.listen(0, '127.0.0.1', listo); });
  radar = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  globalThis.fetch = (async (url: string | URL, opciones?: RequestInit) => {
    if (String(url).startsWith(radar)) return irDeVerdad(url, opciones);
    const { pathname } = new URL(String(url));
    if (pathname.startsWith('/auth/v1/admin/users/')) return cuenta();
    return pathname.startsWith('/auth/v1/') ? Response.json(ANA) : base();
  }) as typeof fetch;
});
beforeEach((t) => {
  base = sana;
  cuenta = () => Response.json(ANA);
  // Cada avería deja su línea en el registro, que es lo que tiene que hacer.
  if ('mock' in t) t.mock.method(console, 'error', () => {});
});
after(() => { globalThis.fetch = irDeVerdad; servidor.closeAllConnections(); servidor.close(); });

const conSesion = { Authorization: 'Bearer la-sesion-de-ana' };
const pedirFicha = (id: string) => fetch(`${radar}/api/property?kind=portal&id=${id}`);
const pedirReporte = (id: string) => fetch(`${radar}/api/reporte?kind=portal&id=${id}`, { headers: conSesion });
const pedirGuardados = () => fetch(`${radar}/api/favorites?full=1`, { headers: conSesion });
/** La lista que enciende los corazones al entrar. */
const pedirCorazones = () => fetch(`${radar}/api/favorites`, { headers: conSesion });
const pedirSimulada = (id: string) => fetch(`${radar}/api/propiedades`, {
  method: 'POST', headers: conSesion, body: JSON.stringify({ refs: [{ kind: 'portal', id }] }),
});

test('una ficha que no existe, o un identificador que no lo es, es un 404', async () => {
  base = () => Response.json({ code: 'PGRST116', details: 'The result contains 0 rows', message: 'Cannot coerce the result to a single JSON object' }, { status: 406 });
  assert.equal((await pedirFicha(RETIRADA)).status, 404);
  base = () => Response.json({ code: '22P02', message: 'invalid input syntax for type uuid: "cualquier-cosa"' }, { status: 400 });
  assert.equal((await pedirFicha('cualquier-cosa')).status, 404);
});

for (const [cual, averia] of Object.entries(AVERIAS)) {
  test(`con ${cual}, la ficha no se da por retirada`, async () => {
    base = averia;
    for (const pedir of [pedirFicha, pedirReporte, pedirSimulada]) {
      const r = await pedir(FICHA.id);
      assert.equal(r.status, 500, r.url);
    }
  });

  test(`con ${cual}, los guardados no salen vacíos`, async () => {
    base = averia;
    assert.equal((await pedirGuardados()).status, 500);
  });
}

test('si lo que falla es leer la cuenta, los guardados tampoco salen vacíos', async () => {
  cuenta = () => Response.json({ message: 'Database error loading user' }, { status: 500 });
  assert.equal((await pedirGuardados()).status, 500);
  // Un 200 con la lista vacía apagaba los corazones, y la página no lo volvía a pedir.
  assert.equal((await pedirCorazones()).status, 500);
});

test('lo que sí se pudo leer sigue llegando, y lo retirado se nota', async () => {
  const guardados = await (await pedirGuardados()).json() as { properties: Array<{ id: string }> };
  assert.deepEqual(guardados.properties.map(({ id }) => id), [FICHA.id]);

  base = () => Response.json([]);
  const simulada = await pedirSimulada(RETIRADA);
  assert.equal(simulada.status, 200);
  assert.deepEqual((await simulada.json() as { properties: unknown[] }).properties, []);
});

// ─────────────────────────────  lo que enseña la página  ─────────────────────────────

const app = await readFile(new URL('./public/app.js', import.meta.url), 'utf8');
const trozo = (desde: string, hasta: string) => {
  const inicio = app.indexOf(desde);
  const fin = app.indexOf(hasta, inicio);
  assert.ok(inicio >= 0 && fin > inicio, `app.js ya no tiene «${desde}» antes de «${hasta}»`);
  return app.slice(inicio, fin);
};
/** Lo que aguanta el listado antes de decir que no pudo cargar. */
const PACIENCIA_MS = 25_000;
/** Pedir con la sesión puesta, como lo hace la aplicación. */
const CON_SESION = [
  await readFile(new URL('./public/sesion.js', import.meta.url), 'utf8'),
  trozo('const fetchConSesion', '/**\n * La sesión que ya no se puede renovar'),
  trozo('async function pedirJSON', '/** Cuánto se espera antes de volver a pedir una cuenta'),
].join('\n');

/**
 * La página con un servidor que contesta lo que diga `servidorDice`, o nada. Los plazos
 * vencen en el acto: se comprueba que existen, cuánto dan y qué queda en pantalla.
 */
function pagina(guion: string, { servidorDice, ...alrededor }: Record<string, unknown> & { servidorDice?: () => Response }) {
  const plazos: number[] = [];
  const elementos = new Map<string, { innerHTML: string; style: Record<string, string> }>();
  const $ = (id: string) => {
    if (!elementos.has(id)) elementos.set(id, { innerHTML: '', style: {} });
    return elementos.get(id)!;
  };
  const pedir = (_url: string, opciones: RequestInit = {}) => (servidorDice
    ? Promise.resolve(servidorDice())
    : new Promise((_, cortar) => { if (opciones.signal?.aborted) cortar(opciones.signal.reason); }));
  const contexto: Record<string, any> = {
    $, esc: String, Number, URLSearchParams, encodeURIComponent, AbortController,
    addEventListener() {}, localStorage: { getItem: () => null, removeItem() {} },
    setTimeout: (vence: () => void, ms: number) => { plazos.push(ms); vence(); },
    AbortSignal: { timeout: (ms: number) => { plazos.push(ms); return AbortSignal.abort(new DOMException('sin respuesta', 'TimeoutError')); } },
    fetch: pedir,
    ...alrededor,
  };
  vm.runInNewContext(`window = globalThis;\n${CON_SESION}\n${guion}`, contexto);
  return { contexto, plazos, $ };
}

/** Falla con un motivo legible en vez de quedarse colgada con la página. */
async function sinColgarse<T>(tarea: Promise<T>): Promise<T> {
  let reloj: NodeJS.Timeout | undefined;
  const plazo = new Promise<never>((_, rechazar) => {
    reloj = setTimeout(() => rechazar(new Error('la página se quedó esperando al servidor')), 500);
  });
  try { return await Promise.race([tarea, plazo]); } finally { clearTimeout(reloj); }
}

/** La ficha ya pintada, con `ficha-viva.js` esperando lo que contesta el servidor. */
async function fichaPintada() {
  const web = await abrirPagina({ html: 'index.html', guiones: GUIONES_DE_LA_FICHA });
  const { RadarFicha, RadarFichaViva } = web.contexto;
  const { contexto, plazos } = pagina(`${trozo('const PLAZO_DE_COMPARAR_MS', 'const tarjetaSugerida')} globalThis.pedirDeLaFicha = pedirDeLaFicha;`, {});
  const modulos = { habitaciones: true, banos: true, parqueaderos: true, construccion: true, arriendo: true };
  const caja = web.el('modal-content');
  caja.innerHTML = RadarFicha.inmueble(FICHA, {
    kind: 'portal', titulo: 'Apartamento en Cali', modulos, fotos: [], conCuenta: false, limite: 20, limiteReportes: 20, tarifas: TARIFAS,
  });
  const pedir = (ruta: string) => () => contexto.pedirDeLaFicha(ruta, { kind: 'portal', id: FICHA.id });
  return { caja, plazos, pedir, RadarFichaViva, contextoDeLaFicha: () => ({ modulos }) };
}
const TARIFAS = { notaria: 0.0027, impuesto: 0.01, derechos: 0.005 };

test('si los comparables no llegan, la ficha ofrece reintentar', async () => {
  const { caja, plazos, pedir, RadarFichaViva, contextoDeLaFicha } = await fichaPintada();
  await sinColgarse(RadarFichaViva.llenarMercado(caja, { p: FICHA, contexto: contextoDeLaFicha, pedir: pedir('/api/market') }));

  assert.deepEqual(plazos, [PACIENCIA_MS]);
  assert.match(caja.querySelector('[data-fic="frases"]')!.innerHTML, /No se pudo volver a comparar[\s\S]*data-reintentar-mercado>Reintentar/);
  assert.equal(caja.querySelector('[data-fic="regla"]')!.hidden, true, 'sin cuenta no se enseña una regla vacía');
});

test('el análisis de una ficha de portal se pide como el servidor lo entiende', async () => {
  const pedidos: Array<{ kind: string; id: string }> = [];
  const caja = { isConnected: true, innerHTML: '', append() {} };
  const boton = { closest: () => caja, disabled: false, textContent: '' };
  for (const kind of ['portal', 'banco', 'remate']) {
    const { contexto } = pagina(trozo('async function analizarConIA(', '/** Los que se usaron para comparar.'), {
      fichaEnPantalla: { kind, id: '7', p: { price: 1, minimum_bid: 1 } },
      fetch: async (_: string, { body }: { body: string }) => { pedidos.push(JSON.parse(body)); return Response.json({ ok: true }); },
      RadarFicha: { dictamen: () => '' }, RadarFichaViva: { otras() {} }, tarjetaSugerida: null, $: () => null,
    });
    await contexto.analizarConIA(boton);
  }
  assert.deepEqual(pedidos.map(({ kind }) => kind), ['banco', 'banco', 'remate'], '«portal» lo rechaza con un 400');
});

test('si el arriendo no llega, la calculadora sigue sin él', async () => {
  const { caja, plazos, pedir, RadarFichaViva } = await fichaPintada();
  const estado = caja.querySelector('[data-rental-market]')!;
  const calc = caja.querySelector('.calc')!;
  // El DOM de prueba no anida: la calculadora es toda la caja.
  estado.closest = () => calc;
  calc.querySelector = (selector) => caja.querySelector(selector);
  await sinColgarse(RadarFichaViva.llenarArriendo(caja, { pedir: pedir('/api/rental-market'), tarifas: TARIFAS }));

  assert.deepEqual(plazos, [PACIENCIA_MS]);
  assert.equal(estado.hidden, true, 'no se queda en «Buscando…»');
  assert.match(caja.querySelector('.rent-nota')!.innerHTML, /Escribe cuánto crees que podrías cobrar/);
});

const capa = { ficha: { kind: 'portal', id: FICHA.id } };
for (const [desde, abrir] of Object.entries({
  'el listado': (web: Record<string, any>) => web.ensenarFicha(capa, web.pedirFicha(capa.ficha)),
  'las simulaciones guardadas': (web: Record<string, any>) => web.abrirFichaDeSimulacion('portal', FICHA.id),
})) {
  test(`una ficha que no llega desde ${desde} se dice, y no se da por retirada`, async () => {
    const avisos: string[] = [];
    const { contexto, plazos } = pagina([
      trozo('const FICHA_QUE_NO_ESTA', 'async function abrirFicha('),
      trozo('async function abrirFichaDeSimulacion(', 'async function saveSimulation('),
    ].join('\n'), {
      favKey: (kind: string, id: string) => `${kind}:${id}`,
      auth: { token: 'la-sesion-de-ana' },
      historial: { abrir: () => capa, capaActual: () => capa, volver() {} },
      showToast: (texto: string) => { avisos.push(texto); },
    });
    await sinColgarse(abrir(contexto));

    assert.deepEqual(plazos, [PACIENCIA_MS]);
    assert.deepEqual(avisos, ['No se pudo abrir la ficha. Inténtalo de nuevo.']);
  });
}

test('un análisis con IA que no llega se dice, en vez de quedarse en «Analizando…»', async () => {
  const { RadarFicha } = await leerLaFicha();
  const puestos: unknown[] = [];
  const caja = { innerHTML: '', isConnected: true, append: (uno: unknown) => { puestos.push(uno); } };
  const boton = { closest: () => caja, disabled: false, textContent: 'Analizar' };
  const { contexto, plazos } = pagina(trozo('async function analizarConIA(', '/** Los que se usaron para comparar'), {
    RadarFicha, RadarFichaViva: { otras() {} }, tarjetaSugerida() {},
    fichaEnPantalla: { kind: 'banco', id: FICHA.id, p: FICHA },
  });
  await sinColgarse(contexto.analizarConIA(boton));

  assert.deepEqual(plazos, [90_000], 'la IA tarda más que la base');
  assert.match(caja.innerHTML, /No se pudo generar el análisis/);
  assert.deepEqual([puestos, boton.textContent, boton.disabled], [[boton], 'Reintentar', false]);
});

for (const [cual, servidorDice] of Object.entries({
  'no contesta': undefined,
  'dice que falló': () => Response.json({ error: 'Error interno del servidor' }, { status: 500 }),
})) {
  test(`si el servidor ${cual}, los guardados no se dan por perdidos`, async () => {
    const corazones = new Set([`portal:${FICHA.id}`]);
    const { contexto, plazos, $ } = pagina([
      trozo('let listasDeGuardados = 0;', 'async function leerLaCuenta('),
      trozo('async function loadGuardados(', 'function renderPager('),
    ].join('\n'), {
      servidorDice, state: { loadSeq: 0 }, corazones, confirmados: [], auth: { token: 'la-sesion-de-ana' },
      setResultText() {}, renderLoadingSkeletons() {}, clearLoadingSkeletons() {}, updateFavCount() {},
      limpiarAlrededor() {}, pintarFichas() {}, ultimoAviso: null, emptyState: (titulo: string) => titulo, botonReintentar: () => 'Reintentar',
    });
    await sinColgarse(contexto.loadGuardados());

    assert.deepEqual(plazos, [PACIENCIA_MS]);
    assert.equal($('empty').innerHTML, 'No se pudo cargar');
    assert.equal(contexto.corazones, corazones, 'los corazones siguen como estaban');
  });
}

test('el comparador dice que no pudo cargar los guardados, no que falten', async () => {
  const { el } = await abrirPagina({
    html: 'comparador.html', guiones: ['nombres.js', 'regla.js', 'tarjetas.js', 'marco.js', 'comparador.js'], token: 'la-sesion-de-ana',
    responder: () => ({ status: 500, cuerpo: { error: 'Error interno del servidor' } }),
  });

  assert.equal(el('compare-message').textContent, 'No se pudieron cargar tus guardados.');
  assert.equal(el('compare-picker').innerHTML, '');
});
