/**
 * Scraper de rematandobienes.com
 *
 * Pipeline:
 *  1. Restaura la sesión de `_session/remates-storage.json` (requiere `npm run remates:login` previo).
 *  2. Itera /departamento/{slug}/  → /ciudad/{slug}/  → /remates-judiciales/{slug}/
 *  3. Para cada aviso: extrae jet_fields + full_text + categorías y parsea con `parser.ts`.
 *  4. Upsert a Supabase y refresca `last_seen_at`.
 *  5. Al final del run: marca como `is_active=false` los avisos NO vistos
 *     (alimenta el reporte "salidos del portal").
 *
 * Modo de ejecución:
 *  - Por defecto, headed (más estable contra Cloudflare).
 *  - REMATES_HEADLESS=1 para forzar headless cuando dejemos esto en un cron Linux.
 *
 * Modos de prueba:
 *  - `--dept=cundinamarca`  limita a un solo departamento
 *  - `--city=la-vega`        limita a una sola ciudad (slug)
 *  - `--max=10`              límite de avisos a procesar (debug)
 */
import { chromium, type BrowserContext, type Page } from 'playwright';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import 'dotenv/config';
import { createLogger } from '../../../lib/logger.js';
import { isEntrypoint } from '../../../lib/is-main.js';
import { upsertRemates, markInactiveRemates } from '../../../lib/remates-db.js';
import { startScrapingLog, finishScrapingLog } from '../../../lib/supabase.js';
import { estadoDeCarga, sePuedenDarBajas } from '../../../lib/estado-de-carga.js';
import { asegurarSesionLocal } from '../../../lib/sesion-scraper.js';
import { parseAviso } from './parser.js';
import type { RemateAvisoRaw, Remate } from './types.js';

const log = createLogger('rematandobienes');

const BASE_URL = process.env.REMATES_BASE_URL ?? 'https://rematandobienes.com';
const STORAGE_PATH = join(process.cwd(), '_session', 'remates-storage.json');
const SOURCE = 'rematandobienes';
const COUNTRY = 'CO';

// Parámetros CLI
interface Opts {
  dept?: string;        // ej. "cundinamarca" (modo navegación por menú — solo tests)
  city?: string;        // ej. "la-vega"
  maxAvisos?: number;   // límite total de avisos
  headless?: boolean;
  useSitemap?: boolean; // sitemap XML (incluye ~600 muertos 404) — NO recomendado
  useSitemapAlive?: boolean;
  useArchive?: boolean; // ⭐ blog archive /remates-judiciales/page/N/ — TODOS los avisos vivos (default)
}

/**
 * Con ventana o sin ella, decidido por el entorno y no por una variable que hay
 * que acordarse de poner.
 *
 * Este scraper corría con ventana a propósito: Cloudflare da challenges
 * silenciosos en headless y con ventana pasan. La idea era poner
 * `REMATES_HEADLESS=1` el día que fuera a un cron Linux — y ese día llegó sin
 * que nadie pusiera la variable. Resultado: dos días seguidos fallando en dos
 * segundos con «Looks like you launched a headed browser without having a
 * XServer running», mientras el inventario de remates se vaciaba solo porque las
 * audiencias van pasando y no entraban nuevas.
 *
 * El fallo no era discutible: sin servidor X, una ventana no se puede abrir. Así
 * que en vez de depender de la memoria de alguien, se mira si hay entorno
 * gráfico. En un contenedor no lo hay, y entonces headless no es una preferencia
 * sino la única opción que puede funcionar.
 *
 * `REMATES_HEADLESS` se conserva para forzar cualquiera de los dos modos a mano:
 * `1` headless, `0` con ventana. Sirve para depurar Cloudflare en local.
 */
function decidirHeadless(): boolean {
  const forzado = process.env.REMATES_HEADLESS;
  if (forzado === '1') return true;
  if (forzado === '0') return false;
  // macOS y Windows siempre tienen escritorio. En Linux, `DISPLAY` (o Wayland)
  // es lo que dice si hay uno; en un contenedor no está.
  if (process.platform !== 'linux') return false;
  return !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY;
}

function parseArgs(): Opts {
  const args = process.argv.slice(2);
  const o: Opts = {};
  for (const a of args) {
    if (a.startsWith('--dept=')) o.dept = a.split('=')[1];
    else if (a.startsWith('--city=')) o.city = a.split('=')[1];
    else if (a.startsWith('--max=')) o.maxAvisos = parseInt(a.split('=')[1]!, 10);
    else if (a === '--sitemap') o.useSitemap = true;
    else if (a === '--sitemap-alive') o.useSitemapAlive = true;
    else if (a === '--archive') o.useArchive = true;
  }
  o.headless = decidirHeadless();
  // DEFAULT: blog archive. Es la única fuente que da TODOS los avisos vivos
  // (~597) sin los 404 zombies del sitemap ni el cap de paginación del menú.
  if (!o.dept && !o.city && !o.useSitemap && !o.useSitemapAlive) o.useArchive = true;
  return o;
}

