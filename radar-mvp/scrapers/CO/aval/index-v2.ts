/**
 * Scraper Aval V2 — Procesamiento local de PDF página por página.
 *
 * Reemplaza al v1 (Firecrawl extract sobre PDF) que solo extraía ~7 inmuebles.
 * Este v2:
 *   - Descarga el PDF directo (curl-like) — Aval permite descarga sin WAF
 *   - Detecta páginas-ficha (1 inmueble por página) por marcador "Precio de venta"
 *   - Extrae datos EXACTOS con regex (sin LLM, sin redondeos): `parser.ts`
 *   - Renderiza cada página como JPG y la sube a Supabase Storage
 *   - Upsert con URL pública de la imagen como `image_url`
 *
 * Resultado esperado: ~300 inmuebles del PDF de 310 páginas con foto fiel.
 */
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdirSync, rmSync, existsSync } from 'node:fs';
import {
  DESCARGA_MAX_MS,
  downloadPdf,
  getPdfPageCount,
  renderPage,
  extractPageText,
  readJpg,
} from '../../../lib/pdf-pages.js';
import { uploadImage, BUCKET_PDF } from '../../../lib/storage.js';
import {
  upsertInmuebles,
  startScrapingLog,
  finishScrapingLog,
} from '../../../lib/supabase.js';
import { estadoDeCarga } from '../../../lib/estado-de-carga.js';
import { clasificarAreaTipo } from '../../../lib/numeros.js';
import { createLogger } from '../../../lib/logger.js';
import { normalizeCity, type Inmueble, type ScrapingRunResult } from '../../../lib/types.js';
import { isEntrypoint } from '../../../lib/is-main.js';
import { leerPagina, sinRepetir, type AvalFields } from './parser.js';

const SOURCE = 'aval';
const COUNTRY = 'CO';
const LANDING_URL = 'https://www.avalvc.com.co/portal-inmobiliario';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36';
/** Ubicaciones conocidas del boletín, de la más reciente a la más antigua. */
const CANDIDATOS_PDF = [
  'https://www.avalvc.com.co/documents/d/guest/inmuebles-2',
  'https://www.avalvc.com.co/documents/d/guest/inmuebles',
];
const log = createLogger(SOURCE);

const WORK_DIR = join(tmpdir(), 'radar-pdf-work', 'aval');

// ────────────────────────────────────────────────────────────
// PASO 1: Resolver URL del PDF (puede cambiar con la fecha)
// ────────────────────────────────────────────────────────────
async function resolverPdfUrl(): Promise<string | null> {
  // Aval movió el boletín (jul-2026): la landing pasó a renderizarse con
  // JavaScript y dejó de traer el enlace en el HTML. La URL estable actual es la
  // del gestor documental. Se intenta primero esa y, si algún día vuelve a
  // moverse, se cae al enlace de la landing.
  for (const url of CANDIDATOS_PDF) {
    if (await esPdfValido(url)) return url;
    log.warn(`No sirvió como PDF: ${url}`);
  }
  // Respaldo: buscar el enlace dentro del HTML (funciona si vuelven a servirlo así)
  try {
    const res = await fetch(LANDING_URL, {
      headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(DESCARGA_MAX_MS),
    });
    if (res.ok) {
      const html = await res.text();
      const m = html.match(/https?:\/\/[^"'\s]*\/documents\/[^"'\s]+|\/repositorio\/[^"'\s]*\.pdf/i);
      if (m) {
        const url = m[0].startsWith('http') ? m[0] : `https://www.avalvc.com.co${m[0]}`;
        if (await esPdfValido(url)) return url;
      }
    }
  } catch (e) { log.warn(`Landing de Aval no respondió: ${e instanceof Error ? e.message : e}`); }
  return null;
}

/**
 * Valida que la URL entregue un PDF DE VERDAD.
 *
 * No basta con el código 200: el servidor de Aval responde 200 con
 * `content-type: application/pdf` y CERO bytes a cualquier ruta inventada bajo
 * /repositorio — incluida una fecha imposible como 99-99-99. Fiarse del status
 * daría por buena una URL muerta y el scraper fallaría más adelante, lejos de la
 * causa. Se comprueba tamaño y cabecera %PDF.
 */
async function esPdfValido(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(DESCARGA_MAX_MS) });
    if (!res.ok) return false;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 50_000) return false;                 // un boletín real pesa megas
    return buf.subarray(0, 4).toString('latin1') === '%PDF';
  } catch { return false; }
}

