import { createClient, type SupabaseClient } from '@supabase/supabase-js';
// Import normal, NO dinámico: con `createRequire` por un lado y `await import`
// por otro se cargaban dos instancias del módulo y el relleno no se veía.
import { clienteDemo } from '../server/demo/cliente-falso.js';
import { env } from './env.js';
import { fetchConLimite } from './fetch-con-limite.js';
import { createLogger } from './logger.js';
import {
  InmuebleSchema,
  RentalListingSchema,
  isReasonableInmueble,
  isReasonableRental,
  type Inmueble,
  type RentalListing,
  type ScrapingRunResult,
  type ScrapingRunStatus,
} from './types.js';

const log = createLogger('supabase');

/** ¿Estamos enseñando el Radar con un volcado local, sin tocar la base? */
export const MODO_DEMO = env.RADAR_DEMO_DATOS === '1';

function nuevoCliente(): SupabaseClient {
  return createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    db: { schema: 'public' },
    global: { fetch: fetchConLimite(env.RADAR_SUPABASE_LIMITE_MS, 'Supabase') },
  });
}

/** ¿La demo deja elegir quién mira, con cuentas inventadas? Ver `server/demo/personas.ts`. */
export const DEMO_ELIGE_QUIEN = MODO_DEMO && env.RADAR_DEMO_QUIEN === 'elegir';

/**
 * El cliente de la demo se construye UNA vez y se comparte, igual que el real.
 *
 * El volcado se lee del disco al arrancar —no por petición— porque son unos
 * megas y releerlos en cada consulta convertiría una demo fluida en una lenta.
 * La carga va perezosa para que el import de este módulo no lea archivos en
 * los procesos que no están en modo demo.
 */
/**
 * Cliente Supabase con service_role key.
 * NUNCA exponer al frontend; este código corre en backend (cron en Railway).
 */
export const supabase: SupabaseClient = MODO_DEMO ? (clienteDemo as SupabaseClient) : nuevoCliente();

/**
 * Cliente SEPARADO para comprobar de quién es un token (`getUser(token)`).
 *
 * Solo eso, que no guarda nada dentro. Para entrar o renovar está
 * `clienteDeSesion`: esas dos operaciones SÍ dejan la sesión fijada en el cliente
 * que las hace.
 */
export const authClient: SupabaseClient = MODO_DEMO ? (clienteDemo as SupabaseClient) : nuevoCliente();

/**
 * Un cliente NUEVO por cada inicio o renovación de sesión. Nunca uno compartido.
 *
 * El cliente de Supabase está hecho para el navegador de UNA persona: guarda
 * dentro la última sesión y solo admite una renovación en vuelo. Compartido entre
 * peticiones del servidor hace dos cosas graves:
 *  · si dos personas renuevan a la vez, entrega a la segunda la sesión de la
 *    primera, y con ella su cuenta;
 *  · al renovar a uno canjea también el token, de un solo uso, de quien hubiera
 *    entrado antes, y a esa persona la echa fuera.
 *
 * Y en el cliente de DATOS sería peor: todas las consultas pasarían a correr como
 * ese usuario (con RLS → 0 filas).
 */
export const clienteDeSesion = (): SupabaseClient =>
  (MODO_DEMO ? (clienteDemo as SupabaseClient) : nuevoCliente());

/**
 * Cuántas fotos de la galería se guardan.
 *
 * El parser de FincaRaíz y los de banco guardan hasta 20 URLs por inmueble. Esa
 * columna es el 88 % de la tabla —653 MB de los 743 que ocupaba el catálogo
 * completo, y `images` sola era 347— y la ficha enseña un carrusel, no las
 * veinte de golpe. Con seis sigue siendo una galería.
 *
 * Va aquí, al escribir, y no al leer, por la misma razón que
 * `soloLoQueUsaElArriendo`: el coste está en el disco. Y sobre todo para que
 * no se deshaga solo: las 92.811 filas que se restauraron el 20/10/2026 se
 * guardaron recortadas, y sin esto el siguiente pase del scraper las volvería a
 * inflar a veinte una por una, en silencio, hasta reventar la cuota otra vez
 * —que es exactamente lo que acababa de pasar—.
 *
 * `image_url` (la portada, que es lo único que usa el listado) no se toca.
 */
const FOTOS_QUE_SE_GUARDAN = 6;

