import { z } from 'zod';
import { env } from '../lib/env.js';
import { LIMITE_CONSULTAS_FREE } from './asistente.js';
import { ciudadParaGuardar } from './ciudades-guardadas.js';
import { CUPO_REPORTES_FREE } from './cupo-reportes.js';
import { CUPO_MENSUAL_FREE } from './cupo.js';
import { entornoDeLaLlave } from './wompi.js';

export const PLAN_CATALOG = [
  {
    code: 'free',
    name: 'Explorador',
    priceMonthlyCop: 0,
    description: 'Para conocer el mercado y evaluar unas cuantas oportunidades.',
  },
  {
    code: 'pro',
    name: 'Radar Pro',
    priceMonthlyCop: 49_900,
    billingPeriodDays: 30,
    renewalMode: 'manual',
    description: 'Para abrir todas las oportunidades y seguir varias búsquedas.',
  },
] as const;

/** Las mismas filas para los dos planes, con las cifras que de verdad se aplican. */
export const planComparison = () => [
  { que: 'Buscar en portales, bancos y remates', free: 'Sí', pro: 'Sí' },
  { que: 'Fichas de oportunidad completas', free: `${CUPO_MENSUAL_FREE} al mes`, pro: 'Sin límite' },
  { que: 'Dirección, contacto y fuente original', free: `En esas ${CUPO_MENSUAL_FREE}`, pro: 'En todas' },
  { que: 'Reportes para descargar', free: `${CUPO_REPORTES_FREE} al mes`, pro: 'Sin límite' },
  { que: 'Preguntas a Mateo, el asistente', free: `${LIMITE_CONSULTAS_FREE} al mes`, pro: 'Sin límite' },
  { que: 'Alertas por correo', free: String(maxAlertsForPlan('free')), pro: `Hasta ${maxAlertsForPlan('pro')}` },
  { que: 'Guardados y simulaciones', free: 'Sí', pro: 'Sí' },
];

export type CommercialPlan = (typeof PLAN_CATALOG)[number]['code'];
export type SubscriptionStatus = 'none' | 'interested' | 'trialing' | 'active' | 'past_due' | 'canceled';

export const SubscriptionUpdateSchema = z.object({
  status: z.enum(['none', 'trialing', 'active', 'past_due', 'canceled']),
  note: z.string().trim().max(500).optional(),
}).strict();

export const SubscriptionAuditEventSchema = z.object({
  id: z.string().uuid(),
  at: z.string().datetime(),
  actorUserId: z.string().uuid().optional(),
  fromStatus: z.enum(['none', 'interested', 'trialing', 'active', 'past_due', 'canceled']),
  toStatus: z.enum(['none', 'trialing', 'active', 'past_due', 'canceled']),
  source: z.enum(['admin', 'wompi', 'wompi_sandbox']),
  note: z.string().trim().max(500).optional(),
  providerReference: z.string().trim().max(100).optional(),
  providerTransactionId: z.string().trim().max(200).optional(),
}).strict();

export type SubscriptionUpdate = z.infer<typeof SubscriptionUpdateSchema>;
export type SubscriptionAuditEvent = z.infer<typeof SubscriptionAuditEventSchema>;

const CitySchema = z.string().trim().toLowerCase().min(2).max(80)
  .regex(/^[a-záéíóúüñ0-9 -]+$/i, 'Ciudad inválida');
/** La ciudad que entra se guarda escrita como en los inmuebles: «Medellín» → «medellin». */
const CiudadParaGuardarSchema = z.string().transform(ciudadParaGuardar).pipe(CitySchema);
const PropertyTypeSchema = z.enum([
  '', 'apartment', 'house', 'commercial', 'lot', 'farm', 'office',
  'warehouse', 'parking', 'building', 'vehicle', 'rights',
]);

/**
 * Los tipos que le interesan a alguien: una lista, no uno solo.
 *
 * Lo pidió el cliente al ver el paso: «acá deberíamos poder seleccionar varias,
 * porque una persona puede decir: me interesan apartamentos y casas». Y en el mismo
 * momento señaló por qué «Cualquier tipo» no lo resolvía: «cualquier tipo no dice
 * nada y eso mandará de todos».
 *
 * ACEPTA TAMBIÉN UN SOLO VALOR, y no por comodidad: las preferencias ya guardadas
 * de los usuarios que existen tienen `type: 'apartment'` en su metadata. Si el
 * esquema exigiera lista, todas fallarían la validación a la vez y esas cuentas
 * perderían su Radar configurado sin haber hecho nada. Se normaliza a lista aquí,
 * en el borde, así que el resto del código ve siempre lo mismo.
 *
 * La lista vacía significa «cualquier tipo», igual que la cadena vacía significaba
 * eso antes.
 */
