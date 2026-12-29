import { conConsentimientos, faltaAceptar, leerConsentimientos, type CambioDeConsentimiento } from './consentimiento.js';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { supabase } from '../lib/supabase.js';
import { conAvisoDeRemates, quiereRemates } from './aviso-remates.js';
import { CuentaLlena, exigirQueQuepa, metadatosDeCuenta, separarMetadatos } from './account-metadata.js';
import { consumirCupo, estadoCupo, leerCupo, type ResultadoConsumo } from './cupo.js';
import { metricasOperacion, oportunidadesPorZona } from './queries.js';
import { guardarParametrosGastos } from './parametros-gastos.js';
import { consumirCupoReportes, estadoCupoReportes, leerCupoReportes, type ResultadoReporte } from './cupo-reportes.js';
import { consumirConsulta, estadoConsultas, leerConsultas, type Consultas, type ResultadoConsulta } from './asistente.js';
import { conHito, leerHitos, type Hito } from './bienvenida.js';
import { todasLasCuentas } from './cuentas.js';
import { enFila } from './fila-por-cuenta.js';
import { env } from '../lib/env.js';
import { createLogger } from '../lib/logger.js';
import {
  AccountSyncSchema,
  PLAN_CATALOG,
  planComparison,
  RadarAlertInputSchema,
  RadarPreferencesSchema,
  SubscriptionUpdateSchema,
  cambiarSimulaciones,
  alertasQueCubre,
  entitledPlanFromMetadata,
  isAdminMetadata,
  esDePago,
  maxAlertsForPlan,
  puedeRenovar,
  readAlerts,
  readDeliveryHistory,
  readSubscriptionAudit,
  subscriptionStatusFromMetadata,
  sumarSimulaciones,
  venceEnSuFecha,
  type RadarAlert,
  type RadarAlertInput,
  type Simulation,
  type SubscriptionAuditEvent,
} from './commercial.js';

const log = createLogger('cuenta');

type Metadata = Record<string, any>;

/**
 * Cuenta tal como la devuelve Supabase. `app_metadata` importa tanto como
 * `user_metadata`: es donde viven plan, rol y suscripción (ver
 * `account-metadata.ts`), y sin ella la vista saldría sin permisos.
 */
type CuentaCruda = {
  id: string;
  email?: string;
  user_metadata?: Metadata | null;
  app_metadata?: Metadata | null;
  updated_at?: string;
  created_at?: string;
};

const listaDe = <T>(valor: unknown): T[] => (Array.isArray(valor) ? valor : []);

