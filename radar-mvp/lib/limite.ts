/** Corre la tarea cuando haya sitio y devuelve lo que ella devuelva. */
export type Limite = <T>(tarea: () => Promise<T>) => Promise<T>;

/**
 * Deja pasar como mucho `maximo` tareas a la vez, en el orden en que llegan.
 *
 * Un hueco se ocupa en cuanto queda libre. Por grupos cerrados, nueve páginas ya
 * descargadas esperaban a la décima.
 */
export function crearLimite(maximo: number): Limite {
  const cola: Array<() => void> = [];
  let enMarcha = 0;

  return async (tarea) => {
    if (enMarcha >= maximo) await new Promise<void>((entrar) => { cola.push(entrar); });
    else enMarcha += 1;
    try {
      return await tarea();
    } finally {
      // El sitio pasa directo al siguiente: si se soltara, otra tarea podría colarse.
      const siguiente = cola.shift();
      if (siguiente) siguiente();
      else enMarcha -= 1;
    }
  };
}

/**
 * Los bancos se cargan a la vez y comparten la cuenta de Firecrawl, que deja en cola lo que pasa
 * del límite del plan (dos páginas en el gratuito) y cuenta esa espera contra el plazo de cada
 * página. Por turnos no se pierde tiempo: quien más tarda es Aval, que no lo usa.
 */
export const turnoDeFirecrawl: Limite = crearLimite(1);
