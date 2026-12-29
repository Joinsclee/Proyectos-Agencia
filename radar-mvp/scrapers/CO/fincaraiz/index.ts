/**
 * Scraper FincaRaíz (Fuente C — portal abierto).
 *
 * Descubrimiento clave: FincaRaíz es Next.js y sirve TODAS las propiedades
 * embebidas en `<script id="__NEXT_DATA__">` (SSR). No hace falta browser,
 * ni Apify, ni Firecrawl: basta `fetch()` del HTML + parseo del JSON.
 *   Ruta: props.pageProps.fetchResult.searchFast.{data, paginatorInfo}
 *   Cada propiedad = 127 campos (precio exacto, m2, estrato, lat/lng, ...).
 *
 * Pipeline:
 *   1. Carga zonas activas de radar_zonas_monitoreadas.
 *   2. Lee varias zonas a la vez, cada una hasta min(lastPage, max_pages) (`descarga.ts`).
 *   3. Mapea → Inmueble (source='fincaraiz'), filtra por elegibilidad de zona.
 *   4. Mientras descarga, guarda por grupos en `inmuebles` (`lib/cola-de-guardado.ts`).
 *
 * Estrategia de zonas: scrape a nivel BARRIO (radar_zonas_monitoreadas con
 * neighborhood_slug). El SSR por barrio devuelve un set homogéneo y pequeño
 * (≤ ~600 avisos), así las comparables son realmente comparables. A nivel
 * ciudad serían 10.754 apts dominados por El Poblado (estrato 6), inútiles.
 * Guardamos TODO el baseline (no filtramos por elegibilidad acá); el motor de
 * comparables y el dashboard aplican el segmento después, matcheando además
 * por radio geográfico (lat/lng viene geocodificado en cada aviso).
 *
 * Uso:
 *   tsx scrapers/CO/fincaraiz/index.ts                 # todas las zonas activas
 *   tsx scrapers/CO/fincaraiz/index.ts --zona=robledo  # solo un barrio (o --city=)
 *   tsx scrapers/CO/fincaraiz/index.ts --max-pages=3   # límite de páginas (debug)
 *   tsx scrapers/CO/fincaraiz/index.ts --dry           # no escribe a DB
 */
import 'dotenv/config';
import { crearColaDeGuardado, type RitmoDeGuardado } from '../../../lib/cola-de-guardado.js';
import { isEntrypoint } from '../../../lib/is-main.js';
import { crearLimite, type Limite } from '../../../lib/limite.js';
import { createLogger } from '../../../lib/logger.js';
import {
  upsertInmuebles,
  upsertRentalListings,
  markStaleInmuebles,
  markStaleRentalListings,
  startScrapingLog,
  finishScrapingLog,
} from '../../../lib/supabase.js';
import {
  isReasonableRental,
  type Inmueble,
  type RentalListing,
} from '../../../lib/types.js';
import { crearDescarga, type Descarga, type RitmoDeDescarga } from './descarga.js';
import { loadActiveZonas, zonaLabel, type RadarZona } from './zonas.js';
import { mapFincaRaiz, mapFincaRaizRental, isEligible, type FincaRaizRaw } from './parser.js';

const log = createLogger('fincaraiz');

const BASE = 'https://www.fincaraiz.com.co';
const SOURCE = 'fincaraiz';
const COUNTRY = 'CO';
const AVISOS_POR_GRUPO = 210; // lo que traen diez páginas
const PAGINAS_A_LA_VEZ = 10; // entre todas las zonas (16 validado seguro; 10 = cortés)
/** Las páginas de una zona se piden seguidas: el portal las reordena, y con pausas largas se saltarían avisos. */
const ZONAS_A_LA_VEZ = 4;

interface Opts {
  slug?: string; // filtra por neighborhood_slug o city_slug
  maxPages?: number;
  dry?: boolean;
  operation?: 'venta' | 'arriendo';
  /** Esperas y repeticiones. Las pruebas las quitan. */
  ritmo?: { descarga?: RitmoDeDescarga; guardado?: RitmoDeGuardado };
}

