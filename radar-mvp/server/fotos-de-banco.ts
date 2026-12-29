/**
 * `/img/banco/<id>`: la foto de un inmueble de banco, sacada de su hoja.
 *
 * La hoja lleva impresos la dirección y el teléfono, así que nunca sale de aquí: se baja, se recorta la
 * foto y se guarda solo eso. Cada hoja se baja una vez por arranque, porque la cuota de la base es justa.
 */
import type { ServerResponse } from 'node:http';
import { env } from '../lib/env.js';
import { fetchConLimite } from '../lib/fetch-con-limite.js';
import { createLogger } from '../lib/logger.js';
import { MODO_DEMO, supabase } from '../lib/supabase.js';
import { allowCrossOriginImageEmbedding } from './http-security.js';
import { BANCOS_CON_HOJA, recortarFoto, type BancoConHoja } from './foto-banco.js';

export interface Origen { hoja: string; banco: BancoConHoja }
export type FotoDeBanco = { estado: 'foto'; foto: Buffer } | { estado: 'sin-foto' | 'no-existe' | 'fallo' };

interface Piezas {
  /** La hoja de un inmueble de banco publicado, o `null` si no lo hay. */
  buscar(id: string): Promise<Origen | null>;
  descargar(hoja: string): Promise<Buffer>;
  recortar(hoja: Buffer, banco: BancoConHoja): Promise<Buffer | null>;
  avisar(texto: string): void;
  ahora?(): number;
}

const ES_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** Cada cuánto se vuelve a mirar si el inmueble sigue publicado. */
const VIGENCIA_MS = 10 * 60_000;
/** Lo que se espera antes de volver a bajar una hoja que falló. */
const PAUSA_TRAS_FALLO_MS = 10 * 60_000;
/** Abrir una hoja ocupa unos 5 MB: con toda una página a la vez serían más de cien. */
const A_LA_VEZ = 3;

/** Deja pasar unas pocas tareas; las demás esperan su turno. */
function conTurno(maximo: number) {
  let dentro = 0;
  const cola: Array<() => void> = [];
  return async <T>(tarea: () => Promise<T>): Promise<T> => {
    if (dentro >= maximo) await new Promise<void>((entrar) => { cola.push(entrar); });
    else dentro += 1;
    try {
      return await tarea();
    } finally {
      const siguiente = cola.shift();
      if (siguiente) siguiente(); else dentro -= 1;
    }
  };
}

export function crearFotosDeBanco({ buscar, descargar, recortar, avisar, ahora = Date.now }: Piezas): (id: string) => Promise<FotoDeBanco> {
  const origenes = new Map<string, { hasta: number; origen: Promise<Origen | null> }>();
  const fotos = new Map<string, { hasta: number; foto: Promise<FotoDeBanco> }>();
  const turno = conTurno(A_LA_VEZ);

  const origenDe = (id: string): Promise<Origen | null> => {
    const guardado = origenes.get(id);
    if (guardado && guardado.hasta > ahora()) return guardado.origen;
    const origen = buscar(id);
    origenes.set(id, { hasta: ahora() + VIGENCIA_MS, origen });
    // Lo que no existe no se guarda: con identificadores inventados se llenaría la memoria.
    origen.then((encontrado) => { if (!encontrado) origenes.delete(id); }, () => { origenes.delete(id); });
    return origen;
  };

  const sacar = async ({ hoja, banco }: Origen): Promise<FotoDeBanco> => {
    try {
      const foto = await turno(async () => recortar(await descargar(hoja), banco));
      return foto ? { estado: 'foto', foto } : { estado: 'sin-foto' };
    } catch (error) {
      avisar(`no se pudo sacar la foto de ${hoja}: ${error instanceof Error ? error.message : String(error)}`);
      fotos.set(hoja, { hasta: ahora() + PAUSA_TRAS_FALLO_MS, foto: Promise.resolve({ estado: 'fallo' }) });
      return { estado: 'fallo' };
    }
  };

  return async (id) => {
    if (!ES_ID.test(id)) return { estado: 'no-existe' };
    const origen = await origenDe(id);
    if (!origen) return { estado: 'no-existe' };
    const guardada = fotos.get(origen.hoja);
    if (guardada && guardada.hasta > ahora()) return guardada.foto;
    const foto = sacar(origen);
    fotos.set(origen.hoja, { hasta: Infinity, foto });
    return foto;
  };
}

