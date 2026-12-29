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
import { after, beforeEach, mock, test } from 'node:test';
import type { RadarAlert } from './commercial.js';

type Bolsa = Record<string, unknown>;
const ID = '33333333-3333-4333-8333-333333333333';
const ANTES = '2026-12-16T10:05:00.000Z';
const AHORA = new Date('2026-12-23T10:05:00.000Z');
const LAS_NUEVE = '2026-12-23T09:00:00.000Z';

let propios: Bolsa;
let delServidor: Bolsa;
/** Las veces que se ha escrito en la cuenta: cada una le pone una fecha posterior. */
let escrituras = 0;
/** Lo que otra petición guarda justo después de que esta lea la cuenta. */
let trasLeer: (() => void) | undefined;
/** Lo que hace la persona mientras le sale el primer correo. */
let mientrasSale: (() => Promise<unknown>) | undefined;
/** Cuántas veces seguidas falla volver a leer la cuenta. */
let fallosAlLeer = 0;
/** Lo que contesta el asistente, y cuántas preguntas le han llegado. */
let respuestaDelAsistente: () => Response;
let preguntasRecibidas = 0;

const mezclar = (antes: Bolsa, cambios: Bolsa = {}): Bolsa =>
  Object.fromEntries(Object.entries({ ...antes, ...cambios }).filter(([, valor]) => valor !== null));
const cuenta = () => ({
  id: ID, email: 'persona@ejemplo.test', user_metadata: propios, app_metadata: delServidor,
  updated_at: new Date(Date.parse(ANTES) + escrituras).toISOString(),
});

const base = createServer(async (req, res) => {
  const { pathname, searchParams } = new URL(req.url ?? '/', 'http://base.local');
  let cuerpo = '';
  for await (const trozo of req) cuerpo += trozo;

  if (req.method === 'PUT') {
    const cambios = JSON.parse(cuerpo);
    propios = mezclar(propios, cambios.user_metadata);
    delServidor = mezclar(delServidor, cambios.app_metadata);
    escrituras += 1;
  }
  if (req.method === 'GET' && pathname.endsWith(ID) && fallosAlLeer > 0) {
    fallosAlLeer -= 1;
    res.writeHead(429, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ code: 429, error_code: 'over_request_rate_limit', msg: 'Request rate limit reached' }));
    return;
  }
  let respuesta: unknown = [];
  if (pathname === '/rest/v1/radar_cron_jobs') respuesta = [{ ultima_corrida: '2026-12-23T10:00:00.000Z', duracion_seg: 3_600 }];
  if (pathname === '/rest/v1/inmuebles') respuesta = [{ id: 'ficha-1', source: 'fincaraiz', type: 'house', city: 'bogota', price: 1, discount_pct: 20 }];
  const unaFicha = searchParams.get('id')?.replace('eq.', '');
  if (unaFicha) respuesta = { id: unaFicha, source: 'bbva', type: 'house', city: 'bogota', price: 300_000_000, crece_tier: 'oportunidad_fuerte', address: 'Calle 1 # 2-3', features: {} };
  if (pathname === '/auth/v1/user') respuesta = cuenta();
  if (pathname === '/auth/v1/admin/users') respuesta = { users: [cuenta()] };
  if (pathname === `/auth/v1/admin/users/${ID}`) respuesta = cuenta();
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(respuesta));

  if (req.method === 'GET' && pathname.startsWith('/auth/v1/admin/users')) {
    trasLeer?.();
    trasLeer = undefined;
  }
});
await new Promise<void>((listo) => { base.listen(0, '127.0.0.1', listo); });

const ASISTENTE = 'https://asistente.ejemplo.test/webhook/radar';
const fetchReal = globalThis.fetch;
globalThis.fetch = async (entrada, opciones) => {
  if (String(entrada) === ASISTENTE) { preguntasRecibidas += 1; return respuestaDelAsistente(); }
  if (!String(entrada).startsWith('https://api.resend.com/')) return fetchReal(entrada, opciones);
  const loQueHaceLaPersona = mientrasSale;
  mientrasSale = undefined;
  await loQueHaceLaPersona?.();
  return Response.json({ id: 'correo-1' });
};

