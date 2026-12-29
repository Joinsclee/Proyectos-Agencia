/**
 * Cobrar de punta a punta, con llaves de producción inventadas: se paga, llega el aviso de Wompi y la cuenta queda como toca.
 *
 * La base es un servidor local que guarda pagos y cuenta en memoria. Cuánto dura cada pago lo
 * decide la base de verdad y se prueba en `lib/pagos-en-la-base.test.ts`; aquí se le dicta.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, beforeEach, test } from 'node:test';

const ANA = '11111111-1111-4111-8111-111111111111';
const DIA_MS = 86_400_000;
const SECRETO = 'prod_events_de_mentira';
const enDias = (n: number) => new Date(Date.now() + n * DIA_MS).toISOString();

type Pago = Record<string, any>;
let pagos: Pago[];
let permisos: Record<string, any>;
/** Hasta cuándo deja la base cada pago al aprobarlo. */
let dura: Record<string, string>;
let baseCaida: boolean;
let cuentasCaidas: boolean;

const cuenta = () => ({ id: ANA, aud: 'authenticated', email: 'ana@ejemplo.test', user_metadata: {}, app_metadata: permisos });
const cumple = (pago: Pago, filtros: URLSearchParams) => [...filtros].every(([campo, valor]) => (
  valor.startsWith('eq.') ? String(pago[campo]) === valor.slice(3)
    : valor.startsWith('gt.') ? Date.parse(pago[campo] ?? '') > Date.parse(valor.slice(3)) : true
));

const base = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://base.local');
  let texto = '';
  for await (const trozo of req) texto += trozo;
  const cuerpo = texto ? JSON.parse(texto) : {};
  const contestar = (respuesta: unknown, estado = 200) => {
    res.writeHead(estado, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(respuesta));
  };

  if (url.pathname === `/auth/v1/admin/users/${ANA}`) {
    if (req.method === 'PUT' && cuentasCaidas) return contestar({ message: 'sin cuentas' }, 500);
    if (req.method === 'PUT') permisos = { ...permisos, ...cuerpo.app_metadata };
    return contestar(cuenta());
  }
  if (url.pathname === '/rest/v1/rpc/apply_wompi_payment_event') {
    const pago = pagos.find(({ reference }) => reference === cuerpo.p_reference);
    if (!pago) return contestar({ message: 'Referencia de pago desconocida' }, 400);
    // Lo cobrado no cambia por lo que diga otra transacción, como en la base de verdad.
    if (pago.status === 'APPROVED' && pago.transaction_id !== cuerpo.p_transaction_id) return contestar([{ ...pago, applied: false }]);
    Object.assign(pago, {
      status: cuerpo.p_status, transaction_id: cuerpo.p_transaction_id, momento: cuerpo.p_event_timestamp,
      ...(cuerpo.p_status === 'APPROVED' ? { valid_until: dura[pago.reference] } : {}),
    });
    return contestar([{ ...pago, applied: true }]);
  }
  if (url.pathname === '/rest/v1/radar_payments') {
    if (req.method === 'POST') {
      const pago = { id: `pago-${pagos.length + 1}`, valid_until: null, transaction_id: null, ...cuerpo };
      pagos.push(pago);
      return contestar(pago, 201);
    }
    if (baseCaida) return contestar({ message: 'sin base' }, 500);
    const hallados = pagos.filter((pago) => cumple(pago, url.searchParams))
      .sort((a, b) => Date.parse(b.valid_until) - Date.parse(a.valid_until)).slice(0, 1);
    return contestar(hallados);
  }
  return contestar([]);
});
await new Promise<void>((listo) => { base.listen(0, '127.0.0.1', listo); });
after(() => { base.closeAllConnections(); base.close(); });

Object.assign(process.env, {
  SUPABASE_URL: `http://127.0.0.1:${(base.address() as AddressInfo).port}`,
  SUPABASE_SERVICE_ROLE_KEY: 'x'.repeat(40),
  WOMPI_PUBLIC_KEY: 'pub_prod_de_mentira',
  WOMPI_INTEGRITY_SECRET: 'prod_integrity_de_mentira',
  WOMPI_EVENTS_SECRET: SECRETO,
});
const { createWompiCheckout, estadoDelCobro, getWompiPayment, processWompiEvent } = await import('./payments.js');
const { getAccount } = await import('./account.js');
const { env } = await import('../lib/env.js');

