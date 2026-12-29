/**
 * Peticiones que la pantalla nunca hace, pero que cualquiera puede mandar.
 *
 * Se prueba el servidor por dentro (`VERCEL=1` lo importa sin abrir puerto ni
 * precalentar nada) y con una base de mentira que apunta cada consulta que recibe.
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { PassThrough } from 'node:stream';
import { after, before, test } from 'node:test';

process.env.VERCEL = '1';
process.env.SUPABASE_URL = 'https://base-de-mentira.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'clave-de-mentira-para-las-pruebas';

const { manejarPeticion, readJsonBody } = await import('./index.js');

const irDeVerdad = globalThis.fetch;
const servidor = createServer(manejarPeticion);
let radar = '';
let consultas: string[] = [];

before(async () => {
  await new Promise<void>((listo) => { servidor.listen(0, '127.0.0.1', listo); });
  radar = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    if (String(url).startsWith(radar)) return irDeVerdad(url, init);
    consultas = [...consultas, String(url)];
    return Response.json([]);
  }) as typeof fetch;
});
after(() => { globalThis.fetch = irDeVerdad; servidor.close(); });

// Cada nombre inventado era una consulta de 8.000 filas y una entrada más en la
// memoria de ciudades, que no se vacía nunca.
test('una fuente de filtros que no existe se rechaza sin preguntarle nada a la base', async () => {
  consultas = [];

  const r = await fetch(`${radar}/api/facets?source=loquesea`);

  assert.equal(r.status, 400);
  assert.deepEqual(consultas, []);
});

test('las cuatro fuentes de verdad, y ninguna, siguen contestando', async () => {
  for (const pregunta of ['?source=portal', '?source=bancos', '?source=remates', '?source=todas', '']) {
    const r = await fetch(`${radar}/api/facets${pregunta}`);
    assert.equal(r.status, 200, pregunta);
    await r.text();
  }
});

test('una letra con tilde o una ñ partida entre dos paquetes llega entera', async () => {
  const cuerpo = Buffer.from(JSON.stringify({ nombre: 'Peñón de Guatapé' }));
  const mitadDeLaEnie = cuerpo.indexOf(Buffer.from('ñ')) + 1;
  const peticion = new PassThrough();

  const leido = readJsonBody(peticion as never);
  peticion.write(cuerpo.subarray(0, mitadDeLaEnie));
  await new Promise((seguir) => { setImmediate(seguir); });
  peticion.end(cuerpo.subarray(mitadDeLaEnie));

  assert.deepEqual(await leido, { nombre: 'Peñón de Guatapé' });
});