process.env.SUPABASE_URL = `http://127.0.0.1:${(base.address() as AddressInfo).port}`;
process.env.SUPABASE_SERVICE_ROLE_KEY = 'x'.repeat(40);
process.env.RESEND_API_KEY = 're_de_mentira';
process.env.RADAR_ASISTENTE_WEBHOOK = ASISTENTE;
process.env.RADAR_ASISTENTE_SECRETO = 'secreto-de-prueba-'.repeat(3);
process.env.VERCEL = '1';
process.env.ALERTS_FROM_EMAIL = 'radar@ejemplo.test';
const { runAlertDispatch } = await import('./notifications.js');
const { toggleFavorite } = await import('./favorites.js');
const { deleteAlert, gastarConsulta, gastarFicha, gastarReporte, getAccount, registrarHito, saveAlert } = await import('./account.js');
const { otorgarPlan } = await import('../scripts/otorgar-plan.js');
const { migrarPrivilegios } = await import('../scripts/migrar-privilegios-app-metadata.js');
const { CUPO_MENSUAL_FREE, periodoDe } = await import('./cupo.js');
const { CUPO_REPORTES_FREE } = await import('./cupo-reportes.js');
const { LIMITE_CONSULTAS_FREE } = await import('./asistente.js');
const { manejarPeticion } = await import('./index.js');

const web = createServer(manejarPeticion);
await new Promise<void>((listo) => { web.listen(0, '127.0.0.1', listo); });
const pedir = (ruta: string, cuerpo?: Bolsa) => fetchReal(`http://127.0.0.1:${(web.address() as AddressInfo).port}${ruta}`, {
  headers: { Authorization: 'Bearer la-sesion', 'Content-Type': 'application/json' },
  ...(cuerpo && { method: 'POST', body: JSON.stringify(cuerpo) }),
});

after(() => {
  globalThis.fetch = fetchReal;
  for (const servidor of [web, base]) { servidor.closeAllConnections(); servidor.close(); }
});

const aviso = (id: string, cambios: Partial<RadarAlert> = {}): RadarAlert => ({
  id, city: 'bogota', budget: '', type: [], frequency: 'weekly', active: true,
  createdAt: ANTES, updatedAt: ANTES, lastCheckedAt: ANTES, ...cambios,
});
const avisos = () => propios.radar_alerts as RadarAlert[];
const favoritos = () => ((propios.favorites ?? []) as Array<{ id: string }>).map(({ id }) => id);
const simulacion = (id: string, base = 500) => ({ key: `banco:${id}`, kind: 'banco', id, base });
const simulaciones = () => ((propios.radar_simulations ?? []) as Array<{ key: string; base: number }>).map(({ key, base }) => `${key} ${base}`);

beforeEach(() => {
  propios = { radar_alerts: [aviso('aviso-1')], favorites: [{ kind: 'portal', id: 'ficha-1', at: ANTES }] };
  delServidor = { provider: 'email', plan: 'pro', subscription_status: 'active' };
  trasLeer = undefined;
  mientrasSale = undefined;
  fallosAlLeer = 0;
  respuestaDelAsistente = () => Response.json({ output: 'Hay tres casas.' });
  preguntasRecibidas = 0;
});

test('un favorito guardado mientras sale un aviso no se pierde', async () => {
  mientrasSale = () => toggleFavorite(ID, 'portal', 'ficha-9');

  await runAlertDispatch(AHORA);

  assert.deepEqual(favoritos(), ['ficha-9', 'ficha-1']);
  assert.equal(avisos()[0].lastDeliveryStatus, 'sent');
});

