/**
 * Vigila que ninguna hoja se salga del sistema visual.
 *
 * El diseño anterior no creció por una mala decisión, sino por cientos de pequeñas: un gris nuevo
 * aquí, 0,82 rem allá, un redondeo de 11. Aquí cada tamaño, color, redondeo y sombra sale de una
 * lista corta, y lo que no esté en ella no entra. Las reglas, en palabras, están en `DESIGN.md`.
 */
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';

/** Las de la web, y la del papel: el reporte y el resumen que se descargan. */
const HOJAS = [
  ...(await readdir(new URL('./public/', import.meta.url))).filter((nombre) => nombre.endsWith('.css')).map((nombre) => `public/${nombre}`),
  'partes/papel/papel.css',
];
const TAMANOS = [13, 15, 17, 19, 22, 26, 30, 36, 44, 56, 72];
const COLORES = [
  '#24102f', '#120718', '#321844', '#5b3d6b', '#ffffff', '#d6c8de', '#613174', '#421c55', '#f1c901', '#ffda1f',
  '#15803d', '#9a3412', '#f5b79c', '#a87400', '#23132b', '#5f5468', '#f7f4fa', '#efe7f3', '#e5dbea', '#957da3', '#b9a6c3',
];
/** Crecen con la pantalla el titular de Inicio y la cifra que ocupa el sitio de las fotos en una ficha sin ellas. */
const CRECE_CON_LA_PANTALLA = ['.hero-titulo .gold', '.fic-fotos .sin-foto b', '.fic-plazo b'];
/** Al imprimir, los once tamaños se achican a la vez. */
const ESCALA_DEL_PAPEL = 'partes/papel/papel.css · html';

interface Declaracion { hoja: string; selector: string; propiedad: string; valor: string }

