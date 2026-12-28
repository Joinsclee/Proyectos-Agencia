/**
 * Buscar no obliga a la base a releer la ciudad entera.
 *
 * Es lo que colgaba el Radar. Medido en producción el 2026-12-27: para enseñar 24 fichas
 * de Medellín, la base iba a buscar 9.135 trozos de disco repartidos por toda la tabla y
 * tardaba 10,8 s; «Precio mayor», 12 s; y abrir la primera ficha de una ciudad la releía
 * entera una vez por cada mil comparables. El navegador se rinde a los 25.
 *
 * Aquí la web pide lo que pide siempre y un Postgres de verdad dice cuánto lee para
 * contestarle. El catálogo es inventado, pero desigual como el real: una ciudad enorme,
 * otra donde casi todo es caro, un pueblo y tipos de inmueble de los que hay muy pocos.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { arrancarPostgres, type PostgresTemporal } from '../lib/pruebas/postgres-temporal.js';
import { comoSql } from '../lib/pruebas/postgrest-a-sql.js';
import type { ListQuery } from './queries.js';

// Antes de cargar nada: aunque haya un `.env` de verdad al lado, estas mandan.
process.env.SUPABASE_URL = 'https://base-de-mentira.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'clave-de-mentira-para-las-pruebas';

const MIGRACION = '20261227000003_busqueda_por_ciudad.sql';

/** Bloques de 8 kB. El catálogo inventado ocupa unos 4.500; el de verdad, 22.000. */
const TOPE_POR_BUSQUEDA = 700;
/** Mil comparables están en mil sitios distintos: eso hay que leerlo, y poco más. */
const TOPE_POR_MIL_COMPARABLES = 1_200;

/** Los ajustes de la base de producción de los que depende qué camino elige. */
const COMO_EN_PRODUCCION = `
  set random_page_cost = 1.1; set effective_cache_size = '384MB'; set work_mem = '2184kB'; set jit = off;`;

const CATALOGO = `
  create function pg_temp.azar(que text, i int) returns float8 language sql immutable
    as $$ select ('x' || left(md5(que || i), 8))::bit(32)::bigint / 4294967296.0 $$;

  insert into public.inmuebles (country_code, source, source_id, source_url, city, type, zone, price, area_m2,
                                discount_pct, is_opportunity, is_high, crece_tier, scraped_at, features)
  select 'CO', 'fincaraiz', md5('venta' || i), 'https://example.com/' || i, ciudad, tipo, 'barrio ' || i % 40,
         least(3000000000, round((100 + 900 * power(pg_temp.azar('precio', i), 2)) * caro) * 1000000), 40 + i % 300,
         rebaja, coalesce(rebaja between 15 and 70, false), coalesce(rebaja between 67 and 70, false),
         case when rebaja > 15 then 'oportunidad' when rebaja > 0 then 'interesante' when rebaja > -10 then 'mercado' else 'sobreprecio' end,
         now() - (i % 5) * interval '1 day',
         jsonb_build_object('is_project', pg_temp.azar('preventa', i) < 0.01, 'bedrooms', 1 + i % 5, 'stratum', 1 + i % 6,
                            'description', repeat(md5(i::text), 25))
    from generate_series(1, 30000) i
   cross join lateral (select pg_temp.azar('ciudad', i) c, pg_temp.azar('tipo', i) t, pg_temp.azar('rebaja', i) r) z
   cross join lateral (select
           case when c < 0.15 then 'medellin' when c < 0.19 then 'envigado' when c < 0.191 then 'la dorada'
                else 'ciudad ' || i % 60 end ciudad,
           case when t < 0.005 then 'building' when t < 0.025 then 'farm' when t < 0.4 then 'house' else 'apartment' end tipo,
           case when c >= 0.15 and c < 0.19 or t < 0.025 then 5 else 1 end caro,
           case when r > 0.4 then round((r * 175 - 100)::numeric, 1) end rebaja) d;

  insert into public.rental_listings (country_code, source, source_id, source_url, city, type, monthly_rent, area_m2, features)
  select 'CO', 'fincaraiz', md5('arriendo' || i), 'https://example.com/' || i,
         case when pg_temp.azar('ciudad', i) < 0.2 then 'medellin' else 'ciudad ' || i % 60 end,
         'apartment', 1000000 + i, 40 + i % 100, jsonb_build_object('description', repeat(md5(i::text), 25))
    from generate_series(1, 20000) i;`;

const FILTROS: ListQuery[] = [
  {}, { city: 'medellin' }, { city: 'envigado' }, { city: 'la dorada' }, { type: 'farm' }, { type: 'building' },
  { city: 'medellin', type: 'building' }, { city: 'medellin', zone: 'barrio 7' }, { city: 'medellin', areaMin: 330 },
  { city: 'medellin', priceMin: 200_000_000, priceMax: 300_000_000 }, { city: 'envigado', opp: '1' }, { opp: 'high' },
  { tier: 'mercado' }, { city: 'envigado', tier: 'mercado' },
  // Escrita como en otra fuente: la web pide a la vez todas las formas de la ciudad.
  { city: 'Medellín' }, { city: 'Medellín', type: 'building' },
  // «Solo las que ya abrí»: las veinte del mes.
  { soloDesbloqueadas: Array.from({ length: 20 }, (_, n) => `11111111-1111-4111-8111-1111111111${n + 10}`) },
];
const ORDENES = ['precio_asc', 'precio_desc', 'precio_m2_asc', 'discount_desc', 'recent'];
const BUSQUEDAS: ListQuery[] = [
  ...FILTROS.flatMap((filtro) => ORDENES.map((order) => ({ ...filtro, order }))),
  // Habitaciones y estrato viven en el JSON: solo los lleva dentro el índice por precio, que
  // es el orden con el que se entra.
  ...['precio_asc', 'precio_desc'].map((order) => ({ city: 'envigado', bedroomsMin: 5, stratumMin: 6, order })),
];

