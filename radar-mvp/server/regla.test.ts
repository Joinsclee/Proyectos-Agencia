/** La regla de precios y lo que se escribe a su lado: precio, diferencia, valoración y precio medio. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import './public/nombres.js';
import './public/regla.js';
import { textoDe } from './demo/pagina-de-prueba.js';

const R = (globalThis as any).RadarRegla;
const ficha = (cambios: object = {}) => ({
  price: 470e6, area_m2: 80, type: 'apartment', discount_pct: 53, crece_tier: 'oportunidad_fuerte', cascada_nivel: 'barrio', ...cambios,
});

test('un precio se escribe en millones, y «millón» solo cuando es uno', () => {
  const casos: Array<[number | null, string]> = [
    [470e6, '$470 millones'], [8.5e6, '$8,5 millones'], [1e6, '$1 millón'], [1_020_000, '$1 millón'],
    [1_250_500_000, '$1.251 millones'], [850_000, '$850.000'], [null, 'Sin precio'], [0, 'Sin precio'],
  ];
  for (const [n, texto] of casos) {
    assert.equal(R.millones(n), texto);
    assert.equal(textoDe(R.millonesHTML(n)), texto);
  }
});

test('la diferencia: cifra desde el 8%, nada en el 7 y «casi igual» por debajo', () => {
  const casos: Array<[number | null, string | null, string | null]> = [
    [53, '53% menos', 'menos'], [8, '8% menos', 'menos'], [7.6, '8% menos', 'menos'], [7.4, null, null], [-7, null, null],
    [6.4, 'Casi igual al medio', 'igual'], [0, 'Casi igual al medio', 'igual'], [-129.3, '129% más', 'mas'], [null, null, null],
  ];
  for (const [d, texto, clase] of casos) {
    assert.deepEqual(R.diferencia(d), texto ? { texto, clase } : null, `con ${d}`);
  }
});

test('la valoración sale de la categoría, y lo caro se lee igual en sus cuatro escalones', () => {
  assert.deepEqual(R.valoracion(ficha()), { nombre: 'Oportunidad Fuerte', estrellas: 3, huecas: 0, fuerte: true });
  assert.deepEqual(R.valoracion(ficha({ crece_tier: 'abajo_mercado' })), { nombre: 'Abajo del Mercado', estrellas: 0, huecas: 1, fuerte: false });
  assert.equal(R.valoracion(ficha({ crece_tier: 'limite_superior' })).nombre, 'Precio de Mercado');
  for (const crece_tier of ['arriba_mercado', 'sobreprecio', 'sobrevalorado', 'fuera_mercado']) {
    assert.equal(R.valoracion(ficha({ crece_tier })).nombre, 'Por encima del mercado');
  }
});

test('sin comparación se dice qué pasó, y no se dibuja una distancia', () => {
  const casos = [
    ['parecidos', 'Sin comparables suficientes', 'Faltan avisos parecidos en su sector'],
    ['parte', 'Precio por verificar', 'El banco tiene solo una parte'],
    ['area', 'Sin área publicada', 'El aviso no trae el área'],
    ['datos', 'Datos por verificar', 'El área o el precio no cuadran'],
    [undefined, 'Sin comparables suficientes', 'Faltan avisos parecidos en su sector'],
  ];
  for (const [_sin_comparar, nombre, linea] of casos) {
    const p = ficha({ crece_tier: null, discount_pct: null, _sin_comparar });
    assert.equal(R.valoracion(p).nombre, nombre);
    assert.equal(textoDe(R.lineaDelMedio(p)), linea);
    assert.match(R.chica(p), /es-nada/);
    assert.doesNotMatch(R.chica(p), /regla-punto/);
  }
});

test('el precio medio es el de este inmueble al precio por m² de sus parecidos', () => {
  assert.equal(textoDe(R.lineaDelMedio(ficha())), 'Precio medio de su sector: $1.000 millones');
  assert.equal(textoDe(R.lineaDelMedio(ficha({ cascada_nivel: 'ciudad', price: 90e6, discount_pct: 10 }))), 'Precio medio de su ciudad: $100 millones');
  assert.match(textoDe(R.lineaDelMedio(ficha({ cascada_nivel: 'zona_ampliada' }))), /de su zona:/);
});

test('la regla pequeña pone el punto donde toca y saca una flecha cuando no cabe', () => {
  assert.match(R.chica(ficha({ discount_pct: 40 })), /--x:30%/);
  assert.match(R.chica(ficha({ discount_pct: 40 })), /aria-label="40% por debajo del precio medio de su sector"/);
  assert.match(R.chica(ficha({ discount_pct: 90 })), /--x:2%/, 'no se sale por la izquierda');
  assert.match(R.chica(ficha({ discount_pct: -28 })), /--x:98%/);
  assert.doesNotMatch(R.chica(ficha({ discount_pct: -28 })), /es-fuera/);
  assert.match(R.chica(ficha({ discount_pct: -129 })), /es-fuera/);
  assert.match(R.chica(ficha({ discount_pct: 3 })), /aria-label="Casi igual al precio medio de su sector"/);
});

/** Un inmueble y sus parecidos, para la regla grande. */
const datos = (d: number, cambios: object = {}) => {
  const medio = 6_000_000;
  const puntos = Array.from({ length: 57 }, (_, i) => [80, 80 * medio * (0.55 + i * 0.02)]);
  return { tipo: 'apartment', nivel: 'barrio', diferencia: d, medio, propio: medio * (1 - d / 100), total: 57, puntos, ...cambios };
};
const atributo = (etiqueta: string, nombre: string) => Number(etiqueta.match(new RegExp(` ${nombre}="(-?[\\d.]+)"`))?.[1]);

