/**
 * Corrige las alertas y preferencias que quedaron guardadas con tilde.
 *
 * Una alerta para «medellín» no encuentra nada, porque los inmuebles dicen
 * «medellin». Desde que se arregló, las nuevas se guardan bien; las que ya existían
 * se corrigen con este guion.
 *
 * AL CORREGIRLAS VUELVEN A ENCONTRAR INMUEBLES, y el proceso de alertas les mandará
 * un correo de verdad en su siguiente revisión. Por eso, sin `--escribir`, solo
 * cuenta.
 *
 * Uso:
 *   npx tsx scripts/corregir-ciudades-guardadas.ts                        # solo cuenta
 *   npx tsx scripts/corregir-ciudades-guardadas.ts --escribir             # corrige, con respaldo
 *   npx tsx scripts/corregir-ciudades-guardadas.ts --deshacer <respaldo>  # deja las de antes
 *
 * En pantalla salen ciudades y cantidades, nunca correos ni nombres. El respaldo
 * lleva el identificador de cada cuenta y se queda en `artifacts/`, que git ignora.
 */
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { isEntrypoint } from '../lib/is-main.js';
import { createLogger } from '../lib/logger.js';
import { supabase } from '../lib/supabase.js';
import { esCuentaDePrueba } from '../server/account.js';
import { cambiarCiudades, corregirCiudades, type CambioDeCiudad } from '../server/ciudades-guardadas.js';

const log = createLogger('ciudades-guardadas');
const POR_PAGINA = 1000;

type Fallo = { message: string } | null;

export interface CuentaRevisable {
  id: string;
  email?: string;
  user_metadata?: Record<string, unknown> | null;
}

/** Lo que se usa de `supabase.auth.admin`. */
export interface CuentasAdmin {
  listUsers(pagina: { page: number; perPage: number }): Promise<{ data: { users: CuentaRevisable[] }; error: Fallo }>;
  getUserById(id: string): Promise<{ data: { user: CuentaRevisable | null }; error: Fallo }>;
  updateUserById(id: string, cambio: { user_metadata: Record<string, unknown> }): Promise<{ error: Fallo }>;
}

export interface EntradaDeRespaldo {
  id: string;
  cambios: CambioDeCiudad[];
}

export interface Revision {
  revisadas: number;
  /** Cuentas de las pruebas automáticas: su correo no existe y no se tocan. */
  dePrueba: number;
  porCorregir: number;
  alertas: number;
  alertasActivas: number;
  preferencias: number;
  ciudades: Array<{ antes: string; despues: string; veces: number }>;
  escritas: number;
  errores: string[];
}

async function todasLasCuentas(admin: CuentasAdmin): Promise<CuentaRevisable[]> {
  const cuentas: CuentaRevisable[] = [];
  for (let page = 1; ; page += 1) {
    const { data, error } = await admin.listUsers({ page, perPage: POR_PAGINA });
    // Se para aquí: seguir diría «cero por corregir» sin haber mirado a nadie.
    if (error) throw new Error(`no se pudieron leer las cuentas: ${error.message}`);
    cuentas.push(...data.users);
    if (data.users.length < POR_PAGINA) return cuentas;
  }
}

function contarCiudades(cambios: CambioDeCiudad[]): Revision['ciudades'] {
  const veces = new Map<string, { antes: string; despues: string; veces: number }>();
  for (const { antes, despues } of cambios) {
    veces.set(antes, { antes, despues, veces: (veces.get(antes)?.veces ?? 0) + 1 });
  }
  return [...veces.values()].sort((a, b) => b.veces - a.veces || a.antes.localeCompare(b.antes, 'es'));
}

const estaActiva = (cuenta: CuentaRevisable, id: string | undefined) => {
  const alertas = cuenta.user_metadata?.radar_alerts;
  return Array.isArray(alertas) && alertas.some((alerta) => alerta?.id === id && alerta?.active === true);
};

/** Solo las dos claves que se tocan: Supabase conserva el resto de los metadatos. */
const soloCiudades = (metadatos: Record<string, unknown>) => Object.fromEntries(
  ['radar_alerts', 'radar_preferences'].filter((clave) => clave in metadatos).map((clave) => [clave, metadatos[clave]]),
);

/**
 * Relee la cuenta, le aplica el cambio y la escribe.
 *
 * Se relee justo antes de escribir porque la persona pudo cambiar su alerta
 * mientras se recorría la lista. Devuelve `null` si ya no había nada que cambiar.
 */
async function escribirCuenta(
  admin: CuentasAdmin,
  id: string,
  cambiar: (metadatos: Record<string, unknown>) => { metadatos: Record<string, unknown>; cambios: CambioDeCiudad[] },
  antesDeEscribir: (cambios: CambioDeCiudad[]) => void = () => {},
): Promise<{ escrita: boolean; error?: string }> {
  const { data, error } = await admin.getUserById(id);
  if (error || !data.user) return { escrita: false, error: error?.message ?? 'la cuenta ya no existe' };
  const { metadatos, cambios } = cambiar(data.user.user_metadata ?? {});
  if (!cambios.length) return { escrita: false };
  antesDeEscribir(cambios);
  const { error: alEscribir } = await admin.updateUserById(id, { user_metadata: soloCiudades(metadatos) });
  return alEscribir ? { escrita: false, error: alEscribir.message } : { escrita: true };
}

