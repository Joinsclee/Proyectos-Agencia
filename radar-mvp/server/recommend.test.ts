/**
 * La imagen de una sugerencia. Sale en fichas que cualquiera puede abrir, así que
 * la hoja del banco no puede ir en ella ni cuando el inmueble sugerido es de pago
 * ni cuando no lo es.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { imagenDeSugerencia } from './recommend.js';

const HOJA = 'https://base.radar.example/storage/v1/object/public/inmuebles-pdf/aval/7.jpg';
const FOTO = 'https://fotos.radar.example/casa.jpg';

test('sugerencia: usa la primera imagen que no sea la hoja del banco', () => {
  assert.equal(imagenDeSugerencia({ image_url: HOJA, features: { images: [HOJA, FOTO] } }), FOTO);
  assert.equal(imagenDeSugerencia({ image_url: null, features: { images: [{ image: HOJA }, { url: FOTO }] } }), FOTO);
  assert.equal(imagenDeSugerencia({ image_url: FOTO, features: {} }), FOTO);
});

test('sugerencia: si solo hay hoja, va la foto recortada de ella', () => {
  assert.equal(imagenDeSugerencia({ id: 'a-1', image_url: HOJA, features: { images: [HOJA] } }), '/img/banco/a-1');
});

test('sugerencia: sin saber de qué inmueble es la hoja, va sin imagen', () => {
  assert.equal(imagenDeSugerencia({ image_url: HOJA, features: { images: [HOJA] } }), null);
  assert.equal(imagenDeSugerencia({ image_url: HOJA, features: null }), null);
});
