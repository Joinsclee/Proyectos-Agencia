/**
 * Sin la lista de zonas no hay carga.
 *
 * Había una lista de repuesto con nueve zonas. Si la base no contestaba al empezar, la carga
 * leía esas nueve enteras, se daba por completa y contaba como desaparecido el resto del país.
 */
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { loadActiveZonas } from './zonas.js';

const fetchDeVerdad = globalThis.fetch;
afterEach(() => { globalThis.fetch = fetchDeVerdad; });
const laBaseContesta = (cuerpo: unknown, status = 200) => {
  globalThis.fetch = async () => new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } });
};

test('si la base no deja leer las zonas, la carga se para y lo dice', async () => {
  laBaseContesta({ message: 'permission denied' }, 403);

  await assert.rejects(loadActiveZonas(), /zonas.*permission denied/);
});

test('sin zonas activas no se lee ninguna', async () => {
  laBaseContesta([]);

  assert.deepEqual(await loadActiveZonas(), []);
});