function publicAccount(user: CuentaCruda) {
  const metadata = metadatosDeCuenta(user) as Metadata;
  const plan = entitledPlanFromMetadata(metadata);
  const alerts = readAlerts(metadata);
  const cubiertas = alertasQueCubre(plan, alerts);
  const aceptado = leerConsentimientos(metadata);
  return {
    id: user.id,
    // Con esto la página reconoce una respuesta que se cruzó con otra más nueva.
    updatedAt: user.updated_at,
    email: user.email ?? '',
    name: typeof metadata.name === 'string' ? metadata.name : undefined,
    plan,
    subscriptionStatus: subscriptionStatusFromMetadata(metadata),
    // Mientras la cortesía se regala no vence: enseñar su fecha anunciaría un corte que no va a pasar.
    subscriptionValidUntil: venceEnSuFecha(metadata.subscription_source)
      && typeof metadata.subscription_valid_until === 'string'
      && Number.isFinite(Date.parse(metadata.subscription_valid_until))
      ? metadata.subscription_valid_until
      : null,
    subscriptionSource: ['wompi', 'wompi_sandbox', 'admin', 'demo'].includes(String(metadata.subscription_source))
      ? (metadata.subscription_source as 'wompi' | 'wompi_sandbox' | 'admin' | 'demo')
      : null,
    puedeRenovar: puedeRenovar(metadata),
    role: isAdminMetadata(metadata) ? 'admin' : 'user',
    preferences: RadarPreferencesSchema.safeParse(metadata.radar_preferences).success
      ? metadata.radar_preferences
      : null,
    // Los primeros pasos ya cumplidos. Van con la cuenta y no con el navegador:
    // quien miró el Radar como visitante y luego se registró tenía el recorrido
    // marcado como visto y se quedaba sin bienvenida. Ver `server/bienvenida.ts`.
    hitos: leerHitos(metadata),
    simulations: listaDe<Simulation>(metadata.radar_simulations),
    alerts,
    alertasSinCubrir: alerts.filter(({ id, active }) => active && !cubiertas.has(id)).map(({ id }) => id),
    deliveryHistory: readDeliveryHistory(metadata),
    subscriptionHistory: readSubscriptionAudit(metadata)
      .slice(0, 20)
      .map(({ actorUserId: _actorUserId, ...event }) => event),
    // Lo que aceptó, y si todavía hay que preguntárselo (entró por primera vez con Google o con Microsoft).
    consents: { terms: aceptado.terms?.accepted === true, emails: aceptado.emails?.accepted === true },
    avisoRemates: quiereRemates(metadata),
    needsConsent: faltaAceptar(user.created_at, metadata),
    planInterest: metadata.plan_interest ?? null,
    entitlements: {
      fullOpportunityDetails: plan === 'pro',
      maxAlerts: maxAlertsForPlan(plan),
      exports: plan === 'pro',
    },
    // Cuántas fichas de oportunidad le quedan este mes. Sin esto el usuario del
    // plan gratuito descubre su límite cuando se lo choca.
    cupo: estadoCupo(leerCupo(metadata), plan === 'pro' ? 'suscrito' : 'free'),
    // Y cuántos reportes descargables, que es un cupo aparte: el botón de la
    // ficha necesita poder decir "te quedan N" antes de que el usuario lo pulse.
    cupoReportes: estadoCupoReportes(leerCupoReportes(metadata), plan === 'pro' ? 'suscrito' : 'free'),
    // Las preguntas que le quedan al Asistente. Se calculaba ya, pero solo
    // viajaba en la respuesta del propio Asistente: para saber cuántas le
    // quedaban había que escribirle una, que es justo lo que el usuario quiere
    // decidir ANTES. Con esto la cuenta puede decirlo sin gastar ninguna.
    consultas: estadoConsultas(leerConsultas(metadata), plan === 'pro' ? 'suscrito' : 'free'),
  };
}

async function adminUser(userId: string) {
  const { data, error } = await supabase.auth.admin.getUserById(userId);
  if (error || !data.user) throw new Error('usuario no encontrado');
  return data.user;
}

/**
 * Los updaters siguen viendo UNA bolsa, como siempre. El reparto entre
 * `user_metadata` y `app_metadata` ocurre aquí, en el borde: así ningún sitio de
 * negocio tiene que acordarse de dónde vive cada campo, y un campo de permiso no
 * puede acabar por descuido en la bolsa que el usuario reescribe.
 */
function updateMetadata(userId: string, updater: (metadata: Metadata) => Metadata | Promise<Metadata>) {
  return enFila(userId, async () => {
    const user = await adminUser(userId);
    const antes = metadatosDeCuenta(user) as Metadata;
    const despues = await updater(structuredClone(antes));
    exigirQueQuepa(antes, despues);
    const { userMetadata, appMetadata } = separarMetadatos(antes, despues);
    if (!Object.keys({ ...userMetadata, ...appMetadata }).length) return publicAccount(user);
    const { data, error } = await supabase.auth.admin.updateUserById(userId, {
      user_metadata: userMetadata,
      app_metadata: appMetadata,
    });
    if (error || !data.user) throw new Error(error?.message ?? 'No se pudo actualizar la cuenta');
    return publicAccount(data.user);
  });
}

/**
 * Gasta una ficha del cupo mensual, si queda, y dice si se puede abrir.
 *
 * Decide con la cuenta recién leída y en su turno: con la copia que trae la petición,
 * dos aperturas a la vez se llevaban las dos la última ficha.
 *
 * Pasa por `updateMetadata` a propósito, no por un `updateUserById` suelto: así
 * el cupo cae en `app_metadata` por la misma frontera que el resto de la
 * autorización y nadie tiene que acordarse de dónde va.
 */
export async function gastarFicha(userId: string, id: string): Promise<ResultadoConsumo> {
  let consumo!: ResultadoConsumo;
  await updateMetadata(userId, (metadata) => {
    consumo = consumirCupo(leerCupo(metadata), id, 'free');
    metadata.unlock_quota = consumo.cupo;
    return metadata;
  });
  return consumo;
}

