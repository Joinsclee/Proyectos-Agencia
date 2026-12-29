/**
 * Scraper BBVA V2 — Procesamiento local de PDFs página por página.
 *
 * BBVA publica 3 PDFs en su landing (Casas, Apartamentos, Oficinas-y-locales).
 * Cada PDF tiene:
 *   - Páginas iniciales (1-13 aprox): tablas resumen → skipear
 *   - Páginas 14+: 1 ficha individual por página con foto incrustada
 *
 * Marcador de ficha: "Precio sugerido:" (presente solo en páginas-ficha).
 * Datos exactos vía regex — sin LLM, sin créditos extra.
 *
 * Un boletín se descarga una sola vez: ver `renovarBoletin`.
 */
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdirSync, rmSync, existsSync } from 'node:fs';
import {
  downloadPdf,
  getPdfPageCount,
  renderPage,
  extractPageText,
  readJpg,
} from '../../../lib/pdf-pages.js';
import { scrapeMarkdown } from '../../../lib/firecrawl.js';
import { uploadImage, BUCKET_PDF } from '../../../lib/storage.js';
import {
  supabase,
  upsertInmuebles,
  startScrapingLog,
  finishScrapingLog,
} from '../../../lib/supabase.js';
import { casiTodo, estadoDeCarga } from '../../../lib/estado-de-carga.js';
import { createLogger } from '../../../lib/logger.js';
import { normalizeCity, type Inmueble, type ScrapingRunResult } from '../../../lib/types.js';
import { isEntrypoint } from '../../../lib/is-main.js';

const SOURCE = 'bbva';
const COUNTRY = 'CO';
const LANDING_URL = 'https://www.bbva.com.co/personas/promocion/remates.html';
const log = createLogger(SOURCE);
const WORK_DIR = join(tmpdir(), 'radar-pdf-work', 'bbva');

const PDF_TYPE_MAP: Record<string, 'apartment' | 'house' | 'commercial'> = {
  apartamentos: 'apartment',
  casas: 'house',
  'oficinas-y-locales': 'commercial',
};

// ────────────────────────────────────────────────────────────
// Resolver URLs de los PDFs desde la landing
// ────────────────────────────────────────────────────────────
/** Solo se descarga del propio banco, enlace lo que enlace su página. */
function esDelBanco(enlace: string): boolean {
  if (!URL.canParse(enlace)) return false;
  const { protocol, hostname } = new URL(enlace);
  return protocol === 'https:' && /(^|\.)bbva\.com\.co$/.test(hostname);
}

async function obtenerPdfsUrls(): Promise<Array<{ url: string; type: 'apartment' | 'house' | 'commercial' }>> {
  const { links, error } = await scrapeMarkdown({ url: LANDING_URL });
  if (error) throw new Error(`landing: ${error}`);
  const pdfs: Array<{ url: string; type: 'apartment' | 'house' | 'commercial' }> = [];
  for (const link of links) {
    if (!/Inventario.*\.pdf$/i.test(link) || !esDelBanco(link)) continue;
    const lower = link.toLowerCase();
    let type: 'apartment' | 'house' | 'commercial' | null = null;
    if (lower.includes('apartamentos')) type = 'apartment';
    else if (lower.includes('casas')) type = 'house';
    else if (lower.includes('oficinas') || lower.includes('locales')) type = 'commercial';
    if (type && !pdfs.some((p) => p.url === link)) pdfs.push({ url: link, type });
  }
  return pdfs;
}

// ────────────────────────────────────────────────────────────
// Parseo de UNA página BBVA
// ────────────────────────────────────────────────────────────
interface BbvaFields {
  city: string;
  zone: string | null;
  type: 'apartment' | 'house' | 'commercial';
  price: number;
  price_raw: string;
  source_id: string;
  area_m2: number | null;
  area_raw: string | null;
  bedrooms: number | null;
  bathrooms: number | null;
  garages: number | null;
  stratum: number | null;
  antiguedad: string | null;
  address: string | null;
  description: string | null;
  fincaraiz_url: string | null;
}

function parseNumericPrice(raw: string): number {
  const clean = raw.replace(/[$\s.]/g, '').replace(/,\d*$/, '');
  const n = parseInt(clean, 10);
  return isNaN(n) ? 0 : n;
}

function parseNumericArea(raw: string): number | null {
  // BBVA usa "143,57" (coma decimal) o "153" (sin decimal)
  const clean = raw.replace(',', '.');
  const n = parseFloat(clean);
  return isNaN(n) ? null : n;
}

