/** Una fila de `radar_cron_jobs`: el calendario de los trabajos automáticos. */
export interface Job {
  nombre: string;
  cadencia_dias: number;
  habilitado: boolean;
  /** Fin de la última corrida que trajo algo. */
  ultima_corrida: string | null;
  /** Lo que tardó esa misma corrida. */
  duracion_seg: number | null;
  ultimo_estado: string | null;
  corriendo_desde: string | null;
  /** Fin del último intento, trajera algo o no. */
  actualizado_en: string | null;
}

/**
 * Cuándo empezó la última corrida que trajo algo.
 *
 * Del motor interesa el principio y no el final: lo que entró mientras valoraba puede
 * que no lo viera.
 */
export function inicioDeLaUltimaCorrida(job: Pick<Job, 'ultima_corrida' | 'duracion_seg'>): Date | null {
  const fin = Date.parse(job.ultima_corrida ?? '');
  return Number.isFinite(fin) ? new Date(fin - (job.duracion_seg ?? 0) * 1000) : null;
}