function recortarGaleria(features: Record<string, unknown> | null | undefined): Record<string, unknown> | null | undefined {
  if (!features || !Array.isArray(features.images) || features.images.length <= FOTOS_QUE_SE_GUARDAN) {
    return features;
  }
  const images = features.images.slice(0, FOTOS_QUE_SE_GUARDAN);
  return { ...features, images, image_count: images.length };
}

/**
 * Upsert idempotente de inmuebles. Valida con zod antes de mandar a Supabase.
 *
 * Conflict key: (country_code, source, source_id) — definido en el schema.
 * Si la propiedad ya existe, actualiza precio/área/features y bumpea updated_at.
 *
 * @returns { inserted, updated, invalid } counts
 */
export async function upsertInmuebles(items: unknown[]): Promise<{
  inserted: number;
  updated: number;
  invalid: number;
  errors: Array<{ index: number; message: string }>;
}> {
  const errors: Array<{ index: number; message: string }> = [];
  const valid: Inmueble[] = [];

  items.forEach((raw, i) => {
    const parsed = InmuebleSchema.safeParse(raw);
    if (parsed.success) {
      valid.push(parsed.data);
    } else {
      errors.push({ index: i, message: parsed.error.issues.map((iss) => `${iss.path.join('.')}: ${iss.message}`).join('; ') });
    }
  });

  if (valid.length === 0) {
    return { inserted: 0, updated: 0, invalid: errors.length, errors };
  }

  // ⭐ Filtro de outliers: descarta inmuebles con datos absurdos
  // (price < 30M, area_m2 < 5m², area_m2 > 100k m² — típicamente errores de parsing de PDFs)
  const reasonable = valid.filter(isReasonableInmueble);
  const outliersDropped = valid.length - reasonable.length;
  if (outliersDropped > 0) {
    log.warn(`Outliers: descartados ${outliersDropped} registros con price/area absurdos`);
  }

  if (reasonable.length === 0) {
    return { inserted: 0, updated: 0, invalid: errors.length + outliersDropped, errors };
  }

  // ⭐ Dedup por (country_code, source, source_id) — Supabase upsert no permite
  // tocar la misma fila dos veces en el mismo statement. Si el scraper genera
  // duplicados (común con hash MD5 de PDFs cuando los campos están vacíos),
  // nos quedamos con la última instancia (más fresca).
  const deduped = new Map<string, Inmueble>();
  for (const v of reasonable) {
    const key = `${v.country_code}|${v.source}|${v.source_id}`;
    deduped.set(key, v);
  }
  const dedupedItems = [...deduped.values()];
  const dropped = reasonable.length - dedupedItems.length;
  if (dropped > 0) {
    log.warn(`Dedup: descartados ${dropped} duplicados en batch (mismo source_id)`);
  }

  // ⭐ Lifecycle tracking: en cada upsert refrescamos last_seen_at y reseteamos
  // times_missed. Si el inmueble había sido marcado como inactivo, vuelve activo
  // (cuando el portal lo "revive" — caso real con remates declarados desiertos
  // que reaparecen con nueva fecha, o inmuebles bancarios que vuelven a salir).
  const nowISO = new Date().toISOString();
  const enriched = dedupedItems.map((it) => ({
    ...it,
    features: recortarGaleria(it.features as Record<string, unknown> | null | undefined),
    last_seen_at: nowISO,
    times_missed: 0,
    is_active: true,
  }));

  // Supabase v2: upsert con onConflict por la constraint compuesta.
  const { data, error, count } = await supabase
    .from('inmuebles')
    .upsert(enriched, {
      onConflict: 'country_code,source,source_id',
      ignoreDuplicates: false,
      count: 'exact',
    })
    .select('id, source, source_id');

  if (error) {
    log.error('Upsert falló', error);
    return {
      inserted: 0,
      updated: 0,
      invalid: errors.length,
      errors: [...errors, { index: -1, message: error.message }],
    };
  }

  // Supabase no distingue insert vs update en el response; reportamos total tocado.
  const touched = data?.length ?? count ?? 0;
  log.info(`Upsert OK: ${touched} filas tocadas, ${errors.length} inválidas`);

  return {
    inserted: touched,
    updated: 0, // No diferenciable sin query adicional; agrupado en `inserted`.
    invalid: errors.length,
    errors,
  };
}

