/**
 * `/ready` dice si el catálogo se puede leer.
 *
 * Contestaba lo mismo con la base caída que con todo en orden, así que el vigilante
 * daba por buena una web que abría y no enseñaba ni una ficha.
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test, type TestContext } from 'node:test';
import { DEFAULT_MONITOR_PROBES } from '../lib/production-monitor.js';

process.env.VERCEL = '1';
process.env.SUPABASE_URL = 'https://base-de-mentira.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'clave-de-mentira-para-las-pruebas';

const irDeVerdad = globalThis.fetch;
const conFichas = async () => Response.json([{ id: 'una-ficha' }]);
const vacia = async () => Response.json([]);
const caida = async () => Response.json({ message: 'service restricted' }, { status: 402 });
const muda = (_url: unknown, init?: RequestInit) => new Promise<Response>((_, cortar) => {
  init?.signal?.addEventListener('abort', () => cortar(init.signal?.reason));
});

/** El módulo recién cargado: recuerda la última lectura y no puede pasar de una prueba a otra. */
let carga = 0;
async function recienArrancado(base: (url: unknown, init?: RequestInit) => Promise<Response>) {
  let lecturas = 0;
  globalThis.fetch = ((url: unknown, init?: RequestInit) => { lecturas += 1; return base(url, init); }) as typeof fetch;
  const { estadoDelCatalogo } = await import(`./estado-catalogo.js?carga=${carga += 1}`) as typeof import('./estado-catalogo.js');
  return { estadoDelCatalogo, lecturas: () => lecturas };
}

/** Adelanta el reloj hasta que hay respuesta y dice cuánto habría tardado. */
async function cronometrar(t: TestContext, base: Parameters<typeof recienArrancado>[0]) {
  const { estadoDelCatalogo } = await recienArrancado(base);
  let estado = '';
  void estadoDelCatalogo().then((e) => { estado = e; });
  let ms = 0;
  for (; !estado && ms < 10_000; ms += 250) {
    t.mock.timers.tick(250);
    await new Promise((seguir) => { setImmediate(seguir); });
  }
  return { estado, ms };
}

test('distingue un catálogo que se lee de uno vacío y de uno que falla', async (t) => {
  t.mock.method(console, 'warn', () => {});
  assert.equal(await (await recienArrancado(conFichas)).estadoDelCatalogo(), 'accesible');
  assert.equal(await (await recienArrancado(vacia)).estadoDelCatalogo(), 'vacío');
  assert.equal(await (await recienArrancado(caida)).estadoDelCatalogo(), 'no responde');
});

// La base real va a tirones: una lectura de milisegundos ha llegado a tardar tres segundos.
test('un tirón de tres segundos no es una avería, y una base muda sí', async (t) => {
  t.mock.method(console, 'warn', () => {});
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const conTiron = () => new Promise<Response>((contestar) => {
    setTimeout(() => contestar(Response.json([{ id: 'una-ficha' }])), 3_000);
  });
  assert.equal((await cronometrar(t, conTiron)).estado, 'accesible');

  const { estado, ms } = await cronometrar(t, muda);
  assert.equal(estado, 'no responde');
  const leDaElVigilante = DEFAULT_MONITOR_PROBES.find((p) => p.path === '/ready')?.maxLatencyMs ?? 0;
  assert.ok(ms <= leDaElVigilante - 500, `el vigilante oye la causa y no un corte por lento (${ms} ms)`);
});

test('preguntar muchas veces cuesta una lectura, y un fallo no se queda recordado', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const sana = await recienArrancado(conFichas);
  await Promise.all([sana.estadoDelCatalogo(), sana.estadoDelCatalogo()]);
  await sana.estadoDelCatalogo();
  assert.equal(sana.lecturas(), 1);

  const averiada = await recienArrancado(caida);
  await averiada.estadoDelCatalogo();
  globalThis.fetch = conFichas as typeof fetch;
  assert.equal(await averiada.estadoDelCatalogo(), 'accesible', 'en cuanto vuelve, se nota');
});

test('con el catálogo caído /ready lo cuenta, pero no saca la web de servicio', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const { manejarPeticion } = await import('./index.js');
  const servidor = createServer(manejarPeticion);
  await new Promise<void>((listo) => { servidor.listen(0, '127.0.0.1', listo); });
  globalThis.fetch = caida as typeof fetch;

  try {
    const r = await irDeVerdad(`http://127.0.0.1:${(servidor.address() as AddressInfo).port}/ready`);
    const cuerpo = await r.json() as Record<string, unknown>;
    assert.equal(r.status, 200);
    assert.deepEqual([cuerpo.ok, cuerpo.status, cuerpo.catalogo], [true, 'ready', 'no responde']);
  } finally {
    globalThis.fetch = irDeVerdad;
    servidor.close();
    servidor.closeAllConnections();
  }
});
