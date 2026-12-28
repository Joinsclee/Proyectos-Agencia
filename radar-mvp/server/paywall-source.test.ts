/**
 * Guardia sobre el muro de pago, en sus DOS direcciones.
 *
 * El muro se rompió por las dos a la vez y ninguna prueba lo notó:
 *
 *  · Hacia fuera: el cliente pedía los listados sin la cabecera `Authorization`,
 *    así que el servidor —que decide con `planDe(getUserFromToken(...))`— veía
 *    `anonimo` para todo el mundo. Ningún suscriptor podía desbloquear nada por
 *    más que hubiera pagado.
 *  · Hacia dentro: `/api/property` devolvía la fila cruda sin mirar el plan, así
 *    que bastaba pedir por id una ficha que el listado sí bloqueaba para leer su
 *    dirección sin credencial ninguna.
 *
 * Las dos son de una línea y las dos se ven igual de bien en una revisión: por eso
 * la prueba mira el texto. Una petición a la que se le olvida la sesión compila,
 * responde 200 y solo se nota cuando un cliente que paga se queja.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';

const leer = (ruta: string) => readFile(new URL(`../${ruta}`, import.meta.url), 'utf8');

/** La línea donde se hace una petición, para no pelearse con los paréntesis anidados. */
async function lineaDePeticion(fragmento: string): Promise<string> {
  const app = await leer('server/public/app.js');
  const linea = app.split('\n').find((l) => l.includes(fragmento));
  assert.ok(linea, `no se encontró la petición que contiene ${fragmento}`);
  return linea;
}

/** Las dos formas de pedir algo con la sesión puesta. Con `fetch` a secas, a quien pagó se le contesta como a cualquiera. */
const CON_SESION = /(fetchConSesion|pedirJSON)\(/;

test('muro: los listados se piden identificándose', async () => {
  assert.match(
    await lineaDePeticion('`/api/${state.tab}?${qs}`'),
    CON_SESION,
    'el listado se pide sin sesión: un suscriptor se identificaría como anónimo',
  );
});

test('muro: las dos formas de pedir con sesión la mandan de verdad', async () => {
  // El resto de este archivo las da por buenas con ver el nombre. Lo que pasa cuando la sesión
  // caduca se prueba en `navegador-compartido.test.ts`.
  const [app, sesion] = await Promise.all([leer('server/public/app.js'), leer('server/public/sesion.js')]);
  const mandadas: unknown[] = [];
  const contexto = vm.createContext({
    atob, AbortController, setTimeout() {}, addEventListener() {},
    localStorage: { getItem: (clave: string) => (clave === 'radar_token' ? 'la-sesion' : null), setItem() {}, removeItem() {} },
    fetch: async (_: string, { headers }: { headers: Record<string, string> }) => {
      mandadas.push(headers.Authorization);
      return Response.json({ plan: 'suscrito' });
    },
  });
  const formas = app.slice(app.indexOf('const fetchConSesion'), app.indexOf('async function initAuth'));
  vm.runInContext(`window = globalThis;\n${sesion}\n${formas}`, contexto);

  await vm.runInContext("Promise.all([fetchConSesion('/api/portal'), pedirJSON('/api/portal')])", contexto);

  assert.deepEqual(mandadas, ['Bearer la-sesion', 'Bearer la-sesion']);
});

test('muro: la ficha individual se pide identificándose', async () => {
  assert.match(
    await lineaDePeticion('`/api/property?kind='),
    CON_SESION,
    'la ficha se pide sin identificarse: a un suscriptor se le abriría bloqueada',
  );
});

test('muro: el análisis con IA se pide identificándose', async () => {
  // El servidor solo lo entrega a quien tiene la ficha abierta. Pedido sin sesión,
  // a quien ya pagó le contestaría que le falta crear una cuenta.
  const linea = await lineaDePeticion("'/api/analyze'");
  assert.match(linea, /fetchConSesion\(/, 'el análisis se pide sin identificarse');
});

test('muro: /api/property aplica el plan antes de responder', async () => {
  // Se comprueba la cadena, no la expresión exacta: identificar a quien pregunta
  // → derivar su plan → redactar antes de enviar. Cualquier refactor puede
  // reescribir la forma, pero no puede saltarse ninguno de los tres pasos.
  const index = await leer('server/index.ts');
  const bloque = index.slice(index.indexOf("path === '/api/property'"));
  const handler = bloque.slice(0, bloque.indexOf('/api/portal'));
  assert.match(handler, /getUserFromToken\(bearer\(req\)\)/, 'no identifica a quien pregunta');
  assert.match(handler, /planDe\(/, 'no deriva el plan');
  assert.match(handler, /redactar\(/, 'no redacta la fila antes de enviarla');
});

test('muro: la portada se pide identificándose', async () => {
  assert.match(
    await lineaDePeticion("'/api/home'"),
    CON_SESION,
    'la portada se pide sin identificarse: un suscriptor vería sus propios destacados bloqueados',
  );
});

test('muro: /api/home aplica el plan antes de responder', async () => {
  // La portada es la pantalla MÁS visitada y la única que nadie pidió: si alguna
  // ruta va a devolver filas crudas por descuido, será esta. Misma cadena que en
  // `/api/property`: identificar → derivar el plan → redactar antes de enviar.
  const index = await leer('server/index.ts');
  const bloque = index.slice(index.indexOf("path === '/api/home'"));
  const handler = bloque.slice(0, bloque.indexOf("path === '/api/facets'"));
  assert.match(handler, /getUserFromToken\(bearer\(req\)\)/, 'no identifica a quien pregunta');
  assert.match(handler, /planDe\(/, 'no deriva el plan');
  assert.match(handler, /redactarMixta\(/, 'no redacta las fichas destacadas antes de enviarlas');
});

test('muro: la portada nunca pide a la base lo que no puede entregar', async () => {
  // Defensa en profundidad: el muro lo aplica `redactarMixta`, pero la proyección
  // de la portada ni siquiera trae dirección, descripción ni enlace a la fuente.
  // Una ruta que no pide el dato no puede filtrarlo por descuido.
  const queries = await leer('server/queries.ts');
  const proyeccion = queries.slice(
    queries.indexOf('const COLS_DESTACADOS ='),
    queries.indexOf('const POOL_PORTAL'),
  );
  for (const prohibido of ['address', 'description', 'source_url', 'court_email', 'features->lat']) {
    assert.doesNotMatch(
      proyeccion,
      new RegExp(prohibido.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
      `la portada está trayendo ${prohibido} de la base`,
    );
  }
});

test('muro: los listados siguen redactando en el servidor', async () => {
  // El filtrado tiene que ocurrir ANTES de que la fila salga del servidor: si se
  // hiciera en el navegador, los datos viajarían igual y bastaría abrir las
  // herramientas de desarrollo. Ya pasó una vez.
  const index = await leer('server/index.ts');
  assert.match(index, /redactarLista\(r\.data as any\[\], plan/);
});
