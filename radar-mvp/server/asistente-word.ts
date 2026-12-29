/**
 * Los documentos de Word se convierten a texto AQUÍ, antes de salir hacia n8n.
 *
 * POR QUÉ AQUÍ Y NO EN n8n, que es donde se extraen el PDF y el texto plano: n8n
 * no tiene un extractor de Word. Su nodo de texto plano sobre un `.docx` devuelve
 * los bytes del zip, y el modelo responde —con razón— que no puede abrirlo. Se
 * probó y falla.
 *
 * POR QUÉ NO EN EL NAVEGADOR, que es como lo resuelven las páginas de los tutores
 * legal y tributario: ellas cargan la biblioteca desde un CDN, y la política de
 * seguridad del Radar es `script-src 'self'`. Servirla desde aquí significaría
 * meter 150 KB de JavaScript en la carga inicial de todo el mundo para algo que
 * usa una minoría, y además el servidor tendría que fiarse del texto que le
 * mandara el navegador.
 *
 * El resultado viaja como texto plano, así que n8n lo trata por el mismo camino
 * que un `.txt` y el workflow no necesita saber que los Word existen.
 *
 * SE LEE EN UN PROCESO APARTE porque un `.docx` es un zip y no hay forma de saber por
 * fuera cuánto ocupa por dentro: uno de 400 KB agotaba la memoria y se llevaba la web
 * entera por delante.
 */
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createLogger } from '../lib/logger.js';

const log = createLogger('asistente');

/** Las extensiones que llegan aquí. */
export const EXTENSIONES_WORD = ['doc', 'docx'] as const;

export function esWord(nombre: string): boolean {
  const ext = (nombre.split('.').pop() ?? '').toLowerCase();
  return (EXTENSIONES_WORD as readonly string[]).includes(ext);
}

export type ResultadoWord =
  | { ok: true; texto: string }
  | { ok: false; error: string };

/**
 * Hasta dónde se lee. Un documento de doscientas páginas, que ya no cabe en una
 * pregunta, ronda los 5 MB de XML y necesita unos 200 MB de memoria.
 */
const LIMITES = {
  /** Todo lo que lleva dentro, fotos incluidas: esas ocupan lo mismo dentro que fuera. */
  descomprimidoMb: 100,
  memoriaMb: 256,
  plazoMs: 20_000,
  caracteres: 400_000,
};

type Opciones = Partial<typeof LIMITES> & {
  /** Se dispara si quien mandó el archivo se va: ni se lee ni se guarda más. */
  abandono?: AbortSignal;
};

/**
 * Saca el texto de un `.docx`.
 *
 * Solo el formato moderno. El `.doc` de Word 97-2003 no es un zip sino un
 * contenedor binario propietario, y mammoth no lo abre: falla con el mismo error
 * que cualquier archivo que no sea un zip. En vez de dejar que el usuario lo
 * descubra gastando una consulta de su cupo, se le dice qué hacer —guardarlo como
 * `.docx`, que es un menú en su propio Word—.
 */
export async function textoDeWord(
  base64: string,
  nombre: string,
  { abandono, ...limites }: Opciones = {},
): Promise<ResultadoWord> {
  let buffer: Buffer;
  try {
    buffer = Buffer.from(base64, 'base64');
  } catch {
    return { ok: false, error: 'No pude leer ese archivo. Vuelve a adjuntarlo.' };
  }
  if (!buffer.length) return { ok: false, error: 'El archivo llegó vacío. Vuelve a intentarlo.' };

  try {
    const texto = await enSuTurno(() => leerAparte(buffer, { ...LIMITES, ...limites }, abandono), abandono);
    if (!texto) {
      // Un Word que solo tiene imágenes dentro. No es un error del sistema, así
      // que se explica en vez de fallar.
      return {
        ok: false,
        error: 'Ese documento no tiene texto que pueda leer. Si el contenido son imágenes escaneadas, '
          + 'súbelas como imagen (JPG o PNG) y sí puedo mirarlas.',
      };
    }
    return { ok: true, texto };
  } catch (e) {
    log.warn(`no se pudo extraer «${nombre}»: ${e instanceof Error ? e.message : String(e)}`);
    if (e instanceof DemasiadoGrande) {
      return {
        ok: false,
        error: 'Ese documento es demasiado grande para leerlo entero. Guarda en otro Word solo las '
          + 'páginas que te interesan y súbeme ese, o pégame aquí el texto.',
      };
    }
    const antiguo = (nombre.split('.').pop() ?? '').toLowerCase() === 'doc';
    return {
      ok: false,
      error: antiguo
        ? 'Ese Word está en el formato antiguo (.doc), que no puedo abrir. Ábrelo en Word y guárdalo '
          + 'como .docx («Guardar como» → Documento de Word), o pégame aquí el texto.'
        : 'No pude leer ese documento de Word. Puede estar dañado o protegido con contraseña.',
    };
  }
}

class DemasiadoGrande extends Error {}

const LECTOR = fileURLToPath(new URL('./leer-word.mjs', import.meta.url));
/** Con lo que sale `leer-word.mjs` cuando el archivo es correcto pero no cabe. */
const SALIDA_DEMASIADO_GRANDE = 3;

/** De uno en uno: varios a la vez sumarían sus topes de memoria. */
let ultimo: Promise<void> = Promise.resolve();
async function enSuTurno<T>(tarea: () => Promise<T>, abandono?: AbortSignal): Promise<T> {
  const elDeAntes = ultimo;
  let pasarElTurno = (): void => {};
  ultimo = new Promise((resolver) => { pasarElTurno = resolver; });
  try {
    await (abandono ? Promise.race([elDeAntes, alIrse(abandono)]) : elDeAntes);
    return await tarea();
  } finally {
    // Quien se va antes de su turno no se lo salta al siguiente: aún va detrás del de antes.
    void elDeAntes.then(pasarElTurno);
  }
}

function alIrse(abandono: AbortSignal): Promise<never> {
  return new Promise((_, rechazar) => {
    if (abandono.aborted) rechazar(abandono.reason);
    abandono.addEventListener('abort', () => rechazar(abandono.reason), { once: true });
  });
}

function leerAparte(word: Buffer, limites: typeof LIMITES, abandono?: AbortSignal): Promise<string> {
  return new Promise((resolver, rechazar) => {
    const lector = execFile(process.execPath, [
      `--max-old-space-size=${limites.memoriaMb}`, LECTOR,
      String(limites.descomprimidoMb * 1024 * 1024), String(limites.caracteres),
    ], {
      env: {}, // sin las claves del servidor: abre un archivo que ha hecho un desconocido
      timeout: limites.plazoMs,
      killSignal: 'SIGKILL',
      maxBuffer: limites.caracteres * 4,
      signal: abandono,
    }, (fallo, texto, avisos) => {
      if (!fallo) return resolver(texto);
      if (abandono?.aborted) return rechazar(abandono.reason);
      // Quedarse sin tiempo o sin memoria lo mata con una señal; no caber, con su código.
      if (fallo.signal || fallo.code === SALIDA_DEMASIADO_GRANDE) {
        return rechazar(new DemasiadoGrande(`no cabe (${fallo.signal ?? 'por tamaño'})`));
      }
      rechazar(new Error(avisos.match(/^\w*Error: .*$/m)?.[0] ?? `el lector salió con ${fallo.code}`));
    });
    // Si cae antes de recibirlo entero, escribirle falla: lo que pasó ya lo cuenta su salida.
    lector.stdin?.on('error', () => {});
    lector.stdin?.end(word);
  });
}
