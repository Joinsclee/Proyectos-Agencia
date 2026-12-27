/**
 * Un Postgres de usar y tirar para probar las migraciones contra una base de verdad.
 *
 * Arranca un servidor propio en una carpeta temporal, sin red, y le carga el esquema
 * real del Radar: el mismo con el que se restaura la base (`scripts/restaurar-base`).
 * Los papeles son los de Supabase, y `postgres` no es superusuario, igual que allí.
 *
 * Sin Postgres en el equipo devuelve `null` y quien lo use se salta la prueba.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RADAR = fileURLToPath(new URL('../../', import.meta.url));
const ESQUEMA = join(RADAR, 'scripts/restaurar-base');
const MIGRACIONES = join(RADAR, 'supabase/migrations');

/** El esquema de partida sale del volcado de ese día; lo posterior va encima. */
const FECHA_DEL_ESQUEMA = '20261017';
const PROGRAMAS = ['initdb', 'pg_ctl', 'psql'];
const ORDEN_MAX_MS = 60_000;

const PAPELES = `
  create role postgres login createrole createdb bypassrls;
  create role anon; create role authenticated; create role service_role bypassrls;
  grant anon, authenticated, service_role to postgres;`;

/** Lo que Supabase concede de fábrica en un proyecto nuevo. */
const CONCESIONES_DE_SUPABASE = `
  alter schema public owner to postgres;
  grant usage on schema public to anon, authenticated, service_role;
  grant usage on schema auth to postgres;
  grant select, references on all tables in schema auth to postgres;
  alter default privileges for role postgres in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges for role postgres in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges for role postgres in schema public grant all on functions to anon, authenticated, service_role;`;

export interface PostgresTemporal {
  /** Ejecuta SQL con ese papel y devuelve la salida sin adornos. Lanza si la base lo rechaza. */
  sql: (texto: string, papel?: string) => string;
  /** Aplica un archivo de `supabase/migrations` como lo haría quien administra la base. */
  aplicar: (migracion: string) => void;
  parar: () => void;
}

function carpetaDePostgres(): string | null {
  const debian = '/usr/lib/postgresql';
  const versiones = existsSync(debian)
    ? readdirSync(debian).sort((a, b) => Number(b) - Number(a)).map((version) => join(debian, version, 'bin'))
    : [];
  const carpetas = [...(process.env.PATH ?? '').split(delimiter), '/opt/homebrew/bin', ...versiones];
  return carpetas.find((carpeta) => carpeta && PROGRAMAS.every((p) => existsSync(join(carpeta, p)))) ?? null;
}

/** pgvector no hace falta para lo que se prueba, y no suele estar instalado. */
function sinVector(archivo: string): string {
  return readFileSync(join(ESQUEMA, archivo), 'utf8')
    .replace(/create extension if not exists vector[^;]*;/i, '')
    .replaceAll('public.vector(1536)', 'text')
    .replaceAll('public.vector', 'text');
}

export function arrancarPostgres(hasta: string): PostgresTemporal | null {
  const bin = carpetaDePostgres();
  // Postgres se niega a arrancar como administrador del sistema.
  if (!bin || process.getuid?.() === 0) return null;

  // Ruta corta a propósito: la del socket no puede pasar de unas 100 letras.
  const dir = mkdtempSync('/tmp/radar-pg-');
  const datos = join(dir, 'datos');
  const correr = (programa: string, args: string[], entrada = ''): string =>
    execFileSync(join(bin, programa), args, {
      input: entrada,
      encoding: 'utf8',
      stdio: 'pipe',
      timeout: ORDEN_MAX_MS,
      env: { PATH: process.env.PATH, LC_ALL: 'C' },
    }).trim();
  const psql = (base: string, texto: string): string =>
    correr('psql', ['-h', dir, '-U', 'supabase_admin', '-d', base, '-XqtA', '-v', 'ON_ERROR_STOP=1', '-f', '-'], texto);

  const sql = (texto: string, papel = 'postgres'): string => psql('radar', `set role ${papel};\n${texto}`);
  const aplicar = (migracion: string): void => { sql(readFileSync(join(MIGRACIONES, migracion), 'utf8')); };
  const parar = (): void => {
    try { correr('pg_ctl', ['-D', datos, '-m', 'immediate', 'stop']); } finally { rmSync(dir, { recursive: true, force: true }); }
  };

  try {
    correr('initdb', ['-D', datos, '-U', 'supabase_admin', '--auth=trust', '-E', 'UTF8', '--no-locale', '--no-sync']);
    correr('pg_ctl', ['-D', datos, '-w', '-l', join(dir, 'registro.log'), '-o', `-k ${dir} -c listen_addresses='' -c fsync=off`, 'start']);
    psql('postgres', PAPELES);
    psql('postgres', 'create database radar owner postgres;');
    psql('radar', readFileSync(join(ESQUEMA, 'generar/prueba-auth-ddl.sql'), 'utf8') + CONCESIONES_DE_SUPABASE);
    sql(sinVector('01-esquema-pre.sql'));
    sql(sinVector('03-esquema-post.sql'));
    readdirSync(MIGRACIONES).sort()
      .filter((nombre) => nombre > FECHA_DEL_ESQUEMA && nombre < hasta)
      .forEach(aplicar);
    return { sql, aplicar, parar };
  } catch (error) {
    parar();
    throw error;
  }
}
