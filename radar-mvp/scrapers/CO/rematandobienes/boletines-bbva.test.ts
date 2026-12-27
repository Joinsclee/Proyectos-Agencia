/**
 * BBVA: descargar un boletín solo cuando el banco publica uno nuevo.
 *
 * Cada PDF se paga a Firecrawl, y si pasa de 10 MB se paga por página. El banco
 * deja el mismo archivo publicado durante meses (lleva la fecha en el nombre), así
 * que bajarlo cada semana gasta el plan para volver a leer lo que ya está guardado.
 *
 * Vive en esta carpeta porque es la única de los lectores que recoge `npm test`.
 */
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, afterEach, beforeEach, test } from 'node:test';

const RAIZ = 'https://www.bbva.com.co/content/dam/remates';
const CASAS = `${RAIZ}/Casas-Inventario-de-Bienes-0403.pdf`;
const APARTAMENTOS = `${RAIZ}/Apartamentos-Inventario-Bienes-0403.pdf`;

/** Lo que enlaza la página del banco y las fichas ya guardadas de cada boletín. */
let enlaces: string[] = [];
let guardadas = new Map<string, number>();
/** Lo que se pidió fuera de casa y cómo quedó registrada la corrida. */
let descargas: string[] = [];
let cierre: Record<string, unknown> = {};

async function cuerpoDe(req: IncomingMessage): Promise<Record<string, unknown>> {
  let crudo = '';
  for await (const trozo of req) crudo += trozo;
  return crudo ? JSON.parse(crudo) : {};
}

/** Hace de Firecrawl (la página del banco) y de Supabase a la vez. */
const servicios = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://local');
  const cuerpo = await cuerpoDe(req);
  const responder = (estado: number, datos?: unknown) => {
    res.writeHead(estado, { 'Content-Type': 'application/json' });
    res.end(datos === undefined ? undefined : JSON.stringify(datos));
  };
  if (url.pathname.endsWith('/scrape')) {
    if (String(cuerpo.url).endsWith('.pdf')) { descargas.push(String(cuerpo.url)); responder(500, { success: false, error: 'sin PDF en la prueba' }); return; }
    responder(200, { success: true, data: { markdown: '', html: '', links: enlaces, metadata: {} } });
    return;
  }
  if (url.pathname.endsWith('/scraping_logs')) {
    if (req.method === 'PATCH') { cierre = cuerpo; responder(204); return; }
    responder(201, { id: 1 });
    return;
  }
  const boletin = (url.searchParams.get('source_url') ?? '').replace('eq.', '');
  assert.equal(cuerpo.is_active, true, 'renovar una ficha la deja activa');
  responder(200, Array.from({ length: guardadas.get(boletin) ?? 0 }, (_, i) => ({ id: `${i}` })));
});
await new Promise<void>((listo) => { servicios.listen(0, '127.0.0.1', listo); });

const local = `http://127.0.0.1:${(servicios.address() as AddressInfo).port}`;
process.env.SUPABASE_URL = local;
process.env.SUPABASE_SERVICE_ROLE_KEY = 'x'.repeat(40);
process.env.FIRECRAWL_API_URL = local;
process.env.FIRECRAWL_API_KEY = 'fc-de-mentira';
const { run } = await import('../bbva/index-v2.js');

const fetchDeVerdad = globalThis.fetch;
beforeEach(() => {
  descargas = [];
  cierre = {};
  // El banco no se toca desde las pruebas: contesta 403, como hace con el servidor.
  globalThis.fetch = async (entrada, opciones) => {
    const destino = String(entrada instanceof Request ? entrada.url : entrada);
    if (destino.startsWith(local)) return fetchDeVerdad(entrada, opciones);
    descargas.push(destino);
    return new Response('', { status: 403 });
  };
});
afterEach(() => { globalThis.fetch = fetchDeVerdad; });
after(() => {
  servicios.closeAllConnections();
  servicios.close();
});

test('si el banco publica los mismos boletines, se renuevan sus fichas sin descargar nada', async () => {
  enlaces = [CASAS, APARTAMENTOS];
  guardadas = new Map([[CASAS, 36], [APARTAMENTOS, 118]]);

  const resultado = await run();

  assert.deepEqual(descargas, []);
  assert.equal(resultado.records_found, 154);
  assert.equal(resultado.records_inserted, 154);
  assert.equal(cierre.status, 'success');
});

test('un boletín que no se había cargado sí se descarga, y si falla no arrastra a los demás', async () => {
  const nuevo = `${RAIZ}/Casas-Inventario-de-Bienes-1201.pdf`;
  enlaces = [nuevo, APARTAMENTOS];
  guardadas = new Map([[APARTAMENTOS, 118]]);

  const resultado = await run();

  assert.deepEqual([...new Set(descargas)], [nuevo]);
  assert.equal(resultado.records_inserted, 118);
  assert.equal(cierre.status, 'partial');
});

test('un enlace que sale del dominio del banco se ignora', async () => {
  enlaces = ['http://169.254.169.254/Casas-Inventario.pdf', 'https://bbva.com.co.ejemplo.net/Casas-Inventario.pdf', CASAS];
  guardadas = new Map([[CASAS, 36]]);

  await run();

  assert.deepEqual(descargas, []);
});

test('una corrida que no trae ni una ficha queda registrada como fallo', async () => {
  enlaces = [];
  guardadas = new Map();

  await run();

  assert.equal(cierre.status, 'error');
});
