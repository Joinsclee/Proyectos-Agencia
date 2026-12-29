/**
 * La instalación desde cero en el Supabase de un cliente, con el guion de verdad contra
 * un Postgres de usar y tirar.
 *
 * Una base a medias no avisa: la web abre igual, sin ciudades, sin arriendos o con una
 * tabla a la vista de la clave pública.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ALCANCE_PUBLICO, FUNCIONES_PUBLICAS } from './pruebas/alcance-publico.js';
import { arrancarPostgres, arrancarServidor, type ProyectoNuevo, type ServidorTemporal } from './pruebas/postgres-temporal.js';

const RADAR = fileURLToPath(new URL('../', import.meta.url));
const INSTALAR = 'scripts/instalar';

/** Lo que el código pide por su nombre a la base. */
const TABLAS_Y_VISTAS = [
  'inmuebles', 'oportunidades_historial', 'oportunidades_publicas', 'oportunidades_stats', 'precios_mercado',
  'price_history', 'radar_cron_jobs', 'radar_parametros_gastos', 'radar_payments', 'radar_sesiones_scraper',
  'radar_zonas_monitoreadas', 'remates', 'rental_listings', 'scraping_logs',
];
const FUNCIONES = [
  'apply_wompi_payment_event', 'ciudades_comprobadas', 'guardar_veredictos', 'mark_stale_inmuebles', 'mark_stale_remates',
  'mark_stale_rental_listings', 'purgar_no_vistos',
];
/** Solo las usan los tutores de n8n: van en un archivo aparte. */
const DE_LOS_TUTORES = ['document_metadata', 'document_rows', 'documents', 'memories', 'n8n_chat_histories'];

const COLUMNAS = `
  select c.relname || '.' || a.attname || ' ' || format_type(a.atttypid, a.atttypmod)
    from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v') order by 1;`;
const SIN_RLS = `
  select coalesce(string_agg(relname, ',' order by relname), '') from pg_class
   where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity;`;
const CONFIGURACION = `
  select concat_ws(' ',
    (select count(*) from public.radar_zonas_monitoreadas where operation = 'venta' and is_active),
    (select count(*) from public.radar_zonas_monitoreadas where operation = 'arriendo' and is_active),
    (select count(*) from public.radar_zonas_monitoreadas),
    (select string_agg(city, ',' order by city) from public.radar_zonas_monitoreadas where nivel = 1),
    (select string_agg(nombre || ':' || cadencia_dias || ':' || habilitado, ',' order by nombre) from public.radar_cron_jobs),
    (select notaria || '/' || impuesto_registro || '/' || derechos_registro from public.radar_parametros_gastos));`;

const posible = arrancarServidor();
const servidor = posible as ServidorTemporal;
after(() => posible?.parar());

function psql(proyecto: ProyectoNuevo, ...args: string[]): { codigo: number | null; salida: string } {
  return correr('psql', [proyecto.url, '-v', 'ON_ERROR_STOP=1', '-q', ...args], proyecto);
}

function correr(programa: string, args: string[], proyecto: ProyectoNuevo | null) {
  const { status, stdout, stderr } = spawnSync(programa, args, {
    encoding: 'utf8',
    timeout: 60_000,
    env: {
      PATH: `${servidor.programas}${delimiter}${process.env.PATH}`,
      LC_ALL: 'C',
      ...(proyecto && { RADAR_DATABASE_URL: proyecto.url }),
    },
  });
  return { codigo: status, salida: stdout + stderr };
}

const instalar = (proyecto: ProyectoNuevo | null, raiz = RADAR) =>
  correr('bash', [join(raiz, INSTALAR, 'instalar.sh')], proyecto);

