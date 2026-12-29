/**
 * ¿Se puede leer el catálogo? Lo cuenta `/ready`.
 *
 * Que el proceso esté en pie no dice nada de las fichas: con la base caída la web
 * abre igual y sale vacía. Aquí se pide lo mínimo, una ficha activa.
 *
 * La ruta es pública, así que la respuesta se comparte: llamarla muchas veces no
 * puede servir para cargar la base. Solo se recuerda lo bueno; si falla, la
 * siguiente pregunta vuelve a mirar y en cuanto la base vuelve se nota.
 */
import { corteTras } from '../lib/fetch-con-limite.js';
import { createLogger } from '../lib/logger.js';
import { supabase } from '../lib/supabase.js';

const log = createLogger('catalogo');

export type EstadoDelCatalogo = 'accesible' | 'vacío' | 'no responde';

/** Holgado: la base ha llegado a tardar tres segundos en una lectura de milisegundos. */
const PLAZO_MS = 3_500;
const VALE_MS = 30_000;

let valeHasta = 0;
let enCurso: Promise<EstadoDelCatalogo> | null = null;

export async function estadoDelCatalogo(): Promise<EstadoDelCatalogo> {
  if (Date.now() < valeHasta) return 'accesible';
  enCurso ??= leerUnaFicha().finally(() => { enCurso = null; });
  return enCurso;
}

async function leerUnaFicha(): Promise<EstadoDelCatalogo> {
  const { data, error } = await supabase
    .from('inmuebles').select('id').eq('is_active', true).limit(1)
    .abortSignal(corteTras(PLAZO_MS, 'La base de datos'));
  if (error) {
    log.warn(`El catálogo no se puede leer: ${error.message}`);
    return 'no responde';
  }
  if (!data.length) return 'vacío';
  valeHasta = Date.now() + VALE_MS;
  return 'accesible';
}
