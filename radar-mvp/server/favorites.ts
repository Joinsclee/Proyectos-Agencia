/**
 * Favoritos del Radar — propiedades guardadas por un usuario registrado.
 *
 * Almacenamiento: `user_metadata.favorites` del usuario en Supabase Auth (vía
 * service_role). Pragmático para el MVP: no requiere tabla/migración y queda
 * atado al usuario. Si escala (vistas "quién guardó X", conteos), migrar a una
 * tabla `radar_favoritos` — toda la I/O está aislada en este módulo.
 *
 * Auth: el cliente manda su access_token (Bearer); `getUserFromToken` lo valida
 * contra Supabase Auth y devuelve el usuario.
 */
import { supabase, authClient } from '../lib/supabase.js';
import { usuarioDeDemo } from './demo/sesion.js';
import { createLogger } from '../lib/logger.js';
import { IdentidadNoDisponible, esFalloDeServicio } from './auth.js';
import { entitledPlanFromMetadata, subscriptionStatusFromMetadata, type SubscriptionStatus } from './commercial.js';
import { leerCupo, type Cupo } from './cupo.js';
import { leerConsultas, type Consultas } from './asistente.js';
import { leerCupoReportes, type CupoReportes } from './cupo-reportes.js';
import { enFila } from './fila-por-cuenta.js';
import {
  exigirQueQuepa,
  metadatosDeCuenta,
  pareceIntentoDeAscenso,
  privilegiosEnBolsaDelUsuario,
  type CuentaSupabase,
} from './account-metadata.js';

const log = createLogger('favorites');

/**
 * Después de migrar, ninguna cuenta debería traer permisos en su propia bolsa.
 * Si los trae con un valor que concede algo, o la cuenta no se migró, o alguien
 * está probando a ascenderse con `PUT /auth/v1/user`. En ambos casos el valor ya
 * se ignoró; esto solo deja rastro para poder verlo.
 */
function avisarSiHayPrivilegiosPropios(user: CuentaSupabase & { id?: string }): void {
  if (!pareceIntentoDeAscenso(user.user_metadata, user.app_metadata)) return;
  const campos = privilegiosEnBolsaDelUsuario(user.user_metadata).join(', ');
  log.warn(`cuenta ${String(user.id ?? '').slice(0, 8)}: privilegios en user_metadata ignorados (${campos})`);
}

export type FavKind = 'portal' | 'banco' | 'remate';
export interface FavRef { kind: FavKind; id: string; at: string }
export interface AuthUser {
  id: string;
  email: string;
  name?: string;
  /** 'free' | 'suscrito' | 'pro'. Decide si se entregan las fichas de oportunidad. */
  plan?: string;
  subscriptionStatus?: SubscriptionStatus;
  role?: 'user' | 'admin';
  /**
   * Cupo mensual ya resuelto. Se adjunta aquí porque validar el token ya trae la
   * metadata completa: leerlo aparte sería una segunda ida a Supabase en el
   * camino caliente de cada listado.
   */
  cupo?: Cupo;
  /** Cupo mensual de reportes descargables, leído de la misma metadata. */
  cupoReportes?: CupoReportes;
  /** Consultas al asistente gastadas este mes, de la misma metadata. */
  consultas?: Consultas;
}

/** Valida el access_token y devuelve el usuario (o null si inválido/expirado). Lanza si no se pudo saber. */
export async function getUserFromToken(token: string | null): Promise<AuthUser | null> {
  // El modo demo se pregunta ANTES del guardia de «sin token»: en la demo no hay
  // inicio de sesión y quien entra no trae ninguno, así que cortar aquí dejaba
  // a todo el mundo como anónimo y la aplicación entera con candado.
  //
  // Con el modo apagado esto devuelve `null` en su primera línea y el camino
  // real sigue exactamente igual: no hay dos formas de autenticarse conviviendo.
  const deDemo = usuarioDeDemo(token);
  if (deDemo) return deDemo;
  if (!token) return null;
  const { data, error } = await authClient.auth.getUser(token); // cliente aislado (no contamina datos)
  if (esFalloDeServicio(error)) throw new IdentidadNoDisponible(error);
  if (error || !data.user) return null;
  // Vista con los permisos tomados de app_metadata: lo que el usuario escriba en
  // su propia bolsa no decide su plan ni su rol. Ver `account-metadata.ts`.
  const metadata = metadatosDeCuenta(data.user);
  avisarSiHayPrivilegiosPropios(data.user);
  return {
    id: data.user.id,
    email: data.user.email ?? '',
    name: (metadata.name as string | undefined) ?? undefined,
    // El permiso efectivo considera el ciclo de vida, no solo la etiqueta del plan.
    plan: entitledPlanFromMetadata(metadata),
    subscriptionStatus: subscriptionStatusFromMetadata(metadata),
    role: metadata.role === 'admin' || metadata.is_admin === true
      ? 'admin'
      : 'user',
    cupo: leerCupo(metadata),
    cupoReportes: leerCupoReportes(metadata),
    consultas: leerConsultas(metadata),
  };
}

