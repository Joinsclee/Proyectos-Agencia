/**
 * Saca el texto de un Word en un proceso aparte, que se tira al acabar.
 *
 * Recibe el archivo por la entrada y devuelve el texto por la salida. Lo lanza
 * `asistente-word.ts` con la memoria y el tiempo contados, y sin ninguna clave: lo que
 * abre lo ha hecho un desconocido. Es JavaScript y no TypeScript para arrancar rápido.
 */
import JSZip from 'jszip';
import mammoth from 'mammoth';

const [maxDescomprimido, maxCaracteres] = process.argv.slice(2).map(Number);
const DEMASIADO_GRANDE = 3;

const recibido = [];
for await (const trozo of process.stdin) recibido.push(trozo);
const buffer = Buffer.concat(recibido);

await comprobarLoQueOcupa(await JSZip.loadAsync(buffer));
const { value } = await mammoth.extractRawText({ buffer });
const texto = value.trim();
if (texto.length > maxCaracteres) process.exit(DEMASIADO_GRANDE);
process.stdout.write(texto);

/** Se cuenta descomprimiendo y sin guardarlo: el tamaño que declara el zip se puede falsear. */
async function comprobarLoQueOcupa(zip) {
  let total = 0;
  for (const pieza of Object.values(zip.files)) {
    await new Promise((seguir, fallar) => {
      pieza.internalStream('uint8array')
        .on('data', (datos) => {
          total += datos.length;
          if (total > maxDescomprimido) process.exit(DEMASIADO_GRANDE);
        })
        .on('error', fallar)
        .on('end', seguir)
        .resume();
    });
  }
}
