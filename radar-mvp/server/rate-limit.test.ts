import assert from 'node:assert/strict';
import test from 'node:test';

process.env.SUPABASE_URL ??= 'https://base-de-mentira.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'clave-de-mentira-para-las-pruebas';
const { checkRateLimit, clientAddress, resetRateLimitsForTests } = await import('./rate-limit.js');

test('limita una ventana y permite de nuevo al expirar', () => {
  resetRateLimitsForTests();
  const policy = { limit: 2, windowMs: 1_000 };
  assert.deepEqual(checkRateLimit('login:ip', policy, 0), {
    allowed: true,
    remaining: 1,
    retryAfterSeconds: 1,
  });
  assert.equal(checkRateLimit('login:ip', policy, 100).allowed, true);
  const blocked = checkRateLimit('login:ip', policy, 200);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.equal(checkRateLimit('login:ip', policy, 1_001).allowed, true);
});

test('mantiene contadores separados por usuario y acción', () => {
  resetRateLimitsForTests();
  const policy = { limit: 1, windowMs: 10_000 };
  assert.equal(checkRateLimit('alerts:user-a', policy, 0).allowed, true);
  assert.equal(checkRateLimit('alerts:user-a', policy, 1).allowed, false);
  assert.equal(checkRateLimit('alerts:user-b', policy, 1).allowed, true);
});

const peticionDesde = (conexion: string | undefined, declaradas?: string) => ({
  headers: declaradas === undefined ? {} : { 'x-forwarded-for': declaradas },
  socket: { remoteAddress: conexion },
}) as unknown as Parameters<typeof clientAddress>[0];

// El proxy añade al final la dirección que ve de verdad. Lo de delante lo escribe quien
// llama: con la primera, inventarse una por intento dejaba el login sin límite.
test('la dirección es la que añade el proxy, no la que declara quien llama', () => {
  assert.equal(clientAddress(peticionDesde('10.0.0.2', '181.50.1.7')), '181.50.1.7');
  assert.equal(clientAddress(peticionDesde('10.0.0.2', '1.1.1.1, 181.50.1.7')), '181.50.1.7');
  assert.equal(clientAddress(peticionDesde('10.0.0.2', '2.2.2.2,3.3.3.3,181.50.1.7')), '181.50.1.7');
});

// Con Cloudflare delante del nuestro, la última es la de Cloudflare: contando por ella,
// todas las visitas compartirían el mismo límite.
test('con dos proxies delante la dirección es la que vio el primero', () => {
  assert.equal(clientAddress(peticionDesde('10.0.0.2', '181.50.1.7, 172.70.0.9'), 2), '181.50.1.7');
  assert.equal(clientAddress(peticionDesde('10.0.0.2', '1.1.1.1, 181.50.1.7, 172.70.0.9'), 2), '181.50.1.7');
  assert.equal(clientAddress(peticionDesde('10.0.0.2', '181.50.1.7'), 2), '181.50.1.7', 'llegó sin pasar por el primero');
});

test('sin proxy vale la dirección de la conexión', () => {
  assert.equal(clientAddress(peticionDesde('181.50.1.7')), '181.50.1.7');
  assert.equal(clientAddress(peticionDesde('181.50.1.7', ' ')), '181.50.1.7');
  assert.equal(clientAddress(peticionDesde(undefined)), 'unknown');
});