/**
 * Upsert idempotente del inventario mensual de arriendos. La tabla y la
 * validación son deliberadamente distintas de `inmuebles`: mezclar ambos
 * precios contaminaría tanto el precio/m² de venta como el índice CRECE.
 */
/**
 * Las ÚNICAS claves de `features` que alguien llega a leer en un arriendo.
 *
 * El parser de FincaRaíz construye un `features` de 28 claves y lo mismo sirve
 * para un inmueble en venta —donde la ficha enseña la descripción, las fotos y
 * las amenidades— que para un arriendo, donde NO se enseña nada: un arriendo
 * solo existe para calcular la mediana del canon de la zona. El motor lee seis
 * claves (`engine/rental-comparables.ts`, la proyección `COLS`) y nadie más
 * toca esa columna.
 *
 * Las otras 22 —`description`, `images`, `amenities`, `title`, el bloque del
 * portal— se guardaban igual, y el 10 de octubre de 2026 pasaron la factura:
 * `rental_listings` ocupaba 362 MB, de los que 229 MB eran TOAST (el JSONB
 * fuera de línea) de datos que nunca se leen. Con la base entera en 1,31 GB,
 * eso era el 17 % del total tirado.
 *
 * Se recorta aquí, al escribir, y no al leer: el coste está en el disco.
 */
const CLAVES_DE_ARRIENDO = ['lat', 'lng', 'bedrooms', 'garages', 'neighborhood', 'is_project'] as const;

function soloLoQueUsaElArriendo(features: Record<string, unknown>): Record<string, unknown> {
  const recortado: Record<string, unknown> = {};
  for (const clave of CLAVES_DE_ARRIENDO) {
    if (features[clave] !== undefined && features[clave] !== null) recortado[clave] = features[clave];
  }
  return recortado;
}

export async function upsertRentalListings(items: unknown[]): Promise<{
  inserted: number;
  updated: number;
  invalid: number;
  errors: Array<{ index: number; message: string }>;
}> {
  const errors: Array<{ index: number; message: string }> = [];
  const valid: RentalListing[] = [];

  items.forEach((raw, i) => {
    const parsed = RentalListingSchema.safeParse(raw);
    if (parsed.success) valid.push(parsed.data);
    else {
      errors.push({
        index: i,
        message: parsed.error.issues.map((iss) => `${iss.path.join('.')}: ${iss.message}`).join('; '),
      });
    }
  });

  const reasonable = valid.filter(isReasonableRental);
  const outliersDropped = valid.length - reasonable.length;
  const deduped = new Map<string, RentalListing>();
  for (const item of reasonable) {
    deduped.set(`${item.country_code}|${item.source}|${item.source_id}`, item);
  }
  const nowISO = new Date().toISOString();
  const enriched = [...deduped.values()].map((item) => ({
    ...item,
    features: soloLoQueUsaElArriendo(item.features),
    last_seen_at: nowISO,
    times_missed: 0,
    is_active: true,
    deactivated_at: null,
  }));

  if (enriched.length === 0) {
    return { inserted: 0, updated: 0, invalid: errors.length + outliersDropped, errors };
  }
  if (outliersDropped > 0) {
    log.warn(`Arriendos: descartados ${outliersDropped} cánones/áreas fuera de rango`);
  }

  const { data, error, count } = await supabase
    .from('rental_listings')
    .upsert(enriched, {
      onConflict: 'country_code,source,source_id',
      ignoreDuplicates: false,
      count: 'exact',
    })
    .select('id, source, source_id');

  if (error) {
    log.error('Upsert de arriendos falló', error);
    return {
      inserted: 0,
      updated: 0,
      invalid: errors.length + outliersDropped,
      errors: [...errors, { index: -1, message: error.message }],
    };
  }

  const touched = data?.length ?? count ?? 0;
  log.info(`Upsert arriendos OK: ${touched} filas tocadas`);
  return {
    inserted: touched,
    updated: 0,
    invalid: errors.length + outliersDropped,
    errors,
  };
}

/**
 * Lifecycle: tras un scrape COMPLETO de una fuente, marca como "missed"
 * los inmuebles de esa fuente que no se vieron en este run, y desactiva
 * los que ya pasaron el threshold (default 2 runs sin verse).
 *
 * IMPORTANTE: llamar SOLO tras runs completos. Si limitaste el scrape
 * (--max, --city, etc.) NO llames esto o marcarías como missed cosas válidas.
 *
 * @param source Ej. 'davivienda'
 * @param country Ej. 'CO'
 * @param runStartISO Timestamp ISO del inicio del run (cualquier last_seen_at < esto es "no visto")
 * @param threshold N° de runs consecutivos sin ver para desactivar. Default: 2.
 */
