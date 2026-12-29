/**
 * Una ciudad escrita de dos maneras son dos ciudades para el Radar.
 *
 * FincaRaíz se leía dos veces para Floridablanca —una como «florida blanca»— y sus avisos
 * quedaban repartidos entre los dos nombres: quien filtraba por uno no veía los del otro.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeCity } from './types.js';

test('las formas mal escritas que llegan de los bancos y del portal acaban en el nombre de la ciudad', () => {
  const corregidas = ['Florida Blanca', 'Carmen de Viboral', 'CURRUMANÍ', 'Palermo  Vereda Oriente', 'Vereda Vanguardia'].map(normalizeCity);

  assert.deepEqual(corregidas, ['floridablanca', 'el carmen de viboral', 'curumani', 'palermo', 'villavicencio']);
});

test('las demás ciudades solo pierden tildes, mayúsculas y espacios de más', () => {
  assert.equal(normalizeCity('  El Carmen de  Bolívar '), 'el carmen de bolivar');
  assert.equal(normalizeCity('constructor'), 'constructor');
  assert.equal(normalizeCity(null), '');
});
