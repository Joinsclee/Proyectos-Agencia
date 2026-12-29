/**
 * La foto que viene dentro de la hoja de un banco.
 *
 * BBVA y Aval no mandan fotos: mandan una hoja por inmueble con la dirección, el teléfono y el precio
 * impresos, y la foto en medio. Aquí se busca esa foto y se recorta. No está siempre en el mismo sitio,
 * así que se mide en cada hoja, y **si hay duda no se publica**: una tarjeta sin foto no engaña a nadie,
 * y una con la dirección del vendedor sí hace daño.
 */
import sharp from 'sharp';

export type BancoConHoja = 'bbva' | 'aval';
export const BANCOS_CON_HOJA: readonly BancoConHoja[] = ['bbva', 'aval'];

export interface Pixeles { data: Uint8Array; width: number; height: number; channels: number }
/** En píxeles de la hoja. */
export interface Caja { left: number; top: number; width: number; height: number }
/** En proporción de la hoja. */
interface Zona { x0: number; x1: number; y0: number; y1: number }

/** Desde aquí un píxel es papel. Las hojas son JPEG: el blanco nunca es 255 exacto. */
const PAPEL = 243;
/** Entre renglones de texto más de esto es papel; en una foto, menos. */
const MAX_PAPEL_EN_LA_FOTO = 0.55;
/** Una zona con menos contraste que esto es un recuadro de color, no una foto. */
const MIN_CONTRASTE = 14;
/** Lo que se quita de cada lado: el borde de la foto lleva sombra, marco o papel. */
const MARGEN_PX = 5;

const MAX_PIXELES = 12_000_000;
const ANCHO_MAXIMO = 760;
const CALIDAD_WEBP = 78;

const luz = ({ data, width, channels }: Pixeles, x: number, y: number): number => {
  const i = (y * width + x) * channels;
  return (data[i] * 299 + data[i + 1] * 587 + data[i + 2] * 114) / 1000;
};
const esPapel = ({ data, width, channels }: Pixeles, x: number, y: number): boolean => {
  const i = (y * width + x) * channels;
  return Math.min(data[i], data[i + 1], data[i + 2]) >= PAPEL;
};

const enPixeles = (p: Pixeles, z: Zona): Caja => {
  const left = Math.round(z.x0 * p.width);
  const top = Math.round(z.y0 * p.height);
  return { left, top, width: Math.round(z.x1 * p.width) - left, height: Math.round(z.y1 * p.height) - top };
};

/** Qué parte de cada fila (o columna) de la caja es papel. */
function papelPorLinea(p: Pixeles, c: Caja, eje: 'filas' | 'columnas'): number[] {
  const [lineas, largo] = eje === 'filas' ? [c.height, c.width] : [c.width, c.height];
  return Array.from({ length: lineas }, (_, i) => {
    let papel = 0;
    for (let j = 0; j < largo; j += 2) {
      if (eje === 'filas' ? esPapel(p, c.left + j, c.top + i) : esPapel(p, c.left + i, c.top + j)) papel += 1;
    }
    return papel / Math.ceil(largo / 2);
  });
}

/** El tramo seguido más largo de líneas que son foto: [desde, cuántas]. */
function tramoDeFoto(papel: number[]): [number, number] {
  let mejor: [number, number] = [0, 0];
  let desde = 0;
  papel.forEach((parte, i) => {
    if (parte > MAX_PAPEL_EN_LA_FOTO) { desde = i + 1; return; }
    if (i + 1 - desde > mejor[1]) mejor = [desde, i + 1 - desde];
  });
  return mejor;
}

/** Lo que hay de foto dentro de una zona, medido por filas, por columnas y otra vez por filas. */
function ajustar(p: Pixeles, zona: Zona): Caja {
  let caja = enPixeles(p, zona);
  for (const eje of ['filas', 'columnas', 'filas'] as const) {
    const [desde, cuantas] = tramoDeFoto(papelPorLinea(p, caja, eje));
    caja = eje === 'filas'
      ? { ...caja, top: caja.top + desde, height: cuantas }
      : { ...caja, left: caja.left + desde, width: cuantas };
  }
  return caja;
}

const sinBorde = (c: Caja): Caja => ({
  left: c.left + MARGEN_PX, top: c.top + MARGEN_PX, width: c.width - 2 * MARGEN_PX, height: c.height - 2 * MARGEN_PX,
});

/** Cuánto varía la luz dentro de la caja. */
function contraste(p: Pixeles, c: Caja): number {
  let n = 0; let suma = 0; let cuadrados = 0;
  for (let y = c.top; y < c.top + c.height; y += 3) {
    for (let x = c.left; x < c.left + c.width; x += 3) {
      const v = luz(p, x, y); n += 1; suma += v; cuadrados += v * v;
    }
  }
  return n ? Math.sqrt(Math.max(0, cuadrados / n - (suma / n) ** 2)) : 0;
}

