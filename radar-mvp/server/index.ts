/**
 * Servidor local del Radar (entorno "real" de pruebas).
 *
 * Sirve un frontend que consulta Supabase EN VIVO vía /api/* — sin los topes
 * del HTML estático: todos los resultados de cada ciudad, todas las fotos,
 * paginado. Pensado para ver el alcance real con ejemplos reales.
 *
 * Uso: npm run serve   (o: tsx server/index.ts)   → http://localhost:8787
 */
import 'dotenv/config';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
// Import normal, igual que en `lib/supabase.ts`: con `createRequire` por un
// lado y `await import` por otro se cargaban dos instancias del módulo y el
// relleno de las tablas no se veía desde la otra.
import { filasCargadas as filasDemoCargadas } from './demo/cliente-falso.js';
import { DEMO_ELIGE_QUIEN, MODO_DEMO } from '../lib/supabase.js';
import { createLogger } from '../lib/logger.js';
import {
  queryPortal, queryBancos, queryRemates, queryTodas, facetsDeMemoria, facetsRemates, stats, ciudadesConAvisos, avisosContados, oportunidadesDelMapa, getProperty, remateBankFacets,
  warmStats, warmZonas, warmMetricas, destacados, warmDestacados,
  type ListQuery,
} from './queries.js';
import { parametrosGastos, warmParametrosGastos } from './parametros-gastos.js';
import { fichasDe, visiblesDe } from './destacados.js';
import { sinLaQueAbre } from './oportunidad-semanal.js';
import { IdentidadNoDisponible, registerUser, loginUser, refreshSession } from './auth.js';
import { solicitarRecuperacion, restablecerPassword } from './recuperar-password.js';
import { avisoDeRematesListo, CambioDeAvisoSchema } from './aviso-remates.js';
import { correoListo } from './correo.js';
import { analyzeProperty, marketOnly, rentalOnly } from './analysis.js';
import { MENSAJE_ANALISIS_CERRADO, puedeForzarAnalisis } from './analysis-access.js';
import { consumirCupo, estadoCupo, leerCupo } from './cupo.js';
import { estadoCupoReportes, leerCupoReportes, reporteSinGastar } from './cupo-reportes.js';
import {
  MENSAJE_RECHAZO,
  datosDeInmueble,
  decidirReporte,
  nombreArchivoReporte,
} from './reporte.js';
import { construirReporte } from './reporte-html.js';
import { fotoDelReporte } from './foto-del-reporte.js';
import { construirResumenCuenta, nombreArchivoResumen } from './resumen-cuenta.js';
import { warmCityPools } from '../engine/zone-comps.js';
import { planDe, redactarLista, redactarMixta, redactar, resumenBloqueo, accesoInmueble, accesoRemateFicha, accesoSinGastar } from './acceso.js';
import {
  consumirConsulta, estadoConsultas, leerConsultas, puedeAdjuntar, validarAdjunto, LIMITE_CONSULTAS_FREE,
} from './asistente.js';
import { asistenteDisponible, preguntarAlAsistente } from './asistente-n8n.js';
import { buscarParaAsistente, olvidarBusqueda, tomarBusqueda } from './asistente-busqueda.js';
import { parseHito } from './bienvenida.js';
import { auditoriaHabilitada, detalleDeComparables } from './comparables-detalle.js';
import { esWord, textoDeWord } from './asistente-word.js';
import { CUERPO_CORRIENTE, pedirSitio, pesoDeclarado, siSeVa } from './adjuntos-en-curso.js';
import { CuentaLlena } from './account-metadata.js';
import { getUserFromToken, listFavorites, toggleFavorite, favoriteProperties, propiedadesPorReferencia } from './favorites.js';
import {
  activarPlanDemo,
  deleteAlert,
  exportAccount,
  exportAccountCsv,
  getAccount,
  getAdminOperationMetrics,
  getAdminSummary,
  getAdminZoneOpportunities,
  listAdminPlanInterests,
  updateAdminExpenseParameters,
  listPlans,
  registerPlanInterest,
  devolverConsulta,
  gastarConsulta,
  gastarFicha,
  gastarReporte,
  guardarAvisoDeRemates,
  guardarConsentimientos,
  registrarHito,
  saveAlert,
  syncAccount,
  updateAdminSubscription,
} from './account.js';
import {
  allowCrossOriginImageEmbedding,
  applySecurityHeaders,
  contentTypeFor,
  createRequestId,
} from './http-security.js';
import { estadoDelCatalogo } from './estado-catalogo.js';
import { checkRateLimit, clientAddress, type RateLimitPolicy } from './rate-limit.js';
import type { MetaPagina } from './seo.js';
import { CambioDeConsentimientoSchema } from './consentimiento.js';
import { mapaDeAvisos } from './mapa.js';
import { ubicacionDeFicha } from './ubicacion.js';
import { comprimido } from './estaticos.js';
import { conPartes } from './partes.js';
import { env, sinDireccionPublica } from '../lib/env.js';
import { queFalta, SIN_DIRECCION } from '../lib/que-falta.js';
import {
  alertDispatchEnabled,
  parseAlertDispatchCanary,
  runAlertDispatch,
  type AlertDispatchCanary,
} from './notifications.js';
import {
  createWompiCheckout,
  getWompiPayment,
  processWompiEvent,
  estadoDelCobro,
} from './payments.js';

const log = createLogger('server');
const PORT = Number(process.env.PORT || 8787);
const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), 'public');
const SHUTDOWN_TIMEOUT_MS = 10_000;
/**
 * Hay algo que esperar antes de aceptar trafico?
 *
 * Como servidor propio si: `/ready` devuelve 503 hasta que el puerto esta
 * escuchando, para que la plataforma no mande peticiones a un proceso a medio
 * arrancar. Se pone a true en el callback de `server.listen`.
 *
 * En Vercel NO hay nada que esperar: si la funcion se esta ejecutando, ya esta
 * lista. Y como ese callback nunca corre alli, sin esto `/ready` responderia 503
 * para siempre y cualquier monitor daria el servicio por caido.
 */
let serviceReady = Boolean(process.env.VERCEL);
let shuttingDown = false;

/**
 * Desde dónde compensa comprimir.
 *
 * Por debajo del tamaño de un paquete de red no se gana nada —el cuerpo viaja en
 * el mismo viaje comprimido o no— y sí se paga el CPU. La inmensa mayoría de las
 * respuestas de esta API (un `ok: true`, un cupo, una config) caen aquí.
 */
const MIN_GZIP = 1400;

/**
 * Respuesta JSON, comprimida cuando vale la pena.
 *
 * El detonante fue la portada: al pasar de 33 fichas a ~190 la respuesta se iba a
 * 240 KB, que en un móvil colombiano es medio segundo de espera antes de ver la
 * primera tarjeta. El mismo JSON comprime un 85% —es texto con las mismas veinte
 * claves repetidas cientos de veces—, así que la portada entera pesa menos
 * comprimida que las 33 fichas de antes en crudo. Los listados paginados, que
 * tienen exactamente la misma forma, se benefician igual sin tocarlos.
 *
 * `gzipSync` y no la versión asíncrona a propósito: comprimir 240 KB cuesta unos
 * pocos milisegundos y este servidor atiende a un puñado de usuarios, así que
 * bloquear el bucle ese rato es mejor negocio que la complejidad de volver
 * asíncronas las ~60 llamadas a esta función.
 *
 * `Vary` es obligatorio, no decorativo: sin él una caché intermedia puede servirle
 * el cuerpo comprimido a un cliente que no pidió gzip.
 */
function sendJSON(res: import('node:http').ServerResponse, status: number, body: unknown) {
  const payload = Buffer.from(JSON.stringify(body), 'utf8');
  const cabeceras: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    Vary: 'Accept-Encoding',
  };
  const acepta = String(res.req?.headers['accept-encoding'] ?? '');
  if (payload.length < MIN_GZIP || !/\bgzip\b/i.test(acepta)) {
    res.writeHead(status, cabeceras);
    res.end(payload);
    return;
  }
  const comprimido = gzipSync(payload);
  res.writeHead(status, { ...cabeceras, 'Content-Encoding': 'gzip' });
  res.end(comprimido);
}

function sendDownload(
  res: import('node:http').ServerResponse,
  filename: string,
  body: unknown,
) {
  const payload = JSON.stringify(body, null, 2);
  res.writeHead(200, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Disposition': `attachment; filename="${filename}"`,
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

function sendTextDownload(
  res: import('node:http').ServerResponse,
  filename: string,
  contentType: string,
  body: string,
) {
  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Disposition': `attachment; filename="${filename}"`,
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function rateLimited(
  res: import('node:http').ServerResponse,
  key: string,
  policy: RateLimitPolicy,
): boolean {
  const result = checkRateLimit(key, policy);
  if (result.allowed) return false;
  res.setHeader('Retry-After', String(result.retryAfterSeconds));
  sendJSON(res, 429, {
    ok: false,
    error: 'Demasiadas solicitudes. Intenta de nuevo más tarde.',
    retryAfterSeconds: result.retryAfterSeconds,
  });
  return true;
}

export async function readJsonBody(
  req: import('node:http').IncomingMessage,
  maxBytes = 1_000_000,
): Promise<unknown> {
  return new Promise((resolve) => {
    // Se juntan los bytes y se leen al final: pasar cada trozo a texto por su cuenta
    // rompe la tilde o la ñ que caiga justo entre dos.
    const trozos: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > maxBytes) { req.destroy(); resolve({}); return; } // límite anti-abuso
      trozos.push(c);
    });
    req.on('end', () => { try { resolve(size ? JSON.parse(Buffer.concat(trozos).toString('utf8')) : {}); } catch { resolve({}); } });
    req.on('error', () => resolve({}));
  });
}

/**
 * Tope de cuerpo para la ruta del asistente.
 *
 * Un adjunto de 10 MB pesa cerca de 13,4 MB una vez codificado en base64 —crece un
 * tercio— y encima viaja la pregunta. 16 MB deja margen para eso sin abrir la
 * puerta a cualquier cosa: el resto del servidor sigue con su millón de bytes,
 * que es de sobra para lo que mandan las demás rutas.
 */
const MAX_CUERPO_ASISTENTE = 16 * 1024 * 1024;

const ADJUNTAR_REQUIERE_PLAN = {
  ok: false,
  motivo: 'adjunto_requiere_plan',
  error: 'Adjuntar documentos e imágenes es parte de Radar Pro. '
    + 'Puedes preguntarme lo que necesites escribiéndolo.',
};

/**
 * Compara dos secretos sin filtrar cuál era por el tiempo que tarda en fallar.
 *
 * Con `!==` la comparación se corta en el primer carácter distinto, así que medir
 * muchas peticiones deja adivinarlo letra a letra. `timingSafeEqual` exige que las
 * dos entradas midan lo mismo, de ahí el hash previo: iguala la longitud sin
 * revelar la del secreto.
 */
function igualEnTiempoFijo(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb);
}

/** Token Bearer de la petición, si viene. */
const bearer = (req: import('node:http').IncomingMessage): string | null =>
  (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '') || null;

