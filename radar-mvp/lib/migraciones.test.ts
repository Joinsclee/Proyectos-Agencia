/**
 * Las migraciones que cierran la base y la limpian, probadas en un Postgres de verdad.
 *
 * Son las dos en las que un error no se ve hasta que es tarde: un permiso de más deja
 * entrar a cualquiera, y un borrado de más vacía el catálogo.
 */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { arrancarPostgres, type PostgresTemporal } from './pruebas/postgres-temporal.js';

const PERMISOS = '20261227000001_cerrar_permisos_publicos.sql';
const LIMPIEZA = '20261227000002_limpieza_por_fuente.sql';

const posible = arrancarPostgres(PERMISOS);
const base = posible as PostgresTemporal;
after(() => posible?.parar());

/** Tablas y vistas en las que un visitante o un registrado puede hacer algo por su cuenta. */
const ALCANCE_PUBLICO = `
  select coalesce(string_agg(distinct c.relname, ',' order by c.relname), '')
    from pg_class c
   cross join (values ('anon'), ('authenticated')) quien(papel)
   cross join (values ('select'), ('insert'), ('update'), ('delete'), ('truncate')) que(permiso)
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm', 'p')
     and has_table_privilege(quien.papel, c.oid, que.permiso);`;

const FUNCIONES_PUBLICAS = `
  select coalesce(string_agg(distinct p.proname, ',' order by p.proname), '')
    from pg_proc p cross join (values ('anon'), ('authenticated')) quien(papel)
   where p.pronamespace = 'public'::regnamespace and p.prorettype <> 'trigger'::regtype
     and has_function_privilege(quien.papel, p.oid, 'execute');`;

describe('permisos de la base', { skip: posible ? false : 'sin Postgres en este equipo' }, () => {
  test('antes, con la clave pública se borraban oportunidades y se podían aprobar pagos', () => {
    base.sql(`insert into public.inmuebles (country_code, city, source, source_id, source_url, price, is_opportunity)
              values ('CO', 'Cali', 'aval', 'a1', 'https://example.com/1', 100, true);`);

    base.sql('delete from public.oportunidades_publicas where price = 100;', 'anon');

    assert.equal(base.sql('select count(*) from public.inmuebles;'), '0');
    assert.match(base.sql(FUNCIONES_PUBLICAS), /apply_wompi_payment_event/);
  });

  test('después, un visitante no puede leer ni tocar nada', () => {
    base.aplicar(PERMISOS);

    assert.equal(base.sql(ALCANCE_PUBLICO), '');
    assert.equal(base.sql(FUNCIONES_PUBLICAS), '');
    assert.throws(() => base.sql('delete from public.oportunidades_publicas where price = 100;', 'anon'), /permission denied/);
    assert.throws(() => base.sql('select * from public.oportunidades_stats;', 'authenticated'), /permission denied/);
  });

  test('el servidor sigue pudiendo con todo', () => {
    const vetado = base.sql(`
      select coalesce(string_agg(c.relname || ' ' || que.permiso, ','), '')
        from pg_class c cross join (values ('select'), ('insert'), ('update'), ('delete')) que(permiso)
       where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v')
         and not has_table_privilege('service_role', c.oid, que.permiso);`);
    base.sql(`insert into public.scraping_logs (country_code, source, status) values ('CO', 'aval', 'running');
              select * from public.mark_stale_inmuebles('aval', 'CO', now());
              select count(*) from public.oportunidades_publicas;`, 'service_role');

    assert.equal(vetado, '');
  });

  test('lo que se cree mañana nace cerrado, menos para el servidor', () => {
    base.sql(`create table public.nueva (id int);
              create function public.nueva_funcion() returns int language sql as 'select 1';`);

    assert.equal(base.sql(ALCANCE_PUBLICO), '');
    assert.equal(base.sql(FUNCIONES_PUBLICAS), '');
    assert.equal(base.sql('insert into public.nueva values (7); select public.nueva_funcion() + id from public.nueva;', 'service_role'), '8');
  });
});

