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
// Holgado a propósito: en caliente todo responde en 1 o 2 s, saturada pasa de 15.
const RONDA_NORMAL_MS = 10_000;
const RONDAS_SEGUIDAS = 2;
const LIMITE_MS = 4 * 60_000;

/** Pide todo a la vez, como la página, y devuelve lo que haya fallado. */
async function pedirTodo(baseUrl: string): Promise<string[]> {
  const resultados = await Promise.all(LO_QUE_PIDE_LA_PAGINA.map(async (ruta) => {
    try {
      const respuesta = await fetch(`${baseUrl}${ruta}`, { signal: AbortSignal.timeout(90_000) });
      await respuesta.arrayBuffer();
      return respuesta.ok ? null : `${ruta} respondió HTTP ${respuesta.status}`;
    } catch (error) {
      return `${ruta}: ${error instanceof Error ? error.message : String(error)}`;
    }
  }));
  return resultados.filter((fallo) => fallo !== null);
}

/** Devuelve cuánto tardó la web en responder con normalidad y qué falló por el camino. */
export async function calentarLaWeb(baseUrl: string): Promise<{ segundos: number; fallos: string[] }> {
  const inicio = Date.now();
  const fallos = new Set<string>();
  let normales = 0;
  let ultima = '';
  while (Date.now() - inicio < LIMITE_MS) {
    const inicioRonda = Date.now();
    const fallosDeLaRonda = await pedirTodo(baseUrl);
    const duracion = Date.now() - inicioRonda;
    fallosDeLaRonda.forEach((fallo) => fallos.add(fallo));
    normales = fallosDeLaRonda.length === 0 && duracion < RONDA_NORMAL_MS ? normales + 1 : 0;
    if (normales === RONDAS_SEGUIDAS) {
      return { segundos: Math.round((Date.now() - inicio) / 1_000), fallos: [...fallos] };
    }
    ultima = fallosDeLaRonda[0] ?? `la última ronda tardó ${Math.round(duracion / 1_000)} s`;
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
  throw new Error(`La web no se normalizó en ${LIMITE_MS / 60_000} minutos: ${ultima}`);
}