test('dos aparatos guardan cada uno lo suyo a la vez, y la cuenta se queda con lo de los dos', async () => {
  propios = { ...propios, radar_simulations: [simulacion('1'), simulacion('2')] };

  const respuestas = await Promise.all([
    pedir('/api/account/sync', { simulationChanges: { 'banco:3': simulacion('3'), 'banco:1': null } }),
    pedir('/api/account/sync', { simulationChanges: { 'banco:4': simulacion('4') } }),
    pedir('/api/account/sync', { preferences: { complete: true, city: 'cali', budget: '500', type: [] }, simulationChanges: {} }),
  ]);

  assert.deepEqual(respuestas.map(({ status }) => status), [200, 200, 200]);
  assert.deepEqual(simulaciones().sort(), ['banco:2 500', 'banco:3 500', 'banco:4 500']);
  assert.equal((propios.radar_preferences as { city: string }).city, 'cali');
});

test('las simulaciones de antes de entrar se suman a la cuenta una sola vez, y las que ya estaban se quedan como estaban', async () => {
  propios = { ...propios, radar_simulations: [simulacion('1')] };
  const guestSimulations = [simulacion('1', 300), simulacion('2', 300)];

  // Dos pestañas abiertas a la vez, o la misma que lo repite porque no le llegó la respuesta.
  const respuestas = await Promise.all([pedir('/api/account/sync', { guestSimulations }), pedir('/api/account/sync', { guestSimulations })]);

  assert.deepEqual(respuestas.map(({ status }) => status), [200, 200]);
  assert.deepEqual(simulaciones(), ['banco:2 300', 'banco:1 500']);
});

test('una simulación de antes de entrar que ya no se entiende no impide que lleguen las demás', async () => {
  const respuesta = await pedir('/api/account/sync', { guestSimulations: [{ key: 'banco:2' }, 'nada', simulacion('3')] });

  assert.equal(respuesta.status, 200);
  assert.deepEqual(simulaciones(), ['banco:3 500']);
});

test('la cuenta enseña todas sus simulaciones y dice de cuándo es', async () => {
  propios = { ...propios, radar_simulations: Array.from({ length: 60 }, (_, id) => simulacion(String(id))) };

  const antes = await (await pedir('/api/account')).json();
  const despues = await (await pedir('/api/account/sync', { simulationChanges: { 'banco:60': simulacion('60') } })).json();

  assert.deepEqual([antes.account.simulations.length, despues.account.simulations.length], [60, 61]);
  assert.ok(Date.parse(despues.account.updatedAt) > Date.parse(antes.account.updatedAt));
});

/** Lo que manda la página al cambiar Mi Radar: también la alerta que tenía a la vista. */
const cambiarMiRadar = (city: string, id: string) => pedir('/api/account/sync', {
  preferences: { complete: true, city, budget: '500', type: [] },
  alert: { id, city, budget: '500', type: [], frequency: 'weekly' },
});

test('cambiar Mi Radar cambia su alerta, y si estaba en pausa sigue en pausa', async () => {
  propios.radar_alerts = [aviso('aviso-1', { active: false }), aviso('aviso-2', { city: 'cali' })];

  assert.equal((await cambiarMiRadar('medellin', 'aviso-1')).status, 200);

  assert.deepEqual(avisos().map(({ id, city, active }) => [id, city, active]), [['aviso-1', 'medellin', false], ['aviso-2', 'cali', true]]);
});

test('si Mi Radar pasa a buscar lo mismo que otra alerta, queda una sola, y activa si alguna lo estaba', async () => {
  for (const [laDeMiRadar, laOtra] of [[true, true], [false, true], [true, false], [false, false]]) {
    propios.radar_alerts = [
      aviso('aviso-1', { budget: '500', type: [], active: laDeMiRadar }),
      aviso('aviso-2', { city: 'medellin', budget: '500', type: [], active: laOtra, lastSentAt: ANTES }),
      aviso('aviso-3', { city: 'cali' }),
    ];

    assert.equal((await cambiarMiRadar('medellin', 'aviso-1')).status, 200);

    assert.deepEqual(
      avisos().map(({ id, city, active, lastSentAt }) => [id, city, active, lastSentAt]).slice(0, 1),
      [['aviso-2', 'medellin', laDeMiRadar || laOtra, ANTES]],
      'se queda la que ya buscaba eso, con lo que ya se le envió',
    );
    assert.deepEqual(avisos().map(({ id }) => id), ['aviso-2', 'aviso-3']);
  }
});

