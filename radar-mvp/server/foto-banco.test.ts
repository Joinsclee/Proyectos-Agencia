import { test } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { recortarFoto, type BancoConHoja } from './foto-banco.js';
import { hojaInventada, TINTA, type ModeloDeHoja } from './demo/hojas-de-muestra.js';

const AZUL = [1, 3, 5].map((i) => parseInt(TINTA.slice(i, i + 2), 16));

/** Qué parte del recorte lleva el color de lo impreso, y qué parte es papel. */
async function mirar(foto: Buffer) {
  const { data, info } = await sharp(foto).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let tinta = 0; let papel = 0;
  for (let i = 0; i < data.length; i += info.channels) {
    if (AZUL.every((c, k) => Math.abs(data[i + k] - c) < 40)) tinta += 1;
    if (data[i] > 243 && data[i + 1] > 243 && data[i + 2] > 243) papel += 1;
  }
  const total = info.width * info.height;
  return { ancho: info.width, alto: info.height, tinta: tinta / total, papel: papel / total, data, info };
}
const recorte = async (banco: BancoConHoja, modelo: ModeloDeHoja) => recortarFoto(await hojaInventada(banco, modelo), banco);

for (const [banco, modelo] of [['bbva', 'una'], ['bbva', 'pequenas'], ['aval', 'una'], ['aval', 'dos']] as const) {
  test(`foto de ${banco} (${modelo}): sale la foto y nada de lo impreso alrededor`, async () => {
    const foto = await recorte(banco, modelo);
    assert.ok(foto, 'la hoja trae foto y no se encontró');
    const visto = await mirar(foto);
    assert.equal(visto.tinta, 0, 'se coló texto, precio o una etiqueta de la hoja');
    assert.ok(visto.papel < 0.01, `queda papel alrededor: ${(visto.papel * 100).toFixed(1)}%`);
    assert.ok(visto.ancho >= 200 && visto.alto >= 100, `${visto.ancho}×${visto.alto} es demasiado pequeña`);
  });
}

test('foto de aval: de dos fotos pegadas se enseña una sola', async () => {
  const { data, info } = await mirar((await recorte('aval', 'dos'))!);
  // La esquina de arriba es fondo en las dos: si son distintas, el recorte cruza la junta.
  const punto = (x: number) => [...data.subarray((3 * info.width + x) * info.channels, (3 * info.width + x) * info.channels + 3)];
  const [izquierda, derecha] = [punto(3), punto(info.width - 4)];
  assert.ok(izquierda.every((c, k) => Math.abs(c - derecha[k]) < 30), `${izquierda} y ${derecha}: son dos fotos`);
});

for (const banco of ['bbva', 'aval'] as const) {
  test(`foto de ${banco}: sin foto, o con un recuadro de un solo color, no se publica nada`, async () => {
    assert.equal(await recorte(banco, 'sin-foto'), null);
    assert.equal(await recorte(banco, 'recuadro-plano'), null);
  });
}

test('foto de banco: la hoja de otro banco no se recorta a ciegas', async () => {
  // Una hoja sin foto en la que el texto cae donde el otro banco pone la suya.
  assert.equal(await recortarFoto(await hojaInventada('bbva', 'sin-foto'), 'aval'), null);
  assert.equal(await recortarFoto(await hojaInventada('aval', 'sin-foto'), 'bbva'), null);
});

test('foto de banco: algo que no es una imagen falla en vez de dar una foto', async () => {
  await assert.rejects(recortarFoto(Buffer.from('<html>no encontrado</html>'), 'bbva'));
});