/**
 * Gasta una ficha del cupo mensual si esta lo requiere y al usuario le queda.
 *
 * Solo se escribe cuando de verdad se consume una unidad nueva: reabrir algo ya
 * abierto, ser suscriptor o ser anónimo no producen ninguna escritura. Devuelve
 * el estado que necesita el control de acceso para decidir.
 *
 * Un fallo al guardar NO bloquea la respuesta: se registra y se sirve la ficha.
 * Perder la cuenta de una unidad es mucho menos grave que negarle a un usuario
 * legítimo algo que sí puede ver.
 */
async function gastarCupoSiHaceFalta(
  usuario: Awaited<ReturnType<typeof getUserFromToken>>,
  plan: ReturnType<typeof planDe>,
  id: string,
  kind: 'portal' | 'banco' | 'remate',
  row: Record<string, any>,
): Promise<{ desbloqueada: boolean; restantes: number | null }> {
  const cupo = usuario?.cupo ?? leerCupo(null);
  const estadoPrevio = estadoCupo(cupo, plan);
  if (plan !== 'free' || !usuario) {
    return { desbloqueada: false, restantes: estadoPrevio.restantes };
  }

  // Si la ficha no es de pago no se toca el cupo: cobrar por algo que ya era
  // gratis vaciaría el cupo del usuario sin darle nada a cambio.
  const requierePago = kind === 'remate'
    ? accesoRemateFicha(row as any, 'anonimo').completa === false
    : accesoInmueble(row.crece_tier, 'anonimo').completa === false;
  if (!requierePago) return { desbloqueada: false, restantes: estadoPrevio.restantes };

  let consumo = consumirCupo(cupo, id, 'free');
  if (consumo.consumido) {
    try {
      // La copia que trae la petición puede ir atrasada: la última palabra es de la cuenta.
      consumo = await gastarFicha(usuario.id, id);
      if (usuario.cupo) usuario.cupo = consumo.cupo;
    } catch (e) {
      log.error(`cupo ${usuario.id.slice(0, 8)}: no se pudo registrar el desbloqueo`, e);
    }
  }
  return { desbloqueada: consumo.permitido, restantes: estadoCupo(consumo.cupo, 'free').restantes };
}

/** ¿Esta ficha está cerrada para el plan gratuito, o el Radar se la enseña a cualquiera? */
function fichaDePago(kind: 'portal' | 'banco' | 'remate', fila: any): boolean {
  return !(kind === 'remate' ? accesoRemateFicha(fila, 'free') : accesoInmueble(fila.crece_tier, 'free')).completa;
}

/**
 * Lo que hay que ir a buscar para un reporte: los parecidos, el arriendo y la foto.
 *
 * Nada de esto lo detiene: si una consulta falla, el reporte sale y dice que no se pudo volver a comparar.
 * Negarle a alguien un documento que ya pagó por una consulta auxiliar sería peor que darle una parte menos.
 */
async function loDelReporte(kind: 'portal' | 'banco' | 'remate', id: string, fila: Record<string, any>) {
  const o = <T>(que: string, consulta: Promise<T>): Promise<T | null> => consulta.catch((causa) => {
    log.error(`reporte de ${id}: no se pudo consultar ${que}: ${String(causa)}`);
    return null;
  });
  // Un remate se mide contra su avalúo, no contra el mercado, y no trae fotos.
  if (kind === 'remate') return { mercado: null, arriendo: null, foto: null };
  const [mercado, arriendo, foto] = await Promise.all([
    o('el mercado', marketOnly(kind, id)), o('el arriendo', rentalOnly(kind, id)), fotoDelReporte(fila),
  ]);
  return { mercado, arriendo, foto };
}

function parseListQuery(url: URL): ListQuery {
  const g = (k: string) => url.searchParams.get(k) ?? undefined;
  const n = (k: string) => (g(k) ? Number(g(k)) : undefined);
  return {
    city: g('city'),
    zone: g('zone'),
    type: g('type'),
    priceMin: n('priceMin'),
    priceMax: n('priceMax'),
    areaMin: n('areaMin'),
    areaMax: n('areaMax'),
    bedroomsMin: n('bedroomsMin'),
    stratumMin: n('stratumMin'),
    stratumMax: n('stratumMax'),
    opp: (g('opp') as ListQuery['opp']) ?? '',
    order: g('order'),
    page: n('page'),
    pageSize: n('pageSize'),
    past: g('past'),
    bank: g('bank'),
    tier: g('tier'),
    bidMin: n('bidMin'),
    bidMax: n('bidMax'),
  };
}

/**
 * El dominio público, para las URLs absolutas que exigen el mapa del sitio y la
 * etiqueta canónica.
 *
 * Sale de `RADAR_PUBLIC_URL` cuando está puesta y, si no, del `Host` de la
 * petición. Así el mismo binario sirve en pruebas y en el dominio definitivo sin
 * tocar código —el documento del cliente avisa de que el dominio de hoy es de
 * staging— y sin dejar una URL cableada que apunte al sitio equivocado el día del
 * cambio. El `Host` se limpia porque llega del cliente y acaba dentro del HTML.
 */
function baseUrlDe(req: import('node:http').IncomingMessage): string {
  const configurada = process.env.RADAR_PUBLIC_URL?.trim();
  if (configurada) return configurada.replace(/\/+$/, '');
  const host = String(req.headers.host ?? '').trim();
  if (!/^[a-z0-9.-]+(:\d+)?$/i.test(host)) return '';
  const protocolo = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim()
    || (host.startsWith('localhost') || host.startsWith('127.') ? 'http' : 'https');
  return `${protocolo === 'http' ? 'http' : 'https'}://${host}`;
}

/**
 * Los metadatos y el bloque de enlaces se inyectan en el HTML servido, no se
 * pintan desde el navegador: un rastreador no ejecuta la aplicación, así que todo
 * lo que dependa de `app.js` para existir, para él no existe.
 */