test('cambiar Mi Radar no trae de vuelta la alerta que se borró en otro aparato', async () => {
  propios.radar_alerts = [];

  assert.equal((await cambiarMiRadar('medellin', 'aviso-1')).status, 200);

  assert.deepEqual(avisos(), []);
  assert.equal((propios.radar_preferences as { city: string }).city, 'medellin');
});

test('activar el seguimiento crea la alerta; si el plan no da para otra se dice, y la que hay no cambia', async () => {
  delServidor = {};
  propios.radar_alerts = [];
  const activar = (city: string) => pedir('/api/account/sync', { alert: { city, budget: '500', type: [], frequency: 'weekly' } });

  const [primera, segunda] = [await activar('cali'), await activar('pasto')];

  assert.deepEqual([primera.status, segunda.status], [200, 400]);
  assert.match((await segunda.json()).error, /Tu plan permite una alerta/);
  assert.deepEqual(avisos().map(({ city, active }) => [city, active]), [['cali', true]]);
});

test('pedir otra vez el mismo seguimiento no crea otra alerta: activa la que estaba en pausa, y si ya lo está no toca nada', async () => {
  propios.radar_alerts = [aviso('aviso-1', { city: 'medellin', budget: '500', type: ['lot', 'house'], active: false })];
  const [alert, antes] = [{ city: 'Medellín', budget: '500', type: ['house', 'lot'], frequency: 'weekly' }, escrituras];

  for (const cuerpo of [{ alert }, { alert }]) assert.equal((await pedir('/api/account/sync', cuerpo)).status, 200);
  assert.equal((await pedir('/api/account/alerts', { ...alert, active: true })).status, 200);

  assert.deepEqual(avisos().map(({ id, active }) => [id, active]), [['aviso-1', true]]);
  assert.equal(escrituras, antes + 1);
});

test('pulsar un corazón otra vez, porque no se supo si llegó, lo deja como se pidió', async () => {
  const pulsar = async (favorited?: boolean) => (await (await pedir('/api/favorites/toggle', { kind: 'portal', id: 'ficha-9', favorited })).json()).favorited;

  assert.deepEqual([await pulsar(true), await pulsar(true)], [true, true]);
  assert.deepEqual(favoritos(), ['ficha-9', 'ficha-1']);
  assert.deepEqual([await pulsar(false), await pulsar(false)], [false, false]);
  assert.deepEqual(favoritos(), ['ficha-1']);
  // Una pestaña abierta con la versión anterior no dice cómo lo quiere: le da la vuelta.
  assert.deepEqual([await pulsar(), await pulsar()], [true, false]);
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

  await gastarFicha(ID, 'ficha-9');

  assert.equal((await getAccount(ID)).plan, 'pro');
  assert.deepEqual(delServidor.unlock_quota, { periodo: periodoDe(), desbloqueadas: ['ficha-9'] });
});

test('dos favoritos guardados a la vez se quedan los dos', async () => {
  await Promise.all([toggleFavorite(ID, 'portal', 'ficha-8'), toggleFavorite(ID, 'banco', 'ficha-9')]);

  assert.deepEqual(favoritos().sort(), ['ficha-1', 'ficha-8', 'ficha-9']);
});

const gastadas = (cuantas: number) => Array.from({ length: cuantas }, (_, n) => `ficha-de-antes-${n}`);

