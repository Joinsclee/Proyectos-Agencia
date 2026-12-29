/**
 * Un aviso solo puede dar por revisado lo que el motor ya ha valorado.
 *
 * Los avisos salían justo después de la carga, con lo recién llegado aún sin
 * descuento, y cerraban la ventana a esa hora: cuando el motor lo valoraba ya se
 * había pasado su turno. El 23/12/2026 salieron vacíos los cinco avisos activos el
 * mismo día en que entraron 646 oportunidades.
 *
 * La base es un servidor local y el correo se intercepta: aquí no se envía nada.
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, beforeEach, test } from 'node:test';
import type { RadarAlert } from './commercial.js';

interface Ficha { zone: string; first_seen_at: string; valorada: boolean }

let motor: { ultima_corrida: string | null; duracion_seg: number | null };
let fichas: Ficha[];
let persona: { id: string; email: string; user_metadata: { radar_alerts: RadarAlert[] }; app_metadata?: object };
let correos: Array<{ html: string }>;

const dentroDe = (fecha: string, filtros: string[]): boolean => filtros.every((filtro) => {
  const punto = filtro.indexOf('.');
  const limite = Date.parse(filtro.slice(punto + 1));
  return filtro.startsWith('gte.') ? Date.parse(fecha) >= limite : Date.parse(fecha) < limite;
});

const base = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://base.local');
  let cuerpo = '';
  for await (const trozo of req) cuerpo += trozo;

  let respuesta: unknown = [];
  if (url.pathname === '/rest/v1/radar_cron_jobs') respuesta = [motor];
  if (url.pathname === '/rest/v1/inmuebles') {
    respuesta = fichas
      .filter((f) => f.valorada && dentroDe(f.first_seen_at, url.searchParams.getAll('first_seen_at')))
      .map((f) => ({ id: f.zone, source: 'fincaraiz', type: 'apartment', city: 'bogota', zone: f.zone, price: 300_000_000, discount_pct: 20 }));
  }
  if (url.pathname === '/auth/v1/admin/users') respuesta = { users: [persona] };
  if (url.pathname === `/auth/v1/admin/users/${persona.id}`) respuesta = persona;
  if (req.method === 'PUT') {
    persona = { ...persona, ...JSON.parse(cuerpo) };
    respuesta = persona;
  }
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(respuesta));
});
await new Promise<void>((listo) => { base.listen(0, '127.0.0.1', listo); });

const fetchReal = globalThis.fetch;
globalThis.fetch = async (entrada, opciones) => {
  if (!String(entrada).startsWith('https://api.resend.com/')) return fetchReal(entrada, opciones);
  correos.push(JSON.parse(String(opciones?.body)));
  return Response.json({ id: `correo-${correos.length}` });
};

process.env.SUPABASE_URL = `http://127.0.0.1:${(base.address() as AddressInfo).port}`;
process.env.SUPABASE_SERVICE_ROLE_KEY = 'x'.repeat(40);
process.env.RESEND_API_KEY = 're_de_mentira';
process.env.ALERTS_FROM_EMAIL = 'radar@ejemplo.test';
const { runAlertDispatch } = await import('./notifications.js');

after(() => {
  globalThis.fetch = fetchReal;
  base.closeAllConnections();
  base.close();
});

const avisoRevisado = (id: string, lastCheckedAt: string): RadarAlert => ({
  id,
  city: 'bogota',
  budget: '',
  type: [],
  frequency: 'weekly',
  active: true,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  lastCheckedAt,
});
const conAvisos = (...avisos: RadarAlert[]) => ({
  id: '33333333-3333-4333-8333-333333333333',
  email: 'persona@ejemplo.test',
  user_metadata: { radar_alerts: avisos },
});
const revisadosHasta = () => persona.user_metadata.radar_alerts.map((aviso) => aviso.lastCheckedAt);
const zonasDe = (correo: { html: string }) => fichas.map((f) => f.zone).filter((zona) => correo.html.includes(zona));

const LAS_NUEVE = '2026-12-23T09:00:00.000Z';

beforeEach(() => {
  correos = [];
  // El motor trabajó de nueve a diez. Suba entró a mitad y se quedó sin valorar.
  motor = { ultima_corrida: '2026-12-23T10:00:00.000Z', duracion_seg: 3_600 };
  fichas = [
    { zone: 'Chapinero', first_seen_at: '2026-12-23T08:00:00.000Z', valorada: true },
    { zone: 'Suba', first_seen_at: '2026-12-23T09:30:00.000Z', valorada: false },
  ];
  persona = conAvisos(avisoRevisado('aviso-1', '2026-12-16T10:05:00.000Z'));
});

test('lo que entró sin valorar se avisa en la vuelta siguiente, y lo ya avisado no se repite', async () => {
  await runAlertDispatch(new Date('2026-12-23T10:05:00.000Z'));

  fichas[1].valorada = true;
  motor = { ultima_corrida: '2026-12-30T10:00:00.000Z', duracion_seg: 3_600 };
  await runAlertDispatch(new Date('2026-12-30T10:05:00.000Z'));

  assert.deepEqual(correos.map(zonasDe), [['Chapinero'], ['Suba']]);
});

test('dos avisos iguales quedan revisados hasta la misma hora, y sale un solo correo', async () => {
  persona = conAvisos(
    avisoRevisado('aviso-1', '2026-12-16T10:05:00.000Z'),
    avisoRevisado('aviso-2', '2026-12-16T10:05:00.000Z'),
  );

  await runAlertDispatch(new Date('2026-12-23T10:05:00.000Z'));

  assert.equal(correos.length, 1);
  assert.deepEqual(revisadosHasta(), [LAS_NUEVE, LAS_NUEVE]);
});

test('quien baja al plan gratuito recibe la alerta que cubre su plan, y las demás esperan sin perderse', async () => {
  const otra = (id: string, city: string) => ({ ...avisoRevisado(id, '2026-12-16T10:05:00.000Z'), city });
  const tres = [otra('aviso-1', 'cali'), otra('aviso-2', 'bogota'), otra('aviso-3', 'pasto')];
  const conPlan = (plan: object) => ({ ...conAvisos(...tres), app_metadata: plan });

  persona = conPlan({ subscription_status: 'canceled', plan: 'pro' });
  await runAlertDispatch(new Date('2026-12-23T10:05:00.000Z'));

  assert.equal(correos.length, 1);
  assert.deepEqual(revisadosHasta(), [LAS_NUEVE, '2026-12-16T10:05:00.000Z', '2026-12-16T10:05:00.000Z']);

  correos = [];
  persona = conPlan({ subscription_status: 'active' });
  await runAlertDispatch(new Date('2026-12-23T10:05:00.000Z'));

  assert.equal(correos.length, 3, 'con el plan de pago salen todas');

  correos = [];
  persona = { ...conPlan({}), user_metadata: { radar_alerts: tres, subscription_status: 'active' } as never };
  await runAlertDispatch(new Date('2026-12-23T10:05:00.000Z'));

  assert.equal(correos.length, 1, 'el plan que alguien se escribe a sí mismo no cuenta');
});

test('si el motor no ha vuelto a pasar, la revisión no retrocede ni repite', async () => {
  const yaRevisado = '2026-12-23T09:45:00.000Z';
  persona = conAvisos(avisoRevisado('aviso-1', yaRevisado));

  await runAlertDispatch(new Date('2026-12-31T10:05:00.000Z'));

  assert.deepEqual(correos, []);
  assert.deepEqual(revisadosHasta(), [yaRevisado]);
});

test('sin saber hasta dónde ha valorado el motor no se envía ni se cierra nada', async () => {
  motor = { ultima_corrida: null, duracion_seg: null };
  const antes = structuredClone(persona);

  await assert.rejects(runAlertDispatch(new Date('2026-12-23T10:05:00.000Z')), /motor/);

  assert.deepEqual(correos, []);
  assert.deepEqual(persona, antes);
});