const leer = async (hoja: string): Promise<string> =>
  (await readFile(new URL(`./${hoja}`, import.meta.url), 'utf8')).replace(/\/\*[\s\S]*?\*\//g, '');

const declaraciones = (hoja: string, css: string): Declaracion[] =>
  [...css.matchAll(/([^{};]+)\{([^{}]*)\}/g)].flatMap(([, selector, cuerpo]) => cuerpo.split(';')
    .map((d) => /^\s*([\w-]+)\s*:\s*([\s\S]+?)\s*$/.exec(d))
    .filter((d) => d !== null)
    .map(([, propiedad, valor]) => ({ hoja, selector: selector.trim().replace(/\s+/g, ' '), propiedad, valor })));

const todas = (await Promise.all(HOJAS.map(async (hoja) => declaraciones(hoja, await leer(hoja))))).flat();
const raiz = todas.filter((d) => d.selector === ':root');
const fueraDeLaRaiz = todas.filter((d) => d.selector !== ':root');
const seSalen = (lista: Declaracion[]): string[] =>
  lista.map((d) => `${d.hoja} · ${d.selector} { ${d.propiedad}: ${d.valor} }`);

function contraste(uno: string, otro: string): number {
  const luz = (hex: string): number => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [alta, baja] = [luz(uno), luz(otro)].sort((a, b) => b - a);
  return (alta + 0.05) / (baja + 0.05);
}

test('los once tamaños de letra están en rem y son los once', () => {
  const tamanos = raiz.filter((d) => /^--t-\d+$/.test(d.propiedad));
  assert.deepEqual(tamanos.map((d) => Number(d.propiedad.slice(4))), TAMANOS);
  for (const { propiedad, valor } of tamanos) {
    assert.equal(parseFloat(valor) * 16, Number(propiedad.slice(4)), `${propiedad} no mide lo que dice`);
    assert.match(valor, /rem$/, `${propiedad} no respeta el tamaño de letra del navegador`);
  }
});

/** `min(var(--t-15), 17px)`: un tamaño de la lista que casi no crece con la letra del teléfono, donde no hay sitio. */
const esConTope = (valor: string): boolean => {
  const [, base, tope] = /^min\(var\(--t-(\d+)\), (\d+)px\)$/.exec(valor) ?? [];
  return Number(tope) > Number(base) && Number(tope) - Number(base) <= 2;
};

test('ningún texto usa un tamaño fuera de la lista', () => {
  const malos = fueraDeLaRaiz.filter(({ hoja, propiedad, valor, selector }) => `${hoja} · ${selector}` !== ESCALA_DEL_PAPEL && (propiedad === 'font-size'
    ? !/^(var\(--t-\d+\)|inherit)$/.test(valor) && !esConTope(valor) && !CRECE_CON_LA_PANTALLA.some((cual) => selector.endsWith(cual))
    : propiedad === 'font' && !/var\(--t-\d+\)|^inherit$/.test(valor)));
  assert.deepEqual(seSalen(malos), []);
});

test('los colores se nombran una vez, y son veintiuno', () => {
  const nombrados = raiz.flatMap((d) => d.valor.match(/#[0-9a-f]{3,8}\b/gi) ?? []).map((c) => c.toLowerCase());
  assert.deepEqual([...new Set(nombrados)].sort(), [...COLORES].sort());
  assert.deepEqual(seSalen(fueraDeLaRaiz.filter((d) => /#[0-9a-f]{3,8}\b|\b(rgb|hsl|oklch)a?\(/i.test(d.valor) && !/url\(/.test(d.valor))), []);
});

test('un redondeo de 8, otro de 6 y el círculo', () => {
  const vale = /^(var\(--r\)|var\(--r-chico\)|50%|0|inherit)$/;
  assert.deepEqual(seSalen(fueraDeLaRaiz.filter((d) => /radius/.test(d.propiedad) && !d.valor.split(/\s+/).every((v) => vale.test(v)))), []);
});

test('una sola sombra, y sin degradados', () => {
  // `0 0 0 Npx` y `inset 0 0 0 Npx` son líneas, no sombras.
  const linea = /^(inset )?0 0 0 \d+px (var\(--[\w-]+\)|currentColor)$/;
  const sombras = fueraDeLaRaiz.filter((d) => d.propiedad === 'box-shadow'
    && !d.valor.split(/,\s*/).every((v) => v === 'none' || v === 'var(--sombra)' || linea.test(v)));
  assert.deepEqual(seSalen(sombras), []);
  assert.deepEqual(seSalen(todas.filter((d) => /gradient\(/.test(d.valor))), []);
});

test('el texto se lee: 4,5 a 1 o más en cada pareja que se usa', () => {
  const color = (nombre: string): string => {
    const hallado = raiz.find((d) => d.propiedad === `--${nombre}`)?.valor;
    assert.ok(hallado, `falta el color --${nombre}`);
    return hallado;
  };
  const parejas = [
    ['tinta', 'blanco'], ['gris', 'blanco'], ['gris', 'lavanda'], ['gris', 'lavanda-2'], ['morado', 'blanco'], ['morado', 'lavanda'],
    ['verde', 'blanco'], ['ladrillo', 'blanco'], ['verde', 'lavanda'], ['blanco', 'morado'], ['blanco', 'morado-oscuro'],
    ['blanco', 'noche'], ['claro', 'noche'], ['dorado', 'noche'], ['ladrillo-claro', 'noche'], ['noche', 'dorado'], ['claro', 'negro'],
  ];
  for (const [texto, fondo] of parejas) {
    assert.ok(contraste(color(texto), color(fondo)) >= 4.5, `${texto} sobre ${fondo} no se lee`);
  }
});

test('las variables que se usan existen', () => {
  const definidas = new Set(todas.filter((d) => d.propiedad.startsWith('--')).map((d) => d.propiedad));
  // Las pone el JavaScript en cada dibujo o las escribe `cookies.js`.
  const deFuera = new Set(['--x', '--espera', '--ancho', '--alto-aviso', '--turno', '--parte', '--gastado']);
  const usadas = todas.flatMap((d) => [...d.valor.matchAll(/var\((--[\w-]+)/g)].map(([, nombre]) => nombre));
  assert.deepEqual([...new Set(usadas)].filter((nombre) => !definidas.has(nombre) && !deFuera.has(nombre)), []);
});
