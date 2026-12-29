import { createHash, randomUUID } from 'node:crypto';
import { inicioDeLaUltimaCorrida } from '../lib/calendario.js';
import { env } from '../lib/env.js';
import { supabase } from '../lib/supabase.js';
import { createLogger } from '../lib/logger.js';
import { metadatosDeCuenta } from './account-metadata.js';
import { correoListo, mandarCorreo } from './correo.js';
import { todasLasCuentas } from './cuentas.js';
import { enFila } from './fila-por-cuenta.js';
import {
  alertasQueCubre,
  entitledPlanFromMetadata,
  huellaDeAlerta,
  isAlertDue,
  readAlerts,
  MAX_REVISIONES,
  readDeliveryHistory,
  tiposDeAlerta,
  type RadarAlert,
  type RadarDeliveryRecord,
} from './commercial.js';
import {
  ALERT_EMAIL_TEMPLATE_VERSION, asuntoDeAlerta, buildAlertDigestHtml, buildAlertDigestText, sinHojasVacias, type AlertMatch,
} from './correo-alerta.js';

/** Un descuento mayor casi siempre es un error del aviso, y no se manda por correo. */
const ALERT_MAX_CREDIBLE_DISCOUNT = 60;

export interface AlertDispatchCanary {
  email: string;
  alertId: string;
}

export type AlertDispatchCanaryParseResult =
  | { ok: true; canary?: AlertDispatchCanary }
  | { ok: false; error: string };

const log = createLogger('alertas');

/**
 * Tener Resend configurado NO significa que salgan correos: el despachador es el
 * trabajo `alertas` de `radar_cron_jobs`, que nace deshabilitado y solo se activa
 * con la aprobación expresa del responsable del producto (runbook §1).
 *
 * Hasta el 2026-07-27 la cuenta le decía al usuario "las alertas se procesan en el
 * ciclo semanal" mirando solo el proveedor, con el despachador apagado.
 */
const DESPACHO_TTL_MS = 60_000;
/** `/api/config` es sonda del monitor (presupuesto 3 s) y bloquea el render de
 *  `/cuenta` y del botón de Google: esta consulta no puede tardar más que esto. */
const DESPACHO_TIMEOUT_MS = 800;
let despachoCache: { at: number; enabled: boolean } | null = null;
let despachoEnVuelo: Promise<boolean> | null = null;

