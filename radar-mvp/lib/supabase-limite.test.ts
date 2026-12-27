/**
 * Si la base no contesta, el Radar deja de esperar.
 *
 * `fetch` en Node aguanta cinco minutos a que llegue una respuesta, y el cliente
 * de Supabase repite las lecturas hasta cuatro veces: con la base muda, cada
 * visita dejaba una petición viva unos veinte minutos. Se acumulan, y lo que era
 * un problema de la base acaba siendo un Radar colgado entero.
 *
 * El «Supabase» de estas pruebas es un servidor que acepta la petición y calla.
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, beforeEach, test } from 'node:test';

const LIMITE_MS = 400;

let peticiones: string[] = [];
const muda = createServer((req, res) => {
  peticiones.push(req.url ?? '');
  // Una tabla empieza a contestar y se queda a la mitad; las demás, ni eso.
  if (req.url?.startsWith('/rest/v1/a_medias')) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.write('[{"id":');
  }
});
await new Promise<void>((listo) => { muda.listen(0, '127.0.0.1', listo); });

process.env.SUPABASE_URL = `http://127.0.0.1:${(muda.address() as AddressInfo).port}`;
process.env.SUPABASE_SERVICE_ROLE_KEY = 'x'.repeat(40);
process.env.RADAR_SUPABASE_LIMITE_MS = String(LIMITE_MS);
const { supabase, authClient } = await import('./supabase.js');
const { loginUser } = await import('../server/auth.js');

/** Espera como mucho `ms`: sin esto, una prueba que falla tardaría veinte minutos. */
async function cronometrar<T>(tarea: PromiseLike<T>, ms = 3_000): Promise<{ valor: T; tardo: number }> {
  const inicio = Date.now();
  let reloj: NodeJS.Timeout | undefined;
  const tope = new Promise<never>((_, rechazar) => {
    reloj = setTimeout(() => rechazar(new Error(`sigue esperando a los ${ms} ms`)), ms);
  });
  try {
    return { valor: await Promise.race([tarea, tope]), tardo: Date.now() - inicio };
  } finally {
    clearTimeout(reloj);
  }
}

beforeEach(() => { peticiones = []; });
after(() => {
  muda.closeAllConnections();
  muda.close();
});

test('una consulta a una base que no contesta termina con error y no se repite', async () => {
  const { valor } = await cronometrar(supabase.from('inmuebles').select('id'));

  assert.equal(valor.data, null);
  assert.match(valor.error?.message ?? '', /no respondió/);
  assert.equal(peticiones.length, 1, 'repetir contra una base saturada la hunde más');
});

test('una respuesta que se queda a la mitad también se corta', async () => {
  const { valor } = await cronometrar(supabase.from('a_medias').select('id'));

  assert.equal(valor.data, null);
  assert.ok(valor.error);
});

test('entrar y validar una sesión tampoco esperan sin fin', async () => {
  const entrada = await cronometrar(loginUser({ email: 'ana@ejemplo.co', password: 'una-clave-larga' }));
  assert.equal(entrada.valor.ok, false);
  assert.match(entrada.valor.error ?? '', /no está respondiendo/, 'no es culpa de la contraseña');

  const sesion = await cronometrar(authClient.auth.getUser('un.token.cualquiera'));
  assert.ok(sesion.valor.error);
});

test('una consulta que trae su propio límite, más corto, lo conserva', async () => {
  const { tardo } = await cronometrar(
    supabase.from('inmuebles').select('id').abortSignal(AbortSignal.timeout(50)),
  );

  assert.ok(tardo < LIMITE_MS, `tardó ${tardo} ms: se quedó con el límite general`);
});
