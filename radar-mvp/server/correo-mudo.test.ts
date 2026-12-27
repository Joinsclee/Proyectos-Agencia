/**
 * Si el proveedor de correo se queda mudo, el Radar no se queda colgado con él.
 *
 * El `fetch` de Node espera cinco minutos. En «¿Olvidaste tu contraseña?» eso es una
 * persona mirando un botón que no hace nada; en los avisos, cinco minutos por cada uno.
 *
 * La base es un servidor local y el correo se intercepta: aquí no se envía nada.
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, test, type TestContext } from 'node:test';

const REVISADO = '2026-12-16T10:05:00.000Z';
let persona = {
  id: '33333333-3333-4333-8333-333333333333',
  email: 'persona@ejemplo.test',
  identities: [{ provider: 'email' }],
  user_metadata: {
    radar_alerts: [{
      id: 'aviso-1', city: 'bogota', budget: '', type: [], frequency: 'weekly', active: true,
      createdAt: REVISADO, updatedAt: REVISADO, lastCheckedAt: REVISADO,
    }],
  },
};

const base = createServer(async (req, res) => {
  const { pathname } = new URL(req.url ?? '/', 'http://base.local');
  let cuerpo = '';
  for await (const trozo of req) cuerpo += trozo;

  let respuesta: unknown = [];
  if (pathname === '/rest/v1/radar_cron_jobs') respuesta = [{ ultima_corrida: '2026-12-23T10:00:00.000Z', duracion_seg: 3_600 }];
  if (pathname === '/rest/v1/inmuebles') respuesta = [{ id: 'ficha-1', source: 'fincaraiz', type: 'house', city: 'bogota', price: 1, discount_pct: 20 }];
  if (pathname === '/auth/v1/admin/users') respuesta = { users: [persona] };
  if (pathname === `/auth/v1/admin/users/${persona.id}`) respuesta = persona;
  if (pathname === '/auth/v1/admin/generate_link') respuesta = { ...persona, action_link: 'https://ejemplo.test/enlace' };
  if (req.method === 'PUT') {
    persona = { ...persona, ...JSON.parse(cuerpo) };
    respuesta = persona;
  }
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(respuesta));
});
await new Promise<void>((listo) => { base.listen(0, '127.0.0.1', listo); });

const fetchReal = globalThis.fetch;
let alPedirCorreo = () => {};
globalThis.fetch = (entrada, opciones) => {
  if (!String(entrada).startsWith('https://api.resend.com/')) return fetchReal(entrada, opciones);
  // Acepta la petición y no contesta. Como el de verdad, solo termina si le cortan.
  return new Promise((_, rechazar) => {
    opciones?.signal?.addEventListener('abort', () => rechazar(opciones.signal?.reason));
    alPedirCorreo();
  });
};

process.env.SUPABASE_URL = `http://127.0.0.1:${(base.address() as AddressInfo).port}`;
process.env.SUPABASE_SERVICE_ROLE_KEY = 'x'.repeat(40);
process.env.RESEND_API_KEY = 're_de_mentira';
process.env.ALERTS_FROM_EMAIL = 'radar@ejemplo.test';
const { runAlertDispatch } = await import('./notifications.js');
const { solicitarRecuperacion } = await import('./recuperar-password.js');

after(() => {
  globalThis.fetch = fetchReal;
  base.closeAllConnections();
  base.close();
});

/** Corre la tarea y, cuando ya está esperando al correo, adelanta el reloj 15 segundos. */
async function conElCorreoMudo<T>(t: TestContext, tarea: () => Promise<T>): Promise<T> {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pedido = new Promise<void>((listo) => { alPedirCorreo = listo; });
  const resultado = tarea();
  await pedido;
  t.mock.timers.tick(15_000);
  return resultado;
}

for (const [cuenta, provider] of [['con contraseña', 'email'], ['de Google', 'google']]) {
  test(`pedir la contraseña de una cuenta ${cuenta} contesta igual`, { timeout: 5_000 }, async (t) => {
    persona = { ...persona, identities: [{ provider }] };

    const respuesta = await conElCorreoMudo(t, () => solicitarRecuperacion({ email: persona.email }));

    assert.equal(respuesta.ok, true);
  });
}

test('un aviso que no se pudo enviar queda por repetir, con su ventana abierta', { timeout: 5_000 }, async (t) => {
  const resultado = await conElCorreoMudo(t, () => runAlertDispatch(new Date('2026-12-23T10:05:00.000Z')));

  assert.equal(resultado.failed, 1);
  const [aviso] = persona.user_metadata.radar_alerts as Array<{ lastCheckedAt: string; lastDeliveryStatus?: string }>;
  assert.equal(aviso.lastDeliveryStatus, 'failed');
  assert.equal(aviso.lastCheckedAt, REVISADO);
});
