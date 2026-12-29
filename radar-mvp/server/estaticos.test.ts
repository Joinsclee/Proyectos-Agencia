/** Los archivos de `public/` comprimidos. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { comprimido } from './estaticos.js';

const LARGO = Buffer.from('const radar = 1;\n'.repeat(400));

test('el texto viaja comprimido, y una sola vez por contenido', () => {
  const uno = comprimido(LARGO, 'text/javascript; charset=utf-8', 'gzip, deflate, br');
  assert.ok(uno && uno.length < LARGO.length / 4);
  assert.deepEqual(gunzipSync(uno), LARGO);
  assert.equal(comprimido(Buffer.from(LARGO), 'text/javascript; charset=utf-8', 'gzip'), uno, 'el segundo sale de memoria');
});

test('va tal cual una foto, algo corto o lo que pide un cliente sin gzip', () => {
  assert.equal(comprimido(LARGO, 'image/jpeg', 'gzip'), null);
  assert.equal(comprimido(LARGO, 'video/mp4', 'gzip'), null);
  assert.equal(comprimido(Buffer.from('corto'), 'text/css', 'gzip'), null);
  assert.equal(comprimido(LARGO, 'text/css', undefined), null);
  assert.equal(comprimido(LARGO, 'text/css', 'br'), null);
});