describe('instalación desde cero', { skip: posible ? false : 'sin Postgres en este equipo' }, () => {
  let instalada: ProyectoNuevo;

  test('termina bien y dice lo que dejó', () => {
    instalada = servidor.proyectoNuevo();

    const { codigo, salida } = instalar(instalada);

    assert.equal(codigo, 0, salida);
    assert.match(salida, /Ciudades en venta: 138/);
    assert.match(salida, /alertas apagado/);
  });

  test('las ciudades, el calendario y los gastos quedan como en producción, aunque se apliquen dos veces', () => {
    const antes = instalada.sql(CONFIGURACION);
    const { codigo, salida } = psql(instalada, '-f', join(RADAR, INSTALAR, 'configuracion.sql'));

    assert.equal(codigo, 0, salida);
    assert.equal(instalada.sql(CONFIGURACION), antes);
    assert.equal(antes, '138 138 276 barranquilla,bogota,bucaramanga,cali,cartagena,medellin '
      + 'alertas:7:false,bancos:7:true,fincaraiz:7:true,motor:1:true,remates:7:true 0.002700/0.010000/0.005000');
    assert.equal(instalada.sql(`select count(*) from public.radar_cron_jobs
      where ultima_corrida is not null or ultimo_estado is not null or corriendo_desde is not null;`), '0');
    assert.equal(instalada.sql('select count(*) from public.radar_parametros_gastos where actualizado_por is not null;'), '0');
  });

  test('están las tablas y funciones que usa el código, con las columnas de producción', () => {
    const tablas = instalada.sql(`select string_agg(relname, ',' order by relname) from pg_class
      where relnamespace = 'public'::regnamespace and relkind in ('r', 'v');`);
    assert.deepEqual(tablas.split(','), TABLAS_Y_VISTAS);
    for (const funcion of FUNCIONES) {
      assert.equal(instalada.sql(`select count(*) from pg_proc
        where pronamespace = 'public'::regnamespace and proname = '${funcion}';`), '1', funcion);
    }

    const produccion = arrancarPostgres('99999999');
    assert.ok(produccion);
    try {
      const esperadas = produccion.sql(COLUMNAS).split('\n')
        .filter((columna) => !DE_LOS_TUTORES.includes(columna.split('.')[0]!));
      const hay = new Set(instalada.sql(COLUMNAS).split('\n'));
      assert.deepEqual(esperadas.filter((columna) => !hay.has(columna)), []);
    } finally {
      produccion.parar();
    }
  });

  test('solo el servidor entra, y sus consultas tienen 30 s', () => {
    assert.equal(instalada.sql(SIN_RLS), '', 'tablas sin seguridad por filas');
    assert.equal(instalada.sql(ALCANCE_PUBLICO), '', 'tablas y vistas al alcance de la clave pública');
    assert.equal(instalada.sql(FUNCIONES_PUBLICAS), '', 'funciones al alcance de la clave pública');
    assert.match(instalada.sql(`select array_to_string(rolconfig, ',') from pg_roles where rolname = 'service_role';`), /statement_timeout=30s/);
    instalada.sql(`insert into public.inmuebles (country_code, city, source, source_id, source_url, price)
      values ('CO', 'cali', 'aval', 'a1', 'https://example.com/1', 100);`, 'service_role');
  });

  test('con fichas cargadas se niega a tocar la base', () => {
    instalada.sql('update public.radar_cron_jobs set habilitado = true;');

    const { codigo, salida } = instalar(instalada);

    assert.equal(codigo, 1, salida);
    assert.match(salida, /ya tiene fichas/);
    assert.equal(instalada.sql(`select habilitado from public.radar_cron_jobs where nombre = 'alertas';`), 't');
  });

  test('en un proyecto que ya usa otra aplicación se niega antes de cerrarle nada', () => {
    const proyecto = servidor.proyectoNuevo();
    proyecto.sql('create table public.pedidos (id int); grant select on public.pedidos to anon;');

    const { codigo, salida } = instalar(proyecto);

    assert.equal(codigo, 1, salida);
    assert.match(salida, /otra aplicación \(pedidos\)/);
    assert.equal(proyecto.sql(`select has_table_privilege('anon', 'public.pedidos', 'select');`), 't');
  });

  test('si no se puede saber qué hay en la base, tampoco se toca', () => {
    const proyecto = servidor.proyectoNuevo();
    proyecto.sql('create view public.inmuebles as select 1 / 0 as id from generate_series(1, 2) n where n / 0 > 0;');

    const { codigo, salida } = instalar(proyecto);

    assert.notEqual(codigo, 0, salida);
    assert.match(salida, /division by zero/);
    assert.doesNotMatch(salida, /cerrar_permisos/, 'ni siquiera empieza');
  });

  test('sin la conexión lo dice', () => {
    const { codigo, salida } = instalar(null);

    assert.equal(codigo, 1, salida);
    assert.match(salida, /Falta RADAR_DATABASE_URL/);
  });

  test('para en el primer error y lo que entró queda cerrado', () => {
    const copia = mkdtempSync(join(tmpdir(), 'radar-instalar-'));
    const proyecto = servidor.proyectoNuevo();
    try {
      mkdirSync(join(copia, 'scripts'), { recursive: true });
      cpSync(join(RADAR, INSTALAR), join(copia, INSTALAR), { recursive: true });
      cpSync(join(RADAR, 'supabase/migrations'), join(copia, 'supabase/migrations'), { recursive: true });
      writeFileSync(join(copia, 'supabase/migrations/20260611000001_price_history_zonas.sql'), 'select 1 / 0;');

      const { codigo, salida } = instalar(proyecto, copia);

      assert.notEqual(codigo, 0, salida);
      assert.match(salida, /division by zero/);
      assert.equal(proyecto.sql(`select count(*) from pg_tables where tablename = 'radar_cron_jobs';`), '0');
      assert.equal(proyecto.sql(ALCANCE_PUBLICO), '');
    } finally {
      rmSync(copia, { recursive: true, force: true });
    }
  });

  test('las tablas de los tutores van aparte, cerradas, y se pueden aplicar dos veces', () => {
    const proyecto = servidor.proyectoNuevo();
    assert.equal(instalar(proyecto).codigo, 0);
    // pgvector no suele estar en el equipo de pruebas.
    const sql = readFileSync(join(RADAR, INSTALAR, 'tutores-n8n.sql'), 'utf8')
      .replace(/create extension if not exists vector[^;]*;/i, '')
      .replaceAll('public.vector(1536)', 'text')
      .replaceAll('public.vector', 'text');

    proyecto.sql(sql);
    proyecto.sql(sql);

    const tablas = proyecto.sql(`select string_agg(tablename, ',' order by tablename) from pg_tables
      where schemaname = 'public';`).split(',');
    assert.deepEqual(DE_LOS_TUTORES.filter((t) => !tablas.includes(t)), []);
    assert.equal(proyecto.sql(SIN_RLS), '');
    assert.equal(proyecto.sql(ALCANCE_PUBLICO), '');
    assert.equal(proyecto.sql(FUNCIONES_PUBLICAS), '');
  });
});
