/**
 * Los adjuntos no llenan la memoria de la web.
 *
 * Uno de 10 MB ocupa unos 60 mientras el asistente contesta, y entraban todos los que
 * llegaran: con doce a la vez la web pasaba de 110 a 430 MB. También los de quien no puede
 * adjuntar, porque se leían enteros antes de decirle que no.
 *
 * El servidor se prueba por dentro, con la identidad y n8n de mentira.
 */
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, afterEach, before, test } from 'node:test';
import { setTimeout as esperar } from 'node:timers/promises';

process.env.VERCEL = '1';
process.env.SUPABASE_URL = 'https://base-de-mentira.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'clave-de-mentira-para-las-pruebas';
process.env.RADAR_ASISTENTE_WEBHOOK = 'https://n8n-de-mentira.test/webhook';
process.env.RADAR_ASISTENTE_SECRETO = 'secreto-de-mentira-para-las-pruebas-0000';
const { manejarPeticion } = await import('./index.js');

const DE_SOBRA_MS = 5_000;
/** Algo más de 1 MB, lo que acepta cualquier otra ruta. */
const GRANDE = 'QUJD'.repeat(400_000);
const PEQUENO = Buffer.from('Canon mensual: 3.750.000 pesos.').toString('base64');

const irDeVerdad = globalThis.fetch;
const servidor = createServer(manejarPeticion);
let radar = '';
/** Las preguntas que n8n tiene entre manos. Contesta cuando la prueba quiere. */
let enN8n: { contestar: () => void; cancelada: () => boolean }[] = [];
/** Lo que tarda en saberse quién pregunta, y las peticiones que ya se han cerrado. */
let identificando: Promise<void> = Promise.resolve();
let cerradas = 0;
servidor.on('request', (_req, res) => { res.once('close', () => { cerradas += 1; }); });
/** Lo enviado en cada prueba, para no empezar la siguiente con sitios ocupados. */
let enviadas: Promise<unknown>[] = [];

function n8n(opciones?: RequestInit): Promise<Response> {
  return new Promise((resolver, rechazar) => {
    const signal = opciones?.signal;
    signal?.addEventListener('abort', () => rechazar(signal.reason));
    enN8n.push({ contestar: () => resolver(Response.json({ output: 'Dice esto.' })), cancelada: () => signal?.aborted ?? false });
  });
}

/** Cada token es una persona; las que empiezan por `pago` tienen el plan completo. */
function identidad(opciones?: RequestInit): Response {
  const quien = (new Headers(opciones?.headers).get('authorization') ?? '').replace('Bearer ', '');
  const plan = quien.startsWith('pago') ? { plan: 'pro', subscription_status: 'active' } : {};
  return Response.json({ id: `33333333-3333-4333-8333-${quien.at(-1)?.repeat(12)}`, email: `${quien}@ejemplo.test`, user_metadata: {}, app_metadata: plan });
}

before(async () => {
  await new Promise<void>((listo) => { servidor.listen(0, '127.0.0.1', listo); });
  radar = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  globalThis.fetch = (async (url: string | URL, opciones?: RequestInit) => {
    if (String(url).startsWith(radar)) return irDeVerdad(url, opciones);
    if (String(url).startsWith('https://n8n-de-mentira.test')) return n8n(opciones);
    if (!String(url).includes('/auth/v1/')) return Response.json([]);
    await identificando;
    return identidad(opciones);
  }) as typeof fetch;
});
afterEach(async () => {
  enN8n.forEach((pregunta) => pregunta.contestar());
  await Promise.allSettled(enviadas);
  enN8n = [];
  enviadas = [];
});
after(() => { globalThis.fetch = irDeVerdad; servidor.closeAllConnections(); servidor.close(); });

