import type { IncomingMessage } from 'node:http';
import { env } from '../lib/env.js';

export interface RateLimitPolicy {
  limit: number;
  windowMs: number;
}

interface Bucket {
  count: number;
  resetAt: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

const buckets = new Map<string, Bucket>();
let checks = 0;

/**
 * Desde qué dirección llega la petición, para contarle los intentos.
 *
 * Cada proxy añade AL FINAL de `X-Forwarded-For` la dirección que ve, así que con uno
 * delante vale la última. Las de antes las escribe quien llama: con la primera bastaba
 * inventarse una en cada intento para probar contraseñas sin límite.
 *
 * Con Cloudflare delante del nuestro la última es la de Cloudflare y todos compartirían
 * límite: ver «Límite de intentos» en `docs/PRODUCTION_RUNBOOK.md`.
 */
export function clientAddress(req: IncomingMessage, proxies = env.RADAR_PROXIES_DELANTE): string {
  const direcciones = String(req.headers['x-forwarded-for'] ?? '').split(',');
  const laSuya = direcciones.at(-proxies) ?? direcciones[0];
  return (laSuya.trim() || req.socket.remoteAddress || 'unknown').slice(0, 80);
}

export function checkRateLimit(
  key: string,
  policy: RateLimitPolicy,
  now = Date.now(),
): RateLimitResult {
  checks += 1;
  if (checks % 500 === 0) {
    for (const [bucketKey, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(bucketKey);
    }
  }

  const current = buckets.get(key);
  const bucket = !current || current.resetAt <= now
    ? { count: 0, resetAt: now + policy.windowMs }
    : current;
  bucket.count += 1;
  buckets.set(key, bucket);

  return {
    allowed: bucket.count <= policy.limit,
    remaining: Math.max(policy.limit - bucket.count, 0),
    retryAfterSeconds: Math.max(Math.ceil((bucket.resetAt - now) / 1000), 1),
  };
}

export function resetRateLimitsForTests() {
  buckets.clear();
  checks = 0;
}
