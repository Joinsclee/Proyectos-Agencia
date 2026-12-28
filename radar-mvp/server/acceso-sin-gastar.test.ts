/**
 * El acceso que se consulta SIN gastar.
 *
 * El reporte y el análisis con IA son parte de lo que se vende, pero pedirlos no
 * es abrir la ficha: si restaran del cupo, quien pide un análisis perdería una de
 * sus veinte sin haberla visto. Así que solo se responde a quien ya la tiene
 * abierta, y a los demás se les dice qué les falta.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { accesoSinGastar } from './acceso.js';

const PERIODO = '2026-12';
const DE_PAGO = { id: 'casa-1', crece_tier: 'oportunidad_fuerte' };
const LIBRE = { id: 'casa-2', crece_tier: 'mercado' };
const REMATE_DE_PAGO = { id: 'remate-1', origen_demandante: 'bancario', appraisal_value: 100_000_000, minimum_bid: 70_000_000 };

const cuenta = (plan: string, desbloqueadas: string[] = []) => ({ plan, cupo: { periodo: PERIODO, desbloqueadas } });
const veinte = Array.from({ length: 20 }, (_, i) => `otra-${i}`);

test('sin cuenta, una ficha de pago pide registrarse', () => {
  const acceso = accesoSinGastar(null, 'banco', 'casa-1', DE_PAGO);
  assert.equal(acceso.completa, false);
  assert.equal(acceso.requiere, 'registro');
});

test('sin cuenta, una ficha que es libre para todos sigue libre', () => {
  assert.equal(accesoSinGastar(null, 'portal', 'casa-2', LIBRE).completa, true);
});

test('la cuenta gratis que ya la abrió la tiene abierta, y la que no, no', () => {
  assert.equal(accesoSinGastar(cuenta('free', ['casa-1']), 'banco', 'casa-1', DE_PAGO).completa, true);

  const sinAbrir = accesoSinGastar(cuenta('free', ['otra']), 'banco', 'casa-1', DE_PAGO);
  assert.equal(sinAbrir.completa, false);
  assert.equal(sinAbrir.requiere, 'cupo');

  const agotada = accesoSinGastar(cuenta('free', veinte), 'banco', 'casa-1', DE_PAGO);
  assert.equal(agotada.requiere, 'suscripcion');
});

test('preguntar no apunta nada en el cupo', () => {
  const quien = cuenta('free', ['otra']);
  accesoSinGastar(quien, 'banco', 'casa-1', DE_PAGO);
  assert.deepEqual(quien.cupo, { periodo: PERIODO, desbloqueadas: ['otra'] });
});

test('con el plan de pago está abierta siempre', () => {
  assert.equal(accesoSinGastar(cuenta('suscrito'), 'banco', 'casa-1', DE_PAGO).completa, true);
});

test('un remate se decide por su propia tabla y no por la categoría', () => {
  // Un remate no trae `crece_tier`: mirado como inmueble saldría «libre».
  assert.equal(accesoSinGastar(null, 'remate', 'remate-1', REMATE_DE_PAGO).completa, false);
  assert.equal(accesoSinGastar(cuenta('free', ['remate-1']), 'remate', 'remate-1', REMATE_DE_PAGO).completa, true);
});
