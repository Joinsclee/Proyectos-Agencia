/**
 * Cuántos adjuntos caben a la vez en la memoria de la web.
 *
 * Uno de 10 MB ocupa unos 60 mientras el asistente contesta (medido). Entraban todos los
 * que llegaran, así que bastaba una cuenta mandando varios para dejar la web sin memoria.
 * Por eso el sitio se pide ANTES de leer el archivo.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';

/** Hasta aquí llega cualquier otra ruta, y una pregunta sola ni se acerca. */
export const CUERPO_CORRIENTE = 1_000_000;

const A_LA_VEZ = 4;
/** De uno en uno por persona: así nadie ocupa todos los sitios ni la cola de los Word. */
const conAdjunto = new Set<string>();

/** Lo que pesa la petición, sin leerla. `null` si no lo dice. */
export function pesoDeclarado(req: IncomingMessage): number | null {
  const bytes = Number(req.headers['content-length'] ?? Number.NaN);
  return Number.isNaN(bytes) ? null : bytes;
}

/** Al cerrarse la respuesta, o ya mismo si se cerró antes de preguntar: ese aviso solo llega una vez. */
function alCerrarse(res: ServerResponse, hacer: () => void): void {
  if (res.destroyed) hacer();
  else res.once('close', hacer);
}

export type Sitio = { ok: true } | { ok: false; error: string };

/** Reserva un sitio hasta que esa respuesta termine, o hasta que se vaya quien la espera. */
export function pedirSitio(usuario: string, res: ServerResponse): Sitio {
  if (conAdjunto.has(usuario)) {
    return { ok: false, error: 'Todavía estoy con el archivo que me mandaste antes. Espera un momento y vuelve a intentarlo.' };
  }
  if (conAdjunto.size >= A_LA_VEZ) {
    return { ok: false, error: 'Ahora mismo estoy leyendo varios documentos a la vez. Vuelve a intentarlo en un minuto.' };
  }
  conAdjunto.add(usuario);
  alCerrarse(res, () => { conAdjunto.delete(usuario); });
  return { ok: true };
}

/** Avisa cuando quien preguntaba cierra la página sin esperar la respuesta. */
export function siSeVa(res: ServerResponse): AbortSignal {
  const seFue = new AbortController();
  alCerrarse(res, () => {
    if (!res.writableFinished) seFue.abort(new Error('quien preguntaba se fue sin esperar la respuesta'));
  });
  return seFue.signal;
}
