/** El botón del reporte, según lo que le quede a la persona y si esa ficha gasta. */
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { leerPublico, textoDe } from './demo/pagina-de-prueba.js';

const app = await leerPublico('app.js');
const funcion = (nombre: string): string => {
  const desde = app.indexOf(`\nfunction ${nombre}(`);
  assert.ok(desde > 0, `ya no existe ${nombre}`);
  return app.slice(desde, app.indexOf('\n}\n', desde) + 3);
};
const dibujar = (restantes: number | null, ficha: object): string => vm.runInNewContext(
  `${['textoCupoReportes', 'textoDelReporte', 'reporteSection'].map(funcion).join('\n')}; reporteSection('portal', ficha);`,
  {
    ficha: { id: 'ficha-1', ...ficha },
    auth: { token: 'x', account: { cupoReportes: { ilimitado: restantes === null, restantes } } },
    CUPO_REPORTES_MENSUAL: 20, esc: String, ic: () => '',
  },
);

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
  assert.match(textoDe(dibujar(3, {})), /Descargar reporte .*Te quedan 3 reportes de 20 este mes/);
  assert.match(textoDe(dibujar(null, { _reporteSinGastar: true })), /descargas ilimitadas/);
});
