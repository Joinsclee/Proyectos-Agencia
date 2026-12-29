/**
 * El motor guarda sus valoraciones por grupos, y solo las que cambiaron.
 *
 * De una en una eran 738.820 órdenes en setenta días, 96 ms cada una. Y si lo único que
 * cambiaba era contra qué se comparó —el barrio, la zona o la ciudad—, no se guardaba y la
 * ficha seguía explicando la comparación vieja.
 */
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { run } from './run.js';

type Fila = Record<string, unknown> & { id: string };
type Veredicto = Fila & { cascada_nivel: string | null; is_opportunity: boolean };

const apartamento = (i: number): Fila => ({
  id: `22222222-2222-4222-8222-${String(i).padStart(12, '0')}`,
  source: 'fincaraiz', source_id: `fr-${i}`, type: 'apartamento',
  price: 400_000_000 + (i % 50) * 1_000_000, area_m2: 80, price_per_m2: (400_000_000 + (i % 50) * 1_000_000) / 80,
  city: 'medellin', zone: 'Laureles', lat: 6.245, lng: -75.59, stratum: 4,
  bedrooms: 3, garages: 1, neighborhood: null, is_project: null, area_tipo: 'construida',
});

let inventario: Fila[] = [];
let grupos: Veredicto[][] = [];
let sueltas = 0;
let gruposQueFallan = 0;

const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } });
const fetchDeVerdad = globalThis.fetch;
beforeEach(() => {
  inventario = []; grupos = []; sueltas = 0; gruposQueFallan = 0;
  globalThis.fetch = async (entrada, opciones) => {
    const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
    if (url.pathname.endsWith('/rpc/guardar_veredictos')) {
      if (gruposQueFallan-- > 0) return json({ message: 'canceling statement due to statement timeout' }, 500);
      const { p_veredictos } = JSON.parse(String(opciones?.body)) as { p_veredictos: Veredicto[] };
      grupos.push(p_veredictos);
      return json(p_veredictos.length);
    }
    if (opciones?.method === 'PATCH') { sueltas += 1; return new Response(null, { status: 204 }); }
    const desde = (url.searchParams.get('id') ?? '').replace('gt.', '');
    return json(inventario.filter((f) => f.id > desde).slice(0, Number(url.searchParams.get('limit'))));
  };
});
afterEach(() => { globalThis.fetch = fetchDeVerdad; });

test('las valoraciones del portal van en grupos, no de una en una', async () => {
  inventario = Array.from({ length: 450 }, (_, i) => apartamento(i));

  const r = await run({});

  assert.deepEqual(grupos.map((g) => g.length), [200, 200, 50]);
  assert.equal(sueltas, 0);
  assert.deepEqual([r.written, r.pending], [450, 0]);
  assert.deepEqual(Object.keys(grupos[0]![0]!).sort(),
    ['cascada_nivel', 'crece_index', 'crece_tier', 'discount_pct', 'id', 'is_high', 'is_opportunity']);
});

test('una valoración igual no se guarda; una que solo cambia de ámbito, sí', async () => {
  inventario = Array.from({ length: 30 }, (_, i) => apartamento(i));
  await run({});
  inventario = inventario.map((fila) => ({ ...fila, ...grupos.flat().find((v) => v.id === fila.id) }));
  grupos = [];

  await run({});
  assert.equal(grupos.length, 0);

  const cambiada = inventario[7]!;
  inventario[7] = { ...cambiada, cascada_nivel: 'ciudad' };
  await run({});
  assert.deepEqual(grupos.flat().map((v) => [v.id, v.cascada_nivel]), [[cambiada.id, cambiada.cascada_nivel]]);
});

test('un grupo que tropieza tiene segunda vuelta, y si tampoco entra se dice cuántas quedaron', async () => {
  inventario = Array.from({ length: 30 }, (_, i) => apartamento(i));
  gruposQueFallan = 1;
  assert.equal((await run({})).pending, 0);

  gruposQueFallan = 2;
  assert.equal((await run({})).pending, 30);
});