/** Solo hojas de nuestro propio almacén: la dirección sale de una fila que escribe un programa de fuera. */
export function hojaPermitida(direccion: unknown, almacen: string): Origen | null {
  if (typeof direccion !== 'string' || !URL.canParse(direccion)) return null;
  const { href } = new URL(direccion);
  const banco = BANCOS_CON_HOJA.find((b) => href.startsWith(`${almacen}/${b}/`));
  return banco ? { hoja: href, banco } : null;
}

const ALMACEN = `${env.SUPABASE_URL.replace(/\/+$/, '')}/storage/v1/object/public/inmuebles-pdf`;
/** Las hojas pesan unos 150 KB. Algo mucho mayor no es una hoja. */
const MAX_BYTES = 8_000_000;
const pedirHoja = fetchConLimite(20_000, 'El almacén de hojas');

async function buscarEnLaBase(id: string): Promise<Origen | null> {
  const { data, error } = await supabase.from('inmuebles').select('image_url')
    .eq('id', id).eq('is_active', true).in('source', [...BANCOS_CON_HOJA]).maybeSingle();
  if (error) throw new Error(`foto de banco: ${error.message}`);
  if (MODO_DEMO) {
    const { HOJAS } = await import('./demo/muestra.js');
    const deMuestra = hojaPermitida(data?.image_url, HOJAS);
    if (deMuestra) return deMuestra;
  }
  return hojaPermitida(data?.image_url, ALMACEN);
}

async function descargarHoja(hoja: string): Promise<Buffer> {
  if (MODO_DEMO) {
    const { HOJAS } = await import('./demo/muestra.js');
    if (hoja.startsWith(HOJAS)) return (await import('./demo/hojas-de-muestra.js')).hojaDeLaDemo(hoja);
  }
  const respuesta = await pedirHoja(hoja, { redirect: 'error' });
  if (!respuesta.ok) throw new Error(`el almacén respondió ${respuesta.status}`);
  if (Number(respuesta.headers.get('content-length')) > MAX_BYTES) throw new Error('la hoja pesa demasiado');
  return Buffer.from(await respuesta.arrayBuffer());
}

const log = createLogger('fotos-de-banco');
const fotoDe = crearFotosDeBanco({
  buscar: buscarEnLaBase, descargar: descargarHoja, recortar: recortarFoto, avisar: (texto) => log.warn(texto),
});

/**
 * Lo que se responde cuando la hoja no trae foto: un punto transparente. La página lo reconoce por su
 * tamaño y pone el recuadro sin foto. Con un 404, cada una dejaría un error en la consola.
 */
export const PIXEL_SIN_FOTO = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

/** La foto sola, para quien la necesita dentro de otra cosa. `null` si la hoja no trae o no se pudo sacar. */
export async function fotoRecortada(id: string): Promise<Buffer | null> {
  const r = await fotoDe(id);
  return r.estado === 'foto' ? r.foto : null;
}

export async function servirFotoDeBanco(res: ServerResponse, id: string): Promise<void> {
  const r = await fotoDe(id);
  if (r.estado === 'no-existe') {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }).end('No encontrado');
    return;
  }
  const [tipo, cuerpo, guardar] = r.estado === 'foto' ? ['image/webp', r.foto, 'public, max-age=86400'] as const
    : ['image/gif', PIXEL_SIN_FOTO, r.estado === 'sin-foto' ? 'public, max-age=3600' : 'no-store'] as const;
  // También va en los correos, que la piden desde otro sitio.
  allowCrossOriginImageEmbedding(res, tipo);
  res.writeHead(200, { 'Content-Type': tipo, 'Content-Length': cuerpo.length, 'Cache-Control': guardar }).end(cuerpo);
}
