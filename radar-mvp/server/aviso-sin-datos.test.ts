import assert from 'node:assert/strict';
import test from 'node:test';
import { sinDatosPersonales } from './aviso-sin-datos.js';

test('a la IA no le llegan cédulas, NIT, correos ni teléfonos', () => {
  const aviso = 'Demandado: JUAN PEREZ, C.C. No. 79.123.456 de Bogotá. Demandante: BANCO X S.A., NIT 860.034.313-7. '
    + 'Secuestre: ANA RUIZ, cédula de ciudadanía 1020304050, celular 310 555 12 34, tel. (601) 234 5678, +57 3105551234, ana.ruiz@correo.com.co.';

  const limpio = sinDatosPersonales(aviso);

  for (const dato of ['79.123.456', '860.034.313', '1020304050', '310 555', '234 5678', '3105551234', 'ana.ruiz']) {
    assert.ok(!limpio.includes(dato), `quedó «${dato}» en: ${limpio}`);
  }
  assert.match(limpio, /BANCO X S\.A\./);
});

test('las cédulas escritas de otras formas tampoco llegan', () => {
  for (const frase of [
    'cédula de ciudadanía Nro. 79.123.456', 'C.C. N.° 79.123.456', 'C.C. No.: 79.123.456', 'cédula de ciudadanía número: 79.123.456',
    'CC # 79123456', 'T.I. 79.123.456', 'NIT. 79.123.456-1', 'cédulas de ciudadanía Nos. 1.020.304 y 79.123.456',
    'C.C. 1.020.304, 52.111.222 y 79.123.456', 'cedula No 79 123 456',
  ]) assert.doesNotMatch(sinDatosPersonales(`Demandado: LUIS DIAZ, ${frase} de Cali.`), /79|1\.020|52\.111/, frase);
});

test('una cédula catastral y los números que le siguen se quedan', () => {
  const aviso = 'Cédula catastral 01-02-0304-0005-000. Inscrita en 1998, y 350.000.000 de avalúo. Circuito 15 No. 20-30, sitio 4.';
  assert.equal(sinDatosPersonales(aviso), aviso);
});

test('lo que hace falta para analizar el remate se queda', () => {
  const aviso = 'Radicado 11001310300520190012300. Matrícula inmobiliaria 50N-20312345 y 001-1234567. Avalúo $350.000.000, postura $245.000.000 (70%). '
    + 'Área 72,50 m2. Audiencia el 15 de enero de 2027 a las 10:00 a.m. Calle 100 No. 15-20 apto 301. Cuota parte 50%.';

  assert.equal(sinDatosPersonales(aviso), aviso);
});
