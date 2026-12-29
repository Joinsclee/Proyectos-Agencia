/**
 * Lo que rodea a las tarjetas en Inicio y en los listados (`server/public/piezas.js`): la oportunidad de
 * la semana, la invitación a crear cuenta y la explicación de las estrellas y de los remates.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';

import { clasePorTier } from '../engine/crece.js';
import { textoDe } from './demo/pagina-de-prueba.js';

const contexto = vm.createContext({});
for (const guion of ['nombres.js', 'regla.js', 'tarjetas.js', 'piezas.js']) {
  vm.runInContext(await readFile(new URL(`./public/${guion}`, import.meta.url), 'utf8'), contexto);
}
const { semana, datosDeLaRegla, invitacion, leyenda, estrellas, comoSeLeeUnRemate, siluetaDeInicio } = contexto.RadarPiezas;
const dice = (html: string): string => textoDe(html).replace(/\s+/g, ' ').trim();

const ELEGIDA = {
  ficha: {
    id: '7', type: 'apartment', source: 'fincaraiz', city: 'medellin', zone: 'laureles', price: 234_000_000, area_m2: 60,
    discount_pct: 40, crece_tier: 'oportunidad_fuerte', cascada_nivel: 'barrio', features: { bedrooms: 2, bathrooms: 1 },
  },
  parecidos: { total: 31, baratos: 2, puntos: [3_000_000, 6_500_000, 9_000_000] },
  ppm2: 3_900_000,
  ppm2_medio: 6_500_000,
};
const opciones = (mas = {}) => ({ href: '/?kind=portal&id=7', fotos: ['https://fotos.radar.example/1.jpg'], modulos: { habitaciones: true, banos: true }, ...mas });

test('la oportunidad de la semana dice el precio, la diferencia, contra qué se compara y abre su ficha', () => {
  const html = semana(ELEGIDA, opciones());
  const texto = dice(html);
  for (const parte of ['Oportunidad Fuerte de la semana', '$234 millones', '40% menos', 'Al precio medio de su sector', '$390 millones', 'Laureles, Medellín', '60 m²']) {
    assert.ok(texto.includes(parte), `falta «${parte}» en: ${texto}`);
  }
  assert.equal(html.match(/<a [^>]*href="\/\?kind=portal&amp;id=7"[^>]*data-id="7"/g)?.length, 2, 'la foto y el botón llevan a la ficha');
  assert.match(html, /<a class="semana-fotos"[^>]*tabindex="-1" aria-hidden="true"/, 'con el teclado se pasa una vez, no dos');
  assert.match(html, /<h2 id="semana-titulo">/);
});

test('la oportunidad de la semana enseña dos fotos como mucho, y sin ninguna no deja una rota', () => {
  const fotos = [1, 2, 3].map((n) => `https://fotos.radar.example/${n}.jpg`);
  assert.equal(semana(ELEGIDA, opciones({ fotos })).match(/<img /g)?.length, 2);
  assert.doesNotMatch(semana(ELEGIDA, opciones({ fotos: [] })), /<img /);
});

test('lo que viene de una fuente externa no se ejecuta', () => {
  const html = semana(
    { ...ELEGIDA, ficha: { ...ELEGIDA.ficha, id: '7"><u>', zone: '<img src=x onerror=alert(1)>' } },
    opciones({ href: '/?id="><script>', fotos: ['https://x.example/"><script>alert(1)</script>'] }),
  );
  assert.doesNotMatch(html, /<script|<img src=x|<u>/i);
});

test('la regla de la portada recibe el tipo, el nivel y las dos cifras por metro', () => {
  assert.deepEqual({ ...datosDeLaRegla(ELEGIDA) }, {
    ...ELEGIDA.parecidos, tipo: 'apartment', nivel: 'barrio', diferencia: 40, medio: 6_500_000, propio: 3_900_000,
  });
});

test('la invitación dice cuántas al mes, con el cupo que manda el servidor, y qué se gana', () => {
  const texto = dice(invitacion(20));
  assert.match(texto, /Descubre 20 oportunidades de inmuebles al mes/);
  assert.match(texto, /La dirección y el mapa El contacto de quien vende El aviso original/);
  assert.match(dice(invitacion(35)), /Descubre 35 oportunidades/);
});

test('las estrellas se explican con las categorías del motor, y sin palabras de estadístico', () => {
  const conEstrellas = (['oportunidad_fuerte', 'oportunidad', 'interesante', 'abajo_mercado'] as const).map((t) => clasePorTier(t)!.lectura);
  for (const lectura of conEstrellas) assert.ok(dice(estrellas()).includes(lectura), `falta «${lectura}»`);
  // El nombre va en cada tarjeta: la leyenda dice cuánto menos hay que pedir para ganarlas.
  assert.match(dice(leyenda()), /25% o más por debajo.*entre 20% y 25%.*entre 10% y 20%.*menos del 10%/);
  for (const html of [leyenda(), estrellas()]) {
    const texto = dice(html);
    assert.doesNotMatch(texto, /mediana|cuartil|decil|percentil|Índice CRECE/i);
  }
  assert.match(leyenda(), /<button[^>]*data-abre-estrellas/);
  assert.match(estrellas(), /<button[^>]*data-cerrar-ventana[^>]*aria-label="Cerrar"/);
});

test('el remate de muestra avisa de que sus cifras son inventadas, y cuadran entre sí', () => {
  const texto = dice(comoSeLeeUnRemate());
  assert.match(texto, /Ejemplo con cifras inventadas/);
  const [avaluo, postura] = [...texto.matchAll(/\$(\d+) millones/g)].map(([, n]) => Number(n));
  assert.equal(postura, avaluo! * 0.7);
  assert.match(texto, /revisa el expediente/);
});

test('mientras carga Inicio hay siluetas, que un lector de pantalla no lee', () => {
  assert.match(siluetaDeInicio(), /^<div class="noche es-silueta" aria-hidden="true">/);
  assert.equal(dice(siluetaDeInicio()), '');
});