/**
 * Aparta una consulta del asistente, si queda, y dice si se puede preguntar. Igual que
 * `gastarFicha`: con la última del mes, dos preguntas a la vez se contestaban las dos.
 *
 * Mismo camino y mismo sitio que el cupo de fichas, pero en su propia clave: son
 * dos límites distintos que se agotan por separado. Quien gastó sus 20 fichas
 * sigue pudiendo preguntar, y quien agotó las preguntas sigue pudiendo abrir
 * fichas; un solo contador para las dos cosas convertiría cada pregunta en una
 * ficha menos, que no es lo que se prometió en ninguno de los dos sitios.
 */
export async function gastarConsulta(userId: string): Promise<ResultadoConsulta> {
  let consumo!: ResultadoConsulta;
  await updateMetadata(userId, (metadata) => {
    consumo = consumirConsulta(leerConsultas(metadata), 'free');
    metadata.assistant_quota = consumo.consultas;
    return metadata;
  });
  return consumo;
}

/**
 * Devuelve la consulta que se apartó para una pregunta que se quedó sin respuesta. Si entre
 * tanto cambió el mes no hay nada que devolver: las de este son de otras preguntas.
 */
export async function devolverConsulta(userId: string, apartada: Consultas): Promise<Consultas> {
  let consultas!: Consultas;
  await updateMetadata(userId, (metadata) => {
    consultas = leerConsultas(metadata);
    if (consultas.periodo !== apartada.periodo) return metadata;
    consultas = { ...consultas, usadas: Math.max(0, consultas.usadas - 1) };
    metadata.assistant_quota = consultas;
    return metadata;
  });
  return consultas;
}

/**
 * Deja constancia de que el usuario completó uno de los primeros pasos.
 *
 * Se acumulan en vez de guardar solo el último: hay que poder saber cuáles se
 * saltó para poder ofrecérselos otra vez, y un único «paso actual» no lo dice.
 *
 * A diferencia de los cupos, esto cae en `user_metadata`: no limita nada, así que
 * si alguien lo borrara solo conseguiría volver a ver la bienvenida.
 */
export async function registrarHito(userId: string, hito: Hito): Promise<Hito[]> {
  let resultado: Hito[] = [];
  await updateMetadata(userId, (metadata) => {
    resultado = conHito(leerHitos(metadata), hito);
    metadata.onboarding_hitos = resultado;
    return metadata;
  });
  return resultado;
}

/** Lo que acepta alguien ya con la cuenta creada: al volver de Google, o al cambiar los correos en «Tu cuenta». */
export function guardarAvisoDeRemates(userId: string, active: boolean) {
  return updateMetadata(userId, (metadata) => conAvisoDeRemates(metadata, active));
}

export function guardarConsentimientos(userId: string, cambio: CambioDeConsentimiento) {
  return updateMetadata(userId, (metadata) => ({ ...metadata, consents: conConsentimientos(leerConsentimientos(metadata), cambio) }));
}

/** Gasta un reporte del cupo mensual, si queda, y dice si se puede descargar. Igual que `gastarFicha`. */
export async function gastarReporte(userId: string, id: string): Promise<ResultadoReporte> {
  let consumo!: ResultadoReporte;
  await updateMetadata(userId, (metadata) => {
    consumo = consumirCupoReportes(leerCupoReportes(metadata), id, 'free');
    metadata.report_quota = consumo.cupo;
    return metadata;
  });
  return consumo;
}

/**
 * Concede el plan de pago sin cobrar, para poder enseñar el producto completo
 * mientras la pasarela no está operativa.
 *
 * Queda marcado con `subscription_source: 'demo'`, distinto de lo pagado y
 * de `admin`: así una consulta puede separar en cualquier momento quién pagó de
 * quién entró por la puerta abierta, y el evento queda en el historial que el
 * propio usuario ve en `/cuenta`.
 *
 * Se controla con `RADAR_DEMO_PLAN`. Es dinero regalado a propósito y hay que
 * poder cerrarlo con un cambio de variable, sin desplegar.
 */