function parseArgs(): Opts {
  const o: Opts = {};
  for (const a of process.argv.slice(2)) {
    if (a.startsWith('--zona=')) o.slug = a.split('=')[1];
    else if (a.startsWith('--city=')) o.slug = a.split('=')[1];
    else if (a.startsWith('--max-pages=')) o.maxPages = Number(a.split('=')[1]);
    else if (a === '--rentals' || a === '--operation=arriendo') o.operation = 'arriendo';
    else if (a === '--operation=venta') o.operation = 'venta';
    else if (a === '--dry') o.dry = true;
  }
  return o;
}

function zoneUrl(z: RadarZona, page: number): string {
  // /{op}/{tipo}/{barrio?}/{ciudad}/{depto}[/paginaN]
  const segs = [z.operation, z.property_type, z.neighborhood_slug, z.city_slug, z.dept_slug].filter(Boolean);
  const path = `/${segs.join('/')}`;
  return page <= 1 ? `${BASE}${path}` : `${BASE}${path}/pagina${page}`;
}

interface ZoneStats {
  zona: string;
  pages: number;
  seen: number;
  eligible: number;
  rejected: number;
  failed_pages: number;
  total_portal: number;
  completed: boolean; // alcanzó lastPage (no quedó capado por max_pages)
}

/**
 * El lifecycle solo es seguro cuando se observaron todas las zonas y páginas.
 * Un fallo parcial no significa que el aviso desapareció del portal.
 *
 * ── Qué cuenta como fallo, y qué no ──
 *
 * Antes bastaba UN error de cualquier clase para no marcar nada. Y como cada
 * corrida trae decenas de avisos con datos malos —«area_m2: Number must be
 * greater than 0» es el más común—, la condición no se cumplía nunca. Efecto
 * medido: la última desactivación por ausencia fue el 9 de julio, ninguna de las
 * 131.084 fichas activas tiene `times_missed >= 1`, y el inventario solo crece
 * aunque la corrida más reciente encontrara 110.609 avisos, veinte mil menos de
 * los que hay guardados. Es decir: el catálogo acumula avisos que el portal ya
 * no publica, y el único mecanismo que los limpiaba llevaba un mes parado.
 *
 * La confusión estaba en tratar igual dos cosas distintas:
 *
 *  · Un fallo de COBERTURA —una página que no cargó, una zona que reventó— sí
 *    invalida el lifecycle: no viste todo el inventario, así que no puedes
 *    concluir que lo que falta desapareció.
 *  · Un aviso concreto RECHAZADO por datos inválidos no invalida nada. Lo viste;
 *    simplemente no lo guardaste. La cobertura fue completa igual.
 *
 * Lo que de verdad garantiza la cobertura ya se comprueba aparte: que estén
 * todas las zonas pedidas y que cada una llegara hasta su última página.
 */
export function canMarkSourceStale(
  requestedZones: number,
  stats: Array<Pick<ZoneStats, 'completed'>>,
  erroresDeCobertura: number,
  scopedRun: boolean,
  dryRun: boolean,
): boolean {
  return !scopedRun
    && !dryRun
    && erroresDeCobertura === 0
    && stats.length === requestedZones
    && stats.every((item) => item.completed);
}

/** Una carga sana pierde, como mucho, 2 páginas de 5.200 (de septiembre a diciembre de 2026). */
const PAGINAS_CAIDAS_MAXIMO = 0.05;

/**
 * ¿Quedó a medias? Una zona de la que no se leyó nada, o demasiadas páginas caídas en total: si el portal
 * bloquea desde la segunda, todas las zonas leen la primera y ninguna parece faltar.
 */
export function quedoAMedias(stats: Array<Pick<ZoneStats, 'pages' | 'failed_pages'>>): boolean {
  const suma = (campo: 'pages' | 'failed_pages') => stats.reduce((total, zona) => total + zona[campo], 0);
  const caidas = suma('failed_pages');
  return stats.some((zona) => zona.pages === 0 && zona.failed_pages > 0)
    || caidas > (suma('pages') + caidas) * PAGINAS_CAIDAS_MAXIMO;
}