const pagar = async (dias = 30) => {
  const pedido = await createWompiCheckout({ id: ANA, email: 'ana@ejemplo.test' });
  assert.ok(pedido.ok, JSON.stringify(pedido));
  const { reference } = pedido.checkout.payment;
  dura[reference] = enDias(dias);
  return { reference, checkout: pedido.checkout };
};
/** El aviso de Wompi, firmado como lo firma Wompi y con la hora en segundos. */
const avisa = (reference: string, status: string, { secreto = SECRETO, id = `tx-${reference}` } = {}) => {
  const transaction = { id, status, amount_in_cents: 4_990_000, currency: 'COP', reference, payment_method_type: 'PSE' };
  const timestamp = Math.floor(Date.now() / 1000);
  const checksum = createHash('sha256').update(`${transaction.id}${status}4990000${timestamp}${secreto}`).digest('hex');
  return processWompiEvent({
    event: 'transaction.updated', data: { transaction }, environment: 'prod', timestamp, sent_at: new Date().toISOString(),
    signature: { checksum, properties: ['transaction.id', 'transaction.status', 'transaction.amount_in_cents'] },
  }, checksum.toUpperCase());
};

beforeEach(() => { pagos = []; permisos = {}; dura = {}; baseCaida = false; cuentasCaidas = false; });

test('con llaves de producción se cobra de verdad: ni la página ni el pago dicen que sea de prueba', async () => {
  assert.deepEqual(estadoDelCobro(), { paymentReady: true, paymentSandbox: false });

  const { reference, checkout } = await pagar();

  assert.equal(checkout.sandbox, false);
  assert.equal(checkout.fields['public-key'], 'pub_prod_de_mentira');
  assert.equal(pagos[0]!.environment, 'prod');
  const visto = await getWompiPayment(ANA, reference);
  assert.equal(visto.ok && visto.payment.sandbox, false);
});

test('cuando Wompi confirma, la cuenta queda en Radar Pro hasta que acabe lo pagado', async () => {
  const { reference } = await pagar();

  const respuesta = await avisa(reference, 'APPROVED');

  assert.deepEqual([respuesta.ok, respuesta.status], [true, 200]);
  assert.ok(Math.abs(pagos[0]!.momento - Date.now()) < 5_000, 'la hora llega a la base en milisegundos');
  const ana = await getAccount(ANA);
  assert.deepEqual(
    [ana.plan, ana.subscriptionStatus, ana.subscriptionSource, ana.subscriptionValidUntil],
    ['pro', 'active', 'wompi', dura[reference]],
  );
  assert.equal(ana.subscriptionHistory[0]!.note, 'Pago confirmado por Wompi');
});

test('lo pagado se acaba solo, y entonces se puede volver a pagar', async () => {
  const { reference } = await pagar();
  await avisa(reference, 'APPROVED');
  permisos.subscription_valid_until = enDias(-1);

  const ana = await getAccount(ANA);

  assert.deepEqual([ana.plan, ana.subscriptionStatus], ['free', 'past_due']);
  await pagar();
});

test('no se cobra dos veces a quien acaba de pagar, y se deja renovar en la última semana', async () => {
  await avisa((await pagar()).reference, 'APPROVED');

  const otra = await createWompiCheckout({ id: ANA });
  assert.deepEqual([otra.ok, !otra.ok && otra.status], [false, 409]);
  assert.equal((await getAccount(ANA)).puedeRenovar, false);

  permisos.subscription_valid_until = enDias(6);
  assert.equal((await getAccount(ANA)).puedeRenovar, true);
  await pagar();
});

test('a quien se lo dieron con fecha también se le deja pagar en la última semana', async () => {
  const dado = (hasta?: string) => { permisos = { plan: 'pro', subscription_status: 'active', subscription_source: 'admin', subscription_valid_until: hasta }; };
  dado(enDias(20));
  assert.equal((await getAccount(ANA)).puedeRenovar, false);
  dado();
  assert.equal((await getAccount(ANA)).puedeRenovar, false, 'sin fecha no se le acaba');
  dado(enDias(2));
  await avisa((await pagar()).reference, 'APPROVED');
  assert.equal((await getAccount(ANA)).subscriptionSource, 'wompi');
});

test('si se anula uno de dos pagos, el plan sigue con el otro; si se anula el último, se quita', async () => {
  const [uno, dos] = [await pagar(30), await pagar(60)];
  await avisa(uno.reference, 'APPROVED');
  await avisa(dos.reference, 'APPROVED');

  await avisa(dos.reference, 'VOIDED');
  let ana = await getAccount(ANA);
  assert.deepEqual([ana.plan, ana.subscriptionValidUntil], ['pro', dura[uno.reference]]);

  await avisa(uno.reference, 'VOIDED');
  ana = await getAccount(ANA);
  assert.deepEqual([ana.plan, ana.subscriptionStatus], ['free', 'canceled']);
});

