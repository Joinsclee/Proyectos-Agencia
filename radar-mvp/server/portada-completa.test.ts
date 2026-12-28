/**
 * La portada mira TODOS los avisos que cumplen, no solo los de mayor rebaja.
 *
 * PostgREST corta cada respuesta en mil filas y no avisa. Quedarse con la primera
 * respuesta trae de vuelta el fallo que la hacía parecer rota: las de mayor rebaja
 * del país son de tres o cuatro ciudades y casi todas dicen el mismo porcentaje.
 *
 * La base de aquí es de mentira y contesta como la real: ordenada y de mil en mil.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

// Antes de cargar nada: aunque haya un `.env` de verdad al lado, estas mandan.
process.env.SUPABASE_URL = 'https://base-de-mentira.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'clave-de-mentira-para-las-pruebas';

const FILAS_POR_RESPUESTA = 1000;

const aviso = (n: number, city: string, descuento: number) => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  source: 'fincaraiz', city, zone: 'centro', type: 'apartment',
  price: 200_000_000 + n, area_m2: 80, discount_pct: descuento,
  crece_tier: 'oportunidad_fuerte', cascada_nivel: 'barrio', is_high: true,
  image_url: `https://fotos.radar.example/${n}.jpg`,
});

/** Las tres mil de mayor rebaja, en tres ciudades; detrás, otras veinte ciudades. */
const AVISOS = [
  ...Array.from({ length: 3000 }, (_, i) => aviso(i, ['bogota', 'medellin', 'cali'][i % 3], 54)),
  ...Array.from({ length: 1300 }, (_, i) => aviso(3000 + i, `ciudad-${i % 20}`, 53 - (i % 28))),
];

const contestar = (filas: unknown[]) => new Response(JSON.stringify(filas), {
  status: 200, headers: { 'content-type': 'application/json' },
});

test('la portada reparte entre todos los avisos que cumplen, aunque pasen de tres mil', async () => {
  const pedidas: URLSearchParams[] = [];
  globalThis.fetch = (async (url: string | URL) => {
    const { pathname, searchParams: q } = new URL(String(url));
    if (!pathname.endsWith('/inmuebles') || q.get('source') !== 'eq.fincaraiz') return contestar([]);
    pedidas.push(q);
    const desde = Number(q.get('offset') ?? 0);
    const cuantas = Math.min(Number(q.get('limit') ?? Infinity), FILAS_POR_RESPUESTA);
    return contestar(AVISOS.slice(desde, desde + cuantas));
  }) as typeof fetch;

  const { destacados } = await import('./queries.js');
  const { bloques } = await destacados();
  const portales = bloques.find((b) => b.id === 'portal')!;
  const { fichas, preview } = portales.grupos[0];

  assert.equal(new Set(fichas.slice(0, preview).map((f) => f.city)).size, 10, 'diez a la vista, de diez ciudades');
  assert.equal(new Set(fichas.map((f) => f.city)).size, 23, 'y al desplegar, las veintitrés ciudades que hay');
  // Sin un orden que desempate, la base puede entregar la misma fila en dos páginas.
  assert.ok(pedidas.every((q) => /(^|,)id(\.|$)/.test(q.get('order') ?? '')), 'cada página desempata por id');
});
