/**
 * Una carga entera de FincaRaíz con el portal y la base de mentira.
 *
 * Lo que se vigila aquí es que ir más deprisa no cueste avisos: que un tropiezo se repita,
 * que lo que se pierda se diga, y que nada se dé de baja sin haberlo visto todo.
 */
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { setTimeout as esperar } from 'node:timers/promises';
import { run } from './index.js';

const PORTAL = 'https://www.fincaraiz.com.co';
const POR_PAGINA = 21;
const RITMO = {
  descarga: { reintentoMs: 0, pausaMinimaMs: 0, pausaMaximaMs: 0, frenoMs: 0, frenosSeguidosMaximo: 3 },
  guardado: { pausasMs: [0], pendientesMaximo: 2, rondasPerdidasMaximo: 3 },
};

type Aviso = { source_id: string; city: string };
/** Lo que el portal enseña: páginas por ciudad. */
let ciudades: Record<string, number> = {};
let desconocidas: string[] = [];
/** Ciudades que enseñan los avisos de una vecina. */
let vecinas: Record<string, string> = {};
let alPedirPagina: (ruta: string) => Promise<Response | void> = async () => {};
let alGuardar: (avisos: Aviso[]) => Promise<Response | void> = async () => {};
let guardados: Map<string, Aviso>;
let bajas: unknown[];
let cierre: { status?: string; errors?: Array<{ message: string }>; meta?: { full_run?: boolean } };

const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } });
const zona = (city: string) => ({
  country_code: 'CO', city, portal: 'fincaraiz', operation: 'venta', property_type: 'inmuebles', neighborhood_slug: '',
  city_slug: city, dept_slug: '', location_id: null, price_min: null, price_max: null, area_min: null, area_max: null,
  stratum_min: null, stratum_max: null, bedrooms_min: null, max_pages: 120, min_comparables: 8,
});
const aviso = (city: string, n: number) => ({
  id: `${city}-${n}`, link: `/casa-en-venta-en-${city}/${n}`, title: 'Casa', address: 'Calle 1', m2: 80, m2Built: 80,
  price: { amount: 250_000_000, currency: { name: 'COP' } }, property_type: { name: 'Casa' }, locations: {}, images: [],
});

function contestarPortal(ruta: string): Response {
  const [, , ciudad = '', pagina = 'pagina1'] = ruta.slice(1).split('/');
  const numero = Number(pagina.replace('pagina', ''));
  const lastPage = ciudades[ciudad] ?? 0;
  const data = numero <= lastPage
    ? Array.from({ length: POR_PAGINA }, (_, i) => aviso(vecinas[ciudad] ?? ciudad, (numero - 1) * POR_PAGINA + i)) : [];
  const props = { pageProps: { fetchResult: { searchFast: { data, paginatorInfo: { lastPage, total: lastPage * POR_PAGINA } } } } };
  const respuesta = new Response(`<script id="__NEXT_DATA__">${JSON.stringify({ props })}</script>`);
  Object.defineProperty(respuesta, 'url', { value: PORTAL + (desconocidas.includes(ciudad) ? '/venta' : ruta) });
  return respuesta;
}

async function contestarBase(url: URL, metodo: string, cuerpo: string): Promise<Response> {
  const tabla = url.pathname.replace('/rest/v1/', '');
  if (tabla === 'radar_zonas_monitoreadas') return json([...Object.keys(ciudades), ...desconocidas].map(zona));
  if (tabla.startsWith('rpc/mark_stale')) { bajas.push(JSON.parse(cuerpo)); return json([{ incremented: 0, deactivated: 0 }]); }
  if (tabla === 'scraping_logs') {
    if (metodo === 'PATCH') cierre = JSON.parse(cuerpo);
    return json({ id: 1 }, metodo === 'POST' ? 201 : 200);
  }
  if (tabla === 'inmuebles' && metodo === 'POST') {
    const avisos = JSON.parse(cuerpo) as Aviso[];
    const otra = await alGuardar(avisos);
    if (otra) return otra;
    for (const a of avisos) guardados.set(a.source_id, a);
    return json(avisos.map(({ source_id }) => ({ id: source_id, source: 'fincaraiz', source_id })), 201);
  }
  return json([]);
}

const fetchDeVerdad = globalThis.fetch;
beforeEach(() => {
  ciudades = {}; desconocidas = []; vecinas = {}; guardados = new Map(); bajas = []; cierre = {};
  alPedirPagina = async () => {}; alGuardar = async () => {};
  globalThis.fetch = async (entrada, opciones) => {
    const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
    if (url.origin !== PORTAL) return contestarBase(url, opciones?.method ?? 'GET', String(opciones?.body ?? ''));
    return await alPedirPagina(url.pathname) ?? contestarPortal(url.pathname);
  };
});
afterEach(() => { globalThis.fetch = fetchDeVerdad; });

test('trae todas las páginas de todas las ciudades y, con todo visto, da de baja lo que falta', async () => {
  ciudades = { tunja: 14, pasto: 3, neiva: 1 };

  const r = await run({ ritmo: RITMO });

  assert.equal(guardados.size, 18 * POR_PAGINA);
  assert.deepEqual([r.records_found, r.records_inserted, r.incompleta], [378, 378, false]);
  assert.deepEqual([bajas.length, cierre.status, cierre.meta?.full_run], [1, 'success', true]);
});

