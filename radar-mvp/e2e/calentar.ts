/**
 * Espera a que la web responda con normalidad antes de abrir el navegador.
 *
 * El servidor guarda 10 minutos cada cosa que la página pide al abrirse y al entrar en
 * Portales. La prueba diaria las encuentra todas caducadas, y recalcularlas a la vez
 * satura la base: el 26 de diciembre de 2026 el listado estuvo más de un minuto sin
 * responder a tiempo (la web se rinde a los 25 s) y la portada tardó 26 s. Sin esta
 * espera, el resultado depende del reloj y no de si la web funciona.
 *
 * Si no se normaliza dentro del límite, la prueba falla: eso ya no es arrancar en frío.
 *
 * NO arregla esa espera para un visitante real.
 */
const LO_QUE_PIDE_LA_PAGINA = [
  '/api/home',
  '/api/stats',
  '/api/facets?source=todas',
  '/api/facets?source=portal',
  '/api/portal?order=precio_asc&page=1&pageSize=24',
];
const RONDA_NORMAL_MS = 5_000;
const RONDAS_SEGUIDAS = 2;
const LIMITE_MS = 4 * 60_000;

/** Pide todo a la vez, como la página. Devuelve qué falló, o `null` si respondió todo. */
async function pedirTodo(baseUrl: string): Promise<string | null> {
  const fallos = await Promise.all(LO_QUE_PIDE_LA_PAGINA.map(async (ruta) => {
    try {
      const respuesta = await fetch(`${baseUrl}${ruta}`, { signal: AbortSignal.timeout(90_000) });
      await respuesta.arrayBuffer();
      return respuesta.ok ? null : `${ruta} respondió HTTP ${respuesta.status}`;
    } catch (error) {
      return `${ruta}: ${error instanceof Error ? error.message : String(error)}`;
    }
  }));
  return fallos.find((fallo) => fallo !== null) ?? null;
}

/** Devuelve cuántos milisegundos tardó la web en responder con normalidad. */
export async function calentarLaWeb(baseUrl: string): Promise<number> {
  const inicio = Date.now();
  let normales = 0;
  let ultima = '';
  while (Date.now() - inicio < LIMITE_MS) {
    const inicioRonda = Date.now();
    const fallo = await pedirTodo(baseUrl);
    const duracion = Date.now() - inicioRonda;
    normales = !fallo && duracion < RONDA_NORMAL_MS ? normales + 1 : 0;
    if (normales === RONDAS_SEGUIDAS) return Date.now() - inicio;
    ultima = fallo ?? `la última ronda tardó ${Math.round(duracion / 1_000)} s`;
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
  throw new Error(`La web no se normalizó en ${LIMITE_MS / 60_000} minutos: ${ultima}`);
}