// ────────────────────────────────────────────────────────────
// PASO 3: Convertir fields + URL imagen → Inmueble normalizado
// ────────────────────────────────────────────────────────────
function toInmueble(fields: AvalFields, imageUrl: string | null, sourcePdfUrl: string, pageNum: number): Inmueble {
  const features: Record<string, unknown> = {
    price_raw: fields.price_raw,
    pdf_page: pageNum,
    pdf_url: sourcePdfUrl,
  };
  if (fields.area_raw) features.area_raw = fields.area_raw;
  // Obligatorio para el motor: el m² de un LOTE (terreno) no puede compararse
  // contra la mediana de apartamentos (construida). Son mercados distintos.
  features.area_tipo = clasificarAreaTipo(fields.area_raw, fields.type);
  if (fields.type_raw) features.type_raw = fields.type_raw;
  if (fields.description) features.description = fields.description;
  if (fields.observaciones) features.observaciones = fields.observaciones;
  if (fields.address) features.address_raw = fields.address;
  if (fields.solo_una_parte) features.solo_una_parte = true;
  if (fields.area_entera) features.area_entera = fields.area_entera;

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
    source_url: sourcePdfUrl, // Fuente = el PDF mismo
    image_url: imageUrl,
  };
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
    // 1. Resolver URL dinámica
    log.info('Resolviendo URL del PDF…');
    const pdfUrl = await resolverPdfUrl();
    if (!pdfUrl) throw new Error('No se encontró link del PDF en landing');
    log.info(`PDF URL: ${pdfUrl}`);

    // 2. Limpieza working dir + descarga
    if (existsSync(WORK_DIR)) rmSync(WORK_DIR, { recursive: true, force: true });
    mkdirSync(WORK_DIR, { recursive: true });
    const pdfPath = join(WORK_DIR, 'aval.pdf');

    const dl = await downloadPdf(pdfUrl, pdfPath, LANDING_URL);
    if (!dl.ok) throw new Error(`Descarga PDF: ${dl.error}`);
    result.meta!['pdf_size_mb'] = ((dl.size ?? 0) / 1024 / 1024).toFixed(1);
    result.meta!['download_via'] = dl.via;

    // 3. Iterar páginas
    const totalPages = getPdfPageCount(pdfPath);
    const limit = opts.maxPages ?? totalPages;
    log.info(`PDF tiene ${totalPages} páginas. Procesando hasta ${limit}.`);
    result.meta!['total_pages'] = totalPages;

    const inmuebles: Inmueble[] = [];
    const vistas = new Map<string, AvalFields>();
    let parsedOk = 0;
    let skipped = 0;
    let ilegibles = 0;

    for (let p = 1; p <= limit; p++) {
      let text: string;
      try {
        text = extractPageText(pdfPath, p);
      } catch (err) {
        result.errors.push({ message: `extractText p${p}: ${(err as Error).message}` });
        ilegibles++;
        continue;
      }

      const leida = leerPagina(text);
      if (leida.que === 'ilegible') {
        result.errors.push({ message: `p${p}: ficha sin entender, «${leida.linea}»` });
        ilegibles++;
        continue;
      }
      const fields = leida.que === 'ficha' ? sinRepetir(leida.campos, vistas) : null;
      if (!fields) {
        skipped++;
        continue;
      }

      // Render página + upload
      let imageUrl: string | null = null; // vacía no vale como dirección, y se perdía la ficha entera
      try {
        const jpgPath = renderPage(pdfPath, p, WORK_DIR, { dpi: 130, quality: 80, prefix: 'page' });
        const buf = readJpg(jpgPath);
        const uploadPath = `aval/${fields.source_id}.jpg`;
        const up = await uploadImage(BUCKET_PDF, uploadPath, buf);
        if (up.error) {
          result.errors.push({ message: `upload p${p}: ${up.error}` });
        } else {
          imageUrl = up.url;
        }
      } catch (err) {
        result.errors.push({ message: `render/upload p${p}: ${(err as Error).message}` });
      }

      inmuebles.push(toInmueble(fields, imageUrl, pdfUrl, p));
      parsedOk++;

      if (p % 25 === 0) log.info(`  …página ${p}/${limit} · parsed=${parsedOk} · skipped=${skipped}`);
    }

    log.info(`Páginas procesadas: ${limit} · fichas válidas: ${parsedOk} · skipped: ${skipped}`);
    // Una página que no se deja leer o entender cuenta como ficha sin guardar: sin ella no se sabe si sigue.
    result.records_found = inmuebles.length + ilegibles;
    result.meta!['pages_parsed'] = parsedOk;
    result.meta!['pages_skipped'] = skipped;

    if (inmuebles.length > 0) {
      const up = await upsertInmuebles(inmuebles);
      result.records_inserted = up.inserted;
      if (up.errors.length > 0) {
        result.errors.push(...up.errors.map((e) => ({ message: `upsert: ${e.message}` })));
      }
    }

    await finishScrapingLog(logId, estadoDeCarga(result), result);
    return result;
  } catch (err) {
    result.errors.push({ message: `fatal: ${(err as Error).message}` });
    await finishScrapingLog(logId, 'error', result);
    throw err;
  }
}

// CLI
const isMain = isEntrypoint(import.meta.url);
if (isMain) {
  const arg = process.argv.find((a) => a.startsWith('--max='));
  const maxPages = arg ? parseInt(arg.split('=')[1]!, 10) : undefined;
  run({ maxPages })
    .then((r) => { log.info('Done', r); process.exit(0); })
    .catch((e) => { log.error('Failed', e); process.exit(1); });
}
