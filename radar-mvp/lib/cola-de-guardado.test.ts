/**
 * Descargar mientras se guarda, sin perder grupos por el camino.
 *
 * El 29 de diciembre de 2026 la base dejó de contestar cinco minutos y se perdieron doce
 * grupos, unos 2.500 avisos: cada uno se intentaba una vez y la carga quedaba como buena.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as esperar } from 'node:timers/promises';
import { crearColaDeGuardado, type ResultadoDeGuardado } from './cola-de-guardado.js';

const bien = (grupo: unknown[]): ResultadoDeGuardado => ({ inserted: grupo.length, errors: [] });
const CAIDA: ResultadoDeGuardado = { inserted: 0, errors: [{ index: -1, message: 'Supabase no respondió en 40 s' }] };
const SIN_PAUSAS = { pausasMs: [0, 0], pendientesMaximo: 2, rondasPerdidasMaximo: 9 };

test('guarda de uno en uno y suma lo guardado y los avisos rechazados', async () => {
  let aLaVez = 0;
  let maximo = 0;
  const cola = crearColaDeGuardado<number>(async (grupo) => {
    aLaVez += 1;
    maximo = Math.max(maximo, aLaVez);
    await esperar(2);
    aLaVez -= 1;
    return { inserted: grupo.length - 1, errors: [{ index: 0, message: 'area_m2: Number must be greater than 0' }] };
  }, SIN_PAUSAS);

  cola.meter([1, 2, 3]);
  cola.meter([4, 5]);
  const final = await cola.terminar();

  assert.equal(maximo, 1);
  assert.deepEqual([final.guardados, final.errores.length, final.perdidos], [3, 2, 0]);
});

test('un grupo que tropieza se repite hasta que entra', async () => {
  const intentos = [CAIDA, CAIDA];
  const cola = crearColaDeGuardado<number>(async (grupo) => intentos.shift() ?? bien(grupo), SIN_PAUSAS);

  cola.meter([1, 2]);
  const final = await cola.terminar();

  assert.deepEqual([final.guardados, final.errores, final.perdidos], [2, [], 0]);
});

test('el que no entra a la primera ronda tiene otra al final, cuando la base ya ha podido volver', async () => {
  let caida = true;
  const guardados: number[][] = [];
  const cola = crearColaDeGuardado<number>(async (grupo) => {
    if (caida && grupo[0] === 1) return CAIDA;
    guardados.push(grupo);
    if (grupo[0] === 2) caida = false;
    return bien(grupo);
  }, SIN_PAUSAS);

  cola.meter([1]);
  cola.meter([2]);
  const final = await cola.terminar();

  assert.deepEqual(guardados, [[2], [1]]);
  assert.equal(final.perdidos, 0);
});

test('si no entra nunca, se cuenta como perdido y se dice cuántos avisos llevaba', async () => {
  const cola = crearColaDeGuardado<number>(async (grupo) => (grupo[0] === 1 ? CAIDA : bien(grupo)), SIN_PAUSAS);

  cola.meter([1, 2, 3]);
  cola.meter([4]);
  const final = await cola.terminar();

  assert.deepEqual([final.guardados, final.perdidos], [1, 1]);
  assert.deepEqual(final.errores, [{ index: -1, message: 'grupo de 3 avisos sin guardar: Supabase no respondió en 40 s' }]);
});

test('guardar que lanza cuenta como tropiezo, no tumba la carga', async () => {
  let veces = 0;
  const cola = crearColaDeGuardado<number>(async (grupo) => {
    veces += 1;
    if (veces === 1) throw new Error('fetch failed');
    return bien(grupo);
  }, SIN_PAUSAS);

  cola.meter([1]);

  assert.equal((await cola.terminar()).guardados, 1);
});

test('con la base atascada, la descarga espera en vez de acumular avisos en memoria', async () => {
  let soltar = () => {};
  const cola = crearColaDeGuardado<number>(async (grupo) => {
    await new Promise<void>((listo) => { soltar = listo; });
    return bien(grupo);
  }, SIN_PAUSAS);
  let conSitio = false;

  cola.meter([1]);
  cola.meter([2]);
  const espera = cola.sitio().then(() => { conSitio = true; });
  await esperar(5);
  assert.equal(conSitio, false, 'dos pendientes es el máximo');

  soltar();
  await espera;
  assert.equal(conSitio, true);
  await esperar(1);
  soltar();
  await cola.terminar();
});

test('si no entra ningún grupo se rinde: seguir descargando no serviría de nada', async () => {
  let intentos = 0;
  const cola = crearColaDeGuardado<number>(async () => { intentos += 1; return CAIDA; }, { ...SIN_PAUSAS, rondasPerdidasMaximo: 2 });

  for (let n = 0; n < 5; n += 1) cola.meter([n]);

  await assert.rejects(cola.sitio(), /la base no deja guardar: Supabase no respondió en 40 s/);
  assert.equal(intentos, 6, 'dos grupos, tres intentos cada uno; los demás ya no se prueban');
});

test('un grupo que entra vuelve a poner la cuenta a cero', async () => {
  const cola = crearColaDeGuardado<number>(async (grupo) => (grupo[0]! % 2 ? CAIDA : bien(grupo)), { ...SIN_PAUSAS, rondasPerdidasMaximo: 2 });

  for (let n = 1; n <= 6; n += 1) cola.meter([n]);
  await cola.sitio();

  assert.equal((await cola.terminar()).perdidos, 3);
});