export async function activarPlanDemo(userId: string, dias = 30) {
  if (env.RADAR_DEMO_PLAN !== '1') {
    return { ok: false as const, error: 'La activación gratuita ya no está disponible. Recarga la página para ver las opciones.' };
  }
  let evento: SubscriptionAuditEvent | null = null;
  const account = await updateMetadata(userId, (metadata) => {
    const desde = subscriptionStatusFromMetadata(metadata);
    const ahora = new Date();
    evento = {
      id: randomUUID(),
      at: ahora.toISOString(),
      fromStatus: desde,
      toStatus: 'active',
      source: 'admin',
      note: 'Cortesía: acceso completo sin cobro',
    };
    metadata.subscription_status = 'active';
    metadata.plan = 'pro';
    metadata.subscription_source = 'demo';
    metadata.subscription_updated_at = ahora.toISOString();
    metadata.subscription_valid_until = new Date(ahora.getTime() + dias * 86_400_000).toISOString();
    metadata.subscription_audit = [evento, ...readSubscriptionAudit(metadata)].slice(0, 50);
    return metadata;
  });
  log.warn(`plan demo activado para ${userId.slice(0, 8)} · ${dias} días sin cobro`);
  return { ok: true as const, account, event: evento };
}

/**
 * Cuentas creadas por las pruebas automáticas, que no son personas.
 *
 * `@test.com` y `@example.com` son dominios reservados por norma (RFC 2606 y
 * 6761): nadie puede recibir correo ahí, así que ninguna cuenta con esa dirección
 * es un usuario real. Los prefijos cubren lo que generan las suites y los agentes
 * de QA: `e2e_`, `fav_`, `nav_`, `diag_`, `qa…`, `verif_`.
 *
 * POR QUÉ SE FILTRAN EN VEZ DE BORRARLAS: el panel decía «32 usuarios» cuando hay
 * tres personas, y eso contamina justo lo que el panel existe para medir — cuántos
 * se registran y cuántos piden el plan. Borrarlas de la base es irreversible y el
 * propietario prefirió no hacerlo por ahora, así que se excluyen del conteo. Las
 * cuentas siguen ahí y siguen funcionando para las pruebas.
 */
// Todos los prefijos exigen el guion bajo. Sin él, `^qa` se llevaba por delante a
// `qatar.inversiones@outlook.com` y `^fav` a `favio.restrepo@gmail.com`: personas
// reales que habrían desaparecido del panel sin que nadie lo notara. Contar de
// más es un contador feo; excluir a alguien que sí se registró es perder un dato
// del negocio.
const CUENTA_DE_PRUEBA =
  /(@(test|example)\.(com|test|org)$|@radarqa\.test$|^(e2e|fav|favf|favm|favui|fav_test|nav|diag|sus|free|qaplan|qaadm|verif|panelver|zadm|modos|muro|ataque|alta|secc)_)/i;

export const esCuentaDePrueba = (correo: string | null | undefined): boolean =>
  CUENTA_DE_PRUEBA.test(String(correo ?? ''));

/**
 * Usuarios reales, que son los que el panel debe contar.
 *
 * `incluirPruebas` existe para el día en que haga falta auditarlas: el filtro
 * cambia lo que se ENSEÑA, no lo que hay.
 */
async function listAllUsers({ incluirPruebas = false } = {}) {
  const users: any[] = [];
  for await (const user of todasLasCuentas()) users.push(user);
  return incluirPruebas ? users : users.filter((u) => !esCuentaDePrueba(u?.email));
}

export function listPlans() {
  return { plans: PLAN_CATALOG, comparison: planComparison() };
}

export async function getAccount(userId: string) {
  return publicAccount(await adminUser(userId));
}

export async function syncAccount(userId: string, input: unknown) {
  const parsed = AccountSyncSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.issues[0]?.message ?? 'Datos inválidos' };
  }

  try {
    return { ok: true as const, account: await aplicarCambios(userId, parsed.data) };
  } catch (error) {
    if (error instanceof CuentaLlena || error instanceof LimiteDeAlertas) return { ok: false as const, error: error.message };
    throw error;
  }
}

function aplicarCambios(
  userId: string,
  { preferences, simulationChanges, guestSimulations, alert: alerta }: z.infer<typeof AccountSyncSchema>,
) {
  return updateMetadata(userId, (metadata) => {
    if (preferences) metadata.radar_preferences = preferences;
    if (simulationChanges) {
      metadata.radar_simulations = cambiarSimulaciones(listaDe<Simulation>(metadata.radar_simulations), simulationChanges);
    }
    if (guestSimulations) {
      metadata.radar_simulations = sumarSimulaciones(listaDe<Simulation>(metadata.radar_simulations), guestSimulations);
    }
    if (alerta) {
      const guardada = readAlerts(metadata).find(({ id }) => id === alerta.id);
      // La que se borró en otro aparato no vuelve, y la que está en pausa sigue en pausa.
      if (guardada || !alerta.id) metadata.radar_alerts = conAlerta(metadata, { ...alerta, active: guardada?.active ?? true });
    }
    return metadata;
  });
}

