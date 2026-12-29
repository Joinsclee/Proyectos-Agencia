/**
 * Guarda por grupos mientras la carga sigue descargando.
 *
 * Los grupos van de uno en uno, que la base es pequeña. El que tropieza se repite con
 * esperas; si no entra, deja pasar a los demás y tiene otra ronda al final. Lo que ni así
 * entra se cuenta como perdido, para que la carga no se dé por completa.
 */
import { setTimeout as esperar } from 'node:timers/promises';
import { createLogger } from './logger.js';

const log = createLogger('guardado');

/** `index: -1` es el grupo entero; cualquier otro, el aviso de esa posición. */
export interface ErrorDeGuardado { index: number; message: string }
export interface ResultadoDeGuardado { inserted: number; errors: ErrorDeGuardado[] }

export interface RitmoDeGuardado {
  /** Lo que se espera antes de cada repetición. */
  pausasMs: readonly number[];
  /** Grupos sin guardar a partir de los cuales la descarga espera. */
  pendientesMaximo: number;
  /** Grupos seguidos sin entrar tras los que se da la carga por imposible. */
  rondasPerdidasMaximo: number;
}

export interface ColaDeGuardado<T> {
  meter: (grupo: T[]) => void;
  /** Se cumple cuando queda sitio para otro grupo. Falla si la base no está dejando guardar nada. */
  sitio: () => Promise<void>;
  /** Espera a que se guarde todo y dice cómo fue. */
  terminar: () => Promise<{ guardados: number; errores: ErrorDeGuardado[]; perdidos: number }>;
}

/** Con el corte de 40 s de cada intento, una ronda aguanta casi cuatro minutos de base caída, y cinco, casi veinte. */
export const RITMO_DE_GUARDADO: RitmoDeGuardado = {
  pausasMs: [5_000, 15_000, 45_000], pendientesMaximo: 3, rondasPerdidasMaximo: 5,
};

const falloDelGrupo = ({ errors }: ResultadoDeGuardado): string | undefined => errors.find((e) => e.index === -1)?.message;

export function crearColaDeGuardado<T>(
  guardar: (grupo: T[]) => Promise<ResultadoDeGuardado>,
  { pausasMs, pendientesMaximo, rondasPerdidasMaximo }: RitmoDeGuardado = RITMO_DE_GUARDADO,
): ColaDeGuardado<T> {
  const errores: ErrorDeGuardado[] = [];
  const aparcados: T[][] = [];
  const esperanSitio: Array<() => void> = [];
  let guardados = 0;
  let pendientes = 0;
  let rondasPerdidas = 0;
  let sinRemedio: string | undefined;
  let ultimo: Promise<void> = Promise.resolve();

  /** Una ronda de intentos. Devuelve por qué no entró, o nada si entró. */
  const ronda = async (grupo: T[]): Promise<string | undefined> => {
    for (let intento = 0; ; intento += 1) {
      const resultado = await guardar(grupo).catch((e: Error): ResultadoDeGuardado => (
        { inserted: 0, errors: [{ index: -1, message: e.message }] }));
      const fallo = falloDelGrupo(resultado);
      if (!fallo) {
        guardados += resultado.inserted;
        errores.push(...resultado.errors);
        return undefined;
      }
      if (intento >= pausasMs.length) return fallo;
      log.warn(`grupo de ${grupo.length} avisos sin guardar (${fallo}); se repite en ${pausasMs[intento]! / 1_000} s`);
      await esperar(pausasMs[intento]);
    }
  };

  return {
    meter(grupo) {
      pendientes += 1;
      ultimo = ultimo.then(async () => {
        const fallo = sinRemedio ?? await ronda(grupo);
        rondasPerdidas = fallo ? rondasPerdidas + 1 : 0;
        if (fallo) aparcados.push(grupo);
        if (rondasPerdidas >= rondasPerdidasMaximo) sinRemedio = fallo;
        pendientes -= 1;
        esperanSitio.splice(0).forEach((seguir) => seguir());
      });
    },
    async sitio() {
      while (pendientes >= pendientesMaximo) await new Promise<void>((seguir) => { esperanSitio.push(seguir); });
      if (sinRemedio) throw new Error(`la base no deja guardar: ${sinRemedio}`);
    },
    async terminar() {
      await ultimo;
      let perdidos = 0;
      for (const grupo of aparcados.splice(0)) {
        const fallo = await ronda(grupo);
        if (!fallo) continue;
        perdidos += 1;
        const message = `grupo de ${grupo.length} avisos sin guardar: ${fallo}`;
        errores.push({ index: -1, message });
        log.error(message);
      }
      return { guardados, errores, perdidos };
    },
  };
}