async function inyectarSeo(html: string, meta: MetaPagina, base: string): Promise<string> {
  const { bloqueSeoHtml } = await import('./seo.js');
  const e = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

  let salida = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${e(meta.title)}</title>`);
  const cabeza = [
    `<meta name="description" content="${e(meta.description)}">`,
    base ? `<link rel="canonical" href="${e(base + meta.canonical)}">` : '',
    `<meta property="og:title" content="${e(meta.title)}">`,
    `<meta property="og:description" content="${e(meta.description)}">`,
    `<meta property="og:type" content="website">`,
    base ? `<meta property="og:url" content="${e(base + (meta.enlace ?? meta.canonical))}">` : '',
  ].filter(Boolean).join('\n  ');
  salida = salida.replace('</head>', `  ${cabeza}\n</head>`);

  // El bloque va donde pidió el cliente: al final, después del aviso legal. Si el
  // marcador no está —o el inventario no da para ninguna columna— la página se
  // sirve igual: esto no puede ser motivo de que el sitio deje de cargar.
  if (salida.includes('<!--SEO-ENLACES-->')) {
    salida = salida.replace('<!--SEO-ENLACES-->', await bloqueSeoHtml().catch(() => ''));
  }
  return salida;
}

async function serveStatic(
  res: import('node:http').ServerResponse,
  pathname: string,
  seo?: { url: URL; base: string },
) {
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  // Evita traversal
  if (rel.includes('..')) {
    res.writeHead(403).end('Forbidden');
    return;
  }
  try {
    const file = join(PUBLIC, rel);
    const buf = await readFile(file);
    const contentType = contentTypeFor(file);
    const pagina = contentType.startsWith('text/html') ? await conPartes(buf.toString('utf8')) : null;
    if (seo && pagina !== null) {
      const { metaDeEnlace } = await import('./vista-previa.js');
      const meta = await metaDeEnlace(seo.url.searchParams);
      const html = await inyectarSeo(pagina, meta, seo.base);
      res.writeHead(200, {
        'Content-Type': contentType,
        'Cache-Control': 'no-cache, must-revalidate',
        // El mapa y la canónica también en la cabecera, no solo en el `<head>`.
        //
        // Un rastreador que solo hace `HEAD` —o que corta la descarga al ver el
        // tamaño— no llega a leer el HTML, así que hoy no encontraba ninguna de
        // las dos. Es la misma información que ya está dentro; lo que cambia es
        // que ahora se puede obtener sin bajarse la página entera.
        Link: [
          `<${seo.base}/sitemap.xml>; rel="sitemap"; type="application/xml"`,
          `<${seo.base}${meta.canonical}>; rel="canonical"`,
        ].join(', '),
      });
      res.end(html);
      return;
    }
    allowCrossOriginImageEmbedding(res, contentType);
    const gzip = comprimido(pagina === null ? buf : Buffer.from(pagina, 'utf8'), contentType, res.req?.headers['accept-encoding']);
    // no-cache: el navegador SIEMPRE revalida los estáticos. Evita el bug de
    // assets desincronizados (HTML nuevo + app.js viejo cacheado → pantalla
    // colgada). Lo de `vendor/` lleva la versión en la ruta: ese no cambia nunca.
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': rel.startsWith('vendor/') ? 'public, max-age=31536000, immutable' : 'no-cache, must-revalidate',
      Vary: 'Accept-Encoding',
      ...(gzip ? { 'Content-Encoding': 'gzip' } : {}),
    });
    res.end(gzip ?? pagina ?? buf);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('No encontrado');
  }
}

/**
 * La dirección pedida, o null si no es una dirección.
 *
 * Hay rutas que el analizador HTTP de Node acepta y `URL` no: con `GET //[` lanza
 * `ERR_INVALID_URL`. Sin atraparlo aquí, esa excepción era un rechazo sin
 * capturar y una sola petición dejaba el Radar sin servicio para todo el mundo.
 */
function direccionDe(req: IncomingMessage): URL | null {
  try {
    return new URL(req.url ?? '/', `http://localhost:${PORT}`);
  } catch {
    return null;
  }
}

/**
 * El manejador de TODAS las peticiones. No rechaza nunca: lo que falle se
 * responde o corta su conexión, y las demás siguen atendidas.
 *
 * Va suelto y exportado, en vez de dentro del `createServer`, porque en Vercel
 * este modulo se IMPORTA para sacar el handler y alli no hay un proceso que
 * escuche un puerto: cada peticion entra en una funcion. Como servidor propio
 * (contenedor, local) se sigue usando igual, via el `createServer` de abajo.
 */
export async function manejarPeticion(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const requestId = createRequestId();
  applySecurityHeaders(res, requestId);
  const url = direccionDe(req);
  if (!url) return sendJSON(res, 400, { error: 'Petición mal formada', requestId });
  const path = url.pathname;
  try {
    // Health check de la plataforma (EasyPanel/Railway). Debe ser barato y NO tocar
    // la base: si Supabase va lento, el contenedor no debe darse por muerto.
    if (path === '/health') {
      return sendJSON(res, 200, {
        ok: true,
        status: shuttingDown ? 'stopping' : 'alive',
        uptime_s: Math.round(process.uptime()),
        // Si el modo demo está puesto y con cuántas filas. Desde fuera no había
        // forma de saberlo: el 10/10/2026 se desplegó con `RADAR_DEMO_DATOS=1`
        // guardada en el panel pero sin aplicar al contenedor, y se tardó una
        // ronda entera de pruebas en descubrir que la variable no llegaba al
        // proceso. Dos campos lo dicen de un vistazo, y no filtran nada.
        demo: MODO_DEMO,
        demo_filas: MODO_DEMO ? filasDemoCargadas() : undefined,
        // De dónde salieron los datos y, si no salieron, por qué. Es lo único
        // que se puede mirar desde fuera cuando el sitio no carga y no se tiene
        // el panel delante. No filtra nada: ni credenciales ni el origen real.
        demo_origen: MODO_DEMO ? estadoDemo.origen : undefined,
        demo_error: MODO_DEMO && estadoDemo.error ? estadoDemo.error.slice(0, 180) : undefined,
      });
    }
    // Readiness separada de liveness: durante un despliegue EasyPanel deja de
    // enviar tráfico antes de que cerremos conexiones existentes.
    if (path === '/ready') {
      const ready = serviceReady && !shuttingDown;
      return sendJSON(res, ready ? 200 : 503, {
        ok: ready,
        status: shuttingDown ? 'stopping' : ready ? 'ready' : 'starting',
        uptime_s: Math.round(process.uptime()),
        // Se cuenta, pero no cambia el código: sacar de servicio la única réplica por un
        // tropiezo de la base dejaría sin web también lo que no la necesita.
        catalogo: ready ? await estadoDelCatalogo() : undefined,
        aviso: sinDireccionPublica() ? SIN_DIRECCION : undefined,
      });
    }
    if (path.startsWith('/api/')) {
      if (path === '/api/payments/wompi/events') {
        if (req.method !== 'POST') return sendJSON(res, 405, { ok: false, error: 'Método no permitido' });
        const checksumHeader = req.headers['x-event-checksum'];
        const checksum = Array.isArray(checksumHeader) ? checksumHeader[0] : checksumHeader;
        const result = await processWompiEvent(await readJsonBody(req), checksum);
        return sendJSON(res, result.status, result);
      }
      if (path === '/api/plans') {
        if (req.method !== 'GET') return sendJSON(res, 405, { ok: false, error: 'Método no permitido' });
        return sendJSON(res, 200, { ok: true, ...listPlans() });
      }
      if (path === '/api/internal/alerts/run' || path === '/api/internal/alerts/canary') {
        if (req.method !== 'POST') return sendJSON(res, 405, { ok: false, error: 'Método no permitido' });
        if (!env.ALERTS_CRON_SECRET) {
          return sendJSON(res, 503, { ok: false, configured: false, error: 'Despacho de alertas no configurado' });
        }
        if (!igualEnTiempoFijo(bearer(req) ?? '', env.ALERTS_CRON_SECRET)) {
          return sendJSON(res, 401, { ok: false, error: 'Credencial de proceso inválida' });
        }
        let canary: AlertDispatchCanary | undefined;
        if (path.endsWith('/canary')) {
          const parsedCanary = parseAlertDispatchCanary(await readJsonBody(req));
          if (!parsedCanary.ok || !parsedCanary.canary) {
            return sendJSON(res, 400, parsedCanary.ok
              ? { ok: false, error: 'La prueba canario requiere correo e identificador de alerta' }
              : parsedCanary);
          }
          canary = parsedCanary.canary;
        }
        const result = await runAlertDispatch(new Date(), canary);
        return sendJSON(res, result.ok ? 200 : result.configured ? 207 : 503, result);
      }
      // ── Auth (POST) ──
      if (path === '/api/auth/register' || path === '/api/auth/login') {
        if (req.method !== 'POST') return sendJSON(res, 405, { ok: false, error: 'Método no permitido' });
        if (rateLimited(res, `auth:${clientAddress(req)}`, { limit: 20, windowMs: 15 * 60 * 1000 })) return;
        const body = await readJsonBody(req);
        const result = path.endsWith('register') ? await registerUser(body) : await loginUser(body);
        return sendJSON(res, result.ok ? 200 : 400, result);
      }
      // Pedir el enlace para recuperar la contraseña. Límite estrecho y por
      // dirección IP: cada petición legítima manda un correo a otra persona, así
      // que sin tope este formulario sería una herramienta para inundar buzones
      // ajenos a nuestra costa y con nuestro remitente. Cinco por hora cubre de
      // sobra a quien se equivoca de correo un par de veces.
      if (path === '/api/auth/recover') {
        if (req.method !== 'POST') return sendJSON(res, 405, { ok: false, error: 'Método no permitido' });
        if (rateLimited(res, `recover:${clientAddress(req)}`, { limit: 5, windowMs: 60 * 60 * 1000 })) return;
        const r = await solicitarRecuperacion(await readJsonBody(req));
        // 200 siempre que la petición esté bien formada, incluso si el correo no
        // tiene cuenta: el código de estado no puede delatar lo que el mensaje
        // calla.
        return sendJSON(res, r.ok ? 200 : 400, r);
      }
      // Poner la contraseña nueva con el token del correo. El límite protege de
      // probar tokens a lo bruto; el token en sí ya caduca y es de un solo uso.
      if (path === '/api/auth/password') {
        if (req.method !== 'POST') return sendJSON(res, 405, { ok: false, error: 'Método no permitido' });
        if (rateLimited(res, `password:${clientAddress(req)}`, { limit: 10, windowMs: 60 * 60 * 1000 })) return;
        const r = await restablecerPassword(await readJsonBody(req));
        return sendJSON(res, r.ok ? 200 : 400, r);
      }
      // Renovar la sesión. Su propio límite, más holgado que el del inicio de
      // sesión: renovar es una operación legítima y frecuente —una vez por hora
      // por pestaña abierta— y compartir cubo con el login dejaría a alguien con
      // varias pestañas sin poder entrar.
      if (path === '/api/auth/refresh') {
        if (req.method !== 'POST') return sendJSON(res, 405, { ok: false, error: 'Método no permitido' });
        if (rateLimited(res, `refresh:${clientAddress(req)}`, { limit: 60, windowMs: 60 * 60 * 1000 })) return;
        const r = await refreshSession(await readJsonBody(req));
        return sendJSON(res, r.ok ? 200 : 401, r);
      }
      // ── Cuenta, planes, alertas persistentes y asistente ──
      //
      // Todo lo que hay aquí dentro exige sesión, y por eso comparten bloque: la
      // comprobación se hace UNA vez, arriba. El asistente entra por el mismo
      // camino aunque su ruta no empiece por `/api/account` —lo pidió el cliente:
      // el anónimo ni siquiera ve el botón—; añadirlo aquí evita repetir la
      // validación en otro sitio, que es como se acaba teniendo una ruta que se
      // olvidó de hacerla.
      if (path.startsWith('/api/account') || path === '/api/asistente') {
        const user = await getUserFromToken(bearer(req));
        if (!user) return sendJSON(res, 401, { ok: false, error: 'Inicia sesión para administrar tu Radar' });

        if (path === '/api/account' && req.method === 'GET') {
          return sendJSON(res, 200, { ok: true, account: await getAccount(user.id) });
        }
        if (path === '/api/account/sync' && req.method === 'POST') {
          if (rateLimited(res, `account-write:${user.id}`, { limit: 120, windowMs: 60 * 60 * 1000 })) return;
          const result = await syncAccount(user.id, await readJsonBody(req));
          return sendJSON(res, result.ok ? 200 : 400, result);
        }
        // Un primer paso cumplido. Lo marca el navegador cuando el usuario cierra
        // la bienvenida, termina el recorrido o guarda sus preferencias.
        if (path === '/api/account/consents' && req.method === 'POST') {
          if (rateLimited(res, `consents:${user.id}`, { limit: 30, windowMs: 60 * 60 * 1000 })) return;
          const cambio = CambioDeConsentimientoSchema.safeParse(await readJsonBody(req));
          if (!cambio.success) return sendJSON(res, 400, { ok: false, error: 'No pudimos guardar tu respuesta.' });
          return sendJSON(res, 200, { ok: true, account: await guardarConsentimientos(user.id, cambio.data) });
        }
        if (path === '/api/account/aviso-remates' && req.method === 'POST') {
          if (rateLimited(res, `aviso-remates:${user.id}`, { limit: 30, windowMs: 60 * 60 * 1000 })) return;
          const cambio = CambioDeAvisoSchema.safeParse(await readJsonBody(req));
          if (!cambio.success) return sendJSON(res, 400, { ok: false, error: 'No pudimos guardar el cambio.' });
          // Apagarlo se puede siempre. Encenderlo, solo si hay quien lo mande.
          if (cambio.data.active && !(avisoDeRematesListo() && await alertDispatchEnabled())) {
            return sendJSON(res, 409, { ok: false, error: 'Este aviso todavía no está disponible.' });
          }
          return sendJSON(res, 200, { ok: true, account: await guardarAvisoDeRemates(user.id, cambio.data.active) });
        }
        if (path === '/api/account/hito' && req.method === 'POST') {
          if (rateLimited(res, `hito:${user.id}`, { limit: 60, windowMs: 60 * 60 * 1000 })) return;
          const cuerpo = (await readJsonBody(req)) as { hito?: unknown };
          const hito = parseHito(cuerpo.hito);
          if (!hito) return sendJSON(res, 400, { ok: false, error: 'Paso desconocido' });
          return sendJSON(res, 200, { ok: true, hitos: await registrarHito(user.id, hito) });
        }
        if (path === '/api/account/alerts' && req.method === 'POST') {
          if (rateLimited(res, `alert-write:${user.id}`, { limit: 30, windowMs: 60 * 60 * 1000 })) return;
          const result = await saveAlert(user.id, await readJsonBody(req));
          return sendJSON(res, result.ok ? 200 : 400, result);
        }
        // Una pregunta al asistente. Requiere sesión —está dentro del bloque que ya
        // exigió `user`—, que es justamente lo que pidió el cliente: el anónimo ni
        // siquiera ve el botón.
        if (path === '/api/asistente' && req.method === 'POST') {
          if (!asistenteDisponible()) {
            return sendJSON(res, 503, { ok: false, error: 'El asistente no está disponible en este momento.' });
          }
          // Un tope por hora además del cupo mensual. El cupo protege la factura;
          // esto protege del bucle: una pestaña con un script disparando preguntas
          // se comería las 30 del mes en un minuto y el usuario ni se enteraría.
          if (rateLimited(res, `asistente:${user.id}`, { limit: 30, windowMs: 60 * 60 * 1000 })) return;

          // Un adjunto pesa: si no puede adjuntar o no queda sitio, se dice antes de leerlo.
          const peso = pesoDeclarado(req);
          const conPlan = puedeAdjuntar(planDe(user));
          const pesado = peso === null ? conPlan : peso > CUERPO_CORRIENTE;
          if (pesado && !conPlan) return sendJSON(res, 403, ADJUNTAR_REQUIERE_PLAN);
          const ocuparSitio = (): boolean => {
            const sitio = pedirSitio(user.id, res);
            if (!sitio.ok) sendJSON(res, 429, sitio);
            return sitio.ok;
          };
          if (pesado && !ocuparSitio()) return;
          const abandono = siSeVa(res);

          const cuerpo = (await readJsonBody(req, pesado ? MAX_CUERPO_ASISTENTE : CUERPO_CORRIENTE)) as Record<string, unknown>;
          const pregunta = String(cuerpo.pregunta ?? '').trim();
          if (!pregunta) return sendJSON(res, 400, { ok: false, error: 'Escribe una pregunta.' });
          if (pregunta.length > 4_000) {
            return sendJSON(res, 400, { ok: false, error: 'La pregunta es demasiado larga. Resúmela un poco.' });
          }

          // El adjunto se valida ANTES de gastar cupo: rechazar un archivo por
          // pesado no puede costarle al usuario una de sus consultas del mes.
          let adjunto: { nombre: string; mime: string; base64: string } | undefined;
          if (cuerpo.adjunto && typeof cuerpo.adjunto === 'object') {
            // Adjuntar es del plan de pago. Un documento entra completo en la
            // ventana de contexto de cada turno siguiente, así que cuesta varias
            // veces lo que una pregunta suelta. Se comprueba aquí y no solo en la
            // interfaz: quien quiera saltárselo solo tiene que llamar a la ruta.
            if (!conPlan) return sendJSON(res, 403, ADJUNTAR_REQUIERE_PLAN);
            if (!pesado && !ocuparSitio()) return;
            const a = cuerpo.adjunto as Record<string, unknown>;
            const nombre = String(a.nombre ?? '');
            const base64 = String(a.base64 ?? '');
            // El tamaño real es el de los bytes, no el de la cadena: base64 abulta
            // un tercio, y medir la cadena rechazaría archivos de 7,5 MB diciendo
            // que pasan de 10.
            const bytes = Math.floor((base64.length * 3) / 4);
            const v = validarAdjunto(nombre, bytes);
            if (!v.ok) return sendJSON(res, 400, { ok: false, error: v.error });
            adjunto = { nombre, mime: String(a.mime ?? ''), base64 };

            // Word se convierte a texto aquí, porque n8n no sabe abrirlo. Sale
            // como texto plano, así que el workflow lo trata igual que un .txt y
            // no necesita saber que los Word existen. Esto ocurre ANTES de gastar
            // cupo: un documento que no se puede leer no puede costarle al usuario
            // una de sus consultas del mes.
            if (esWord(nombre)) {
              const w = await textoDeWord(base64, nombre, { abandono });
              if (!w.ok) return sendJSON(res, 400, { ok: false, error: w.error });
              adjunto = {
                nombre,
                mime: 'text/plain',
                base64: Buffer.from(w.texto, 'utf8').toString('base64'),
              };
            }
          }

          // La consulta se aparta ANTES de preguntar y se devuelve si no hay respuesta.
          // Apuntarla después dejaba pasar dos preguntas a la vez con la última del mes.
          const planAsistente = planDe(user);
          const consultas = user.consultas ?? leerConsultas(null);
          let decision = consumirConsulta(consultas, planAsistente);
          let apartada = false;
          if (decision.permitido && planAsistente === 'free') {
            try {
              // La copia que trae la petición puede ir atrasada: la última palabra es de la cuenta.
              decision = await gastarConsulta(user.id);
              user.consultas = decision.consultas;
              apartada = decision.permitido;
            } catch (e) {
              // Si no se pudo escribir, la conversación sigue: perder una consulta
              // sin cobrar es mejor que negarle la respuesta a quien sí tenía cupo.
              log.error(`no se pudo registrar la consulta de ${user.id.slice(0, 8)}: ${String(e)}`);
            }
          }
          if (!decision.permitido) {
            return sendJSON(res, 429, {
              ok: false,
              motivo: decision.motivo,
              error: decision.motivo === 'agotado'
                ? `Se te acabaron las ${LIMITE_CONSULTAS_FREE} consultas de este mes.`
                : 'Crea tu cuenta para hablar con el asistente.',
              consultas: estadoConsultas(decision.consultas, planAsistente),
            });
          }

          // Se borra lo apuntado de la pregunta anterior ANTES de lanzar esta. Si
          // no, una pregunta que no busca nada («¿y los impuestos?») heredaría los
          // filtros de la anterior y la pantalla se movería sola.
          olvidarBusqueda(user.id);
          const r = await preguntarAlAsistente({ pregunta, sessionId: user.id, adjunto }, adjunto && abandono);
          // Si durante esta pregunta el agente buscó, la app aplica esa búsqueda:
          // filtros puestos, pestaña correcta y listado cargado. El chat lo cuenta,
          // no lo lista. Ver el bloque de acciones en `asistente-busqueda.ts`.
          const apuntada = r.ok ? tomarBusqueda(user.id) : undefined;
          if (!r.ok) olvidarBusqueda(user.id);
          const accion = apuntada
            ? {
              tipo: 'buscar' as const,
              fuente: apuntada.parametros.fuente,
              total: apuntada.total,
              filtros: {
                ciudad: apuntada.parametros.ciudad,
                tipo: apuntada.parametros.tipo,
                precioMin: apuntada.parametros.precioMin,
                precioMax: apuntada.parametros.precioMax,
                tier: apuntada.parametros.tier,
              },
            }
            : undefined;
          // Cobrar una consulta que falló por nuestro lado es cobrar por nada, y es
          // justamente cuando el usuario va a reintentar.
          let quedan = r.ok || apartada ? decision.consultas : consultas;
          if (!r.ok && apartada) {
            try {
              quedan = await devolverConsulta(user.id, decision.consultas);
              user.consultas = quedan;
            } catch (e) {
              log.error(`no se pudo devolver la consulta de ${user.id.slice(0, 8)}: ${String(e)}`);
            }
          }
          return sendJSON(res, r.ok ? 200 : 502, { ...r, accion, consultas: estadoConsultas(quedan, planAsistente) });
        }
        if (path.startsWith('/api/account/alerts/') && req.method === 'DELETE') {
          if (rateLimited(res, `alert-write:${user.id}`, { limit: 30, windowMs: 60 * 60 * 1000 })) return;
          const alertId = decodeURIComponent(path.slice('/api/account/alerts/'.length));
          if (!alertId) return sendJSON(res, 400, { ok: false, error: 'Alerta requerida' });
          return sendJSON(res, 200, await deleteAlert(user.id, alertId));
        }
        if (path === '/api/account/plan-interest' && req.method === 'POST') {
          if (rateLimited(res, `plan-interest:${user.id}`, { limit: 5, windowMs: 24 * 60 * 60 * 1000 })) return;
          const result = await registerPlanInterest(user.id, await readJsonBody(req));
          return sendJSON(res, result.ok ? 200 : 400, result);
        }
        if (path === '/api/account/activar-demo' && req.method === 'POST') {
          if (rateLimited(res, `activar-demo:${user.id}`, { limit: 5, windowMs: 60 * 60 * 1000 })) return;
          const result = await activarPlanDemo(user.id);
          return sendJSON(res, result.ok ? 200 : 403, result);
        }
        if (path === '/api/account/checkout' && req.method === 'POST') {
          if (rateLimited(res, `checkout:${user.id}`, { limit: 5, windowMs: 60 * 60 * 1000 })) return;
          const result = await createWompiCheckout(user);
          return sendJSON(res, result.ok ? 200 : result.status, result);
        }
        if (path === '/api/account/payment' && req.method === 'GET') {
          const result = await getWompiPayment(user.id, url.searchParams.get('reference'));
          return sendJSON(res, result.ok ? 200 : result.status, result);
        }
        if (path === '/api/account/export' && req.method === 'GET') {
          return sendDownload(res, `radar-cuenta-${user.id.slice(0, 8)}.json`, await exportAccount(user.id));
        }
        if (path === '/api/account/export.csv' && req.method === 'GET') {
          return sendTextDownload(
            res,
            `radar-seguimiento-${user.id.slice(0, 8)}.csv`,
            'text/csv; charset=utf-8',
            `\uFEFF${await exportAccountCsv(user.id)}`,
          );
        }
        // Resumen imprimible, el que sustituye al bot\u00F3n de JSON en la pantalla de
        // cuenta. La ruta JSON de arriba sigue viva para portabilidad de datos;
        // lo que cambia es qu\u00E9 se le ofrece al usuario por delante.
        if (path === '/api/account/resumen' && req.method === 'GET') {
          const [cuenta, guardados] = await Promise.all([getAccount(user.id), listFavorites(user.id)]);
          return sendTextDownload(
            res,
            nombreArchivoResumen(user.id),
            'text/html; charset=utf-8',
            construirResumenCuenta(cuenta, guardados.length, new Date().toISOString()),
          );
        }
        return sendJSON(res, 405, { ok: false, error: 'Método o ruta de cuenta no permitido' });
      }
      // ── Operación comercial para administradores ──
      if (path.startsWith('/api/admin/')) {
        const user = await getUserFromToken(bearer(req));
        if (!user) return sendJSON(res, 401, { ok: false, error: 'Inicia sesión' });
        if (path === '/api/admin/summary') {
          if (req.method !== 'GET') return sendJSON(res, 405, { ok: false, error: 'Método no permitido' });
          const summary = await getAdminSummary(user.id);
          if (!summary) return sendJSON(res, 403, { ok: false, error: 'Acceso reservado a administradores' });
          return sendJSON(res, 200, { ok: true, summary });
        }
        if (path === '/api/admin/oportunidades-por-zona') {
          if (req.method !== 'GET') return sendJSON(res, 405, { ok: false, error: 'Método no permitido' });
          // Va con límite propio aunque sea de solo lectura: la primera llamada
          // tras vencer la caché dispara ~60 consultas contra Supabase, y un
          // refresco compulsivo del panel podría castigar la base que sirve al
          // dashboard público.
          if (rateLimited(res, `admin-zonas:${user.id}`, { limit: 60, windowMs: 10 * 60 * 1000 })) return;
          const zonas = await getAdminZoneOpportunities(user.id);
          if (!zonas) return sendJSON(res, 403, { ok: false, error: 'Acceso reservado a administradores' });
          return sendJSON(res, 200, { ok: true, ...zonas });
        }
        if (path === '/api/admin/metricas') {
          if (req.method !== 'GET') return sendJSON(res, 405, { ok: false, error: 'Método no permitido' });
          const metricas = await getAdminOperationMetrics(user.id);
          if (!metricas) return sendJSON(res, 403, { ok: false, error: 'Acceso reservado a administradores' });
          return sendJSON(res, 200, { ok: true, ...metricas });
        }
        if (path === '/api/admin/parametros-gastos' && req.method === 'PUT') {
          // Límite propio y estrecho: esto cambia el número que ve TODO el
          // mundo en la calculadora, así que un script que lo machaque en bucle
          // es un problema de producto, no solo de carga.
          if (rateLimited(res, `admin-parametros:${user.id}`, { limit: 30, windowMs: 60 * 60 * 1000 })) return;
          const result = await updateAdminExpenseParameters(user.id, await readJsonBody(req));
          if (!result) return sendJSON(res, 403, { ok: false, error: 'Acceso reservado a administradores' });
          return sendJSON(res, result.ok ? 200 : 400, result);
        }
        if (path === '/api/admin/plan-interests') {
          if (req.method !== 'GET') return sendJSON(res, 405, { ok: false, error: 'Método no permitido' });
          const interests = await listAdminPlanInterests(user.id);
          if (!interests) return sendJSON(res, 403, { ok: false, error: 'Acceso reservado a administradores' });
          return sendJSON(res, 200, { ok: true, interests });
        }
        if (path.startsWith('/api/admin/subscriptions/') && req.method === 'PATCH') {
          if (rateLimited(res, `admin-subscription:${user.id}`, { limit: 60, windowMs: 60 * 60 * 1000 })) return;
          const targetUserId = decodeURIComponent(path.slice('/api/admin/subscriptions/'.length));
          if (!targetUserId) return sendJSON(res, 400, { ok: false, error: 'Usuario requerido' });
          const result = await updateAdminSubscription(user.id, targetUserId, await readJsonBody(req));
          if (!result) return sendJSON(res, 403, { ok: false, error: 'Acceso reservado a administradores' });
          return sendJSON(res, result.ok ? 200 : 400, result);
        }
        return sendJSON(res, 405, { ok: false, error: 'Método o ruta administrativa no permitido' });
      }
      // ── Favoritos (requieren Bearer token del usuario) ──
      // `/api/propiedades` entra aquí porque comparte todo lo de dentro: la
      // sesión, el cupo y el redactado de las fichas. Estaba fuera de esta
      // condición y por eso devolvía 404 en vez de responder — la guarda de
      // arriba solo dejaba pasar `/api/me` y los favoritos, así que el bloque
      // que la atendía no se alcanzaba nunca.
      if (path === '/api/me' || path === '/api/propiedades' || path.startsWith('/api/favorites')) {
        const token = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '') || null;
        const user = await getUserFromToken(token);
        if (path === '/api/me') return sendJSON(res, 200, { ok: !!user, user });
        // El mensaje ya no habla solo de favoritos: por aquí pasan también las
        // fichas de las simulaciones guardadas, y decirle a alguien que inicie
        // sesión «para usar favoritos» cuando venía de su lista de simulaciones
        // no explica nada.
        if (!user) return sendJSON(res, 401, { ok: false, error: 'Inicia sesión para acceder a tus guardados y simulaciones' });
        if (path === '/api/favorites/toggle') {
          if (req.method !== 'POST') return sendJSON(res, 405, { ok: false, error: 'Método no permitido' });
          const body = (await readJsonBody(req)) as { kind?: string; id?: string; favorited?: unknown };
          const comoLoQuiere = typeof body.favorited === 'boolean' ? body.favorited : undefined;
          if (!['portal', 'banco', 'remate'].includes(body.kind ?? '') || !body.id) {
            return sendJSON(res, 400, { ok: false, error: 'kind e id requeridos' });
          }
          try {
            return sendJSON(res, 200, { ok: true, ...await toggleFavorite(user.id, body.kind as any, body.id, comoLoQuiere) });
          } catch (error) {
            if (error instanceof CuentaLlena) return sendJSON(res, 409, { ok: false, error: error.message });
            throw error;
          }
        }
        if (path === '/api/favorites') {
          const full = url.searchParams.get('full') === '1';
          const favorites = await listFavorites(user.id);
          const rawProperties = full ? await favoriteProperties(user.id) : undefined;
          const userPlan = planDe(user);
          // El cupo también cuenta aquí. Sin este tercer argumento, una ficha que
          // el usuario YA abrió gastando una de sus 20 volvía a aparecer bloqueada
          // en Guardados, pidiéndole suscripción por algo que ya había pagado.
          const cupoFav = user?.cupo ?? leerCupo(null);
          const accesoFav = {
            desbloqueadas: cupoFav.desbloqueadas,
            restantes: estadoCupo(cupoFav, userPlan).restantes,
          };
          const abiertas = new Set(accesoFav.desbloqueadas ?? []);
          const properties = rawProperties?.map((property) => {
            const estado = {
              desbloqueada: abiertas.has(String(property.id)),
              restantes: accesoFav.restantes,
            };
            return redactar(
              property,
              property._kind === 'remate'
                ? accesoRemateFicha(property, userPlan, estado)
                : accesoInmueble(property.crece_tier, userPlan, estado),
            );
          });
          return sendJSON(res, 200, { ok: true, user, favorites, properties });
        }
        // Fichas concretas por referencia, para reabrir desde la lista de
        // simulaciones guardadas (B1). Pasa por el MISMO redactado que los
        // favoritos: una ficha que aquí llegara entera sería una puerta de atrás
        // al muro, y da igual que el camino sea poco frecuentado.
        if (path === '/api/propiedades' && req.method === 'POST') {
          if (rateLimited(res, `props:${user.id}`, { limit: 120, windowMs: 60 * 60 * 1000 })) return;
          const cuerpo = (await readJsonBody(req)) as { refs?: Array<{ kind?: string; id?: string }> };
          const refs = Array.isArray(cuerpo?.refs)
            ? cuerpo.refs.map((r) => ({ kind: String(r?.kind ?? ''), id: String(r?.id ?? '') }))
            : [];
          const crudas = await propiedadesPorReferencia(refs);
          const planProps = planDe(user);
          const cupoProps = user?.cupo ?? leerCupo(null);
          const abiertasProps = new Set(cupoProps.desbloqueadas ?? []);
          const restantesProps = estadoCupo(cupoProps, planProps).restantes;
          const properties = crudas.map((property: any) => {
            const estado = { desbloqueada: abiertasProps.has(String(property.id)), restantes: restantesProps };
            return redactar(
              property,
              property._kind === 'remate'
                ? accesoRemateFicha(property, planProps, estado)
                : accesoInmueble(property.crece_tier, planProps, estado),
            );
          });
          return sendJSON(res, 200, { ok: true, properties });
        }
        return sendJSON(res, 404, { ok: false, error: 'ruta de favoritos no encontrada' });
      }
      // Análisis IA de una propiedad (POST { kind:'banco'|'remate', id, refresh? }).
      if (path === '/api/analyze') {
        if (req.method !== 'POST') return sendJSON(res, 405, { ok: false, error: 'Método no permitido' });
        if (rateLimited(res, `analyze:${clientAddress(req)}`, { limit: 30, windowMs: 60 * 60 * 1000 })) return;
        const body = (await readJsonBody(req)) as { kind?: string; id?: string; refresh?: boolean };
        if ((body.kind !== 'banco' && body.kind !== 'remate') || !body.id) {
          return sendJSON(res, 400, { ok: false, error: 'kind (banco|remate) e id requeridos' });
        }
        const quienAnaliza = await getUserFromToken(bearer(req));
        // El análisis es parte de lo que se vende: el de una ficha de pago solo lo
        // recibe quien ya la tiene abierta, y pedirlo no la abre. Se decide con la
        // fila y no con `kind`, porque las fichas de portal llegan aquí como 'banco'.
        const filaAnalisis = await getProperty(body.kind, body.id).catch((e: unknown) => {
          log.error('analyze: no se pudo leer la ficha', e);
          return null;
        });
        // Sin fila no se sabe si la ficha está cerrada, y el análisis la vuelve a leer por
        // su cuenta: si solo falló esta lectura, saldría entero.
        if (!filaAnalisis) {
          return sendJSON(res, 404, { ok: false, error: 'No pudimos leer este inmueble. Inténtalo de nuevo en un momento.' });
        }
        const accesoAnalisis = accesoSinGastar(quienAnaliza, body.kind, body.id, filaAnalisis);
        if (!accesoAnalisis.completa || accesoAnalisis.sinExpediente) {
          const requiere = accesoAnalisis.sinExpediente ? 'registro' : accesoAnalisis.requiere ?? 'suscripcion';
          // 401 cuando falta identificarse: es la señal con la que el navegador
          // renueva una sesión caducada. Con 403, a quien ya pagó y dejó la pestaña
          // abierta una hora se le diría que cree una cuenta.
          return sendJSON(res, requiere === 'registro' ? 401 : 403, {
            ok: false, requiere, error: MENSAJE_ANALISIS_CERRADO[requiere],
          });
        }
        // Consultar no cuesta; forzar el recálculo sí, y reescribe el análisis
        // guardado, así que solo lo hace un administrador. Para el resto el flag se
        // ignora y se devuelve la caché.
        const forzar = puedeForzarAnalisis(body.refresh, quienAnaliza);
        const result = await analyzeProperty(body.kind, body.id, forzar);
        const status = result.ok ? 200 : result.needs_key ? 503 : 400;
        return sendJSON(res, status, result);
      }
      // Contexto de mercado (comparables) SIN IA — gratis, para justificar el −X%.
      if (path === '/api/market') {
        const kind = url.searchParams.get('kind');
        const id = url.searchParams.get('id');
        if ((kind !== 'portal' && kind !== 'banco' && kind !== 'remate') || !id) {
          return sendJSON(res, 400, { ok: false, error: 'kind (portal|banco|remate) e id requeridos' });
        }
        const result = await marketOnly(kind, id);
        return sendJSON(res, result.ok ? 200 : 404, result);
      }
      // Comparables de arriendo separados del mercado de venta para que cada
      // panel cargue de forma independiente y una fuente no bloquee la otra.
      if (path === '/api/rental-market') {
        const kind = url.searchParams.get('kind');
        const id = url.searchParams.get('id');
        if ((kind !== 'portal' && kind !== 'banco') || !id) {
          return sendJSON(res, 400, { ok: false, error: 'kind (portal|banco) e id requeridos' });
        }
        const result = await rentalOnly(kind, id);
        return sendJSON(res, result.ok ? 200 : 404, result);
      }
      // Reporte descargable de UNA ficha (HTML autocontenido, imprimible a PDF).
      if (path === '/api/reporte') {
        if (req.method !== 'GET') return sendJSON(res, 405, { ok: false, error: 'Método no permitido' });
        const kind = url.searchParams.get('kind');
        const id = url.searchParams.get('id');
        if ((kind !== 'portal' && kind !== 'banco' && kind !== 'remate') || !id) {
          return sendJSON(res, 400, { ok: false, error: 'kind (portal|banco|remate) e id requeridos' });
        }
        const usuario = await getUserFromToken(bearer(req));
        const plan = planDe(usuario);
        // El anónimo se corta antes de tocar la base: no hay reporte que generarle
        // y el mensaje que necesita es el mismo con o sin ficha existente.
        if (plan === 'anonimo' || !usuario) {
          return sendJSON(res, 401, {
            ok: false, requiere: 'registro', error: MENSAJE_RECHAZO.registro,
          });
        }
        // Un reporte cuesta dos consultas pesadas (baseline de la ciudad y
        // arriendos). El tope es por usuario, no por IP: un hogar compartido no
        // debe quedarse sin reportes porque otro los pidió.
        if (rateLimited(res, `reporte:${usuario.id}`, { limit: 60, windowMs: 60 * 60 * 1000 })) return;

        const fila = await getProperty(kind, id);
        if (!fila) return sendJSON(res, 404, { ok: false, error: 'no encontrado' });

        // El acceso se evalúa SIN gastar cupo de fichas: descargar un reporte no
        // puede consumir en silencio el cupo del otro contador. Si la ficha no
        // está abierta para este usuario, `decidirReporte` lo rechaza y le dice
        // que la abra primero.
        const acceso = accesoSinGastar(usuario, kind, id, fila);

        // ¿La ficha es contenido de pago, o el Radar se la enseña a cualquiera?
        // Se calcula con el plan gratuito y SIN cupo, que es la pregunta correcta:
        // no «puede verla este usuario» sino «estuvo cerrada alguna vez». Una ficha
        // abierta para todos no puede gastar cupo de reportes, o el usuario del
        // plan gratuito quema sus 20 descargas en fichas que nunca estuvieron
        // cerradas.
        const esDePago = fichaDePago(kind, fila);

        const cupoReportes = usuario.cupoReportes ?? leerCupoReportes(null);
        let decision = decidirReporte({ plan, acceso, cupo: cupoReportes, id, esDePago });
        if (decision.ok && decision.consume) {
          try {
            const { permitido, cupo } = await gastarReporte(usuario.id, id);
            usuario.cupoReportes = cupo;
            // Otra descarga a la vez pudo llevarse el último.
            decision = permitido ? { ...decision, cupo } : { ok: false, requiere: 'suscripcion', cupo };
          } catch (e) {
            // Igual que con el cupo de fichas: perder la cuenta de una unidad es
            // menos grave que negarle a un usuario legítimo lo que sí puede pedir.
            log.error(`reportes ${usuario.id.slice(0, 8)}: no se pudo registrar el consumo`, e);
          }
        }
        if (!decision.ok) {
          return sendJSON(res, 403, {
            ok: false,
            requiere: decision.requiere,
            error: MENSAJE_RECHAZO[decision.requiere],
            cupo: estadoCupoReportes(decision.cupo, plan),
          });
        }

        // `redactar` sobre una ficha ya autorizada no quita nada; se aplica igual
        // para que el reporte NUNCA lea la fila cruda. Ver `server/reporte.ts`.
        const abierta = redactar(fila as any, acceso);
        const datos = datosDeInmueble({ kind, fila: abierta, ...await loDelReporte(kind, id, abierta) });
        const restantes = estadoCupoReportes(decision.cupo, plan).restantes;
        // Cabecera propia para que la ficha actualice el contador sin volver a
        // preguntar por la cuenta entera después de cada descarga.
        res.setHeader('X-Reportes-Restantes', restantes == null ? 'ilimitado' : String(restantes));
        return sendTextDownload(
          res,
          nombreArchivoReporte(datos),
          'text/html; charset=utf-8',
          construirReporte(datos),
        );
      }
      // Una propiedad por id (para abrir una recomendación en su modal).
      // ── Asistente ──
      //
      // La búsqueda que hace el agente EN NOMBRE de alguien. La llama n8n, no el
      // navegador, y por eso se autentica con el secreto compartido y no con un
      // token: n8n no tiene el token de nadie. Quién pregunta lo dice la cabecera
      // `x-radar-usuario`, que puso el propio Radar al arrancar la consulta.
      if (path === '/api/asistente/buscar') {
        const secreto = String(req.headers['x-radar-asistente'] ?? '');
        // Comparación de longitud fija para no filtrar el secreto por el tiempo
        // que tarda en fallar. Con `!==` a secas, medir muchas peticiones permite
        // adivinarlo carácter a carácter.
        if (!env.RADAR_ASISTENTE_SECRETO || !igualEnTiempoFijo(secreto, env.RADAR_ASISTENTE_SECRETO)) {
          return sendJSON(res, 401, { ok: false, error: 'no autorizado' });
        }
        const usuarioId = String(req.headers['x-radar-usuario'] ?? '');
        if (!usuarioId) return sendJSON(res, 400, { ok: false, error: 'falta el usuario' });
        const num = (k: string) => {
          const v = Number(url.searchParams.get(k));
          return Number.isFinite(v) && v > 0 ? v : undefined;
        };
        const fuenteCruda = url.searchParams.get('fuente');
        const r = await buscarParaAsistente(usuarioId, {
          ciudad: url.searchParams.get('ciudad') ?? undefined,
          tipo: url.searchParams.get('tipo') ?? undefined,
          fuente: fuenteCruda === 'banco' || fuenteCruda === 'remate' || fuenteCruda === 'portal'
            ? fuenteCruda
            : undefined,
          precioMin: num('precioMin'),
          precioMax: num('precioMax'),
          tier: url.searchParams.get('tier') ?? undefined,
        });
        return sendJSON(res, r.ok ? 200 : 400, r);
      }

      // Contra qué inmuebles se calculó el veredicto de esta ficha. Detrás de un
      // interruptor: ver `server/comparables-detalle.ts`.
      if (path === '/api/comparables') {
        if (!auditoriaHabilitada()) return sendJSON(res, 404, { ok: false, error: 'no disponible' });
        const idc = url.searchParams.get('id');
        if (!idc) return sendJSON(res, 400, { ok: false, error: 'id requerido' });
        // Su propio límite, y estrecho: cada llamada recalcula la cascada con el
        // pool de la ciudad entera.
        if (rateLimited(res, `comparables:${clientAddress(req)}`, { limit: 40, windowMs: 60 * 60 * 1000 })) return;
        const detalle = await detalleDeComparables(idc);
        return sendJSON(res, detalle.ok ? 200 : 404, detalle);
      }

      if (path === '/api/property') {
        const kind = url.searchParams.get('kind');
        const id = url.searchParams.get('id');
        if ((kind !== 'portal' && kind !== 'banco' && kind !== 'remate') || !id) {
          return sendJSON(res, 400, { ok: false, error: 'kind (portal|banco|remate) e id requeridos' });
        }
        const row = await getProperty(kind, id);
        if (!row) return sendJSON(res, 404, { ok: false, error: 'no encontrado' });
        // Esta ruta se saltaba el muro entero: devolvía la fila cruda a cualquiera,
        // así que bastaba pedir por id una ficha que el listado sí bloqueaba para
        // leer su dirección. Se aplica el mismo criterio que en los listados.
        const usuarioFicha = await getUserFromToken(bearer(req));
        const planFicha = planDe(usuarioFicha);
        // Abrir una ficha de pago es lo que gasta cupo del plan gratuito: es el
        // único punto del sistema donde el usuario pide contenido concreto.
        const cupoFicha = await gastarCupoSiHaceFalta(usuarioFicha, planFicha, id, kind, row);
        const acceso = kind === 'remate'
          ? accesoRemateFicha(row as any, planFicha, cupoFicha)
          : accesoInmueble((row as any).crece_tier, planFicha, cupoFicha);
        return sendJSON(res, 200, {
          ok: true,
          kind,
          plan: planFicha,
          cupo: estadoCupo(usuarioFicha?.cupo ?? leerCupo(null), planFicha),
          data: {
            ...redactar(row as any, acceso),
            _ubicacion: ubicacionDeFicha(row as any, acceso.completa && !acceso.sinExpediente),
            // Para no quitarle el botón del reporte a quien agotó el mes en las que no gastan.
            _reporteSinGastar: reporteSinGastar(usuarioFicha?.cupoReportes ?? leerCupoReportes(null), id, fichaDePago(kind, row)),
          },
        });
      }
      // Los listados se filtran según el plan ANTES de salir del servidor: lo que
      // el usuario no ha pagado no debe viajar en la respuesta (antes el muro era
      // solo visual y los datos iban igual, visibles desde el navegador).
      // ── Las tres fuentes juntas: el defecto del buscador ──
      // Va por `redactarMixta` y no por `redactarLista` porque la lista viene
      // mezclada: un remate y un aviso de portal no ocultan las mismas cosas ni
      // por los mismos motivos. Es la misma puerta que usa la portada.
      if (path === '/api/todas') {
        const usuario = await getUserFromToken(bearer(req));
        const plan = planDe(usuario);
        const q = parseListQuery(url);
        if (url.searchParams.get('desbloqueadas') === '1' && plan === 'free') {
          q.soloDesbloqueadas = (usuario?.cupo ?? leerCupo(null)).desbloqueadas ?? [];
        }
        const r = await queryTodas(q);
        const cupo = usuario?.cupo ?? leerCupo(null);
        const estado = estadoCupo(cupo, plan);
        const filas = redactarMixta(r.data as any[], plan, {
          desbloqueadas: cupo.desbloqueadas,
          restantes: estado.restantes,
        });
        return sendJSON(res, 200, {
          ...r, plan, cupo: estado, bloqueo: resumenBloqueo(filas), data: filas,
        });
      }
      if (path === '/api/portal' || path === '/api/bancos' || path === '/api/remates') {
        const usuario = await getUserFromToken(bearer(req));
        const plan = planDe(usuario);
        const esRemate = path === '/api/remates';
        const q = parseListQuery(url);
        // «Solo las que ya abrí». Los identificadores los pone el SERVIDOR desde
        // `app_metadata`; el cliente solo puede pedir el filtro, no decir cuáles.
        // Para un suscriptor no significa nada —las tiene todas abiertas— así que
        // se ignora en vez de vaciarle la pantalla.
        if (url.searchParams.get('desbloqueadas') === '1' && plan === 'free') {
          q.soloDesbloqueadas = (usuario?.cupo ?? leerCupo(null)).desbloqueadas ?? [];
        }
        const r = esRemate ? await queryRemates(q)
          : path === '/api/portal' ? await queryPortal(q) : await queryBancos(q);
        // Las fichas que ya gastaron cupo este mes viajan completas también aquí:
        // si no, el usuario habría pagado una para que la tarjeta siguiera tapada
        // al volver al listado.
        const cupo = usuario?.cupo ?? leerCupo(null);
        const estado = estadoCupo(cupo, plan);
        const filas = redactarLista(r.data as any[], plan, esRemate ? 'remate' : 'inmueble', {
          desbloqueadas: cupo.desbloqueadas,
          restantes: estado.restantes,
        });
        // Nota: `soloDesbloqueadas` se resolvió ANTES de consultar, en
        // `parseListQuery` + la línea de abajo. Los identificadores salen de
        // `app_metadata` y nunca del cliente: si vinieran de la URL, cualquiera
        // podría pedir la lista de fichas abiertas de otra persona.
        return sendJSON(res, 200, {
          ...r,
          plan,
          cupo: estado,
          // Qué se está perdiendo quien no ha pagado, con los números de SU
          // búsqueda: el aviso comercial tiene que ser comprobable mirando la
          // pantalla, no un adjetivo.
          bloqueo: resumenBloqueo(filas),
          data: filas,
        });
      }
      // ── Portada: destacados de la semana, del mes, por ciudad y cruce de fuentes ──
      // Es la PRIMERA pantalla, así que la selección viene de la caché con TTL de
      // `queries.ts`. Lo único que se calcula por petición es el muro: qué puede
      // abrir ESTE usuario. Las fichas destacadas pasan por `redactarMixta` →
      // `redactarLista`, la misma y única puerta que cualquier listado. Una portada
      // que devolviera filas crudas sería exactamente el incidente de `/api/property`
      // otra vez, y en la pantalla más visitada del producto.
      if (path === '/api/home') {
        const usuarioHome = await getUserFromToken(bearer(req));
        const planHome = planDe(usuarioHome);
        const cupoHome = usuarioHome?.cupo ?? leerCupo(null);
        const estadoHome = estadoCupo(cupoHome, planHome);
        const acceso = { desbloqueadas: cupoHome.desbloqueadas, restantes: estadoHome.restantes };
        const seleccion = await destacados();
        const { semanal } = seleccion;
        const bloques = sinLaQueAbre(seleccion.bloques, semanal?.ficha.id).map((bloque) => ({
          ...bloque,
          grupos: bloque.grupos.map((grupo) => ({
            ...grupo,
            fichas: redactarMixta(grupo.fichas as any[], planHome, acceso),
          })),
        }));
        // El mismo resumen comercial del listado, calculado sobre lo que la persona
        // tiene delante en la portada: sirve para el aviso de "esto es lo que no
        // puedes abrir todavía" sin inventar una segunda métrica.
        const abre = semanal ? redactarMixta([semanal.ficha] as any[], planHome, acceso) : [];
        const todas = [...abre, ...bloques.flatMap((bloque) => fichasDe(bloque as any))];
        return sendJSON(res, 200, {
          ok: true,
          semanal: semanal ? { ...semanal, ficha: abre[0] } : null,
          plan: planHome,
          cupo: estadoHome,
          semana: seleccion.semana,
          periodo: seleccion.periodo,
          total: todas.length,
          visibles: bloques.reduce((suma, bloque) => suma + visiblesDe(bloque as any), abre.length),
          bloqueo: resumenBloqueo(todas),
          bloques,
        });
      }
      if (path === '/api/facets') {
        const pedida = url.searchParams.get('source') ?? 'portal';
        // Cualquier otro nombre también se consultaba, y dejaba su propia entrada en la
        // memoria de ciudades.
        const source = (['portal', 'bancos', 'remates', 'todas'] as const).find((f) => f === pedida);
        if (!source) return sendJSON(res, 400, { error: 'Fuente desconocida' });
        if (source === 'remates') return sendJSON(res, 200, await facetsRemates());
        return sendJSON(res, 200, await facetsDeMemoria(source, url.searchParams.get('city') ?? undefined));
      }
      if (path === '/api/remate-banks') return sendJSON(res, 200, await remateBankFacets());
      // Dos peticiones: el dibujo sale al instante y no espera a que se lean todas las oportunidades.
      if (path === '/api/mapa') return sendJSON(res, 200, { ok: true, ...mapaDeAvisos(await ciudadesConAvisos(), avisosContados()) });
      if (path === '/api/mapa/luces') return sendJSON(res, 200, { ok: true, ...await oportunidadesDelMapa() });
      if (path === '/api/stats') {
        try {
          return sendJSON(res, 200, { available: true, ...await stats() });
        } catch (statsError) {
          const detail = statsError instanceof Error ? statsError.message : String(statsError);
          log.warn(`${requestId} stats temporalmente no disponibles: ${detail}`);
          // No inventamos ceros: el cliente recibe una indisponibilidad explícita
          // y puede seguir mostrando los inmuebles sin romper toda la portada.
          return sendJSON(res, 200, {
            available: false,
            error: 'Estadísticas temporalmente no disponibles',
          });
        }
      }
      // Config pública para el cliente (URL de Supabase para iniciar OAuth de Google).
      if (path === '/api/config') return sendJSON(res, 200, {
        supabaseUrl: env.SUPABASE_URL,
        alertEmailDeliveryReady: correoListo(),
        // Si no hay correo configurado, la recuperación no puede funcionar: el
        // servidor lo registra y responde igual —para no delatar qué cuentas
        // existen— pero la persona se queda esperando un mensaje que no va a
        // llegar. El resto de la app ya esconde lo que no está listo
        // (`microsoftLoginReady`, `asistenteReady`); esto faltaba.
        recuperacionDisponible: correoListo(),
        // Proveedor configurado y despachador encendido son cosas distintas: sin
        // las dos no sale ningún correo, y la cuenta no debe prometer lo contrario.
        alertDispatchEnabled: await alertDispatchEnabled(),
        avisoRemates: avisoDeRematesListo() && await alertDispatchEnabled(),
        // Se publica a propósito: una puerta que regala el acceso completo no
        // debe poder estar abierta sin que se note desde fuera.
        demoPlanActivation: env.RADAR_DEMO_PLAN === '1',
        // Modo demo: el navegador necesita saberlo para esconder los botones de
        // Google y Microsoft. Esos van DIRECTOS a Supabase —nunca pasan por este
        // servidor— así que con la API restringida fallan hagamos lo que hagamos
        // aquí, y un botón que devuelve un error al pulsarlo es peor que no
        // tenerlo. Más aún delante de un cliente.
        // Con las cuentas inventadas la pantalla tiene que verse como en la web.
        modoDemo: MODO_DEMO && !DEMO_ELIGE_QUIEN,
        ...estadoDelCobro(),
        // Sin URL no hay botón. Ver `RADAR_COMUNIDAD_URL` en lib/env.ts.
        comunidadUrl: env.RADAR_COMUNIDAD_URL ?? null,
        // Sin contacto no hay enlace de ayuda. Ver `RADAR_AYUDA_URL` en lib/env.ts.
        ayudaUrl: env.RADAR_AYUDA_URL ?? null,
        // Los destinos de «Aprende con Andrés Giraldo». Sin ninguno, sin botón.
        formacion: {
          kitUrl: env.RADAR_FORMACION_KIT_URL ?? null,
          mentoria1a1Url: env.RADAR_FORMACION_1A1_URL ?? null,
          mentoria3a1Url: env.RADAR_FORMACION_3A1_URL ?? null,
        },
        // Entrar con Microsoft, pedido en la reunión del 28-jul. Va tras una
        // bandera y apagado por defecto porque el botón depende de que el
        // proveedor esté dado de alta en Supabase: enseñarlo antes sería ofrecer
        // una puerta que devuelve un error de OAuth al pulsarla. Se enciende con
        // RADAR_OAUTH_MICROSOFT=1 el mismo día que se configure allí.
        microsoftLoginReady: process.env.RADAR_OAUTH_MICROSOFT === '1',
        // Si el workflow no está configurado, el botón flotante no se pinta. Se
        // dice aquí y no se deduce en el navegador porque el webhook y su secreto
        // no pueden viajar al cliente.
        asistenteReady: asistenteDisponible(),
        auditoriaComparables: auditoriaHabilitada(),
        // Porcentajes de la calculadora de gastos. Van en la config PÚBLICA a
        // propósito: son tarifas de ley que se le muestran a todo el que abre
        // una ficha, y esconderlas detrás del token no protegería nada. Lo que
        // sí está protegido es escribirlas (`PUT /api/admin/parametros-gastos`).
        // Si la tabla no está aplicada, esto devuelve los valores por defecto y
        // la ficha se comporta exactamente igual que antes.
        gastos: await parametrosGastos(),
      });
      return sendJSON(res, 404, { error: 'ruta API no encontrada' });
    }
    // Mapa del sitio y robots. Hasta ahora los dos devolvían 404: nada bloqueaba
    // la indexación, pero tampoco había forma de decirle a Google qué URLs
    // existen. El mapa se arma del inventario, así que no envejece solo.
    if (path === '/sitemap.xml' || path === '/robots.txt') {
      const { sitemapXml, robotsTxt } = await import('./seo.js');
      const base = baseUrlDe(req);
      const esMapa = path === '/sitemap.xml';
      res.writeHead(200, {
        'Content-Type': esMapa ? 'application/xml; charset=utf-8' : 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
      });
      // `res.end` devuelve el propio ServerResponse; se corta aqui sin devolverlo
      // para que la firma del handler siga siendo Promise<void>.
      res.end(esMapa ? await sitemapXml(base) : robotsTxt(base));
      return;
    }
    if (path.startsWith('/img/banco/')) {
      const { servirFotoDeBanco } = await import('./fotos-de-banco.js');
      return await servirFotoDeBanco(res, path.slice('/img/banco/'.length));
    }
    if (path === '/login') return await serveStatic(res, '/login.html');
    if (path === '/auth/callback') return await serveStatic(res, '/auth-callback.html');
    if (path === '/planes') return await serveStatic(res, '/planes.html');
    if (path === '/terminos') return await serveStatic(res, '/terminos.html');
    if (path === '/cuenta') return await serveStatic(res, '/cuenta.html');
    if (path === '/pago') return await serveStatic(res, '/pago.html');
    if (path === '/comparador') return await serveStatic(res, '/comparador.html');
    if (path === '/admin') return await serveStatic(res, '/admin.html');
    // Solo la portada lleva metadatos por combinación y bloque de enlaces: es la
    // única ruta cuyo contenido cambia según la querystring.
    if (path === '/' || path === '/index.html') {
      return await serveStatic(res, path, { url, base: baseUrlDe(req) });
    }
    return await serveStatic(res, path);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    log.error(`${requestId} ${path}: ${msg}`);
    // Con la respuesta empezada ya no se puede cambiar el código: escribir otra
    // cabecera lanzaría aquí dentro. Se corta, para que quien pidió vea un fallo
    // y no una página a medias que nunca termina.
    if (res.headersSent) {
      res.destroy();
      return;
    }
    if (e instanceof IdentidadNoDisponible) {
      return sendJSON(res, 503, {
        ok: false,
        error: 'No pudimos comprobar tu sesión porque el servicio no está respondiendo. Inténtalo en unos minutos.',
        requestId,
      });
    }
    return sendJSON(res, 500, { error: 'Error interno del servidor', requestId });
  }
}

