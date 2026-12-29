/**
 * El aviso de remates: a quién le escribe, de qué, y que no se repite.
 *
 * La base es un servidor local y el correo se intercepta: aquí no se envía nada.
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, beforeEach, test } from 'node:test';
import { textoDe } from './demo/pagina-de-prueba.js';

const uuid = (n: number): string => `${n}0000000-0000-4000-8000-000000000000`;
const ANTES = '2026-12-21T10:00:00.000Z';
const AHORA = new Date('2026-12-28T10:05:00.000Z');
const remate = (id: string, cambios: object = {}) => ({
  id, city: 'libano', department: 'tolima', property_type: 'farm', minimum_bid: 560_000_000, appraisal_value: 800_000_000,
  auction_date: '2027-02-01', auction_time: '9:00 a. m.', auction_mode: 'Virtual', cuota_parte: null,
  first_seen_at: '2026-12-27T08:00:00.000Z', ...cambios,
});
type Persona = { id: string; email: string; user_metadata: { radar_aviso_remates?: Record<string, unknown>; otra?: string } };
const persona = (n: number, aviso?: Record<string, unknown>): Persona => ({
  id: uuid(n), email: `p${n}@ejemplo.test`, user_metadata: { otra: 'cosa', ...(aviso ? { radar_aviso_remates: aviso } : {}) },
});

let remates: Array<ReturnType<typeof remate>>;
let personas: Persona[];
let correos: Array<{ to: string[]; subject: string; html: string; text: string; clave: string | null }>;
let pedido: URLSearchParams;
let alMandar: () => void | Response;
let alAnotar: () => boolean;

const base = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://base.local');
  let cuerpo = '';
  for await (const trozo of req) cuerpo += trozo;
  let respuesta: unknown = [];
  if (url.pathname === '/rest/v1/remates') { pedido = url.searchParams; respuesta = remates; }
  if (url.pathname === '/auth/v1/admin/users') respuesta = { users: personas };
  const una = personas.find(({ id }) => url.pathname === `/auth/v1/admin/users/${id}`);
  if (una && req.method === 'PUT' && !alAnotar()) { res.writeHead(500, { 'Content-Type': 'application/json' }); res.end('{"msg":"sin base"}'); return; }
  if (una && req.method === 'PUT') Object.assign(una.user_metadata, JSON.parse(cuerpo).user_metadata);
  if (una) respuesta = una;
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(respuesta));
});
await new Promise<void>((listo) => { base.listen(0, '127.0.0.1', listo); });

const fetchReal = globalThis.fetch;
globalThis.fetch = async (entrada, opciones) => {
  if (!String(entrada).startsWith('https://api.resend.com/')) return fetchReal(entrada, opciones);
  const respuesta = alMandar();
  if (respuesta) return respuesta;
  correos.push({ ...JSON.parse(String(opciones?.body)), clave: new Headers(opciones?.headers).get('idempotency-key') });
  return Response.json({ id: `correo-${correos.length}` });
};

process.env.SUPABASE_URL = `http://127.0.0.1:${(base.address() as AddressInfo).port}`;
process.env.SUPABASE_SERVICE_ROLE_KEY = 'x'.repeat(40);
process.env.RESEND_API_KEY = 're_de_mentira';
process.env.ALERTS_FROM_EMAIL = 'radar@ejemplo.test';
const { conAvisoDeRemates, correoDeRemates, enviarAvisosDeRemates, quiereRemates } = await import('./aviso-remates.js');

after(() => { globalThis.fetch = fetchReal; base.closeAllConnections(); base.close(); });
beforeEach(() => {
  correos = [];
  alMandar = () => {};
  alAnotar = () => true;
  remates = [remate('nuevo'), remate('de-antes', { first_seen_at: '2026-12-20T08:00:00.000Z' })];
  personas = [persona(1, { active: true, hasta: ANTES }), persona(2, { active: false, hasta: ANTES }), persona(3)];
});

test('le escribe solo a quien lo pidió, y solo de lo que entró desde entonces', async () => {
  const resultado = await enviarAvisosDeRemates(AHORA);

  assert.deepEqual([resultado.ok, resultado.sent, correos.map(({ to }) => to)], [true, 1, [['p1@ejemplo.test']]]);
  assert.match(correos[0]!.html, /kind=remate&amp;id=nuevo"/);
  assert.doesNotMatch(correos[0]!.html, /de-antes/);
  assert.equal(pedido.get('auction_date'), 'gte.2026-12-28', 'un remate con la audiencia pasada ya no sirve');
  assert.match(correos[0]!.clave!, /^radar-remates\/[0-9a-f]{40}$/);
});

test('no repite lo ya avisado, y lo que entra después sale en el siguiente', async () => {
  await enviarAvisosDeRemates(AHORA);
  await enviarAvisosDeRemates(new Date('2027-01-04T10:05:00.000Z'));
  remates.push(remate('de-esta-semana', { first_seen_at: '2027-01-05T08:00:00.000Z' }));
  await enviarAvisosDeRemates(new Date('2027-01-11T10:05:00.000Z'));

  assert.equal(correos.length, 2);
  assert.match(correos[1]!.html, /de-esta-semana/);
  assert.doesNotMatch(correos[1]!.html, /id=nuevo"/);
  assert.equal(personas[0]!.user_metadata.otra, 'cosa', 'lo demás de la cuenta queda como estaba');
});

test('si el trabajo se repite al día siguiente, a quien ya le llegó no le llega otro', async () => {
  await enviarAvisosDeRemates(AHORA);
  remates.push(remate('de-hoy', { first_seen_at: '2026-12-29T08:00:00.000Z' }));
  await enviarAvisosDeRemates(new Date('2026-12-29T10:05:00.000Z'));
  assert.equal(correos.length, 1);
});

test('quien lo apaga mientras sale el correo se queda con él apagado', async () => {
  alMandar = () => { personas[0]!.user_metadata.radar_aviso_remates = { active: false, hasta: ANTES }; };
  await enviarAvisosDeRemates(AHORA);
  assert.equal(quiereRemates(personas[0]!.user_metadata), false);
});

test('si un correo no sale se dice, los demás salen y ese se intenta otra vez', async () => {
  personas = [persona(1, { active: true, hasta: ANTES }), persona(2, { active: true, hasta: ANTES })];
  let fallos = 1;
  alMandar = () => { if (fallos-- > 0) throw new Error('sin red'); };
  const resultado = await enviarAvisosDeRemates(AHORA);
  assert.deepEqual([resultado.ok, resultado.sent, resultado.errors.length], [false, 1, 1]);
  await enviarAvisosDeRemates(new Date('2026-12-29T10:05:00.000Z'));
  assert.deepEqual(correos.map(({ to }) => to[0]), ['p2@ejemplo.test', 'p1@ejemplo.test']);
});

test('si la base falla justo después de mandarlo, se vuelve a anotar y no le llega dos veces', async () => {
  let fallos = 1;
  alAnotar = () => fallos-- <= 0;
  const resultado = await enviarAvisosDeRemates(AHORA);
  assert.deepEqual([resultado.ok, resultado.sent, resultado.errors], [true, 1, []]);
  await enviarAvisosDeRemates(new Date('2027-01-04T10:05:00.000Z'));
  assert.equal(correos.length, 1);
});

test('si el proveedor dice que esa clave ya salió, cuenta como enviado; otro fallo, no', async () => {
  // Resend contesta así cuando la clave se repite con otro texto: «Faltan 34 días» donde decía 35.
  alMandar = () => Response.json({ statusCode: 409, name: 'invalid_idempotent_request', message: 'ya se usó' }, { status: 409 });
  assert.deepEqual((({ ok, sent }) => [ok, sent])(await enviarAvisosDeRemates(AHORA)), [true, 1]);
  assert.equal(personas[0]!.user_metadata.radar_aviso_remates!.enviado, AHORA.toISOString());

  personas = [persona(1, { active: true, hasta: ANTES })];
  alMandar = () => Response.json({ statusCode: 409, name: 'concurrent_idempotent_requests', message: 'en curso' }, { status: 409 });
  assert.deepEqual((({ ok, sent }) => [ok, sent])(await enviarAvisosDeRemates(AHORA)), [false, 0]);
});

test('al encenderlo se empieza de cero, y marcarlo dos veces no mueve la fecha', () => {
  const una = conAvisoDeRemates({ otra: 'cosa' }, true, AHORA);
  assert.deepEqual(una, { otra: 'cosa', radar_aviso_remates: { active: true, hasta: AHORA.toISOString() } });
  assert.equal(conAvisoDeRemates(una, true, new Date()), una);
  assert.equal(quiereRemates(conAvisoDeRemates(una, false)), false);
  assert.equal(quiereRemates({ radar_aviso_remates: 'cualquier cosa' }), false);
});

test('el correo dice cuánto falta, desde cuánto se ofrece y si solo se remata una parte', () => {
  const { asunto, html, texto } = correoDeRemates([remate('r-1', { cuota_parte: 50 }), remate('r-2', { minimum_bid: null, auction_time: null })], '2026-12-28');
  assert.equal(asunto, 'Radar CRECE: 2 remates nuevos');
  for (const leido of [textoDe(html), texto]) {
    for (const dice of ['Faltan 35 días', 'Finca en Líbano, Tolima', 'Audiencia el 1 de febrero de 2027 a las 9:00 a. m., virtual', '$560 millones',
      'postura mínima, 70% del avalúo', 'Se remata solo el 50% del bien.', 'Postura por confirmar', 'Dejar de recibir']) assert.ok(leido.includes(dice), `falta «${dice}» en: ${leido}`);
    assert.doesNotMatch(leido, /null|undefined|NaN/);
  }
  assert.match(correoDeRemates([remate('r-1', { auction_date: '2026-12-28' })], '2026-12-28').texto, /La audiencia es hoy/);
  assert.match(correoDeRemates(Array.from({ length: 9 }, (_, i) => remate(`r-${i}`)), '2026-12-28').html, /Ver los 9 en Radar/);
});