export const PropertyTypesSchema = z.union([PropertyTypeSchema, z.array(PropertyTypeSchema).max(12)])
  .transform((valor) => {
    const lista = Array.isArray(valor) ? valor : [valor];
    // Sin vacíos ni repetidos: `['', 'house']` es «cualquier tipo» mezclado con un
    // tipo concreto, y eso no significa nada. Gana lo concreto.
    const limpia = [...new Set(lista.filter((t) => t !== ''))];
    return limpia;
  });

export const RadarPreferencesSchema = z.object({
  city: CiudadParaGuardarSchema,
  budget: z.union([z.string(), z.number()]).transform(String)
    .refine((value) => value === '' || (/^\d{1,6}$/.test(value) && Number(value) >= 50), 'Presupuesto inválido'),
  type: PropertyTypesSchema,
  complete: z.literal(true),
}).strict();

export type RadarPreferences = z.infer<typeof RadarPreferencesSchema>;

export const RadarAlertInputSchema = z.object({
  id: z.string().trim().min(1).max(80).optional(),
  city: CiudadParaGuardarSchema,
  budget: z.union([z.string(), z.number()]).transform(String)
    .refine((value) => value === '' || (/^\d{1,6}$/.test(value) && Number(value) >= 50), 'Presupuesto inválido'),
  // Varios tipos, como en las preferencias, y con la misma tolerancia al valor
  // único: las alertas ya guardadas llevan una cadena.
  type: PropertyTypesSchema,
  frequency: z.literal('weekly').default('weekly'),
  active: z.boolean().default(true),
}).strict();

export type RadarAlertInput = z.infer<typeof RadarAlertInputSchema>;
/**
 * Una alerta ya guardada, tal como está.
 *
 * La ciudad NO se corrige al leer. El proceso que manda los correos lee con este
 * mismo esquema: corregirla aquí haría que publicar el arreglo despertara de golpe
 * las alertas viejas, y ese envío lo tiene que decidir una persona. Para eso está
 * `scripts/corregir-ciudades-guardadas.ts`.
 */
export const RadarAlertSchema = RadarAlertInputSchema.extend({
  id: z.string().trim().min(1).max(80),
  city: CitySchema,
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  lastCheckedAt: z.string().datetime().optional(),
  lastSentAt: z.string().datetime().optional(),
  nextRetryAt: z.string().datetime().optional(),
  consecutiveFailures: z.number().int().min(0).max(10).optional(),
  lastError: z.string().trim().max(500).optional(),
  lastDeliveryStatus: z.enum(['sent', 'no_matches', 'failed']).optional(),
  lastMatchCount: z.number().int().min(0).max(100).optional(),
}).strict();

export type RadarAlert = z.infer<typeof RadarAlertSchema>;

export const RadarDeliveryRecordSchema = z.object({
  id: z.string().trim().min(1).max(100),
  alertId: z.string().trim().min(1).max(80),
  attemptedAt: z.string().datetime(),
  status: z.enum(['sent', 'no_matches', 'failed']),
  matchCount: z.number().int().min(0).max(100),
  providerMessageId: z.string().trim().max(200).optional(),
  error: z.string().trim().max(500).optional(),
  retryAt: z.string().datetime().optional(),
}).strict();

export type RadarDeliveryRecord = z.infer<typeof RadarDeliveryRecordSchema>;

export const SimulationSchema = z.object({
  key: z.string().min(1).max(200),
  kind: z.enum(['portal', 'banco', 'remate']),
  id: z.string().min(1).max(200),
  base: z.number().positive().finite(),
}).passthrough();

export type Simulation = z.infer<typeof SimulationSchema>;

/** Lo que un navegador le manda a la cuenta: lo que se cambió en él, o lo que se guardó antes de entrar. */
export const AccountSyncSchema = z.object({
  preferences: RadarPreferencesSchema.optional(),
  /** Por su clave, cómo quedó cada simulación, o `null` si se borró. */
  simulationChanges: z.record(z.string().min(1).max(200), SimulationSchema.nullable())
    .refine((cambios) => Object.entries(cambios).every(([clave, una]) => !una || una.key === clave), 'Simulación inválida')
    .optional(),
  /** La alerta de Mi Radar. Con `id` es la que la página tenía a la vista; sin él, una nueva. */
  alert: RadarAlertInputSchema.omit({ active: true }).optional(),
  /** Las que se guardaron sin haber entrado. Pueden llevar meses en el navegador: las que ya no se entiendan se ignoran. */
  guestSimulations: z.array(z.unknown()).transform((lista) => lista.flatMap((una) => {
    const leida = SimulationSchema.safeParse(una);
    return leida.success ? [leida.data] : [];
  })).optional(),
}).strict();

