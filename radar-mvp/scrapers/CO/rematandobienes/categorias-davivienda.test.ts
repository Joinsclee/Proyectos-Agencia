/**
 * Davivienda: una categoría que no se deja leer no puede costarle nada a sus fichas.
 *
 * El portal reparte sus inmuebles en tres listados. Si uno fallaba, solo quedaba un
 * aviso en el registro: la carga se daba por buena con los otros dos y a la segunda
 * vez se daban de baja todas las fichas del que no se pudo leer.
 *
 * Vive en esta carpeta porque es la única de los lectores que recoge `npm test`.
 */
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, beforeEach, test } from 'node:test';

const RAIZ = 'https://bienesalalcancedetodos.davivienda.com';
const APARTAMENTO = '/inmuebles-de-vivienda/apartamentos-000000123456';
const LOCAL = '/inmuebles-comerciales/locales-000000654321';
const enlace = (ruta: string) => `<a href="${ruta}">Ver inmueble</a>`;

/** El listado que se queda sin contestar, y cómo quedó registrada la corrida. */
let sinRespuesta = '';
/** El listado, o la ficha, que el banco tapa con su aviso antifraude. Firecrawl lo entrega como si todo fuera bien. */
let tapado = '';
/** Lo que enseña cada listado, cuántas fichas suyas siguen activas y cuántas de ellas faltaron la última vez. */
let listados: Record<string, string> = {};
let guardadas: Record<string, number> = {};
let conAusencia: Record<string, number> = {};
let baseContesta = true;
let fichasEscritas: Array<{ source_id: string }> = [];
let cierre: Record<string, unknown> = {};

async function cuerpoDe(req: IncomingMessage): Promise<Record<string, unknown>> {
  let crudo = '';
  for await (const trozo of req) crudo += trozo;
  return crudo ? JSON.parse(crudo) : {};
}

/** Hace de Firecrawl y de Supabase a la vez. */
const servicios = createServer(async (req, res) => {
  const ruta = new URL(req.url ?? '/', 'http://local').pathname;
  const cuerpo = await cuerpoDe(req);
  const responder = (estado: number, datos?: unknown) => {
    res.writeHead(estado, { 'Content-Type': 'application/json' });
    res.end(datos === undefined ? undefined : JSON.stringify(datos));
  };
  if (ruta.endsWith('/v2/scrape')) {
    if (cuerpo.url === `${RAIZ}${sinRespuesta}`) { responder(402, { success: false, error: 'Insufficient credits' }); return; }
    if (cuerpo.url === `${RAIZ}${tapado}`) {
      responder(200, { success: true, data: { html: '<h1>Mensaje antifraude</h1>', markdown: '', links: [], metadata: { statusCode: 403 } } });
      return;
    }
    const html = listados[String(cuerpo.url).replace(RAIZ, '')] ?? '<p>Sin inmuebles</p>';
    responder(200, { success: true, data: { html, markdown: '', links: [], metadata: {} } });
    return;
  }
  if (ruta.endsWith('/v2/batch/scrape')) { responder(200, { success: true, id: 'lote', url: '' }); return; }
  if (ruta.endsWith('/v2/batch/scrape/lote')) {
    const ficha = { json: { city: 'Cali', type: 'apartment', price: 350_000_000, area_m2: 80 }, metadata: { sourceURL: `${RAIZ}${APARTAMENTO}`, statusCode: tapado === APARTAMENTO ? 403 : 200 } };
    responder(200, { success: true, status: 'completed', completed: 1, total: 1, data: [ficha] });
    return;
  }
  if (req.method === 'PATCH') { cierre = cuerpo; responder(204); return; }
  if (req.method === 'HEAD' && !baseContesta) { responder(400); return; }
  if (req.method === 'HEAD') {
    const listado = Object.keys(guardadas).find((l) => req.url!.includes(encodeURIComponent(l)) || decodeURIComponent(req.url!).includes(`.com${l}/`));
    const fuera = listado && req.url!.includes('times_missed=eq.0') ? conAusencia[listado] ?? 0 : 0;
    res.writeHead(200, { 'Content-Range': `*/${listado ? guardadas[listado] - fuera : 0}` });
    res.end();
    return;
  }
  if (ruta.endsWith('/inmuebles')) fichasEscritas.push(...(cuerpo as unknown as typeof fichasEscritas));
  responder(201, ruta.endsWith('/scraping_logs') ? { id: 1 } : [{ id: '1' }]);
});
await new Promise<void>((listo) => { servicios.listen(0, '127.0.0.1', listo); });

