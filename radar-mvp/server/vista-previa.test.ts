/** Al pegar el enlace de una ficha en un chat sale lo que ya dice su tarjeta, y nada de lo que se guarda para quien la abre. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { metaDeUrl } from './seo.js';
import { metaDeEnlace, metaDeFicha } from './vista-previa.js';

const CASA = {
  id: '7', type: 'apartment', city: 'medellin', zone: 'laureles', price: 158_000_000, area_m2: 67, price_per_m2: 2_358_209, discount_pct: 59.9,
  crece_tier: 'oportunidad_fuerte', source: 'fincaraiz', address: 'Calle Secreta 1', source_url: 'https://portal.example/secreto',
  image_url: 'https://x.example/inmuebles-pdf/bbva/secreto.jpg', features: { description: 'texto secreto' },
};
const REMATE = {
  id: '9', property_type: 'house', city: 'medellin', minimum_bid: 67_200_000, minimum_bid_pct: 70, auction_date: '2027-01-16', cuota_parte: 50,
  defendant: 'Persona Secreta', case_number: 'secreto-1', court: 'Juzgado secreto', features: {},
};
const enlace = (qs: string) => new URLSearchParams(qs);

test('la vista previa de un inmueble dice qué es, cuánto piden y la diferencia', () => {
  const { title, description } = metaDeFicha('portal', CASA);
  assert.equal(title, 'Apartamento en Laureles, Medellín, $158 millones | Radar CRECE');
  assert.equal(description, '67 m². 60% menos que el precio medio de su sector. Mira la comparación y los costos en Radar CRECE.');
});

test('la de un remate dice la postura, la audiencia y si es solo una parte', () => {
  const { title, description } = metaDeFicha('remate', REMATE);
  assert.equal(title, 'Casa en Medellín, remate desde $67,2 millones | Radar CRECE');
  assert.match(description, /^Se remata solo el 50% del bien\. La postura mínima es el 70% del avalúo del juzgado\. Audiencia el 16 de enero de 2027\. Mira los datos del proceso y los costos/);
});

test('sin precio, área ni comparación no quedan huecos', () => {
  const { title, description } = metaDeFicha('banco', { id: '1', type: 'lot', city: 'cali', price: null, area_m2: null, discount_pct: null, features: {} });
  assert.equal(title, 'Lote en Cali | Radar CRECE');
  assert.equal(description, 'Mira la comparación y los costos en Radar CRECE.');
});

test('nunca sale la dirección, el expediente ni la hoja del banco', () => {
  for (const meta of [metaDeFicha('banco', CASA), metaDeFicha('remate', REMATE)]) assert.doesNotMatch(JSON.stringify(meta), /secret/i);
});

test('la dirección que se comparte es la de la ficha, y la canónica sigue siendo la del listado', async () => {
  const meta = await metaDeEnlace(enlace('tab=bancos&city=cali&kind=banco&id=7'), async () => CASA);
  assert.equal(meta.enlace, '/?kind=banco&id=7');
  assert.equal(meta.canonical, '/?tab=bancos&city=cali');
});

test('si la ficha no está o no se puede leer, la página sale con el título de siempre', async () => {
  const params = enlace('tab=bancos&city=cali&kind=banco&id=7');
  assert.deepEqual(await metaDeEnlace(params, async () => null), metaDeUrl(params));
  assert.deepEqual(await metaDeEnlace(params, async () => { throw new Error('base saturada'); }), metaDeUrl(params));
  const noLee = async () => assert.fail('no es una ficha: no hay nada que leer');
  await metaDeEnlace(enlace('tab=bancos&city=cali'), noLee);
  await metaDeEnlace(enlace('kind=otra&id=7'), noLee);
});

test('una base que no contesta no deja a nadie esperando la página', async () => {
  const despierto = setInterval(() => {}, 500); // el reloj del plazo no mantiene viva la prueba por sí solo
  const antes = Date.now();
  const params = enlace('kind=portal&id=7');
  assert.deepEqual(await metaDeEnlace(params, () => new Promise(() => {})), metaDeUrl(params));
  assert.ok(Date.now() - antes < 2_500);
  clearInterval(despierto);
});