// ──────────────────────────────────────────────────────────────────
// Blog archive Woodmart: /remates-judiciales/page/N/ → 8 avisos/página.
// Es la fuente canónica de TODOS los avisos VIVOS (WordPress post archive).
// El sitemap XML lista ~600 muertos (404); el menú depto/ciudad capa a ~8/ciudad.
// Esta paginación recorre todas las páginas hasta el primer 404, o hasta que el portal
// lleva a una que ya se leyó (desde diciembre de 2026 las enseña todas en una sola).
// ──────────────────────────────────────────────────────────────────
interface AvisoEnlazado { url: string; slug: string; title: string }

/** Una página del listado, tal como la enseñó el portal. */
interface PaginaDelListado {
  /** 404 es el final del listado; null, que no hubo respuesta. */
  estado: number | null;
  /** Dónde acabó la petición, que el portal redirige las páginas que no tiene. */
  url: string;
  /** Para que el registro diga por qué no había avisos. */
  respuesta: string;
  avisos: AvisoEnlazado[];
}

const ENLACE_A_AVISO = 'a[href*="/remates-judiciales/"]';
/** Un reto de Cloudflare se resuelve solo en unos segundos y recarga la página. */
const ESPERA_DEL_RETO_MS = 20_000;

async function leerListado(page: Page, numero: number): Promise<PaginaDelListado> {
  // Página 1 = /remates-judiciales/ (WordPress redirige /page/1/ → base).
  const url = numero === 1
    ? `${BASE_URL}/remates-judiciales/`
    : `${BASE_URL}/remates-judiciales/page/${numero}/`;

  // goto propio con detección por status HTTP (NO gotoSafe: su networkidle deja
  // que el script load-on-scroll de Woodmart altere page.url() y rompa el loop).
  // Retry: un blip de red NO debe abortar el listado entero. Distinguimos un
  // 404 real (fin de paginación) de un error transitorio (timeout/red).
  let resp: Awaited<ReturnType<typeof page.goto>> = null;
  let lastErr = '';
  for (let attempt = 1; attempt <= 3; attempt++) {
    resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45_000 })
      .catch((e) => { lastErr = (e as Error).message.substring(0, 60); return null; });
    if (resp) break;
    if (attempt < 3) {
      log.warn(`  archive page ${numero}: intento ${attempt} falló (${lastErr}). Reintentando…`);
      await new Promise((r) => setTimeout(r, 3000 * attempt));
    }
  }
  if (!resp) return { estado: null, url, respuesta: `sin respuesta tras 3 intentos (${lastErr})`, avisos: [] };
  if (resp.status() === 404) return { estado: 404, url, respuesta: 'HTTP 404', avisos: [] };

  // Si no aparece ninguno, la página vuelve sin avisos y quien la pidió decide.
  await page.locator(ENLACE_A_AVISO).first()
    .waitFor({ state: 'attached', timeout: ESPERA_DEL_RETO_MS }).catch(() => undefined);
  // El reto empieza en 403 y al recargar da 200: vale lo que contestó la página que quedó.
  const estado = await page.evaluate(() =>
    (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.responseStatus) || resp.status();
  const avisos = await page.$$eval(ENLACE_A_AVISO, (els) => {
    const seen = new Set<string>();
    const out: Array<{ url: string; slug: string; title: string }> = [];
    for (const el of els) {
      const a = el as HTMLAnchorElement;
      const u = a.href.split('?')[0].split('#')[0];
      const m = u.match(/\/remates-judiciales\/([^/]+)\/?$/);
      if (!m) continue;
      const slug = m[1]!;
      if (seen.has(slug)) continue;
      seen.add(slug);
      out.push({ url: u, slug, title: (a.getAttribute('title') || a.innerText || '').trim() });
    }
    return out;
  });
  return { estado, url: resp.url(), respuesta: `HTTP ${estado}, «${await page.title()}»`, avisos };
}

/** Freno por si la paginación no acaba nunca. El portal ronda las 80 páginas. */
const MAX_PAGES = 400;