/** No es un fallo: la cuenta ya tiene todas las alertas de su plan. */
class LimiteDeAlertas extends Error {
  constructor(maximo: number) {
    super(maximo === 1
      ? 'Tu plan permite una alerta. Elimina la que tienes para crear otra.'
      : `Tu plan permite ${maximo} alertas. Elimina una para crear otra.`);
  }
}

export async function saveAlert(userId: string, input: unknown) {
  const parsed = RadarAlertInputSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.issues[0]?.message ?? 'Alerta inválida' };
  }
  try {
    return { ok: true as const, account: await guardarAlerta(userId, parsed.data) };
  } catch (error) {
    if (error instanceof LimiteDeAlertas) return { ok: false as const, error: error.message };
    throw error;
  }
}

function guardarAlerta(userId: string, alerta: RadarAlertInput) {
  return updateMetadata(userId, (metadata) => {
    metadata.radar_alerts = conAlerta(metadata, alerta);
    return metadata;
  });
}

const buscanLoMismo = (una: RadarAlertInput, otra: RadarAlertInput): boolean => (
  una.city === otra.city && una.budget === otra.budget && isDeepStrictEqual([...una.type].sort(), [...otra.type].sort())
);

/**
 * Las alertas de la cuenta con esa cambiada o añadida.
 *
 * No quedan dos que busquen lo mismo: gastarían dos de las que da el plan. Se queda la que ya lo buscaba, con
 * lo que se le ha enviado, y activa si alguna de las dos lo estaba.
 */
