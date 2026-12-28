import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import {
  RADAR_PRO_AMOUNT_IN_CENTS,
  createWompiCheckoutFields,
  createWompiIntegritySignature,
  momentoDelEvento,
  verifyWompiEvent,
} from './wompi.js';

const eventsSecret = 'test_events_demo';
const DE_PRUEBA = { eventsSecret, entorno: 'test' as const };

function checksum(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function signedEvent(overrides: Record<string, unknown> = {}) {
  const timestamp = 1_721_850_000_000;
  const transaction = {
    id: 'wompi-transaction-1',
    amount_in_cents: RADAR_PRO_AMOUNT_IN_CENTS,
    reference: 'RADAR-ABC123ABC123ABC123ABC123',
    currency: 'COP',
    status: 'APPROVED',
    payment_method_type: 'CARD',
    ...overrides,
  };
  const properties = ['transaction.id', 'transaction.status', 'transaction.amount_in_cents'];
  const eventChecksum = checksum(`${transaction.id}${transaction.status}${transaction.amount_in_cents}${timestamp}${eventsSecret}`);
  return {
    event: 'transaction.updated',
    data: { transaction },
    environment: 'test',
    signature: { properties, checksum: eventChecksum },
    timestamp,
  };
}

test('firma el checkout en el orden contractual de Wompi', () => {
  assert.equal(
    createWompiIntegritySignature('RADAR-ABC123', 4_990_000, 'COP', 'test_integrity_demo'),
    '3a1c66ed0a4f32ada3b191c2141560e13ee168418c51b64dd02915619a949371',
  );
});

test('construye únicamente campos públicos para el checkout Sandbox', () => {
  const fields = createWompiCheckoutFields({
    publicKey: 'pub_test_demo',
    integritySecret: 'test_integrity_demo',
    reference: 'RADAR-ABC123',
    redirectUrl: 'http://localhost:8787/pago?reference=RADAR-ABC123',
    customerEmail: 'demo@example.com',
  });
  assert.equal(fields['public-key'], 'pub_test_demo');
  assert.equal(fields['amount-in-cents'], '4990000');
  assert.equal(fields.currency, 'COP');
  assert.match(fields['signature:integrity'], /^[a-f0-9]{64}$/);
  assert.equal(Object.values(fields).some((value) => value.includes('test_integrity_demo')), false);
});

test('acepta un webhook firmado y respeta el orden dinámico de propiedades', () => {
  const event = signedEvent();
  const result = verifyWompiEvent(event, DE_PRUEBA, event.signature.checksum);
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.event.data.transaction.status, 'APPROVED');
});

test('rechaza manipulación del monto o del checksum de cabecera', () => {
  const event = signedEvent();
  const tampered = structuredClone(event);
  tampered.data.transaction.amount_in_cents = 100;
  assert.deepEqual(verifyWompiEvent(tampered, DE_PRUEBA), {
    ok: false,
    error: 'Firma del evento inválida',
  });
  assert.deepEqual(verifyWompiEvent(event, DE_PRUEBA, '0'.repeat(64)), {
    ok: false,
    error: 'Checksum de cabecera inválido',
  });
});

test('un evento del otro entorno no vale, aunque la firma cuadre', () => {
  const event = signedEvent();
  const otro = { ok: false, error: 'El evento es de otro entorno de Wompi' };
  assert.deepEqual(verifyWompiEvent({ ...event, environment: 'prod' }, DE_PRUEBA), otro, 'con dinero real, en pruebas');
  assert.deepEqual(verifyWompiEvent(event, { eventsSecret, entorno: 'prod' }), otro, 'de prueba, cobrando de verdad');
});

/**
 * El evento de ejemplo de docs.wompi.co/docs/colombia/eventos, con la hora como la manda Wompi: en segundos.
 * Aquí se exigían milisegundos, así que se rechazaban todos los avisos: se cobraba y el plan no se activaba.
 *
 * El secreto es el del ejemplo público. La cadena que se firma es la que ellos escriben paso a paso, pero
 * el resultado que publican (`3476DD…`) no sale de ella, así que aquí va calculado. Que la firma cuadra
 * con la de Wompi solo lo confirma un pago de prueba de verdad: está en el runbook.
 */
test('acepta un evento como los que manda Wompi de verdad', () => {
  const secreto = 'prod_events_OcHnIzeBl5socpwByQ4hA52Em3USQ93Z';
  const event = {
    event: 'transaction.updated',
    data: {
      transaction: {
        id: '1234-1610641025-49201', amount_in_cents: 4_490_000, reference: 'MZQ3X2DE2SMX', customer_email: 'juan.perez@gmail.com',
        currency: 'COP', payment_method_type: 'NEQUI', redirect_url: 'https://mitienda.com.co/pagos/redireccion',
        status: 'APPROVED', shipping_address: null, payment_link_id: null, payment_source_id: null,
      },
    },
    environment: 'prod',
    signature: {
      properties: ['transaction.id', 'transaction.status', 'transaction.amount_in_cents'],
      checksum: checksum(`1234-1610641025-49201APPROVED44900001530291411${secreto}`).toUpperCase(),
    },
    timestamp: 1_530_291_411,
    sent_at: '2018-07-20T16:45:05.000Z',
  };

  const result = verifyWompiEvent(event, { eventsSecret: secreto, entorno: 'prod' }, event.signature.checksum);

  assert.deepEqual(result.ok || result.error, true);
  assert.equal(new Date(momentoDelEvento(event)).toISOString(), '2018-06-29T16:56:51.000Z');
});
