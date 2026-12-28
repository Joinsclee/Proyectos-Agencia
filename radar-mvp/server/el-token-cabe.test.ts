/**
 * Quien más usa el Radar no se puede quedar fuera por usarlo.
 *
 * Supabase mete los metadatos de la cuenta enteros en el token, y el token va en cada petición. Con más
 * de 16 KB el servidor contestaba 431 a todo: ni entrar, ni quitar algo para volver a caber. El 28/12/2026
 * la cuenta más usada iba por 14, y cada aviso semanal le sumaba un cuarto de KB.
 *
 * El Radar es el de verdad, en su propio proceso, y la base un servidor local que corta donde corta
 * Supabase. El correo no llega a salir: no hay ninguna oportunidad que avisar.
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, test } from 'node:test';
import { navegador, sesionDe, type Contestar } from './demo/navegador-de-prueba.js';
import { arrancarServidor, type ServidorDePrueba } from './demo/servidor-de-prueba.js';

type Bolsa = Record<string, unknown>;
const ID = '44444444-4444-4444-8444-444444444444';
const AYER = '2026-12-27T10:05:00.000Z';
/** Medido con un token inventado: Supabase lee uno de 56 KB, y con uno de 60 contesta 520. */
const CABECERA_DE_SUPABASE = 57 * 1024;

let propios: Bolsa;
const cuenta = () => ({
  id: ID, email: 'persona@ejemplo.test', user_metadata: propios,
  app_metadata: { provider: 'email', plan: 'pro', subscription_status: 'active' },
});
/** El token que Supabase le daría a esa cuenta. */
const token = (): string => {
  const parte = (datos: unknown) => Buffer.from(JSON.stringify(datos)).toString('base64url');
  const { id, ...resto } = cuenta();
  return `${parte({ alg: 'HS256', typ: 'JWT' })}.${parte({ sub: id, role: 'authenticated', session_id: ID, ...resto })}.${'f'.repeat(43)}`;
};

const base = createServer({ maxHeaderSize: CABECERA_DE_SUPABASE }, async (req, res) => {
  const { pathname } = new URL(req.url ?? '/', 'http://base.local');
  let cuerpo = '';
  for await (const trozo of req) cuerpo += trozo;
  if (req.method === 'PUT') propios = { ...propios, ...JSON.parse(cuerpo).user_metadata };
  let respuesta: unknown = [];
  if (pathname === '/rest/v1/radar_cron_jobs') respuesta = [{ ultima_corrida: '2026-12-28T10:00:00.000Z', duracion_seg: 3_600 }];
  if (pathname === '/auth/v1/admin/users') respuesta = { users: [cuenta()] };
  if (pathname === '/auth/v1/user' || pathname === `/auth/v1/admin/users/${ID}`) respuesta = cuenta();
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(respuesta));
});

const uuid = (n: number): string => `${String(n).padStart(8, '0')}-4444-4444-8444-444444444444`;
const guardados = (cuantos: number) => Array.from({ length: cuantos }, (_, n) => ({ kind: 'portal', id: uuid(n), at: AYER }));
const simulacion = (n: number) => ({
  key: `portal:${uuid(n)}`, kind: 'portal', id: uuid(n), title: 'Apartamento en El Poblado, Medellín', city: 'medellin', mode: 'compra',
  base: 350_000_000, expenses: 9_450_000, acquisitionTotal: 359_450_000, monthlyRent: 2_100_000, monthlyAdmin: 350_000, savedAt: AYER,
});
const revision = (n: number) => ({ id: uuid(n), alertId: uuid(0), attemptedAt: AYER, status: 'sent', matchCount: 12, providerMessageId: uuid(n) });

let radar: ServidorDePrueba;
const pedir = async (ruta: string, cuerpo?: Bolsa) => {
  const respuesta = await fetch(radar.url + ruta, {
    headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' },
    ...(cuerpo && { method: 'POST', body: JSON.stringify(cuerpo) }),
  });
  return { status: respuesta.status, datos: JSON.parse(await respuesta.text() || '{}') };
};
const guardar = (id: string) => pedir('/api/favorites/toggle', { kind: 'portal', id });

