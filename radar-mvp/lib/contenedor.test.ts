/**
 * La imagen del planificador y lo que no puede entrar en ninguna imagen.
 *
 * Sin Docker no se puede construir, así que aquí se leen los dos archivos y se ejecuta la
 * comprobación de salud tal como la lanzaría el contenedor.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const leer = (archivo: string): string => readFileSync(new URL(`../${archivo}`, import.meta.url), 'utf8');
const DOCKERFILE = leer('Dockerfile.cron');

test('el planificador corre sin root y con Node directamente, para que le lleguen las señales', () => {
  assert.match(DOCKERFILE, /^USER node$/m);
  assert.match(DOCKERFILE, /^CMD \["node", "--import", "tsx", "cron\/scheduler\.ts"\]$/m);
});

test('la comprobación de salud pasa con un latido reciente y falla sin él', () => {
  const orden = /^HEALTHCHECK[^\n]*\\\n\s*CMD node -e "(.+)"$/m.exec(DOCKERFILE)?.[1];
  assert.ok(orden, 'sin comprobación de salud');
  const carpeta = mkdtempSync(join(tmpdir(), 'radar-salud-'));
  const salud = () => spawnSync(process.execPath, ['-e', orden], { env: { TMPDIR: carpeta } }).status;
  const latido = join(carpeta, 'radar-cron.latido');
  try {
    assert.equal(salud(), 1, 'sin latido');
    writeFileSync(latido, '');
    assert.equal(salud(), 0, 'latido reciente');
    const viejo = new Date(Date.now() - 10 * 60_000);
    utimesSync(latido, viejo, viejo);
    assert.equal(salud(), 1, 'latido de hace diez minutos');
  } finally {
    rmSync(carpeta, { recursive: true, force: true });
  }
});

test('a la imagen no entran copias, SQL de datos ni sesiones', () => {
  const excluidos = leer('.dockerignore').split('\n');

  for (const patron of [
    'Backup', '**/*.backup.gz', '**/*.dump', '**/*.dump.manifest.json',
    'scripts/restaurar-base/0[24]-datos-*.sql', 'scripts/restaurar-base/04-inmuebles-*.sql', 'scripts/restaurar-base/piezas',
    '_session', '**/*.session.json', '**/storage-state-*.json',
  ]) {
    assert.ok(excluidos.includes(patron), `falta ${patron}`);
  }
});
