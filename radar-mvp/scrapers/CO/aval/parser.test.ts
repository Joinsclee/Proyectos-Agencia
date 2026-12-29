/**
 * El boletín de Aval, página a página.
 *
 * El 28/12/2026 se perdían 92 de sus 291 fichas sin que ninguna carga lo dijera: las que el banco
 * acababa de rebajar («Nuevo Valor ↓») y las de tipos escritos de otra forma. Las páginas de aquí
 * son inventadas, con la forma de las suyas.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { leerPagina, sinRepetir, type AvalFields } from './parser.js';

const CABECERA = '  Tipo de inmueble            Área construida m²            Código de inmueble';
const pagina = ({
  precio = '  $154.000.000', linea = '  Apartamento                 52.30 m²                      BA10001', cabecera = CABECERA,
  ciudad = 'Cali - Valle del Cauca', direccion = 'Calle 1 No. 2-03', descripcion = 'Dos alcobas y balcón.', observaciones = 'Se entrega como está.',
} = {}) => [
  '  Inicio', '  ¡Oferta ya!', precio, '  Precio de venta', linea, cabecera, `  ${direccion}`, '  Dirección',
  `  ${ciudad}`, '  Ciudad', '  Descripción', `  ${descripcion}`, '  Observaciones', `  ${observaciones}`, '  El valor de venta está sujeto a cambios.',
].join('\n');
const ficha = (cambios: Parameters<typeof pagina>[0] = {}): AvalFields => {
  const leida = leerPagina(pagina(cambios));
  assert.equal(leida.que, 'ficha', JSON.stringify(leida));
  return (leida as { campos: AvalFields }).campos;
};

test('una ficha normal se lee entera', () => {
  const { price, type, area_m2, source_id, city, address, description, observaciones } = ficha();
  assert.deepEqual(
    { price, type, area_m2, source_id, city, address, description, observaciones },
    { price: 154_000_000, type: 'apartment', area_m2: 52.3, source_id: 'BA10001', city: 'Cali', address: 'Calle 1 No. 2-03',
      description: 'Dos alcobas y balcón.', observaciones: 'Se entrega como está.' },
  );
});

test('una rebaja o un inmueble nuevo se lee igual, esté la etiqueta donde esté', () => {
  for (const precio of ['  $90.500.000      Nuevo Valor ↓', '  $90.500.000\n  Nuevo Valor ↑', '  Nuevo Inmueble\n  $90.500.000', '  $ 90.500.000\u200b']) {
    assert.equal(ficha({ precio }).price, 90_500_000, precio);
  }
});

test('cada tipo que publica el banco va al suyo', () => {
  for (const [escrito, type] of [
    ['Casa Lote', 'house'], ['Oficinas', 'office'], ['Piso - oficinas', 'office'], ['Consultorio', 'office'],
    ['Local - Isla', 'commercial'], ['Local y Edificio', 'commercial'], ['Bodega', 'warehouse'], ['Finca', 'farm'], ['Parqueadero', 'parking'], ['Lote', 'lot'],
  ] as const) {
    const leida = ficha({ precio: '  Nuevo Inmueble\n  $90.500.000', linea: `  ${escrito}          40.00 m²          BBL-2255` });
    assert.deepEqual([leida.type, leida.type_raw], [type, escrito]);
  }
});

test('un área que no es una sola cifra en metros se deja vacía, y el código sigue siendo el suyo', () => {
  for (const [area, codigo] of [['24 Ha – 494 m²', 'BBL-9142'], ['149 Ha', 'BO460'], ['441.83 y 386.02', 'BO528'], ['m²', 'BO07510-01'], ['30.677 m² / 15.498 m²', 'BB1443-1444']]) {
    const leida = ficha({ linea: `  Lote          ${area}          ${codigo}` });
    assert.deepEqual([leida.area_m2, leida.source_id], [null, codigo]);
  }
});

test('la línea partida en dos no impide leerla', () => {
  assert.deepEqual(
    (({ type, area_m2, source_id }) => ({ type, area_m2, source_id }))(ficha({ linea: '            257.39 m²\n  Local                       BO4621' })),
    { type: 'commercial', area_m2: 257.39, source_id: 'BO4621' },
  );
  const partida = ficha({ linea: '  Local          34.09 m²          BA43943 /\n        Área construida m²\n                19559', cabecera: '  Tipo de inmueble          Código de inmueble' });
  assert.deepEqual([partida.area_m2, partida.source_id], [34.09, 'BA43943']);
});

test('el texto se guarda entero, también lo que va detrás de una zeta', () => {
  const { description, observaciones } = ficha({ descripcion: 'Cocina, zona de ropas y terraza.', observaciones: 'La venta se realiza como cuerpo cierto.' });
  assert.deepEqual([description, observaciones], ['Cocina, zona de ropas y terraza.', 'La venta se realiza como cuerpo cierto.']);
});

test('si el banco solo tiene una parte, no se compara con el mercado: su precio por metro no es el del inmueble', () => {
  for (const cambios of [
    { observaciones: 'El banco solo cuenta con una participación del 40.66% de la totalidad del inmueble.' },
    { descripcion: '6.64% sobre los derechos del 25% sobre 2 lotes.' },
    { descripcion: '1,43% Sobre derechos fiduciarios de los lotes 1a y 1b.' },
  ]) {
    const leida = ficha(cambios);
    assert.deepEqual([leida.area_m2, leida.solo_una_parte, leida.area_entera], [null, true, 52.3]);
  }
  const entera = ficha({ descripcion: 'Zonas verdes en el 40% del conjunto.' });
  assert.deepEqual([entera.area_m2, entera.solo_una_parte, entera.area_entera], [52.3, false, null]);
});

test('lo que no es para el Radar se aparta sin ruido; lo que no se entiende, se dice', () => {
  assert.deepEqual(leerPagina('  Portada del boletín\n  Diciembre'), { que: 'otra' });
  assert.deepEqual(leerPagina(pagina({ linea: '  Suite          31.70 m²          BO004446-02', ciudad: 'Quito - Ecuador' })), { que: 'otra' });
  assert.deepEqual(leerPagina(pagina({ linea: '  Depósito          99 m²          BA19436' })), { que: 'otra' });

  const rara = leerPagina(pagina({ linea: '  Castillo          900 m²          BA1' }));
  assert.equal(rara.que, 'ilegible');
  assert.match((rara as { linea: string }).linea, /Castillo 900 m² BA1/);
  assert.equal(leerPagina(pagina({ precio: '  Consultar' })).que, 'ilegible');
});

test('dos inmuebles con el mismo código son dos; la misma ficha repetida es una', () => {
  const vistas = new Map<string, AvalFields>();
  const oficina = ficha({ linea: '  Oficina          123.7 m²          BB243066', direccion: 'Carrera 10 Of. 704' });
  const local = ficha({ linea: '  Local          291.14 m²          BB243066', direccion: 'Carrera 10 Sótano 2' });

  assert.equal(sinRepetir(oficina, vistas)?.source_id, 'BB243066');
  assert.equal(sinRepetir(oficina, vistas), null);
  assert.equal(sinRepetir(local, vistas)?.source_id, 'BB243066-291.14');
  assert.equal(sinRepetir(local, vistas), null);
});
