/**
 * Restaurar la base tarda un cuarto de hora y se puede cortar en cualquier punto: se cae
 * la red, un fichero falla, alguien cierra el terminal. En Supabase una tabla nueva nace
 * abierta a la clave pública, así que lo que haya entrado hasta ahí tiene que estar ya
 * cerrado. Lo primero que entra son los correos y las contraseñas cifradas.
 *
 * Se ejecuta el guion de verdad contra un Postgres de usar y tirar, con datos inventados.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ALCANCE_PUBLICO, FUNCIONES_PUBLICAS } from './pruebas/alcance-publico.js';
import { arrancarServidor, sinVector, type ProyectoNuevo, type ServidorTemporal } from './pruebas/postgres-temporal.js';

const RADAR = fileURLToPath(new URL('../', import.meta.url));
const ESQUEMA = ['01-esquema-pre.sql', '03-esquema-post.sql'];
/** No están en el repositorio porque llevan datos reales: aquí van vacíos. */
const DATOS = ['02-datos-auth.sql', '02-datos-publicas-chicas.sql', '02-datos-arriendos.sql', '04-inmuebles-00.sql'];
const RESTAURACION_MAX_MS = 60_000;

const INMUEBLE = `insert into public.inmuebles (country_code, city, source, source_id, source_url, price, is_opportunity)
  values ('CO', 'Cali', 'aval', 'a1', 'https://example.com/1', 100, true);`;

interface Corte {
  cuando: string;
  /** Desde la carpeta del guion. */
  archivo: string;
  /** Lo que llega a entrar antes de que ese fichero falle. */
  entra: string;
}

const CORTES: Corte[] = [
  { cuando: 'recién creadas las tablas', archivo: '01-esquema-pre.sql', entra: sinVector('01-esquema-pre.sql') },
  {
    cuando: 'al cargar los usuarios',
    archivo: '02-datos-auth.sql',
    entra: `create table public._mig_users (email text, encrypted_password text);
            insert into public._mig_users values ('ana@example.com', 'cifrada');`,
  },
  { cuando: 'con los inmuebles a medias', archivo: '04-inmuebles-00.sql', entra: INMUEBLE },
  {
    cuando: 'después de poner índices y permisos',
    archivo: '../../supabase/migrations/20261111000001_retencion_45_dias.sql',
    entra: INMUEBLE,
  },
];

const posible = arrancarServidor();
const servidor = posible as ServidorTemporal;
after(() => posible?.parar());

function restaurar(proyecto: ProyectoNuevo, corte?: Corte): { codigo: number | null; salida: string } {
  const copia = mkdtempSync(join(tmpdir(), 'radar-restauracion-'));
  const guion = join(copia, 'scripts/restaurar-base');
  try {
    mkdirSync(guion, { recursive: true });
    cpSync(join(RADAR, 'supabase/migrations'), join(copia, 'supabase/migrations'), { recursive: true });
    cpSync(join(RADAR, 'scripts/restaurar-base/restaurar.sh'), join(guion, 'restaurar.sh'));
    ESQUEMA.forEach((archivo) => writeFileSync(join(guion, archivo), sinVector(archivo)));
    DATOS.forEach((archivo) => writeFileSync(join(guion, archivo), ''));
    if (corte) writeFileSync(join(guion, corte.archivo), `${corte.entra}\nselect 1 / 0;`);

    const { status, stdout, stderr } = spawnSync('bash', [join(guion, 'restaurar.sh')], {
      encoding: 'utf8',
      timeout: RESTAURACION_MAX_MS,
      env: { PATH: `${servidor.programas}${delimiter}${process.env.PATH}`, LC_ALL: 'C', RADAR_DATABASE_URL: proyecto.url },
    });
    return { codigo: status, salida: stdout + stderr };
  } finally {
    rmSync(copia, { recursive: true, force: true });
  }
}

function comprobarCerrada(proyecto: ProyectoNuevo): void {
  assert.equal(proyecto.sql(ALCANCE_PUBLICO), '', 'tablas y vistas al alcance de la clave pública');
  assert.equal(proyecto.sql(FUNCIONES_PUBLICAS), '', 'funciones al alcance de la clave pública');
}

describe('restaurar la base', { skip: posible ? false : 'sin Postgres en este equipo' }, () => {
  for (const corte of CORTES) {
    test(`si se corta ${corte.cuando}, lo que entró no queda al alcance de la clave pública`, () => {
      const proyecto = servidor.proyectoNuevo();

      const { codigo, salida } = restaurar(proyecto, corte);

      assert.equal(codigo, 1, salida);
      assert.match(salida, /division by zero/);
      comprobarCerrada(proyecto);
    });
  }

  test('con el esquema ya pegado a mano, se cierra igual antes de cargar nada', () => {
    const proyecto = servidor.proyectoNuevo();
    proyecto.sql(sinVector('01-esquema-pre.sql'));

    const { salida } = restaurar(proyecto, CORTES.find(({ archivo }) => archivo === '02-datos-auth.sql'));

    assert.match(salida, /ya esta aplicado/);
    comprobarCerrada(proyecto);
  });

  test('entera, termina bien y solo el servidor puede leer y escribir', () => {
    const proyecto = servidor.proyectoNuevo();

    const { codigo, salida } = restaurar(proyecto);

    assert.equal(codigo, 0, salida);
    comprobarCerrada(proyecto);
    assert.equal(proyecto.sql(`${INMUEBLE} select count(*) from public.oportunidades_publicas;`, 'service_role'), '1');
  });
});

test('al rehacer el esquema desde otro volcado, la clave pública no recibe nada, tampoco a través de PUBLIC', () => {
  const carpeta = mkdtempSync(join(tmpdir(), 'radar-generador-'));
  try {
    mkdirSync(join(carpeta, 'piezas'));
    writeFileSync(join(carpeta, 'piezas/public-ddl.sql'), [
      '-- TABLE · inmuebles', 'CREATE TABLE public.inmuebles (id uuid);',
      '-- ACL · TABLE inmuebles',
      ...['PUBLIC', 'anon', 'authenticated', 'service_role'].map((rol) => `GRANT ALL ON TABLE public.inmuebles TO ${rol};`),
    ].join('\n'));

    const { status, stderr } = spawnSync('python3', [join(RADAR, 'scripts/restaurar-base/generar/construir-esquema.py')], { cwd: carpeta, encoding: 'utf8' });

    assert.equal(status, 0, stderr);
    const permisos = readFileSync(join(carpeta, '03-esquema-post.sql'), 'utf8').match(/^GRANT .*$/gm);
    assert.deepEqual(permisos, ['GRANT ALL ON TABLE public.inmuebles TO service_role;']);
  } finally {
    rmSync(carpeta, { recursive: true, force: true });
  }
});
