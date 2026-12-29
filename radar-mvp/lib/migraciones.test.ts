/**
 * Las migraciones que cierran la base y la limpian, probadas en un Postgres de verdad.
 *
 * Son las dos en las que un error no se ve hasta que es tarde: un permiso de más deja
 * entrar a cualquiera, y un borrado de más vacía el catálogo.
 */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { setTimeout as esperar } from 'node:timers/promises';
import { ALCANCE_PUBLICO, FUNCIONES_PUBLICAS } from './pruebas/alcance-publico.js';
import { arrancarPostgres, type PostgresTemporal } from './pruebas/postgres-temporal.js';

const PERMISOS = '20261227000001_cerrar_permisos_publicos.sql';
const LIMPIEZA = '20261227000002_limpieza_por_fuente.sql';
const CARGA_RAPIDA = '20261229000001_carga_rapida.sql';

const posible = arrancarPostgres(PERMISOS);
const base = posible as PostgresTemporal;
after(() => posible?.parar());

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

  /** Lo que apunta FincaRaíz de cada ciudad: cuántos avisos enseñó y si llegó a la última página. */
  interface Lectura { seen: number; completed: boolean; failed_pages: number }
  const sinLlegarAlFinal = (seen: number, failed_pages = 0): Lectura => ({ seen, completed: false, failed_pages });
  /** Cargas de una fuente. Una cifra a secas es una ciudad leída entera; un banco no apunta ciudades. */
  const cargas = (fuente: string, haceDias: number[], guardadas = 1000, ciudades: Record<string, number | Lectura> | null = { cali: 600 }): string =>
    haceDias.map((dias) => `insert into public.scraping_logs (country_code, source, status, started_at, records_found, records_inserted, meta)
      values ('CO', '${fuente}', 'partial', now() - interval '${dias} days', ${guardadas}, ${guardadas}, '${JSON.stringify(
        ciudades ? {
          zonas: Object.entries(ciudades).map(([zona, leida]) => ({
            zona, ...(typeof leida === 'number' ? { seen: leida, completed: leida > 0, failed_pages: 0 } : leida),
          })),
        } : {},
      )}');`).join('\n');
  const ficha = (nombre: string, fuente: string, haceDias: number, activa = true, ciudad = 'cali'): string =>
    `insert into public.inmuebles (country_code, city, source, source_id, source_url, price, is_active, last_seen_at)
      values ('CO', '${ciudad}', '${fuente}', '${nombre}', 'https://example.com/${nombre}', 100, ${activa}, now() - interval '${haceDias} days');`;
  const limpiarTabla = (tabla: string, tope = 1000): number =>
    Number(base.sql(`select public.purgar_no_vistos(45, ${tope}, '${tabla}');`, 'service_role'));
  const limpiar = (tope = 1000): number => limpiarTabla('inmuebles', tope) + limpiarTabla('rental_listings', tope);
  const quedan = (tabla = 'inmuebles'): string =>
    base.sql(`select coalesce(string_agg(source_id, ',' order by source_id), '') from public.${tabla};`);

  before(() => { base.aplicar(LIMPIEZA); base.aplicar(CARGA_RAPIDA); });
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

  // Bogotá tiene 42.363 avisos y la carga para en la página 120: ve siempre 2.520.
  test('de una ciudad que nunca se lee hasta el final no se borra nada, por mucho que se lea', () => {
    base.sql(cargas('fincaraiz', CADA_SEMANA, 1000, { bogota: sinLlegarAlFinal(2520), cali: 600 })
      + ficha('de-la-pagina-300', 'fincaraiz', 60, true, 'bogota') + ficha('de-cali', 'fincaraiz', 60));

    assert.equal(limpiar(), 1);
    assert.equal(quedan(), 'de-la-pagina-300');
  });

  test('una lectura a la que le falló una página no cuenta, aunque trajera la mitad larga', () => {
    base.sql(cargas('fincaraiz', [62], 1000, { cali: 1000 }) + cargas('fincaraiz', [25, 18, 11, 4], 1000, { cali: sinLlegarAlFinal(510, 1) })
      + ficha('del-final-de-la-lista', 'fincaraiz', 62));

    assert.equal(limpiar(), 0);
  });

  for (const tabla of ['inmuebles', 'rental_listings']) {
    test(`si otra carga renueva la ficha mientras se limpia, se queda (${tabla})`, async () => {
      base.sql(cargas('fincaraiz-arriendo', CADA_SEMANA) + (tabla === 'inmuebles' ? ficha('ha-vuelto', 'fincaraiz', 60, false) : `
        insert into public.rental_listings (country_code, city, source, source_id, source_url, monthly_rent, last_seen_at)
        values ('CO', 'cali', 'fincaraiz', 'ha-vuelto', 'https://example.com/1', 100, now() - interval '60 days');`));

      const renovacion = base.aLaVez(`begin;
        update public.${tabla} set last_seen_at = now(), is_active = true;
        select pg_sleep(1);
        commit;`, 'service_role');
      const yaLaTiene = `select count(*) from pg_locks where relation = 'public.${tabla}'::regclass and mode = 'RowExclusiveLock';`;
      const limite = Date.now() + 10_000;
      while (base.sql(yaLaTiene) === '0') {
        assert.ok(Date.now() < limite, 'la otra carga no llegó a tocar la ficha');
        await esperar(20);
      }

      assert.equal(limpiar(), 0);
      await renovacion;
      assert.equal(quedan(tabla), 'ha-vuelto');
    });
  }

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

  // Buscar en las dos tablas en la misma orden podía pasar de los 30 s y deshacerse entera.
  test('cada llamada limpia una sola tabla, y otra no se deja', () => {
    base.sql(cargas('fincaraiz', CADA_SEMANA) + cargas('fincaraiz-arriendo', CADA_SEMANA) + ficha('venta-vieja', 'fincaraiz', 60) + `
      insert into public.rental_listings (country_code, city, source, source_id, source_url, monthly_rent, last_seen_at)
      values ('CO', 'cali', 'fincaraiz', 'arriendo-viejo', 'https://example.com/1', 100, now() - interval '60 days');`);

    assert.equal(limpiarTabla('inmuebles'), 1);
    assert.deepEqual([quedan(), quedan('rental_listings')], ['', 'arriendo-viejo']);
    assert.equal(limpiarTabla('inmuebles'), 0);
    assert.equal(limpiarTabla('rental_listings'), 1);
    assert.throws(() => limpiarTabla('remates'), /remates/);
  });

  test('el servidor que aún no se ha actualizado puede seguir llamándola como antes', () => {
    base.sql(cargas('fincaraiz', CADA_SEMANA) + ficha('venta-vieja', 'fincaraiz', 60));

    assert.equal(base.sql('select public.purgar_no_vistos(p_days => 45, p_max => 1000);', 'service_role'), '1');
  });

  test('si la búsqueda se come el tiempo, borra igualmente un grupo: devolver cero sería decir que acabó', () => {
    base.sql(cargas('fincaraiz', CADA_SEMANA) + `
      insert into public.inmuebles (country_code, city, source, source_id, source_url, price, last_seen_at)
      select 'CO', 'cali', 'fincaraiz', 'v' || n, 'https://example.com/' || n, 100, now() - interval '60 days' from generate_series(1, 1200) n;`);
    const lenta = base.sql(`select replace(pg_get_functiondef('public.purgar_no_vistos(integer, integer, text)'::regprocedure), '15 seconds', '0 seconds');`);
    base.sql(`${lenta};`);

    assert.deepEqual([limpiar(), limpiar(), limpiar(), limpiar()], [500, 500, 200, 0]);
    base.aplicar(CARGA_RAPIDA);
  });

  test('no acepta un plazo que vacíe la base, y nadie más que el servidor puede llamarla', () => {
    assert.throws(() => base.sql(`select public.purgar_no_vistos(3, 1000, 'inmuebles');`, 'service_role'), /mínimo es 15/);
    assert.throws(() => base.sql('select public.purgar_no_vistos(45, 1000);', 'anon'), /permission denied/);
    assert.throws(() => base.sql('select public.purgar_inmuebles_caducados(45);', 'service_role'), /does not exist/);
  });
});