function parseBbvaPage(text: string, type: 'apartment' | 'house' | 'commercial'): BbvaFields | null {
  // Marcador de ficha
  if (!/Precio sugerido:/i.test(text)) return null;

  // PRIMERA LÍNEA: "Bogotá – Santa Bárbara Central" → city – zone
  const headerMatch = text.match(/^\s*([^\n]+?)\s*\r?\n\s*Precio sugerido:/m);
  if (!headerMatch) return null;
  const header = headerMatch[1]!.trim();
  let city = header;
  let zone: string | null = null;
  // Separadores: " – " (en-dash), " - ", " — "
  const sep = header.match(/^(.+?)\s*[–\-—]\s*(.+)$/);
  if (sep) {
    city = sep[1]!.trim();
    zone = sep[2]!.trim();
  }

  // PRECIO + CÓDIGO: "Precio sugerido: $1.246.200.000.oo No 31393"
  const priceMatch = text.match(/Precio sugerido:\s*\$\s*([\d.,]+)(?:\.oo)?\s*No\s*(\d+)/i);
  if (!priceMatch) return null;
  const price_raw = `$${priceMatch[1]!.trim()}`;
  const price = parseNumericPrice(priceMatch[1]!);
  if (!price) return null;
  const source_id = priceMatch[2]!;

  // ÁREA: "Área: 143,57 m2" o "Área: 153 m2"
  const areaMatch = text.match(/Área:\s*([\d.,]+)\s*m[²2]/i);
  const area_raw = areaMatch ? `${areaMatch[1]!} m²` : null;
  const area_m2 = areaMatch ? parseNumericArea(areaMatch[1]!) : null;

  // PARQUEADEROS / HABITACIONES / BAÑOS / ESTRATO
  const garages = matchInt(text, /Parqueaderos:\s*(\d+)/i);
  const bedrooms = matchInt(text, /Habitaciones:\s*(\d+)/i);
  const bathrooms = matchInt(text, /Baños:\s*(\d+)/i);
  const stratum = matchInt(text, /Estrato:\s*(\d+)/i);

  // ANTIGÜEDAD: "Antigüedad: 0 años"
  const antMatch = text.match(/Antigüedad:\s*([^\n]+?)(?=\r?\n|$)/i);
  const antiguedad = antMatch ? antMatch[1]!.trim() : null;

  // DIRECCIÓN: "Dirección: Cr. 13 No. 119-71..."
  const dirMatch = text.match(/Dirección:\s*([^\n]+)/i);
  const address = dirMatch ? dirMatch[1]!.trim() : null;

  // FincaRaíz link (opcional, útil como source_url back-pointer)
  const fcMatch = text.match(/https?:\/\/www\.fincaraiz\.com\.co\/\S+/i);
  const fincaraiz_url = fcMatch ? fcMatch[0].replace(/[\s\n=]+$/, '') : null;

  // DESCRIPCIÓN: bloque después de "Ver:" o "Dirección:" hasta "Contáctenos"
  const descMatch = text.match(/(?:Inmueble|Apartamento|Casa|Lote|Local|Bodega)\s+con\s+([\s\S]*?)(?=\s*\r?\n\s*Contáctenos)/i);
  const description = descMatch
    ? descMatch[0].trim().replace(/\n+/g, ' ').replace(/\s{2,}/g, ' ').substring(0, 2000)
    : null;

  return {
    city, zone, type, price, price_raw, source_id,
    area_m2, area_raw,
    bedrooms, bathrooms, garages, stratum,
    antiguedad, address, description, fincaraiz_url,
  };
}

function matchInt(text: string, re: RegExp): number | null {
  const m = text.match(re);
  if (!m) return null;
  const n = parseInt(m[1]!, 10);
  return isNaN(n) ? null : n;
}

