/** La página del pago dice lo que hay ahora, no lo que pasó aquel día. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { abrirPagina, tokenDe } from './demo/pagina-de-prueba.js';

/** La hora a la que arranca el reloj de la página de prueba. */
const AHORA = Date.UTC(2026, 11, 27, 15);

const verPago = async (payment: object) => {
  const pagina = await abrirPagina({
    html: 'pago.html', guiones: ['pago.js'], token: tokenDe('ana'), direccion: '/pago?reference=RADAR-X',
    responder: () => ({ cuerpo: { ok: true, payment: { reference: 'RADAR-X', sandbox: false, ...payment } } }),
  });
  await pagina.asentar();
  return pagina.el('payment-title').textContent;
};

test('un pago aprobado dice que Radar Pro está activo solo mientras dure', async () => {
  const dentroDe = (dias: number) => new Date(AHORA + dias * 86_400_000).toISOString();
  assert.equal(await verPago({ status: 'APPROVED', validUntil: dentroDe(10) }), 'Radar Pro quedó activo');
  assert.equal(await verPago({ status: 'APPROVED', validUntil: dentroDe(-1) }), 'Este pago ya venció');
});