function conAlerta(metadata: Metadata, alerta: RadarAlertInput): RadarAlert[] {
  const current = readAlerts(metadata);
  const maximo = maxAlertsForPlan(entitledPlanFromMetadata(metadata));
  const laQueCambia = current.find(({ id }) => id === alerta.id);
  const gemela = current.find((una) => una !== laQueCambia && buscanLoMismo(una, alerta));
  const existing = gemela ?? laQueCambia;
  if (gemela && !laQueCambia && gemela.active === alerta.active) return current;
  if (!existing && current.length >= maximo) throw new LimiteDeAlertas(maximo);
  const now = new Date().toISOString();
  const next: RadarAlert = {
    ...existing,
    ...alerta,
    active: alerta.active || !!(laQueCambia && gemela?.active),
    id: existing?.id ?? randomUUID(),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  return [next, ...current.filter((alert) => alert !== existing && alert !== laQueCambia)];
}

export async function deleteAlert(userId: string, alertId: string) {
  const account = await updateMetadata(userId, (metadata) => {
    metadata.radar_alerts = readAlerts(metadata).filter((alert) => alert.id !== alertId);
    return metadata;
  });
  return { ok: true as const, account };
}

export async function registerPlanInterest(userId: string, input: unknown) {
  const parsed = z.object({
    plan: z.literal('pro').default('pro'),
    note: z.string().trim().max(500).optional(),
  }).strict().safeParse(input);
  if (!parsed.success) return { ok: false as const, error: 'Solicitud inválida' };

  const account = await updateMetadata(userId, (metadata) => {
    metadata.plan_interest = {
      plan: 'pro',
      note: parsed.data.note ?? '',
      requestedAt: new Date().toISOString(),
      status: 'new',
    };
    return metadata;
  });
  return { ok: true as const, account };
}

export async function getAdminSummary(requesterId: string) {
  const requester = await adminUser(requesterId);
  if (!isAdminMetadata(metadatosDeCuenta(requester))) return null;

  const users = await listAllUsers();
  const accounts = users.map(publicAccount);
  const statusCounts = accounts.reduce<Record<string, number>>((counts, account) => {
    counts[account.subscriptionStatus] = (counts[account.subscriptionStatus] ?? 0) + 1;
    return counts;
  }, {});
  const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const recentDeliveries = accounts
    .flatMap((account) => account.deliveryHistory)
    .filter((delivery) => Date.parse(delivery.attemptedAt) >= thirtyDaysAgo);
  const sentDeliveries = recentDeliveries.filter((delivery) => delivery.status === 'sent').length;
  const failedDeliveries = recentDeliveries.filter((delivery) => delivery.status === 'failed').length;
  const deliveryAttempts = sentDeliveries + failedDeliveries;
  return {
    generatedAt: new Date().toISOString(),
    users: accounts.length,
    proUsers: accounts.filter((account) => account.plan === 'pro').length,
    interestedUsers: accounts.filter((account) => account.subscriptionStatus === 'interested').length,
    activeAlerts: accounts.reduce(
      (total, account) => total + account.alerts.filter((alert: RadarAlert) => alert.active).length,
      0,
    ),
    completedProfiles: accounts.filter((account) => account.preferences).length,
    subscriptionFunnel: {
      none: statusCounts.none ?? 0,
      interested: statusCounts.interested ?? 0,
      trialing: statusCounts.trialing ?? 0,
      active: statusCounts.active ?? 0,
      pastDue: statusCounts.past_due ?? 0,
      canceled: statusCounts.canceled ?? 0,
    },
    deliveriesLast30Days: recentDeliveries.length,
    sentDeliveries,
    failedDeliveries,
    deliverySuccessRate: deliveryAttempts ? Math.round((sentDeliveries / deliveryAttempts) * 1000) / 10 : null,
    lastDeliveryAt: recentDeliveries
      .map((delivery) => delivery.attemptedAt)
      .sort()
      .at(-1) ?? null,
  };
}

/**
 * Estadísticas de oportunidades por zona (la otra mitad del panel).
 *
 * El cálculo vive en `server/queries.ts` porque es puro inventario y no tiene
 * nada que ver con las cuentas; lo que se hace aquí —y por eso está en este
 * archivo y no en el enrutador— es pasar por el MISMO guardia que el resumen y
 * la cola comercial. Un endpoint administrativo con su propia comprobación de
 * rol es la forma habitual de que una de las cuatro se quede desactualizada.
 *
 * El rol se lee de la bolsa separada (`metadatosDeCuenta`), nunca de
 * `user_metadata`: esa bolsa la reescribe el propio titular y hasta el
 * 2026-07-27 cualquier registrado podía ascenderse a administrador.
 */
export async function getAdminZoneOpportunities(requesterId: string) {
  const requester = await adminUser(requesterId);
  if (!isAdminMetadata(metadatosDeCuenta(requester))) return null;
  return oportunidadesPorZona();
}

/**
 * Métricas de operación para las gráficas del panel.
 *
 * Mismo guardia y por el mismo motivo que `getAdminZoneOpportunities`: `queries.ts`
 * solo sabe traer datos, y un endpoint administrativo con su propia comprobación
 * de rol es la forma habitual de que una de ellas se quede atrás. Aquí no se
 * expone ningún dato personal —son conteos de corridas de scraping y el estado
 * del planificador—, pero sí revela cómo y cuándo opera el sistema por dentro,
 * que no es información de cliente.
 */
export async function getAdminOperationMetrics(requesterId: string) {
  const requester = await adminUser(requesterId);
  if (!isAdminMetadata(metadatosDeCuenta(requester))) return null;
  return metricasOperacion();
}

/**
 * Guarda los porcentajes de la calculadora de gastos.
 *
 * Es la ÚNICA escritura del panel que le cambia un número a todos los usuarios a
 * la vez —la calculadora se pinta en cada ficha—, así que pasa por el mismo
 * guardia que las otras cuatro y devuelve `null` (→ 403) exactamente igual. La
 * validación de rango no está aquí sino en `server/parametros-gastos.ts`, junto
 * a los valores por defecto: quien cambie el rango tiene que ver al lado qué
 * pasa si la tabla no existe.
 */
export async function updateAdminExpenseParameters(requesterId: string, input: unknown) {
  const requester = await adminUser(requesterId);
  if (!isAdminMetadata(metadatosDeCuenta(requester))) return null;
  const body = (input ?? {}) as Record<string, unknown>;
  // El cuerpo va CRUDO a `guardarParametrosGastos`: la conversión a número vive
  // dentro de `validarParametrosGastos`, que es el único punto que puede decidir
  // qué es un porcentaje válido. Convertir aquí con `Number()` era justo lo que
  // dejaba pasar un `null` como 0 %.
  return guardarParametrosGastos(body, {
    id: requesterId,
    nota: typeof body.nota === 'string' ? body.nota : undefined,
  });
}

export async function listAdminPlanInterests(requesterId: string) {
  const requester = await adminUser(requesterId);
  if (!isAdminMetadata(metadatosDeCuenta(requester))) return null;

  const users = await listAllUsers();
  return users
    .map((user) => {
      const metadata = metadatosDeCuenta(user) as Metadata;
      const account = publicAccount(user);
      const interest = metadata.plan_interest && typeof metadata.plan_interest === 'object'
        ? metadata.plan_interest
        : null;
      const latestAudit = readSubscriptionAudit(metadata)[0] ?? null;
      return {
        userId: user.id,
        email: user.email ?? '',
        name: typeof metadata.name === 'string' ? metadata.name : '',
        plan: account.plan,
        subscriptionStatus: account.subscriptionStatus,
        requestedAt: typeof interest?.requestedAt === 'string' ? interest.requestedAt : null,
        interestStatus: typeof interest?.status === 'string' ? interest.status : null,
        note: typeof interest?.note === 'string' ? interest.note : '',
        lastChangedAt: latestAudit?.at ?? null,
      };
    })
    .filter((item) => item.requestedAt || item.subscriptionStatus !== 'none')
    .sort((a, b) => String(b.requestedAt ?? b.lastChangedAt ?? '')
      .localeCompare(String(a.requestedAt ?? a.lastChangedAt ?? '')));
}

export async function updateAdminSubscription(
  requesterId: string,
  targetUserId: string,
  input: unknown,
) {
  const requester = await adminUser(requesterId);
  if (!isAdminMetadata(metadatosDeCuenta(requester))) return null;
  if (!z.string().uuid().safeParse(targetUserId).success) {
    return { ok: false as const, error: 'Usuario inválido' };
  }
  const parsed = SubscriptionUpdateSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.issues[0]?.message ?? 'Cambio inválido' };
  }

  let auditEvent: SubscriptionAuditEvent | null = null;
  const account = await updateMetadata(targetUserId, (metadata) => {
    const fromStatus = subscriptionStatusFromMetadata(metadata);
    const now = new Date().toISOString();
    auditEvent = {
      id: randomUUID(),
      at: now,
      actorUserId: requesterId,
      fromStatus,
      toStatus: parsed.data.status,
      source: 'admin',
      ...(parsed.data.note ? { note: parsed.data.note } : {}),
    };
    metadata.subscription_status = parsed.data.status;
    metadata.plan = parsed.data.status === 'active' || parsed.data.status === 'trialing' ? 'pro' : 'free';
    metadata.subscription_updated_at = now;
    metadata.subscription_source = 'admin';
    // La fecha era de lo que tuviera antes: lo que se concede desde el panel dura hasta que se quite.
    metadata.subscription_valid_until = undefined;
    metadata.subscription_audit = [
      auditEvent,
      ...readSubscriptionAudit(metadata),
    ].slice(0, 50);
    if (metadata.plan_interest && typeof metadata.plan_interest === 'object') {
      metadata.plan_interest = {
        ...metadata.plan_interest,
        status: parsed.data.status === 'active' || parsed.data.status === 'trialing'
          ? 'converted'
          : parsed.data.status === 'canceled'
            ? 'closed'
            : 'contacted',
        updatedAt: now,
      };
    }
    return metadata;
  });
  return { ok: true as const, account, event: auditEvent };
}