test('sigue descargando mientras la base guarda, sin pasar de diez páginas a la vez', async () => {
  ciudades = { tunja: 30, pasto: 20 };
  let guardando = false;
  let pedidasMientrasGuarda = 0;
  let enCamino = 0;
  let maximo = 0;
  alPedirPagina = async () => {
    if (guardando) pedidasMientrasGuarda += 1;
    enCamino += 1;
    maximo = Math.max(maximo, enCamino);
    await esperar(3);
    enCamino -= 1;
  };
  alGuardar = async () => { guardando = true; await esperar(30); guardando = false; };

  await run({ ritmo: RITMO });

  assert.equal(guardados.size, 50 * POR_PAGINA);
  assert.ok(pedidasMientrasGuarda > 0, 'antes la descarga esperaba a que acabara cada guardado');
  assert.equal(maximo, 10);
});

test('un lugar que el portal no conoce no trae avisos de otras ciudades, y se dice', async () => {
  ciudades = { tunja: 2, 'vereda-vanguardia': 40 };
  desconocidas = ['vereda-vanguardia'];

  const r = await run({ ritmo: RITMO });

  assert.deepEqual([...new Set([...guardados.values()].map((a) => a.city))], ['tunja']);
  assert.match(cierre.errors?.[0]?.message ?? '', /vereda-vanguardia.*no conoce/);
  assert.equal(bajas.length, 0, 'no se vio todo lo pedido');
  assert.equal(r.incompleta, false, 'repetir la carga no lo arregla');
});

for (const lenta of ['envigado', 'medellin']) {
  test(`un aviso que sale en dos ciudades acaba siempre en la misma, aunque ${lenta} tarde más`, async () => {
    ciudades = { envigado: 12, medellin: 12 };
    vecinas = { medellin: 'envigado' };
    let tropiezo = true;
    alPedirPagina = async (ruta) => { if (ruta.includes(lenta)) await esperar(8); };
    // Y aunque un grupo se quede para la segunda vuelta, que va al final.
    alGuardar = async () => { if (tropiezo) { tropiezo = false; return json({ message: 'fetch failed' }, 500); } };

    const r = await run({ ritmo: { ...RITMO, guardado: { ...RITMO.guardado, pausasMs: [] } } });

    assert.deepEqual([...new Set([...guardados.values()].map((a) => a.city))], ['medellin']);
    assert.deepEqual([guardados.size, r.records_inserted, r.incompleta], [252, 504, false]);
  });
}

test('un grupo que tropieza se repite y no se pierde', async () => {
  ciudades = { tunja: 12 };
  let tropiezos = 1;
  alGuardar = async () => (tropiezos-- > 0 ? json({ message: 'canceling statement due to statement timeout' }, 500) : undefined);

  const r = await run({ ritmo: RITMO });

  assert.deepEqual([guardados.size, r.incompleta, bajas.length], [12 * POR_PAGINA, false, 1]);
});

test('si un grupo no entra de ninguna manera, la carga lo dice y no da de baja a nadie', async () => {
  ciudades = { tunja: 21 };
  // «invalid input syntax» sonaba a un aviso con datos malos, y era el grupo entero.
  alGuardar = async (avisos) => (avisos.some((a) => a.source_id === 'tunja-0')
    ? json({ message: 'invalid input syntax for type numeric' }, 400) : undefined);

  const r = await run({ ritmo: RITMO });

  assert.equal(r.incompleta, true);
  assert.ok(guardados.size >= POR_PAGINA && guardados.size < 21 * POR_PAGINA, 'los demás grupos entran');
  assert.deepEqual([bajas.length, cierre.status, cierre.meta?.full_run], [0, 'partial', false]);
});

test('una página de en medio que llega vacía impide las bajas', async () => {
  ciudades = { tunja: 5 };
  alPedirPagina = async (ruta) => {
    if (!ruta.endsWith('pagina3')) return undefined;
    const vacia = { props: { pageProps: { fetchResult: { searchFast: { data: [], paginatorInfo: { lastPage: 5, total: 105 } } } } } };
    const respuesta = new Response(`<script id="__NEXT_DATA__">${JSON.stringify(vacia)}</script>`);
    Object.defineProperty(respuesta, 'url', { value: PORTAL + ruta });
    return respuesta;
  };

  await run({ ritmo: RITMO });

  assert.deepEqual([guardados.size, bajas.length], [4 * POR_PAGINA, 0]);
});

test('si la base no guarda nada, la carga falla pronto y queda anotada como fallida', async () => {
  ciudades = { tunja: 120, pasto: 120 };
  let paginas = 0;
  alPedirPagina = async () => { paginas += 1; };
  alGuardar = async () => json({ message: 'cannot execute INSERT in a read-only transaction' }, 400);

  await assert.rejects(run({ ritmo: RITMO }), /la base no deja guardar.*read-only/);

  assert.equal(cierre.status, 'error');
  assert.ok(paginas < 120, `dejó de pedir páginas (pidió ${paginas} de 240)`);
  assert.equal(bajas.length, 0);
});