test('con una sola ficha de cupo, dos aperturas a la vez no gastan la misma', async () => {
  delServidor = { ...delServidor, plan: 'free', unlock_quota: { periodo: periodoDe(), desbloqueadas: gastadas(CUPO_MENSUAL_FREE - 1) } };

  const aperturas = await Promise.all([gastarFicha(ID, 'ficha-8'), gastarFicha(ID, 'ficha-9')]);

  assert.deepEqual(aperturas.map(({ permitido }) => permitido), [true, false]);
  const { desbloqueadas } = delServidor.unlock_quota as { desbloqueadas: string[] };
  assert.equal(desbloqueadas.length, CUPO_MENSUAL_FREE);
  assert.ok(desbloqueadas.includes('ficha-8'));
});

test('y en la página, una se abre y la otra se queda cerrada', async () => {
  delServidor = { unlock_quota: { periodo: periodoDe(), desbloqueadas: gastadas(CUPO_MENSUAL_FREE - 1) } };

  const fichas = await Promise.all(['ficha-8', 'ficha-9'].map(async (id) => (await pedir(`/api/property?kind=banco&id=${id}`)).json()));

  assert.deepEqual(fichas.map(({ data }) => data.address).sort(), ['Calle 1 # 2-3', null]);
  assert.deepEqual(fichas.map(({ cupo }) => cupo.restantes), [0, 0]);
});

test('con un solo reporte de cupo, dos descargas a la vez no gastan el mismo', async () => {
  delServidor = { ...delServidor, plan: 'free', report_quota: { periodo: periodoDe(), generados: gastadas(CUPO_REPORTES_FREE - 1) } };

  const descargas = await Promise.all([gastarReporte(ID, 'ficha-8'), gastarReporte(ID, 'ficha-9')]);

  assert.deepEqual(descargas.map(({ permitido }) => permitido), [true, false]);
});

test('y en la página, uno se descarga y el otro dice que se acabaron', async () => {
  delServidor = {
    unlock_quota: { periodo: periodoDe(), desbloqueadas: ['ficha-8', 'ficha-9'] },
    report_quota: { periodo: periodoDe(), generados: gastadas(CUPO_REPORTES_FREE - 1) },
  };

  const descargas = await Promise.all(['ficha-8', 'ficha-9'].map((id) => pedir(`/api/reporte?kind=banco&id=${id}`)));

  assert.deepEqual(descargas.map(({ status }) => status).sort(), [200, 403]);
});

test('dos preguntas a la vez al asistente cuentan como dos', async () => {
  delServidor = { ...delServidor, plan: 'free', assistant_quota: { periodo: periodoDe(), usadas: 3 } };

  await Promise.all([gastarConsulta(ID), gastarConsulta(ID)]);

  assert.equal((delServidor.assistant_quota as { usadas: number }).usadas, 5);
});

const consultasUsadas = () => (delServidor.assistant_quota as { usadas: number }).usadas;

test('con una sola consulta, de dos preguntas a la vez se contesta una y la otra dice que se acabaron', async () => {
  delServidor = { assistant_quota: { periodo: periodoDe(), usadas: LIMITE_CONSULTAS_FREE - 1 } };

  const respuestas = await Promise.all(['¿Hay casas en Cali?', '¿Y en Pasto?'].map((pregunta) => pedir('/api/asistente', { pregunta })));

  assert.deepEqual(respuestas.map(({ status }) => status).sort(), [200, 429]);
  assert.equal(preguntasRecibidas, 1, 'la que no cabe ni se pregunta: cada una cuesta dinero');
  assert.equal(consultasUsadas(), LIMITE_CONSULTAS_FREE);
  const rechazo = await respuestas.find(({ status }) => status === 429)!.json();
  assert.match(rechazo.error, /Se te acabaron/);
  assert.equal(rechazo.consultas.restantes, 0);
});

