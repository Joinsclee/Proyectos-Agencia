/** Tareas de mentira para `proceso-aparte.test.ts`: cada una acaba de una manera. */
import { spawn } from 'node:child_process';
import { renameSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { atenderEncargo, correrEnProcesoAparte } from '../proceso-aparte.js';

const [, , modo, testigo] = process.argv;

const TAREAS: Record<string, () => Promise<unknown>> = {
  bien: async () => ({ guardadas: 3 }),
  mal: async () => { throw new Error('el portal no contesta'); },
  fulminada: async () => { process.kill(process.pid, 'SIGKILL'); await new Promise(() => {}); },
  /** No termina, no hace caso cuando se le pide que pare y deja otro proceso abierto. */
  colgada: async () => {
    process.on('SIGTERM', () => {});
    const abierto = spawn('sleep', ['300'], { stdio: 'ignore' });
    writeFileSync(`${testigo}.tmp`, JSON.stringify([process.pid, abierto.pid]));
    renameSync(`${testigo}.tmp`, testigo); // aparece ya completo
    await new Promise(() => {});
  },
};

if (modo === 'planificador') {
  void correrEnProcesoAparte(fileURLToPath(import.meta.url), ['colgada', testigo], 60_000);
} else {
  void atenderEncargo(TAREAS[modo]);
}
