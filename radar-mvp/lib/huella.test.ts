/**
 * De una semana a otra, nueve de cada diez avisos del portal llegan idénticos. Reescribirlos
 * enteros, con sus índices, se llevaba dos tercios del tiempo de la carga.
 *
 * Lo que no puede pasar es que por ahorrar se quede viejo un aviso que sí cambió.
 */
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { upsertInmuebles, upsertRentalListings } from './supabase.js';

type Fila = Record<string, unknown> & { source_id: string };
interface Escritura { metodo: string; url: URL; cuerpo: unknown }

let tabla: Map<string, Fila>;
let escrituras: Escritura[];
let fallo: { metodo: string; mensaje: string } | null;

const json = (cuerpo: unknown, status = 200, cabeceras = {}) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json', ...cabeceras } });
const pedidos = (url: URL): string[] => (url.searchParams.get('source_id') ?? '').replace(/^in\.\(|\)$/g, '').split(',').map((v) => v.replaceAll('"', ''));

const fetchDeVerdad = globalThis.fetch;
beforeEach(() => {
  tabla = new Map(); escrituras = []; fallo = null;
  globalThis.fetch = async (entrada, opciones) => {
    const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
    const metodo = opciones?.method ?? 'GET';
    if (fallo?.metodo === metodo) return json({ message: fallo.mensaje }, 400);
    if (metodo === 'GET') return json(pedidos(url).flatMap((id) => tabla.get(id) ?? []).map(({ source_id, huella }) => ({ source_id, huella: huella ?? null })));
    const cuerpo = JSON.parse(String(opciones?.body));
    escrituras.push({ metodo, url, cuerpo });
    if (metodo === 'POST') {
      for (const f of cuerpo as Fila[]) tabla.set(f.source_id, { ...tabla.get(f.source_id), ...f });
      return json((cuerpo as Fila[]).map((f) => ({ id: f.source_id, source: f.source, source_id: f.source_id })), 201);
    }
    const tocadas = pedidos(url).filter((id) => tabla.has(id));
    for (const id of tocadas) tabla.set(id, { ...tabla.get(id)!, ...cuerpo });
    return new Response(null, { status: 204, headers: { 'content-range': `0-${tocadas.length}/${tocadas.length}` } });
  };
});
afterEach(() => { globalThis.fetch = fetchDeVerdad; });

const venta = (n: number, cambios: Record<string, unknown> = {}, features: Record<string, unknown> = {}) => ({
  country_code: 'CO', city: 'tunja', zone: 'Centro', address: 'Calle 1', type: 'casa', price: 250_000_000, currency: 'COP',
  area_m2: 80, source: 'fincaraiz', source_id: String(n), source_url: `https://www.fincaraiz.com.co/casa/${n}`,
  image_url: null, features: { bedrooms: 3, price_usd: 62_000, description: 'Casa de tres alcobas', ...features }, ...cambios,
});
const arriendo = (n: number, cambios: Record<string, unknown> = {}) => {
  const { price: _, ...resto } = venta(n);
  return { ...resto, monthly_rent: 1_500_000, ...cambios };
};
const idsGuardados = () => escrituras.filter((e) => e.metodo === 'POST').flatMap((e) => (e.cuerpo as Fila[]).map((f) => f.source_id));

test('lo que llega igual no se reescribe: solo se apunta que sigue publicado', async () => {
  await upsertInmuebles([venta(1), venta(2)]);
  const antes = tabla.get('1')!.last_seen_at;
  escrituras = [];
  await new Promise((listo) => { setTimeout(listo, 3); });

  const r = await upsertInmuebles([venta(1), venta(2)]);

  assert.deepEqual([r.inserted, r.errors], [2, []]);
  assert.equal(escrituras.length, 1);
  assert.equal(escrituras[0]!.metodo, 'PATCH');
  assert.deepEqual(Object.keys(escrituras[0]!.cuerpo as object).sort(), ['is_active', 'last_seen_at', 'times_missed']);
  assert.notEqual(tabla.get('1')!.last_seen_at, antes);
});

test('lo nuevo y lo que cambió se guarda entero', async () => {
  await upsertInmuebles([venta(1), venta(2), venta(3), venta(4)]);
  escrituras = [];

  const r = await upsertInmuebles([
    venta(1), venta(2, { price: 240_000_000 }), venta(3, {}, { description: 'Remodelada' }), venta(4, { city: 'paipa' }), venta(5),
  ]);

  assert.deepEqual(idsGuardados(), ['2', '3', '4', '5']);
  assert.equal(r.inserted, 5);
  assert.equal(tabla.get('2')!.price, 240_000_000);
});

test('que se mueva el dólar no es un cambio del aviso', async () => {
  await upsertInmuebles([venta(1)]);
  escrituras = [];

  await upsertInmuebles([venta(1, {}, { price_usd: 61_300 })]);

  assert.deepEqual(idsGuardados(), []);
});

test('un aviso retirado que vuelve igual vuelve a estar activo', async () => {
  await upsertInmuebles([venta(1)]);
  tabla.set('1', { ...tabla.get('1')!, is_active: false, times_missed: 2 });

  await upsertInmuebles([venta(1)]);

  assert.deepEqual([tabla.get('1')!.is_active, tabla.get('1')!.times_missed], [true, 0]);
});

test('sin poder leer las huellas se guarda todo entero', async () => {
  await upsertInmuebles([venta(1), venta(2)]);
  escrituras = [];
  fallo = { metodo: 'GET', mensaje: 'canceling statement due to statement timeout' };

  assert.equal((await upsertInmuebles([venta(1), venta(2)])).inserted, 2);

  assert.deepEqual(idsGuardados(), ['1', '2']);
});

test('si no se pudo apuntar que siguen publicados, el grupo cuenta como no guardado', async () => {
  await upsertInmuebles([venta(1)]);
  fallo = { metodo: 'PATCH', mensaje: 'canceling statement due to statement timeout' };

  const r = await upsertInmuebles([venta(1)]);

  assert.deepEqual(r.errors.map((e) => e.index), [-1]);
});

test('los bancos se guardan siempre enteros', async () => {
  // El motor y la ubicación escriben dentro de sus `features`.
  const ficha = venta(1, { source: 'bbva' });
  await upsertInmuebles([ficha]);
  escrituras = [];

  await upsertInmuebles([ficha]);

  assert.deepEqual(idsGuardados(), ['1']);
  assert.equal('huella' in tabla.get('1')!, false);
});

test('los arriendos igual: entero lo que cambia y una marca para el resto', async () => {
  await upsertRentalListings([arriendo(1), arriendo(2)]);
  escrituras = [];

  const r = await upsertRentalListings([arriendo(1), arriendo(2, { monthly_rent: 1_600_000 })]);

  assert.deepEqual([r.inserted, idsGuardados()], [2, ['2']]);
  const marca = escrituras.find((e) => e.metodo === 'PATCH')!;
  assert.deepEqual(Object.keys(marca.cuerpo as object).sort(), ['deactivated_at', 'is_active', 'last_seen_at', 'times_missed']);
});
