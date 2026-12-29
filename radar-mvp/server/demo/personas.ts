/**
 * Las cuentas inventadas de la demo «elegir».
 *
 * La demo de siempre entra como Pro y enseña todo abierto, que es lo que sirve
 * delante de un cliente. Para COMPROBAR el producto hace falta lo contrario:
 * verlo como lo ve quien no tiene cuenta, quien la tiene gratis y quien ya gastó
 * sus fichas del mes. Eso es justo lo que no se puede mirar en la web publicada
 * sin crear cuentas de mentira en la base real.
 *
 * Cada cuenta lleva sus datos en las mismas dos bolsas que Supabase y pasa por el
 * mismo camino que una real (`getUserFromToken` → `auth.getUser`), así que lo que
 * se ve con ellas es lo que decide el código de verdad.
 *
 * El correo termina en `.example`, un dominio reservado por norma (RFC 2606): si
 * algo llegara a escribirles, no hay nadie al otro lado.
 */
import { CUPO_MENSUAL_FREE, periodoDe } from '../cupo.js';
import { HITOS } from '../bienvenida.js';

export const PERSONAS = ['nueva', 'gratis', 'sin-cupo', 'pro', 'admin'] as const;
export type Persona = (typeof PERSONAS)[number];

export interface CuentaDemo {
  id: string;
  email: string;
  created_at: string;
  /** Cuándo cambió por última vez. La página se queda con la respuesta más nueva. */
  updated_at: string;
  user_metadata: Record<string, unknown>;
  app_metadata: Record<string, unknown>;
}

const PREFIJO_TOKEN = 'demo-radar-crece:';
const DOMINIO = '@radar.example';
const DIA_MS = 86_400_000;

const esPersona = (valor: string): valor is Persona => (PERSONAS as readonly string[]).includes(valor);

export const tokenDePersona = (persona: Persona): string => `${PREFIJO_TOKEN}${persona}`;

/** Qué cuenta abre este token, o `null` si no es de ninguna. */
export function personaDeToken(token: string | null | undefined): Persona | null {
  if (!token?.startsWith(PREFIJO_TOKEN)) return null;
  const nombre = token.slice(PREFIJO_TOKEN.length);
  return esPersona(nombre) ? nombre : null;
}

export function personaDeCorreo(correo: string): Persona | null {
  const limpio = correo.trim().toLowerCase();
  if (!limpio.endsWith(DOMINIO)) return null;
  const nombre = limpio.slice(0, -DOMINIO.length);
  return esPersona(nombre) ? nombre : null;
}

/** Identificador del inmueble `n` de la muestra. */
export const idDeMuestra = (n: number): string => `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`;

/** Las diez primeras fichas de una ciudad de la muestra son siempre de pago. */
export const DE_PAGO_POR_CIUDAD = 10;
export const PASO_DE_CIUDAD = 100;

/** Las veinte fichas de pago que alcanza a abrir una cuenta gratis en un mes. */
const FICHAS_ABIERTAS = Array.from({ length: CUPO_MENSUAL_FREE }, (_, i) =>
  idDeMuestra(Math.floor(i / DE_PAGO_POR_CIUDAD) * PASO_DE_CIUDAD + (i % DE_PAGO_POR_CIUDAD) + 1));

export const ID_DE_PERSONA: Record<Persona, string> = {
  nueva: '00000000-0000-4000-8000-0000000000a1',
  gratis: '00000000-0000-4000-8000-0000000000a2',
  'sin-cupo': '00000000-0000-4000-8000-0000000000a3',
  pro: '00000000-0000-4000-8000-0000000000a4',
  admin: '00000000-0000-4000-8000-0000000000a5',
};

export function cuentasDeLaDemo(ahora: Date = new Date()): Record<Persona, CuentaDemo> {
  const haceDias = (dias: number) => new Date(ahora.getTime() - dias * DIA_MS).toISOString();
  const cupo = (abiertas: number) => ({ periodo: periodoDe(ahora), desbloqueadas: FICHAS_ABIERTAS.slice(0, abiertas) });
  const preferencias = { city: 'medellin', budget: '400', type: ['apartment', 'house'], complete: true };
  const alerta = {
    id: 'alerta-de-muestra',
    // Lo mismo que su Radar: es su alerta.
    city: preferencias.city,
    budget: preferencias.budget,
    type: preferencias.type,
    frequency: 'weekly',
    active: true,
    createdAt: haceDias(12),
    updatedAt: haceDias(12),
    lastCheckedAt: haceDias(3),
    lastSentAt: haceDias(3),
    lastDeliveryStatus: 'sent',
    lastMatchCount: 6,
  };
  const envio = {
    id: 'envio-de-muestra', alertId: alerta.id, attemptedAt: haceDias(3), status: 'sent', matchCount: 6,
  };
  /** Radar Pro de cortesía: el que hoy se activa sin pagar. */
  const cortesia = {
    plan: 'pro',
    subscription_status: 'active',
    subscription_source: 'demo',
    subscription_updated_at: haceDias(5),
    subscription_valid_until: new Date(ahora.getTime() + 25 * DIA_MS).toISOString(),
  };
  const cuenta = (
    persona: Persona,
    propios: Record<string, unknown>,
    delServidor: Record<string, unknown>,
  ): CuentaDemo => ({
    id: ID_DE_PERSONA[persona],
    email: `${persona}${DOMINIO}`,
    created_at: haceDias(20),
    updated_at: haceDias(12),
    user_metadata: { favorites: [], onboarding_hitos: [...HITOS], ...propios },
    app_metadata: { provider: 'email', ...delServidor },
  });

  return {
    nueva: cuenta('nueva', { name: 'Cuenta nueva', onboarding_hitos: [] }, {}),
    gratis: cuenta('gratis', {
      name: 'Cuenta gratis',
      radar_preferences: preferencias,
      radar_alerts: [alerta],
      radar_alert_deliveries: [envio],
      favorites: [
        { kind: 'portal', id: idDeMuestra(1), at: haceDias(2) },
        { kind: 'portal', id: idDeMuestra(PASO_DE_CIUDAD + 15), at: haceDias(4) },
      ],
    }, { unlock_quota: cupo(3) }),
    'sin-cupo': cuenta('sin-cupo', { name: 'Cuenta sin fichas' }, { unlock_quota: cupo(CUPO_MENSUAL_FREE) }),
    pro: cuenta('pro', { name: 'Cuenta Pro', radar_preferences: preferencias, radar_alerts: [alerta] }, cortesia),
    admin: cuenta('admin', { name: 'Administración' }, { ...cortesia, subscription_source: 'admin', role: 'admin' }),
  };
}
