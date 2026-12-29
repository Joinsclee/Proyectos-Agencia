/** Dónde se pone una ficha en el mapa, y a quién se le dice cuánto. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { enMunicipio, enSector, puntoPropio, ubicacionDeFicha } from './ubicacion.js';

const LAURELES = { city: 'medellin', features: { lat: 6.24423, lng: -75.58117 } };

test('con la ficha abierta se ve el punto del aviso; cerrada, solo el kilómetro donde está', () => {
  assert.deepEqual(ubicacionDeFicha(LAURELES, true), { lat: 6.24423, lng: -75.58117, nivel: 'punto' });
  const cerrada = ubicacionDeFicha(LAURELES, false);
  assert.deepEqual(cerrada, { lat: 6.245, lng: -75.585, nivel: 'sector' });
  const otra = ubicacionDeFicha({ ...LAURELES, features: { lat: 6.2499, lng: -75.5899 } }, false);
  assert.deepEqual(otra, cerrada, 'dos inmuebles del mismo kilómetro no se distinguen');
});

test('sin punto se enseña el municipio, y sin municipio nada', () => {
  assert.equal(ubicacionDeFicha({ city: 'Bogotá D.C.' }, true)?.nivel, 'municipio');
  assert.equal(ubicacionDeFicha({ city: 'vereda la que sea', features: null }, true), null);
  const bogota = enMunicipio('bogota');
  assert.ok(bogota && Math.abs(bogota.lat - 4.65) < 0.05 && Math.abs(bogota.lng + 74.1) < 0.05);
  const isla = enMunicipio('san andres isla');
  assert.ok(isla && isla.lng < -81, 'San Andrés es la isla, no el de Santander');
});

test('un punto fuera de Colombia no es un punto', () => {
  for (const malo of [{ lat: 0, lng: 0 }, { lat: 6.2, lng: 75.5 }, { lat: '', lng: '' }, { lat: 'x', lng: -75 }, { lat: null, lng: -75 }, null, undefined]) {
    assert.equal(puntoPropio(malo), null, JSON.stringify(malo));
  }
  assert.deepEqual(puntoPropio({ lat: '6.2', lng: '-75.5' }), { lat: 6.2, lng: -75.5 });
});

test('un sector se sitúa con los avisos que dicen estar en él, y hacen falta tres', () => {
  const avisos = [6.241, 6.243, 6.9].map((lat) => ({ zone: 'Laureles', lat, lng: -75.591 }));
  assert.deepEqual(enSector('Barrio LAURELES', avisos), { lat: 6.245, lng: -75.595, nivel: 'sector' }, 'uno mal puesto no lo mueve');
  assert.equal(enSector('laureles', avisos.slice(1)), null, 'con dos se adivinaría de quién son');
  assert.equal(enSector('belen', avisos), null);
  assert.equal(enSector(null, avisos), null);
});
