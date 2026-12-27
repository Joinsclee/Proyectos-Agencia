/**
 * Cuando la IA falla, la ficha no puede publicar el error del proveedor.
 *
 * Con la cuenta de OpenAI sin saldo, cualquiera que pulsara «Analizar» veía el
 * cuerpo del 429 entero: que no quedaban créditos y el enlace a la facturación.
 * Al usuario no le sirve y de paso cuenta cómo está montado el servicio.
 */
import assert from 'node:assert/strict';
import { after, before, mock, test } from 'node:test';

Object.assign(process.env, {
  SUPABASE_URL: 'https://ejemplo.invalid',
  SUPABASE_SERVICE_ROLE_KEY: 'x'.repeat(40),
  RADAR_DEMO_DATOS: '1', // la base es un volcado en memoria: aquí solo falla la IA
  OPENAI_API_KEY: 'clave-de-prueba',
});

const { analyzeProperty } = await import('./analysis.js');
const { rellenarTablas } = await import('./demo/cliente-falso.js');

const CUERPO_DEL_429 = JSON.stringify({
  error: {
    message: 'You have no credits remaining. Add credits at https://platform.openai.com/settings/billing',
    type: 'insufficient_quota',
    code: 'insufficient_quota',
  },
});

const inmueble = (id: string, price: number) => ({
  id, source: 'bbva', source_id: id, country_code: 'CO', type: 'apartamento', price, area_m2: 60,
  city: 'bogota', zone: 'Cedritos', is_active: true, is_opportunity: false, discount_pct: null,
  features: { lat: 4.72, lng: -74.04, stratum: 4, bedrooms: 2, garages: 1, neighborhood: 'Cedritos' },
});

const remate = {
  id: 'remate-1', source: 'rematandobienes', source_id: 'r-1', country_code: 'CO', property_type: 'apartamento',
  city: 'bogota', department: 'Bogotá D.C.', appraisal_value: 200_000_000, minimum_bid: 140_000_000,
  minimum_bid_pct: 70, auction_date: '2027-03-01', is_active: true, description: 'Apartamento en Cedritos',
  features: { area_m2: 60, stratum: 4 },
};

const registro: string[] = [];

before(() => {
  rellenarTablas({ inmuebles: [inmueble('banco-1', 200_000_000)], remates: [remate] });
  mock.method(globalThis, 'fetch', async () => new Response(CUERPO_DEL_429, { status: 429 }));
  mock.method(console, 'error', (...partes: unknown[]) => { registro.push(partes.map(String).join(' ')); });
});
after(() => mock.restoreAll());

for (const [kind, id] of [['banco', 'banco-1'], ['remate', 'remate-1']] as const) {
  test(`${kind}: sin saldo en la IA, el aviso no nombra al proveedor ni su factura y el error real queda en el registro`, async () => {
    registro.length = 0;

    const r = await analyzeProperty(kind, id);

    assert.equal(r.ok, false);
    assert.ok(r.market, 'el análisis de mercado no depende de la IA y tiene que seguir llegando');
    assert.ok(r.error, 'hay que decirle algo a quien pulsó el botón');
    assert.doesNotMatch(r.error, /openai|credit|billing|quota|http|429/i);
    assert.match(registro.join('\n'), /no credits remaining/, 'sin el error real en el registro no hay forma de arreglarlo');
    assert.match(registro.join('\n'), new RegExp(id));
  });
}
