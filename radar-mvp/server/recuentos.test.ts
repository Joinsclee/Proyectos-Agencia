/**
 * Lo que recuerda la memoria de recuentos, y cuándo lo olvida.
 *
 * Lo que ve quien busca —que la lista no espere, que un filtro se cuente una vez para
 * todos, que no haya más de dos a la vez— se prueba en `portal-sin-espera.test.ts`.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Recuentos } from './recuentos.js';

const MINUTO = 60_000;

test('una cifra caducada se sirve mientras se vuelve a contar por detrás', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const recuentos = new Recuentos();
  await recuentos.sinEsperar('casas', async () => 31_208);

  t.mock.timers.tick(11 * MINUTO);
  let terminar!: (total: number) => void;
  const recuentoLento = new Promise<number>((resolver) => { terminar = resolver; });

  assert.equal(await recuentos.sinEsperar('casas', () => recuentoLento), 31_208);
  terminar(29_000);
  await recuentoLento;
  assert.equal(await recuentos.sinEsperar('casas', async () => 1), 29_000, 'y la siguiente visita ya trae la nueva');
});

test('si volver a contar falla se conserva lo último que se supo', async (t) => {
  t.mock.method(console, 'warn', () => {});
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const recuentos = new Recuentos();
  await recuentos.sinEsperar('casas', async () => 31_208);

  t.mock.timers.tick(11 * MINUTO);
  const falla = async (): Promise<number> => { throw new Error('se agotó el tiempo'); };

  assert.equal(await recuentos.sinEsperar('casas', falla), 31_208);
  assert.equal(await recuentos.sinEsperar('casas', falla), 31_208);
});

// Los filtros los escribe quien llama: alguien que pruebe precios al azar no puede
// llenar la memoria del servidor.
test('recuerda los quinientos filtros más recientes y olvida los demás', async () => {
  const recuentos = new Recuentos();
  let veces = 0;
  const contar = async () => { veces += 1; return veces; };

  for (let i = 0; i <= 500; i += 1) await recuentos.sinEsperar(`precio desde ${i}`, contar);
  assert.equal(veces, 501);

  await recuentos.sinEsperar('precio desde 500', contar);
  assert.equal(veces, 501, 'el más reciente sigue en memoria');
  await recuentos.sinEsperar('precio desde 0', contar);
  assert.equal(veces, 502, 'el más antiguo se olvidó y se vuelve a contar');
});
