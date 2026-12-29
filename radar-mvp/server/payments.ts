import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { env } from '../lib/env.js';
import { createLogger } from '../lib/logger.js';
import { supabase } from '../lib/supabase.js';
import { applyWompiSubscription, getAccount, type PagoVigente } from './account.js';
import { DIAS_PARA_RENOVAR } from './commercial.js';
import {
  RADAR_PAYMENT_REFERENCE_PREFIX,
  RADAR_PRO_ACCESS_DAYS,
  RADAR_PRO_AMOUNT_IN_CENTS,
  WOMPI_CHECKOUT_URL,
  WOMPI_CURRENCY,
  createWompiCheckoutFields,
  entornoDeLaLlave,
  momentoDelEvento,
  verifyWompiEvent,
  type EntornoDeWompi,
  type WompiPaymentStatus,
} from './wompi.js';

const log = createLogger('pagos');

const PaymentReferenceSchema = z.string()
  .trim()
  .regex(/^RADAR-[A-Z0-9]{24,64}$/, 'Referencia de pago inválida');

type PaymentRow = {
  id: string;
  reference: string;
  environment: EntornoDeWompi;
  status: WompiPaymentStatus;
  amount_in_cents: number;
  currency: string;
  transaction_id: string | null;
  payment_method_type: string | null;
  created_at: string;
  updated_at: string;
  paid_at: string | null;
  valid_until: string | null;
};

const COLUMNAS = 'id, reference, environment, status, amount_in_cents, currency, transaction_id, payment_method_type, created_at, updated_at, paid_at, valid_until';

/** Las llaves con las que se cobra. Si falta alguna no se cobra: ni a medias ni de prueba. */
function llavesDeWompi() {
  const { WOMPI_PUBLIC_KEY: publicKey, WOMPI_INTEGRITY_SECRET: integritySecret, WOMPI_EVENTS_SECRET: eventsSecret } = env;
  if (!publicKey || !integritySecret || !eventsSecret) return null;
  return { publicKey, integritySecret, eventsSecret, entorno: entornoDeLaLlave(publicKey) };
}

/** Lo que la página de planes necesita saber: si se puede pagar y si es de mentira. */
export function estadoDelCobro(): { paymentReady: boolean; paymentSandbox: boolean } {
  const llaves = llavesDeWompi();
  return { paymentReady: !!llaves, paymentSandbox: llaves?.entorno === 'test' };
}

function publicPayment(row: PaymentRow) {
  return {
    id: row.id,
    reference: row.reference,
    sandbox: row.environment === 'test',
    status: row.status,
    amountInCents: row.amount_in_cents,
    currency: row.currency,
    transactionId: row.transaction_id,
    paymentMethodType: row.payment_method_type,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    paidAt: row.paid_at,
    validUntil: row.valid_until,
  };
}

const SIN_COBRO = { ok: false as const, status: 503, error: 'El pago en línea todavía no está disponible' };

export async function createWompiCheckout(
  user: { id: string; email?: string; user_metadata?: Record<string, unknown> | null },
) {
  const llaves = llavesDeWompi();
  if (!llaves) return SIN_COBRO;
  const cuenta = await getAccount(user.id);
  // La tarjeta de prueba de Wompi es pública: con ella cualquiera se daría Radar Pro.
  if (llaves.entorno === 'test' && cuenta.role !== 'admin') return SIN_COBRO;
  if (cuenta.plan === 'pro' && !cuenta.puedeRenovar) {
    return {
      ok: false as const, status: 409,
      error: `Ya tienes Radar Pro. Podrás renovarlo cuando le queden ${DIAS_PARA_RENOVAR} días.`,
    };
  }

  const reference = `${RADAR_PAYMENT_REFERENCE_PREFIX}${randomUUID().replaceAll('-', '').toUpperCase()}`;
  const { data, error } = await supabase
    .from('radar_payments')
    .insert({
      reference,
      user_id: user.id,
      provider: 'wompi',
      environment: llaves.entorno,
      amount_in_cents: RADAR_PRO_AMOUNT_IN_CENTS,
      currency: WOMPI_CURRENCY,
      status: 'PENDING',
    })
    .select(COLUMNAS)
    .single();
  if (error || !data) {
    return { ok: false as const, status: 500, error: 'No se pudo preparar el pago. Inténtalo otra vez.' };
  }

  const redirect = new URL('/pago', env.APP_BASE_URL);
  redirect.searchParams.set('reference', reference);
  const fields = createWompiCheckoutFields({
    publicKey: llaves.publicKey,
    integritySecret: llaves.integritySecret,
    reference,
    redirectUrl: redirect.toString(),
    customerEmail: user.email,
    customerName: typeof user.user_metadata?.name === 'string' ? user.user_metadata.name : undefined,
  });

  return {
    ok: true as const,
    checkout: {
      action: WOMPI_CHECKOUT_URL,
      method: 'GET',
      fields,
      payment: publicPayment(data as PaymentRow),
      accessDays: RADAR_PRO_ACCESS_DAYS,
      sandbox: llaves.entorno === 'test',
    },
  };
}