/**
 * Las simulaciones de la cuenta con lo que cambió un navegador. Llegaba su lista entera, y la de uno
 * que llevaba semanas cerrado borraba las que se hubieran guardado desde otro aparato.
 */
export function cambiarSimulaciones(
  guardadas: readonly Simulation[],
  cambios: Readonly<Record<string, Simulation | null>>,
): Simulation[] {
  const cambiadas = Object.values(cambios).filter((simulacion) => simulacion !== null);
  return [...cambiadas, ...guardadas.filter(({ key }) => !Object.hasOwn(cambios, key))];
}

/** ¿Se guardó después que la otra? Si alguna no dice cuándo, no se sabe y es que no. `app.js` lleva la misma cuenta. */
const esPosterior = (una: Simulation, otra: Simulation): boolean => (
  Date.parse(String(una.savedAt)) > Date.parse(String(otra.savedAt))
);

/**
 * Las de la cuenta con las que falten de otra lista. Si chocan se queda la de la cuenta, salvo que la otra
 * se guardara después: es la que se cambió con la sesión caducada. Repetirlo no cambia nada.
 */
export function sumarSimulaciones(guardadas: readonly Simulation[], otras: readonly Simulation[]): Simulation[] {
  const enLaCuenta = new Map(guardadas.map((una) => [una.key, una]));
  const pasan = otras.filter((una) => {
    const laSuya = enLaCuenta.get(una.key);
    return !laSuya || esPosterior(una, laSuya);
  });
  const lasQuePasan = new Set(pasan.map(({ key }) => key));
  return [...pasan, ...guardadas.filter(({ key }) => !lasQuePasan.has(key))];
}

export function commercialPlanFromMetadata(metadata: Record<string, unknown> | null | undefined): CommercialPlan {
  const value = String(metadata?.plan ?? '').toLowerCase();
  return value === 'suscrito' || value === 'pro' || value === 'premium' ? 'pro' : 'free';
}

/** ¿Lo pagó la persona, con dinero real o de prueba? */
export const esDePago = (origen: unknown): origen is 'wompi' | 'wompi_sandbox' => (
  origen === 'wompi' || origen === 'wompi_sandbox'
);

/**
 * ¿El plan se acaba al llegar su fecha? Lo pagado y lo que concede un administrador, siempre.
 * La cortesía, cuando ya se cobra: mientras se regala, cualquiera puede volver a pedirla.
 */
export const venceEnSuFecha = (origen: unknown): boolean => (
  esDePago(origen) || origen === 'admin' || (origen === 'demo' && env.RADAR_DEMO_PLAN !== '1')
);

/** Cuántos días antes de que termine se puede pagar el siguiente. */
export const DIAS_PARA_RENOVAR = 7;

/** ¿Le queda poco a su plan? Antes no se le ofrece: casi siempre sería pagar dos veces sin querer. Sin fecha no se acaba. */
export function puedeRenovar(metadata: Record<string, unknown> | null | undefined, now = new Date()): boolean {
  if (!venceEnSuFecha(metadata?.subscription_source) || subscriptionStatusFromMetadata(metadata, now) !== 'active') return false;
  const leQueda = Date.parse(String(metadata?.subscription_valid_until ?? '')) - now.getTime();
  return leQueda <= DIAS_PARA_RENOVAR * 86_400_000;
}

/** Lo pagado con la tarjeta de prueba de Wompi deja de valer en cuanto se cobra de verdad. */
const fueDePruebaYYaSeCobra = (origen: unknown): boolean => (
  origen === 'wompi_sandbox' && !!env.WOMPI_PUBLIC_KEY && entornoDeLaLlave(env.WOMPI_PUBLIC_KEY) === 'prod'
);

export function subscriptionStatusFromMetadata(
  metadata: Record<string, unknown> | null | undefined,
  now = new Date(),
): SubscriptionStatus {
  const value = String(metadata?.subscription_status ?? '').toLowerCase();
  if (['trialing', 'active'].includes(value) && venceEnSuFecha(metadata?.subscription_source)) {
    const validUntil = Date.parse(String(metadata?.subscription_valid_until ?? ''));
    if (Number.isFinite(validUntil) && validUntil <= now.getTime()) return 'past_due';
    if (fueDePruebaYYaSeCobra(metadata?.subscription_source)) return 'past_due';
  }
  if (['none', 'trialing', 'active', 'past_due', 'canceled'].includes(value)) return value as SubscriptionStatus;
  if (commercialPlanFromMetadata(metadata) === 'pro') return 'active';
  if (metadata?.plan_interest) return 'interested';
  return 'none';
}

/**
 * El acceso Pro depende del ciclo de vida de la suscripción. Los planes
 * históricos sin subscription_status se conservan como activos por
 * compatibilidad; past_due y canceled pierden el contenido restringido.
 */
