/**
 * Poner una contraseña nueva: solo con el enlace del correo, y quedando dentro.
 *
 * El servicio de identidad es un servidor local que se porta como el de Supabase en
 * las dos cosas que importan aquí: apunta en cada sesión cómo se abrió (`amr`) y, al
 * cambiar una contraseña, cierra todas las de esa persona. Las dos se comprobaron
 * contra Supabase Auth 2.200.0, el que usa el proyecto.
 */
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, beforeEach, test } from 'node:test';

const CLAVE_DE_SIEMPRE = 'la-de-siempre-1';
const NUNCA_CADUCA = 4_000_000_000;
const ana = {
  id: '3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b', aud: 'authenticated', role: 'authenticated', email: 'ana@ejemplo.co',
  app_metadata: { provider: 'email' }, user_metadata: {}, identities: [],
  created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
};

let clave: string;
let sesionesAbiertas: Set<string>;
let dejaEntrar: boolean;

const base64url = (o: unknown): string => Buffer.from(JSON.stringify(o)).toString('base64url');

/** Abre una sesión de Ana de esa forma, hace esos minutos, y devuelve su token. */
function abrirSesion(metodo?: string, haceMinutos = 1): string {
  const carga = {
    sub: ana.id, exp: NUNCA_CADUCA, numero: sesionesAbiertas.size,
    ...(metodo ? { amr: [{ method: metodo, timestamp: Math.floor(Date.now() / 1000) - haceMinutos * 60 }] } : {}),
  };
  const token = `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url(carga)}.firma`;
  sesionesAbiertas.add(token);
  return token;
}

async function cuerpoDe(req: IncomingMessage): Promise<Record<string, string>> {
  let crudo = '';
  for await (const trozo of req) crudo += trozo;
  return crudo ? JSON.parse(crudo) : {};
}

const identidad = createServer(async (req, res) => {
  const { pathname } = new URL(req.url ?? '/', 'http://identidad.local');
  const cuerpo = await cuerpoDe(req);
  const contestar = (estado: number, datos: unknown): void => {
    res.writeHead(estado, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(datos));
  };

  if (pathname === '/auth/v1/user') {
    const abierta = sesionesAbiertas.has((req.headers.authorization ?? '').replace('Bearer ', ''));
    contestar(abierta ? 200 : 403, abierta ? ana : { error_code: 'session_not_found', msg: 'Session does not exist' });
  } else if (pathname === `/auth/v1/admin/users/${ana.id}` && req.method === 'PUT') {
    clave = cuerpo.password;
    sesionesAbiertas.clear();
    contestar(200, ana);
  } else if (pathname === '/auth/v1/token' && !dejaEntrar) {
    contestar(500, { msg: 'el servicio no responde' });
  } else if (pathname === '/auth/v1/token' && cuerpo.password === clave) {
    contestar(200, {
      access_token: abrirSesion('password'), refresh_token: 'refresco-nuevo', token_type: 'bearer',
      expires_in: 3_600, expires_at: NUNCA_CADUCA, user: ana,
    });
  } else {
    contestar(400, { error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
  }
});
await new Promise<void>((listo) => { identidad.listen(0, '127.0.0.1', listo); });

process.env.SUPABASE_URL = `http://127.0.0.1:${(identidad.address() as AddressInfo).port}`;
process.env.SUPABASE_SERVICE_ROLE_KEY = 'x'.repeat(40);
const { restablecerPassword } = await import('./recuperar-password.js');
const { getUserFromToken } = await import('./favorites.js');

beforeEach(() => {
  clave = CLAVE_DE_SIEMPRE;
  sesionesAbiertas = new Set();
  dejaEntrar = true;
});
after(() => {
  identidad.closeAllConnections();
  identidad.close();
});

test('la sesión de alguien que ya estaba dentro no sirve para ponerle otra contraseña', async () => {
  // Robada, o dejada abierta en un computador ajeno: con ella se podía cambiar la
  // contraseña sin saber la anterior, y quedarse con la cuenta.
  for (const metodo of ['password', 'oauth', undefined]) {
    const r = await restablecerPassword({ token: abrirSesion(metodo), password: 'puesta-por-otro-1' });

    assert.equal(r.ok, false, `una sesión abierta con «${metodo ?? 'nada apuntado'}» no viene del correo`);
    assert.equal(clave, CLAVE_DE_SIEMPRE);
  }
});

test('una sesión que nació del correo hace más de una hora ya no sirve para cambiarla', async () => {
  // Quien abre el enlace y no cambia nada se queda dentro. Esa sesión se renueva sola
  // durante semanas y conserva la hora en que se abrió: robada, valía para siempre.
  const r = await restablecerPassword({ token: abrirSesion('otp', 61), password: 'puesta-por-otro-1' });

  assert.equal(r.ok, false);
  assert.equal(clave, CLAVE_DE_SIEMPRE);
});

test('con el enlace del correo se cambia, y la persona queda dentro de verdad', async () => {
  const r = await restablecerPassword({ token: abrirSesion('otp'), password: 'nueva-de-ana-2' });

  assert.equal(clave, 'nueva-de-ana-2');
  assert.ok(r.ok && r.token && r.refreshToken, `falta la sesión con la que seguir: ${JSON.stringify(r)}`);
  assert.equal((await getUserFromToken(r.token))?.id, ana.id, 'la sesión que se entrega tiene que valer');
});

test('si no se puede abrir la sesión nueva, la contraseña queda cambiada igual y se dice que sí', async () => {
  dejaEntrar = false;

  const r = await restablecerPassword({ token: abrirSesion('otp'), password: 'nueva-de-ana-2' });

  assert.equal(clave, 'nueva-de-ana-2');
  assert.deepEqual(r, { ok: true });
});