export async function getWompiPayment(userId: string, referenceInput: unknown) {
  const parsed = PaymentReferenceSchema.safeParse(referenceInput);
  if (!parsed.success) return { ok: false as const, status: 400, error: parsed.error.issues[0]?.message };

  const { data, error } = await supabase
    .from('radar_payments')
    .select(COLUMNAS)
    .eq('user_id', userId)
    .eq('reference', parsed.data)
    .maybeSingle();
  if (error) return { ok: false as const, status: 500, error: 'No se pudo consultar el pago' };
  if (!data) return { ok: false as const, status: 404, error: 'Pago no encontrado' };
  const pago = data as PaymentRow;
  try {
    await ponerLaCuentaAlDia(userId, pago);
  } catch (causa) {
    log.error(`el pago ${pago.reference} está aprobado y la cuenta no se pudo actualizar: ${String(causa)}`);
    return { ok: false as const, status: 503, error: 'El pago está aprobado. Estamos activando tu plan.' };
  }
  return { ok: true as const, payment: publicPayment(pago) };
}

/**
 * Quien mira un pago aprobado va a leer que Radar Pro está activo, así que tiene que ser verdad:
 * el aviso de Wompi pudo guardar el pago y fallar justo al cambiar la cuenta.
 */
async function ponerLaCuentaAlDia(userId: string, pago: PaymentRow): Promise<void> {
  const aprobadoYVigente = pago.status === 'APPROVED' && Date.parse(pago.valid_until ?? '') > Date.now();
  // Un pago de prueba no da nada cuando ya se cobra de verdad.
  if (!aprobadoYVigente || !pago.transaction_id || pago.environment !== llavesDeWompi()?.entorno) return;
  await applyWompiSubscription(userId, {
    status: 'APPROVED',
    reference: pago.reference,
    transactionId: pago.transaction_id,
    eventAt: pago.paid_at ?? pago.updated_at,
    dePrueba: pago.environment === 'test',
  }, () => pagoVigente(userId, pago.environment));
}

/** Si no se puede leer, lanza: Wompi repite el aviso y la cuenta se pone al día entonces. */
async function pagoVigente(userId: string, entorno: EntornoDeWompi): Promise<PagoVigente | null> {
  const { data, error } = await supabase
    .from('radar_payments')
    .select('reference, transaction_id, valid_until')
    .eq('user_id', userId)
    .eq('environment', entorno)
    .eq('status', 'APPROVED')
    .gt('valid_until', new Date().toISOString())
    .order('valid_until', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`pagos vigentes: ${error.message}`);
  return data && { reference: data.reference, transactionId: data.transaction_id, validUntil: data.valid_until };
}

export async function processWompiEvent(input: unknown, headerChecksum?: string) {
  const llaves = llavesDeWompi();
  if (!llaves) return { ok: false as const, status: 503, error: 'El cobro con Wompi no está configurado' };
  const verified = verifyWompiEvent(input, llaves, headerChecksum);
  if (!verified.ok) {
    // Con el secreto de eventos mal copiado se cobra, pero ningún pago activa nada. Esto es lo único que lo delata.
    log.error(`aviso de Wompi rechazado: ${JSON.stringify(verified.error).slice(0, 200)}`);
    return { ok: false as const, status: 401, error: verified.error };
  }

  const transaction = verified.event.data.transaction;
  if (!transaction.reference.startsWith(RADAR_PAYMENT_REFERENCE_PREFIX)) {
    return { ok: true as const, status: 200, received: true, ignored: true };
  }

  const { data, error } = await supabase.rpc('apply_wompi_payment_event', {
    p_reference: transaction.reference,
    p_transaction_id: transaction.id,
    p_status: transaction.status,
    p_payment_method_type: transaction.payment_method_type ?? null,
    p_amount_in_cents: transaction.amount_in_cents,
    p_currency: transaction.currency,
    p_event_timestamp: momentoDelEvento(verified.event),
    p_checksum: verified.event.signature.checksum.toLowerCase(),
    p_access_days: RADAR_PRO_ACCESS_DAYS,
  });
  const row = (Array.isArray(data) ? data[0] : data) as (PaymentRow & { user_id: string | null; applied: boolean }) | null;
  if (error || !row) {
    // El importe y la moneda los compara la base con lo que se pidió al crear el pago.
    log.error(`el pago ${transaction.reference} (transacción ${transaction.id}, ${transaction.status}) no se pudo anotar: ${error?.message ?? 'sin respuesta'}`);
    return { ok: false as const, status: 500, error: 'No se pudo conciliar el evento de pago' };
  }

  if (transaction.status === 'APPROVED' && row.transaction_id !== transaction.id) {
    log.error(`se cobró dos veces el pago ${transaction.reference}: hay que devolver la transacción ${transaction.id}. La que cuenta es ${row.transaction_id}`);
  }

  // Se reconcilia incluso en eventos duplicados: si Supabase Auth falló después
  // de persistir el primer webhook, el reintento de Wompi repara el acceso.
  // Sin `user_id`, la cuenta se borró después de pagar y no hay a quién cambiarle el plan.
  const { user_id: userId, status, reference } = row;
  if (userId && (status === 'APPROVED' || status === 'VOIDED')) {
    await applyWompiSubscription(userId, {
      status,
      reference,
      transactionId: row.transaction_id ?? transaction.id,
      eventAt: new Date(momentoDelEvento(verified.event)).toISOString(),
      dePrueba: llaves.entorno === 'test',
    }, () => pagoVigente(userId, llaves.entorno));
  }

  return {
    ok: true as const,
    status: 200,
    received: true,
    applied: row.applied,
  };
}
