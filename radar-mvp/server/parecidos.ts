/**
 * Los inmuebles contra los que se midió una ficha, reducidos a lo que dibuja la regla.
 *
 * De cada parecido viajan el área y el precio y nada más: sin enlace, dirección ni fuente. La
 * tabla con el detalle es otra cosa y sigue detrás de su interruptor (`comparables-detalle.ts`).
 */
import type { ComparableUsado, Verdict } from '../engine/comparables.js';
import { motivoImplausible } from '../engine/plausibilidad.js';

/** Con más puntos que estos la regla deja de leerse. */
export const MAX_PUNTOS = 60;

/** Área y precio de un parecido. */
export type Punto = [area: number, precio: number];

export interface Parecidos {
  /** Con cuántos se comparó. Las frases usan este número, no el de puntos dibujados. */
  total: number;
  /** Ninguno pide menos por metro cuadrado que esta ficha. */
  ninguno_pide_menos: boolean;
  /** Una muestra repartida del más barato al más caro. */
  puntos: Punto[];
}

/** Toma `cuantos` de la lista, repartidos y con los dos extremos dentro. */
function repartidos<T>(lista: T[], cuantos: number): T[] {
  if (lista.length <= cuantos) return lista;
  return Array.from({ length: cuantos }, (_, i) => lista[Math.round((i * (lista.length - 1)) / (cuantos - 1))]!);
}

export function resumirParecidos(usados: ComparableUsado[] | undefined, propioPpm2: number | null): Parecidos | null {
  if (!usados?.length || !propioPpm2) return null;
  const ordenados = [...usados].sort((a, b) => a.ppm2 - b.ppm2);
  return {
    total: ordenados.length,
    ninguno_pide_menos: ordenados[0]!.ppm2 >= propioPpm2,
    puntos: repartidos(ordenados, MAX_PUNTOS).map((c) => [c.area_m2, c.price]),
  };
}

/** Separa el veredicto que se entrega de la lista que lo sostiene, que trae enlaces. */
export function separarParecidos(veredicto: Verdict): { verdict: Verdict; parecidos: Parecidos | null } {
  const { comparables, ...verdict } = veredicto;
  return { verdict, parecidos: resumirParecidos(comparables, veredicto.candidate_ppm2) };
}

/** Por qué una ficha no tiene comparación. */
export type SinComparar = 'parte' | 'area' | 'datos' | 'parecidos';

/** `null` si la tiene, o si es un remate, que se mide contra su avalúo. */
export function porQueNoSeCompara(fila: Record<string, any>): SinComparar | null {
  if (fila.crece_tier || 'minimum_bid' in fila) return null;
  if (fila.features?.solo_una_parte) return 'parte';
  if (!(Number(fila.area_m2) > 0)) return 'area';
  if (motivoImplausible({ type: fila.type, area_m2: Number(fila.area_m2), price: Number(fila.price) })) return 'datos';
  return 'parecidos';
}
