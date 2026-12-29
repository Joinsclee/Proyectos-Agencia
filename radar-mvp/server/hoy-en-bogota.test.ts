/**
 * «Hoy» es el día en Colombia.
 *
 * El servidor va en hora UTC: desde las siete de la tarde de Bogotá ya era mañana para él, y
 * las audiencias de ese día desaparecían de la web antes de que terminara.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

process.env.SUPABASE_URL = 'https://base-de-mentira.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'clave-de-mentira-para-las-pruebas';

const OCHO_DE_LA_NOCHE_DEL_27 = Date.parse('2026-12-28T01:00:00Z');

const consultas: Record<string, () => Promise<unknown>> = {
  'el listado de remates': async () => (await import('./queries.js')).queryRemates({}),
  'los demandantes': async () => (await import('./queries.js')).remateBankFacets(),
  'los filtros de remates': async () => (await import('./queries.js')).facetsRemates(),
  'las ciudades del buscador': async () => (await import('./queries.js')).facets('todas'),
  'las cifras de la portada': async () => (await import('./queries.js')).stats(),
  'los destacados de la portada': async () => (await import('./queries.js')).destacados(),
  'las recomendaciones de una zona': async () => (await import('./recommend.js')).recommendInZone({ city: 'cali' } as never),
  'las páginas para buscadores': async () => (await import('./seo.js')).ciudadesDestacadas(),
};

for (const [de, consultar] of Object.entries(consultas)) {
  test(`por la noche, ${de} siguen contando las audiencias de hoy`, async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: OCHO_DE_LA_NOCHE_DEL_27 });
    for (const aviso of ['error', 'warn', 'log'] as const) t.mock.method(console, aviso, () => {});
    const desde: string[] = [];
    t.mock.method(globalThis, 'fetch', async (url: string | URL) => {
      const { pathname, searchParams } = new URL(String(url));
      if (pathname.includes('/rpc/')) return Response.json({ code: 'PGRST202', message: 'no está' }, { status: 404 });
      desde.push(...searchParams.getAll('auction_date'));
      return new Response('[]', { headers: { 'content-type': 'application/json', 'content-range': '*/0' } });
    });

    await consultar();

    assert.ok(desde.length, 'no preguntó por ninguna audiencia');
    assert.deepEqual([...new Set(desde)], ['gte.2026-12-27']);
  });
}