describe('limpieza de fichas caducadas', { skip: posible ? false : 'sin Postgres en este equipo' }, () => {
  const CADA_SEMANA = [4, 11, 18, 25, 32, 39, 46, 53, 60];

  /** Cargas de una fuente. `ciudades` es cuántos avisos enseñó cada una, como lo apunta FincaRaíz; un banco no lo apunta. */
  const cargas = (fuente: string, haceDias: number[], guardadas = 1000, ciudades: Record<string, number> | null = { cali: 600 }): string =>
    haceDias.map((dias) => `insert into public.scraping_logs (country_code, source, status, started_at, records_found, records_inserted, meta)
      values ('CO', '${fuente}', 'partial', now() - interval '${dias} days', ${guardadas}, ${guardadas}, '${JSON.stringify(
        ciudades ? { zonas: Object.entries(ciudades).map(([zona, seen]) => ({ zona, seen })) } : {},
      )}');`).join('\n');
  const ficha = (nombre: string, fuente: string, haceDias: number, activa = true, ciudad = 'cali'): string =>
    `insert into public.inmuebles (country_code, city, source, source_id, source_url, price, is_active, last_seen_at)
      values ('CO', '${ciudad}', '${fuente}', '${nombre}', 'https://example.com/${nombre}', 100, ${activa}, now() - interval '${haceDias} days');`;
  const limpiar = (tope = 1000): number => Number(base.sql(`select public.purgar_no_vistos(45, ${tope});`, 'service_role'));
  const quedan = (tabla = 'inmuebles'): string =>
    base.sql(`select coalesce(string_agg(source_id, ',' order by source_id), '') from public.${tabla};`);

  before(() => base.aplicar(LIMPIEZA));
  beforeEach(() => {
    base.sql('truncate public.inmuebles, public.rental_listings, public.scraping_logs cascade;');
    base.sql('reset role; truncate auth.users cascade;');
  });

  test('borra lo que su fuente lleva 45 días y varias cargas sin ver, y nada más', () => {
    base.sql(cargas('fincaraiz', CADA_SEMANA)
      + ficha('caducada', 'fincaraiz', 60) + ficha('hace-un-mes', 'fincaraiz', 30) + ficha('de-ayer', 'fincaraiz', 4));

    assert.equal(limpiar(), 1);
    assert.equal(quedan(), 'de-ayer,hace-un-mes');
  });

  test('una fuente parada no pierde fichas, ni siquiera con su primera carga al volver', () => {
    base.sql(cargas('fincaraiz', [150, 143, 136, 129, 122]) + ficha('de-antes', 'fincaraiz', 122));
    assert.equal(limpiar(), 0, 'parada');

    base.sql(cargas('fincaraiz', [22]));
    assert.equal(limpiar(), 0, 'una sola carga no basta para darla por desaparecida');

    base.sql(cargas('fincaraiz', [15, 8, 1]));
    assert.equal(limpiar(), 1, 'cuatro cargas sin verla, sí');
  });

  test('una ciudad que no se ha vuelto a leer conserva sus fichas, por bien que vaya el resto', () => {
    base.sql(cargas('fincaraiz', [62], 1000, { cali: 600, mocoa: 400 })
      + cargas('fincaraiz', [25, 18, 11, 4], 600, { cali: 600, mocoa: 0 })
      + ficha('de-cali', 'fincaraiz', 62) + ficha('de-mocoa', 'fincaraiz', 62, true, 'mocoa')
      + ficha('de-otra-parte', 'fincaraiz', 62, true, 'leticia'));

    assert.equal(limpiar(), 1);
    assert.equal(quedan(), 'de-mocoa,de-otra-parte');
  });

  test('leer solo el principio de una ciudad tampoco cuenta como haberla mirado', () => {
    base.sql(cargas('fincaraiz', [62], 1000, { cali: 600, tunja: 300 })
      + cargas('fincaraiz', [25, 18, 11, 4], 700, { cali: 600, tunja: 20 })
      + ficha('de-tunja', 'fincaraiz', 62, true, 'tunja'));

    assert.equal(limpiar(), 0);
  });

  test('de un banco no se borra nada que siga activo: retirarlo le toca a su propia carga', () => {
    base.sql(cargas('bbva', CADA_SEMANA, 118, null) + ficha('casa-de-bbva', 'bbva', 60));

    assert.equal(limpiar(), 0);
    assert.equal(quedan(), 'casa-de-bbva');
  });

  test('una carga que apenas guarda nada no cuenta como haber mirado', () => {
    base.sql(cargas('fincaraiz', [60, 67, 74, 81], 100_000) + cargas('fincaraiz', [4, 11, 18, 25, 32], 900)
      + ficha('sigue-viva', 'fincaraiz', 60));

    assert.equal(limpiar(), 0);
    assert.equal(quedan(), 'sigue-viva');
  });

  test('lo que el banco ya retiró se borra a los 45 días aunque el banco no cargue', () => {
    base.sql(ficha('retirada', 'davivienda', 60, false) + ficha('retirada-hace-poco', 'davivienda', 30, false));

    assert.equal(limpiar(), 1);
    assert.equal(quedan(), 'retirada-hace-poco');
  });

  test('respeta lo que alguien guardó: favoritos, simulaciones y fichas desbloqueadas', () => {
    base.sql(cargas('fincaraiz', CADA_SEMANA)
      + ['favorita', 'simulada', 'desbloqueada', 'de-nadie'].map((nombre) => ficha(nombre, 'fincaraiz', 60)).join('\n'));
    const id = (nombre: string): string => base.sql(`select id from public.inmuebles where source_id = '${nombre}';`);
    base.sql(`reset role; insert into auth.users (id, raw_user_meta_data, raw_app_meta_data) values
      (gen_random_uuid(), '{"favorites": [{"kind": "portal", "id": "${id('favorita')}"}], "radar_simulations": [{"id": "${id('simulada')}"}]}', '{}'),
      (gen_random_uuid(), '{"favorites": "estropeado"}', '{"unlock_quota": {"periodo": "2026-12", "desbloqueadas": ["${id('desbloqueada')}"]}}'),
      (gen_random_uuid(), null, null);`);

    assert.equal(limpiar(), 1);
    assert.equal(quedan(), 'desbloqueada,favorita,simulada');
  });

  test('los arriendos siguen la misma regla con sus propias cargas', () => {
    base.sql(cargas('fincaraiz-arriendo', CADA_SEMANA) + [60, 30].map((n) => `
      insert into public.rental_listings (country_code, city, source, source_id, source_url, monthly_rent, last_seen_at)
      values ('CO', 'cali', 'fincaraiz', 'arriendo-${n}', 'https://example.com/${n}', 100, now() - interval '${n} days');`).join('\n')
      + ficha('venta-sin-cargas', 'fincaraiz', 60));

    assert.equal(limpiar(), 1);
    assert.equal(quedan('rental_listings'), 'arriendo-30');
    assert.equal(quedan(), 'venta-sin-cargas');
  });

  test('cada llamada borra como mucho una tanda, empezando por lo más viejo', () => {
    base.sql(cargas('fincaraiz', CADA_SEMANA) + [61, 62, 63].map((n) => ficha(`vista-hace-${n}`, 'fincaraiz', n)).join('\n'));

    assert.equal(limpiar(2), 2);
    assert.equal(quedan(), 'vista-hace-61');
    assert.equal(limpiar(2), 1);
    assert.equal(limpiar(2), 0);
  });

  test('no acepta un plazo que vacíe la base, y nadie más que el servidor puede llamarla', () => {
    assert.throws(() => base.sql('select public.purgar_no_vistos(3, 1000);', 'service_role'), /mínimo es 15/);
    assert.throws(() => base.sql('select public.purgar_no_vistos(45, 1000);', 'anon'), /permission denied/);
    assert.throws(() => base.sql('select public.purgar_inmuebles_caducados(45);', 'service_role'), /does not exist/);
  });
});