test('en la regla grande ningún rótulo se sale ni se pisa con otro, a ningún ancho', () => {
  for (const ancho of [280, 320, 350, 390, 699, 700, 860, 1024, 1296]) {
    for (const d of [90, 70, 53, 40, 30, 25, 20, 12, 8, 3, 0, -5, -9, -20, -35, -45, -60, -129, -400]) {
      const { svg } = R.grande(datos(d), ancho);
      // Cada rótulo de arriba, con el ancho que ocupa: 7,6 px por letra a 17 px es de sobra en Barlow Semi Condensed.
      const cajas = [...svg.matchAll(/<text class="regla-nombre"[^>]*>([^<]*)</g)].map((m: RegExpMatchArray) => {
        const x = atributo(m[0], 'x');
        const largo = Math.max(m[1]!.length * 7.6, 96);
        return / text-anchor="end"/.test(m[0]) ? [x - largo, x] : [x, x + largo];
      }) as Array<[number, number]>;
      const donde = `a ${ancho} px con ${d}%: ${JSON.stringify(cajas)}`;
      assert.equal(cajas.length, 2, donde);
      for (const [a, b] of cajas) assert.ok(a >= -1 && b <= ancho + 1, `se sale ${donde}`);
      const [uno, otro] = cajas.sort((a, b) => a[0] - b[0]);
      assert.ok(uno![1] <= otro![0], `se pisan ${donde}`);
    }
  }
});

test('hay un punto por parecido, dentro de la regla y sin taparse entre sí', () => {
  for (const ancho of [350, 1296]) {
    // Los sesenta a la vez en el mismo precio, y lejísimos: es donde se amontonan.
    for (const puntos of [datos(0).puntos, Array.from({ length: 60 }, () => [80, 480e6]), Array.from({ length: 60 }, () => [80, 9e9])]) {
      const r = R.grande(datos(53, { puntos, total: puntos.length }), ancho);
      assert.equal(r.puntos.length, puntos.length);
      const sitios = new Set(r.puntos.map((p: any) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`));
      assert.equal(sitios.size, puntos.length, 'dos puntos en el mismo sitio');
      for (const p of r.puntos) assert.ok(p.x >= 0 && p.x <= ancho && p.y > 34, `el punto ${p.x},${p.y} se sale o tapa el rótulo`);
    }
  }
});

test('la frase cuenta el total, no los puntos dibujados, y concuerda con el tipo', () => {
  assert.equal(R.fraseDeParecidos({ tipo: 'apartment', total: 57, ninguno_pide_menos: true }), 'De 57 apartamentos parecidos, ninguno pide menos por\u00a0m².');
  assert.equal(R.fraseDeParecidos({ tipo: 'house', total: 200, ninguno_pide_menos: true }), 'De 200 casas parecidas, ninguna pide menos por\u00a0m².');
  assert.equal(R.fraseDeParecidos({ tipo: 'apartment', total: 57, ninguno_pide_menos: false }), 'Radar lo comparó con 57 apartamentos parecidos.');
  assert.equal(R.fraseDeParecidos({ tipo: 'algo raro', total: 9, ninguno_pide_menos: false }), 'Radar lo comparó con 9 inmuebles parecidos.');
  assert.match(R.grande(datos(53), 1296).svg, /aria-label="Pide 53% menos por metro cuadrado que el precio medio de su sector\. Radar lo comparó con 57 apartamentos parecidos\."/);
});

test('nada de lo que llega de la base se cuela como etiqueta', () => {
  const malo = '"><img src=x onerror=alert(1)>';
  const p = ficha({ crece_tier: malo, cascada_nivel: malo, _sin_comparar: malo, type: malo });
  const todo = R.chica(p) + R.lineaDelMedio(p) + R.valoracionHTML(p) + R.grande(datos(53, { tipo: malo, nivel: malo }), 700).svg;
  assert.doesNotMatch(todo, /<img/);
});
