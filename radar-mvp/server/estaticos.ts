/**
 * Los archivos de `public/`, comprimidos.
 *
 * El texto baja a la cuarta parte. Se comprime una vez por contenido y se guarda: son una treintena de archivos,
 * y el mapa pesa un mega.
 */
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';

const ES_TEXTO = /^(text\/|application\/json|image\/svg)/;
/** Por debajo cabe en un solo paquete y no se gana nada. */
const MINIMO = 1400;
/** De sobra para todos. Al pasarse se empieza de cero: una página con partes cambia con cada edición. */
const MAXIMO_GUARDADO = 100;
const guardados = new Map<string, Buffer>();

/** El cuerpo comprimido, o nada si va tal cual: una foto, algo muy corto o un cliente que no lo pide. */
export function comprimido(cuerpo: Buffer, tipo: string, acepta: string | string[] | undefined): Buffer | null {
  if (cuerpo.length < MINIMO || !ES_TEXTO.test(tipo) || !/\bgzip\b/i.test(String(acepta ?? ''))) return null;
  const clave = createHash('sha1').update(cuerpo).digest('base64');
  const listo = guardados.get(clave);
  if (listo) return listo;
  if (guardados.size >= MAXIMO_GUARDADO) guardados.clear();
  const nuevo = gzipSync(cuerpo);
  guardados.set(clave, nuevo);
  return nuevo;
}