test('una pregunta que el asistente no contesta no gasta consulta', async () => {
  delServidor = { assistant_quota: { periodo: periodoDe(), usadas: LIMITE_CONSULTAS_FREE - 1 } };
  respuestaDelAsistente = () => new Response('', { status: 500 });

  const fallida = await pedir('/api/asistente', { pregunta: '¿Hay casas en Cali?' });

  assert.equal(fallida.status, 502);
  assert.equal((await fallida.json()).consultas.restantes, 1);
  assert.equal(consultasUsadas(), LIMITE_CONSULTAS_FREE - 1);
});

test('si cambia el mes mientras se pregunta, lo que falló no se descuenta del mes nuevo', async () => {
  mock.timers.enable({ apis: ['Date'], now: new Date('2027-01-31T18:00:00Z') });
  try {
    delServidor = { assistant_quota: { periodo: '2027-01', usadas: 4 } };
    respuestaDelAsistente = () => {
      mock.timers.setTime(Date.parse('2027-02-01T18:00:00Z'));
      delServidor.assistant_quota = { periodo: '2027-02', usadas: 1 }; // La primera de febrero, ya contestada.
      return new Response('', { status: 500 });
    };

    assert.equal((await pedir('/api/asistente', { pregunta: '¿Hay casas en Cali?' })).status, 502);

    assert.deepEqual(delServidor.assistant_quota, { periodo: '2027-02', usadas: 1 });
  } finally {
    mock.timers.reset();
  }
});

test('conceder un plan a mano no deshace lo que la persona guarda entre tanto', async () => {
  delServidor = { provider: 'email', plan: 'free', subscription_status: 'none' };
  trasLeer = () => {
    propios = { ...propios, favorites: [{ kind: 'portal', id: 'ficha-9', at: ANTES }] };
    delServidor = { ...delServidor, unlock_quota: { periodo: periodoDe(), desbloqueadas: ['ficha-9'] } };
  };

  await otorgarPlan({ email: 'persona@ejemplo.test', aplicar: true });

  assert.equal((await getAccount(ID)).plan, 'pro');
  assert.deepEqual(favoritos(), ['ficha-9']);
  assert.deepEqual((delServidor.unlock_quota as { desbloqueadas: string[] }).desbloqueadas, ['ficha-9']);

  await otorgarPlan({ email: 'persona@ejemplo.test', retirar: true, aplicar: true });
  assert.equal((await getAccount(ID)).plan, 'free');
  assert.ok(!('subscription_valid_until' in delServidor) && !('subscription_valid_until' in propios));
});

test('pasar los permisos a su bolsa los saca de la otra, y respeta lo que la persona guarda entre tanto', async () => {
  propios = { plan: 'pro', subscription_status: 'active', favorites: [] };
  delServidor = { provider: 'email' };
  trasLeer = () => { propios = { ...propios, favorites: [{ kind: 'portal', id: 'ficha-9', at: ANTES }] }; };

  const { migradas, errores } = await migrarPrivilegios(true);

  assert.deepEqual({ migradas, errores }, { migradas: 1, errores: [] });
  assert.deepEqual(favoritos(), ['ficha-9']);
  assert.deepEqual([propios.plan, propios.subscription_status], [undefined, undefined]);
  assert.deepEqual([delServidor.plan, delServidor.subscription_status], ['pro', 'active']);
});

test('si la cuenta no se deja leer después del envío, un aviso borrado no vuelve', async () => {
  mientrasSale = async () => {
    await deleteAlert(ID, 'aviso-1');
    fallosAlLeer = 99;
  };

  const resultado = await runAlertDispatch(AHORA);

  assert.deepEqual(avisos(), []);
  assert.equal(resultado.ok, false);
  assert.match(resultado.errors.join(), /33333333 .*rate limit/i);
});

test('un tropiezo al anotar el envío se reintenta', async () => {
  mientrasSale = async () => { fallosAlLeer = 1; };

  const resultado = await runAlertDispatch(AHORA);

  assert.equal(resultado.ok, true, resultado.errors.join());
  assert.equal(avisos()[0].lastDeliveryStatus, 'sent');
});
