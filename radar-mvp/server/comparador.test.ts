/**
 * El comparador: lo que no se sabe se dice, y nunca se enseña como un cero.
 *
 * Se ejecuta el guion de verdad con guardados inventados y se lee su tabla.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { abrirPagina, textoDe } from './demo/pagina-de-prueba.js';

type Ficha = Record<string, unknown>;

const GUIONES = ['nombres.js', 'regla.js', 'tarjetas.js', 'marco.js', 'comparador.js'];
async function comparar(...fichas: Ficha[]) {
  const pagina = await abrirPagina({
    html: 'comparador.html', guiones: GUIONES, direccion: '/comparador', token: 'una-sesion',
    responder: (ruta) => ({ cuerpo: ruta === '/api/config' ? {} : { ok: true, properties: fichas.map((f, i) => ({ id: `ficha-${i}`, ...f })) } }),
  });
  const leer = () => {
    const tabla = pagina.el('comparison').innerHTML;
    const filas = new Map([...tabla.matchAll(/<tr><th scope="row">([^<]*)<\/th>((?:<td[^>]*>[\s\S]*?<\/td>)+)<\/tr>/g)].map(
      ([, rotulo, celdas]) => [rotulo!, [...celdas!.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) => textoDe(c[1]!))],
    ));
    return { tabla, filas, columnas: [...tabla.matchAll(/<th scope="col">([\s\S]*?)<\/th>/g)].map((c) => c[1]!) };
  };
  return {
    pagina, leer,
    ...leer(),
    fila(rotulo: string) {
      const { filas } = leer();
      return filas.get(rotulo) ?? assert.fail(`no hay fila «${rotulo}»: ${[...filas.keys()].join(' · ')}`);
    },
  };
}
/** El título de cada columna, que lleva a su ficha. */
const titulos = (columnas: string[]) => columnas.map((c) => textoDe(/<a [^>]*>([^<]*)<\/a>/.exec(c)![1]!));
const CASA: Ficha = { _kind: 'portal', source: 'fincaraiz', type: 'house', city: 'medellin', price: 300_000_000, features: { bedrooms: 3 } };

const REMATE: Ficha = {
  _kind: 'remate', source: 'rematandobienes', property_type: 'house', city: 'medellin', minimum_bid: 67_200_000, appraisal_value: 96_000_000,
  auction_date: '2027-01-14',
};

test('comparador: tipo, sector, ciudad y fuente se leen como en el resto del Radar', async () => {
  const { columnas, fila } = await comparar(
    { ...CASA, type: 'commercial', city: 'santa marta', zone: 'el rodadero' },
    { _kind: 'banco', source: 'bbva', type: 'lot', city: 'bogota d.c.', price: 90_000_000 },
  );
  assert.deepEqual(titulos(columnas), ['Local en El Rodadero, Santa Marta', 'Lote en Bogotá']);
  assert.match(columnas[1]!, /href="\/\?kind=banco&id=ficha-1"/);
  assert.deepEqual(fila('Fuente'), ['FincaRaíz', 'BBVA']);
});

test('comparador: un cero o un vacío se lee «Sin dato»', async () => {
  const { fila } = await comparar(
    { ...CASA, price: 0, discount_pct: null, area_m2: 0, city: '', features: { bedrooms: 0, bathrooms: 0, stratum: 0 } },
    { ...CASA, price: null, area_m2: null, city: null, features: null },
  );
  for (const rotulo of ['Precio', 'Frente a su sector', 'Precio por m²', 'Área', 'Habitaciones', 'Baños', 'Estrato']) {
    assert.deepEqual(fila(rotulo), ['Sin dato', 'Sin dato'], rotulo);
  }
});

test('comparador: lo que sí se sabe sale con su unidad', async () => {
  const { fila } = await comparar(
    { ...CASA, area_m2: 1250.5, features: { bedrooms: 3, bathrooms: 2, stratum: 4 } }, { ...CASA, area_m2: '62', price_per_m2: 4_838_710, features: {}, bedrooms: 2 },
  );
  assert.deepEqual(fila('Precio'), ['$300 millones', '$300 millones']);
  assert.deepEqual(fila('Área'), ['1.250,5 m² La más grande', '62 m²']);
  assert.deepEqual(fila('Precio por m²'), ['$239.904 El más bajo', '$4.838.710']);
  assert.deepEqual([fila('Habitaciones'), fila('Baños'), fila('Estrato')], [['3', '2'], ['2', 'Sin dato'], ['4', 'Sin dato']]);
});