const local = `http://127.0.0.1:${(servicios.address() as AddressInfo).port}`;
process.env.SUPABASE_URL = local;
process.env.SUPABASE_SERVICE_ROLE_KEY = 'x'.repeat(40);
process.env.FIRECRAWL_API_URL = local;
process.env.FIRECRAWL_API_KEY = 'fc-de-mentira';
const { run } = await import('../davivienda/index.js');

beforeEach(() => {
  sinRespuesta = ''; tapado = ''; guardadas = {}; conAusencia = {}; baseContesta = true; fichasEscritas = []; cierre = {};
  listados = { '/inmuebles-de-vivienda': enlace(APARTAMENTO) };
});
after(() => {
  servicios.closeAllConnections();
  servicios.close();
});

test('si un listado no contesta, la carga lo dice y no se fía de lo que falta', async () => {
  sinRespuesta = '/inmuebles-comerciales';

  const resultado = await run();

  assert.equal(resultado.records_inserted, 1, 'lo que sí se leyó se guarda');
  assert.equal(resultado.incompleta, true);
  assert.equal(cierre.status, 'partial');
  assert.match(JSON.stringify(cierre.errors), /inmuebles-comerciales/);
});

test('con los tres listados leídos, la carga es buena', async () => {
  const resultado = await run();

  assert.equal(Boolean(resultado.incompleta), false);
  assert.equal(cierre.status, 'success');
});

test('el aviso antifraude del banco no es una sección sin inmuebles', async () => {
  tapado = '/inmuebles-comerciales';

  const resultado = await run();

  assert.equal(resultado.incompleta, true);
  assert.match(JSON.stringify(cierre.errors), /inmuebles-comerciales: .*HTTP 403/);
});

test('una sección que se queda a cero de golpe no se da por vendida entera', async () => {
  guardadas = { '/inmuebles-comerciales': 15 };

  const resultado = await run();

  assert.equal(resultado.incompleta, true);
  assert.match(JSON.stringify(cierre.errors), /inmuebles-comerciales: enseña 0 .*15/);
});

test('un destacado de otra sección no basta para dar por leída la que está en mantenimiento', async () => {
  guardadas = { '/inmuebles-comerciales': 15 };
  listados['/inmuebles-comerciales'] = `<p>Sección en mantenimiento</p>${enlace(APARTAMENTO)}`;

  const resultado = await run();

  assert.equal(resultado.incompleta, true);
  assert.match(JSON.stringify(cierre.errors), /inmuebles-comerciales: enseña 0 .*15/);
});

test('las que ya faltaron una vez también cuentan: son las que esta carga daría de baja', async () => {
  guardadas = { '/inmuebles-comerciales': 15 };
  conAusencia = { '/inmuebles-comerciales': 15 };

  assert.equal((await run()).incompleta, true);
});

test('si la base no dice cuántos tenía, se guarda lo leído y no se da de baja a nadie', async () => {
  baseContesta = false;

  const resultado = await run();

  assert.equal(resultado.records_inserted, 1);
  assert.equal(resultado.incompleta, true);
});

test('ni uno suyo suelto: tiene que enseñar al menos la mitad de lo que enseñaba', async () => {
  listados['/inmuebles-comerciales'] = enlace(LOCAL) + enlace(LOCAL);

  guardadas = { '/inmuebles-comerciales': 15 };
  assert.equal((await run()).incompleta, true);

  guardadas = { '/inmuebles-comerciales': 2 };
  assert.equal((await run()).incompleta, false, 'vender uno de dos no es una avería');
});

test('una ficha que el banco no deja ver no se guarda con lo que se lea en su aviso', async () => {
  tapado = APARTAMENTO;

  await run();

  assert.deepEqual(fichasEscritas, []);
  assert.match(JSON.stringify(cierre.errors), /HTTP 403/);
});