// ────────────────────────────────────────────────────────────
// Mapper → Inmueble
// ────────────────────────────────────────────────────────────
function toInmueble(fields: BbvaFields, imageUrl: string | null, sourcePdfUrl: string, pageNum: number): Inmueble {
  const features: Record<string, unknown> = {
    price_raw: fields.price_raw,
    pdf_page: pageNum,
    pdf_url: sourcePdfUrl,
  };
  if (fields.area_raw) features.area_raw = fields.area_raw;
  if (fields.bedrooms != null) features.bedrooms = fields.bedrooms;
  if (fields.bathrooms != null) features.bathrooms = fields.bathrooms;
  if (fields.garages != null) features.garages = fields.garages;
  if (fields.stratum != null) features.stratum = fields.stratum;
  if (fields.antiguedad) features.antiguedad = fields.antiguedad;
  if (fields.description) features.description = fields.description;
  if (fields.fincaraiz_url) features.fincaraiz_url = fields.fincaraiz_url;

  return {
    country_code: COUNTRY,
    city: normalizeCity(fields.city),
    zone: fields.zone,
    address: fields.address,
    type: fields.type,
    price: fields.price,
    currency: 'COP',
    area_m2: fields.area_m2 ?? null,
    features,
    source: SOURCE,
    source_id: fields.source_id,
    source_url: sourcePdfUrl,
    image_url: imageUrl,
  };
}

/** ¿Alguna carga anterior lo leyó y guardó entero? Cada una lo apunta en su registro. */
async function seLeyoEntero(pdfUrl: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('scraping_logs')
    .select('id')
    .eq('country_code', COUNTRY)
    .eq('source', SOURCE)
    .contains('meta', { boletines: [pdfUrl] })
    .limit(1);
  if (error) throw new Error(`no se pudo mirar si ya estaba leído: ${error.message}`);
  return data.length > 0;
}

/**
 * Renueva las fichas de un boletín que ya está cargado, sin volver a descargarlo.
 *
 * El banco deja el mismo archivo publicado durante meses (la fecha va en el nombre)
 * y cada descarga se paga, a un crédito por página si pasa de 10 MB. Mientras el
 * enlace siga ahí, sus fichas siguen vigentes.
 *
 * @returns cuántas fichas tenía; 0 si es nuevo o se quedó a medias, que hay que leerlo.
 */
async function renovarBoletin(pdfUrl: string): Promise<number> {
  if (!await seLeyoEntero(pdfUrl)) return 0;
  const { data, error } = await supabase
    .from('inmuebles')
    .update({ last_seen_at: new Date().toISOString(), times_missed: 0, is_active: true })
    .eq('country_code', COUNTRY)
    .eq('source', SOURCE)
    .eq('source_url', pdfUrl)
    .select('id');
  if (error) throw new Error(`no se pudieron renovar sus fichas: ${error.message}`);
  return data.length;
}

// ────────────────────────────────────────────────────────────
// Procesar UN PDF de BBVA
// ────────────────────────────────────────────────────────────
async function procesarPdf(pdfUrl: string, type: 'apartment' | 'house' | 'commercial', opts: { maxPages?: number }): Promise<{ inmuebles: Inmueble[]; sinLeer: number; repetidas: string[]; errors: Array<{ message: string }> }> {
  const errors: Array<{ message: string }> = [];
  const inmuebles: Inmueble[] = [];
  const repetidas: string[] = [];

  const filename = pdfUrl.split('/').pop();
  const pdfPath = join(WORK_DIR, `${type}.pdf`); // nombre propio: el del banco viene de fuera
  const dl = await downloadPdf(pdfUrl, pdfPath, LANDING_URL);
  if (!dl.ok) {
    errors.push({ message: `download ${filename}: ${dl.error}` });
    return { inmuebles, sinLeer: 0, repetidas, errors };
  }

  const totalPages = getPdfPageCount(pdfPath);
  const limit = Math.min(opts.maxPages ?? totalPages, totalPages);
  log.info(`  ${filename}: ${totalPages} páginas, procesando hasta ${limit}`);

  const sourceIdsSeen = new Set<string>();
  let parsed = 0;
  let sinLeer = totalPages - limit;
  for (let p = 1; p <= limit; p++) {
    let text: string;
    try {
      text = extractPageText(pdfPath, p);
    } catch (err) {
      errors.push({ message: `text p${p}: ${(err as Error).message}` });
      sinLeer++;
      continue;
    }

    const linea = text.match(/^.*Precio sugerido:.*$/im)?.[0].trim();
    if (!linea) continue; // Portada o tabla resumen.
    const fields = parseBbvaPage(text, type);
    if (!fields) {
      errors.push({ message: `${filename} p${p}: ficha sin entender, «${linea}»` });
      sinLeer++;
      continue;
    }
    if (sourceIdsSeen.has(fields.source_id)) {
      repetidas.push(`${filename} p${p}: «${linea}»`);
      continue;
    }
    sourceIdsSeen.add(fields.source_id);

    let imageUrl: string | null = null; // vacía no vale como dirección, y se perdía la ficha entera
    try {
      const jpgPath = renderPage(pdfPath, p, WORK_DIR, { dpi: 130, quality: 80, prefix: `bbva-${type}-page` });
      const buf = readJpg(jpgPath);
      const up = await uploadImage(BUCKET_PDF, `bbva/${fields.source_id}.jpg`, buf);
      if (up.error) errors.push({ message: `upload p${p}: ${up.error}` });
      else imageUrl = up.url;
    } catch (err) {
      errors.push({ message: `render p${p}: ${(err as Error).message}` });
    }

    inmuebles.push(toInmueble(fields, imageUrl, pdfUrl, p));
    parsed++;
    if (parsed % 25 === 0) log.info(`    …${parsed} fichas en ${filename}`);
  }
  log.info(`  ${filename}: ${parsed} fichas`);
  if (parsed === 0) errors.push({ message: `${filename}: ninguna ficha reconocida en ${limit} páginas` });
  return { inmuebles, sinLeer, repetidas, errors };
}

