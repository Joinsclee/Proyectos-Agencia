/**
 * Hojas de banco inventadas, para la demo y las pruebas. Ninguna sale de un banco de verdad.
 *
 * Copian lo que importa de las reales: el tamaño, dónde cae la foto y qué hay impreso alrededor. El
 * texto son rayas, para que se dibujen igual en un servidor sin letras instaladas.
 */
import sharp from 'sharp';
import type { BancoConHoja } from '../foto-banco.js';

/** Qué trae la hoja: una foto, dos pegadas (solo Aval), solo las pequeñas (solo BBVA) o ninguna. */
export type ModeloDeHoja = 'una' | 'dos' | 'pequenas' | 'sin-foto' | 'recuadro-plano';

/** El color de lo que va impreso en la hoja. Ninguna foto de aquí lo usa: si sale en un recorte, se coló. */
export const TINTA = '#0a2f8f';
/** El color de la segunda foto, para saber cuál de las dos se recortó. */
const FONDOS = ['#7f9fb8', '#b88f6a'];

/** Una fachada. Va en su propio `<svg>` para que nada se salga del marco de la foto. */
function casa(x: number, y: number, w: number, h: number, cual = 0): string {
  const ventanas = Array.from({ length: 12 }, (_, i) => (
    `<rect x="${w * (0.3 + (i % 4) * 0.11)}" y="${h * (0.34 + Math.floor(i / 4) * 0.17)}" width="${w * 0.06}" height="${h * 0.09}" fill="#33404a"/>`)).join('');
  return `<svg x="${x}" y="${y}" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="${FONDOS[cual]}"/>
    <circle cx="${w * 0.12}" cy="${h * 0.7}" r="${h * 0.2}" fill="#46663a"/>
    <rect x="${w * 0.25}" y="${h * 0.25}" width="${w * 0.5}" height="${h * 0.6}" fill="#c9b79a"/>${ventanas}
    <rect y="${h * 0.85}" width="${w}" height="${h * 0.15}" fill="#5c5a55"/></svg>`;
}

/** Un renglón impreso: rayas del alto de una letra con huecos entre ellas. */
const renglon = (x: number, y: number, w: number, alto = 12): string => (
  Array.from({ length: Math.floor(w / 46) }, (_, i) => `<rect x="${x + i * 46}" y="${y}" width="34" height="${alto}" fill="${TINTA}"/>`).join(''));
const parrafo = (x: number, y: number, w: number, lineas: number): string => (
  Array.from({ length: lineas }, (_, i) => renglon(x, y + i * 34, w)).join(''));

function hojaDeBbva(modelo: ModeloDeHoja): string {
  const conFotos = modelo !== 'sin-foto';
  const grande = modelo === 'recuadro-plano' ? '<rect x="66" y="391" width="606" height="405" fill="#d5dbe2"/>'
    : modelo === 'pequenas' || !conFotos ? '' : casa(66, 391, 606, 405);
  const pequenas = conFotos && modelo !== 'recuadro-plano' ? casa(702, 399, 325, 198, 1) + casa(702, 606, 325, 198, 1) : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1075" height="1521"><rect width="1075" height="1521" fill="#fff"/>
    ${renglon(66, 80, 130, 40)}${parrafo(66, 262, 600, 3)}${grande}${pequenas}
    ${parrafo(66, conFotos ? 862 : 410, 900, 14)}</svg>`;
}

function hojaDeAval(modelo: ModeloDeHoja): string {
  const fotos = modelo === 'sin-foto' ? ''
    : modelo === 'recuadro-plano' ? '<rect x="24" y="26" width="606" height="268" fill="#d5dbe2"/>'
      : modelo === 'dos' ? casa(24, 26, 352, 268) + casa(376, 26, 254, 268, 1) : casa(24, 26, 606, 268);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="656" height="1150"><rect width="656" height="1150" fill="#fff"/>${fotos}
    <rect x="24" y="26" width="92" height="27" fill="${TINTA}"/><rect x="566" y="22" width="66" height="60" fill="#fff"/>${renglon(576, 40, 48, 22)}
    <rect x="25" y="246" width="132" height="30" fill="${TINTA}"/><rect x="25" y="272" width="258" height="68" fill="${TINTA}"/>
    <rect x="456" y="266" width="170" height="27" fill="${TINTA}"/>${parrafo(30, 372, 600, 20)}</svg>`;
}

export function hojaInventada(banco: BancoConHoja, modelo: ModeloDeHoja = 'una'): Promise<Buffer> {
  return sharp(Buffer.from(banco === 'bbva' ? hojaDeBbva(modelo) : hojaDeAval(modelo))).jpeg({ quality: 82 }).toBuffer();
}

const MODELOS: Record<BancoConHoja, ModeloDeHoja[]> = {
  bbva: ['una', 'una', 'sin-foto', 'pequenas'],
  aval: ['una', 'dos', 'una', 'una'],
};

/** La hoja de un inmueble de la demo. El mismo inmueble trae siempre la misma. */
export function hojaDeLaDemo(direccion: string): Promise<Buffer> {
  const banco: BancoConHoja = direccion.includes('/bbva/') ? 'bbva' : 'aval';
  const numero = Number(/(\d+)\.jpg$/.exec(direccion)?.[1] ?? 0);
  return hojaInventada(banco, MODELOS[banco][Math.floor(numero / 4) % MODELOS[banco].length]);
}
