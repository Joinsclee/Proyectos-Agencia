import assert from 'node:assert/strict';
import { test } from 'node:test';
import { queFalta, SIN_DIRECCION, type Llaves } from './que-falta.js';

const TODAS: Llaves = {
  RESEND_API_KEY: 'secreto-1', ALERTS_FROM_EMAIL: 'secreto-2', OPENAI_API_KEY: 'secreto-3', FIRECRAWL_API_KEY: 'secreto-4',
  RADAR_ASISTENTE_WEBHOOK: 'secreto-5', RADAR_ASISTENTE_SECRETO: 'secreto-6',
  WOMPI_PUBLIC_KEY: 'secreto-7', WOMPI_INTEGRITY_SECRET: 'secreto-8', WOMPI_EVENTS_SECRET: 'secreto-9',
};
const sin = (...nombres: Array<keyof Llaves>): Llaves => ({ ...TODAS, ...Object.fromEntries(nombres.map((n) => [n, undefined])) });

test('con todo puesto no se avisa de nada', () => {
  assert.deepEqual([queFalta('web', TODAS, false), queFalta('cron', TODAS, false)], [[], []]);
});

test('cada llave que falta dice qué deja apagado, y no enseña ninguna', () => {
  assert.deepEqual(queFalta('web', sin('OPENAI_API_KEY', 'ALERTS_FROM_EMAIL', 'WOMPI_EVENTS_SECRET'), true), [
    SIN_DIRECCION,
    'Falta ALERTS_FROM_EMAIL: no sale ningún correo, ni avisos ni para recuperar la contraseña',
    'Falta OPENAI_API_KEY: las fichas no tienen análisis',
    'Falta WOMPI_EVENTS_SECRET: no se puede pagar',
  ]);
  assert.deepEqual(queFalta('web', sin('RADAR_ASISTENTE_WEBHOOK', 'RADAR_ASISTENTE_SECRETO'), false),
    ['Faltan RADAR_ASISTENTE_WEBHOOK y RADAR_ASISTENTE_SECRETO: el asistente no contesta']);
  assert.doesNotMatch(queFalta('web', sin('OPENAI_API_KEY'), true).join(), /secreto/);
});

test('sin ninguna llave de Wompi no se avisa: es que todavía no se cobra', () => {
  assert.deepEqual(queFalta('web', sin('WOMPI_PUBLIC_KEY', 'WOMPI_INTEGRITY_SECRET', 'WOMPI_EVENTS_SECRET'), false), []);
});

test('al planificador solo se le pide lo que usa', () => {
  assert.deepEqual(queFalta('cron', { ...sin('FIRECRAWL_API_KEY', 'OPENAI_API_KEY') }, false),
    ['Falta FIRECRAWL_API_KEY: no se cargan Davivienda ni Bancolombia']);
});
