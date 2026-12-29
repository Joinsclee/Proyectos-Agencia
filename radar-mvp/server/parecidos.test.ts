import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ComparableUsado } from '../engine/comparables.js';
import { redactar } from './acceso.js';
import { MAX_PUNTOS, porQueNoSeCompara, resumirParecidos } from './parecidos.js';

const comparable = (ppm2: number, area = 100): ComparableUsado => ({
  source_id: `s${ppm2}`, type: 'apartment', zone: 'laureles', area_m2: area, price: ppm2 * area, ppm2,
  stratum: 4, url: 'https://avisos.radar.example/1',
});

test('de cada parecido salen el área y el precio, y nada que lleve al aviso', () => {
  const r = resumirParecidos([comparable(5_000_000), comparable(3_000_000, 80)], 2_000_000)!;
  assert.deepEqual(r, { total: 2, ninguno_pide_menos: true, puntos: [[80, 240_000_000], [100, 500_000_000]] });
  assert.doesNotMatch(JSON.stringify(r), /http|laureles|s5000000/);
});

test('con más de sesenta sale una muestra repartida, y el total sigue siendo el de verdad', () => {
  const r = resumirParecidos(Array.from({ length: 200 }, (_, i) => comparable(1_000_000 + i * 10_000)), 1_500_000)!;
  assert.equal(r.total, 200);
  assert.equal(r.puntos.length, MAX_PUNTOS);
  assert.equal(r.ninguno_pide_menos, false);
  assert.equal(r.puntos[0]![1], 100_000_000, 'el más barato entra');
  assert.equal(r.puntos.at(-1)![1], 299_000_000, 'y el más caro también');
});

test('sin parecidos no hay nada que dibujar', () => {
  assert.equal(resumirParecidos([], 1), null);
  assert.equal(resumirParecidos(undefined, 1), null);
});

test('una ficha sin comparación dice qué pasó', () => {
  const base = { type: 'apartment', price: 300_000_000, area_m2: 60, crece_tier: null };
  assert.equal(porQueNoSeCompara({ ...base, crece_tier: 'mercado' }), null);
  assert.equal(porQueNoSeCompara({ ...base, area_m2: null }), 'area');
  assert.equal(porQueNoSeCompara({ ...base, area_m2: null, features: { solo_una_parte: true } }), 'parte');
  assert.equal(porQueNoSeCompara({ ...base, area_m2: 3 }), 'datos');
  assert.equal(porQueNoSeCompara({ ...base, price: 900_000_000_000 }), 'datos');
  assert.equal(porQueNoSeCompara(base), 'parecidos');
  assert.equal(porQueNoSeCompara({ minimum_bid: 1, crece_tier: null }), null, 'un remate no se compara así');
});

test('el motivo viaja en todas las respuestas, también con la ficha cerrada', () => {
  const fila = { id: '1', type: 'apartment', price: 300_000_000, area_m2: null, crece_tier: null };
  assert.equal((redactar(fila, { completa: true } as any) as any)._sin_comparar, 'area');
  assert.equal((redactar(fila, { completa: false, requiere: 'registro' } as any) as any)._sin_comparar, 'area');
});
