/**
 * Dos maneras de que nadie espere de más a una base que va lenta.
 *
 * Cortar la petición no para la consulta, que sigue en la base hasta acabar. Por eso
 * ninguna de las dos corta: una deja de esperar y la otra evita lanzarla dos veces.
 */

/** Lo que dé ese trabajo si termina a tiempo; si no, `undefined`, y él sigue por detrás. */
export async function comoMucho<T>(ms: number, trabajo: Promise<T>): Promise<T | undefined> {
  if (ms <= 0) return undefined;
  let reloj: NodeJS.Timeout | undefined;
  const plazo = new Promise<undefined>((seguir) => { reloj = setTimeout(seguir, ms, undefined); });
  try { return await Promise.race([trabajo, plazo]); } finally { clearTimeout(reloj); }
}

/** Quienes piden lo mismo mientras se lee comparten esa lectura. */
export function compartir<K, T>(enMarcha: Map<K, Promise<T>>, clave: K, leer: () => Promise<T>): Promise<T> {
  const lectura = enMarcha.get(clave) ?? leer().finally(() => { enMarcha.delete(clave); });
  enMarcha.set(clave, lectura);
  return lectura;
}
