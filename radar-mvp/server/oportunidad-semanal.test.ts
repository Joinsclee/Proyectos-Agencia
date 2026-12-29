import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Destacados } from './destacados.js';
import { crearBuscador, elegirOportunidad, sigueValiendo, sinLaQueAbre, type Medida } from './oportunidad-semanal.js';

const FOTOS = ['https://fotos.radar.example/1.jpg', 'https://fotos.radar.example/2.jpg'];
const ficha = (id: string, descuento: number): any => ({
  id, price: 300, discount_pct: descuento, crece_tier: 'oportunidad_fuerte', image_url: FOTOS[0], features: { images: [FOTOS[0]] },
  _kind: 'portal', _destacado: { fuente: 'portal', descuento },
});
const bloques = (...fichas: any[]): any[] => [
  { id: 'portal', grupos: [{ clave: 'x', fichas, preview: fichas.length }] },
  { id: 'bancos', grupos: [{ clave: 'x', fichas: [ficha('banco', 59)], preview: 1 }] },
];
const medida = (cambios: { fotos?: string[]; total?: number; tier?: string } = {}): Medida => ({
  fila: { id: 'x', image_url: FOTOS[0], features: { images: cambios.fotos ?? FOTOS } },
  verdict: {
    crece_tier: cambios.tier ?? 'oportunidad_fuerte', discount_pct: 51, crece_index: 0.49, cascada_nivel: 'barrio',
    market_ppm2: 6_000_000, candidate_ppm2: 2_940_000,
  } as any,
  parecidos: { total: cambios.total ?? 57, ninguno_pide_menos: true, puntos: [[60, 1]] },
});

test('sale la de mayor descuento de portales, con las cifras recién medidas', async () => {
  const r = await elegirOportunidad(bloques(ficha('a', 30), ficha('b', 54)), async () => medida());
  assert.equal(r?.ficha.id, 'b', 'ni la de menor descuento ni la de un banco');
  assert.equal((r!.ficha as any).discount_pct, 51, 'la cifra es la de hoy, no la guardada');
  assert.deepEqual((r!.ficha as any).features.images, FOTOS);
});

test('sin dos fotos, sin veinte parecidos o si ya no son tres estrellas, pasa a la siguiente', async () => {
  const malas: Record<string, Medida> = {
    a: medida({ fotos: [FOTOS[0]!, FOTOS[0]!] }), b: medida({ total: 19 }), c: medida({ tier: 'oportunidad' }), d: medida(),
  };
  const r = await elegirOportunidad(bloques(ficha('a', 58), ficha('b', 57), ficha('c', 56), ficha('d', 40)), async (id) => malas[id]!);
  assert.equal(r?.ficha.id, 'd');
});

test('si una falla se avisa y se prueba otra; si ninguna cumple, la portada abre sin ella', async () => {
  const avisos: string[] = [];
  const medir = async (id: string) => { if (id === 'a') throw new Error('sin base'); return medida({ total: 3 }); };
  assert.equal(await elegirOportunidad(bloques(ficha('a', 58), ficha('b', 57)), medir, (m) => avisos.push(m)), null);
  assert.equal(avisos.length, 1);
});

test('si ninguna cumplió descansa una hora; si algo falló o no se pudo guardar, lo intenta en el próximo refresco', async () => {
  let [medidas, minuto, cabe] = [0, 0, true];
  let medir = async (): Promise<Medida> => medida({ total: 3 });
  const guardadas: unknown[] = [];
  const buscar = crearBuscador(
    async () => { medidas += 1; return medir(); },
    ({ semanal }) => { if (cabe) guardadas.push(semanal); return cabe; }, () => {}, () => minuto * 60_000,
  );
  const portada = { semana: 52, bloques: bloques(ficha('a', 58)) } as unknown as Destacados;
  const enElMinuto = async (m: number) => { minuto = m; medidas = 0; await buscar(portada); return medidas; };

  assert.deepEqual([await enElMinuto(100), await enElMinuto(110), await enElMinuto(161)], [1, 0, 1]);
  medir = async () => { throw new Error('sin base'); };
  assert.deepEqual([await enElMinuto(230), await enElMinuto(240)], [1, 1]);
  medir = async () => medida();
  cabe = false;
  assert.deepEqual([await enElMinuto(250), await enElMinuto(260), guardadas.length], [1, 1, 0]);
  cabe = true;
  assert.deepEqual([await enElMinuto(270), guardadas.length], [1, 1]);
});

test('se conserva toda la semana mientras siga publicada y al mismo precio', () => {
  const semanal = { ficha: ficha('a', 58) } as any;
  const antes = { semana: 52, bloques: [], semanal } as unknown as Destacados;
  const ahora = (semana: number, ...f: any[]) => ({ semana, bloques: bloques(...f) }) as unknown as Destacados;
  assert.equal(sigueValiendo(antes, ahora(52, ficha('a', 58))), semanal);
  assert.equal(sigueValiendo(antes, ahora(53, ficha('a', 58))), null, 'otra semana');
  assert.equal(sigueValiendo(antes, ahora(52, ficha('b', 58))), null, 'ya no está');
  assert.equal(sigueValiendo(antes, ahora(52, { ...ficha('a', 58), price: 400 })), null, 'cambió de precio');
  assert.equal(sigueValiendo(null, ahora(52)), null);
});

test('la que abre no se repite debajo', () => {
  const [portal, banco] = sinLaQueAbre(bloques(ficha('a', 58), ficha('b', 57)), 'a');
  assert.deepEqual(portal!.grupos[0]!.fichas.map((f) => f.id), ['b']);
  assert.equal(portal!.grupos[0]!.preview, 1);
  assert.equal(banco!.grupos[0]!.fichas.length, 1);
});