test('comparador: lo que un tipo no tiene dice «No aplica», igual que en la ficha', async () => {
  const { pagina } = await comparar(CASA, CASA);
  const { modulosDe } = (pagina.contexto as unknown as { RadarTarjetas: { modulosDe(t: string): { habitaciones: boolean; banos: boolean } } }).RadarTarjetas;
  for (const type of ['lot', 'parking', 'office', 'commercial', 'warehouse', 'house']) {
    // El portal rellena habitaciones también en locales: el dato existe y no significa nada.
    const { fila } = await comparar({ ...CASA, type, features: { bedrooms: 3, bathrooms: 1 } }, CASA);
    assert.equal(fila('Habitaciones')[0], modulosDe(type).habitaciones ? '3' : 'No aplica', type);
    assert.equal(fila('Baños')[0], modulosDe(type).banos ? '1' : 'No aplica', type);
  }
  assert.equal(modulosDe('lot').banos, false);
});

test('comparador: gana el mejor de la fila, si hay dos que comparar y no empatan', async () => {
  const con = (price: number, discount_pct: number | null) => ({ ...CASA, price, discount_pct, area_m2: 100 });
  const premios = async (...fichas: Ficha[]) => {
    const { tabla, fila } = await comparar(...fichas);
    return [fila('Precio').findIndex((c) => c.includes('El más bajo')), /class="premio"/.test(tabla), /La más grande/.test(tabla)];
  };
  assert.deepEqual(await premios(con(300e6, 28), con(200e6, 40), con(250e6, null)), [1, true, false], 'las tres miden lo mismo');
  assert.deepEqual(await premios(con(200e6, 28), con(200e6, 28)), [-1, false, false], 'empatan');
  assert.deepEqual(await premios(con(200e6, null), con(0, null)), [-1, false, false], 'solo se sabe uno');
  assert.deepEqual(await premios(con(200e6, -30), con(300e6, 2)), [0, false, false], 'ninguno pide menos que su sector');
});

test('comparador: en la regla van los que tienen con qué compararse, con su número', async () => {
  const { tabla } = await comparar({ ...CASA, discount_pct: 28.6 }, { ...CASA, discount_pct: null }, { ...CASA, discount_pct: -129 });
  assert.match(tabla, /aria-label="Frente al precio medio de su sector\. 1: 29% menos\. 3: 129% más\."/);
  assert.deepEqual([...tabla.matchAll(/class="regla-cual"[^>]*>(\d)</g)].map((m) => m[1]), ['1', '3']);
  assert.match(tabla, /Precio medio/);
  assert.doesNotMatch((await comparar(REMATE, REMATE)).tabla, /comparar-regla/, 'sin ninguno no hay regla');
});

test('comparador: un remate enseña postura, avalúo y audiencia, y no compite con los precios', async () => {
  const { columnas, fila } = await comparar(REMATE, { ...CASA, area_m2: 80, discount_pct: 20, crece_tier: 'oportunidad' });
  assert.equal(titulos(columnas)[0], 'Casa en Medellín');
  assert.deepEqual(fila('Precio'), ['$67,2 millones Postura mínima', '$300 millones']);
  assert.deepEqual(fila('Avalúo'), ['$96 millones', 'No aplica']);
  assert.deepEqual(fila('Audiencia'), ['14 de enero de 2027', 'No aplica']);
  for (const rotulo of ['Frente a su sector', 'Valoración', 'Precio por m²']) assert.equal(fila(rotulo)[0], 'No aplica', rotulo);
  assert.equal(fila('Área')[0], 'Sin dato');
  assert.equal((await comparar({ ...REMATE, auction_date: null }, CASA)).fila('Audiencia')[0], 'Por confirmar');
  assert.ok(!(await comparar(CASA, CASA)).filas.has('Audiencia'), 'sin remates, sus filas sobran');
});

