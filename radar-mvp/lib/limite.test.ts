import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as esperar } from 'node:timers/promises';
import { crearLimite } from './limite.js';

test('nunca hay más de las permitidas a la vez, y un hueco se ocupa en cuanto queda libre', async () => {
  const limite = crearLimite(2);
  const empezadas: string[] = [];
  let enMarcha = 0;
  let maximo = 0;
  const tarea = (nombre: string, ms: number) => limite(async () => {
    empezadas.push(nombre);
    enMarcha += 1;
    maximo = Math.max(maximo, enMarcha);
    await esperar(ms);
    enMarcha -= 1;
    return nombre;
  });

  const lenta = tarea('lenta', 60);
  const resto = Promise.all([tarea('b', 5), tarea('c', 5), tarea('d', 5)]);

  assert.deepEqual(await resto, ['b', 'c', 'd']);
  assert.equal(enMarcha, 1, 'las rápidas acaban sin esperar a la lenta');
  assert.equal(await lenta, 'lenta');
  assert.deepEqual(empezadas, ['lenta', 'b', 'c', 'd']);
  assert.equal(maximo, 2);
});

test('una que falla devuelve su error y deja el sitio libre', async () => {
  const limite = crearLimite(1);

  await assert.rejects(limite(async () => { throw new Error('se cayó'); }), /se cayó/);

  assert.equal(await limite(async () => 'sigue'), 'sigue');
});
