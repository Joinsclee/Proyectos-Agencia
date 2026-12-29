/**
 * Lo que comparten varias páginas: la cabecera, el pie y las casillas de crear cuenta.
 *
 * Viven una sola vez, en `server/partes/`, y el servidor los pone donde cada página deja su marca. Antes
 * cada HTML llevaba los suyos y se fueron separando: seis páginas tenían otra barra, con otros enlaces.
 */
import { readFile } from 'node:fs/promises';

const PARTES = [['<!--CABECERA-->', 'cabecera.html'], ['<!--PIE-->', 'pie.html'], ['<!--CASILLAS-->', 'casillas.html']] as const;

/** El HTML con sus partes puestas. El que no lleva ninguna marca sale como entró. */
export async function conPartes(html: string): Promise<string> {
  let salida = html;
  for (const [marca, archivo] of PARTES) {
    if (!salida.includes(marca)) continue;
    const parte = await readFile(new URL(`./partes/${archivo}`, import.meta.url), 'utf8');
    salida = salida.replace(marca, () => parte.trim());
  }
  return salida;
}
