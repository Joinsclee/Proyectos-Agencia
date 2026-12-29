/**
 * Los textos de la ficha que dependen de una decisión, no de una plantilla.
 *
 * Tres de los hallazgos de la auditoría de copy no se arreglan reescribiendo una
 * frase: hay que decidir algo antes de escribirla —cuántos días son, si el bien
 * se puja o se compra, si el aviso llegó entero—. Esa decisión es la que se
 * comprueba aquí; la frase en sí se ve en una revisión, la decisión no.
 *
 * Los textos viven en `ficha.js`, `ficha-remate.js` y `tarjetas.js`, y aquí se ejecutan tal cual.
 */
import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { leerLaFicha, leerPublico, textoDe } from './demo/pagina-de-prueba.js';

const { RadarFicha, RadarTarjetas } = await leerLaFicha();
const { descripcion, descripcionIncompleta, tituloDueDiligence, analisisDeRemate } = RadarFicha;

/** Las líneas que el navegador ejecuta en cualquier guion, sin las que solo explican por qué. */
const guiones = (await readdir(new URL('./public/', import.meta.url))).filter((archivo) => archivo.endsWith('.js'));
const lineasDeCodigo = (await Promise.all(guiones.map(leerPublico)))
  .flatMap((guion) => guion.split('\n')).filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l));

test('el aviso de audiencia concuerda el número con el sustantivo', () => {
  // «Audiencia en 2 día(s)» era el texto real de la ficha, justo en el aviso que le dice a
  // alguien que le queda poco margen para revisar papeles.
  const hoy = new Date('2026-12-27T15:00:00Z');
  const dice = (fecha: string): string => analisisDeRemate({ auction_date: fecha }, hoy).senales.map(([, texto]: string[]) => texto).join(' ');
  assert.match(dice('2026-12-27'), /Audiencia hoy:/);
  assert.match(dice('2026-12-28'), /Audiencia en 1 día:/);
  assert.match(dice('2026-12-29'), /Audiencia en 2 días:/);
  assert.equal(dice('2027-02-01'), '');
});

test('«día(s)» no vuelve a la interfaz por otra puerta', () => {
  const reincidentes = lineasDeCodigo.filter((l) => /d[ií]a\(s\)/.test(l));
  assert.deepEqual(reincidentes, [], 'volvió a aparecer «día(s)» en el cliente');
});

test('solo en un remate se puja', () => {
  assert.equal(tituloDueDiligence('remate'), 'Verificar antes de pujar');
  // Un activo de banco se negocia y se firma: no hay audiencia, ni depósito
  // previo, ni otros postores. Llamarlo «pujar» le hace creer al lector que ese
  // inmueble también sale a subasta, con todo lo que eso implica.
  assert.equal(tituloDueDiligence('banco'), 'Verificar antes de comprar');
  assert.equal(tituloDueDiligence('portal'), 'Verificar antes de comprar');
  assert.equal(tituloDueDiligence(undefined), 'Verificar antes de comprar');
});

test('«pujar» no se escribe suelto en ninguna otra parte del cliente', () => {
  const sueltas = lineasDeCodigo
    .filter((l) => /antes de pujar/.test(l) && !l.includes('tituloDueDiligence'));
  assert.deepEqual(sueltas, [], 'hay un «antes de pujar» que no pasa por el tipo de ficha');
});

