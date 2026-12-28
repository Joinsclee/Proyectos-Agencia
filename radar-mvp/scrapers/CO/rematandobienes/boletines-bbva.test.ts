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
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, beforeEach, test } from 'node:test';

const RAIZ = 'https://www.bbva.com.co/content/dam/remates';
const CASAS = `${RAIZ}/Casas-Inventario-de-Bienes-0403.pdf`;
const APARTAMENTOS = `${RAIZ}/Apartamentos-Inventario-Bienes-0403.pdf`;
const OFICINAS = `${RAIZ}/Oficinas-Inventario-Bienes-0403.pdf`;

/** Lo que enlaza la página del banco, las fichas ya guardadas de cada boletín y cuáles se leyeron enteros. */
let enlaces: string[] = [];
let guardadas = new Map<string, number>();
let enteros: string[] = [];
/** ¿Deja el banco descargar sus PDF, o contesta 403 como hace con el servidor? */
let elBancoEntrega = false;
/** Cuántas fichas de cada lote llega a guardar la base. */
let queGuarda = Infinity;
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
  const responder = (estado: number, datos?: unknown) => {
    res.writeHead(estado, { 'Content-Type': 'application/json' });
    res.end(datos === undefined ? undefined : JSON.stringify(datos));
  };
  if (url.pathname.startsWith('/storage/')) { req.resume(); responder(200, { Id: '1', Key: 'foto' }); return; }
  const cuerpo = await cuerpoDe(req);
  if (url.pathname.endsWith('/scrape')) {
    if (String(cuerpo.url).endsWith('.pdf')) { descargas.push(String(cuerpo.url)); responder(500, { success: false, error: 'sin PDF en la prueba' }); return; }
    responder(200, { success: true, data: { markdown: '', html: '', links: enlaces, metadata: {} } });
    return;
  }
  if (url.pathname.endsWith('/scraping_logs')) {
    if (req.method === 'PATCH') { cierre = cuerpo; responder(204); return; }
    if (req.method === 'GET') {
      const buscado = JSON.parse((url.searchParams.get('meta') ?? '').replace('cs.', '')) as { boletines: string[] };
      responder(200, buscado.boletines.every((b) => enteros.includes(b)) ? [{ id: 1 }] : []);
      return;
    }
    responder(201, { id: 1 });
    return;
  }
  if (req.method === 'POST') { responder(201, (cuerpo as unknown as unknown[]).slice(0, queGuarda).map((_, i) => ({ id: `${i}` }))); return; }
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

// La revisión automática no tiene poppler: tres programas de mentira hacen de él. Cada
// boletín trae tres páginas con una ficha. La segunda de los apartamentos no se deja leer, y
// en las oficinas la primera es la tabla resumen y la última escribe el código como se le diga.
const programas = mkdtempSync(join(tmpdir(), 'radar-poppler-'));
const programa = (nombre: string, ordenes: string) =>
  writeFileSync(join(programas, nombre), `#!/bin/sh\n${ordenes}\n`, { mode: 0o755 });
programa('pdfinfo', 'echo "Pages: 3"');
programa('pdftoppm', 'printf x > "${11}-$7.jpg"');
programa('pdftotext', `case "$6" in *apartment.pdf) codigo="No 2$3";; *commercial.pdf) codigo="No 3$3";; *) codigo="No 1$3";; esac
case "$6-$3" in
  *apartment.pdf-2) exit 1;;
  *commercial.pdf-1) printf 'Ciudad  Barrio  Precio sugerido\\nCali  Granada  $ 350.000.000\\n'; exit;;
  *commercial.pdf-3) codigo=$ULTIMO_CODIGO;;
esac
printf 'Cali – Granada\\nPrecio sugerido: $ 350.000.000.oo %s\\nÁrea: 80 m2\\n' "$codigo"`);
process.env.PATH = `${programas}:${process.env.PATH}`;

const { run } = await import('../bbva/index-v2.js');

const fetchDeVerdad = globalThis.fetch;
beforeEach(() => {
  descargas = [];
  cierre = {};
  enteros = [];
  guardadas = new Map();
  elBancoEntrega = false;
  queGuarda = Infinity;
  process.env.ULTIMO_CODIGO = 'No 33';
  // El banco no se toca desde las pruebas.
  globalThis.fetch = async (entrada, opciones) => {
    const destino = String(entrada instanceof Request ? entrada.url : entrada);
    if (destino.startsWith(local)) return fetchDeVerdad(entrada, opciones);
    descargas.push(destino);
    return elBancoEntrega ? new Response('%PDF-1.7') : new Response('', { status: 403 });
  };
});
afterEach(() => { globalThis.fetch = fetchDeVerdad; });
after(() => {
  servicios.closeAllConnections();
  servicios.close();
  rmSync(programas, { recursive: true, force: true });
});
/** Qué boletines dejó apuntados como leídos enteros. */
const apuntados = () => (cierre.meta as { boletines?: string[] }).boletines;

