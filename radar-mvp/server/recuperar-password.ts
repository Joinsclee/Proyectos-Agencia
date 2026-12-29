/**
 * Recuperar la contraseña olvidada.
 *
 * Dos pasos separados: pedir el enlace (`solicitarRecuperacion`) y usarlo para
 * poner una contraseña nueva (`restablecerPassword`).
 *
 * EL CORREO LO MANDAMOS NOSOTROS, no Supabase. Supabase sabe enviarlo solo, pero
 * su remitente de cortesía tiene un tope de unos pocos correos por hora y escribe
 * en inglés: en el día que a diez personas se les olvide la contraseña, la mitad
 * no recibiría nada y no habría forma de saberlo. Aquí se genera el enlace con la
 * API de administración y se envía por el mismo Resend que ya despacha las
 * alertas, con el texto en español y con registro de lo que pasó.
 *
 * NUNCA se dice si un correo existe. Ni en la respuesta, ni en el mensaje de
 * error, ni por omisión: pedir recuperación para una dirección desconocida
 * responde exactamente lo mismo que para una registrada. Un formulario que
 * distingue ambos casos es una lista de clientes que cualquiera puede consultar
 * probando direcciones, y aquí los clientes son inversionistas inmobiliarios.
 */
import { z } from 'zod';
import { supabase, authClient } from '../lib/supabase.js';
import { createLogger } from '../lib/logger.js';
import { env } from '../lib/env.js';
import { IdentidadNoDisponible, esFalloDeServicio, loginUser } from './auth.js';
import { alPie, boton, COLOR, correo, correoListo, enLaWeb, franja, mandarCorreo, parrafo } from './correo.js';
import { escaparHtml } from './papel.js';

const log = createLogger('recuperar');

const SolicitudSchema = z.object({
  email: z.string().trim().toLowerCase().email('Correo inválido'),
});

const CambioSchema = z.object({
  token: z.string().min(20, 'El enlace no es válido'),
  password: z.string().min(8, 'La contraseña debe tener al menos 8 caracteres').max(72),
});

/** Lo que ve quien pide recuperar, exista o no la cuenta. */
const RESPUESTA_NEUTRA = {
  ok: true as const,
  mensaje: 'Si ese correo tiene cuenta en el Radar, te llega un enlace en un par de minutos. '
    + 'Revisa también la carpeta de spam.',
};

export type ResultadoSolicitud = typeof RESPUESTA_NEUTRA | { ok: false; error: string };

/**
 * Pide el enlace para poner una contraseña nueva.
 *
 * Un fallo al generar el enlace o al enviar el correo se registra pero NO se le
 * cuenta a quien lo pidió: decir «no se pudo enviar» a una dirección y «listo» a
 * otra es la misma filtración por la puerta de atrás.
 */
export async function solicitarRecuperacion(input: unknown): Promise<ResultadoSolicitud> {
  const parsed = SolicitudSchema.safeParse(input);
  // El correo mal escrito sí se dice: no revela nada sobre quién tiene cuenta y
  // sin ese aviso la persona se queda esperando un correo que nunca pidió bien.
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Correo inválido' };
  const { email } = parsed.data;

  if (!correoListo()) {
    log.error(`no hay correo configurado: la recuperación de ${email.slice(0, 3)}*** no salió`);
    // Es igual para todos y no se ha mirado ninguna cuenta: decirlo no delata a nadie.
    return { ok: false, error: 'Ahora mismo no podemos enviar correos. Inténtalo más tarde o escríbenos.' };
  }

  try {
    const { data, error } = await supabase.auth.admin.generateLink({
      type: 'recovery',
      email,
      options: { redirectTo: `${env.APP_BASE_URL.replace(/\/$/, '')}/auth/callback` },
    });
    // Aquí es donde Supabase delata si la cuenta existe. Se traga a propósito.
    if (error || !data?.properties?.action_link) {
      if (error && (error.status ?? 500) >= 500) log.error(`Supabase no generó el enlace de recuperación: ${error.message}`);
      log.info(`recuperación pedida para una dirección sin cuenta o no generable`);
      return RESPUESTA_NEUTRA;
    }

    // Recuperar la contraseña solo tiene sentido para quien se registró con
    // correo y contraseña. Quien entra con Google o Microsoft no tiene ninguna
    // que recuperar, y mandarle el enlace lo llevaría a inventarse una que no
    // necesita —o a quedarse esperando un correo que no le resuelve el problema—.
    // A esa persona se le manda un correo distinto, diciéndole por dónde entra.
    // Lo que NO cambia es la respuesta en pantalla: sigue siendo la misma para
    // todos, porque si variara volvería a delatar qué cuentas existen y de qué
    // tipo son.
    const proveedor = proveedorExterno(data.user);
    if (proveedor) {
      await enviarCorreoDeCuentaExterna(email, proveedor);
      log.info(`recuperación pedida por una cuenta de ${proveedor}: se le indica su vía de acceso`);
      return RESPUESTA_NEUTRA;
    }

    await enviarCorreoDeRecuperacion(email, data.properties.action_link);
    log.info('enlace de recuperación enviado');
  } catch (e) {
    log.error(`no se pudo enviar la recuperación: ${String(e)}`);
  }
  return RESPUESTA_NEUTRA;
}

