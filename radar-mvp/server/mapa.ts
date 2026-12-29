/**
 * El mapa de Colombia de «Crea tu cuenta»: un punto por municipio, y encendidos los que tienen avisos.
 *
 * Con las dos cifras que lo acompañan, redondeadas hacia abajo: quien entra puede contar de menos y llevarse
 * una sorpresa buena, nunca al revés.
 */
import { ALTO, ANCHO, MUNICIPIOS, TAMBIEN_LLAMADOS } from './municipios.js';
import { claveDeCiudad } from './nombres.js';

type Punto = readonly [x: number, y: number];

const PUNTOS: ReadonlyMap<string, readonly Punto[]> = new Map(MUNICIPIOS.split(';').map((entrada) => entrada.trim()).filter(Boolean)
  .map((entrada) => {
    const partes = entrada.split(' ');
    const puntos = partes.filter((parte) => /^\d+,\d+$/.test(parte)).map((parte) => parte.split(',').map(Number) as unknown as Punto);
    return [claveDeCiudad(partes.slice(0, -puntos.length).join(' ')), puntos] as const;
  }));

const OFICIAL = new Map(Object.entries(TAMBIEN_LLAMADOS).map(([dicho, oficial]) => [claveDeCiudad(dicho), claveDeCiudad(oficial)]));

/** Dónde queda una ciudad escrita como la escriben los avisos. Nada si no es un municipio: hay veredas y barrios. */
function puntoDe(ciudad: string): Punto | undefined {
  const clave = claveDeCiudad(ciudad);
  return (PUNTOS.get(clave) ?? PUNTOS.get(OFICIAL.get(clave) ?? ''))?.[0];
}

/** Una línea sin largo por punto: con las puntas redondas se dibuja un círculo, y todo el mapa es un solo trazo. */
const trazo = (puntos: Iterable<string>): string => [...puntos].map((punto) => `M${punto.replace(',', ' ')}h0`).join('');

const CON_NOMBRE = ['Bogotá', 'Medellín', 'Cali', 'Barranquilla', 'Bucaramanga'];

/** 137.482 → 137.000, 4.180 → 4.100, 141 → 140. Por debajo de veinte se cuenta entero. */
export function haciaAbajo(n: number): number {
  const paso = n >= 10_000 ? 1_000 : n >= 1_000 ? 100 : n >= 20 ? 10 : 1;
  return Math.floor(n / paso) * paso;
}

export interface MapaDeAvisos {
  ancho: number; alto: number;
  /** Los municipios sin avisos y los que los tienen, cada grupo en un trazo. */
  apagados: string; encendidos: string;
  nombres: Array<{ nombre: string; x: number; y: number }>;
  municipios: number;
  /** Nada mientras no se hayan contado. */
  avisos: number | null;
}

export function mapaDeAvisos(ciudades: readonly string[], avisos: number | null): MapaDeAvisos {
  const encendidos = new Set(ciudades.map(puntoDe).filter((punto) => punto !== undefined).map(String));
  const apagados = new Set([...PUNTOS.values()].flat().map(String).filter((punto) => !encendidos.has(punto)));
  return {
    ancho: ANCHO, alto: ALTO, apagados: trazo(apagados), encendidos: trazo(encendidos),
    nombres: CON_NOMBRE.map((nombre) => { const [x, y] = puntoDe(nombre)!; return { nombre, x, y }; }),
    municipios: haciaAbajo(encendidos.size),
    avisos: avisos === null ? null : haciaAbajo(avisos),
  };
}
