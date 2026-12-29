/**
 * Orchestrator — corre todos los scrapers de Fase 1 en una sola pasada.
 *
 * Lo invoca `npm run scrape:all`.
 *
 * IMPORTANTE: este archivo SOLO ejecuta una pasada completa de los portales.
 * La PROGRAMACIÓN (frecuencia: bancos 2×/semana, remates 1×/semana) NO se
 * configura aquí — se define afuera, en el cron del servidor (Railway / cron
 * del SO / n8n Schedule Trigger) que llama a este script. Así el orchestrator
 * queda agnóstico de la cadencia.
 *
 * Usa las versiones canónicas v2 para los portales de PDF (Aval, BBVA).
 */
import { isEntrypoint } from '../lib/is-main.js';
import { createLogger } from '../lib/logger.js';
import { run as runDavivienda } from '../scrapers/CO/davivienda/index.js';
import { run as runBancolombia } from '../scrapers/CO/bancolombia/index.js';
import { run as runBbva } from '../scrapers/CO/bbva/index-v2.js';
import { run as runAval } from '../scrapers/CO/aval/index-v2.js';
import { markStaleInmuebles, purgarNoVistos } from '../lib/supabase.js';
import { env } from '../lib/env.js';
import { estadoDeCarga, sePuedenDarBajas } from '../lib/estado-de-carga.js';
import type { ScrapingRunResult } from '../lib/types.js';

const log = createLogger('orchestrator');

interface PortalRunner {
  name: string;
  run: () => Promise<ScrapingRunResult>;
}

/** Portales de Fase 1 (bancos, acceso público sin login). */
const PORTALS: PortalRunner[] = [
  { name: 'davivienda', run: () => runDavivienda() },
  { name: 'bancolombia', run: () => runBancolombia() },
  { name: 'bbva', run: () => runBbva() },
  { name: 'aval', run: () => runAval() },
];

interface PortalSummary {
  portal: string;
  status: 'ok' | 'partial' | 'error';
  found: number;
  inserted: number;
  errors: number;
  /** Trajo algo, pero no se fía uno de lo que falta: no se dio de baja a nadie. */
  incompleta?: boolean;
  // Lifecycle: tras un scrape exitoso, marcamos los inmuebles que no se vieron.
  bumped?: number;        // pasaron a times_missed+1
  deactivated?: number;   // alcanzaron threshold y quedaron is_active=false
}

/**
 * Dias que se guarda un inmueble que ya no aparece en ningun portal.
 *
 * No es una variable de entorno a proposito: una env vacia nos tumbo la web
 * una vez ya, y este numero es una decision de producto (se pierden ~259 de
 * las 2.473 zonas que pueden calcular comparables) que debe verse en el codigo.
 */
const RETENCION_DIAS = 45;

const ESTADO_EN_EL_RESUMEN = { success: 'ok', partial: 'partial', error: 'error', running: 'error' } as const;

/**
 * Borra lo que ya no enseña ninguna fuente, que desactivar no libera espacio.
 *
 * Va al resumen como una carga más: la limpieza anterior estuvo semanas sin borrar nada y
 * su error solo quedaba en el registro.
 */
async function limpiar(): Promise<PortalSummary> {
  try {
    const borrados = await purgarNoVistos(RETENCION_DIAS);
    return { portal: 'limpieza', status: 'ok', found: borrados, inserted: borrados, errors: 0 };
  } catch (e) {
    log.error(`Limpieza: ${(e as Error).message}`);
    return { portal: 'limpieza', status: 'error', found: 0, inserted: 0, errors: 1 };
  }
}

/** Carga un banco y, si se leyó casi entero, da de baja lo que ya no publica. No lanza. */
async function cargar(portal: PortalRunner): Promise<PortalSummary> {
  log.info(`▶ ${portal.name}`);
  // Marca de inicio para lifecycle: cualquier inmueble cuyo last_seen_at
  // quede por debajo de este timestamp tras el run = no se vio.
  const runStartISO = new Date().toISOString();
  try {
    const r = await portal.run();
    const item: PortalSummary = {
      portal: portal.name,
      status: ESTADO_EN_EL_RESUMEN[estadoDeCarga(r)],
      found: r.records_found,
      inserted: r.records_inserted,
      errors: r.errors.length,
      incompleta: !sePuedenDarBajas(r),
    };

    // Lifecycle: solo si se guardó casi todo lo que el portal enseñaba. Si no, lo que
    // falta puede ser culpa nuestra y darlo de baja vaciaría el catálogo.
    if (!item.incompleta) {
      try {
        const lc = await markStaleInmuebles(portal.name, env.DEFAULT_COUNTRY_CODE, runStartISO);
        item.bumped = lc.incremented;
        item.deactivated = lc.deactivated;
      } catch (e) {
        item.incompleta = true;
        log.error((e as Error).message);
      }
    } else {
      log.warn(`${portal.name}: ${r.records_inserted} guardados de ${r.records_found}${r.incompleta ? ' y partes sin leer' : ''}, sin dar de baja a nadie`);
    }

    const lifecycleStr = item.deactivated || item.bumped
      ? ` · lifecycle: +${item.bumped ?? 0} missed, ${item.deactivated ?? 0} desactivados`
      : '';
    log.info(`✓ ${portal.name}: ${r.records_inserted} insertados / ${r.records_found} encontrados (${r.errors.length} errores)${lifecycleStr}`);
    return item;
  } catch (err) {
    log.error(`✗ ${portal.name} falló: ${(err as Error).message}`);
    return { portal: portal.name, status: 'error', found: 0, inserted: 0, errors: 1 };
  }
}

/**
 * Corre todos los portales a la vez: cada uno espera a su propio servidor y guarda en su
 * propia carpeta. Que uno falle no para a los demás. La limpieza va cuando han acabado.
 */
export async function runAll(portales: PortalRunner[] = PORTALS): Promise<PortalSummary[]> {
  const startedAt = Date.now();
  const cargas = await Promise.all(portales.map(cargar));
  const summary = [...cargas, await limpiar()];

  const secs = ((Date.now() - startedAt) / 1000).toFixed(0);
  log.info(`──────── Resumen orchestrator (${secs}s) ────────`);
  for (const s of summary) {
    const lc = s.deactivated || s.bumped
      ? ` lifecycle=+${s.bumped ?? 0}/-${s.deactivated ?? 0}`
      : '';
    log.info(`  ${s.portal.padEnd(14)} ${s.status.padEnd(8)} found=${s.found} inserted=${s.inserted} errors=${s.errors}${lc}`);
  }
  return summary;
}

// CLI: cross-platform (funciona en Windows, macOS y Linux).
const isMain = isEntrypoint(import.meta.url);
if (isMain) {
  runAll()
    .then((summary) => {
      const failed = summary.some((s) => s.status === 'error');
      process.exit(failed ? 1 : 0);
    })
    .catch((e) => {
      log.error('Orchestrator falló', e);
      process.exit(1);
    });
}