/**
 * La sesión de Supabase lleva dentro lo que guarda la cuenta, así que crece con el uso. Con los 16 KB
 * que Node admite de serie, quien más usaba el Radar acababa recibiendo un 431 en todas las páginas.
 * Supabase no pasa de unos 56, y aquí cabe eso y el resto de la cabecera.
 */
const CABECERA_MAXIMA = 64 * 1024;
const server = createServer({ maxHeaderSize: CABECERA_MAXIMA }, manejarPeticion);

/** Ciudades con más inventario: se precargan sus comparables para que la primera
 *  ficha abra al instante en vez de esperar a que se cargue el baseline. */
const WARM_CITIES = ['bogota', 'medellin', 'cali'];
/**
 * Las que siguen, todas con más de 3.000 avisos (28 de diciembre de 2026). Leer una de estas por
 * primera vez cuesta entre 4 y 8 páginas de unos 2,5 s: quien abría la primera ficha de Envigado
 * esperaba más de 20 s por la comparación. Las demás ciudades caben en una o dos páginas.
 */
const WARM_CITIES_DESPUES = [
  'barranquilla', 'envigado', 'pereira', 'manizales', 'rionegro', 'cartagena', 'sabaneta', 'bucaramanga', 'santa marta', 'chia',
  'el retiro', 'cajica',
];