function preguntar(quien: string, adjunto?: { nombre: string; base64: string }, signal = AbortSignal.timeout(DE_SOBRA_MS)): Promise<Response> {
  const enviada = fetch(`${radar}/api/asistente`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${quien}` },
    body: JSON.stringify({ pregunta: '¿Qué dice?', adjunto }),
    signal,
  });
  enviadas.push(enviada);
  return enviada;
}
const adjuntar = (quien: string, signal?: AbortSignal) => preguntar(quien, { nombre: 'contrato.txt', base64: GRANDE }, signal);

async function hasta(cuando: () => boolean, que: string): Promise<void> {
  const limite = Date.now() + DE_SOBRA_MS;
  while (!cuando()) {
    if (Date.now() > limite) assert.fail(`no llegó a pasar: ${que}`);
    await esperar(5);
  }
}

test('a quien no puede adjuntar se le dice antes de que suba el archivo', async () => {
  const respuesta = await new Promise<{ codigo?: number; cuerpo: string }>((resolver, rechazar) => {
    const subida = request(`${radar}/api/asistente`, {
      method: 'POST',
      headers: { Authorization: 'Bearer gratis-1', 'Content-Length': 13_000_000 },
      timeout: DE_SOBRA_MS,
    }, async (res) => {
      let cuerpo = '';
      for await (const trozo of res) cuerpo += trozo;
      subida.destroy();
      resolver({ codigo: res.statusCode, cuerpo });
    });
    subida.on('timeout', () => { subida.destroy(new Error('sigue esperando el archivo entero')); });
    subida.on('error', rechazar);
    subida.write('{"pregunta":"¿Qué dice?","adjunto":');
  });

  assert.equal(respuesta.codigo, 403);
  assert.equal(JSON.parse(respuesta.cuerpo).motivo, 'adjunto_requiere_plan');
});

test('se atienden cuatro a la vez; a quien no cabe se le pide que espere, y luego entra', async () => {
  const primeros = ['pago-1', 'pago-2', 'pago-3', 'pago-4'].map((quien) => adjuntar(quien));
  await hasta(() => enN8n.length === 4, 'que entraran los cuatro primeros');

  const quinto = await adjuntar('pago-5');
  assert.equal(quinto.status, 429);
  assert.match((await quinto.json()).error, /varios documentos/);

  enN8n[0].contestar();
  assert.equal((await Promise.any(primeros)).status, 200);
  const otraVez = adjuntar('pago-5');
  await hasta(() => enN8n.length === 5, 'que entrara al quedar un sitio');
  enN8n[4].contestar();
  assert.equal((await otraVez).status, 200);
});

test('preguntar sin adjuntar no espera a que quede sitio', async () => {
  ['pago-1', 'pago-2', 'pago-3', 'pago-4'].forEach((quien) => adjuntar(quien));
  await hasta(() => enN8n.length === 4, 'que entraran los cuatro primeros');

  const pregunta = preguntar('gratis-6');
  await hasta(() => enN8n.length === 5, 'que la pregunta llegara al asistente');
  enN8n[4].contestar();

  assert.equal((await pregunta).status, 200);
});

test('una misma persona, de uno en uno, por pequeño que sea', async () => {
  const primero = preguntar('pago-7', { nombre: 'nota.txt', base64: PEQUENO });
  await hasta(() => enN8n.length === 1, 'que entrara el primero');

  const segundo = await preguntar('pago-7', { nombre: 'nota.txt', base64: PEQUENO });
  assert.equal(segundo.status, 429);
  assert.match((await segundo.json()).error, /todavía estoy/i);

  enN8n[0].contestar();
  assert.equal((await primero).status, 200);
});

test('si quien lo mandó se va, se deja de trabajar en ello y su sitio queda libre', async () => {
  const seVa = new AbortController();
  const abandonada = adjuntar('pago-8', seVa.signal);
  await hasta(() => enN8n.length === 1, 'que entrara');
  seVa.abort();
  await assert.rejects(abandonada);
  await hasta(() => enN8n[0].cancelada(), 'que se cancelara lo que nadie espera');

  const deNuevo = adjuntar('pago-8');
  await hasta(() => enN8n.length === 2, 'que pudiera volver a mandarlo');
  enN8n[1].contestar();

  assert.equal((await deNuevo).status, 200);
});

test('si se va antes de que se sepa quién es, no se queda con un sitio que nadie va a soltar', async () => {
  let yaSeSabe = (): void => {};
  identificando = new Promise((listo) => { yaSeSabe = listo; });
  const antes = cerradas;
  // Con mala conexión, el archivo apenas ha empezado a subir cuando cierra la página.
  const subida = request(`${radar}/api/asistente`, {
    method: 'POST', headers: { Authorization: 'Bearer pago-9', 'Content-Length': 13_000_000 },
  });
  subida.on('error', () => {});
  subida.write('{"pregunta":"¿Qué dice?","adjunto":');
  await esperar(50);
  subida.destroy();
  await hasta(() => cerradas > antes, 'que el servidor viera que se fue');
  yaSeSabe();
  await esperar(50);

  const deNuevo = adjuntar('pago-9');
  await hasta(() => enN8n.length === 1, 'que pudiera volver a mandarlo');
  enN8n[0].contestar();

  assert.equal((await deNuevo).status, 200);
});