/** Cómo se llama, para el usuario, cada proveedor externo. */
const NOMBRE_PROVEEDOR: Record<string, string> = { google: 'Google', azure: 'Microsoft' };

/**
 * Con qué proveedor externo entra esta cuenta, si es que no tiene contraseña.
 *
 * Una cuenta puede tener varias identidades a la vez: quien se registró con
 * correo y además vinculó Google tiene las dos, y esa persona SÍ tiene contraseña
 * que recuperar. Por eso la comprobación es «tiene externa y NO tiene la de
 * correo», no «tiene externa».
 */
export function proveedorExterno(user: { identities?: Array<{ provider?: string }> | null } | null | undefined): string | null {
  const identidades = user?.identities ?? [];
  if (!identidades.length) return null;
  if (identidades.some((i) => i.provider === 'email')) return null;
  for (const i of identidades) {
    const nombre = NOMBRE_PROVEEDOR[String(i.provider ?? '')];
    if (nombre) return nombre;
  }
  return null;
}

interface Carta { asunto: string; parrafos: string[]; boton: { href: string; texto: string }; despues: string[] }

/** Manda uno de estos dos correos. Los textos son nuestros; de fuera solo viene el enlace, que se escapa. */
async function enviar(destino: string, { asunto, parrafos, boton: { href, texto }, despues }: Carta): Promise<void> {
  const [titulo] = parrafos;
  await mandarCorreo({
    para: destino,
    asunto,
    html: correo({
      titulo: titulo!,
      avance: parrafos[1]!,
      cuerpo: franja([
        ...parrafos.slice(1).map((dice) => parrafo(escaparHtml(dice), { arriba: 12 })),
        boton(href, texto),
        ...despues.map((dice) => parrafo(escaparHtml(dice), { px: 15, color: COLOR.gris, arriba: 20 })),
      ].join('')),
      pie: alPie(`Si el botón no abre, copia esta dirección en tu navegador:<br><span style="word-break:break-all">${escaparHtml(href)}</span>`),
    }),
    texto: [...parrafos, `${texto}:\n${href}`, ...despues].join('\n\n'),
  });
}

const enviarCorreoDeCuentaExterna = (destino: string, proveedor: string): Promise<void> => enviar(destino, {
  asunto: `Tu cuenta de Radar entra con ${proveedor}`,
  parrafos: [
    'No tienes contraseña que recuperar',
    `Tu cuenta entra con ${proveedor}, así que nunca creaste una contraseña para Radar. Para entrar, usa el botón de ${proveedor} en la página de ingreso.`,
  ],
  boton: { href: enLaWeb('/login'), texto: 'Ir a la página de ingreso' },
  despues: ['Si no pediste esto, no tienes que hacer nada: nadie ha tocado tu cuenta.'],
});

/**
 * El correo dice la verdad sobre lo que pasa si no fuiste tú.
 *
 * Un correo de recuperación llega a veces a alguien que no lo pidió, y esa
 * persona necesita saber en una línea que no tiene que hacer nada. Sin esa frase,
 * lo normal es asustarse y pulsar el enlace «para ver», que es justo lo único que
 * no conviene.
 */
