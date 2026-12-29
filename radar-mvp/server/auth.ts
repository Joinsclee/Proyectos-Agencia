/**
 * Auth del Radar — server-side con service_role (sin exponer claves al cliente).
 * Registro = captura de correo (el "gate" freemium que pidió el cliente: ver
 * parcial → registrar email → suscripción). Login valida contra Supabase Auth.
 */
import { z } from 'zod';
import { supabase, clienteDeSesion, DEMO_ELIGE_QUIEN, MODO_DEMO } from '../lib/supabase.js';
import { conConsentimientos, FALTAN_LOS_TERMINOS } from './consentimiento.js';
import { loginDeDemo } from './demo/sesion.js';
import { createLogger } from '../lib/logger.js';

const log = createLogger('auth');

const RegisterSchema = z.object({
  name: z.string().trim().min(2, 'Nombre muy corto').max(80).optional(),
  email: z.string().trim().toLowerCase().email('Correo inválido'),
  password: z.string().min(8, 'La contraseña debe tener al menos 8 caracteres').max(72),
  acceptTerms: z.boolean().default(false),
  acceptEmails: z.boolean().default(false),
});
const LoginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Correo inválido'),
  password: z.string().min(1, 'Ingresa tu contraseña'),
});

export interface AuthResult {
  ok: boolean;
  error?: string;
  user?: { id: string; email: string; name?: string };
  token?: string;
  /** Token de refresco: lo guarda el navegador para renovar cuando el otro caduque. */
  refreshToken?: string;
}

export async function registerUser(input: unknown): Promise<AuthResult> {
  const parsed = RegisterSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Datos inválidos' };
  const { name, email, password, acceptTerms, acceptEmails } = parsed.data;
  if (!acceptTerms) return { ok: false, error: FALTAN_LOS_TERMINOS };

  const { data, error } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true, // MVP: sin verificación por correo todavía
    user_metadata: { ...(name ? { name } : {}), consents: conConsentimientos({}, { terms: true, emails: acceptEmails }) },
  });

  if (error) {
    // Correo ya registrado → mensaje claro, no error 500.
    // NO se dice que el correo ya existe.
    //
    // La recuperación de contraseña se cuida mucho de no delatar qué direcciones
    // tienen cuenta —ahí está el argumento, en `recuperar-password.ts`— y este
    // formulario lo regalaba en texto plano: probar correos aquí devolvía «ya está
    // registrado» o «cuenta creada», que es un oráculo perfecto. Cerrar una puerta
    // y dejar la otra abierta no protege nada.
    //
    // El mensaje sirve igual a quien de verdad se equivocó de pestaña: le dice qué
    // hacer sin confirmarle a un desconocido que esa dirección existe.
    if (/already.*regist|already.*exist|duplicate/i.test(error.message)) {
      return {
        ok: false,
        error: 'No pudimos crear la cuenta con ese correo. Si ya tienes una, inicia sesión; '
          + 'y si olvidaste la contraseña, puedes recuperarla.',
      };
    }
    log.error(`registro de ${email.slice(0, 3)}***: ${error.message}`);
    return { ok: false, error: 'No se pudo crear la cuenta. Intenta de nuevo.' };
  }
  log.info(`Nuevo registro: ${data.user!.id.slice(0, 8)}`);
  return { ok: true, user: { id: data.user!.id, email, name } };
}

/**
 * ¿Este fallo es del servicio o de las credenciales?
 *
 * Supabase marca las credenciales malas con 400 y un código propio
 * (`invalid_credentials`, `invalid_grant`, `email_not_confirmed`). Todo lo
 * demás —402 por cuota, 429, cualquier 5xx, o un error sin estado, que es lo
 * que deja un corte de red— es el servicio, no la persona.
 *
 * Se decide por lo que SÍ sabemos que es credencial, no por lista de fallos:
 * un código nuevo de Supabase se trataría como fallo de servicio, que es el
 * lado seguro —el usuario reintenta— en vez de acusarle de equivocarse.
 */
