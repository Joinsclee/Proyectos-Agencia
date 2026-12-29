/**
 * El aviso del juzgado sin los datos con los que se localiza a una persona.
 *
 * El texto va a OpenAI para analizar el remate, y ahí dentro vienen la cédula del demandado y
 * el correo y el celular del secuestre. Para el análisis no hacen falta. Los nombres no se
 * quitan: no hay forma fiable de distinguirlos de los de un banco o un juzgado.
 */
const SIN_ESTO: ReadonlyArray<[patron: RegExp, queda: string]> = [
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[correo]'],
  // «C.C. No. 79.123.456», «cédula de ciudadanía Nro.: 1020304050», «NIT 860.034.313-7», «cédulas Nos. 1.020.304 y 79.123.456».
  [/\b(c\.?\s?c\.?|c[eé]dulas?(?:\s+de\s+(?:ciudadan[ií]a|extranjer[ií]a))?|t\.?\s?i\.?|nit\.?)(\s*(?:n(?:ros?|os?|[uú]m(?:eros?)?)?\s*\.?\s*[º°]?\.?|#)?\s*:?\s*)\d[\d.\s]{4,14}\d(?:\s?-\s?\d)?(?:\s*(?:,|y|e)\s*\d{1,3}(?:\.\d{3}){2,3})*/gi, '$1$2[documento]'],
  // Celulares, con o sin +57, y fijos con su indicativo.
  [/(?<![\d.-])(?:\+?57[\s-]?)?3\d{2}[\s.-]?\d{3}[\s.-]?\d{2}[\s.-]?\d{2}(?![\d.-]*\d)/g, '[teléfono]'],
  [/(?<![\d.-])\(?60\d\)?[\s.-]?\d{3}[\s.-]?\d{2}[\s.-]?\d{2}(?![\d.-]*\d)/g, '[teléfono]'],
];

export function sinDatosPersonales(aviso: string): string {
  return SIN_ESTO.reduce((texto, [patron, queda]) => texto.replace(patron, queda), aviso);
}
