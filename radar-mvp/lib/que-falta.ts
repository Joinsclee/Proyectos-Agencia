/**
 * Qué funciones están apagadas por falta de una llave, dicho al arrancar.
 *
 * Casi ninguna llave es obligatoria, así que quien instala el Radar con las suyas puede olvidar una y no
 * enterarse: la web arranca, `/ready` contesta bien y lo que falta solo lo nota quien va a usarlo.
 */
import { env, sinDireccionPublica } from './env.js';

type Llave = 'RESEND_API_KEY' | 'ALERTS_FROM_EMAIL' | 'WOMPI_PUBLIC_KEY' | 'WOMPI_INTEGRITY_SECRET' | 'WOMPI_EVENTS_SECRET'
  | 'RADAR_ASISTENTE_WEBHOOK' | 'RADAR_ASISTENTE_SECRETO' | 'FIRECRAWL_API_KEY' | 'OPENAI_API_KEY';
export type Llaves = Partial<Record<Llave, string>>;

const SIN_CORREO = 'no sale ningún correo, ni avisos ni para recuperar la contraseña';
export const SIN_DIRECCION = 'Falta APP_BASE_URL: no sale ningún correo y la vuelta del pago lleva a localhost';

/** De esos avisos, los que explican que no salga un correo. */
export const porQueNoHayCorreo = (avisos = queFalta('cron')): string => avisos.filter((a) => a === SIN_DIRECCION || a.endsWith(SIN_CORREO)).join('. ');

const enLista = new Intl.ListFormat('es');

/** Los avisos de cada contenedor. Solo nombres de variables: nunca lo que valen. */
export function queFalta(
  servicio: 'web' | 'cron',
  llaves: Llaves = { ...env, OPENAI_API_KEY: process.env.OPENAI_API_KEY },
  sinDireccion = sinDireccionPublica(),
): string[] {
  const avisos = sinDireccion ? [SIN_DIRECCION] : [];
  const sin = (nombres: Llave[], consecuencia: string, aunqueNoHayaNinguna = true) => {
    const faltan = nombres.filter((nombre) => !llaves[nombre]);
    if (!faltan.length || (!aunqueNoHayaNinguna && faltan.length === nombres.length)) return;
    avisos.push(`Falta${faltan.length > 1 ? 'n' : ''} ${enLista.format(faltan)}: ${consecuencia}`);
  };
  sin(['RESEND_API_KEY', 'ALERTS_FROM_EMAIL'], SIN_CORREO);
  if (servicio === 'cron') {
    sin(['FIRECRAWL_API_KEY'], 'no se cargan Davivienda ni Bancolombia');
    return avisos;
  }
  sin(['OPENAI_API_KEY'], 'las fichas no tienen análisis');
  sin(['RADAR_ASISTENTE_WEBHOOK', 'RADAR_ASISTENTE_SECRETO'], 'el asistente no contesta');
  // Sin ninguna es que todavía no se cobra. Con alguna, es que se quería cobrar y no se puede.
  sin(['WOMPI_PUBLIC_KEY', 'WOMPI_INTEGRITY_SECRET', 'WOMPI_EVENTS_SECRET'], 'no se puede pagar', false);
  return avisos;
}
