/**
 * El comparador: lo que no se sabe se dice, y nunca se enseña como un cero.
 *
 * Se ejecuta el guion de verdad con dos guardados inventados y se lee su tabla.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { abrirPagina, leerPublico, textoDe } from './demo/pagina-de-prueba.js';

type Ficha = Record<string, unknown>;

async function comparar(...fichas: Ficha[]) {
  const pagina = await abrirPagina({
    html: 'comparador.html',
    guiones: ['nombres.js', 'comparador.js'],
    direccion: '/comparador',
    token: 'una-sesion',
    responder: () => ({ cuerpo: { ok: true, properties: fichas.map((f, i) => ({ id: `ficha-${i}`, ...f })) } }),
  });
  const tabla = pagina.el('comparison').innerHTML;
  const filas = new Map([...tabla.matchAll(/<tr><th>([^<]*)<\/th>((?:<td>[\s\S]*?<\/td>)+)<\/tr>/g)].map(
    ([, rotulo, celdas]) => [rotulo, [...celdas.matchAll(/<td>([\s\S]*?)<\/td>/g)].map((c) => textoDe(c[1]))],
  ));
  const columnas = [...tabla.slice(0, tabla.indexOf('<tbody')).matchAll(/<th>([\s\S]*?)<\/th>/g)].slice(1).map((c) => c[1]);
  return {
    pagina,
    columnas,
    fila(rotulo: string) {
      const una = filas.get(rotulo);
      assert.ok(una, `no hay fila «${rotulo}»: ${[...filas.keys()].join(' · ')}`);
      return una;
    },
  };
}
const CASA: Ficha = { _kind: 'portal', source: 'fincaraiz', type: 'house', city: 'medellin', price: 300_000_000, features: { bedrooms: 3 } };

test('comparador: tipo, ciudad y fuente se leen como en el resto del Radar', async () => {
  const { columnas, fila } = await comparar(
    { ...CASA, type: 'commercial', city: 'santa marta' },
    { _kind: 'banco', source: 'bbva', type: 'lot', city: 'bogota d.c.', price: 90_000_000 },
  );
  assert.deepEqual(columnas.map(textoDe), ['Local Santa Marta', 'Lote Bogotá']);
  assert.deepEqual(fila('Fuente'), ['FincaRaíz', 'BBVA']);
  assert.deepEqual(fila('Ciudad'), ['Santa Marta', 'Bogotá']);
});

test('comparador: un cero o un vacío se lee «Sin dato»', async () => {
  const { fila } = await comparar(
    { ...CASA, price: 0, discount_pct: null, area_m2: 0, city: '', address: '', features: { bedrooms: 0 } },
    { ...CASA, price: null, area_m2: null, city: null, address: null, features: null },
  );
  for (const rotulo of ['Precio o postura', 'Referencia de mercado / avalúo', 'Diferencia', 'Área', 'Habitaciones', 'Ciudad', 'Ubicación']) {
    assert.deepEqual(fila(rotulo), ['Sin dato', 'Sin dato'], rotulo);
  }
});

test('comparador: lo que sí se sabe sale con su unidad', async () => {
  const { fila } = await comparar({ ...CASA, area_m2: 1250.5 }, { ...CASA, area_m2: '62', features: {}, bedrooms: 2 });
  assert.deepEqual(fila('Precio o postura'), ['$300.000.000', '$300.000.000']);
  assert.deepEqual(fila('Área'), ['1.250,5 m²', '62 m²']);
  assert.deepEqual(fila('Habitaciones'), ['3', '2']);
});

test('comparador: los tipos sin alcobas dicen «No aplica», los mismos que en la ficha', async () => {
  // La ficha decide qué enseña cada tipo en `MODULOS_POR_TIPO`. Si allí cambia uno, aquí también.
  const app = await leerPublico('app.js');
  const tabla = /const MODULOS_POR_TIPO = (\{[\s\S]*?\n\});/.exec(app);
  assert.ok(tabla, 'app.js ya no declara MODULOS_POR_TIPO');
  const modulos = vm.runInNewContext(`(${tabla[1]})`) as Record<string, { habitaciones: boolean }>;
  const sinAlcobas = Object.keys(modulos).filter((tipo) => !modulos[tipo].habitaciones);
  assert.ok(sinAlcobas.includes('office') && sinAlcobas.includes('lot'), sinAlcobas.join());
  for (const type of [...sinAlcobas, 'vehicle']) {
    // El portal rellena habitaciones también en locales: el dato existe y no significa nada.
    const { fila } = await comparar({ ...CASA, type, features: { bedrooms: 3 } }, { ...CASA, type, features: { bedrooms: 0 } });
    assert.deepEqual(fila('Habitaciones'), ['No aplica', 'No aplica'], type);
  }
});

test('comparador: la diferencia se dice con las palabras de la ficha', async () => {
  const { fila } = await comparar({ ...CASA, discount_pct: 28.6 }, { ...CASA, discount_pct: -129 });
  assert.deepEqual(fila('Diferencia'), ['29% por debajo', '129% por encima']);
});

test('comparador: el precio de referencia sale del precio y de la diferencia', async () => {
  // Decía «Sin dato» en todos los avisos y bancos: buscaba una columna que no existe.
  const barato = await comparar({ ...CASA, discount_pct: 40 }, { ...CASA, discount_pct: 28.6 });
  assert.deepEqual(barato.fila('Referencia de mercado / avalúo'), ['$500.000.000', '$420.200.000']);
  const caro = await comparar({ ...CASA, discount_pct: -50 }, { ...CASA, discount_pct: 0 });
  assert.deepEqual(caro.fila('Referencia de mercado / avalúo'), ['$200.000.000', '$300.000.000']);
});

test('comparador: un remate compara postura y avalúo, y no inventa el resto', async () => {
  const { columnas, fila } = await comparar(
    { _kind: 'remate', source: 'rematandobienes', property_type: 'house', city: 'medellin', minimum_bid: 67_200_000, appraisal_value: 96_000_000 }, CASA,
  );
  assert.equal(textoDe(columnas[0]), 'Casa Medellín');
  const delRemate = (rotulo: string) => fila(rotulo)[0];
  assert.equal(delRemate('Fuente'), 'Remate judicial');
  assert.equal(delRemate('Precio o postura'), '$67.200.000');
  assert.equal(delRemate('Referencia de mercado / avalúo'), '$96.000.000');
  for (const rotulo of ['Diferencia', 'Área', 'Habitaciones']) assert.equal(delRemate(rotulo), 'Sin dato', rotulo);
});

test('comparador: sin foto sale un dibujo, nunca una imagen rota ni la hoja del banco', async () => {
  const { columnas } = await comparar({ ...CASA, image_url: null }, { ...CASA, image_url: 'javascript:alert(1)' });
  for (const columna of columnas) assert.doesNotMatch(columna, /<img/);
  const conFoto = await comparar(
    { ...CASA, image_url: 'https://fotos.radar.example/casa.jpg' },
    { ...CASA, _kind: 'banco', source: 'bbva', image_url: 'https://base.radar.example/storage/v1/object/public/inmuebles-pdf/bbva/1.jpg' },
  );
  assert.match(conFoto.columnas[0], /<img[^>]+src="https:\/\/fotos\.radar\.example\/casa\.jpg"/);
  assert.doesNotMatch(conFoto.columnas[1], /<img|inmuebles-pdf/);
});

test('comparador: de la hoja del banco se enseña la foto recortada, y el dibujo si no traía', async () => {
  const deBanco = { ...CASA, _kind: 'banco', source: 'aval', _foto_banco: '/img/banco/1', image_url: 'https://base.radar.example/storage/v1/object/public/inmuebles-pdf/aval/1.jpg' };
  const { pagina, columnas } = await comparar(deBanco, CASA);
  assert.match(columnas[0], /<img[^>]+src="[^"]*\/img\/banco\/1"/);
  assert.doesNotMatch(columnas[0], /inmuebles-pdf/);
  const imagen = (naturalWidth: number) => ({ naturalWidth, matches: () => true, dataset: { dibujo: 'banco' }, outerHTML: '<img>' });
  const [hueco, foto] = [imagen(1), imagen(640)];
  for (const target of [hueco, foto]) for (const manejador of pagina.el('comparison').manejadores.load ?? []) manejador({ target });
  assert.match(hueco.outerHTML, /<svg/);
  assert.equal(foto.outerHTML, '<img>', 'una foto de verdad se queda');
});

test('comparador: si la foto ya no existe, el dibujo ocupa su sitio', async () => {
  const { pagina } = await comparar({ ...CASA, image_url: 'https://fotos.radar.example/borrada.jpg' }, CASA);
  const foto = { matches: (s: string) => s === 'img.compare-thumb', dataset: { dibujo: 'portal' }, outerHTML: '<img class="compare-thumb">' };
  for (const manejador of pagina.el('comparison').manejadores.error ?? []) manejador({ target: foto });
  assert.match(foto.outerHTML, /<svg/);
  assert.doesNotMatch(foto.outerHTML, /<img/);
});