describe('guardar sin reescribir', { skip: posible ? false : 'sin Postgres en este equipo' }, () => {
  const ids = ['aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000002'];
  before(() => base.aplicar(CARGA_RAPIDA));
  beforeEach(() => {
    base.sql(`truncate public.inmuebles cascade; ${ids.map((id, i) => `
      insert into public.inmuebles (id, country_code, city, source, source_id, source_url, price, area_m2, features, is_opportunity, discount_pct, cascada_nivel)
      values ('${id}', 'CO', 'cali', 'fincaraiz', 'f${i}', 'https://example.com/${i}', 100, 50, '{"images": ["a.jpg"]}', true, 20, 'barrio');`).join('')}`);
  });

  // Con un solo índice que mire una de estas columnas, apuntar que un aviso sigue publicado vuelve a tocar los veintitantos.
  test('ningún índice mira lo que cambia cada vez que se ve un aviso', () => {
    const estorban = base.sql(`
      select coalesce(string_agg(i.indexrelid::regclass || ' (' || a.attname || ')', ', '), '')
        from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
       where i.indrelid in ('public.inmuebles'::regclass, 'public.rental_listings'::regclass)
         and a.attname in ('last_seen_at', 'updated_at', 'huella');`);

    assert.equal(estorban, '');
  });

  test('las valoraciones se guardan en grupo, sin tocar las fotos', () => {
    const veredictos = JSON.stringify([
      { id: ids[0], is_opportunity: false, is_high: false, discount_pct: -3.2, crece_index: 1.032, crece_tier: 'justo', cascada_nivel: 'ciudad' },
      { id: ids[1], is_opportunity: false, is_high: false, discount_pct: null, crece_index: null, crece_tier: null, cascada_nivel: null },
      { id: 'aaaaaaaa-0000-4000-8000-00000000000f', is_opportunity: true, is_high: true, discount_pct: 50, crece_index: 0.5, crece_tier: 'gema', cascada_nivel: 'barrio' },
    ]);

    assert.equal(base.sql(`select public.guardar_veredictos('${veredictos}');`, 'service_role'), '2', 'la que ya no existe no se cuenta');

    assert.equal(base.sql(`select string_agg(concat_ws('/', is_opportunity, discount_pct, crece_index, crece_tier, cascada_nivel, features ->> 'images'), ' ' order by source_id)
      from public.inmuebles;`), 'f/-3.2/1.032/justo/ciudad/["a.jpg"] f/["a.jpg"]');
  });

  test('solo el servidor puede cambiar valoraciones', () => {
    for (const papel of ['anon', 'authenticated']) {
      assert.throws(() => base.sql(`select public.guardar_veredictos('[]');`, papel), /permission denied/);
    }
  });
});
