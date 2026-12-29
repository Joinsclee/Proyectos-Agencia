/**
 * Un Postgres de usar y tirar para probar las migraciones contra una base de verdad.
 *
 * Arranca un servidor propio en una carpeta temporal, sin red, y le carga el esquema
 * real del Radar: el mismo con el que se restaura la base (`scripts/restaurar-base`).
 * Los papeles son los de Supabase, y `postgres` no es superusuario, igual que allí.
 *
 * Sin Postgres en el equipo devuelve `null` y quien lo use se salta la prueba.
 */
import { execFile, execFileSync } from 'node:child_process';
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
  -- Desde Postgres 16, sin esto postgres no puede ponerle un plazo a service_role. En Supabase sí puede.
  grant anon, authenticated, service_role to postgres with admin option;`;

/** Lo que Supabase concede de fábrica en un proyecto nuevo. */
const CONCESIONES_DE_SUPABASE = `
  alter schema public owner to postgres;
  grant usage on schema public to anon, authenticated, service_role;
  grant usage on schema auth to postgres;
  grant select, references on all tables in schema auth to postgres;
  alter default privileges for role postgres in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges for role postgres in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges for role postgres in schema public grant all on functions to anon, authenticated, service_role;`;

export interface ProyectoNuevo {
  /** Para conectarse desde fuera, como `RADAR_DATABASE_URL`. */
  url: string;
  /** Ejecuta SQL con ese papel y devuelve la salida sin adornos. Lanza si la base lo rechaza. */
  sql: (texto: string, papel?: string) => string;
  /** Lo mismo desde otra conexión y sin esperarla: para probar dos órdenes a la vez. */
  aLaVez: (texto: string, papel?: string) => Promise<string>;
}

export interface ServidorTemporal {
  /** Carpeta de `psql` y compañía. */
  programas: string;
  /** Una base como la de un proyecto de Supabase recién creado: con `auth` y sin nada del Radar. */
  proyectoNuevo: () => ProyectoNuevo;
  parar: () => void;
}

export interface PostgresTemporal extends Pick<ProyectoNuevo, 'sql' | 'aLaVez'> {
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

/** El esquema sin pgvector, que no hace falta para lo que se prueba y no suele estar instalado. */
export function sinVector(archivo: string): string {
  return readFileSync(join(ESQUEMA, archivo), 'utf8')
    .replace(/create extension if not exists vector[^;]*;/i, '')
    .replaceAll('public.vector(1536)', 'text')
    .replaceAll('public.vector', 'text');
}

export function arrancarServidor(): ServidorTemporal | null {
  const bin = carpetaDePostgres();
  // Postgres se niega a arrancar como administrador del sistema.
  if (!bin || process.getuid?.() === 0) return null;

  // Ruta corta a propósito: la del socket no puede pasar de unas 100 letras.
  const dir = mkdtempSync('/tmp/radar-pg-');
  const datos = join(dir, 'datos');
  const opciones = { encoding: 'utf8', timeout: ORDEN_MAX_MS, env: { PATH: process.env.PATH, LC_ALL: 'C' } } as const;
  const correr = (programa: string, args: string[], entrada = ''): string =>
    execFileSync(join(bin, programa), args, { ...opciones, input: entrada, stdio: 'pipe' }).trim();
  const argumentos = (base: string): string[] =>
    ['-h', dir, '-U', 'supabase_admin', '-d', base, '-XqtA', '-v', 'ON_ERROR_STOP=1', '-f', '-'];
  const psql = (base: string, texto: string): string => correr('psql', argumentos(base), texto);
  const psqlALaVez = (base: string, texto: string): Promise<string> => new Promise((listo, fallo) => {
    const hijo = execFile(join(bin, 'psql'), argumentos(base), opciones, (error, salida) => (error ? fallo(error) : listo(salida.trim())));
    // El salto final importa: sin él, `psql` no ejecuta la última orden hasta que se cierra la entrada.
    hijo.stdin?.end(`${texto}\n`);
  });

  let proyectos = 0;
  const proyectoNuevo = (): ProyectoNuevo => {
    proyectos += 1;
    const base = `radar_${proyectos}`;
    psql('postgres', `create database ${base} owner postgres;`);
    psql(base, readFileSync(join(ESQUEMA, 'generar/prueba-auth-ddl.sql'), 'utf8') + CONCESIONES_DE_SUPABASE);
    return {
      url: `postgresql:///${base}?host=${dir}&user=postgres`,
      sql: (texto, papel = 'postgres') => psql(base, `set role ${papel};\n${texto}`),
      aLaVez: (texto, papel = 'postgres') => psqlALaVez(base, `set role ${papel};\n${texto}`),
    };
  };
  const parar = (): void => {
    try { correr('pg_ctl', ['-D', datos, '-m', 'immediate', 'stop']); } finally { rmSync(dir, { recursive: true, force: true }); }
  };

  try {
    correr('initdb', ['-D', datos, '-U', 'supabase_admin', '--auth=trust', '-E', 'UTF8', '--no-locale', '--no-sync']);
    correr('pg_ctl', ['-D', datos, '-w', '-l', join(dir, 'registro.log'), '-o', `-k ${dir} -c listen_addresses='' -c fsync=off`, 'start']);
    psql('postgres', PAPELES);
    return { programas: bin, proyectoNuevo, parar };
  } catch (error) {
    parar();
    throw error;
  }
}

/** La base del Radar tal como queda justo antes de aplicar la migración `hasta`. */
export function arrancarPostgres(hasta: string): PostgresTemporal | null {
  const servidor = arrancarServidor();
  if (!servidor) return null;
  try {
    const { sql, aLaVez } = servidor.proyectoNuevo();
    const aplicar = (migracion: string): void => { sql(readFileSync(join(MIGRACIONES, migracion), 'utf8')); };
    sql(sinVector('01-esquema-pre.sql'));
    sql(sinVector('03-esquema-post.sql'));
    readdirSync(MIGRACIONES).sort()
      .filter((nombre) => nombre > FECHA_DEL_ESQUEMA && nombre < hasta)
      .forEach(aplicar);
    return { sql, aLaVez, aplicar, parar: servidor.parar };
  } catch (error) {
    servidor.parar();
    throw error;
  }
}
