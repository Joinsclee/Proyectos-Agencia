/**
 * Cada persona recibe SU sesión, aunque dos lleguen a la vez.
 *
 * El cliente de Supabase guarda dentro la última sesión y solo admite una
 * renovación en vuelo: si entra otra mientras tanto, devuelve la primera a las
 * dos. En un navegador es lo correcto (hay una sola persona); en el servidor, con
 * un cliente compartido, quien renovaba al mismo tiempo que otro recibía la
 * cuenta del otro.
 *
 * El servicio de identidad es un servidor local que contesta como el de Supabase:
 * a cada token de refresco, la sesión de su dueño, con la demora de una red real.
 */
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, beforeEach, test } from 'node:test';

const UNA_HORA = 3_600;
const base64url = (o: unknown): string => Buffer.from(JSON.stringify(o)).toString('base64url');
const ahoraEnSegundos = (): number => Math.floor(Date.now() / 1_000);

/** Los tokens de refresco que le han llegado al servicio, en orden. */
let refrescosUsados: string[] = [];
/** Cuánto dura la sesión que se entrega al iniciar sesión. */
let duracionAlEntrar = UNA_HORA;

function sesionDe(quien: string, duraSegundos: number) {
  const vence = ahoraEnSegundos() + duraSegundos;
  return {
    access_token: `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url({ sub: quien, exp: vence })}.firma`,
    refresh_token: `refresco-de-${quien}`,
    token_type: 'bearer',
    expires_in: duraSegundos,
    expires_at: vence,
    user: {
      id: quien, aud: 'authenticated', role: 'authenticated', email: `${quien}@ejemplo.co`,
      app_metadata: { provider: 'email' }, user_metadata: {}, identities: [],
      created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
    },
  };
}

async function cuerpoDe(req: IncomingMessage): Promise<Record<string, string>> {
  let crudo = '';
  for await (const trozo of req) crudo += trozo;
  return JSON.parse(crudo);
}

const identidad = createServer(async (req, res) => {
  const cuerpo = await cuerpoDe(req);
  const renueva = (req.url ?? '').includes('grant_type=refresh_token');
  if (renueva) refrescosUsados.push(cuerpo.refresh_token);
  const quien = renueva ? cuerpo.refresh_token.replace('refresco-de-', '') : cuerpo.email.split('@')[0];
  await new Promise((r) => setTimeout(r, 60));
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(sesionDe(quien, renueva ? UNA_HORA : duracionAlEntrar)));
});
await new Promise<void>((listo) => { identidad.listen(0, '127.0.0.1', listo); });

process.env.SUPABASE_URL = `http://127.0.0.1:${(identidad.address() as AddressInfo).port}`;
process.env.SUPABASE_SERVICE_ROLE_KEY = 'x'.repeat(40);
const { loginUser, refreshSession } = await import('./auth.js');

/** De quién es la sesión que devolvió el servidor, leído del propio token. */
function duenoDe(resultado: { ok: boolean; token?: string }): string {
  assert.ok(resultado.ok && resultado.token, `no hubo sesión: ${JSON.stringify(resultado)}`);
  return JSON.parse(Buffer.from(resultado.token.split('.')[1], 'base64url').toString()).sub;
}

beforeEach(() => {
  refrescosUsados = [];
  duracionAlEntrar = UNA_HORA;
});
after(() => {
  identidad.closeAllConnections();
  identidad.close();
});

test('dos personas que renuevan a la vez reciben cada una su propia sesión', async () => {
  const [ana, beto] = await Promise.all([
    refreshSession({ refreshToken: 'refresco-de-ana' }),
    refreshSession({ refreshToken: 'refresco-de-beto' }),
  ]);

  assert.equal(duenoDe(ana), 'ana');
  assert.equal(duenoDe(beto), 'beto');
});

test('renovar la sesión de una persona no gasta el token de quien entró antes', async () => {
  // El token de refresco es de un solo uso: si el servidor canjea el de Ana sin
  // que ella lo pida, la próxima vez que su navegador lo use la echa fuera.
  duracionAlEntrar = 1; // la de Ana ya está a punto de caducar cuando llega Beto
  await loginUser({ email: 'ana@ejemplo.co', password: 'una-clave-larga' });

  await refreshSession({ refreshToken: 'refresco-de-beto' });

  assert.deepEqual(refrescosUsados, ['refresco-de-beto']);
});
