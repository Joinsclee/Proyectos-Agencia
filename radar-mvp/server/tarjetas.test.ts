/**
 * Las tarjetas y las filas (`server/public/tarjetas.js`): qué dicen de cada inmueble.
 *
 * Se cargan como en el navegador, con `nombres.js` y `regla.js` delante.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';

import { textoDe } from './demo/pagina-de-prueba.js';

const contexto = vm.createContext({});
for (const guion of ['nombres.js', 'regla.js', 'tarjetas.js']) {
  vm.runInContext(await readFile(new URL(`./public/${guion}`, import.meta.url), 'utf8'), contexto);
}
const { tarjeta, fila, filaDeRemate, tablero, siluetas, diasHasta } = contexto.RadarTarjetas;

const HOY = new Date(2026, 11, 28, 15);
const APTO = {
  id: '7', type: 'apartment', source: 'fincaraiz', city: 'medellin', zone: 'laureles', price: 470_000_000, area_m2: 62,
  discount_pct: 53.2, crece_tier: 'oportunidad_fuerte', cascada_nivel: 'barrio', features: { bedrooms: 2, bathrooms: 1 },
};
const REMATE = {
  id: '9', property_type: 'farm', city: 'libano', department: 'tolima', area_m2: 12_000, minimum_bid: 560_000_000, minimum_bid_pct: 70,
  appraisal_value: 800_000_000, auction_date: '2027-02-02',
};
const opciones = (mas = {}) => ({ href: '/?kind=portal&id=7', foto: 'https://fotos.radar.example/7.jpg', modulos: { habitaciones: true, banos: true }, hoy: HOY, ...mas });
const dice = (html: string): string => textoDe(html).replace(/\s+/g, ' ').trim();

test('la tarjeta dice la valoración, el precio, la diferencia y contra qué se compara', () => {
  const html = tarjeta(APTO, 'portal', opciones());
  const texto = dice(html);
  for (const parte of ['Oportunidad Fuerte', '$470 millones', '53% menos', 'Apartamento, 62 m², 2 hab, 1 baño', 'Laureles, Medellín', 'FincaRaíz']) {
    assert.ok(texto.includes(parte), `falta «${parte}» en: ${texto}`);
  }
  assert.match(html, /<article class="card es-fuerte" data-ficha="portal:7"/);
  assert.match(texto, /Precio medio de su sector: \$1\.\d{3} millones/);
});

test('un solo enlace para el teclado, a la dirección de la ficha', () => {
  for (const html of [tarjeta(APTO, 'portal', opciones()), fila(APTO, 'portal', opciones()), filaDeRemate(REMATE, opciones())]) {
    assert.equal(html.match(/<a /g)?.length, 1);
    assert.match(html, /<a class="card-open" href="\/\?kind=portal&amp;id=7"/);
  }
});

test('el borde dorado es solo de Oportunidad Fuerte', () => {
  for (const tier of ['oportunidad', 'interesante', 'mercado', null]) {
    assert.doesNotMatch(tarjeta({ ...APTO, crece_tier: tier }, 'portal', opciones()), /es-fuerte/);
  }
});

test('sin foto se ve el área, y quién no la envió', () => {
  assert.match(dice(tarjeta(APTO, 'portal', opciones({ foto: null }))), /62 m² El aviso no trae foto/);
  assert.match(dice(tarjeta({ ...APTO, source: 'bbva' }, 'banco', opciones({ foto: null }))), /62 m² El banco no envió foto/);
  assert.doesNotMatch(dice(tarjeta({ ...APTO, area_m2: null }, 'portal', opciones({ foto: null }))), /null|0 m²/);
});

test('lo que no se sabe no se escribe', () => {
  const lote = tarjeta({ ...APTO, type: 'lot', zone: 'Medellín', features: { bedrooms: 3, bathrooms: -1 } }, 'portal', opciones({ modulos: {} }));
  assert.doesNotMatch(dice(lote), /hab|baño|Medellín, Medellín/);
  const sin = dice(tarjeta({ ...APTO, crece_tier: null, discount_pct: null, _sin_comparar: 'area' }, 'portal', opciones()));
  assert.match(sin, /Sin área publicada/);
  assert.doesNotMatch(sin, /%/);
});

test('con cuenta gratis dice qué cuesta abrirla', () => {
  assert.match(dice(tarjeta({ ...APTO, _acceso: { requiere: 'cupo' } }, 'portal', opciones({ limite: 20 }))), /Usa 1 de tus 20/);
  assert.match(dice(fila({ ...APTO, _acceso: { desbloqueada: true } }, 'portal', opciones({ limite: 20 }))), /Ya la abriste/);
  assert.doesNotMatch(dice(tarjeta({ ...APTO, _acceso: { requiere: 'registro' } }, 'portal', opciones({ limite: 20 }))), /Usa 1/);
});

test('los avisos repetidos se cuentan', () => {
  assert.match(dice(tarjeta({ ...APTO, _iguales: 10 }, 'portal', opciones())), /×10 iguales/);
});

test('un remate dice cuánto falta, desde cuánto se ofrece y si se remata solo una parte', () => {
  const texto = dice(filaDeRemate({ ...REMATE, cuota_parte: 50 }, opciones()));
  for (const parte of ['36 días', '$560 millones', '70% del avalúo de $800 millones', '12.000 m²', '2 de febrero', 'Solo se remata el 50% del bien']) {
    assert.ok(texto.includes(parte), `falta «${parte}» en: ${texto}`);
  }
});

test('la postura se destaca solo cuando ya bajó del 70% del avalúo', () => {
  const con = (minimum_bid: number, minimum_bid_pct: number | null = null) => filaDeRemate({ ...REMATE, minimum_bid, minimum_bid_pct }, opciones());
  assert.doesNotMatch(con(560_000_000), /es-baja/);
  assert.doesNotMatch(con(560_000_000, 69.98), /es-baja/, 'el redondeo del juzgado no es una rebaja');
  assert.match(con(320_000_000), /<b class="es-baja">40% del avalúo<\/b> de \$800 millones/);
});

test('la fila dice el precio medio con su nombre, y calla si no hay comparación', () => {
  assert.match(dice(fila(APTO, 'portal', opciones())), /Precio medio de su sector: \$1\.\d{3}/);
  assert.match(fila({ ...APTO, discount_pct: -12, crece_tier: null }, 'portal', opciones()), /fila-medio es-mas/);
  for (const html of [fila({ ...APTO, crece_tier: null, discount_pct: null }, 'portal', opciones()), fila(REMATE, 'remate', opciones())]) {
    assert.doesNotMatch(html, /fila-medio/);
  }
});

test('la audiencia de mañana, la de hoy, la pasada y la que no tiene fecha', () => {
  const con = (auction_date: string | null) => dice(filaDeRemate({ ...REMATE, auction_date }, opciones()));
  assert.match(con('2026-12-29'), /Mañana/);
  assert.match(con('2026-12-28'), /Hoy/);
  assert.match(con('2026-12-27'), /Audiencia realizada/);
  assert.match(con(null), /Fecha por confirmar/);
  // A las once de la noche, mañana sigue siendo mañana.
  assert.equal(diasHasta('2026-12-29', new Date(2026, 11, 28, 23, 30)), 1);
  assert.equal(diasHasta('2026-12-28', new Date(2026, 11, 28, 0, 5)), 0);
});

test('un remate sin tipo lo dice', () => {
  assert.match(dice(filaDeRemate({ ...REMATE, property_type: 'other' }, opciones())), /Tipo por confirmar/);
});

test('en una lista mezclada, el remate cabe en la misma tabla sin prometer un precio de mercado', () => {
  for (const html of [fila(REMATE, 'remate', opciones({ foto: null })), tarjeta(REMATE, 'remate', opciones({ foto: null }))]) {
    const texto = dice(html);
    assert.match(texto, /Finca en Líbano/);
    assert.match(texto, /70% del avalúo de \$800 millones/);
    assert.doesNotMatch(texto, /comparables|menos|undefined|NaN/);
  }
});

test('lo que escribe un aviso no se convierte en HTML', () => {
  const mala = { ...APTO, zone: '<img src=x onerror=alert(1)>', _iguales: '<b>', id: '"><script>' };
  for (const html of [tarjeta(mala, 'portal', opciones()), fila(mala, 'portal', opciones())]) {
    assert.doesNotMatch(html, /<img src=x|<script>/);
  }
});

test('las siluetas tienen la forma de lo que va a llegar', () => {
  assert.equal(siluetas(9, 'fotos').match(/skeleton-card/g)?.length, 9);
  assert.equal(siluetas(9, 'lista').match(/skeleton-card es-fila/g)?.length, 9);
  assert.match(tablero('lista'), /Precio, en millones/);
  assert.match(tablero('dias'), /Postura mínima/);
  assert.equal(tablero('fotos'), '');
});
