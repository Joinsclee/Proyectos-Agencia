/**
 * Lo que alguien aceptó al crear su cuenta, y cuándo.
 *
 * Son dos cosas separadas, como pide la política de datos publicada (puntos 1.2 y 7): los términos, sin los
 * que no hay cuenta, y los correos con oportunidades, que son voluntarios y se pueden cambiar en «Tu cuenta».
 * Se guardan en `user_metadata`: no dan permiso para nada dentro de Radar.
 */
import { z } from 'zod';

/**
 * Desde cuándo hay casillas. A las cuentas anteriores no se les pide nada.
 *
 * Solo importa al volver de Google o de Microsoft, que crean la cuenta sin pasar por el formulario.
 */
const HAY_CASILLAS_DESDE = Date.parse('2026-12-29T00:00:00Z');

export const FALTAN_LOS_TERMINOS = 'Para crear tu cuenta hace falta que aceptes los Términos y la Política de datos.';

const RespuestaSchema = z.object({ accepted: z.boolean(), at: z.string().datetime() });
const ConsentimientosSchema = z.object({ terms: RespuestaSchema.optional(), emails: RespuestaSchema.optional() });
export type Consentimientos = z.infer<typeof ConsentimientosSchema>;

/** Lo que manda una página: aceptar los términos (no se pueden «desaceptar» con la cuenta abierta) o cambiar los correos. */
export const CambioDeConsentimientoSchema = z.object({ terms: z.literal(true).optional(), emails: z.boolean().optional() })
  .strict().refine((cambio) => Object.keys(cambio).length > 0, 'No hay nada que guardar');
export type CambioDeConsentimiento = z.infer<typeof CambioDeConsentimientoSchema>;

export function leerConsentimientos(metadata: Record<string, unknown>): Consentimientos {
  const leido = ConsentimientosSchema.safeParse(metadata.consents);
  return leido.success ? leido.data : {};
}

/** Con su fecha. Repetir la misma respuesta conserva la primera: es la que vale como constancia. */
export function conConsentimientos(antes: Consentimientos, cambio: CambioDeConsentimiento, ahora = new Date()): Consentimientos {
  const at = ahora.toISOString();
  const nueva = (clave: keyof Consentimientos) => {
    const accepted = cambio[clave];
    return accepted === undefined || antes[clave]?.accepted === accepted ? {} : { [clave]: { accepted, at } };
  };
  return { ...antes, ...nueva('terms'), ...nueva('emails') };
}

/** ¿Hay que enseñarle las casillas? Solo a una cuenta nacida cuando ya las había y que no pasó por ellas. */
export function faltaAceptar(creada: string | undefined, metadata: Record<string, unknown>): boolean {
  return Date.parse(creada ?? '') >= HAY_CASILLAS_DESDE && !leerConsentimientos(metadata).terms?.accepted;
}