/** `cortes` es lo que no se pudo ver: con uno solo ya no se sabe qué ha salido del portal. */
async function listAvisosFromArchive(page: Page): Promise<{ avisos: AvisoEnlazado[]; cortes: string[] }> {
  const all = new Map<string, AvisoEnlazado>();
  const cortes: string[] = [];
  const leidas = new Set<string>();
  let pageNum = 1;

  for (; pageNum <= MAX_PAGES; pageNum++) {
    const { estado, url, respuesta, avisos: items } = await leerListado(page, pageNum);
    if (estado === null) {
      // Saltamos esta página pero seguimos (mejor perder 8 avisos que abortar 597).
      cortes.push(`listado, página ${pageNum}: ${respuesta}`);
      continue;
    }
    if (estado === 404) { log.info(`  archive page ${pageNum}: HTTP 404 → fin (total ${all.size})`); break; }
    if (leidas.has(url)) { log.info(`  archive page ${pageNum}: lleva a una ya leída → fin (total ${all.size})`); break; }
    leidas.add(url);
    // Que se repita alguno es normal (los destacados salen en todas). Que no haya ni uno
    // nuevo, no: el portal falló o cambió, y no se sabe qué queda por ver.
    const nuevos = items.filter((it) => !all.has(it.slug));
    if (nuevos.length === 0) { cortes.push(`listado, página ${pageNum} sin avisos nuevos: ${respuesta}`); break; }
    for (const it of nuevos) all.set(it.slug, it);
    // Una página de error puede traer un aviso destacado en el menú: se guarda, pero no es el listado.
    if (estado >= 400) cortes.push(`listado, página ${pageNum}: ${respuesta}`);
    if (pageNum % 10 === 0) log.info(`  archive page ${pageNum}: acumulado ${all.size}`);
  }
  if (pageNum > MAX_PAGES) cortes.push(`el listado pasa de ${MAX_PAGES} páginas: puede haber más avisos`);
  for (const corte of cortes) log.warn(`  ${corte}`);
  return { avisos: [...all.values()], cortes };
}

// ──────────────────────────────────────────────────────────────────
// Sitemap: fuente exhaustiva de URLs (vs menú con paginación oculta)
// ──────────────────────────────────────────────────────────────────
async function listAvisosFromSitemap(): Promise<Array<{ url: string; slug: string; title: string }>> {
  const sitemaps = [
    `${BASE_URL}/remates-judiciales-sitemap1.xml`,
    `${BASE_URL}/remates-judiciales-sitemap2.xml`,
    `${BASE_URL}/remates-judiciales-sitemap3.xml`,
    `${BASE_URL}/remates-judiciales-sitemap4.xml`,
  ];
  const allUrls = new Map<string, string>(); // slug → url
  for (const sm of sitemaps) {
    try {
      const r = await fetch(sm, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; RadarMVP/1.0)' },
        signal: AbortSignal.timeout(30_000),
      });
      if (!r.ok) {
        log.warn(`  sitemap ${sm}: HTTP ${r.status}`);
        continue;
      }
      const xml = await r.text();
      // Extraer <loc>URL</loc> que sean de remates-judiciales
      const matches = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)];
      for (const m of matches) {
        const u = m[1]!.trim();
        const slugMatch = u.match(/\/remates-judiciales\/([^/]+)\/?$/);
        if (!slugMatch) continue;
        allUrls.set(slugMatch[1]!, u);
      }
    } catch (e) {
      log.warn(`  sitemap fetch ${sm}: ${(e as Error).message}`);
    }
  }
  return [...allUrls.entries()].map(([slug, url]) => ({ url, slug, title: '' }));
}

/** Infiere department y city desde los jet_fields del aviso (extracción en página). */
function inferDeptCityFromUrl(url: string): { dept: string; city: string } {
  // Para avisos extraídos por sitemap no tenemos contexto de la URL padre.
  // El parser usará el contenido del aviso (jet_field 2 = depto, dirección) para
  // determinar dept/city. Acá retornamos vacíos como ctx por defecto.
  return { dept: '', city: '' };
}

// ──────────────────────────────────────────────────────────────────
async function gotoSafe(page: Page, url: string): Promise<boolean> {
  for (let i = 0; i < 2; i++) {
    try {
      await page.goto(url, { waitUntil: 'load', timeout: 60_000 });
      await page.waitForLoadState('networkidle', { timeout: 12_000 }).catch(() => undefined);
      return true;
    } catch (e) {
      log.warn(`  intento ${i + 1} falló: ${(e as Error).message.substring(0, 80)}`);
    }
  }
  return false;
}