export async function revisarCiudades(
  admin: CuentasAdmin,
  { escribir, respaldar }: { escribir: boolean; respaldar: (entrada: EntradaDeRespaldo) => void },
): Promise<Revision> {
  const todas = await todasLasCuentas(admin);
  const cuentas = todas.filter((cuenta) => !esCuentaDePrueba(cuenta.email));
  const pendientes = cuentas
    .map((cuenta) => ({ cuenta, cambios: corregirCiudades(cuenta.user_metadata ?? {}).cambios }))
    .filter(({ cambios }) => cambios.length);
  const cambios = pendientes.flatMap((pendiente) => pendiente.cambios);

  let escritas = 0;
  const errores: string[] = [];
  for (const { cuenta } of escribir ? pendientes : []) {
    const resultado = await escribirCuenta(admin, cuenta.id, corregirCiudades,
      (deEsta) => respaldar({ id: cuenta.id, cambios: deEsta }));
    if (resultado.escrita) escritas += 1;
    if (resultado.error) errores.push(`${cuenta.id.slice(0, 8)}: ${resultado.error}`);
  }

  return {
    revisadas: cuentas.length,
    dePrueba: todas.length - cuentas.length,
    porCorregir: pendientes.length,
    alertas: cambios.filter(({ campo }) => campo === 'alerta').length,
    alertasActivas: pendientes
      .flatMap(({ cuenta, cambios: deEsta }) => deEsta.filter(({ campo, id }) => campo === 'alerta' && estaActiva(cuenta, id)))
      .length,
    preferencias: cambios.filter(({ campo }) => campo === 'preferencias').length,
    ciudades: contarCiudades(cambios),
    escritas,
    errores,
  };
}

/** Vuelve a poner la ciudad de antes, salvo donde la persona ya eligió otra. */
export async function deshacerCiudades(
  admin: CuentasAdmin,
  respaldo: EntradaDeRespaldo[],
): Promise<{ devueltas: number; errores: string[] }> {
  let devueltas = 0;
  const errores: string[] = [];
  for (const { id, cambios } of respaldo) {
    const resultado = await escribirCuenta(admin, id, (metadatos) => cambiarCiudades(metadatos, (ciudad, campo, alerta) =>
      cambios.find((c) => c.campo === campo && c.id === alerta && c.despues === ciudad)?.antes ?? ciudad));
    if (resultado.escrita) devueltas += 1;
    if (resultado.error) errores.push(`${id.slice(0, 8)}: ${resultado.error}`);
  }
  return { devueltas, errores };
}

const leerRespaldo = (archivo: string): EntradaDeRespaldo[] =>
  readFileSync(archivo, 'utf8').split('\n').filter(Boolean).map((linea) => JSON.parse(linea) as EntradaDeRespaldo);

/** Una línea por cuenta, escrita antes de tocarla. Solo lo puede leer quien lo corre. */
export function abrirRespaldo(): { archivo: string; anotar: (entrada: EntradaDeRespaldo) => void } {
  const carpeta = fileURLToPath(new URL('../artifacts/ciudades-guardadas', import.meta.url));
  const archivo = join(carpeta, `${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl`);
  return {
    archivo,
    anotar: (entrada) => {
      mkdirSync(carpeta, { recursive: true, mode: 0o700 });
      appendFileSync(archivo, `${JSON.stringify(entrada)}\n`, { mode: 0o600 });
    },
  };
}

async function principal(): Promise<number> {
  const { values } = parseArgs({ options: { escribir: { type: 'boolean' }, deshacer: { type: 'string' } } });
  if (values.escribir && values.deshacer) throw new Error('elige una: --escribir o --deshacer');
  const admin = supabase.auth.admin as unknown as CuentasAdmin;

  if (values.deshacer) {
    const { devueltas, errores } = await deshacerCiudades(admin, leerRespaldo(values.deshacer));
    log.info(`${devueltas} cuentas volvieron a su ciudad de antes · ${errores.length} errores`);
    for (const error of errores) log.error(error);
    return errores.length ? 1 : 0;
  }

  const { archivo, anotar } = abrirRespaldo();
  const r = await revisarCiudades(admin, { escribir: values.escribir ?? false, respaldar: anotar });
  log.info(`${r.revisadas} cuentas revisadas (aparte, ${r.dePrueba} de pruebas que no se tocan)`);
  log.info(`${r.porCorregir} con una ciudad por corregir: ${r.alertas} alertas (${r.alertasActivas} activas) y ${r.preferencias} preferencias`);
  for (const { antes, despues, veces } of r.ciudades) log.info(`  «${antes}» pasa a «${despues}»: ${veces}`);
  for (const error of r.errores) log.error(error);
  if (!values.escribir) log.info('Solo se contó, no se escribió nada. Para corregirlas: --escribir');
  else log.info(`${r.escritas} cuentas corregidas${r.escritas ? ` · respaldo en ${archivo}` : ''}`);
  return r.errores.length ? 1 : 0;
}

if (isEntrypoint(import.meta.url)) {
  principal()
    .then((codigo) => process.exit(codigo))
    .catch((e) => { log.error('no se pudo terminar', e); process.exit(1); });
}
