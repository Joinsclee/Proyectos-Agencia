/**
 * La carga de los bancos no puede vaciar el catálogo por un fallo suyo.
 *
 * Encontrar fichas no es guardarlas. Con la base sin contestar, un banco veía sus
 * 200 fichas, no guardaba ninguna y, como «había encontrado algo», se daba de baja
 * a todas las que no se habían refrescado: precisamente las 200.
 *
 * La base es un servidor local que apunta qué se le pide.
 */
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, beforeEach, test } from 'node:test';
import type { ScrapingRunResult } from '../lib/types.js';

let llamadas: Array<{ funcion: string; datos: Record<string, unknown> }> = [];
/** Lo que queda por limpiar en la base; cada llamada borra una tanda. */
let porLimpiar = 0;
let limpiezaRota = false;
let bajasRotas = false;

async function cuerpoDe(req: IncomingMessage): Promise<Record<string, unknown>> {
  let crudo = '';
  for await (const trozo of req) crudo += trozo;
  return crudo ? JSON.parse(crudo) : {};
}

const base = createServer(async (req, res) => {
  const funcion = (req.url ?? '').split('/rpc/')[1] ?? '';
  const datos = await cuerpoDe(req);
  llamadas.push({ funcion, datos });
  const falla = (limpiezaRota && funcion === 'purgar_no_vistos') || (bajasRotas && funcion === 'mark_stale_inmuebles');
  res.writeHead(falla ? 500 : 200, { 'Content-Type': 'application/json' });
  if (falla) { res.end(JSON.stringify({ code: '57014', message: 'canceling statement due to statement timeout' })); return; }
  if (funcion !== 'purgar_no_vistos') { res.end(JSON.stringify([{ incremented: 0, deactivated: 0 }])); return; }
  const tanda = Math.min(porLimpiar, Number(datos.p_max));
  porLimpiar -= tanda;
  res.end(JSON.stringify(tanda));
});
await new Promise<void>((listo) => { base.listen(0, '127.0.0.1', listo); });

process.env.SUPABASE_URL = `http://127.0.0.1:${(base.address() as AddressInfo).port}`;
process.env.SUPABASE_SERVICE_ROLE_KEY = 'x'.repeat(40);
const { runAll } = await import('./orchestrator.js');
const { purgarNoVistos } = await import('../lib/supabase.js');

const banco = (name: string, found: number, inserted: number, incompleta = false) => ({
  name,
  run: async (): Promise<ScrapingRunResult> => ({ records_found: found, records_inserted: inserted, records_updated: 0, errors: [], incompleta }),
});
const conBajas = () => llamadas.filter((l) => l.funcion === 'mark_stale_inmuebles').map((l) => l.datos.p_source);

beforeEach(() => { llamadas = []; porLimpiar = 0; limpiezaRota = false; bajasRotas = false; });
after(() => {
  base.closeAllConnections();
  base.close();
});

test('un banco que encuentra fichas y no guarda ninguna no da de baja a nadie', async () => {
  const [resumen] = await runAll([banco('aval', 200, 0)]);

  assert.deepEqual(conBajas(), []);
  assert.equal(resumen.status, 'error');
});

test('un banco leído a medias tampoco: lo que falta no se sabe si desapareció', async () => {
  const [resumen] = await runAll([banco('davivienda', 30, 23)]);

  assert.deepEqual(conBajas(), []);
  assert.equal(resumen.incompleta, true, 'y el planificador tiene que enterarse');
});

test('si faltó por leer un boletín o una categoría, nadie se da de baja aunque el resto se guardara entero', async () => {
  const [resumen] = await runAll([banco('bbva', 118, 118, true)]);

  assert.deepEqual(conBajas(), []);
  assert.equal(resumen.status, 'partial');
});

test('un banco leído casi entero sí da de baja lo que ya no publica', async () => {
  const [resumen] = await runAll([banco('aval', 199, 191)]);

  assert.deepEqual(conBajas(), ['aval']);
  assert.equal(resumen.status, 'ok');
  assert.equal(resumen.incompleta, false);
});

test('si la base no deja dar de baja lo que el banco ya no publica, la carga queda a medias', async () => {
  bajasRotas = true;

  const [resumen] = await runAll([banco('aval', 199, 191)]);

  assert.deepEqual([resumen.status, resumen.incompleta], ['ok', true], 'lo que entró vale, y el planificador se entera');
});

test('la limpieza va por tandas hasta terminar, para no agotar el tiempo de la base', async () => {
  porLimpiar = 12_000;

  const borrados = await purgarNoVistos(45);

  assert.equal(borrados, 12_000);
  assert.equal(porLimpiar, 0);
  assert.ok(llamadas.length > 1, 'todo de una vez no cabe en el tiempo de una consulta');
});

test('si la limpieza falla, se ve en el resumen y no solo en el registro', async () => {
  limpiezaRota = true;

  const resumen = await runAll([banco('aval', 199, 191)]);

  assert.deepEqual(resumen.map((r) => [r.portal, r.status]), [['aval', 'ok'], ['limpieza', 'error']]);
});
