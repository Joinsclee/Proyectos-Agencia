import assert from 'node:assert/strict';
import { test } from 'node:test';
import { leerConTope } from './fetch-con-limite.js';

/** Sin `content-length`, como contesta un servidor que no quiere decir cuánto pesa. */
function aTrozos(cuantos: number): { respuesta: Response; leidos: () => number } {
  let leidos = 0;
  const cuerpo = new ReadableStream<Uint8Array>({
    pull(salida) {
      if (leidos === cuantos) { salida.close(); return; }
      leidos += 1;
      salida.enqueue(new Uint8Array(10).fill(leidos));
    },
  });
  return { respuesta: new Response(cuerpo), leidos: () => leidos };
}

test('lee entero lo que cabe', async () => {
  assert.deepEqual([...await leerConTope(aTrozos(2).respuesta, 20, 'la foto')], [...Array(10).fill(1), ...Array(10).fill(2)]);
  assert.equal((await leerConTope(new Response(null), 20, 'la foto')).length, 0);
});

test('corta en cuanto se pasa, sin bajarse el resto', async () => {
  const { respuesta, leidos } = aTrozos(1_000);
  await assert.rejects(leerConTope(respuesta, 25, 'la foto'), /la foto pesa demasiado/);
  assert.ok(leidos() < 10, `se bajó ${leidos()} trozos`);
});

test('si dice de entrada que pesa demasiado, ni empieza', async () => {
  const respuesta = new Response('x', { headers: { 'content-length': '26' } });
  await assert.rejects(leerConTope(respuesta, 25, 'la hoja'), /la hoja pesa demasiado/);
});
