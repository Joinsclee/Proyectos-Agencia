/** El botón del reporte, según lo que le quede a la persona y si esa ficha gasta. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { leerLaFicha, textoDe } from './demo/pagina-de-prueba.js';

const { RadarFicha } = await leerLaFicha();
const dibujar = (restantes: number | null, ficha: object, conCuenta = true): string => RadarFicha.reporte('portal', { id: 'ficha-1', ...ficha }, {
  conCuenta, limiteReportes: 20, reportes: conCuenta ? { ilimitado: restantes === null, restantes } : undefined,
});

test('con el mes agotado se puede volver a descargar lo que no gasta', () => {
  const html = dibujar(0, { _reporteSinGastar: true });
  assert.match(html, /data-reporte-id="ficha-1"/);
  assert.match(textoDe(html), /Este no gasta de tus reportes del mes/);
});

test('con el mes agotado, las que sí gastan ofrecen el plan sin límite', () => {
  const html = dibujar(0, { _reporteSinGastar: false });
  assert.doesNotMatch(html, /data-reporte-id/);
  assert.match(html, /href="\/planes"/);
});

test('con reportes por gastar, o sin límite, sale el botón y lo que queda', () => {
  assert.match(textoDe(dibujar(3, {})), /Te quedan 3 reportes de 20 este mes.*Descargar/);
  assert.match(textoDe(dibujar(null, { _reporteSinGastar: true })), /descargas ilimitadas/);
});

test('sin cuenta se ofrece crearla y se dice cuántos trae', () => {
  const html = dibujar(null, {}, false);
  assert.match(html, /class="[^"]*reporte-cta"[^>]*href="\/login"/);
  assert.match(textoDe(html), /20 reportes al mes/);
});