test('anular un pago no le quita el plan a quien lo tiene por cortesía o se lo dio un administrador', async () => {
  for (const subscription_source of ['demo', 'admin']) {
    pagos = [];
    const { reference } = await pagar();
    permisos = { subscription_status: 'active', plan: 'pro', subscription_source };

    await avisa(reference, 'VOIDED');

    assert.equal((await getAccount(ANA)).plan, 'pro', subscription_source);
    permisos = {};
  }
});

test('si la base falla a mitad, el aviso se da por fallido para que Wompi lo repita, y al repetirlo se activa', async () => {
  const { reference } = await pagar();
  baseCaida = true;
  await assert.rejects(avisa(reference, 'APPROVED'), /pagos vigentes/);
  assert.equal((await getAccount(ANA)).plan, 'free');

  baseCaida = false;
  await avisa(reference, 'APPROVED');
  assert.equal((await getAccount(ANA)).plan, 'pro');
});

test('un aviso repetido no deshace lo que un administrador decidió después', async () => {
  const { reference } = await pagar();
  await avisa(reference, 'APPROVED');
  permisos = { ...permisos, subscription_status: 'canceled', plan: 'free', subscription_source: 'admin' };

  await avisa(reference, 'APPROVED');
  await getWompiPayment(ANA, reference);

  assert.deepEqual([permisos.subscription_status, permisos.plan], ['canceled', 'free']);

  permisos.subscription_valid_until = undefined;
  await avisa((await pagar(60)).reference, 'APPROVED');
  assert.equal((await getAccount(ANA)).plan, 'pro', 'si vuelve a pagar, vuelve a tenerlo');
});

test('con llaves de prueba solo paga un administrador, y lo que pagó deja de valer al cobrar de verdad', async () => {
  const reales = { WOMPI_PUBLIC_KEY: env.WOMPI_PUBLIC_KEY, WOMPI_INTEGRITY_SECRET: env.WOMPI_INTEGRITY_SECRET, WOMPI_EVENTS_SECRET: env.WOMPI_EVENTS_SECRET };
  Object.assign(env, { WOMPI_PUBLIC_KEY: 'pub_test_x', WOMPI_INTEGRITY_SECRET: 'test_integrity_x', WOMPI_EVENTS_SECRET: 'test_events_x' });
  try {
    const cualquiera = await createWompiCheckout({ id: ANA });
    assert.deepEqual([cualquiera.ok, !cualquiera.ok && cualquiera.status, pagos.length], [false, 503, 0]);
    permisos = { role: 'admin' };
    await pagar();
    permisos = { role: 'admin', plan: 'pro', subscription_status: 'active', subscription_source: 'wompi_sandbox', subscription_valid_until: enDias(400) };
    assert.equal((await getAccount(ANA)).plan, 'pro');
  } finally { Object.assign(env, reales); }

  assert.deepEqual([(await getAccount(ANA)).plan, (await getAccount(ANA)).subscriptionStatus], ['free', 'past_due']);
  await pagar();
});

test('lo que sale mal con un aviso queda en los registros', async (t) => {
  const registro = t.mock.method(console, 'error', () => {});
  const dicho = () => registro.mock.calls.map(({ arguments: [linea] }) => String(linea)).join('\n');

  const { reference } = await pagar();
  assert.equal((await avisa(reference, 'APPROVED', { secreto: 'prod_events_mal_copiado' })).status, 401);
  assert.match(dicho(), /Firma del evento inválida/);

  await avisa(reference, 'APPROVED');
  const segundo = await avisa(reference, 'APPROVED', { id: 'tx-otra' });
  assert.equal(segundo.status, 200);
  assert.match(dicho(), new RegExp(`${reference}: hay que devolver la transacción tx-otra`));

  assert.equal((await avisa(`RADAR-${'Z'.repeat(24)}`, 'APPROVED')).status, 500);
  assert.match(dicho(), /Referencia de pago desconocida/);
});

test('no se dice que Radar Pro está activo si la cuenta no se pudo cambiar, y al volver a mirar se arregla', async () => {
  const { reference } = await pagar();
  cuentasCaidas = true;
  await assert.rejects(avisa(reference, 'APPROVED'));

  const aMedias = await getWompiPayment(ANA, reference);
  assert.deepEqual([aMedias.ok, !aMedias.ok && aMedias.status], [false, 503]);

  cuentasCaidas = false;
  const visto = await getWompiPayment(ANA, reference);
  assert.equal(visto.ok && visto.payment.status, 'APPROVED');
  assert.equal((await getAccount(ANA)).plan, 'pro');
});
