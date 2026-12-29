/**
 * Corre una tarea en un proceso propio y con un plazo que se cumple.
 *
 * Dentro del planificador, una petición colgada dejaba mudos a todos los trabajos y no
 * había forma de pararla: a una promesa no se la puede matar, a un proceso sí. Y si una
 * carga agota la memoria, cae ella y no el planificador.
 */
import { fork } from 'node:child_process';
import { createLogger } from '../lib/logger.js';

const log = createLogger('cron');

type Respuesta = { ok: true; resultado: unknown } | { ok: false; error: string };

/** Alcanza al proceso y a lo que haya abierto (los lectores de PDF), que comparte su grupo. */
function matarGrupo(pid: number | undefined, senal: 'SIGTERM' | 'SIGKILL'): void {
  if (!pid) return;
  try { process.kill(-pid, senal); } catch { /* ya no queda nadie */ }
}

const enMarcha = new Set<number>();

/** Corta de golpe las tareas en marcha: se usa al parar el planificador. */
export function matarEncargos(): void {
  enMarcha.forEach((pid) => matarGrupo(pid, 'SIGKILL'));
}

export function correrEnProcesoAparte(
  archivo: string,
  args: string[],
  plazoMs: number,
  graciaMs = 10_000,
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const hijo = fork(archivo, args, { detached: true });
    if (hijo.pid) enMarcha.add(hijo.pid);
    let respuesta: Respuesta | undefined;
    let vencido = false;
    let remate: NodeJS.Timeout | undefined;

    // Primero por las buenas: al recibir SIGTERM, Playwright cierra su navegador.
    const cortar = () => {
      matarGrupo(hijo.pid, 'SIGTERM');
      remate = setTimeout(() => matarGrupo(hijo.pid, 'SIGKILL'), graciaMs);
    };
    let reloj = setTimeout(() => { vencido = true; cortar(); }, plazoMs);
    const pararRelojes = () => { clearTimeout(reloj); clearTimeout(remate); };

    hijo.once('message', (r) => {
      respuesta = r as Respuesta;
      // Ya ha contestado: si no se cierra solo, no se le espera el plazo entero.
      clearTimeout(reloj);
      reloj = setTimeout(cortar, graciaMs);
    });
    hijo.once('error', (e) => { pararRelojes(); reject(e); });
    hijo.once('exit', () => {
      matarGrupo(hijo.pid, 'SIGKILL');
      if (hijo.pid) enMarcha.delete(hijo.pid);
    });
    // `close` y no `exit`: con `exit` puede quedar sin leer lo último que mandó.
    hijo.once('close', (codigo, senal) => {
      pararRelojes();
      if (respuesta?.ok) resolve(respuesta.resultado);
      else if (respuesta) reject(new Error(respuesta.error));
      else if (vencido) reject(new Error(`no terminó en su plazo (${Math.round(plazoMs / 6_000) / 10} min) y se cortó`));
      else reject(new Error(`el proceso terminó sin contestar (${senal ?? `código ${codigo}`})`));
    });
  });
}

/** La otra mitad: dentro del proceso hijo, corre la tarea y manda lo que haya dado. */
export async function atenderEncargo(tarea: () => Promise<unknown>): Promise<void> {
  // Sin planificador no queda quien lea el resultado ni quien haga cumplir el plazo.
  process.once('disconnect', () => { matarGrupo(process.pid, 'SIGKILL'); process.exit(1); });

  let respuesta: Respuesta;
  try {
    respuesta = { ok: true, resultado: await tarea() };
  } catch (e) {
    log.error('La tarea falló', e);
    respuesta = { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  process.send?.(respuesta, () => process.exit(0));
}
