/** El mapa de «Crea tu cuenta»: qué municipios se encienden y con qué cifras. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { haciaAbajo, mapaDeAvisos, oportunidadesEnElMapa, type OportunidadConPunto } from './mapa.js';

const puntos = (trazo: string) => trazo.match(/M\d+ \d+h0/g) ?? [];

test('están todos los municipios, y sin avisos no se enciende ninguno', () => {
  const mapa = mapaDeAvisos([], 0);
  assert.equal(mapa.encendidos, '');
  assert.ok(puntos(mapa.apagados).length > 1_080, 'algunos comparten punto, pero faltan demasiados');
  for (const punto of puntos(mapa.apagados)) {
    const [, x, y] = /M(\d+) (\d+)/.exec(punto)!.map(Number);
    assert.ok(x <= mapa.ancho && y <= mapa.alto, `${punto} cae fuera del dibujo`);
  }
});

test('una ciudad se enciende la escriban como la escriban, y cuenta una vez', () => {
  const uno = (...ciudades: string[]): ReturnType<typeof mapaDeAvisos> => mapaDeAvisos(ciudades, null);
  for (const formas of [
    ['bogota', 'Bogotá D.C.'], ['cucuta', 'San José de Cúcuta'], ['cartagena', 'Cartagena de Indias'], ['mariquita'], ['el retiro'], ['carmen de apicala'],
  ]) {
    assert.equal(puntos(uno(...formas).encendidos).length, 1, formas.join(' / '));
  }
  assert.equal(uno('medellin').encendidos, uno('Medellín').encendidos);
  const [cali = ''] = puntos(uno('cali').encendidos);
  assert.ok(!uno('cali').apagados.includes(cali), 'un punto no va en los dos colores');
});

test('una vereda o un barrio que no es municipio no enciende nada', () => {
  assert.equal(mapaDeAvisos(['abril 22', 'barrio san antonio de arando pasto', ''], null).encendidos, '');
});

test('las cifras se redondean siempre hacia abajo', () => {
  for (const [entero, dicho] of [[137_999, 137_000], [4_180, 4_100], [141, 140], [19, 19], [0, 0]]) assert.equal(haciaAbajo(entero), dicho);
  assert.equal(mapaDeAvisos(['cali'], null).avisos, null, 'sin contar no se dice una cifra');
});

const oportunidad = (cambios: Partial<OportunidadConPunto>): OportunidadConPunto => ({
  id: 'a', city: 'medellin', zone: 'laureles', type: 'apartment', price: 470_000_000, discount_pct: 41.6, lat: 6.2442, lng: -75.5812, ...cambios,
});

test('cada oportunidad es una luz, y ninguna dice dónde está el inmueble', () => {
  const muchas = Array.from({ length: 40 }, (_, i) => oportunidad({ id: `a${i}` }));
  const { luces } = oportunidadesEnElMapa(muchas);
  assert.equal(luces.length, 40);
  assert.ok(new Set(luces.map(String)).size > 30, 'salen repartidas, no una encima de otra');
  for (const [lng, lat] of luces) {
    assert.ok(lat >= 6.24 && lat <= 6.25 && lng >= -75.59 && lng <= -75.58, `${lat},${lng} se sale de su kilómetro`);
  }
  assert.deepEqual(oportunidadesEnElMapa(muchas).luces, luces, 'no se mueven de una visita a otra');
  assert.deepEqual(oportunidadesEnElMapa([oportunidad({ lat: null, lng: null }), oportunidad({ lat: 0, lng: 0 })]).luces, []);
});

test('el recorrido para una vez por ciudad, en la de mayor rebaja donde más hay, y empieza por las conocidas', () => {
  const { recorrido } = oportunidadesEnElMapa([
    oportunidad({ id: 'yopal', city: 'yopal', discount_pct: 54, lat: 5.33, lng: -72.39 }),
    oportunidad({ id: 'poca', discount_pct: 20 }), oportunidad({ id: 'mucha', discount_pct: 41.6 }),
    oportunidad({ id: 'sola', discount_pct: 58, lat: 6.35 }), oportunidad({ id: 'lote', type: 'lot', discount_pct: 60 }), oportunidad({ id: 'sin precio', price: null, discount_pct: 60 }),
    oportunidad({ id: 'cali', city: 'cali', zone: null, type: 'house', lat: 3.43, lng: -76.52 }),
  ]);
  assert.deepEqual(recorrido.map(({ titulo, precio, rebaja }) => [titulo, precio, rebaja]), [
    ['Apartamento en Laureles, Medellín', 470_000_000, 42], ['Casa en Cali', 470_000_000, 42], ['Apartamento en Laureles, Yopal', 470_000_000, 54],
  ]);
});

test('cada luz va a medio camino de otra oportunidad cercana, nunca en el sitio de ninguna de las dos', () => {
  // Dos inmuebles en la misma calle de la costa: al oeste, el mar.
  const una = oportunidad({ id: 'una', city: 'cartagena', lat: 10.4, lng: -75.55 });
  const otra = oportunidad({ id: 'otra', city: 'cartagena', lat: 10.41, lng: -75.55 });
  const { luces } = oportunidadesEnElMapa([una, otra]);
  assert.equal(luces.length, 2);
  for (const [lng, lat] of luces) {
    assert.equal(lng, -75.55, 'entre las dos, y no en el agua');
    assert.ok(lat >= 10.403 && lat <= 10.407, `${lat} casi señala una de las dos`);
  }
});

test('un municipio vecino no se lee como un sector, y las paradas son dentro de la ciudad', () => {
  const titulos = (...cuales: object[]) => oportunidadesEnElMapa(cuales.map((mas, i) => oportunidad({ id: `n${i}`, ...mas }))).recorrido.map((p) => p.titulo);
  assert.deepEqual(titulos({ zone: 'Envigado', lat: 6.17, lng: -75.58 }), ['Apartamento en Envigado']);
  // Granada también es un municipio, pero está lejos: aquí es el barrio de Cali.
  assert.deepEqual(titulos({ city: 'cali', zone: 'granada', lat: 3.459, lng: -76.533 }), ['Apartamento en Granada, Cali']);
  assert.deepEqual(titulos({ city: 'cartagena', zone: 'afueras', lat: 10.6, lng: -75.45 }), []);
});