// ──────────────────────────────────────────────────────────────────
// Extracción de páginas
// ──────────────────────────────────────────────────────────────────
async function listDepartments(page: Page, only?: string): Promise<Array<{ slug: string; url: string }>> {
  await gotoSafe(page, BASE_URL);
  const all = await page.$$eval('a[href*="/departamento/"]', (els) => {
    const seen = new Set<string>();
    const out: Array<{ slug: string; url: string }> = [];
    for (const el of els) {
      const a = el as HTMLAnchorElement;
      const m = a.href.match(/\/departamento\/([^/]+)\/?/);
      if (!m) continue;
      const slug = m[1]!;
      if (seen.has(slug)) continue;
      seen.add(slug);
      out.push({ slug, url: a.href.split('?')[0].split('#')[0] });
    }
    return out;
  });
  return only ? all.filter((d) => d.slug === only) : all;
}

async function listCities(page: Page, deptUrl: string, only?: string): Promise<Array<{ slug: string; label: string; url: string }>> {
  await gotoSafe(page, deptUrl);
  const all = await page.$$eval('a[href*="/ciudad/"]', (els) => {
    const seen = new Set<string>();
    const out: Array<{ slug: string; label: string; url: string }> = [];
    for (const el of els) {
      const a = el as HTMLAnchorElement;
      const m = a.href.match(/\/ciudad\/([^/]+)\/?/);
      if (!m) continue;
      const slug = m[1]!;
      if (seen.has(slug)) continue;
      seen.add(slug);
      out.push({ slug, label: (a.innerText || '').trim(), url: a.href.split('?')[0].split('#')[0] });
    }
    return out;
  });
  return only ? all.filter((c) => c.slug === only) : all;
}

async function listAvisos(page: Page, cityUrl: string): Promise<Array<{ url: string; slug: string; title: string }>> {
  await gotoSafe(page, cityUrl);
  return await page.$$eval('a[href*="/remates-judiciales/"]', (els) => {
    const seen = new Set<string>();
    const out: Array<{ url: string; slug: string; title: string }> = [];
    for (const el of els) {
      const a = el as HTMLAnchorElement;
      const m = a.href.match(/\/remates-judiciales\/([^/]+)\/?/);
      if (!m) continue;
      const slug = m[1]!;
      if (seen.has(slug)) continue;
      seen.add(slug);
      out.push({
        url: a.href.split('?')[0].split('#')[0],
        slug,
        title: (a.getAttribute('title') || a.innerText || '').trim(),
      });
    }
    return out;
  });
}