/** El último pago aprobado que sigue vigente, con todos los anteriores ya sumados. */
export interface PagoVigente { reference: string; transactionId: string | null; validUntil: string }

/**
 * Deja la cuenta como dicen sus pagos.
 *
 * `leerVigente` se llama con el turno de la cuenta ya tomado: leído antes, dos pagos seguidos
 * podían escribirse al revés y ganar el que dura menos.
 */
export async function applyWompiSubscription(
  userId: string,
  evento: { status: 'APPROVED' | 'VOIDED'; reference: string; transactionId: string; eventAt: string; dePrueba: boolean },
  leerVigente: () => Promise<PagoVigente | null>,
) {
  return updateMetadata(userId, async (metadata) => {
    const vigente = await leerVigente();
    // Sin nada pagado por delante solo se quita lo que se pagó: ni la cortesía ni lo que dio un administrador.
    if (!vigente && (evento.status === 'APPROVED' || !esDePago(metadata.subscription_source))) return metadata;

    // Una anulación no devuelve el plan a quien se lo quitó un administrador.
    const mandaUnAdministrador = metadata.subscription_source === 'admin';
    if (mandaUnAdministrador && evento.status === 'VOIDED') return metadata;

    const history = readSubscriptionAudit(metadata);
    const pago = evento.dePrueba ? 'Pago de prueba' : 'Pago';
    const note = evento.status === 'APPROVED' ? `${pago} confirmado por Wompi`
      : vigente ? `${pago} anulado por Wompi. Sigue vigente otro` : `${pago} anulado por Wompi`;
    const anotado = history.some((event) => (
      event.providerReference === evento.reference && event.providerTransactionId === evento.transactionId && event.note === note
    ));
    // Wompi repite sus avisos: uno ya visto no deshace lo que se decidió después a mano.
    if (anotado && mandaUnAdministrador) return metadata;
    const toStatus = vigente ? 'active' : 'canceled';
    if (
      anotado && metadata.subscription_status === toStatus
      && (!vigente || Date.parse(String(metadata.subscription_valid_until)) === Date.parse(vigente.validUntil))
    ) return metadata;

    const fromStatus = subscriptionStatusFromMetadata(metadata);
    const now = new Date().toISOString();
    const source = evento.dePrueba ? 'wompi_sandbox' : 'wompi';
    metadata.subscription_status = toStatus;
    metadata.plan = vigente ? 'pro' : 'free';
    metadata.subscription_updated_at = now;
    metadata.subscription_source = source;
    if (vigente) {
      metadata.subscription_payment_reference = vigente.reference;
      metadata.subscription_transaction_id = vigente.transactionId;
      metadata.subscription_valid_until = vigente.validUntil;
    }
    if (!anotado) {
      const event: SubscriptionAuditEvent = {
        id: randomUUID(),
        at: evento.eventAt,
        fromStatus,
        toStatus,
        source,
        providerReference: evento.reference,
        providerTransactionId: evento.transactionId,
        note,
      };
      metadata.subscription_audit = [event, ...history].slice(0, 50);
    }
    if (metadata.plan_interest && typeof metadata.plan_interest === 'object') {
      metadata.plan_interest = { ...metadata.plan_interest, status: vigente ? 'converted' : 'closed', updatedAt: now };
    }
    return metadata;
  });
}