/**
 * En modo demo, traer el volcado ANTES de escuchar.
 *
 * El orden importa: si el servidor abriera el puerto primero, la plataforma lo
 * daría por sano y le mandaría tráfico mientras las tablas están vacías — una
 * aplicación que carga y no enseña nada, que es peor que una que no arranca.
 *
 * Y se niega a arrancar sin datos. Arrancar vacío en una demo significa
 * descubrirlo delante del cliente; que el contenedor no levante se ve en el
 * panel antes de enseñar nada.
 */
/** Qué pasó al intentar cargar los datos de la demo. Lo publica `/health`. */
let estadoDemo: { origen: string; filas: number; error?: string } = { origen: 'apagado', filas: 0 };

/**
 * Carga el volcado de la demo. NUNCA impide que el servidor arranque.
 *
 * La primera versión lanzaba si no conseguía datos, razonando que «arrancar
 * vacío significa descubrirlo delante del cliente, y que no levante se ve en el
 * panel antes de enseñar nada». Era un error de juicio y el 20/10/2026 pasó
 * factura: el proyecto de Supabase desapareció —el dominio dejó de resolver y
 * el pooler devolvía `tenant not found`—, el arranque lanzó, y como la
 * plataforma reinicia el contenedor en bucle, el sitio entero pasó a 502. Ni la
 * portada, ni `/health`, ni forma de diagnosticar nada desde fuera.
 *
 * O sea: convirtió «no hay datos» en «no hay nada». El razonamiento olvidaba
 * que un contenedor que no arranca no se queda quieto, se reinicia para
 * siempre.
 *
 * Ahora el servidor arranca pase lo que pase y el fallo se cuenta por dos
 * canales: a voz en grito en el log, y en `/health`, que es lo que se puede
 * mirar desde fuera cuando el panel no está a mano.
 */