async function extractAvisoRaw(
  page: Page,
  aviso: { url: string; slug: string; title: string },
  ctx: { department_slug: string; city_slug: string; city_label: string },
): Promise<RemateAvisoRaw | null> {
  const ok = await gotoSafe(page, aviso.url);
  if (!ok) return null;

  // OJO: evaluate sin funciones helper internas (problema __name de esbuild).
  const data = await page.evaluate(() => {
    const jets = document.querySelectorAll('.elementor-widget-jet-listing-dynamic-field');
    const jet_field_texts: string[] = [];
    jets.forEach((el) => {
      const html = el as HTMLElement;
      jet_field_texts.push((html.innerText || '').trim());
    });

    const cats: string[] = [];
    document.querySelectorAll('a[href*="/category/"], a[href*="/tipo/"], a[rel="tag"]').forEach((a) => {
      const t = ((a as HTMLAnchorElement).innerText || '').trim();
      if (t && cats.indexOf(t) === -1) cats.push(t);
    });

    // Cuando llegamos vía sitemap NO conocemos depto/ciudad del contexto.
    // Buscamos en el propio aviso los breadcrumbs / links a /departamento/{x}/ y /ciudad/{y}/.
    let dept_in_aviso = '';
    let city_in_aviso = '';
    let city_label_in_aviso = '';
    const deptLink = document.querySelector('a[href*="/departamento/"]') as HTMLAnchorElement | null;
    if (deptLink) {
      const m = deptLink.href.match(/\/departamento\/([^/]+)\//);
      if (m) dept_in_aviso = m[1]!;
    }
    const cityLink = document.querySelector('a[href*="/ciudad/"]') as HTMLAnchorElement | null;
    if (cityLink) {
      const m = cityLink.href.match(/\/ciudad\/([^/]+)\//);
      if (m) city_in_aviso = m[1]!;
      city_label_in_aviso = (cityLink.innerText || '').trim();
    }

    return {
      jet_field_texts,
      full_text: document.body.innerText.substring(0, 12_000),
      categories: cats,
      title: document.title,
      dept_in_aviso,
      city_in_aviso,
      city_label_in_aviso,
    };
  });

  return {
    url: aviso.url,
    slug: aviso.slug,
    // Si vinimos del menú, usamos ctx; si no, lo que el aviso mismo declara.
    department_slug: ctx.department_slug || data.dept_in_aviso,
    city_slug: ctx.city_slug || data.city_in_aviso,
    city_label: ctx.city_label || data.city_label_in_aviso,
    jet_field_texts: data.jet_field_texts,
    full_text: data.full_text,
    categories: data.categories,
    title: aviso.title || data.title,
  };
}

// ──────────────────────────────────────────────────────────────────
// Main
// ──────────────────────────────────────────────────────────────────
/** Avisos que se miran antes de dar la sesión por caducada: alguno viene de verdad sin demandante. */
const AVISOS_DE_SONDEO = 3;
const SIN_CONTEXTO = { department_slug: '', city_slug: '', city_label: '' };

/**
 * Comprueba que el portal enseña avisos y que la sesión guardada sigue siendo válida.
 *
 * Sin sesión la ficha sale igual, con su etiqueta «Demandante» y un «Ver detalles del
 * remate» donde iría el nombre. Por eso se lee con el mismo lector de la carga, que
 * distingue un nombre de un relleno: conformarse con que hubiera «algo» detrás de la
 * etiqueta dejó pasar tres meses de remates sin demandante.
 *
 * @returns el aviso que enseñó su demandante, para volver a mirarlo durante la carga.
 */
async function verificarSesionPremium(page: Page): Promise<AvisoEnlazado> {
  const { avisos, respuesta } = await leerListado(page, 1);
  if (avisos.length === 0) throw new Error(`El portal no enseña ningún aviso: ${respuesta}`);

  let leidos = 0;
  for (const aviso of avisos.slice(0, AVISOS_DE_SONDEO)) {
    const raw = await extractAvisoRaw(page, aviso, SIN_CONTEXTO);
    if (!raw) continue;
    leidos++;
    if (parseAviso(raw).plaintiff) return aviso;
  }
  if (leidos === 0) throw new Error('El portal enseña el listado, pero no deja abrir ningún aviso.');
  throw new Error(
    `Sesión premium caducada: ${leidos} avisos mirados y ninguno trae el demandante. ` +
    'Sin ese dato se pierden el demandante y la copia del aviso, y la matriz de ' +
    'acceso de remates queda inservible. Corre `npm run remates:login` ' +
    '(requiere resolver el reCAPTCHA a mano) y repite el scrape.',
  );
}

/**
 * De un lote ya leído, los avisos que se pueden guardar sin estropear los que hay.
 *
 * La sesión puede caducar a mitad de la carga. Desde ahí todos llegan sin demandante, y
 * guardarlos borraría el que ya estaba. Que falte en uno no lo demuestra, porque uno de
 * cada cinco no lo trae nunca: se vuelve a mirar el testigo, que hoy ya lo enseñó.
 */
async function separarLosTapados(page: Page, lote: Remate[], testigo: AvisoEnlazado): Promise<{ sanos: Remate[]; caducada: boolean }> {
  const conDemandante = lote.filter((r) => r.plaintiff);
  if (conDemandante.length === lote.length) return { sanos: lote, caducada: false };
  const raw = await extractAvisoRaw(page, testigo, SIN_CONTEXTO);
  const caducada = !raw || !parseAviso(raw).plaintiff;
  return { sanos: caducada ? conDemandante : lote, caducada };
}

interface ResultadoDeRemates {
  records_found: number;
  records_inserted: number;
  records_inactivated: number;
  errors: Array<{ message: string }>;
  /** Faltó por leer o guardar una parte: lo que no apareció puede seguir publicado. */
  incompleta: boolean;
}

export async function run(opts: Opts = {}): Promise<ResultadoDeRemates> {
  const logId = await startScrapingLog(SOURCE, COUNTRY);
  try {
    return await cargar({ ...parseArgs(), ...opts }, logId);
  } catch (e) {
    // Sin esto el registro se quedaba en «running» para siempre, sin decir por qué.
    const message = e instanceof Error ? e.message : String(e);
    await finishScrapingLog(logId, 'error', {
      records_found: 0, records_inserted: 0, records_updated: 0, errors: [{ message }],
    });
    throw e;
  }
}

async function cargar(args: Opts, logId: number | null): Promise<ResultadoDeRemates> {
  // El contenedor del cron arranca sin `_session/`: se construye desde el
  // repositorio y ese archivo está —con razón— en .gitignore. Se recoge del
  // almacén compartido, donde lo dejó el último login manual.
  const origenSesion = await asegurarSesionLocal('rematandobienes', STORAGE_PATH);
  if (origenSesion === 'ninguna') {
    throw new Error(
      'No hay sesión de rematandobienes ni en disco ni publicada en la base. '
      + 'Corre `npm run remates:login` en un equipo con pantalla (el portal pide captcha): '
      + 'el login la publica solo y el servidor la recoge en la siguiente corrida.',
    );
  }
  log.info(`Sesión tomada de ${origenSesion === 'disco' ? 'disco local' : 'la base'}.`);

  const runStartISO = new Date().toISOString();
  const errors: Array<{ message: string }> = [];

  const browser = await chromium.launch({ headless: !!args.headless });
  try {
    const context: BrowserContext = await browser.newContext({
      locale: 'es-CO',
      timezoneId: 'America/Bogota',
      viewport: { width: 1280, height: 800 },
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      storageState: STORAGE_PATH,
    });
    context.setDefaultNavigationTimeout(90_000);
    context.setDefaultTimeout(45_000);
    const page = await context.newPage();

    // La sesión premium se valida ANTES de scrapear nada.
    //
    // Sin ella el sitio responde igual, con código 200 y avisos completos en
    // apariencia, pero recorta "Demandante" y la copia del aviso judicial. El
    // scrape termina "con éxito" y deja la base sin los datos de los que depende
    // la matriz de acceso de remates: todo pasa a demandante particular y el
    // contenido de pago desaparece. Pasó de verdad el 2026-07-20 y nada avisó,
    // así que ahora se aborta fuerte en vez de guardar datos mutilados.
    const testigo = await verificarSesionPremium(page);

    const remates: Remate[] = [];
    let processed = 0;
    let savedTotal = 0; // filas ya guardadas
    let enElListado = 0;
    let listadoCortado = false;
    let caducada = false;

    const guardar = async (lote: Remate[]): Promise<void> => {
      const r = await separarLosTapados(page, lote, testigo);
      if (r.caducada) {
        caducada = true;
        errors.push({
          message: `La sesión premium ha caducado a mitad de la carga: ${lote.length - r.sanos.length} avisos sin demandante `
            + 'se quedan sin guardar, y el resto sin leer. Corre `npm run remates:login` y repite el scrape.',
        });
      }
      const up = await upsertRemates(r.sanos);
      savedTotal += up.inserted;
      errors.push(...up.errors);
    };

    /**
     * Procesa una lista de URLs sueltas (provenientes del sitemap-alive),
     * extrayendo dept/city del aviso mismo.
     */
    async function procesarUrlsSueltas(avisos: Array<{ url: string; slug: string; title: string }>): Promise<void> {
      log.info(`▶ Procesando ${avisos.length} avisos sueltos (sitemap-alive)`);
      for (const aviso of avisos) {
        if (args.maxAvisos && processed >= args.maxAvisos) break;
        try {
          const raw = await extractAvisoRaw(page, aviso, {
            department_slug: '',
            city_slug: '',
            city_label: '',
          });
          if (!raw) { errors.push({ message: `extract failed: ${aviso.url}` }); continue; }
          const remate = parseAviso(raw);
          if (!remate.source_id || !remate.city) {
            errors.push({ message: `aviso inválido (sin source_id o city): ${aviso.url}` });
            continue;
          }
          remates.push(remate);
          processed++;
        } catch (err) {
          errors.push({ message: `parse ${aviso.url}: ${(err as Error).message}` });
        }
      }
    }

    if (args.useArchive) {
      // ⭐ MODO ARCHIVE (DEFAULT): pagina el blog Woodmart /remates-judiciales/page/N/.
      // Es la ÚNICA fuente que da TODOS los avisos VIVOS (~597) sin los 404
      // zombies del sitemap ni el cap del menú. department/city se infieren del
      // aviso mismo en extractAvisoRaw.
      //
      // ⭐ UPSERT INCREMENTAL POR LOTES: en vez de acumular los 597 en memoria y
      // hacer un solo upsert al final (frágil: un blip de red de 40 min lo pierde
      // todo), guardamos cada FLUSH_EVERY avisos. Así un fallo solo pierde el lote
      // en curso, no las 40 minutos de trabajo.
      const FLUSH_EVERY = 40;
      log.info('Listando avisos desde blog archive (paginación completa)…');
      const { avisos, cortes } = await listAvisosFromArchive(page);
      enElListado = avisos.length;
      listadoCortado = cortes.length > 0;
      errors.push(...cortes.map((message) => ({ message })));
      log.info(`  ${avisos.length} avisos vivos en archive`);
      const targets = args.maxAvisos ? avisos.slice(0, args.maxAvisos) : avisos;
      let i = 0;
      let batch: Remate[] = [];
      for (const aviso of targets) {
        i++;
        if (i % 25 === 0) log.info(`  …${i}/${targets.length} procesados (${remates.length} OK, ${savedTotal} guardados)`);
        try {
          const raw = await extractAvisoRaw(page, aviso, SIN_CONTEXTO);
          if (!raw) { errors.push({ message: `extract failed: ${aviso.url}` }); continue; }
          const remate = parseAviso(raw);
          if (!remate.source_id || !remate.city) {
            errors.push({ message: `aviso inválido (sin source_id o city): ${aviso.url}` });
            continue;
          }
          remates.push(remate);
          batch.push(remate);
          processed++;

          // Flush periódico
          if (batch.length >= FLUSH_EVERY) {
            const lote = batch;
            batch = [];
            await guardar(lote);
            if (caducada) break;
          }
        } catch (err) {
          errors.push({ message: `parse ${aviso.url}: ${(err as Error).message}` });
        }
      }
      // Flush final del lote restante
      if (batch.length > 0) await guardar(batch);
    } else if (args.useSitemap) {
      // MODO SITEMAP: lista exhaustiva (~800 URLs) directo de los sitemaps XML.
      // No requiere navegar el menú con paginación oculta. department/city
      // se inferirán del aviso mismo en `extractAvisoRaw`.
      log.info('Obteniendo lista de avisos desde sitemap…');
      const avisos = await listAvisosFromSitemap();
      log.info(`  ${avisos.length} avisos en sitemap`);

      const limit = args.maxAvisos ?? avisos.length;
      let i = 0;
      for (const aviso of avisos) {
        if (processed >= limit) {
          log.info(`Límite de --max=${args.maxAvisos} alcanzado. Cortando.`);
          break;
        }
        i++;
        if (i % 20 === 0) log.info(`  …${i}/${avisos.length} (${remates.length} OK)`);
        try {
          const raw = await extractAvisoRaw(page, aviso, {
            department_slug: '',
            city_slug: '',
            city_label: '',
          });
          if (!raw) {
            errors.push({ message: `extract failed: ${aviso.url}` });
            continue;
          }
          const remate = parseAviso(raw);
          if (!remate.source_id || !remate.city) {
            errors.push({ message: `aviso inválido (sin source_id o city): ${aviso.url}` });
            continue;
          }
          remates.push(remate);
          processed++;
        } catch (err) {
          errors.push({ message: `parse ${aviso.url}: ${(err as Error).message}` });
        }
      }
    } else if (args.useSitemapAlive) {
      // MODO SITEMAP-ALIVE: usa la lista pre-filtrada en _session/remates-sitemap-alive.json
      const alivePath = join(process.cwd(), '_session', 'remates-sitemap-alive.json');
      if (!existsSync(alivePath)) {
        throw new Error(`No existe ${alivePath}. Corre primero: tsx scripts/check-sitemap-alive.ts`);
      }
      const data = JSON.parse(readFileSync(alivePath, 'utf8')) as { urls: string[] };
      const avisos = data.urls.map((u) => ({
        url: u,
        slug: u.match(/\/remates-judiciales\/([^/]+)\/?$/)?.[1] ?? u,
        title: '',
      }));
      await procesarUrlsSueltas(avisos);
    } else {
      // MODO POR DEFECTO (sin flags) = cobertura COMPLETA: menú + sitemap-alive.
      // El menú lista ~112 avisos de los 7 deptos destacados; el sitemap-alive
      // aporta los ~20 sueltos en otros deptos (Norte de Santander, Magdalena,
      // vehículos, etc.). Se procesan secuencialmente y se deduplican en upsert.
      // MODO MENÚ: navega /departamento/x/ciudad/y/, útil para tests focalizados.
      log.info('Listando departamentos…');
      const departments = await listDepartments(page, args.dept);
      log.info(`  ${departments.length} departamento(s) a procesar`);

      for (const dept of departments) {
        log.info(`▶ ${dept.slug}`);
        const cities = await listCities(page, dept.url, args.city);
        log.info(`  ${cities.length} ciudad(es)`);

        for (const city of cities) {
          log.info(`  · ${city.label || city.slug}`);
          const avisos = await listAvisos(page, city.url);
          log.info(`    ${avisos.length} aviso(s)`);

          for (const aviso of avisos) {
            if (args.maxAvisos && processed >= args.maxAvisos) {
              log.info(`Límite de --max=${args.maxAvisos} alcanzado. Cortando.`);
              break;
            }
            try {
              const raw = await extractAvisoRaw(page, aviso, {
                department_slug: dept.slug,
                city_slug: city.slug,
                city_label: city.label,
              });
              if (!raw) {
                errors.push({ message: `extract failed: ${aviso.url}` });
                continue;
              }
              const remate = parseAviso(raw);
              if (!remate.source_id || !remate.city) {
                errors.push({ message: `aviso inválido (sin source_id o city): ${aviso.url}` });
                continue;
              }
              remates.push(remate);
              processed++;
            } catch (err) {
              errors.push({ message: `parse ${aviso.url}: ${(err as Error).message}` });
            }
          }

          if (args.maxAvisos && processed >= args.maxAvisos) break;
        }
        if (args.maxAvisos && processed >= args.maxAvisos) break;
      }

      // Si es modo default (sin --dept --city), agregamos el sitemap-alive
      // para cubrir avisos en deptos NO destacados (Cúcuta, Santa Marta, vehículos…).
      if (!args.dept && !args.city) {
        const alivePath = join(process.cwd(), '_session', 'remates-sitemap-alive.json');
        if (existsSync(alivePath)) {
          const data = JSON.parse(readFileSync(alivePath, 'utf8')) as { urls: string[] };
          // Solo URLs que NO procesamos ya (dedup por slug)
          const alreadySeenSlugs = new Set(remates.map((r) => r.source_id));
          const sueltas = data.urls
            .map((u) => ({
              url: u,
              slug: u.match(/\/remates-judiciales\/([^/]+)\/?$/)?.[1] ?? u,
              title: '',
            }))
            .filter((a) => !alreadySeenSlugs.has(a.slug));
          if (sueltas.length > 0) {
            await procesarUrlsSueltas(sueltas);
          }
        } else {
          log.warn(`No existe ${alivePath}. Para cobertura completa, corre: tsx scripts/check-sitemap-alive.ts`);
        }
      }
    }

    log.info(`Total remates parseados: ${remates.length}`);

    // 4. Upsert final.
    // En modo archive ya se hizo upsert INCREMENTAL por lotes durante el procesamiento,
    // así que NO re-upserteamos todo (evita un big-upsert frágil al final).
    // En los demás modos, los remates se acumularon y se guardan acá.
    if (!args.useArchive && remates.length > 0) await guardar(remates);
    log.info(`Guardados: ${savedTotal} filas`);

    // 5. Marcar inactivos (los que no se vieron en ESTE run)
    // Solo si scrapeamos cobertura COMPLETA: ni filtros (dept/city), ni límites
    // (max), ni modos parciales (sitemap-only o sitemap-alive-only). Si alguno
    // de esos flags está activo, este run NO vio todos los avisos y no debe
    // tocar is_active de los demás.
    // Run completo = sin filtros (dept/city) ni límites (max) ni modos parciales.
    // El modo archive SÍ es completo, si llegó al final del listado con la sesión viva y
    // guardó casi todo lo que enseñaba: lo que no se pudo leer no ha salido del portal.
    let incompleta = listadoCortado || caducada;
    const records_found = args.useArchive ? enElListado : remates.length;
    const entera = sePuedenDarBajas({ records_found, records_inserted: savedTotal, incompleta });
    const isFullRun = !!args.useArchive && !args.dept && !args.city && !args.maxAvisos && entera;
    let inactivated = 0;
    let bumped = 0;
    if (isFullRun) {
      try {
        const r = await markInactiveRemates(SOURCE, COUNTRY, runStartISO);
        bumped = r.incremented;
        inactivated = r.deactivated;
      } catch (causa) {
        incompleta = true;
        errors.push({ message: causa instanceof Error ? causa.message : String(causa) });
      }
    }

    await finishScrapingLog(logId, estadoDeCarga({ records_inserted: savedTotal, errors, incompleta }), {
      records_found,
      records_inserted: savedTotal,
      records_updated: 0,
      errors,
      meta: { run_start: runStartISO, bumped, inactivated },
    });

    return {
      records_found,
      records_inserted: savedTotal,
      records_inactivated: inactivated,
      errors,
      incompleta: incompleta || !entera,
    };
  } finally {
    await browser.close();
  }
}

// CLI
if (isEntrypoint(import.meta.url)) {
  run()
    .then((r) => {
      log.info('Done', r);
      process.exit(0);
    })
    .catch((e) => {
      log.error('Failed', e);
      process.exit(1);
    });
}