before(async () => {
  await new Promise<void>((listo) => { base.listen(0, '127.0.0.1', listo); });
  process.env.SUPABASE_URL = `http://127.0.0.1:${(base.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'x'.repeat(40);
  process.env.RESEND_API_KEY = 're_de_mentira';
  process.env.ALERTS_FROM_EMAIL = 'radar@ejemplo.test';
  radar = await arrancarServidor('elegir', { SUPABASE_URL: process.env.SUPABASE_URL, RADAR_DEMO_DATOS: '0' });
});
after(async () => {
  await radar.parar();
  base.closeAllConnections();
  base.close();
});
beforeEach(() => { propios = { name: 'Persona' }; });

test('con una cuenta muy usada se entra igual que con una vacía', async () => {
  propios = { ...propios, favorites: guardados(120), radar_simulations: Array.from({ length: 20 }, (_, n) => simulacion(n)) };

  const [miCuenta, misGuardados] = await Promise.all([pedir('/api/account'), pedir('/api/favorites')]);

  assert.deepEqual([miCuenta.status, misGuardados.status], [200, 200]);
  assert.equal(misGuardados.datos.favorites.length, 120);
});

test('guardar hasta que no cabe más no deja fuera a nadie: lo dice, y quitando algo se puede volver a guardar', async () => {
  // Con todo lo demás que puede llevar una cuenta, por si acaso.
  propios = {
    ...propios,
    radar_simulations: Array.from({ length: 50 }, (_, n) => simulacion(n)),
    radar_alert_deliveries: Array.from({ length: 20 }, (_, n) => revision(n)),
  };

  let ultimo = await guardar(uuid(1_000));
  for (let n = 1_001; ultimo.status === 200 && n < 1_500; n += 1) ultimo = await guardar(uuid(n));
  assert.equal(ultimo.datos.error, 'Tu cuenta está llena. Quita algún guardado o alguna simulación para añadir más.');

  const llena = await pedir('/api/favorites');
  assert.equal(llena.status, 200);
  assert.equal((await guardar(llena.datos.favorites[0].id)).datos.favorited, false, 'quitar uno siempre se puede');
  assert.equal((await guardar(uuid(2_000))).datos.favorited, true, 'y entonces cabe otro');
});

test('una simulación que no cabe se rechaza, y borrar una se acepta aunque la cuenta esté llena', async () => {
  propios = { ...propios, favorites: guardados(300), radar_simulations: [simulacion(1)] };

  const nueva = await pedir('/api/account/sync', { simulationChanges: { [simulacion(2).key]: simulacion(2) } });
  const borrada = await pedir('/api/account/sync', { simulationChanges: { [simulacion(1).key]: null } });

  assert.deepEqual([nueva.status, nueva.datos.ok], [400, false]);
  assert.equal(borrada.status, 200);
  assert.deepEqual(propios.radar_simulations, []);
});

for (const [porque, contestar, aviso] of [
  ['la cuenta está llena', () => Response.json({ ok: false, error: 'Tu cuenta está llena.' }, { status: 409 }), 'Tu cuenta está llena.'],
  ['no hay red', () => { throw new TypeError('Failed to fetch'); }, 'No pudimos confirmar si el cambio se guardó. En unos segundos verás cómo quedó.'],
  ['el servidor no puede', () => new Response('<html>', { status: 502 }), 'No pudimos confirmar si el cambio se guardó. En unos segundos verás cómo quedó.'],
] as Array<[string, Contestar, string]>) {
  test(`si un guardado no entra porque ${porque}, el corazón vuelve a como estaba y la página lo dice`, async () => {
    const pagina = navegador(sesionDe('ana')).abrir('la aplicación', contestar);

    await pagina.corazon('portal', '7');

    assert.deepEqual([pagina.aLaVista().corazones, pagina.avisos], ['', [aviso]]);
  });
}

test('el historial de avisos no crece más de lo que se enseña', async () => {
  propios = {
    ...propios,
    radar_alerts: [{ id: uuid(0), city: 'bogota', budget: '', type: [], frequency: 'weekly', active: true, createdAt: AYER, updatedAt: AYER, lastCheckedAt: '2026-12-01T10:05:00.000Z' }],
    radar_alert_deliveries: Array.from({ length: 50 }, (_, n) => revision(n)),
  };
  const { runAlertDispatch } = await import('./notifications.js');

  await runAlertDispatch(new Date('2026-12-28T10:05:00.000Z'));

  const historial = propios.radar_alert_deliveries as Array<{ id: string; status: string }>;
  assert.equal(historial.length, 20);
  assert.equal(historial[0]!.status, 'no_matches');
  assert.equal(historial[1]!.id, uuid(0), 'se quedan los más recientes');
});