async function prepararDemo(): Promise<void> {
  if (env.RADAR_DEMO_DATOS !== '1') return;
  const { rellenarTablas, filasCargadas } = await import('./demo/cliente-falso.js');

  // Con cuentas inventadas, datos inventados. Ni disco ni base: quien elige la
  // cuenta puede entrar como administrador, y eso no se hace sobre datos reales.
  if (DEMO_ELIGE_QUIEN) {
    const { tablasDeMuestra } = await import('./demo/muestra.js');
    rellenarTablas(tablasDeMuestra());
    estadoDemo = { origen: 'muestra', filas: filasCargadas() };
    log.info(`Modo demo con cuentas inventadas: ${estadoDemo.filas} filas de muestra.`);
    return;
  }

  // Primero el disco: en local evita una ida a la base en cada reinicio y
  // permite trabajar sin credenciales. En el contenedor no suele haber nada,
  // porque el volcado son filas reales y no entra al repositorio.
  try {
    const { cargarVolcado } = await import('./demo/tablas.js');
    rellenarTablas(cargarVolcado(fileURLToPath(new URL('..', import.meta.url))).tablas);
    estadoDemo = { origen: 'disco', filas: filasCargadas() };
    log.info(`Modo demo: ${estadoDemo.filas} filas desde el volcado en disco.`);
    return;
  } catch { /* no hay volcado: se intenta por Postgres */ }

  const url = process.env.RADAR_DATABASE_URL;
  if (!url) {
    estadoDemo = { origen: 'ninguno', filas: 0, error: 'falta RADAR_DATABASE_URL y no hay volcado en disco' };
    log.error(`MODO DEMO SIN DATOS: ${estadoDemo.error}. El Radar arranca, pero los listados saldrán vacíos.`);
    return;
  }

  try {
    rellenarTablas((await traerVolcadoConReintentos(url)).tablas);
    estadoDemo = { origen: 'postgres', filas: filasCargadas() };
    if (estadoDemo.filas === 0) {
      estadoDemo.error = 'la base respondió pero no devolvió ninguna fila';
      log.error(`MODO DEMO SIN DATOS: ${estadoDemo.error}`);
    } else {
      log.info(`Modo demo: ${estadoDemo.filas} filas traídas de Postgres. Supabase no se va a tocar.`);
    }
  } catch (e) {
    estadoDemo = { origen: 'postgres', filas: 0, error: e instanceof Error ? e.message : String(e) };
    log.error(`MODO DEMO SIN DATOS: no se pudo traer el volcado — ${estadoDemo.error}`);
    log.error('El Radar arranca igualmente: un fallo de datos no debe dejar el sitio entero inaccesible.');
  }
}

