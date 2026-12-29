/**
 * Dónde se pone una ficha en el mapa, y con cuánta precisión se dice.
 *
 * Los portales publican un punto. Los bancos y los juzgados no: ahí se enseña el sector, si hay avisos de portal
 * que lo sitúen, o el municipio. A quien no tiene la ficha abierta nunca se le da el punto, solo el kilómetro en
 * el que cae: el barrio ya lo lee en el título.
 */
import { MUNICIPIOS, TAMBIEN_LLAMADOS } from './municipios.js';
import { claveDeCiudad } from './nombres.js';

export interface Coordenadas { lat: number; lng: number }
export type NivelDelMapa = 'punto' | 'sector' | 'municipio';
export interface UbicacionDeFicha extends Coordenadas { nivel: NivelDelMapa }

/** Todos los puntos de cada nombre. El primero es el del municipio más conocido. */
export const MUNICIPIOS_POR_NOMBRE: ReadonlyMap<string, readonly Coordenadas[]> = new Map(
  MUNICIPIOS.split(';').map((entrada) => entrada.trim()).filter(Boolean).map((entrada) => {
    const partes = entrada.split(' ');
    const puntos = partes.filter((parte) => /^-?[\d.]+,-?[\d.]+$/.test(parte)).map((parte) => {
      const [lat, lng] = parte.split(',').map(Number);
      return { lat: lat!, lng: lng! };
    });
    return [claveDeCiudad(partes.slice(0, -puntos.length).join(' ')), puntos] as const;
  }),
);
const OFICIAL = new Map(Object.entries(TAMBIEN_LLAMADOS).map(([dicho, oficial]) => [claveDeCiudad(dicho), claveDeCiudad(oficial)]));

/** Dónde queda una ciudad escrita como la escriben los avisos. Nada si no es un municipio: hay veredas y barrios. */
export function enMunicipio(ciudad: string | null | undefined): Coordenadas | null {
  const clave = claveDeCiudad(ciudad);
  return (MUNICIPIOS_POR_NOMBRE.get(clave) ?? MUNICIPIOS_POR_NOMBRE.get(OFICIAL.get(clave) ?? ''))?.[0] ?? null;
}

const COLOMBIA = { sur: -4.3, norte: 13.6, oeste: -82, este: -66.8 };

/** Las coordenadas del aviso, si caen en Colombia. Un `0,0` o una longitud sin su signo no son un sitio. */
export function puntoPropio(de: { lat?: unknown; lng?: unknown } | null | undefined): Coordenadas | null {
  if (de?.lat == null || de.lng == null) return null;
  const [lat, lng] = [Number(de.lat), Number(de.lng)];
  const dentro = lat >= COLOMBIA.sur && lat <= COLOMBIA.norte && lng >= COLOMBIA.oeste && lng <= COLOMBIA.este;
  return dentro ? { lat, lng } : null;
}

/** El centro del cuadro de un kilómetro donde cae un punto. */
export function aLaRedonda({ lat, lng }: Coordenadas): Coordenadas {
  const centro = (grados: number) => Math.round((Math.floor(grados * 100) + 0.5) * 10) / 1000;
  return { lat: centro(lat), lng: centro(lng) };
}

export function ubicacionDeFicha(fila: { city?: string | null; features?: any }, abierta: boolean): UbicacionDeFicha | null {
  const punto = puntoPropio(fila.features);
  if (punto) return abierta ? { ...punto, nivel: 'punto' } : { ...aLaRedonda(punto), nivel: 'sector' };
  const municipio = enMunicipio(fila.city);
  return municipio && { ...municipio, nivel: 'municipio' };
}

const PALABRAS_QUE_SOBRAN = /\b(barrio|sector|urbanizacion|urb|conjunto|residencial|vereda)\b/g;
const claveDeSector = (zona: string | null | undefined): string => claveDeCiudad(
  (zona ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(PALABRAS_QUE_SOBRAN, ' '),
);
/** Con un solo aviso, el punto del sector sería el de ese aviso. */
const AVISOS_PARA_SITUAR = 3;
const delMedio = (numeros: number[]): number => [...numeros].sort((a, b) => a - b)[Math.floor(numeros.length / 2)]!;

/** Dónde queda un sector, según los avisos de portal que dicen estar en él. */
export function enSector(zona: string | null | undefined, avisos: ReadonlyArray<{ zone?: string | null; lat: number | null; lng: number | null }>): UbicacionDeFicha | null {
  const clave = claveDeSector(zona);
  if (!clave) return null;
  const puntos = avisos.filter((aviso) => claveDeSector(aviso.zone) === clave).map(puntoPropio).filter((punto) => punto !== null);
  if (puntos.length < AVISOS_PARA_SITUAR) return null;
  return { ...aLaRedonda({ lat: delMedio(puntos.map((p) => p.lat)), lng: delMedio(puntos.map((p) => p.lng)) }), nivel: 'sector' };
}
