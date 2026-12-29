/**
 * Recomendador de oportunidades en la MISMA ZONA.
 *
 * Tras analizar una propiedad, sugiere OTRAS propiedades de su ciudad con mejor
 * (o comparable) oportunidad de inversión, cruzando las tres fuentes:
 *   - Portal (FincaRaíz): listados que el motor marcó como oportunidad (bajo mercado).
 *   - Bancos: inmuebles de banco marcados oportunidad.
 *   - Remates: avisos con avalúo+postura y audiencia futura (descuento de subasta).
 *
 * Métrica común = "% por debajo de una referencia":
 *   - portal/banco → discount_pct del motor (% bajo el asking-mediano del mercado).
 *   - remate       → (1 − postura/avalúo)·100 (% bajo el avalúo oficial).
 * No son idénticas (se etiqueta cada una), pero ambas miden margen de entrada y
 * permiten un ranking honesto. Se prioriza el MISMO tipo y luego el mayor descuento.
 */
import { supabase } from '../lib/supabase.js';
import { BANK_SOURCES } from '../lib/types.js';
import { haversineKm } from '../engine/stats.js';
import { esPlausible } from '../engine/plausibilidad.js';
import { normCity } from '../engine/zone-comps.js';
import { hoyEnBogota } from './metricas.js';
import { esHojaDeBanco, fotoDeLaHoja } from './acceso.js';

export type RecKind = 'portal' | 'banco' | 'remate';

/** Con la forma de una ficha del listado: `RadarTarjetas.tarjeta` la pinta igual que a las demás. */
export interface Rec {
  kind: RecKind;
  id: string;
  type: string | null;
  city: string | null;
  zone: string | null;
  area_m2: number | null;
  /** Solo lo que se lee en una tarjeta: habitaciones, baños, garajes y estrato. */
  features: Record<string, unknown>;
  crece_tier: string | null;
  cascada_nivel: string | null;
  minimum_bid: number | null;
  appraisal_value: number | null;
  auction_date: string | null;
  cuota_parte: number | null;
  price: number | null;       // banco/portal: precio · remate: postura mínima
  reference: number | null;   // remate: avalúo (referencia de la métrica)
  discount_pct: number | null;
  metric_label: string;       // 'bajo mercado' | 'bajo avalúo'
  source: string | null;
  // Sin el enlace a la fuente, a propósito: entre las sugeridas hay fichas de pago y
  // esta lista sale en fichas que cualquiera puede abrir. Para verla se abre la suya.
  image: string | null;
  same_type: boolean;
  same_zone: boolean;         // mismo barrio (geo ≤ 2km o nombre de zona) que la analizada
  beats_current: boolean;     // ¿supera el descuento de la propiedad analizada?
}

const num = (v: unknown): number | null => {
  const n = typeof v === 'string' ? Number(v) : (v as number);
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
};


// Tope de sensatez: un asking-listing >60% bajo el mercado es casi siempre un
// error de datos del portal (área/precio mal cargado), no una oportunidad real.
// Filtrar evita recomendar "99% bajo mercado" y perder credibilidad.
const REC_MAX_DISCOUNT = 60;

/**
 * Primera imagen que se puede enseñar de un inmueble (features.images[] o columna).
 * La hoja del banco no cuenta: es contenido de la ficha, y esto es una sugerencia. Su foto recortada sí.
 */
export function imagenDeSugerencia(row: any): string | null {
  const galeria = Array.isArray(row.features?.images) ? row.features.images : [];
  return [...galeria, row.image_url]
    .map((imagen: any) => (imagen && typeof imagen === 'object' ? imagen.image ?? imagen.url : imagen))
    .find((url) => typeof url === 'string' && url !== '' && !esHojaDeBanco(url)) ?? fotoDeLaHoja(row);
}

/** Lo que tiene un remate y no un aviso, y al revés. */
const VACIA = {
  area_m2: null, features: {}, crece_tier: null, cascada_nivel: null,
  minimum_bid: null, appraisal_value: null, auction_date: null, cuota_parte: null,
};
const DE_LA_TARJETA = ['bedrooms', 'bathrooms', 'garages', 'stratum'] as const;
const loDeLaTarjeta = (features: Record<string, unknown> | null): Record<string, unknown> => (
  Object.fromEntries(DE_LA_TARJETA.filter((dato) => features?.[dato] != null).map((dato) => [dato, features?.[dato]])));

const SAME_ZONE_KM = 2; // radio para considerar "mismo barrio" por geo

