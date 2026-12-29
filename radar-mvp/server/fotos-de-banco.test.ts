import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearFotosDeBanco, hojaPermitida, PIXEL_SIN_FOTO, type Origen } from './fotos-de-banco.js';

const ID = '11111111-1111-4111-8111-111111111111';
const ORIGEN: Origen = { hoja: 'https://base.example/storage/v1/object/public/inmuebles-pdf/bbva/1.jpg', banco: 'bbva' };
const FOTO = Buffer.from('una foto');

function montar(cambios: Partial<Parameters<typeof crearFotosDeBanco>[0]> = {}) {
  const visto = { consultas: 0, descargas: 0, avisos: [] as string[] };
  let ahora = 1_000_000;
  const pedir = crearFotosDeBanco({
    buscar: async () => { visto.consultas += 1; return ORIGEN; },
    descargar: async () => { visto.descargas += 1; return Buffer.from('una hoja'); },
    recortar: async () => FOTO,
    avisar: (texto) => { visto.avisos.push(texto); },
    ahora: () => ahora,
    ...cambios,
  });
  return { pedir, visto, pasan: (ms: number) => { ahora += ms; } };
}

test('foto de banco: la hoja se baja una sola vez aunque la pidan veinte tarjetas a la vez', async () => {
  const { pedir, visto, pasan } = montar();
  const todas = await Promise.all(Array.from({ length: 20 }, () => pedir(ID)));
  assert.ok(todas.every((r) => r.estado === 'foto' && r.foto === FOTO));
  assert.equal(visto.descargas, 1);
  assert.equal(visto.consultas, 1);
  pasan(24 * 60 * 60_000);
  await pedir(ID);
  assert.equal(visto.descargas, 1, 'la cuota de la base es justa: no se vuelve a bajar');
  assert.equal(visto.consultas, 2, 'pero sí se comprueba que el inmueble siga publicado');
});

test('foto de banco: un inmueble retirado deja de dar su foto', async () => {
  let publicado = true;
  const { pedir, pasan } = montar({ buscar: async () => (publicado ? ORIGEN : null) });
  assert.equal((await pedir(ID)).estado, 'foto');
  publicado = false;
  pasan(60 * 60_000);
  assert.equal((await pedir(ID)).estado, 'no-existe');
});

test('foto de banco: una dirección que no es un identificador no llega a la base', async () => {
  const { pedir, visto } = montar();
  for (const raro of ['', '1', '../../etc/passwd', `${ID}x`, `${ID}/..`]) assert.equal((await pedir(raro)).estado, 'no-existe');
  assert.equal(visto.consultas, 0);
});

test('foto de banco: sin foto se dice, y no se vuelve a buscar', async () => {
  const { pedir, visto } = montar({ recortar: async () => null });
  assert.equal((await pedir(ID)).estado, 'sin-foto');
  assert.equal((await pedir(ID)).estado, 'sin-foto');
  assert.equal(visto.descargas, 1);
  assert.deepEqual(visto.avisos, [], 'una hoja sin foto es normal: no es un fallo');
});

test('foto de banco: si la descarga falla se avisa, no se insiste enseguida y luego se reintenta', async () => {
  let intentos = 0;
  const { pedir, visto, pasan } = montar({
    descargar: async () => { intentos += 1; if (intentos === 1) throw new Error('el almacén respondió 503'); return Buffer.from('x'); },
  });
  assert.equal((await pedir(ID)).estado, 'fallo');
  assert.equal((await pedir(ID)).estado, 'fallo');
  assert.equal(intentos, 1, 'con el almacén caído, cada visita lo golpearía otra vez');
  assert.match(visto.avisos.join(), /503/);
  pasan(11 * 60_000);
  assert.equal((await pedir(ID)).estado, 'foto');
});

test('foto de banco: si la base no contesta, el fallo sube y no se confunde con «no existe»', async () => {
  const { pedir } = montar({ buscar: async () => { throw new Error('sin base'); } });
  await assert.rejects(pedir(ID), /sin base/);
  await assert.rejects(pedir(ID), /sin base/);
});

test('foto de banco: no se recortan más de tres hojas a la vez', async () => {
  let dentro = 0; let maximo = 0;
  const { pedir } = montar({
    buscar: async (id) => ({ ...ORIGEN, hoja: `${ORIGEN.hoja}?${id}` }),
    recortar: async () => { dentro += 1; maximo = Math.max(maximo, dentro); await new Promise((r) => setTimeout(r, 2)); dentro -= 1; return FOTO; },
  });
  const ids = Array.from({ length: 24 }, (_, i) => `${ID.slice(0, -2)}${String(i).padStart(2, '0')}`);
  assert.ok((await Promise.all(ids.map(pedir))).every((r) => r.estado === 'foto'));
  assert.ok(maximo <= 3, `llegó a haber ${maximo}`);
});

test('foto de banco: solo se bajan hojas de nuestro almacén, y solo de los bancos que las mandan', () => {
  const almacen = 'https://base.example/storage/v1/object/public/inmuebles-pdf';
  assert.deepEqual(hojaPermitida(`${almacen}/bbva/1.jpg`, almacen), { hoja: `${almacen}/bbva/1.jpg`, banco: 'bbva' });
  assert.equal(hojaPermitida(`${almacen}/aval/BO-1.jpg`, almacen)?.banco, 'aval');
  for (const no of [
    null, undefined, '', 7,
    `${almacen}/placeholders/ai/house.png`,
    `${almacen}/otro/1.jpg`,
    `${almacen}/bbva/../../secreto/1.jpg`,
    'https://otro.example/storage/v1/object/public/inmuebles-pdf/bbva/1.jpg',
    'http://169.254.169.254/inmuebles-pdf/bbva/1.jpg',
  ]) assert.equal(hojaPermitida(no, almacen), null, String(no));
});

test('foto de banco: la respuesta sin foto es una imagen de un punto, que no da error en la página', () => {
  assert.equal(PIXEL_SIN_FOTO.subarray(0, 3).toString('latin1'), 'GIF');
  assert.deepEqual([PIXEL_SIN_FOTO.readUInt16LE(6), PIXEL_SIN_FOTO.readUInt16LE(8)], [1, 1]);
});