test('comparador: con más de tres se elige cuáles, y no caben cuatro', async () => {
  const cuatro = ['cali', 'pasto', 'tunja', 'neiva'].map((city) => ({ ...CASA, city }));
  const { pagina, leer } = await comparar(...cuatro);
  const [elegir, dice] = [pagina.el('compare-picker'), pagina.el('compare-message')];
  const marcar = (n: number, checked: boolean) => {
    const target = { value: `portal:ficha-${n}`, checked };
    elegir.manejadores.change![0]!({ target });
    return target.checked;
  };
  assert.equal(elegir.hidden, false);
  assert.equal((await comparar(...cuatro.slice(1))).pagina.el('compare-picker').hidden, true);
  assert.equal(marcar(3, true), false, 'la casilla no se queda marcada');
  assert.match(dice.textContent, /Caben tres/);
  marcar(0, false);
  marcar(3, true);
  assert.deepEqual(titulos(leer().columnas), ['Casa en Pasto', 'Casa en Tunja', 'Casa en Neiva']);
  marcar(1, false);
  marcar(2, false);
  assert.equal(pagina.el('comparison').hidden, true);
  assert.match(dice.textContent, /al menos dos/);
});

test('comparador: con uno o ninguno guardado se dice qué falta', async () => {
  assert.match(textoDe((await comparar()).tabla), /Aún no has guardado inmuebles/);
  assert.match(textoDe((await comparar(CASA)).tabla), /Te falta uno para comparar/);
});

test('comparador: sin foto sale el recuadro sin foto, nunca una imagen rota, un cartel de remate ni la hoja del banco', async () => {
  const sin = [null, 'javascript:alert(1)', 'https://base.radar.example/storage/v1/object/public/inmuebles-pdf/placeholders/ai/house.png'];
  for (const image_url of sin) {
    const { columnas } = await comparar({ ...CASA, image_url }, CASA);
    assert.doesNotMatch(columnas[0]!, /<img/, String(image_url));
    assert.match(columnas[0]!, /El aviso no trae foto/);
  }
  const { columnas } = await comparar(
    { ...CASA, image_url: 'https://fotos.radar.example/casa.jpg' },
    { ...CASA, _kind: 'banco', source: 'bbva', image_url: 'https://base.radar.example/storage/v1/object/public/inmuebles-pdf/bbva/1.jpg' },
    { ...CASA, _kind: 'banco', source: 'aval', _foto_banco: '/img/banco/1', image_url: 'https://base.radar.example/storage/v1/object/public/inmuebles-pdf/aval/1.jpg' },
  );
  assert.match(columnas[0]!, /<img[^>]*src="https:\/\/fotos\.radar\.example\/casa\.jpg"/);
  assert.doesNotMatch(columnas[1]!, /<img|inmuebles-pdf/);
  assert.match(columnas[2]!, /<img[^>]*src="[^"]*\/img\/banco\/1"/);
  assert.doesNotMatch(columnas[2]!, /inmuebles-pdf/);
});

test('comparador: si la foto ya no existe, o la hoja del banco no traía, queda el recuadro sin foto', async () => {
  const { pagina } = await comparar({ ...CASA, image_url: 'https://fotos.radar.example/borrada.jpg' }, CASA);
  const imagen = (naturalWidth: number) => ({
    naturalWidth, matches: (s: string) => s === '[data-foto-de]', dataset: { fotoDe: 'banco', area: '80' }, outerHTML: '<img>',
  });
  const avisa = (que: 'load' | 'error', target: object) => { for (const f of pagina.el('comparison').manejadores[que] ?? []) f({ target }); };
  const [rota, hueco, foto] = [imagen(0), imagen(1), imagen(640)];
  avisa('error', rota);
  avisa('load', hueco);
  avisa('load', foto);
  for (const sinFoto of [rota, hueco]) assert.match(sinFoto.outerHTML, /El banco no envió foto/);
  assert.equal(foto.outerHTML, '<img>', 'una foto de verdad se queda');
});
