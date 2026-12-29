/**
 * La foto que va dentro del reporte, ya empotrada: el archivo se abre sin conexión.
 *
 * Es la misma que abre la ficha. Si no se puede traer, el reporte sale sin foto: nadie se queda sin su
 * documento porque el portal tarde en contestar.
 */
import sharp from 'sharp';
import { fetchConLimite } from '../lib/fetch-con-limite.js';
import { createLogger } from '../lib/logger.js';
import { fotoRecortada } from './fotos-de-banco.js';
import { enLinea } from './papel.js';

/** De dónde publican sus fotos los portales y los bancos. La dirección la escribe un programa de fuera: solo se baja de aquí. */
const SERVIDORES = ['.infocasas.com.uy', '.fincaraiz.com.co', '.s3.amazonaws.com', '.s3.us-east-1.amazonaws.com', '.vtexassets.com'] as const;
const ESPERA_MS = 5_000;
const MAX_BYTES = 12_000_000;
const MAX_PIXELES = 40_000_000;
const ANCHO = 800;
const CALIDAD = 80;
/** Ni dibujos nuestros ni la hoja del banco, que lleva impresos la dirección y el teléfono. */
const NO_ES_FOTO = /\/inmuebles-pdf\/|placeholders\/ai\//;

type Fila = Record<string, any>;
interface Piezas {
  bajar(direccion: string): Promise<Buffer>;
  recortada(id: string): Promise<Buffer | null>;
  avisar(texto: string): void;
}

/** La primera foto que se puede enseñar, o `null`. */
export function primeraFoto(fila: Fila): string | null {
  const todas = [fila.image_url, ...(Array.isArray(fila.features?.images) ? fila.features.images : [])];
  return todas.find((foto): foto is string => {
    if (typeof foto !== 'string' || NO_ES_FOTO.test(foto) || !URL.canParse(foto)) return false;
    const { protocol, hostname } = new URL(foto);
    return protocol === 'https:' && SERVIDORES.some((servidor) => `.${hostname}`.endsWith(servidor));
  }) ?? null;
}

export function crearFotoDelReporte({ bajar, recortada, avisar }: Piezas): (fila: Fila) => Promise<string | null> {
  return async (fila) => {
    try {
      const direccion = primeraFoto(fila);
      const foto = fila._foto_banco ? await recortada(String(fila.id)) : direccion && await bajar(direccion);
      if (!foto) return null;
      const chica = await sharp(foto, { limitInputPixels: MAX_PIXELES }).rotate()
        .resize({ width: ANCHO, withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: CALIDAD }).toBuffer();
      return enLinea('image/jpeg', chica);
    } catch (error) {
      avisar(`reporte de ${fila.id}: sale sin foto: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
  };
}

const pedir = fetchConLimite(ESPERA_MS, 'El servidor de la foto');
async function bajar(direccion: string): Promise<Buffer> {
  const respuesta = await pedir(direccion, { redirect: 'error' });
  if (!respuesta.ok) throw new Error(`respondió ${respuesta.status}`);
  if (Number(respuesta.headers.get('content-length')) > MAX_BYTES) throw new Error('la foto pesa demasiado');
  return Buffer.from(await respuesta.arrayBuffer());
}

const log = createLogger('foto-del-reporte');
export const fotoDelReporte = crearFotoDelReporte({ bajar, recortada: fotoRecortada, avisar: (texto) => log.warn(texto) });