export async function markStaleInmuebles(
  source: string,
  country: string,
  runStartISO: string,
  threshold = 2,
): Promise<{ incremented: number; deactivated: number }> {
  const { data, error } = await supabase.rpc('mark_stale_inmuebles', {
    p_source: source,
    p_country: country,
    p_run_start: runStartISO,
    p_threshold: threshold,
  });

  if (error) {
    log.error(`markStaleInmuebles(${source}): ${error.message}`);
    return { incremented: 0, deactivated: 0 };
  }

  const row = Array.isArray(data) ? data[0] : data;
  const incremented = Number(row?.incremented ?? 0);
  const deactivated = Number(row?.deactivated ?? 0);
  if (incremented > 0 || deactivated > 0) {
    log.info(`Lifecycle ${source}: +${incremented} missed, ${deactivated} desactivados`);
  }
  return { incremented, deactivated };
}

export async function markStaleRentalListings(
  source: string,
  country: string,
  runStartISO: string,
  threshold = 2,
): Promise<{ incremented: number; deactivated: number }> {
  const { data, error } = await supabase.rpc('mark_stale_rental_listings', {
    p_source: source,
    p_country: country,
    p_run_start: runStartISO,
    p_threshold: threshold,
  });
  if (error) {
    log.error(`markStaleRentalListings(${source}): ${error.message}`);
    return { incremented: 0, deactivated: 0 };
  }
  const row = Array.isArray(data) ? data[0] : data;
  return {
    incremented: Number(row?.incremented ?? 0),
    deactivated: Number(row?.deactivated ?? 0),
  };
}

/**
 * Fichas que borra cada llamada. Borrar una arrastra sus fotos y su historial, y la base
 * corta cualquier orden del servidor a los 30 s: la limpieza anterior lo intentaba todo
 * de una vez y no llegó a borrar nada.
 */
const TANDA_DE_LIMPIEZA = 1_000;

/**
 * Borra las fichas y los arriendos que su fuente lleva `dias` sin enseñar. Devuelve cuántos.
 *
 * Hace falta porque desactivar no libera espacio: la base pasó de 402 MB a 1.033 en un
 * mes y Supabase puso el proyecto en solo lectura. Qué se puede borrar y qué no lo decide
 * la función de la base (`20261227000002_limpieza_por_fuente.sql`). Lanza si algo falla,
 * para que quede a la vista y no en un registro que nadie mira.
 */
export async function purgarNoVistos(dias: number): Promise<number> {
  let borrados = 0;
  for (;;) {
    const { data, error } = await supabase.rpc('purgar_no_vistos', { p_days: dias, p_max: TANDA_DE_LIMPIEZA });
    if (error) throw new Error(`limpieza parada tras borrar ${borrados}: ${error.message}`);
    const tanda = Number(data) || 0;
    borrados += tanda;
    if (tanda < TANDA_DE_LIMPIEZA) return borrados;
  }
}

/**
 * Registra un run de scraper. Devuelve el id del log para cerrarlo al final.
 */
export async function startScrapingLog(source: string, countryCode = env.DEFAULT_COUNTRY_CODE): Promise<number | null> {
  const { data, error } = await supabase
    .from('scraping_logs')
    .insert({
      country_code: countryCode,
      source,
      status: 'running' as ScrapingRunStatus,
    })
    .select('id')
    .single();

  if (error) {
    log.error(`No se pudo crear scraping_log para ${source}`, error);
    return null;
  }
  return data?.id ?? null;
}

/**
 * Cierra un run de scraper con resultado final.
 */
export async function finishScrapingLog(
  id: number | null,
  status: ScrapingRunStatus,
  result: ScrapingRunResult,
): Promise<void> {
  if (id == null) return;
  const { error } = await supabase
    .from('scraping_logs')
    .update({
      status,
      finished_at: new Date().toISOString(),
      records_found: result.records_found,
      records_inserted: result.records_inserted,
      records_updated: result.records_updated,
      errors: result.errors,
      meta: result.meta ?? {},
    })
    .eq('id', id);

  if (error) log.error(`No se pudo cerrar scraping_log #${id}`, error);
}