/**
 * Separa los errores que hablan de la corrida de los que hablan de un aviso.
 *
 * Un error de validación nombra el campo que falló (`area_m2`, `price`…) o dice
 * explícitamente que el registro se descartó. Todo lo demás —timeouts, HTTP,
 * fallos de red o de parseo de una página entera— se considera de cobertura, que
 * es el lado prudente: ante la duda, no se desactiva nada.
 */
const VALIDACION = /(^|\W)(area_m2|price|precio|currency|type|city|source_id|stratum|bedrooms|bathrooms)\b|Number must be|Required|Invalid|inválid|descartad/i;

export function esErrorDeValidacion(mensaje: string): boolean {
  return VALIDACION.test(mensaje);
}

/** `index: -1` es un grupo entero sin guardar: aunque la base hable de un valor inválido, son 210 avisos. */
export const contarErroresDeCobertura = (errores: Array<{ message?: string; index?: number }>): number =>
  errores.filter((e) => e?.index === -1 || !esErrorDeValidacion(String(e?.message ?? ''))).length;

type Operacion = 'venta' | 'arriendo';
type Item = Inmueble | RentalListing;
/** Un aviso y el puesto en la lista de la zona donde se leyó. */
interface Leido { item: Item; zona: number }
interface ErrorDeCarga { message: string; index?: number }

interface LecturaDeZonas {
  operation: Operacion;
  descarga: Descarga;
  limitePaginas: Limite;
  /** Tope de páginas pedido por línea de comandos: manda sobre el de la zona. */
  maxPages?: number;
  /** Se cumple cuando hay sitio para más avisos sin guardar. */
  sitio: () => Promise<void>;
  recibir: (items: Item[]) => void;
  errors: ErrorDeCarga[];
}

/** Lee una zona. La primera página dice cuántas hay; las demás van a la vez, hasta el límite común. */
async function leerZona(z: RadarZona, lectura: LecturaDeZonas): Promise<ZoneStats> {
  const { operation, descarga, limitePaginas, sitio, recibir, errors } = lectura;
  // hardCap: tope de seguridad. maxPages (CLI) manda; si la zona trae
  // max_pages<=0 se interpreta "auto" = paginar hasta lastPage (city-deep).
  const cliCap = lectura.maxPages && lectura.maxPages > 0 ? lectura.maxPages : null;
  const zoneCap = z.max_pages && z.max_pages > 0 ? z.max_pages : null;
  const hardCap = cliCap ?? zoneCap ?? Infinity;
  const label = zonaLabel(z);
  log.info(`▸ ${label} · ${z.operation}/${z.property_type} (tope ${hardCap === Infinity ? 'auto' : hardCap} págs)`);
  const st: ZoneStats = {
    zona: label, pages: 0, seen: 0, eligible: 0, rejected: 0, failed_pages: 0, total_portal: 0, completed: false,
  };

  const ingest = (data: FincaRaizRaw[]) => {
    st.seen += data.length;
    const utiles: Item[] = [];
    for (const raw of data) {
      const it = operation === 'arriendo'
        ? mapFincaRaizRental(raw, z)
        : mapFincaRaiz(raw, z);
      if (!it) continue;
      if (operation === 'arriendo' && !isReasonableRental(it as RentalListing)) {
        st.rejected++;
        continue;
      }
      // En venta guardamos todo el baseline; isEligible solo cuenta para el
      // reporte. En arriendo sí excluimos cánones/áreas absurdos antes de guardar.
      if (operation === 'arriendo' || isEligible(it as Inmueble, z)) st.eligible++;
      utiles.push(it);
    }
    recibir(utiles);
  };

  const pedir = (numero: number) => limitePaginas(async () => {
    await sitio();
    return descarga.pagina(zoneUrl(z, numero), numero);
  });
  const perdida = (numero: number) => {
    st.failed_pages++;
    errors.push({ message: `${label} pagina ${numero} no disponible` });
  };

  const first = await pedir(1);
  if (first.estado === 'lugar-desconocido') {
    // Guardar lo que enseña etiquetó 12.900 avisos de otras ciudades como «vereda vanguardia».
    errors.push({ message: `${label}: el portal no conoce este lugar, no se lee` });
    log.error(`  ${label}: el portal no conoce este lugar y enseña el país entero. Salto la zona.`);
    return st;
  }
  if (first.estado === 'caida') {
    perdida(1);
    return st;
  }
  st.total_portal = first.total;
  if (first.data.length === 0) {
    log.warn(`  ${label}: 0 avisos en el portal. Salto la zona.`);
    return st;
  }
  ingest(first.data);
  st.pages = 1;

  const limit = Math.min(first.lastPage, hardCap);
  await Promise.all(Array.from({ length: Math.max(limit - 1, 0) }, async (_, i) => {
    const numero = i + 2;
    const leida = await pedir(numero);
    if (leida.estado !== 'leida') {
      perdida(numero);
      return;
    }
    ingest(leida.data);
    st.pages = Math.max(st.pages, numero);
  }));

  st.completed = st.failed_pages === 0 && limit >= first.lastPage;
  log.info(
    `  ${label}: ${st.seen} avisos (${st.eligible} utilizables`
    + `${st.rejected ? `; ${st.rejected} fuera de rango` : ''}; portal: ${st.total_portal}; `
    + `${st.completed ? 'completo' : 'parcial'})`,
  );
  return st;
}