/** ¿Es una foto y no un hueco? `minimo`: ancho y alto que tiene que llenar, en proporción de la hoja. */
const vale = (p: Pixeles, c: Caja, minimo: [number, number]): boolean => (
  c.width >= minimo[0] * p.width && c.height >= minimo[1] * p.height && contraste(p, c) >= MIN_CONTRASTE);

/* ── BBVA: una foto grande a la izquierda y dos pequeñas a la derecha, entre dos bloques de texto. ── */

const BBVA_GRANDE: Zona = { x0: 0.045, x1: 0.645, y0: 0.2, y1: 0.6 };
const BBVA_PEQUENAS: Zona[] = [
  { x0: 0.64, x1: 0.975, y0: 0.24, y1: 0.395 },
  { x0: 0.64, x1: 0.975, y0: 0.395, y1: 0.56 },
];
function fotoDeBbva(p: Pixeles): Caja | null {
  const grande = ajustar(p, BBVA_GRANDE);
  if (vale(p, grande, [0.35, 0.15])) return sinBorde(grande);
  const pequena = BBVA_PEQUENAS.map((zona) => ajustar(p, zona)).find((c) => vale(p, c, [0.2, 0.09]));
  return pequena ? sinBorde(pequena) : null;
}

/* ── Aval: la foto va de lado a lado arriba, con etiquetas encima, y a veces son dos pegadas. ── */

/** Lo que nunca tapa una etiqueta: ni «Inicio», ni el logo del banco, ni el precio. */
const AVAL_LIBRE: Zona = { x0: 0.045, x1: 0.77, y0: 0.047, y1: 0.2085 };
/** Bajo el logo la foto está libre hasta el borde, y a la derecha del precio llega más abajo. */
const AVAL_DERECHA: Zona = { x0: 0.45, x1: 0.96, y0: 0.08, y1: 0.228 };
/** Dónde se busca la junta entre dos fotos, cuánto salta el color en ella y en cuántas filas. */
const JUNTA = { x0: 0.2, x1: 0.8 };
const SALTO_DE_JUNTA = 18;
const FILAS_DE_JUNTA = 0.68;

/** El mayor salto de color entre dos píxeles de la misma fila. */
function salto({ data, width, channels }: Pixeles, y: number, x1: number, x2: number): number {
  const [a, b] = [(y * width + x1) * channels, (y * width + x2) * channels];
  return Math.max(Math.abs(data[a] - data[b]), Math.abs(data[a + 1] - data[b + 1]), Math.abs(data[a + 2] - data[b + 2]));
}

/** La columna donde se pegan dos fotos: el color salta de arriba abajo, en casi todas las filas. */
function junta(p: Pixeles): number | null {
  const { top, height } = enPixeles(p, AVAL_LIBRE);
  let mejor = { x: 0, parte: 0 };
  for (let x = Math.round(JUNTA.x0 * p.width); x < JUNTA.x1 * p.width; x += 1) {
    let salta = 0; let filas = 0;
    for (let y = top; y < top + height; y += 2) {
      filas += 1;
      if (salto(p, y, x - 2, x + 2) >= SALTO_DE_JUNTA) salta += 1;
    }
    if (salta / filas > mejor.parte) mejor = { x, parte: salta / filas };
  }
  return mejor.parte >= FILAS_DE_JUNTA ? mejor.x : null;
}

function fotoDeAval(p: Pixeles): Caja | null {
  const x = junta(p);
  const proporcion = x == null ? null : x / p.width;
  // Con dos fotos se enseña una sola: la que tenga más ancho libre.
  const zona = proporcion == null ? { ...AVAL_LIBRE, y0: 0.04, x0: 0.19 }
    : proporcion >= 0.5 ? { ...AVAL_LIBRE, x1: Math.min(proporcion, AVAL_LIBRE.x1) }
      : { ...AVAL_DERECHA, x0: Math.max(proporcion, AVAL_DERECHA.x0) };
  const caja = ajustar(p, zona);
  return vale(p, caja, [0.25, 0.1]) ? sinBorde(caja) : null;
}

/** Dónde está la foto en la hoja, o `null` si no la hay o no se ve claro. */
export function buscarFoto(p: Pixeles, banco: BancoConHoja): Caja | null {
  return banco === 'bbva' ? fotoDeBbva(p) : fotoDeAval(p);
}

/** De la hoja entera, solo la foto y en WebP. `null`: esta hoja no trae foto. */
export async function recortarFoto(hoja: Buffer, banco: BancoConHoja): Promise<Buffer | null> {
  const abrir = () => sharp(hoja, { limitInputPixels: MAX_PIXELES });
  const { data, info } = await abrir().removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
  const caja = buscarFoto({ data, width: info.width, height: info.height, channels: info.channels }, banco);
  if (!caja) return null;
  return abrir().extract(caja).resize({ width: ANCHO_MAXIMO, withoutEnlargement: true }).webp({ quality: CALIDAD_WEBP }).toBuffer();
}
