import type { ScrapingRunResult, ScrapingRunStatus } from './types.js';

type Balance = Pick<ScrapingRunResult, 'records_found' | 'records_inserted' | 'errors'>;

/**
 * Cómo queda registrada una carga.
 *
 * Una que no guardó ni una ficha es un fallo, haya apuntado errores o no. Antes
 * bastaba con que no hubiera errores para darla por buena, y así los remates
 * estuvieron seis semanas en cero con el tablero en verde.
 */
export function estadoDeCarga({ records_inserted, errors }: Pick<Balance, 'records_inserted' | 'errors'>): ScrapingRunStatus {
  if (records_inserted === 0) return 'error';
  return errors.length === 0 ? 'success' : 'partial';
}

/** Parte de lo encontrado que tiene que haberse guardado para fiarse de lo que falta. */
const COBERTURA_MINIMA = 0.9;

/**
 * ¿Se puede concluir que lo que no apareció ha desaparecido del portal?
 *
 * Solo si se guardó casi todo lo que el portal enseñaba. Si no, lo que falta son
 * fichas que no supimos leer o guardar, y darlas de baja vaciaría el catálogo por
 * un fallo nuestro.
 */
export function sePuedenDarBajas({ records_found, records_inserted }: Pick<Balance, 'records_found' | 'records_inserted'>): boolean {
  return records_inserted > 0 && records_inserted >= records_found * COBERTURA_MINIMA;
}