async function runOperation(operation: Operacion, opts: Opts) {
  const runStartISO = new Date().toISOString();
  const zonas = await loadActiveZonas(opts.slug, operation);
  if (zonas.length === 0) {
    log.warn('No hay zonas activas que coincidan. Nada que hacer.');
    return { records_found: 0, records_inserted: 0, errors: [] };
  }

  const modeLabel = operation === 'arriendo' ? 'arriendos' : 'ventas';
  log.info(`${modeLabel}: zonas a procesar: ${zonas.map(zonaLabel).join(', ')}${opts.dry ? ' (DRY)' : ''}`);
  const logId = opts.dry ? null : await startScrapingLog(
    operation === 'arriendo' ? 'fincaraiz-arriendo' : SOURCE,
    COUNTRY,
  );

  // Un aviso puede salir en dos ciudades vecinas. Se queda en la última de la lista, acabe
  // cuando acabe cada una: si no, cambiaría de ciudad de una carga a otra.
  const ultimaZona = new Map<string, number>();
  const cola = crearColaDeGuardado<Leido>(async (grupo) => {
    const propios = grupo.filter(({ item, zona }) => ultimaZona.get(item.source_id) === zona).map(({ item }) => item);
    const deOtraZona = grupo.length - propios.length;
    if (propios.length === 0) return { inserted: deOtraZona, errors: [] };
    const r = operation === 'arriendo' ? await upsertRentalListings(propios) : await upsertInmuebles(propios);
    log.info(`  ⤓ guardados ${r.inserted + deOtraZona} de ${grupo.length}`);
    return { ...r, inserted: r.inserted + deOtraZona };
  }, opts.ritmo?.guardado);
  let sueltos: Leido[] = [];
  const guardarSueltos = (minimo: number) => {
    while (sueltos.length >= minimo && sueltos.length > 0) {
      if (!opts.dry) cola.meter(sueltos.slice(0, AVISOS_POR_GRUPO));
      sueltos = sueltos.slice(AVISOS_POR_GRUPO);
    }
  };

  const errors: ErrorDeCarga[] = [];
  const lectura: Omit<LecturaDeZonas, 'recibir'> = {
    operation,
    descarga: crearDescarga(opts.ritmo?.descarga),
    limitePaginas: crearLimite(PAGINAS_A_LA_VEZ),
    maxPages: opts.maxPages,
    sitio: cola.sitio,
    errors,
  };
  const recibirDe = (zona: number) => (items: Item[]): void => {
    for (const { source_id } of items) ultimaZona.set(source_id, Math.max(ultimaZona.get(source_id) ?? 0, zona));
    sueltos = [...sueltos, ...items.map((item) => ({ item, zona }))];
    guardarSueltos(AVISOS_POR_GRUPO);
  };
  const limiteZonas = crearLimite(ZONAS_A_LA_VEZ);
  const stats = await Promise.all(zonas.map((z, i) => limiteZonas(() => leerZona(z, { ...lectura, recibir: recibirDe(i) })))).catch(async (causa: Error) => {
    errors.push({ message: `fatal: ${causa.message}` });
    await finishScrapingLog(logId, 'error', { records_found: 0, records_inserted: 0, records_updated: 0, errors, meta: { run_start: runStartISO } });
    throw causa;
  });

  guardarSueltos(1);
  const { guardados: totalInserted, errores: alGuardar, perdidos } = await cola.terminar();
  errors.push(...alGuardar);

  // Marcado de stale SOLO si el scrape fue completo para todas las zonas
  // (alcanzamos lastPage en cada una). Como muestreamos max_pages << lastPage,
  // normalmente NO completamos → no marcamos stale para evitar desactivar
  // listings que solo se movieron de página. El historial de precios + last_seen_at
  // siguen reflejando frescura.
  // Solo los errores de COBERTURA bloquean el lifecycle. Los de validación por
  // aviso no dicen nada sobre si el resto del inventario sigue publicado.
  const erroresDeCobertura = contarErroresDeCobertura(errors);
  if (errors.length !== erroresDeCobertura) {
    log.info(`Errores: ${errors.length} en total · ${erroresDeCobertura} de cobertura `
      + `(${errors.length - erroresDeCobertura} son avisos rechazados por datos inválidos, no bloquean el lifecycle)`);
  }
  const fullRun = canMarkSourceStale(
    zonas.length,
    stats,
    erroresDeCobertura,
    Boolean(opts.slug || opts.maxPages),
    Boolean(opts.dry),
  );
  let inactivated = 0;
  let sinBajas = false;
  if (fullRun) {
    try {
      const r = operation === 'arriendo'
        ? await markStaleRentalListings(SOURCE, COUNTRY, runStartISO)
        : await markStaleInmuebles(SOURCE, COUNTRY, runStartISO);
      inactivated = r.deactivated;
    } catch (causa) {
      // Lo que entró vale; lo que falta es retirar lo que el portal ya no publica, y se dice.
      sinBajas = true;
      errors.push({ message: causa instanceof Error ? causa.message : String(causa) });
    }
  } else if (!opts.dry) {
    log.info('Scrape por muestreo (no completo) → se omite marcado de stale.');
  }

  const totalSeen = stats.reduce((a, s) => a + s.seen, 0);
  const totalEligible = stats.reduce((a, s) => a + s.eligible, 0);
  const totalRejected = stats.reduce((a, s) => a + s.rejected, 0);

  if (!opts.dry) {
    await finishScrapingLog(logId, errors.length === 0 ? 'success' : 'partial', {
      records_found: totalSeen,
      records_inserted: totalInserted,
      records_updated: 0,
      errors,
      meta: {
        run_start: runStartISO,
        zonas: stats,
        eligible: totalEligible,
        rejected: totalRejected,
        inactivated,
        full_run: fullRun,
      },
    });
  }

  log.info(
    `✅ FincaRaíz ${modeLabel}: ${totalSeen} avisos (${totalEligible} utilizables`
    + `${totalRejected ? `; ${totalRejected} fuera de rango` : ''}) · ${totalInserted} filas`
    + `${opts.dry ? ' (DRY, no escrito)' : ''}`,
  );
  return {
    records_found: totalSeen, records_inserted: totalInserted, records_eligible: totalEligible, errors,
    incompleta: sinBajas || perdidos > 0 || quedoAMedias(stats),
  };
}

export async function run(opts: Opts = parseArgs()) {
  return runOperation('venta', opts);
}

export async function runRentals(opts: Opts = parseArgs()) {
  return runOperation('arriendo', opts);
}

if (isEntrypoint(import.meta.url)) {
  const opts = parseArgs();
  (opts.operation === 'arriendo' ? runRentals(opts) : run(opts))
    .then((r) => {
      log.info('Done', r);
      process.exit(0);
    })
    .catch((e) => {
      log.error('Failed', e);
      process.exit(1);
    });
}
