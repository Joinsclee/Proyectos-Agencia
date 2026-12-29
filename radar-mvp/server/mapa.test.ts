/** El mapa de «Crea tu cuenta»: qué municipios se encienden y con qué cifras. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { haciaAbajo, mapaDeAvisos } from './mapa.js';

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
