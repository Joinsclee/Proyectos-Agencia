/** La línea de arriba del panel resume los trabajos: con uno en error no puede decir que todo va bien. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { abrirPagina } from './demo/pagina-de-prueba.js';

const trabajo = (nombre: string, cambios = {}) => ({
  nombre, habilitado: true, estado: 'ok', corriendo: false, cadenciaDias: 7, ultimaCorrida: '2026-12-26T06:00:00.000Z',
  diasDesde: 1, avance: 0.1, vencido: false, ...cambios,
});
const resumenCon = async (...trabajos: Array<ReturnType<typeof trabajo>>) => {
  const pagina = await abrirPagina({
    html: 'admin.html', guiones: ['nombres.js', 'admin.js'], token: 'una-sesion',
    responder: () => ({ cuerpo: { ok: true, scraping: [], ventanaDias: 30, generadoEn: '2026-12-27T15:00:00.000Z', trabajos } }),
  });
  // Las gráficas se dibujan en su propia prueba; aquí solo cuenta la línea.
  Object.assign(pagina.contexto, { renderCorridas() {}, renderTrabajos() {} });
  await pagina.contexto.loadMetricas();
  return [pagina.el('metricas-message').className, pagina.el('metricas-message').textContent];
};

test('con todos bien y a tiempo se dice', async () => {
  const [clase, dice] = await resumenCon(trabajo('motor'), trabajo('remates', { habilitado: false, estado: 'error' }));
  assert.equal(clase, 'mensaje ok', 'uno apagado no lo espera nadie');
  assert.match(dice, /Todos los trabajos habilitados terminaron bien y a tiempo/);
});

test('uno reciente que terminó mal también se dice', async () => {
  const [clase, dice] = await resumenCon(trabajo('motor'), trabajo('remates', { estado: 'error' }), trabajo('bancos', { vencido: true }));
  assert.equal(clase, 'mensaje error');
  assert.match(dice, /1 trabajo automático pasado de su cadencia · 1 trabajo automático terminó mal o a medias/);
});
