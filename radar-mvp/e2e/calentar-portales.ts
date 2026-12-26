/**
 * Pide el listado de Portales una vez, antes de abrir el navegador.
 *
 * El servidor guarda 10 minutos el total de fichas, y quien llega cuando ha caducado
 * espera el recuento entero: entre 18 y 32 s medidos el 25 de diciembre de 2026, con
 * la web rindiéndose a los 25. La prueba diaria siempre lo encuentra caducado, así que
 * sin esto su resultado dependería del reloj.
 *
 * NO arregla esa espera para un visitante real. Sobra el día en que
 * `totalPortalSinFiltros` (server/queries.ts) sirva el valor viejo mientras recalcula,
 * como ya hacen las demás cachés de ese archivo.
 */
export async function calentarPortales(baseUrl: string): Promise<void> {
  const respuesta = await fetch(`${baseUrl}/api/portal?order=precio_asc&page=1&pageSize=24`, {
    signal: AbortSignal.timeout(90_000),
  });
  if (!respuesta.ok) throw new Error(`El listado de Portales respondió HTTP ${respuesta.status}`);
  await respuesta.arrayBuffer();
}