const enviarCorreoDeRecuperacion = (destino: string, enlace: string): Promise<void> => enviar(destino, {
  asunto: 'Cambia tu contraseña de Radar',
  parrafos: ['Cambia tu contraseña', 'Pulsa el botón y elige una contraseña nueva. El enlace sirve una sola vez y caduca en una hora.'],
  boton: { href: enlace, texto: 'Elegir una contraseña nueva' },
  despues: ['Si no pediste esto, no tienes que hacer nada: tu contraseña sigue siendo la misma y el enlace caduca solo.'],
});

/** Cómo apunta Supabase una sesión que nació de un enlace de correo. Es la misma lista que usa él. */
const ABIERTA_CON_EL_CORREO = new Set(['otp', 'magiclink', 'recovery']);

/** Lo que promete el correo que dura el enlace. */
const VIGENCIA_DEL_ENLACE_SEG = 60 * 60;

/**
 * ¿Esta sesión nació del enlace del correo hace menos de una hora?
 *
 * Sin preguntarlo valía la de cualquiera que ya estuviera dentro: robada, o dejada
 * abierta en un computador ajeno, servía para poner otra contraseña sin saber la
 * anterior, y quedarse con la cuenta. La hora importa por lo mismo: quien abre el
 * enlace y no cambia nada se queda dentro, y al renovarse la sesión sigue diciendo
 * que nació del correo.
 *
 * Aquí solo se lee. Que el token es auténtico ya lo comprobó `getUser`.
 */
function vieneDelCorreo(token: string): boolean {
  const desde = Date.now() / 1000 - VIGENCIA_DEL_ENLACE_SEG;
  try {
    const { amr } = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8'));
    return Array.isArray(amr)
      && amr.some((paso) => ABIERTA_CON_EL_CORREO.has(paso?.method) && paso.timestamp > desde);
  } catch {
    return false;
  }
}

/**
 * Cambia la contraseña con el token que trae el enlace del correo.
 *
 * El token se valida con `authClient` y el cambio se hace con la API de
 * administración, en dos pasos deliberados: así en ningún momento se le fija la
 * sesión del usuario al cliente de datos. Hacerlo de un tirón con el cliente
 * compartido es exactamente el fallo que una vez dejó a TODOS los usuarios del
 * Radar viendo cero filas.
 *
 * Devuelve una sesión nueva, porque cambiar la contraseña cierra todas las de esa
 * persona, también la del enlace: sin ella leía «Entrando…» y se quedaba fuera. Si no
 * se puede abrir, la contraseña ya está cambiada igual y se entra a mano.
 */
export async function restablecerPassword(
  input: unknown,
): Promise<{ ok: true; token?: string; refreshToken?: string } | { ok: false; error: string }> {
  const parsed = CambioSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Datos inválidos' };
  const { token, password } = parsed.data;

  const { data, error } = await authClient.auth.getUser(token);
  if (esFalloDeServicio(error)) throw new IdentidadNoDisponible(error);
  const delCorreo = vieneDelCorreo(token);
  if (data?.user && !delCorreo) {
    log.warn(`cambio de contraseña rechazado: la sesión de ${data.user.id.slice(0, 8)} no viene de un enlace reciente del correo`);
  }
  if (error || !data?.user || !delCorreo) {
    return {
      ok: false,
      error: 'Este enlace ya no sirve: caducó o ya se usó. Pide uno nuevo desde «¿Olvidaste tu contraseña?».',
    };
  }

  const { error: errorCambio } = await supabase.auth.admin.updateUserById(data.user.id, { password });
  if (errorCambio) {
    log.error(`no se pudo cambiar la contraseña de ${data.user.id.slice(0, 8)}: ${errorCambio.message}`);
    return { ok: false, error: 'No se pudo cambiar la contraseña. Inténtalo de nuevo.' };
  }
  log.info(`contraseña restablecida: ${data.user.id.slice(0, 8)}`);
  const entrada = await loginUser({ email: data.user.email, password });
  return entrada.ok ? { ok: true, token: entrada.token, refreshToken: entrada.refreshToken } : { ok: true };
}