// ────────────────────────────────────────────────────────────
// MAIN
// ────────────────────────────────────────────────────────────
export async function run(opts: { maxPages?: number } = {}): Promise<ScrapingRunResult> {
  const logId = await startScrapingLog(SOURCE, COUNTRY);
  const result: ScrapingRunResult = {
    records_found: 0, records_inserted: 0, records_updated: 0, errors: [], meta: {},
  };

  try {
    if (existsSync(WORK_DIR)) rmSync(WORK_DIR, { recursive: true, force: true });
    mkdirSync(WORK_DIR, { recursive: true });

    log.info('Resolviendo URLs de PDFs…');
    const pdfs = await obtenerPdfsUrls();
    log.info(`PDFs detectados: ${pdfs.length}`);
    result.meta!['pdf_count'] = pdfs.length;

    const enteros: string[] = [];
    const repetidas: string[] = [];
    for (const pdf of pdfs) {
      try {
        // Con `--max` se está probando la lectura: ahí sí se descarga siempre.
        const renovadas = opts.maxPages === undefined ? await renovarBoletin(pdf.url) : 0;
        if (renovadas > 0) {
          log.info(`= ${pdf.url}: ya estaba cargado, ${renovadas} fichas renovadas sin descargarlo`);
          result.records_found += renovadas;
          result.records_inserted += renovadas;
          enteros.push(pdf.url);
          continue;
        }
        log.info(`▶ Procesando ${pdf.url}`);
        const r = await procesarPdf(pdf.url, pdf.type, opts);
        repetidas.push(...r.repetidas);
        const up = await upsertInmuebles(r.inmuebles);
        result.records_found += r.inmuebles.length;
        result.records_inserted += up.inserted;
        result.errors.push(...r.errors, ...up.errors.map((e) => ({ message: `upsert: ${e.message}` })));
        // Cuenta lo guardado, no lo leído: apuntarlo es no volver a bajarlo nunca.
        if (opts.maxPages === undefined && casiTodo(up.inserted, r.inmuebles.length + r.sinLeer)) enteros.push(pdf.url);
      } catch (err) {
        result.errors.push({ message: `${pdf.url}: ${(err as Error).message}` });
      }
    }
    // Es lo que mira `seLeyoEntero` en la próxima carga.
    result.meta!['boletines'] = enteros;
    // Varias viviendas con el mismo código: solo se guarda la primera. Queda la línea de cada
    // una para poder distinguirlas, que el boletín no se vuelve a bajar.
    if (repetidas.length > 0) result.meta!['repetidas'] = repetidas;
    result.incompleta = enteros.length < pdfs.length;

    await finishScrapingLog(logId, estadoDeCarga(result), result);
    return result;
  } catch (err) {
    result.errors.push({ message: `fatal: ${(err as Error).message}` });
    await finishScrapingLog(logId, 'error', result);
    throw err;
  }
}

const isMain = isEntrypoint(import.meta.url);
if (isMain) {
  const arg = process.argv.find((a) => a.startsWith('--max='));
  const maxPages = arg ? parseInt(arg.split('=')[1]!, 10) : undefined;
  run({ maxPages })
    .then((r) => { log.info('Done', r); process.exit(0); })
    .catch((e) => { log.error('Failed', e); process.exit(1); });
}
