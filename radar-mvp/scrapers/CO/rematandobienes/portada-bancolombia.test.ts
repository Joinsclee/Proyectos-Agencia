/**
 * Bancolombia: que una ficha no salga en la portada no quiere decir que se haya vendido.
 *
 * El lector solo ve la portada del banco, un escaparate de 8 o 16 inmuebles que va rotando
 * entre los miles de su catálogo. Darlos de baja por no salir ocultó fichas vigentes: el
 * 2026-12-27, 9 de las 11 retiradas seguían a la venta.
 *
 * Vive en esta carpeta porque es la única de los lectores que recoge `npm test`.
 */
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, afterEach, beforeEach, test } from 'node:test';

const BANCO = 'https://inmobiliariotu360.bancolombia.com';
const EN_PORTADA = 'apartamento-en-venta-en-cali-1';

interface FichaGuardada { id: string; source_id: string; price: number }
/** Cada unidad que se vende, con lo que ofrece cada vendedor: precio y existencias. */
type Unidades = Array<Array<[precio: number, existencias: number]>>;
/** Las fichas activas que ya había, y lo que vende hoy el banco. La que no está, ya no la vende. */
let guardadas: FichaGuardada[] = [];
let catalogo: Record<string, Unidades> = {};
const unidades = (...precios: number[]): Unidades => precios.map((precio) => [[precio, 1]]);
let elCatalogoContesta = true;
let renovadas: string[] = [];
let paginasPagadas = 0;
let cierre: Record<string, unknown> = {};

async function cuerpoDe(req: IncomingMessage): Promise<Record<string, unknown>> {
  let crudo = '';
  for await (const trozo of req) crudo += trozo;
  return crudo ? JSON.parse(crudo) : {};
}

/** Hace de Firecrawl y de Supabase a la vez. */
const servicios = createServer(async (req, res) => {
  const { pathname: ruta, searchParams } = new URL(req.url ?? '/', 'http://local');
  const cuerpo = await cuerpoDe(req);
  const responder = (estado: number, datos?: unknown) => {
    res.writeHead(estado, { 'Content-Type': 'application/json' });
    res.end(datos === undefined ? undefined : JSON.stringify(datos));
  };
  if (ruta.endsWith('/v2/scrape')) {
    responder(200, { success: true, data: { html: '', markdown: '', links: [`${BANCO}/${EN_PORTADA}/p`], metadata: { statusCode: 200 } } });
    return;
  }
  if (ruta.endsWith('/v2/batch/scrape')) { paginasPagadas += (cuerpo.urls as string[]).length; responder(200, { success: true, id: 'lote', url: '' }); return; }
  if (ruta.endsWith('/v2/batch/scrape/lote')) {
    const ficha = { json: { city: 'Cali', type: 'apartment', price: 350_000_000, area_m2: 80 }, metadata: { sourceURL: `${BANCO}/${EN_PORTADA}/p` } };
    responder(200, { success: true, status: 'completed', completed: 1, total: 1, data: [ficha] });
    return;
  }
  if (ruta.endsWith('/scraping_logs')) {
    if (req.method === 'PATCH') { cierre = cuerpo; responder(204); return; }
    responder(201, { id: 1 });
    return;
  }
  if (req.method === 'GET') { responder(200, guardadas); return; }
  if (req.method === 'PATCH') {
    renovadas = (searchParams.get('id') ?? '').replace(/^in\.\(|\)$/g, '').split(',');
    assert.equal(cuerpo.times_missed, 0);
    responder(204);
    return;
  }
  responder(201, [{ id: '1' }]);
});
await new Promise<void>((listo) => { servicios.listen(0, '127.0.0.1', listo); });

const local = `http://127.0.0.1:${(servicios.address() as AddressInfo).port}`;
process.env.SUPABASE_URL = local;
process.env.SUPABASE_SERVICE_ROLE_KEY = 'x'.repeat(40);
process.env.FIRECRAWL_API_URL = local;
process.env.FIRECRAWL_API_KEY = 'fc-de-mentira';

const { run } = await import('../bancolombia/index.js');