export async function recommendInZone(opts: {
  excludeKind: RecKind;
  excludeId: string;
  city: string | null;
  type: string | null;
  zone?: string | null;          // barrio/zona de la propiedad analizada
  lat?: number | null;           // geo de la analizada (para "mismo barrio" por radio)
  lng?: number | null;
  minDiscount?: number;          // descuento de la propiedad analizada (para marcar "mejores")
  limit?: number;
}): Promise<Rec[]> {
  const { excludeId, type } = opts;
  const city = opts.city;
  if (!city) return [];
  const limit = opts.limit ?? 6;
  const minDisc = opts.minDiscount ?? 0;
  const aZone = opts.zone ? normCity(opts.zone) : null;
  const aLat = opts.lat ?? null;
  const aLng = opts.lng ?? null;
  // Pool amplio por fuente para que los del MISMO BARRIO afloren aunque no sean
  // los de mayor descuento de la ciudad; el ranking por proximidad los sube.
  const POOL_INM = 40;
  const POOL_REM = 24;

  // `area_m2` viaja solo para poder descartar los avisos cuyos datos no pueden ser
  // ciertos: recomendar una «oficina de 5 m²» junto a la ficha que el usuario está
  // leyendo la convierte en una sugerencia del Radar, no en un aviso más del
  // catálogo. Ver `engine/plausibilidad.ts`.
  const inmCols = 'id, type, city, zone, price, area_m2, discount_pct, crece_tier, cascada_nivel, source, image_url, features';

  const [bancos, portal, remates] = await Promise.all([
    supabase.from('inmuebles').select(inmCols)
      .eq('is_active', true).in('source', BANK_SOURCES as unknown as string[]).eq('city', city)
      .eq('is_opportunity', true).lte('discount_pct', REC_MAX_DISCOUNT)
      .order('discount_pct', { ascending: false, nullsFirst: false }).limit(POOL_INM),
    supabase.from('inmuebles').select(inmCols)
      .eq('is_active', true).eq('source', 'fincaraiz').eq('city', city)
      .or('features->>is_project.is.null,features->>is_project.eq.false')
      .eq('is_opportunity', true).lte('discount_pct', REC_MAX_DISCOUNT)
      .order('discount_pct', { ascending: false, nullsFirst: false }).limit(POOL_INM),
    supabase.from('remates')
      .select('id, property_type, city, department, minimum_bid, appraisal_value, minimum_bid_pct, auction_date, cuota_parte, source, image_url, features')
      .eq('is_active', true).eq('city', city).gte('auction_date', hoyEnBogota())
      .not('appraisal_value', 'is', null).not('minimum_bid', 'is', null)
      .order('minimum_bid_pct', { ascending: true, nullsFirst: false }).limit(POOL_REM),
  ]);

  // ¿La candidata está en el mismo barrio que la analizada? Geo (≤2km) o nombre de zona.
  const sameZone = (candZone: string | null, candLat: number | null, candLng: number | null): boolean => {
    if (aLat != null && aLng != null && candLat != null && candLng != null) {
      if (haversineKm(aLat, aLng, candLat, candLng) <= SAME_ZONE_KM) return true;
    }
    if (aZone && candZone && normCity(candZone) === aZone) return true;
    return false;
  };

  const recs: Rec[] = [];

  const pushInmueble = (kind: 'portal' | 'banco', rows: any[]) => {
    for (const r of rows ?? []) {
      if (r.id === excludeId) continue;
      if (!esPlausible({ type: r.type, area_m2: num(r.area_m2), price: num(r.price) })) continue;
      const d = num(r.discount_pct);
      if (d == null || d <= 0 || d > REC_MAX_DISCOUNT) continue;
      const zone = r.zone ?? (r.features?.neighborhood ?? null);
      recs.push({
        ...VACIA, kind, id: r.id, type: r.type, city: r.city, zone, area_m2: num(r.area_m2), features: loDeLaTarjeta(r.features),
        crece_tier: r.crece_tier ?? null, cascada_nivel: r.cascada_nivel ?? null,
        price: num(r.price), reference: num(r.features?.market?.market_ppm2),
        discount_pct: Math.round(d * 10) / 10, metric_label: 'bajo mercado',
        source: r.source, image: imagenDeSugerencia(r),
        same_type: !!type && r.type === type,
        same_zone: sameZone(zone, num(r.features?.lat), num(r.features?.lng)),
        beats_current: d >= minDisc,
      });
    }
  };
  pushInmueble('banco', bancos.data ?? []);
  pushInmueble('portal', portal.data ?? []);

  for (const r of remates.data ?? []) {
    if (r.id === excludeId) continue;
    const av = num(r.appraisal_value); const bid = num(r.minimum_bid);
    if (!av || !bid || av <= 0) continue;
    const d = (1 - bid / av) * 100;
    if (d <= 0) continue;
    // Mismo tope de plausibilidad que ya se aplica a los inmuebles. Sin él, los
    // remates con la postura mal cargada —14 de los 454 vigentes tienen postura
    // en cero— encabezaban la lista anunciando "100% bajo avalúo", que es
    // justamente el tipo de dato imposible que el resto del sistema descarta.
    if (d > REC_MAX_DISCOUNT) continue;
    // Remates no traen barrio ni geo → solo nivel ciudad (same_zone=false).
    recs.push({
      ...VACIA, kind: 'remate', id: r.id, type: r.property_type, city: r.city, zone: r.department ?? null,
      minimum_bid: bid, appraisal_value: av, auction_date: r.auction_date ?? null, cuota_parte: num(r.cuota_parte),
      price: bid, reference: av, discount_pct: Math.round(d * 10) / 10, metric_label: 'bajo avalúo',
      source: r.source, image: r.image_url ?? null,
      same_type: !!type && r.property_type === type, same_zone: false, beats_current: d >= minDisc,
    });
  }

  // Orden: MISMO BARRIO primero (lo más puntual), luego mismo tipo, luego descuento.
  recs.sort((a, b) =>
    Number(b.same_zone) - Number(a.same_zone) ||
    Number(b.same_type) - Number(a.same_type) ||
    (b.discount_pct ?? 0) - (a.discount_pct ?? 0),
  );
  return recs.slice(0, limit);
}
