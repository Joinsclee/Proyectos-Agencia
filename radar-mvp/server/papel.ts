/**
 * El papel de Radar: lo que se descarga, se guarda y se imprime.
 *
 * Es un HTML con todo dentro —estilos, letras y logotipo—, así que se abre sin conexión y no le pide nada a
 * nadie. No lleva ningún guion: acaba en el disco de otra persona y no tiene por qué ejecutar nada.
 */
import { readFileSync } from 'node:fs';

const leer = (ruta: string): Buffer => readFileSync(new URL(ruta, import.meta.url));
/** Un archivo metido dentro del HTML. */
export const enLinea = (tipo: string, contenido: Buffer): string => `data:${tipo};base64,${contenido.toString('base64')}`;

/** Las mismas letras de la web (licencia OFL, en `partes/papel/OFL.txt`). */
const LETRAS = [['Tilt Warp', 400, 'tilt-warp'], ['Barlow Semi Condensed', 400, 'barlow-400'], ['Barlow Semi Condensed', 600, 'barlow-600']] as const;

let fijo: { estilos: string; logo: string } | undefined;
/** Lo que no cambia de un papel a otro. Se lee una vez. */
function loFijo(): { estilos: string; logo: string } {
  if (fijo) return fijo;
  const caras = LETRAS.map(([familia, peso, archivo]) => `@font-face{font-family:"${familia}";font-weight:${peso};`
    + `src:url(${enLinea('font/woff2', leer(`./partes/papel/${archivo}.woff2`))}) format("woff2")}`);
  const hojas = ['./public/sistema.css', './partes/papel/papel.css'].map((ruta) => leer(ruta).toString('utf8').replace(/\/\*[\s\S]*?\*\//g, ''));
  fijo = { estilos: [...caras, ...hojas].join('\n'), logo: enLinea('image/png', leer('./partes/papel/logo.png')) };
  return fijo;
}

/**
 * Escapa texto para incrustarlo en HTML.
 *
 * Lo que entra viene de portales, bancos y avisos de juzgado: texto ajeno, que a veces trae trozos de HTML
 * de la publicación original. También las comillas, porque hay valores que van dentro de un atributo.
 */
export function escaparHtml(valor: unknown): string {
  return String(valor ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c] as string));
}

/**
 * Enlace utilizable o nada.
 *
 * La dirección sale de la base, y una fila envenenada con `javascript:…` se
 * convertiría en un enlace ejecutable dentro de un archivo que el usuario abre en
 * su propio navegador con permisos de `file://`. Sólo pasan http y https.
 */
export function urlSegura(valor: unknown): string | null {
  const texto = String(valor ?? '').trim();
  if (!texto) return null;
  try {
    const url = new URL(texto);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

/** Fecha y hora de Colombia, que es donde está quien lo lee. */
export const fechaLegible = (fecha: Date): string => new Intl.DateTimeFormat('es-CO', {
  dateStyle: 'long', timeStyle: 'short', timeZone: 'America/Bogota',
}).format(fecha);

/** El día de Colombia en que pasó algo. */
export function diaLegible(instante: string): string {
  const fecha = new Date(instante);
  return Number.isNaN(fecha.getTime()) ? '—'
    : new Intl.DateTimeFormat('es-CO', { dateStyle: 'long', timeZone: 'America/Bogota' }).format(fecha);
}

export const seccion = (titulo: string, cuerpo: string): string => (
  cuerpo ? `<section><h2>${escaparHtml(titulo)}</h2>${cuerpo}</section>` : '');

/** Pares de rótulo y valor. El valor llega ya escapado; los vacíos no se imprimen. */
export function pares(clase: 'papel-hechos' | 'papel-datos', lista: ReadonlyArray<readonly [string, string | null | undefined | false]>): string {
  const hay = lista.filter(([, valor]) => valor);
  return hay.length
    ? `<dl class="${clase}">${hay.map(([rotulo, valor]) => `<div><dt>${escaparHtml(rotulo)}</dt><dd>${valor}</dd></div>`).join('')}</dl>` : '';
}

/** La hoja entera. `cuerpo` y `pie` ya son HTML. */
export function hojaDePapel({ que, titulo, generadoEn, cuerpo, pie }: {
  /** Qué documento es: «Reporte del inmueble». */
  que: string; titulo: string; generadoEn: Date; cuerpo: string; pie: string;
}): string {
  const { estilos, logo } = loFijo();
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escaparHtml(titulo)} | Radar CRECE</title>
<style>${estilos}</style></head>
<body class="sistema papel"><main>
<header class="papel-cabeza"><img src="${logo}" alt="" width="46" height="46"><p class="papel-marca">Radar CRECE</p>
<p class="papel-fecha"><b>${escaparHtml(que)}</b> ${escaparHtml(fechaLegible(generadoEn))}</p></header>
${cuerpo}
<footer>${pie}</footer>
</main></body></html>`;
}