/**
 * Tres intentos con espera creciente antes de rendirse.
 *
 * Al arrancar, el contenedor compite con todo lo demás que levanta a la vez, y
 * un corte de red de dos segundos no debería dejar la demo sin datos hasta el
 * siguiente despliegue. Si tras tres intentos no hay nada, se arranca igual.
 */
async function traerVolcadoConReintentos(url: string) {
  const { traerVolcado } = await import('./demo/traer-al-arrancar.js');
  let ultimo: unknown;
  for (let intento = 1; intento <= 3; intento += 1) {
    try { return await traerVolcado(url); }
    catch (e) {
      ultimo = e;
      if (intento < 3) {
        const espera = intento * 3_000;
        log.warn(`Modo demo: intento ${intento} de 3 falló (${e instanceof Error ? e.message : String(e)}). Reintento en ${espera / 1000}s.`);
        await new Promise((r) => setTimeout(r, espera));
      }
    }
  }
  throw ultimo instanceof Error ? ultimo : new Error(String(ultimo));
}

/**
 * Es este proceso el que escucha?
 *
 * En Vercel no: el modulo se importa para exportar `manejarPeticion`, y abrir un
 * puerto ahi no solo es inutil, es que el arranque entero —traer el volcado del
 * modo demo, precalentar las ciudades— correria en CADA instancia fria y se
 * llevaria por delante el tiempo de la primera peticion.
 */