export async function exportAccount(userId: string) {
  const account = await getAccount(userId);
  return {
    exportedAt: new Date().toISOString(),
    account,
  };
}

function csvCell(value: unknown): string {
  const text = value == null ? '' : typeof value === 'string' ? value : JSON.stringify(value);
  return `"${text.replaceAll('"', '""')}"`;
}

export async function exportAccountCsv(userId: string) {
  const account = await getAccount(userId);
  const rows: unknown[][] = [
    ['tipo_registro', 'id', 'fecha', 'ciudad', 'presupuesto_millones', 'tipo_inmueble', 'estado', 'detalle'],
    ['cuenta', account.id, '', '', '', '', account.subscriptionStatus, {
      email: account.email,
      name: account.name ?? '',
      plan: account.plan,
      role: account.role,
    }],
  ];
  if (account.preferences) {
    rows.push([
      'preferencias',
      account.id,
      '',
      account.preferences.city,
      account.preferences.budget,
      account.preferences.type,
      'activa',
      '',
    ]);
  }
  for (const simulation of account.simulations) {
    rows.push(['simulacion', simulation.id, '', '', '', simulation.kind, 'guardada', simulation]);
  }
  for (const alert of account.alerts) {
    rows.push([
      'alerta',
      alert.id,
      alert.createdAt,
      alert.city,
      alert.budget,
      alert.type,
      alert.active ? 'activa' : 'pausada',
      {
        ultima_revision: alert.lastCheckedAt ?? '',
        ultimo_envio: alert.lastSentAt ?? '',
        ultima_entrega: alert.lastDeliveryStatus ?? '',
      },
    ]);
  }
  for (const delivery of account.deliveryHistory) {
    rows.push([
      'entrega',
      delivery.id,
      delivery.attemptedAt,
      '',
      '',
      '',
      delivery.status,
      {
        alerta: delivery.alertId,
        coincidencias: delivery.matchCount,
        proveedor: delivery.providerMessageId ?? '',
        error: delivery.error ?? '',
      },
    ]);
  }
  return rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
}
