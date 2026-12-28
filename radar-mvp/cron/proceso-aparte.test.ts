/**
 * Un trabajo colgado se corta: él y todo lo que hubiera abierto.
 *
 * Aquí se arrancan procesos de verdad (`pruebas/tarea-de-prueba.ts`), porque lo que
 * se promete es que no quede ninguno vivo.
 */
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { correrEnProcesoAparte } from './proceso-aparte.js';

const TAREA = fileURLToPath(new URL('./pruebas/tarea-de-prueba.ts', import.meta.url));
const UN_MINUTO = 60_000;

const carpeta = mkdtempSync(join(tmpdir(), 'radar-proceso-'));
after(() => rmSync(carpeta, { recursive: true, force: true }));

async function esperarA(condicion: () => boolean, queEspera: string): Promise<void> {
  const limite = Date.now() + 15_000;
  while (!condicion()) {
    if (Date.now() > limite) assert.fail(`no llegó a pasar: ${queEspera}`);
    await new Promise((r) => { setTimeout(r, 25); });
  }
}

function vivo(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch { return false; }
}

/** La tarea colgada apunta aquí su número de proceso y el del proceso que abre. */
const pidsDe = (testigo: string): number[] => JSON.parse(readFileSync(testigo, 'utf8'));

test('lo que contesta la tarea llega entero', async () => {
  assert.deepEqual(await correrEnProcesoAparte(TAREA, ['bien'], UN_MINUTO), { guardadas: 3 });
});

test('si la tarea falla, llega su motivo', async () => {
  await assert.rejects(correrEnProcesoAparte(TAREA, ['mal'], UN_MINUTO), /el portal no contesta/);
});

test('una tarea colgada se corta a su plazo, con todo lo que hubiera abierto', async () => {
  const testigo = join(carpeta, 'colgada.json');

  // Con el equipo cargado puede vencer antes de que la tarea arranque: entonces no se ha probado nada.
  for (let plazo = 4_000; !existsSync(testigo) && plazo < UN_MINUTO; plazo *= 2) {
    await assert.rejects(correrEnProcesoAparte(TAREA, ['colgada', testigo], plazo, 200), /plazo/);
  }

  const pids = pidsDe(testigo);
  assert.equal(pids.length, 2);
  await esperarA(() => !pids.some(vivo), 'que murieran la tarea y lo que abrió');
});

test('si el proceso muere sin contestar, se sabe de qué', async () => {
  // Es lo que se ve cuando el sistema mata a quien agota la memoria.
  await assert.rejects(correrEnProcesoAparte(TAREA, ['fulminada'], UN_MINUTO), /SIGKILL/);
});

test('si el planificador muere, la tarea no sigue escribiendo por su cuenta', async () => {
  const testigo = join(carpeta, 'huerfana.json');
  const planificador = fork(TAREA, ['planificador', testigo]);
  await esperarA(() => existsSync(testigo), 'que arrancara la tarea');
  const pids = pidsDe(testigo);

  planificador.kill('SIGKILL');

  await esperarA(() => !pids.some(vivo), 'que murieran la tarea y lo que abrió');
});