const ESCUCHA_PROPIA = !process.env.VERCEL;

if (ESCUCHA_PROPIA) {
await prepararDemo();

server.listen(PORT, () => {
  serviceReady = true;
  log.info(`Radar local en http://localhost:${PORT}`);
  if (!MODO_DEMO) for (const aviso of queFalta('web')) log.warn(aviso);
  log.info('API: /health · /ready · /api/home · /api/portal · /api/bancos · /api/remates · /api/facets · /api/stats');
  // Primero las estadísticas y la portada (es lo primero que se pide al entrar),
  // luego los comparables de las ciudades grandes.
  void warmStats()
    .then(() => log.info('Estadísticas precargadas'))
    .then(() => warmDestacados())
    .then(() => log.info('Destacados de la portada precargados'))
    .then(() => oportunidadesDelMapa())
    // El bloque de enlaces del pie va aquí, con la portada, porque forma parte de
    // ella. Sin precalentar, el primer visitante tras cada despliegue esperaba
    // treinta segundos: ahora la portada nunca espera —si no está listo se sirve
    // sin el bloque— pero calentarlo hace que en la práctica siempre esté.
    .then(() => import('./seo.js').then((m) => m.ciudadesDestacadas()))
    .then(() => log.info('Enlaces del pie precargados'))
    .then(() => warmCityPools(WARM_CITIES))
    .then(() => log.info('Comparables precargados: ' + WARM_CITIES.join(', ')))
    // Al final y sin prisa: si compite con los dos precalentamientos anteriores
    // agota su propio timeout de 800 ms y solo deja un aviso inútil en el log.
    .then(() => alertDispatchEnabled())
    // Los porcentajes de gastos van con la config pública porque `/api/config`
    // los espera: si llegaran fríos, la primera carga del frontend pagaría la
    // consulta (o su timeout de 800 ms) antes de pintar nada.
    .then(() => warmParametrosGastos())
    // Lo último de todo: la tabla de zonas del panel de administración. Son ~60
    // consultas que solo le sirven a un administrador, así que esperan a que el
    // dashboard público tenga lo suyo listo.
    .then(() => warmZonas())
    .then(() => log.info('Oportunidades por zona precalculadas'))
    // Detrás de las zonas: son dos consultas pequeñas, pero también le sirven
    // solo al administrador y no tienen por qué adelantarse a nada.
    .then(() => warmMetricas())
    .then(() => log.info('Métricas de operación precalculadas'))
    // Al final del todo: son unas sesenta páginas y varios minutos, que no pueden retrasar lo de arriba.
    .then(() => warmCityPools(WARM_CITIES_DESPUES, 0))
    .then(() => log.info('Comparables precargados: ' + WARM_CITIES_DESPUES.join(', ')))
    .catch(() => { /* el precalentamiento es best-effort */ });
});
}

function shutdown(motivo: string, codigoDeSalida = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  serviceReady = false;
  log.info(`${motivo}; cerrando el servidor sin cortar solicitudes activas`);

  const forceExit = setTimeout(() => {
    log.error(`Cierre forzado después de ${SHUTDOWN_TIMEOUT_MS / 1_000}s`);
    server.closeAllConnections();
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);
  forceExit.unref();

  server.close((error) => {
    clearTimeout(forceExit);
    if (error) {
      log.error(`Error durante el cierre: ${error.message}`);
      process.exit(1);
    }
    log.info('Servidor cerrado correctamente');
    process.exit(codigoDeSalida);
  });
  server.closeIdleConnections();
}

if (ESCUCHA_PROPIA) {
  process.once('SIGTERM', () => shutdown('SIGTERM recibido'));
  process.once('SIGINT', () => shutdown('SIGINT recibido'));

  // Red de seguridad. El servidor lanza tareas que nadie espera —precalentar la
  // portada, refrescar los comparables— y Node cierra el proceso si una falla sin
  // `catch`. Que se agote una consulta de fondo no es motivo para dejar a nadie
  // sin Radar: se registra con su traza y se sigue. No es un sitio donde esconder
  // errores; si esto sale en el registro, falta un `catch` donde se originó.
  process.on('unhandledRejection', (razon) => {
    log.error(`Tarea de fondo sin atrapar (el servidor sigue en pie): ${trazaDe(razon)}`);
  });
  // Tras una excepción suelta el estado del proceso ya no es de fiar: se termina lo
  // que hay en curso y se sale con error, para que la plataforma levante uno limpio.
  process.on('uncaughtException', (error) => {
    log.error(`Excepción sin atrapar: ${trazaDe(error)}`);
    shutdown('Excepción sin atrapar', 1);
  });
}

function trazaDe(error: unknown): string {
  return error instanceof Error ? (error.stack ?? error.message) : String(error);
}