test('una descripción cortada en la fuente se reconoce', () => {
  // Los cuatro casos son texto real de la base: los bancos publican la
  // descripción dentro de un PDF y se corta donde se acaba la caja.
  assert.ok(descripcionIncompleta(
    'Local ubicado a 1 Km del parque Simón Bolívar de Espinal. El inmueble está dentro '
    + 'de un lote plano, rectangular y esquinero de la urbani',
  ), 'el «…urbani» del informe');
  assert.ok(descripcionIncompleta('Lote de terreno urbano en sector residencial urbani'));
  assert.ok(descripcionIncompleta('Lote donde su relieve esta conformado por una'), 'termina en artículo');
  assert.ok(descripcionIncompleta(
    'Casa de dos plantas, ubicada dentro del perímetro urbano y parcialmente en',
  ), 'termina en preposición');
  assert.ok(descripcionIncompleta(
    'Casa ubicada a 700 metros del centro del municipio de Espinal. Distribución:'
    + 'El predio consta de 2 plantas: Piso 1 – Sala-comedor, cocina,',
  ), 'termina en coma: lo que seguía no cupo');
  assert.ok(descripcionIncompleta(
    'Apartamento amplio para vivir solo o con amigos. Para más información y visitas, contáctanos:',
  ), 'termina en dos puntos y nunca llegó lo que anunciaba');
});

test('una descripción entera no se acusa de incompleta', () => {
  // Marcar de más es peor que marcar de menos: el aviso pone en duda un dato que
  // está bien, y el usuario deja de creerle a los que sí están mal. Todos estos
  // son texto real que NO está cortado, y varios ni siquiera terminan en punto.
  const enteras = [
    'Apartamento con sala-comedor, dos habitaciones, un baño privado. Vetustez de 10 años',
    'Sala, Comedor, 2 Baños, 3 Habitaciones, Cocina, Patio Interior, 2 Balcones, Garaje',
    'Conjunto con zonas comunes como piscinas, canchas, parque para mascotas, entre otros',
    'Casa de dos plantas en el municipio de Santiago de Cali',
    'Apartamento remodelado con portería 24 horas. Ideal CESION DE contrato de leasing',
    'Local comercial en el Centro Comercial Panamá P.H., Local 251C Puerto Colon “C”',
    'Apartamento con vista al parque.',
    'Lote',
  ];
  for (const texto of enteras) {
    assert.equal(descripcionIncompleta(texto), false, `marcó como cortada: «${texto}»`);
  }
  assert.equal(descripcionIncompleta(''), false);
  assert.equal(descripcionIncompleta(null), false);
});

test('la ficha dice quién dejó la descripción a medias', () => {
  const cortadaEnOrigen = descripcion('Lote de terreno urbano en sector residencial urbani');
  assert.match(cortadaEnOrigen, /Texto incompleto en la fuente original/);

  // Cuando quien corta somos nosotros, el aviso tiene que decir eso y no culpar a
  // la fuente: el aviso original sí trae el resto y el enlace está al pie de la ficha.
  const larguisima = `${'palabra '.repeat(400)}final.`;
  const recortada = descripcion(larguisima);
  assert.match(recortada, /Descripción recortada aquí/);
  assert.ok(!recortada.includes('fuente original'), 'no se le echa la culpa a la fuente');
  assert.ok(
    recortada.length < larguisima.length,
    'la descripción larguísima tiene que quedarse en el tope',
  );

  const entera = descripcion('Apartamento con vista al parque.');
  assert.ok(!entera.includes('class="nota"'), 'una descripción entera no lleva nota');

  // El texto del aviso llega tal cual de la fuente y termina en el HTML de la ficha.
  const conHtml = descripcion('<img src=x onerror=alert(1)> casa bonita.');
  assert.ok(!conHtml.includes('<img'), 'la descripción se escapa antes de pintarse');

  assert.equal(descripcion(''), '');
  assert.equal(descripcion(null), '');
});

test('un remate sin tipo lo dice en vez de llamarse «Inmueble» a secas', () => {
  // Uno de cada seis avisos del juzgado llega sin tipo. «Inmueble» se lee como un
  // dato —vivienda genérica— cuando ese mismo aviso puede ser un lote, una bodega
  // o un vehículo.
  const titulo = (tipo: unknown): string => textoDe(RadarTarjetas.titulo({ property_type: tipo, city: 'cali' }));
  assert.equal(titulo('house'), 'Casa en Cali');
  for (const sinTipo of [null, undefined, '', 'other', 'others']) {
    assert.equal(titulo(sinTipo), 'Tipo por confirmar en Cali', `«${sinTipo}» no dice qué se subasta`);
  }
});
