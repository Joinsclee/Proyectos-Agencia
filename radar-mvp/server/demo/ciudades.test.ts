/**
 * Elegir una ciudad trae lo que tiene cada fuente, aunque una la escriba distinto.
 *
 * El nombre que se elige puede venir de otra fuente: «Todas» ofrece cada ciudad una vez,
 * con su forma más corta. Se prueba sobre las consultas de verdad, con datos inventados.
 */
import assert from 'node:assert/strict';
import { before, test } from 'node:test';

let consultas: typeof import('../queries.js');

/** Como llega del aviso: con el departamento entre paréntesis y un espacio invisible detrás. */
const FORMA_RARA = 'pitalito (huila)\u200b';

before(async () => {
  // El cliente se elige al cargar `lib/supabase`, así que el entorno va antes.
  process.env.RADAR_DEMO_DATOS = '1';
  const { rellenarTablas } = await import('./cliente-falso.js');
  const { tablasDeMuestra } = await import('./muestra.js');
  const { inmuebles, remates } = tablasDeMuestra();
  const delPortal = inmuebles.find((i) => i.source === 'fincaraiz');
  const delBanco = inmuebles.find((i) => i.source === 'bbva');
  rellenarTablas({
    inmuebles: [
      { ...delPortal, id: 'portal-pitalito', city: 'pitalito' },
      { ...delPortal, id: 'portal-cali', city: 'cali' },
      { ...delBanco, id: 'banco-pitalito', city: FORMA_RARA },
      { ...delBanco, id: 'banco-cali', city: 'cali' },
    ],
    remates: [
      { ...remates[0], id: 'remate-pitalito', city: FORMA_RARA },
      { ...remates[0], id: 'remate-cali', city: 'cali' },
    ],
  });
  consultas = await import('../queries.js');
});

test('la ciudad se ofrece una vez, y elegirla trae las tres fuentes', async () => {
  assert.deepEqual((await consultas.facets('todas')).cities, ['cali', 'pitalito']);
  const { data } = await consultas.queryTodas({ city: 'pitalito' });
  assert.deepEqual(data.map((d) => d.id).sort(), ['banco-pitalito', 'portal-pitalito', 'remate-pitalito']);
});

test('también en la sección de una fuente que solo la escribe de la forma rara', async () => {
  assert.deepEqual((await consultas.queryBancos({ city: 'pitalito' })).data.map((d) => d.id), ['banco-pitalito']);
  assert.deepEqual((await consultas.queryRemates({ city: 'pitalito' })).data.map((d) => d.id), ['remate-pitalito']);
});
