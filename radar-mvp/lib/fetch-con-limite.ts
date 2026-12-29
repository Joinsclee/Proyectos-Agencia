/**
 * Un `fetch` que no espera para siempre.
 *
 * El de Node aguanta cinco minutos a que el otro lado conteste. Con un servicio
 * caído, cada petición de la web se queda viva todo ese rato, se acumulan y el
 * Radar entero deja de responder por un problema que no era suyo.
 *
 * Corta con `AbortError` a propósito: es el único error que el cliente de Supabase
 * NO repite por su cuenta, y repetirle cuatro veces la consulta a una base que ya
 * no contesta la hunde más.
 *
 * El reloj sigue puesto mientras se lee el cuerpo, así que también corta las
 * respuestas que empiezan y se quedan a la mitad. Quien trae su propio límite se
 * queda con el suyo.
 */
export function fetchConLimite(ms: number, servicio: string): typeof fetch {
  return (entrada, opciones) => (opciones?.signal
    ? fetch(entrada, opciones)
    : fetch(entrada, { ...opciones, signal: corteTras(ms, servicio) }));
}

/** El mismo corte, para una consulta que no puede esperar tanto como las demás. */
export function corteTras(ms: number, servicio: string): AbortSignal {
  const corte = new AbortController();
  setTimeout(() => {
    corte.abort(new DOMException(`${servicio} no respondió en ${ms / 1_000} s`, 'AbortError'));
  }, ms).unref();
  return corte.signal;
}

/**
 * El cuerpo de una respuesta, hasta `maximo` bytes.
 *
 * El `content-length` lo escribe el otro servidor y puede no venir: se cuenta lo que llega y se corta
 * ahí, sin bajarse el resto.
 */
export async function leerConTope(respuesta: Response, maximo: number, que: string): Promise<Buffer> {
  const pesaDemasiado = () => new Error(`${que} pesa demasiado`);
  if (Number(respuesta.headers.get('content-length')) > maximo) {
    await respuesta.body?.cancel();
    throw pesaDemasiado();
  }
  if (!respuesta.body) return Buffer.alloc(0);
  const trozos: Uint8Array[] = [];
  let van = 0;
  // Salir del bucle con un error cancela la descarga.
  for await (const trozo of respuesta.body as unknown as AsyncIterable<Uint8Array>) {
    van += trozo.length;
    if (van > maximo) throw pesaDemasiado();
    trozos.push(trozo);
  }
  return Buffer.concat(trozos);
}

/** Para mandar correos. Quince segundos: a veces hay una persona esperando en pantalla. */
export const fetchDeCorreo = fetchConLimite(15_000, 'El proveedor de correo');
