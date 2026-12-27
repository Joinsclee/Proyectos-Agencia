/**
 * Dos cosas que tocan la misma cuenta a la vez no se deshacen la una a la otra.
 *
 * Quien escribía leía la cuenta y la devolvía entera. El envío de avisos tarda
 * minutos entre lo uno y lo otro, y un favorito guardado en ese rato desaparecía. Lo
 * mismo al abrir una ficha justo cuando se confirmaba el pago: volvía el plan gratuito.
 *
 * La base es un servidor local que mezcla como Supabase Auth 2.200.0: la clave que
 * llega sustituye a la suya, `null` la borra y la que no llega se queda. El correo se
 * intercepta: aquí no se envía nada.
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, beforeEach, test } from 'node:test';
import type { RadarAlert } from './commercial.js';

type Bolsa = Record<string, unknown>;
const ID = '33333333-3333-4333-8333-333333333333';
const ANTES = '2026-12-16T10:05:00.000Z';
const AHORA = new Date('2026-12-23T10:05:00.000Z');
const LAS_NUEVE = '2026-12-23T09:00:00.000Z';

let propios: Bolsa;
let delServidor: Bolsa;
/** Lo que otra petición guarda justo después de que esta lea la cuenta. */
let trasLeer: (() => void) | undefined;
/** Lo que hace la persona mientras le sale el primer correo. */
let mientrasSale: (() => Promise<unknown>) | undefined;

const mezclar = (antes: Bolsa, cambios: Bolsa = {}): Bolsa =>
  Object.fromEntries(Object.entries({ ...antes, ...cambios }).filter(([, valor]) => valor !== null));
const cuenta = () => ({ id: ID, email: 'persona@ejemplo.test', user_metadata: propios, app_metadata: delServidor });

const base = createServer(async (req, res) => {
  const { pathname } = new URL(req.url ?? '/', 'http://base.local');
  let cuerpo = '';
  for await (const trozo of req) cuerpo += trozo;

  if (req.method === 'PUT') {
    const cambios = JSON.parse(cuerpo);
    propios = mezclar(propios, cambios.user_metadata);
    delServidor = mezclar(delServidor, cambios.app_metadata);
  }
  let respuesta: unknown = [];
  if (pathname === '/rest/v1/radar_cron_jobs') respuesta = [{ ultima_corrida: '2026-12-23T10:00:00.000Z', duracion_seg: 3_600 }];
  if (pathname === '/rest/v1/inmuebles') respuesta = [{ id: 'ficha-1', source: 'fincaraiz', type: 'house', city: 'bogota', price: 1, discount_pct: 20 }];
  if (pathname === '/auth/v1/admin/users') respuesta = { users: [cuenta()] };
  if (pathname === `/auth/v1/admin/users/${ID}`) respuesta = cuenta();
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(respuesta));

  if (req.method === 'GET' && pathname.endsWith(ID)) {
    trasLeer?.();
    trasLeer = undefined;
  }
});
await new Promise<void>((listo) => { base.listen(0, '127.0.0.1', listo); });

const fetchReal = globalThis.fetch;
globalThis.fetch = async (entrada, opciones) => {
  if (!String(entrada).startsWith('https://api.resend.com/')) return fetchReal(entrada, opciones);
  const loQueHaceLaPersona = mientrasSale;
  mientrasSale = undefined;
  await loQueHaceLaPersona?.();
  return Response.json({ id: 'correo-1' });
};

process.env.SUPABASE_URL = `http://127.0.0.1:${(base.address() as AddressInfo).port}`;
process.env.SUPABASE_SERVICE_ROLE_KEY = 'x'.repeat(40);
process.env.RESEND_API_KEY = 're_de_mentira';
process.env.ALERTS_FROM_EMAIL = 'radar@ejemplo.test';
const { runAlertDispatch } = await import('./notifications.js');
const { toggleFavorite } = await import('./favorites.js');
const { deleteAlert, getAccount, registrarDesbloqueo, registrarHito, saveAlert } = await import('./account.js');

after(() => {
  globalThis.fetch = fetchReal;
  base.closeAllConnections();
  base.close();
});

const aviso = (id: string, cambios: Partial<RadarAlert> = {}): RadarAlert => ({
  id, city: 'bogota', budget: '', type: [], frequency: 'weekly', active: true,
  createdAt: ANTES, updatedAt: ANTES, lastCheckedAt: ANTES, ...cambios,
});
const avisos = () => propios.radar_alerts as RadarAlert[];
const favoritos = () => ((propios.favorites ?? []) as Array<{ id: string }>).map(({ id }) => id);

beforeEach(() => {
  propios = { radar_alerts: [aviso('aviso-1')], favorites: [{ kind: 'portal', id: 'ficha-1', at: ANTES }] };
  delServidor = { provider: 'email', plan: 'pro', subscription_status: 'active' };
  trasLeer = undefined;
  mientrasSale = undefined;
});

test('un favorito guardado mientras sale un aviso no se pierde', async () => {
  mientrasSale = () => toggleFavorite(ID, 'portal', 'ficha-9');

  await runAlertDispatch(AHORA);

  assert.deepEqual(favoritos(), ['ficha-9', 'ficha-1']);
  assert.equal(avisos()[0].lastDeliveryStatus, 'sent');
});

test('lo que la persona cambia en sus avisos mientras salen se respeta', async () => {
  propios.radar_alerts = [aviso('aviso-1'), aviso('aviso-2', { city: 'cali' })];
  mientrasSale = async () => {
    await saveAlert(ID, { id: 'aviso-1', city: 'bogota', budget: '400', type: [], active: false });
    await deleteAlert(ID, 'aviso-2');
    await saveAlert(ID, { city: 'medellin', budget: '', type: [] });
  };

  await runAlertDispatch(AHORA);

  assert.deepEqual(
    avisos().map(({ city, budget, active, lastDeliveryStatus, lastCheckedAt }) => [city, budget, active, lastDeliveryStatus, lastCheckedAt]),
    [
      ['medellin', '', true, undefined, undefined],
      ['bogota', '400', false, 'sent', LAS_NUEVE],
    ],
  );
});

test('guardar un favorito no deshace lo que el envío acaba de anotar', async () => {
  trasLeer = () => { propios = { ...propios, radar_alerts: [aviso('aviso-1', { lastDeliveryStatus: 'sent' })] }; };

  await toggleFavorite(ID, 'portal', 'ficha-9');

  assert.deepEqual(favoritos(), ['ficha-9', 'ficha-1']);
  assert.equal(avisos()[0].lastDeliveryStatus, 'sent');
});

test('avanzar en la bienvenida no borra el favorito que se acaba de guardar', async () => {
  trasLeer = () => { propios = { ...propios, favorites: [{ kind: 'portal', id: 'ficha-9', at: ANTES }] }; };

  await registrarHito(ID, 'guardar');

  assert.deepEqual(favoritos(), ['ficha-9']);
  assert.deepEqual((await getAccount(ID)).hitos, ['guardar']);
});

test('abrir una ficha justo cuando se confirma el pago no devuelve la cuenta al plan gratuito', async () => {
  delServidor = { provider: 'email', plan: 'free', subscription_status: 'none' };
  trasLeer = () => { delServidor = { ...delServidor, plan: 'pro', subscription_status: 'active' }; };
  const cupo = { periodo: '2026-12', desbloqueadas: ['ficha-9'] };

  await registrarDesbloqueo(ID, cupo);

  assert.equal((await getAccount(ID)).plan, 'pro');
  assert.deepEqual(delServidor.unlock_quota, cupo);
});
