/**
 * Las ciudades y los barrios que ofrecen los filtros, sacados de la base entera.
 *
 * El 2026-12-28 la web ofrecía 82 de las 139 ciudades con avisos y 111 de los 395 barrios de
 * Bogotá, porque los sacaba de una muestra. Y 44 ciudades que solo tenían remates vencidos.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { BANK_SOURCES, MAX_DISPLAY_PRICE, MAX_OPP_DISCOUNT } from './types.js';
import { arrancarPostgres, type PostgresTemporal } from './pruebas/postgres-temporal.js';

const LISTAS = '20261228000002_ciudades_y_barrios_completos.sql';
const posible = arrancarPostgres(LISTAS);
const base = posible as PostgresTemporal;
after(() => posible?.parar());

const TOPES = `${MAX_DISPLAY_PRICE}, ${MAX_OPP_DISCOUNT}`;
const bancos = `array[${BANK_SOURCES.map((b) => `'${b}'`).join(',')}]`;
const ciudades = () => JSON.parse(base.sql(`select public.ciudades_con_avisos(${bancos}, ${TOPES});`, 'service_role'));
const barrios = (...nombres: string[]) => JSON.parse(base.sql(
  `select public.barrios_de_portales(array[${nombres.map((n) => `'${n}'`).join(',')}], ${TOPES});`, 'service_role',
));

let siguiente = 0;
const aviso = (city: string, extra: Record<string, unknown> = {}) => {
  siguiente += 1;
  const fila = {
    country_code: 'CO', city, source: 'fincaraiz', source_id: `f-${siguiente}`, source_url: `https://ejemplo.test/${siguiente}`,
    price: 200_000_000, is_active: true, features: {}, ...extra,
  };
  base.sql(`insert into public.inmuebles (${Object.keys(fila).join(',')})
    select ${Object.keys(fila).join(',')} from jsonb_populate_record(null::public.inmuebles, '${JSON.stringify(fila)}'::jsonb);`);
};

describe('ciudades y barrios', { skip: posible ? false : 'sin Postgres en este equipo' }, () => {
  before(() => { base.aplicar(LISTAS); base.aplicar(LISTAS); });

  test('sin avisos no hay ciudades, y no falla', () => {
    assert.deepEqual(ciudades(), { portal: [], bancos: [], remates: [] });
    assert.deepEqual(barrios('cali'), []);
  });

  test('salen todas las ciudades con algo que enseñar, y ninguna más', () => {
    for (const ciudad of ['cali', 'cali', 'armenia', 'yopal']) aviso(ciudad);
    aviso('retirada', { is_active: false });
    aviso('solo preventa', { features: { is_project: 'true' } });
    aviso('carisima', { price: MAX_DISPLAY_PRICE + 1 });
    aviso('rebaja imposible', { discount_pct: MAX_OPP_DISCOUNT + 1 });
    aviso('neiva', { source: 'aval' });
    aviso('otra fuente', { source: 'desconocida' });

    assert.deepEqual(ciudades(), { portal: ['armenia', 'cali', 'yopal'], bancos: ['neiva'], remates: [] });
  });

  test('de los remates, solo las ciudades con una audiencia de hoy en adelante', () => {
    const remate = (city: string, dias: number, activo = true) => base.sql(`
      insert into public.remates (country_code, city, source, source_id, source_url, auction_date, is_active)
      values ('CO', '${city}', 'rematandobienes', 'r-${city}', 'https://ejemplo.test/r', (now() at time zone 'America/Bogota')::date + ${dias}, ${activo});`);
    remate('abrego', -1);
    remate('buga', 0);
    remate('tunja', 5);
    remate('mocoa', 5, false);

    assert.deepEqual(ciudades().remates, ['buga', 'tunja']);
  });

  test('los barrios vienen contados y juntan las formas de escribir la ciudad', () => {
    for (const city of ['bogota', 'bogota', 'bogota d.c.']) aviso(city, { zone: 'Chapinero' });
    aviso('bogota', { zone: 'Usaquén' });
    aviso('bogota', { zone: 'De banco', source: 'aval' });
    aviso('cali', { zone: 'Granada' });

    assert.deepEqual(barrios('bogota', 'bogota d.c.'), [['Chapinero', 3], ['Usaquén', 1]]);
  });

  test('un visitante no puede usarlas directamente', () => {
    for (const papel of ['anon', 'authenticated']) {
      assert.throws(() => base.sql(`select public.ciudades_con_avisos(${bancos}, ${TOPES});`, papel), /permission denied/);
      assert.throws(() => base.sql(`select public.barrios_de_portales(array['cali'], ${TOPES});`, papel), /permission denied/);
    }
  });
});
