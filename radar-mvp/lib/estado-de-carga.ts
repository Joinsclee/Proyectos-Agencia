import type { ScrapingRunResult, ScrapingRunStatus } from './types.js';

type Balance = Pick<ScrapingRunResult, 'records_found' | 'records_inserted' | 'errors' | 'incompleta'>;

/**
 * Cómo queda registrada una carga.
 *
 * Una que no guardó ni una ficha es un fallo, haya apuntado errores o no. Antes
 * bastaba con que no hubiera errores para darla por buena, y así los remates
 * estuvieron seis semanas en cero con el tablero en verde.
 */
export function estadoDeCarga({ records_inserted, errors, incompleta }: Omit<Balance, 'records_found'>): ScrapingRunStatus {
  if (records_inserted === 0) return 'error';
  return errors.length === 0 && !incompleta ? 'success' : 'partial';
}

/** Parte del total que hay que tener para fiarse de lo que falta. */
const COBERTURA_MINIMA = 0.9;

export function casiTodo(parte: number, total: number): boolean {
  return parte > 0 && parte >= total * COBERTURA_MINIMA;
}

/**
 * ¿Se puede concluir que lo que no apareció ha desaparecido del portal?
 *
 * Solo si se leyeron todas sus partes y se guardó casi todo lo que enseñaban. Si no,
 * lo que falta son fichas que no supimos leer o guardar, y darlas de baja vaciaría el
 * catálogo por un fallo nuestro.
 */
export function sePuedenDarBajas({ records_found, records_inserted, incompleta }: Omit<Balance, 'errors'>): boolean {
  return !incompleta && casiTodo(records_inserted, records_found);
}