test('si el banco publica los mismos boletines, se renuevan sus fichas sin descargar nada', async () => {
  enlaces = [CASAS, APARTAMENTOS];
  guardadas = new Map([[CASAS, 36], [APARTAMENTOS, 118]]);
  enteros = [CASAS, APARTAMENTOS];

  const resultado = await run();

  assert.deepEqual(descargas, []);
  assert.equal(resultado.records_found, 154);
  assert.equal(resultado.records_inserted, 154);
  assert.equal(cierre.status, 'success');
  assert.deepEqual(apuntados(), [CASAS, APARTAMENTOS], 'para que la siguiente tampoco los baje');
});

test('un boletín que no se había cargado sí se descarga, y si falla no arrastra a los demás', async () => {
  const nuevo = `${RAIZ}/Casas-Inventario-de-Bienes-1201.pdf`;
  enlaces = [nuevo, APARTAMENTOS];
  guardadas = new Map([[APARTAMENTOS, 118]]);
  enteros = [APARTAMENTOS];

  const resultado = await run();

  assert.deepEqual([...new Set(descargas)], [nuevo]);
  assert.equal(resultado.records_inserted, 118);
  assert.equal(cierre.status, 'partial');
  assert.equal(resultado.incompleta, true, 'sin leerlo no se sabe qué casas siguen a la venta');
});

test('un boletín del que solo se guardó una parte se vuelve a descargar', async () => {
  enlaces = [CASAS];
  guardadas = new Map([[CASAS, 1]]);

  await run();

  assert.deepEqual([...new Set(descargas)], [CASAS]);
});

test('queda apuntado el boletín que se leyó entero, y no el que perdió una página', async () => {
  enlaces = [CASAS, APARTAMENTOS];
  elBancoEntrega = true;

  const resultado = await run();

  assert.equal(resultado.records_inserted, 5);
  assert.deepEqual(apuntados(), [CASAS]);
  assert.equal(resultado.incompleta, true);
});

test('una lectura de prueba, con --max, no cuenta como boletín entero', async () => {
  enlaces = [CASAS];
  elBancoEntrega = true;

  const resultado = await run({ maxPages: 3 });

  assert.equal(resultado.records_inserted, 3, 'aunque el tope llegue a la última página');
  assert.deepEqual(apuntados(), []);
});

test('un boletín bien leído pero mal guardado tampoco cuenta: si no, no se volvería a bajar', async () => {
  enlaces = [CASAS];
  elBancoEntrega = true;
  queGuarda = 1;

  const resultado = await run();

  assert.equal(resultado.records_inserted, 1);
  assert.deepEqual(apuntados(), []);
  assert.equal(resultado.incompleta, true);
});

test('una ficha que no se supo leer cuenta como sin leer, y las tablas del principio no', async () => {
  enlaces = [OFICINAS];
  elBancoEntrega = true;

  await run();
  assert.deepEqual(apuntados(), [OFICINAS], 'una tabla con precios no es una ficha perdida');

  process.env.ULTIMO_CODIGO = 'No. 33';
  const resultado = await run();

  assert.equal(resultado.records_inserted, 1);
  assert.deepEqual(apuntados(), [], 'apuntarlo sería no volver a bajarlo nunca');
  assert.equal(resultado.incompleta, true);
  assert.match(JSON.stringify(cierre.errors), /p3.*No\. 33/, 'con la línea que no se entendió, para poder arreglarlo');
});

test('de las viviendas que comparten código se guarda una, y las demás quedan anotadas', async () => {
  enlaces = [OFICINAS];
  elBancoEntrega = true;
  process.env.ULTIMO_CODIGO = 'No 32-B';

  const resultado = await run();

  assert.equal(resultado.records_inserted, 1);
  assert.deepEqual(apuntados(), [OFICINAS], 'bajarlo otra vez daría lo mismo');
  assert.match(JSON.stringify((cierre.meta as { repetidas?: string[] }).repetidas), /p3.*No 32-B/);
});

test('un enlace que sale del dominio del banco se ignora', async () => {
  enlaces = ['http://169.254.169.254/Casas-Inventario.pdf', 'https://bbva.com.co.ejemplo.net/Casas-Inventario.pdf', CASAS];
  guardadas = new Map([[CASAS, 36]]);
  enteros = [CASAS];

  await run();

  assert.deepEqual(descargas, []);
});

test('una corrida que no trae ni una ficha queda registrada como fallo', async () => {
  enlaces = [];

  await run();

  assert.equal(cierre.status, 'error');
});