const posible = arrancarPostgres(MIGRACION);
const base = posible as PostgresTemporal;
after(() => posible?.parar());

/** Lo que la web pide a la base mientras hace `algo`, contestándole con `filas`. */
async function loQuePide(algo: () => Promise<unknown>, filas: (peticion: URL) => unknown[]): Promise<URL[]> {
  const peticiones: URL[] = [];
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const peticion = new URL(String(url));
    peticiones.push(peticion);
    const soloContar = init?.method === 'HEAD';
    return new Response(soloContar ? null : JSON.stringify(filas(peticion)), {
      headers: { 'content-type': 'application/json', 'content-range': '*/1000' },
    });
  }) as typeof fetch;
  await algo();
  return peticiones;
}

/** Cuántos bloques lee la base para contestar a cada una. */
function bloques(peticiones: URL[]): number[] {
  const separador = '=== plan ===';
  return base.sql(COMO_EN_PRODUCCION + peticiones
    .map((peticion) => `\\echo ${separador}\nexplain (analyze, buffers, timing off, format json) ${comoSql(peticion)};`).join('\n'))
    .split(separador).slice(1)
    .map((plan) => {
      const { Plan } = JSON.parse(plan)[0];
      return Plan['Shared Hit Blocks'] + Plan['Shared Read Blocks'];
    });
}

/** Las peticiones que pasan del tope, dichas de forma que se entienda cuál es. */
function pesadas(peticiones: URL[], tope: number): string[] {
  const leidos = bloques(peticiones);
  return peticiones.flatMap((peticion, i) => (leidos[i]! > tope
    ? [`${leidos[i]} bloques: ${decodeURIComponent(peticion.search)}`] : []));
}

const paginaLlena = (peticion: URL): unknown[] => Array.from(
  { length: Number(peticion.searchParams.get('limit')) || 1 },
  (_, i) => ({ id: `ficha-${i}`, price: 1, city: 'medellin', type: 'house' }),
);
const lasDeVerdad = (peticion: URL): unknown[] => JSON.parse(
  base.sql(`select coalesce(json_agg(t), '[]') from (${comoSql(peticion)}) t;`),
);

describe('lo que lee la base para contestar a la web', { skip: posible ? false : 'sin Postgres en este equipo' }, () => {
  let pedido: URL[] = [];

  before(async () => {
    base.sql(CATALOGO);
    base.aplicar(MIGRACION);
    base.sql('vacuum analyze public.inmuebles; vacuum analyze public.rental_listings;');
    const { queryPortal } = await import('./queries.js');
    pedido = await loQuePide(async () => { for (const busqueda of BUSQUEDAS) await queryPortal(busqueda); }, paginaLlena);
  });

  test('un listado de Portales, con cualquier filtro y en cualquier orden', () => {
    const listados = pedido.filter((p) => p.searchParams.get('select') === '*');

    assert.equal(listados.length, BUSQUEDAS.length);
    assert.ok(listados.some((p) => p.searchParams.get('city') === 'in.(Medellín,medellin)'), 'nadie ha pedido una ciudad con dos formas');
    assert.deepEqual(pesadas(listados, TOPE_POR_BUSQUEDA), []);
  });

  test('contar cuántas fichas hay con cada filtro', () => {
    const recuentos = pedido.filter((p) => p.searchParams.get('select') === 'id'
      && p.searchParams.get('source') === 'eq.fincaraiz' && !p.searchParams.has('limit'));

    assert.ok(recuentos.length >= FILTROS.length, `solo se han pedido ${recuentos.length} recuentos`);
    assert.deepEqual(pesadas(recuentos, TOPE_POR_BUSQUEDA), []);
  });

  test('los comparables de una ciudad se leen una sola vez, de mil en mil', async () => {
    const { loadCityPool } = await import('../engine/zone-comps.js');
    let fichas = 0;
    const paginas = await loQuePide(async () => { fichas = (await loadCityPool('medellin')).length; }, lasDeVerdad);

    assert.equal(String(fichas), base.sql(`select count(*) from public.inmuebles
      where city = 'medellin' and (features ->> 'is_project')::boolean is not true;`));
    assert.ok(paginas.length >= 4, `la ciudad cabía en ${paginas.length} páginas`);
    assert.deepEqual(pesadas(paginas, TOPE_POR_MIL_COMPARABLES), []);
  });

  test('y los de arriendo, igual', async () => {
    const { loadRentalCityPool } = await import('../engine/rental-comparables.js');
    const paginas = await loQuePide(() => loadRentalCityPool('medellin'), lasDeVerdad);

    assert.ok(paginas.length >= 4, `la ciudad cabía en ${paginas.length} páginas`);
    assert.deepEqual(pesadas(paginas, TOPE_POR_MIL_COMPARABLES), []);
  });
});