export function entitledPlanFromMetadata(
  metadata: Record<string, unknown> | null | undefined,
  now = new Date(),
): CommercialPlan {
  const status = subscriptionStatusFromMetadata(metadata, now);
  return status === 'trialing' || status === 'active' ? 'pro' : 'free';
}

export function maxAlertsForPlan(plan: CommercialPlan): number {
  return plan === 'pro' ? 5 : 1;
}

/** Los tipos de una alerta, venga como lista o como el valor único de antes. */
export function tiposDeAlerta(alert: { type?: unknown }): string[] {
  if (Array.isArray(alert.type)) return alert.type.filter((t): t is string => typeof t === 'string' && t !== '');
  return typeof alert.type === 'string' && alert.type !== '' ? [alert.type] : [];
}

/**
 * Dos alertas que piden lo mismo son una alerta.
 *
 * Ciudad, tipos y presupuesto: si coinciden, el correo que saldría de una es el
 * que saldría de la otra. La idempotencia de envío no protege de esto —su clave
 * lleva el `alert.id`, así que dos identificadores distintos son dos correos—,
 * y no es hipotético: al revisar antes de encender el despacho, dos de las tres
 * cuentas con alertas tenían la suya duplicada. Una habría recibido el mismo
 * correo dos veces; la otra, dos correos con 1 y con 7 inmuebles, que es peor
 * porque parecen desmentirse.
 */
export function huellaDeAlerta(alert: RadarAlert): string {
  return [
    String(alert.city ?? '').trim().toLowerCase(),
    tiposDeAlerta(alert).slice().sort().join('+'),
    String(alert.budget ?? ''),
  ].join('|');
}

/**
 * Las alertas activas que salen con ese plan: las que se tocaron más tarde, que van primero en la cuenta.
 *
 * Quien deja el plan de pago conserva las suyas. Las que ya no le cubre esperan intactas, por si vuelve.
 */
export function alertasQueCubre(plan: CommercialPlan, alerts: RadarAlert[]): Set<string> {
  const activas = alerts.filter(({ active }) => active);
  const busquedas = [...new Set(activas.map(huellaDeAlerta))].slice(0, maxAlertsForPlan(plan));
  return new Set(activas.filter((alert) => busquedas.includes(huellaDeAlerta(alert))).map(({ id }) => id));
}

export function readAlerts(metadata: Record<string, unknown> | null | undefined): RadarAlert[] {
  if (!Array.isArray(metadata?.radar_alerts)) return [];
  return metadata.radar_alerts
    .map((item) => RadarAlertSchema.safeParse(item))
    .filter((result) => result.success)
    .map((result) => result.data)
    .slice(0, 5);
}

/** Las revisiones que guarda una cuenta: las que se enseñan. Cada una viaja en el token (`exigirQueQuepa`). */
export const MAX_REVISIONES = 20;

export function readDeliveryHistory(
  metadata: Record<string, unknown> | null | undefined,
): RadarDeliveryRecord[] {
  if (!Array.isArray(metadata?.radar_alert_deliveries)) return [];
  return metadata.radar_alert_deliveries
    .map((item) => RadarDeliveryRecordSchema.safeParse(item))
    .filter((result) => result.success)
    .map((result) => result.data)
    .slice(0, MAX_REVISIONES);
}

export function readSubscriptionAudit(
  metadata: Record<string, unknown> | null | undefined,
): SubscriptionAuditEvent[] {
  if (!Array.isArray(metadata?.subscription_audit)) return [];
  return metadata.subscription_audit
    .map((item) => SubscriptionAuditEventSchema.safeParse(item))
    .filter((result) => result.success)
    .map((result) => result.data)
    .slice(0, 50);
}

export function isAdminMetadata(metadata: Record<string, unknown> | null | undefined): boolean {
  return metadata?.role === 'admin' || metadata?.is_admin === true;
}

export function isAlertDue(alert: RadarAlert, now = new Date()): boolean {
  if (!alert.active) return false;
  if (alert.nextRetryAt) {
    const retryAt = Date.parse(alert.nextRetryAt);
    return !Number.isFinite(retryAt) || retryAt <= now.getTime();
  }
  const updatedAt = Date.parse(alert.updatedAt);
  const checkedAt = Date.parse(alert.lastCheckedAt ?? '');
  if (Number.isFinite(updatedAt) && Number.isFinite(checkedAt) && updatedAt > checkedAt) return true;
  const anchor = alert.lastCheckedAt || alert.lastSentAt || alert.createdAt;
  const timestamp = Date.parse(anchor);
  if (!Number.isFinite(timestamp)) return true;
  return now.getTime() - timestamp >= 7 * 24 * 60 * 60 * 1000;
}