const fetchDeVerdad = globalThis.fetch;
beforeEach(() => {
  guardadas = [{ id: 'a', source_id: EN_PORTADA, price: 350_000_000 }];
  catalogo = {};
  elCatalogoContesta = true;
  renovadas = [];
  paginasPagadas = 0;
  cierre = {};
  // El banco no se toca desde las pruebas.
  globalThis.fetch = async (entrada, opciones) => {
    const destino = String(entrada instanceof Request ? entrada.url : entrada);
    if (destino.startsWith(local)) return fetchDeVerdad(entrada, opciones);
    if (!elCatalogoContesta) return new Response('', { status: 503 });
    const slug = /\/products\/search\/([^/]+)\/p$/.exec(destino)?.[1] ?? '';
    const vendidas = catalogo[slug];
    return Response.json(vendidas ? [{
      items: vendidas.map((vendedores) => ({
        sellers: vendedores.map(([Price, AvailableQuantity]) => ({ commertialOffer: { Price, AvailableQuantity } })),
      })),
    }] : []);
  };
});
afterEach(() => { globalThis.fetch = fetchDeVerdad; });
after(() => {
  servicios.closeAllConnections();
  servicios.close();
});

test('la que hoy no sale en la portada pero sigue a la venta se renueva, sin pagar por leerla', async () => {
  guardadas.push({ id: 'b', source_id: 'casa-en-venta-en-bello-2', price: 480_000_000 });
  catalogo = { 'casa-en-venta-en-bello-2': unidades(480_000_000) };

  const resultado = await run();

  assert.deepEqual(renovadas, ['b']);
  assert.equal(paginasPagadas, 1);
  assert.equal(Boolean(resultado.incompleta), false);
  assert.equal(cierre.status, 'success');
});

test('la que el banco retiró, o vende a otro precio, no se renueva', async () => {
  guardadas.push(
    { id: 'b', source_id: 'casa-vendida-en-bello-2', price: 480_000_000 },
    { id: 'c', source_id: 'casa-rebajada-en-bello-3', price: 480_000_000 },
  );
  catalogo = { 'casa-rebajada-en-bello-3': unidades(450_000_000) };

  const resultado = await run();

  assert.deepEqual(renovadas, []);
  assert.equal(Boolean(resultado.incompleta), false);
});

test('un proyecto se vende por unidades, y vale con que una siga a nuestro precio', async () => {
  // Así están 13 de las 27 fichas guardadas: la nuestra no siempre es la primera que devuelve.
  guardadas.push({ id: 'b', source_id: 'proyecto-de-vivienda-jazz', price: 791_973_200 });
  catalogo = { 'proyecto-de-vivienda-jazz': unidades(788_973_200, 791_973_200) };

  await run();

  assert.deepEqual(renovadas, ['b']);
});

test('si a un vendedor no le quedan existencias, cuenta el que sí las tiene', async () => {
  guardadas.push(
    { id: 'b', source_id: 'casa-en-venta-en-bello-2', price: 480_000_000 },
    { id: 'c', source_id: 'casa-agotada-en-bello-3', price: 480_000_000 },
  );
  catalogo = {
    'casa-en-venta-en-bello-2': [[[480_000_000, 0], [480_000_000, 99_999]]],
    'casa-agotada-en-bello-3': [[[480_000_000, 0]]],
  };

  await run();

  assert.deepEqual(renovadas, ['b']);
});

test('si hay más fichas de las que la base entrega de una vez, no se da de baja a ninguna', async () => {
  guardadas = Array.from({ length: 1000 }, (_, i) => ({ id: `${i}`, source_id: EN_PORTADA, price: 1 }));

  assert.equal((await run()).incompleta, true);
});

test('si el catálogo no contesta no se sabe qué sigue a la venta, y la carga lo dice', async () => {
  guardadas.push({ id: 'b', source_id: 'casa-en-venta-en-bello-2', price: 480_000_000 });
  elCatalogoContesta = false;

  const resultado = await run();

  assert.equal(resultado.records_inserted, 1, 'lo de la portada se guarda igual');
  assert.equal(resultado.incompleta, true);
  assert.equal(cierre.status, 'partial');
  assert.match(JSON.stringify(cierre.errors), /catálogo.*HTTP 503/);
});