export function esFalloDeServicio(error: { status?: number; code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const codigo = String(error.code ?? '').toLowerCase();
  if (codigo.includes('credential') || codigo.includes('grant') || codigo.includes('not_confirmed')) return false;
  const estado = error.status;
  if (estado === 400 || estado === 401 || estado === 403) return false;
  return true;
}

/**
 * No se pudo saber de quién es la sesión, que no es lo mismo que no valga.
 *
 * Quien atiende la petición lo cuenta como un 503. Con un 401 el navegador da la sesión
 * por muerta y la borra.
 */
export class IdentidadNoDisponible extends Error {
  constructor(error: { status?: number; message?: string } | null) {
    super(`el servicio de identidad no responde — ${error?.status ?? '?'} ${error?.message ?? ''}`);
  }
}

export async function loginUser(input: unknown): Promise<AuthResult> {
  const parsed = LoginSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Datos inválidos' };
  const { email, password } = parsed.data;

  // Modo demo: cualquier correo entra como Pro y Supabase Auth no se toca.
  // Va aquí, DESPUÉS de validar el formulario, para que la demo también
  // enseñe los mensajes de «correo inválido» como los enseña el producto.
  if (MODO_DEMO && !DEMO_ELIGE_QUIEN) return loginDeDemo(email);

  // Con un cliente propio: signInWithPassword deja la sesión fijada en el cliente.
  const { data, error } = await clienteDeSesion().auth.signInWithPassword({ email, password });
  if (error || !data.session) {
    // Un servicio caído NO es una contraseña mal puesta.
    //
    // Antes todo error salía como «Correo o contraseña incorrectos», y el día
    // que Supabase restringió el proyecto por cuota (HTTP 402) la app se pasó
    // horas diciéndole a gente con la contraseña correcta que la tenía mal.
    // Eso no solo confunde: les hace cambiarla, reintentar y marcharse creyendo
    // que el fallo es suyo.
    //
    // El mensaje genérico tiene un motivo que sigue valiendo —no decir si un
    // correo existe— pero ese motivo solo cubre el fallo de CREDENCIALES. Un 402,
    // un 5xx o un corte de red son otra cosa y hay que decirlo.
    if (esFalloDeServicio(error)) {
      log.error(`login: el servicio de autenticación no responde — ${error?.status ?? '?'} ${error?.message ?? ''}`);
      return {
        ok: false,
        error: 'No pudimos verificar tu acceso porque el servicio no está respondiendo. '
          + 'No es tu contraseña. Inténtalo en unos minutos.',
      };
    }
    return { ok: false, error: 'Correo o contraseña incorrectos.' };
  }
  return {
    ok: true,
    token: data.session.access_token,
    // El de refresco viaja también, y esto NO es un extra: el token de acceso
    // caduca a la hora, y sin forma de renovarlo la sesión se apagaba sola sin
    // avisar. La pestaña seguía diciendo «Mi cuenta» —el token seguía en el
    // almacenamiento— pero cada petición nueva llegaba sin sesión válida, así que
    // el servidor respondía como a un anónimo: al cambiar un filtro, a alguien
    // registrado le aparecía «crea tu cuenta gratis». El acceso por Google ya lo
    // guardaba; el de correo y contraseña, no.
    refreshToken: data.session.refresh_token,
    user: {
      id: data.user!.id,
      email,
      name: (data.user!.user_metadata?.name as string | undefined) ?? undefined,
    },
  };
}

/**
 * Cambia un token de refresco por una sesión nueva.
 *
 * Lo pide el navegador cuando descubre que su token ya no vale. Va con un cliente
 * propio, como el inicio de sesión: en uno compartido, dos personas que renuevan a
 * la vez recibirían la misma cuenta.
 */
export async function refreshSession(body: unknown): Promise<
  { ok: true; token: string; refreshToken: string } | { ok: false; error: string }
> {
  const refreshToken = (body as { refreshToken?: unknown } | null)?.refreshToken;
  if (typeof refreshToken !== 'string' || refreshToken.length < 10) {
    return { ok: false, error: 'Sesión no renovable' };
  }
  const { data, error } = await clienteDeSesion().auth.refreshSession({ refresh_token: refreshToken });
  if (esFalloDeServicio(error)) throw new IdentidadNoDisponible(error);
  if (error || !data.session) return { ok: false, error: 'Tu sesión expiró. Vuelve a entrar.' };
  return { ok: true, token: data.session.access_token, refreshToken: data.session.refresh_token };
}
