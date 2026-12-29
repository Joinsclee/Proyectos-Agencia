/**
 * De las dos copias de la sesión del portal, la del disco y la publicada, manda la última.
 *
 * El contenedor del cron baja la sesión una vez y la deja en su disco. Ganaba siempre
 * esa copia: alguien resolvía el captcha, publicaba la sesión nueva y el servidor seguía
 * entrando con la caducada hasta el siguiente despliegue.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, beforeEach, test } from 'node:test';

const AYER = new Date('2026-12-26T12:00:00.000Z');
const HOY = new Date('2026-12-27T12:00:00.000Z');

let publicada: { storage_state: { de: string }; actualizado_en: string } | null;
let laBaseFalla: boolean;

const base = createServer((_req, res) => {
  res.writeHead(laBaseFalla ? 500 : 200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(laBaseFalla ? { message: 'sin conexión' } : publicada ? [publicada] : []));
});
await new Promise<void>((listo) => { base.listen(0, '127.0.0.1', listo); });
process.env.SUPABASE_URL = `http://127.0.0.1:${(base.address() as AddressInfo).port}`;
process.env.SUPABASE_SERVICE_ROLE_KEY = 'x'.repeat(40);
const { asegurarSesionLocal } = await import('./sesion-scraper.js');

const carpeta = mkdtempSync(join(tmpdir(), 'radar-sesion-'));
const RUTA = join(carpeta, '_session', 'portal.json');
const enDisco = () => JSON.parse(readFileSync(RUTA, 'utf8')).de;

after(() => {
  rmSync(carpeta, { recursive: true, force: true });
  base.closeAllConnections();
  base.close();
});

/** Deja en disco la copia de una sesión, fechada. */
async function conCopiaEnDisco(fecha: Date): Promise<void> {
  publicada = { storage_state: { de: 'nadie' }, actualizado_en: fecha.toISOString() };
  await asegurarSesionLocal('portal', RUTA);
  writeFileSync(RUTA, JSON.stringify({ de: 'disco' }));
  utimesSync(RUTA, fecha, fecha);
}

beforeEach(() => {
  rmSync(join(carpeta, '_session'), { recursive: true, force: true });
  laBaseFalla = false;
  publicada = null;
});

test('una sesión recién publicada sustituye a la que quedó en el disco', async () => {
  await conCopiaEnDisco(AYER);
  publicada = { storage_state: { de: 'base' }, actualizado_en: HOY.toISOString() };

  assert.equal(await asegurarSesionLocal('portal', RUTA), 'base');

  assert.equal(enDisco(), 'base');
});

test('un inicio de sesión hecho en este equipo no lo pisa una publicada más vieja', async () => {
  await conCopiaEnDisco(HOY);
  publicada = { storage_state: { de: 'base' }, actualizado_en: AYER.toISOString() };

  assert.equal(await asegurarSesionLocal('portal', RUTA), 'disco');

  assert.equal(enDisco(), 'disco');
});

test('si la base no contesta se sigue con la del disco', async () => {
  await conCopiaEnDisco(AYER);
  laBaseFalla = true;

  assert.equal(await asegurarSesionLocal('portal', RUTA), 'disco');
});

test('sin sesión en ningún sitio, lo dice', async () => {
  assert.equal(await asegurarSesionLocal('portal', RUTA), 'ninguna');
});