export async function alertDispatchEnabled(now = Date.now()): Promise<boolean> {
  if (despachoCache && now - despachoCache.at < DESPACHO_TTL_MS) return despachoCache.enabled;
  // Se memoriza la promesa, no solo el valor: `/api/config` no tiene límite de
  // tasa, y una ráfaga sobre la caché fría dispararía N consultas simultáneas.
  if (despachoEnVuelo) return despachoEnVuelo;

  despachoEnVuelo = (async () => {
    try {
      const { data, error } = await supabase
        .from('radar_cron_jobs')
        .select('habilitado')
        .eq('nombre', 'alertas')
        .abortSignal(AbortSignal.timeout(DESPACHO_TIMEOUT_MS))
        .maybeSingle();
      if (error) throw new Error(error.message);
      const enabled = (data as { habilitado?: boolean } | null)?.habilitado === true;
      despachoCache = { at: Date.now(), enabled };
      return enabled;
    } catch (e) {
      // Ante la duda se informa "en pausa": prometer de menos es preferible a
      // decirle a alguien que recibirá correos que nadie va a enviar. NO se
      // cachea el fallo — un hipo de Supabase no debe apagar el mensaje durante
      // un minuto entero para todos los usuarios.
      log.warn(`alertDispatchEnabled: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    } finally {
      despachoEnVuelo = null;
    }
  })();

  return despachoEnVuelo;
}

export function parseAlertDispatchCanary(input: unknown): AlertDispatchCanaryParseResult {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: true };
  const body = input as Record<string, unknown>;
  const rawEmail = typeof body.canaryEmail === 'string' ? body.canaryEmail.trim().toLowerCase() : '';
  const rawAlertId = typeof body.canaryAlertId === 'string' ? body.canaryAlertId.trim() : '';
  if (!rawEmail && !rawAlertId) return { ok: true };
  if (!rawEmail || !rawAlertId) {
    return { ok: false, error: 'La prueba canario requiere correo e identificador de alerta' };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
    return { ok: false, error: 'Correo canario inválido' };
  }
  if (!/^[A-Za-z0-9-]{1,128}$/.test(rawAlertId)) {
    return { ok: false, error: 'Identificador de alerta canario inválido' };
  }
  return { ok: true, canary: { email: rawEmail, alertId: rawAlertId } };
}

/**
 * De cada grupo de alertas gemelas, cuál manda.
 *
 * Gana la de ventana más antigua: `alertMatches` solo mira lo aparecido desde
 * `lastCheckedAt || createdAt`, así que la más vieja es la que trae más. En el
 * caso real, elegir por orden de array habría mandado la de 1 inmueble y
 * descartado la de 7.
 *
 * Devuelve, para cada id, el id de la que manda en su grupo. Una alerta sin
 * gemelas manda sobre sí misma, así que el caso normal no cambia en nada.
 */
export function principalesDeAlertas(alerts: RadarAlert[]): Map<string, string> {
  const porHuella = new Map<string, RadarAlert>();
  for (const a of alerts) {
    if (!a.active) continue;
    const h = huellaDeAlerta(a);
    const actual = porHuella.get(h);
    if (!actual || ventanaDe(a) < ventanaDe(actual)) porHuella.set(h, a);
  }
  const mando = new Map<string, string>();
  for (const a of alerts) {
    const jefa = a.active ? porHuella.get(huellaDeAlerta(a)) : undefined;
    mando.set(a.id, jefa ? jefa.id : a.id);
  }
  return mando;
}

/** Desde cuándo mira esta alerta. Sin fecha válida, desde el principio. */
function ventanaDe(a: RadarAlert): number {
  const t = Date.parse(a.lastCheckedAt || a.createdAt || '');
  return Number.isFinite(t) ? t : 0;
}

export function alertMatchSince(alert: RadarAlert, includeExistingMatches = false): string | null {
  if (includeExistingMatches) return null;
  const since = alert.lastCheckedAt || alert.createdAt;
  return Number.isFinite(Date.parse(since)) ? since : null;
}

/**
 * Hasta cuándo puede darse por revisado lo que ha entrado: hasta que empezó el motor.
 *
 * Lo que llegó después puede no tener descuento todavía. La ventana se cerraba a la
 * hora del envío y esas fichas no se avisaban nunca: ni esa semana, por no estar
 * valoradas, ni la siguiente, por ser ya antiguas.
 */
async function valoradoHasta(): Promise<Date> {
  const { data, error } = await supabase
    .from('radar_cron_jobs')
    .select('ultima_corrida,duracion_seg')
    .eq('nombre', 'motor')
    .maybeSingle();
  if (error) throw new Error(`No se pudo leer hasta dónde ha valorado el motor: ${error.message}`);
  const hasta = data && inicioDeLaUltimaCorrida(data);
  if (!hasta) throw new Error('El motor no ha valorado nada todavía: no hay de qué avisar');
  return hasta;
}

/** Dónde queda la ventana del aviso. Nunca hacia atrás: repetiría lo ya avisado. */
function revisadoHasta(alert: RadarAlert, hasta: Date): string {
  const antes = Date.parse(alertMatchSince(alert) ?? '') || 0;
  return new Date(Math.max(antes, hasta.getTime())).toISOString();
}

/** Los inmuebles que le tocan a una alerta. Es la consulta que arma el correo. */
export async function alertMatches(alert: RadarAlert, includeExistingMatches = false, hasta?: Date): Promise<AlertMatch[]> {
  let query = supabase
    .from('inmuebles')
    .select('id,source,type,city,zone,address,price,discount_pct,crece_tier,area_m2,image_url,source_url')
    .eq('is_active', true)
    .eq('city', alert.city)
    .in('crece_tier', ['oportunidad', 'oportunidad_fuerte'])
    .gt('discount_pct', 0)
    .lte('discount_pct', ALERT_MAX_CREDIBLE_DISCOUNT)
    .order('discount_pct', { ascending: false })
    .limit(12);
  // `.in` y no `.eq`: el tipo es una lista desde que se pueden elegir varios. Lista
  // vacía significa «cualquier tipo», así que no se filtra.
  const tipos = tiposDeAlerta(alert);
  if (tipos.length) query = query.in('type', tipos);
  if (alert.budget) query = query.lte('price', Number(alert.budget) * 1_000_000);
  const since = alertMatchSince(alert, includeExistingMatches);
  if (since) query = query.gte('first_seen_at', since);
  if (hasta) query = query.lt('first_seen_at', hasta.toISOString());
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data ?? []) as AlertMatch[];
}

export function alertDeliveryIdempotencyKey(
  userId: string,
  alert: RadarAlert,
  matches: AlertMatch[],
): string {
  const fingerprint = createHash('sha256')
    .update(`${ALERT_EMAIL_TEMPLATE_VERSION}:${userId}:${alert.id}:${matches.map((match) => match.id).sort().join(',')}`)
    .digest('hex')
    .slice(0, 40);
  return `radar-alert/${alert.id.slice(0, 24)}/${fingerprint}`;
}

export function nextAlertRetryAt(failures: number, now = new Date()): string {
  const retryMinutes = [15, 60, 6 * 60, 24 * 60];
  const delay = retryMinutes[Math.min(Math.max(failures - 1, 0), retryMinutes.length - 1)];
  return new Date(now.getTime() + delay * 60 * 1000).toISOString();
}

async function sendDigest(to: string, alert: RadarAlert, matches: AlertMatch[], clave: string): Promise<string> {
  return mandarCorreo({
    para: to,
    asunto: asuntoDeAlerta(alert, matches),
    html: buildAlertDigestHtml(alert, await sinHojasVacias(matches)),
    texto: buildAlertDigestText(alert, matches),
    clave,
  });
}

/** Lo que decide el envío. El resto del aviso —ciudad, presupuesto, si está activo— es de su dueño. */
const CAMPOS_DEL_ENVIO = [
  'lastCheckedAt', 'lastSentAt', 'lastMatchCount', 'lastDeliveryStatus',
  'consecutiveFailures', 'nextRetryAt', 'lastError',
] as const satisfies ReadonlyArray<keyof RadarAlert>;

/**
 * Anota lo que pasó con los avisos sin deshacer lo que la persona hizo mientras salían.
 *
 * Entre leer la cuenta y mandar el último correo pasan minutos. Se vuelve a leer antes
 * de escribir: un aviso borrado no regresa y uno cambiado conserva su cambio.
 */
async function anotarEnvios(userId: string, revisados: RadarAlert[], entregas: RadarDeliveryRecord[]): Promise<void> {
  const { data, error } = await supabase.auth.admin.getUserById(userId);
  if (error) throw error;
  const metadata = data.user.user_metadata;
  const tratados = new Set(entregas.map((entrega) => entrega.alertId));
  // Un intento anterior pudo escribirlas aunque su respuesta no llegara.
  const anteriores = readDeliveryHistory(metadata).filter(({ id }) => !entregas.some((entrega) => entrega.id === id));
  const alerts = readAlerts(metadata).map((alert): RadarAlert => {
    const revisado = tratados.has(alert.id) && revisados.find(({ id }) => id === alert.id);
    if (!revisado) return alert;
    return { ...alert, ...Object.fromEntries(CAMPOS_DEL_ENVIO.map((campo) => [campo, revisado[campo]])) };
  });
  const { error: alEscribir } = await supabase.auth.admin.updateUserById(userId, {
    user_metadata: { radar_alerts: alerts, radar_alert_deliveries: [...entregas, ...anteriores].slice(0, MAX_REVISIONES) },
  });
  if (alEscribir) throw alEscribir;
}

const PAUSAS_AL_ANOTAR_MS = [500, 2_000];

/**
 * Lo anota, y devuelve el fallo si no pudo.
 *
 * Tres intentos, porque sin anotar el correo se repite. Pero si la cuenta no se deja leer
 * no se escribe lo que había al empezar: repetir un correo molesta, y devolverle a alguien
 * el aviso que borró es seguir escribiéndole después de que dijera que no.
 */
async function anotarConReintentos(...envio: Parameters<typeof anotarEnvios>): Promise<Error | undefined> {
  for (let intento = 0; ; intento += 1) {
    try {
      await enFila(envio[0], () => anotarEnvios(...envio));
      return undefined;
    } catch (fallo) {
      const pausa = PAUSAS_AL_ANOTAR_MS[intento];
      if (pausa === undefined) return fallo instanceof Error ? fallo : new Error(String(fallo));
      await new Promise((listo) => { setTimeout(listo, pausa); });
    }
  }
}

export async function runAlertDispatch(now = new Date(), canary?: AlertDispatchCanary) {
  if (!correoListo()) {
    return {
      ok: false as const,
      configured: false,
      scannedUsers: 0,
      dueAlerts: 0,
      sent: 0,
      noMatches: 0,
      failed: 0,
      errors: [] as string[],
    };
  }

  const hasta = await valoradoHasta();
  let scannedUsers = 0;
  let dueAlerts = 0;
  let sent = 0;
  let noMatches = 0;
  let failed = 0;
  const errors: string[] = [];
  let targetFound = !canary;
  let targetAlertFound = !canary;
  let targetAlertActive = !canary;

  for await (const user of todasLasCuentas()) {
    if (canary && (user.email ?? '').trim().toLowerCase() !== canary.email) continue;
    scannedUsers += 1;
    if (canary) targetFound = true;
    const alerts = readAlerts(user.user_metadata);
    const deliveries: RadarDeliveryRecord[] = [];
    // Quién manda en cada grupo de alertas gemelas. En modo canario no se
    // agrupa: ahí se prueba UNA alerta concreta por su id, y saltársela porque
    // tiene una hermana sería contestar sobre otra cosa.
    const mando = canary ? null : principalesDeAlertas(alerts);
    const cubiertas = alertasQueCubre(entitledPlanFromMetadata(metadatosDeCuenta(user)), alerts);
    // Lo que le pasó a cada principal, para copiárselo a sus gemelas después.
    const resultados = new Map<string, { attemptedAt: string; matchCount: number; enviada: boolean }>();
    for (const alert of alerts) {
      if (canary && alert.id !== canary.alertId) continue;
      if (mando && mando.get(alert.id) !== alert.id) continue;
      if (mando && !cubiertas.has(alert.id)) continue;
      if (canary) {
        targetAlertFound = true;
        targetAlertActive = alert.active;
      }
      if (canary ? !alert.active : !isAlertDue(alert, now)) continue;
      dueAlerts += 1;
      const attemptedAt = now.toISOString();
      let matchCount = 0;
      try {
        const matches = await alertMatches(alert, Boolean(canary), hasta);
        matchCount = matches.length;
        let delivery: RadarDeliveryRecord;
        if (matches.length) {
          if (!user.email) throw new Error('Correo de cuenta no disponible');
          const providerMessageId = await sendDigest(
            user.email,
            alert,
            matches,
            alertDeliveryIdempotencyKey(user.id, alert, matches),
          );
          alert.lastSentAt = attemptedAt;
          alert.lastDeliveryStatus = 'sent';
          delivery = {
            id: randomUUID(),
            alertId: alert.id,
            attemptedAt,
            status: 'sent',
            matchCount: matches.length,
            providerMessageId,
          };
          sent += 1;
        } else {
          alert.lastDeliveryStatus = 'no_matches';
          delivery = {
            id: randomUUID(),
            alertId: alert.id,
            attemptedAt,
            status: 'no_matches',
            matchCount: matches.length,
          };
          noMatches += 1;
        }
        alert.lastCheckedAt = revisadoHasta(alert, hasta);
        alert.lastMatchCount = matches.length;
        alert.consecutiveFailures = 0;
        delete alert.nextRetryAt;
        delete alert.lastError;
        deliveries.unshift(delivery);
        resultados.set(alert.id, { attemptedAt, matchCount: matches.length, enviada: matches.length > 0 });
      } catch (alertError) {
        const errorMessage = (alertError instanceof Error ? alertError.message : String(alertError)).slice(0, 500);
        const failures = Math.min((alert.consecutiveFailures ?? 0) + 1, 10);
        const retryAt = nextAlertRetryAt(failures, now);
        alert.consecutiveFailures = failures;
        alert.nextRetryAt = retryAt;
        alert.lastError = errorMessage;
        alert.lastDeliveryStatus = 'failed';
        deliveries.unshift({
          id: randomUUID(),
          alertId: alert.id,
          attemptedAt,
          status: 'failed',
          matchCount,
          error: errorMessage,
          retryAt,
        });
        failed += 1;
        errors.push(`${user.id.slice(0, 8)}:${alert.id.slice(0, 8)} ${errorMessage}`);
      }
    }
    // Las gemelas no envían, pero SÍ se ponen al día. Dejarlas intactas las
    // dejaría vencidas para siempre: cada ciclo volverían a contarse como
    // pendientes y el informe diría que hay envíos atrasados que nadie va a
    // hacer. Se anotan con la fecha y el recuento de la que sí salió.
    if (mando) {
      for (const alert of alerts) {
        const jefa = mando.get(alert.id);
        if (!jefa || jefa === alert.id) continue;
        const r = resultados.get(jefa);
        if (!r) continue;
        alert.lastCheckedAt = revisadoHasta(alert, hasta);
        alert.lastMatchCount = r.matchCount;
        if (r.enviada) alert.lastSentAt = r.attemptedAt;
        alert.lastDeliveryStatus = r.enviada ? 'sent' : 'no_matches';
        alert.consecutiveFailures = 0;
        delete alert.nextRetryAt;
        delete alert.lastError;
        deliveries.unshift({
          id: randomUUID(),
          alertId: alert.id,
          attemptedAt: r.attemptedAt,
          status: r.enviada ? 'sent' : 'no_matches',
          matchCount: r.matchCount,
        });
      }
    }
    if (deliveries.length) {
      const fallo = await anotarConReintentos(user.id, alerts, deliveries);
      if (fallo) errors.push(`${user.id.slice(0, 8)} metadata ${fallo.message}`);
    }
    if (canary) break;
  }

  if (canary && !targetFound) errors.push('Cuenta canario no encontrada');
  if (canary && targetFound && !targetAlertFound) errors.push('Alerta canario no encontrada');
  if (canary && targetAlertFound && !targetAlertActive) errors.push('La alerta canario está inactiva');

  return {
    ok: errors.length === 0,
    configured: true,
    mode: canary ? 'canary' as const : 'scheduled' as const,
    scannedUsers,
    dueAlerts,
    sent,
    noMatches,
    failed,
    errors,
  };
}