function readFavs(user: any): FavRef[] {
  const f = user?.user_metadata?.favorites;
  return Array.isArray(f) ? (f as FavRef[]).filter((x) => x && x.id && x.kind) : [];
}
const keyOf = (f: { kind: string; id: string }) => `${f.kind}:${f.id}`;

async function leerFavoritos(userId: string): Promise<FavRef[]> {
  const { data, error } = await supabase.auth.admin.getUserById(userId);
  if (error) throw new Error(`favoritos: ${error.message}`);
  return readFavs(data.user);
}

/** Para pintar los corazones: si no se pueden leer salen apagados, y la página abre igual. */
export async function listFavorites(userId: string): Promise<FavRef[]> {
  try {
    return await leerFavoritos(userId);
  } catch (e) {
    log.error(`listFavorites ${userId}`, e);
    return [];
  }
}

/**
 * Deja un favorito como lo quiere la página. Las pestañas de antes no lo dicen: le da la vuelta.
 * Devuelve cómo quedó. Si no cabe, lanza `CuentaLlena`.
 */
export function toggleFavorite(
  userId: string, kind: FavKind, id: string, comoLoQuiere?: boolean,
): Promise<{ favorited: boolean; favorites: FavRef[] }> {
  return enFila(userId, async () => {
    const { data, error } = await supabase.auth.admin.getUserById(userId);
    if (error || !data.user) throw new Error('usuario no encontrado');
    const cur = readFavs(data.user);
    const target = keyOf({ kind, id });
    const exists = cur.some((f) => keyOf(f) === target);
    const favorited = comoLoQuiere ?? !exists;
    if (favorited === exists) return { favorited, favorites: cur };
    const next = exists
      ? cur.filter((f) => keyOf(f) !== target)
      : [{ kind, id, at: new Date().toISOString() }, ...cur];
    exigirQueQuepa(data.user.user_metadata, { ...data.user.user_metadata, favorites: next });
    const { error: upErr } = await supabase.auth.admin.updateUserById(userId, {
      // Solo esta clave: mandar las demás desharía lo que se haya guardado desde la lectura.
      user_metadata: { favorites: next },
    });
    if (upErr) throw new Error(upErr.message);
    return { favorited, favorites: next };
  });
}

const ES_ID = /^[0-9a-f-]{36}$/i;

/**
 * Las filas de esas fichas, por id. Falta la que ya no existe; si no se pudieron leer se
 * lanza, porque callarlo le diría a la persona que sus guardados desaparecieron.
 */
async function filasPorId(refs: ReadonlyArray<{ kind: string; id: string }>): Promise<Map<string, any>> {
  const leer = async (tabla: 'inmuebles' | 'remates', ids: string[]): Promise<any[]> => {
    if (!ids.length) return [];
    const { data, error } = await supabase.from(tabla).select('*').in('id', ids);
    if (error) throw new Error(`fichas de ${tabla}: ${error.message}`);
    return data;
  };
  // Un identificador que no lo es haría fallar la consulta de todos los demás.
  const validas = refs.filter(({ id }) => ES_ID.test(id));
  const filas = await Promise.all([
    leer('inmuebles', validas.filter((r) => r.kind !== 'remate').map((r) => r.id)),
    leer('remates', validas.filter((r) => r.kind === 'remate').map((r) => r.id)),
  ]);
  return new Map(filas.flat().map((fila) => [fila.id, fila]));
}

/** Trae las filas completas de las propiedades guardadas, en orden de guardado. */
export async function favoriteProperties(userId: string): Promise<any[]> {
  const favs = await leerFavoritos(userId);
  const byId = await filasPorId(favs);
  // Conserva el orden de guardado (más reciente primero) y adjunta el kind guardado.
  return favs
    .map((f) => { const r = byId.get(f.id); return r ? { ...r, _kind: f.kind, _fav_at: f.at } : null; })
    .filter(Boolean);
}

/**
 * Fichas concretas por identificador, para reabrir lo que el usuario ya había
 * mirado.
 *
 * Nace para las simulaciones guardadas (B1): la lista dice «Apartamento en
 * Bogotá, simulado el 4 de agosto» y hay que poder volver a esa ficha. Guardar
 * los datos de la simulación no basta si no hay forma de regresar al inmueble
 * que los motivó.
 *
 * Se parece a `favoriteProperties` pero recibe las referencias en vez de leerlas
 * de los favoritos: una simulación no implica haber guardado el inmueble, y son
 * dos listas independientes.
 *
 * El tope es deliberado: quien llama pasa lo que quiera, y sin él una petición
 * con mil identificadores se convertiría en una consulta que nadie pidió.
 */
export async function propiedadesPorReferencia(
  refs: Array<{ kind: string; id: string }>,
): Promise<any[]> {
  const limpias = refs
    .filter((r) => r && typeof r.id === 'string' && ES_ID.test(r.id))
    .slice(0, 50);
  const byId = await filasPorId(limpias);
  // En el orden en que se pidieron: la lista de simulaciones ya viene ordenada
  // por fecha y el servidor no debe reordenarla por su cuenta.
  return limpias
    .map((r) => { const fila = byId.get(r.id); return fila ? { ...fila, _kind: r.kind } : null; })
    .filter(Boolean);
}
