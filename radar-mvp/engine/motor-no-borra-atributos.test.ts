/**
 * El motor no puede dejar una ficha de banco sin fotos ni descripción.
 *
 * Para guardar el detalle de mercado de un banco hay que reescribir `features`
 * entero, así que antes se lee lo que ya tenía. Si esa lectura fallaba, el motor
 * seguía adelante con un objeto vacío: la ficha se quedaba sin fotos, sin
 * descripción y sin enlace, y la corrida la contaba como bien escrita.
 *
 * La base es un servidor local que contesta como PostgREST.
 */
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, beforeEach, test } from 'node:test';

const FICHA_DE_BANCO = '11111111-1111-4111-8111-111111111111';
const ATRIBUTOS = { images: ['foto-1.jpg', 'foto-2.jpg'], description: 'Apartamento en remate' };

/** Diez apartamentos parecidos en el mismo barrio: suficiente para dar un veredicto. */
const mercado = Array.from({ length: 10 }, (_, i) => ({
  id: `22222222-2222-4222-8222-2222222222${String(i).padStart(2, '0')}`,
  source: 'fincaraiz', source_id: `fr-${i}`, type: 'apartamento',
  price: 400_000_000 + i * 1_000_000, area_m2: 80, price_per_m2: (400_000_000 + i * 1_000_000) / 80,
  city: 'medellin', zone: 'Laureles', lat: 6.245, lng: -75.59, stratum: 4,
  bedrooms: 3, garages: 1, neighborhood: null, is_project: null, area_tipo: 'construida',
}));
const inventario = [
  { ...mercado[0], id: FICHA_DE_BANCO, source: 'aval', source_id: 'aval-1', price: 280_000_000, price_per_m2: 3_500_000 },
  ...mercado,
];

/** Cuántas veces seguidas falla la lectura de sus atributos antes de contestar bien. */
let lecturasQueFallan = 0;
/** La ficha del banco tal como está en la base, y la que deja una carga que entra justo después de leerla. */
interface Ficha { features: Record<string, unknown>; last_seen_at: string }
const DE_AYER: Ficha = { features: ATRIBUTOS, last_seen_at: '2026-12-26T10:00:00.123456+00:00' };
let ficha = DE_AYER;
let entraMientras: Ficha | null = null;
/** Lo que el motor guardó en ella. */
let escrituras: Array<Record<string, unknown>> = [];

async function cuerpoDe(req: IncomingMessage): Promise<string> {
  let crudo = '';
  for await (const trozo of req) crudo += trozo;
  return crudo;
}

const base = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://base.local');
  const responder = (estado: number, cuerpo?: unknown) => {
    res.writeHead(estado, { 'Content-Type': 'application/json' });
    res.end(cuerpo === undefined ? undefined : JSON.stringify(cuerpo));
  };
  if (req.method === 'PATCH') {
    const cuerpo = JSON.parse(await cuerpoDe(req));
    if (url.searchParams.get('id') !== `eq.${FICHA_DE_BANCO}`) { responder(204); return; }
    const vista = url.searchParams.get('last_seen_at');
    if (vista && vista !== `eq.${ficha.last_seen_at}`) { responder(200, []); return; }
    escrituras.push(cuerpo);
    responder(200, [{ id: FICHA_DE_BANCO }]);
    return;
  }
  if (url.searchParams.get('select')?.startsWith('features')) {
    if (lecturasQueFallan-- > 0) responder(500, { code: '57014', message: 'canceling statement due to statement timeout' });
    else responder(200, ficha);
    if (entraMientras) { ficha = entraMientras; entraMientras = null; }
    return;
  }
  responder(200, inventario);
});
await new Promise<void>((listo) => { base.listen(0, '127.0.0.1', listo); });

process.env.SUPABASE_URL = `http://127.0.0.1:${(base.address() as AddressInfo).port}`;
process.env.SUPABASE_SERVICE_ROLE_KEY = 'x'.repeat(40);
const { run } = await import('./run.js');

beforeEach(() => { escrituras = []; ficha = DE_AYER; entraMientras = null; });
after(() => {
  base.closeAllConnections();
  base.close();
});

test('si no se pueden leer los atributos de la ficha, el motor no la toca y dice que le quedó una', async () => {
  lecturasQueFallan = Infinity;

  const { pending } = await run({});

  assert.deepEqual(escrituras, []);
  assert.equal(pending, 1);
});

test('si la base solo tropieza una vez, la ficha se guarda en la segunda vuelta', async () => {
  lecturasQueFallan = 1;

  const { pending } = await run({});

  assert.equal(escrituras.length, 1);
  assert.equal(pending, 0);
});

test('si se pueden leer, la ficha conserva sus fotos y gana el detalle de mercado', async () => {
  lecturasQueFallan = 0;

  await run({});

  assert.equal(escrituras.length, 1);
  const guardado = escrituras[0].features as Record<string, unknown>;
  assert.deepEqual(guardado.images, ATRIBUTOS.images);
  assert.equal(guardado.description, ATRIBUTOS.description);
  assert.equal((guardado.market as { n_comparables: number }).n_comparables, 10);
});

test('si una carga renueva la ficha mientras el motor la valora, no se pierden las fotos nuevas', async () => {
  lecturasQueFallan = 0;
  entraMientras = { features: { images: ['foto-nueva.jpg'], description: 'Rebajado' }, last_seen_at: '2026-12-27T10:00:00.654321+00:00' };

  const { pending } = await run({});

  const guardado = escrituras.at(-1)!.features as Record<string, unknown>;
  assert.deepEqual(guardado.images, ['foto-nueva.jpg']);
  assert.equal(escrituras.length, 1);
  assert.equal(pending, 0);
});
