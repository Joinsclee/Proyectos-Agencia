/**
 * Planes y Mi cuenta cuando la red, la base o la sesión fallan a mitad.
 *
 * Un botón que no recibía respuesta se quedaba apagado para siempre, debajo de «Activando tu
 * acceso completo…», y no quedaba más que recargar. Y si no se podía leer la cuenta, a quien ya
 * tenía Radar Pro se le ofrecía activarlo.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PLAN_CATALOG } from './commercial.js';
import { abrirPagina, textoDe, tokenDe, type Respuesta } from './demo/pagina-de-prueba.js';

type Contestar = () => Respuesta | Promise<Respuesta>;
/** Lo que contesta cada ruta; se puede cambiar con la página ya abierta. */
type Red = Record<string, Contestar>;

const CUENTA = {
  id: 'cuenta-de-ana', name: 'Ana', email: 'ana@radar.example', plan: 'free', role: 'user', subscriptionStatus: 'none',
  preferences: null, alerts: [{ id: 'cali', city: 'cali', budget: '300', type: 'house', active: true }], deliveryHistory: [],
};
const laCuenta = (cambios: object = {}): Respuesta => ({ cuerpo: { ok: true, account: { ...CUENTA, ...cambios } } });
const nunca = () => new Promise<Respuesta>(() => {});
/** Lo que llega cuando la base falla: el proxy cambia cualquier error del servidor por su página. */
const averia = (): Respuesta => ({ status: 502, cuerpo: '<html>Service is not reachable</html>' });
const demasiadas = (): Respuesta => ({ status: 429, cuerpo: { ok: false, error: 'Demasiadas solicitudes.' } });

async function abrir(html: string, guiones: string[], red: Red, guardado: Record<string, string> = {}) {
  const pagina = await abrirPagina({
    html, guiones, token: tokenDe('ana'), guardado,
    responder: (ruta) => (red[ruta] ?? assert.fail(`nadie esperaba ${ruta}`))(),
  });
  return {
    ...pagina,
    /** Pulsa ese elemento, o el que hay dentro con ese selector. */
    pulsar(id: string, selector?: string) {
      const elemento = selector ? pagina.el(id).querySelector(selector) : pagina.el(id);
      pagina.pulsar(elemento ?? assert.fail(`no está ${selector}`));
      return pagina.asentar();
    },
  };
}

/** Las formas de no recibir respuesta a un envío, y cuánto tarda la página en darse por enterada. */
const FALLOS: Record<string, { contesta: Contestar; alCaboDe: number; renovacion?: Contestar }> = {
  'no hay conexión': { contesta: () => { throw new TypeError('Failed to fetch'); }, alCaboDe: 0 },
  'falla la base': { contesta: averia, alCaboDe: 0 },
  'nadie contesta': { contesta: nunca, alCaboDe: 90_000 },
  'la sesión caducó y su renovación no contesta': { contesta: () => ({ status: 401, cuerpo: { ok: false } }), alCaboDe: 25_000, renovacion: nunca },
};

// ─────────────────────────────  Planes  ─────────────────────────────

const PLANES: Red = {
  '/api/plans': () => ({ cuerpo: { plans: PLAN_CATALOG } }),
  '/api/config': () => ({ cuerpo: { demoPlanActivation: true } }),
  '/api/account': laCuenta,
};
const abrirPlanes = async (cambios: Red = {}, guardado?: Record<string, string>) => {
  const red = { ...PLANES, ...cambios };
  const pagina = await abrir('planes.html', ['planes.js'], red, guardado);
  const tarjetas = () => pagina.el('plans').innerHTML.split('<article').slice(1);
  /** El botón de cada tarjeta: lo que dice y a dónde lleva. */
  const boton = (plan: 'gratis' | 'pro') => {
    const [, atributos, texto] = /<a class="portal-button[^"]*"([^>]*)>([^<]*)<\/a>/.exec(tarjetas()[plan === 'pro' ? 1 : 0]!)!;
    return { texto, activa: atributos.includes('data-activate-demo'), href: /href="([^"]*)"/.exec(atributos)![1] };
  };
  return { ...pagina, red, boton, dice: () => pagina.el('message').textContent };
};

for (const [cual, { contesta, alCaboDe, renovacion }] of Object.entries(FALLOS)) {
  test(`planes: si al activar ${cual}, se dice y se puede volver a pulsar`, async () => {
    const p = await abrirPlanes(
      { '/api/account/activar-demo': contesta, ...(renovacion ? { '/api/auth/refresh': renovacion } : {}) },
      { radar_refresh: 'refresco' },
    );
    await p.pulsar('plans', '[data-activate-demo]');
    await p.avanzar(alCaboDe);

    assert.match(p.dice(), /No pudimos continuar/);
    assert.equal(p.el('message').className, 'message error');

    p.red['/api/account/activar-demo'] = () => laCuenta({ plan: 'pro' });
    await p.pulsar('plans', '[data-activate-demo]');
    assert.match(p.dice(), /tu acceso completo está activo/);
  });
}

test('planes: una vez activado no hace falta volver a pedir nada para enseñarlo', async () => {
  const p = await abrirPlanes({ '/api/account/activar-demo': () => laCuenta({ plan: 'pro' }) });
  p.red['/api/plans'] = averia;

  await p.pulsar('plans', '[data-activate-demo]');

  assert.match(p.dice(), /tu acceso completo está activo/);
  assert.equal(p.boton('pro').texto, 'Plan actual');
});

test('planes: si no se pudo leer la cuenta, no se ofrece activar un plan que puede tener ya', async () => {
  for (const contesta of [averia, FALLOS['no hay conexión']!.contesta]) {
    const p = await abrirPlanes({ '/api/account': contesta });

    assert.deepEqual(p.boton('pro'), { texto: 'Volver a comprobar mi plan', activa: false, href: '/planes' });
    assert.match(p.dice(), /No pudimos comprobar qué plan tienes/);
    assert.match(textoDe(p.el('plans').innerHTML), /Radar Pro Gratis por ahora/, 'los planes se ven igual');
    assert.equal(p.el('session-link').textContent, 'Mi cuenta', 'sigue dentro');
  }
});

test('planes: si no se pueden leer los planes, o lo que cuestan hoy, se dice en vez de enseñar un precio que no es', async () => {
  for (const ruta of ['/api/plans', '/api/config']) {
    for (const contesta of [averia, demasiadas]) {
      const p = await abrirPlanes({ [ruta]: contesta });

      assert.match(p.dice(), /No se pudieron cargar los planes/, ruta);
      assert.doesNotMatch(p.el('plans').innerHTML, /plan-price/, ruta);
      assert.equal(p.el('payment-availability').hidden, true, 'no sigue «Comprobando…»');
      assert.equal(p.el('session-link').textContent, 'Mi cuenta', 'sigue dentro');
    }
  }
});

test('planes: a quien se le acabó la sesión se le ofrece entrar, como a cualquiera', async () => {
  const p = await abrirPlanes({ '/api/account': () => ({ status: 401, cuerpo: { ok: false } }) });

  assert.deepEqual([p.boton('gratis').href, p.boton('pro').href], ['/login', '/login']);
  assert.equal(p.el('session-link').href, '/login');
  assert.equal(p.dice(), '');
});

// ─────────────────────────────  Mi cuenta  ─────────────────────────────

const MI_CUENTA: Red = {
  '/api/account': laCuenta,
  '/api/config': () => ({ cuerpo: {} }),
  '/api/facets?source=todas': () => ({ cuerpo: { cities: ['cali'] } }),
};
const abrirCuenta = async (cambios: Red) => {
  const red = { ...MI_CUENTA, ...cambios };
  return { ...await abrir('cuenta.html', ['nombres.js', 'cuenta.js'], red, { radar_refresh: 'refresco' }), red };
};

test('la cuenta dice qué alertas no salen porque el plan no las cubre', async () => {
  const dos = ['cali', 'pasto'].map((id) => ({ ...CUENTA.alerts[0], id, city: id }));
  const p = await abrirCuenta({ '/api/account': () => laCuenta({ alerts: dos, alertasSinCubrir: [dos[1].id] }) });

  const [cali, pasto] = p.el('alerts-list').innerHTML.split('</article>').map(textoDe);
  assert.match(cali, /Cali .*Activa/);
  assert.match(pasto, /Pasto .*En espera/);
  assert.match(pasto, /Tu plan no la cubre/);
});

test('mi cuenta: a quien se le acaba lo pagado se le dice, y se le lleva a renovar', async () => {
  const pagado = { subscriptionSource: 'wompi', subscriptionValidUntil: '2027-01-31T15:00:00Z' };
  const plan = async (cambios: Record<string, unknown>) => {
    const p = await abrirCuenta({ '/api/account': () => laCuenta({ ...pagado, ...cambios }) });
    return ['subscription-status', 'plan-copy', 'plan-link'].map((id) => p.el(id).textContent);
  };

  assert.deepEqual(await plan({ plan: 'free', subscriptionStatus: 'past_due' }),
    ['Terminada', 'Se acabaron los 30 días que pagaste. Tus guardados siguen aquí.', 'Renovar Radar Pro']);
  assert.equal((await plan({ plan: 'pro', subscriptionStatus: 'active', puedeRenovar: true }))[2], 'Renovar Radar Pro');
  assert.equal((await plan({ plan: 'pro', subscriptionStatus: 'active', puedeRenovar: false }))[2], 'Ver planes');
  // Lo que se le regaló no lo pagó: se le dice que terminó, sin hablarle de un pago.
  assert.deepEqual(await plan({ plan: 'free', subscriptionStatus: 'past_due', subscriptionSource: 'admin' }),
    ['Terminada', 'Se acabó el tiempo de tu Radar Pro. Tus guardados siguen aquí.', 'Ver planes']);
  // Un pago pendiente que lleva una persona no tiene fecha, y sigue diciendo lo de siempre.
  assert.equal((await plan({ plan: 'free', subscriptionStatus: 'past_due', subscriptionSource: 'admin', subscriptionValidUntil: null }))[0], 'Pago pendiente');
});

for (const [cual, { contesta, alCaboDe, renovacion }] of Object.entries(FALLOS)) {
  test(`mi cuenta: si al eliminar una alerta ${cual}, se dice y se puede volver a pulsar`, async () => {
    const p = await abrirCuenta({ '/api/account/alerts/cali': contesta, ...(renovacion ? { '/api/auth/refresh': renovacion } : {}) });
    const eliminar = p.el('alerts-list').querySelector('[data-delete-alert]')!;
    await p.pulsar('alerts-list', '[data-delete-alert]');
    await p.avanzar(alCaboDe);

    assert.match(p.el('alert-message').textContent, /No pudimos confirmar si la alerta se eliminó/);
    assert.equal(eliminar.disabled, false);

    p.red['/api/account/alerts/cali'] = () => laCuenta({ alerts: [] });
    await p.pulsar('alerts-list', '[data-delete-alert]');
    assert.match(p.el('alerts-list').innerHTML, /Aún no tienes alertas/);
    assert.equal(p.el('alert-message').textContent, 'Alerta eliminada.');
  });
}

test('mi cuenta: si dos respuestas se cruzan queda lo último, y el Radar lo sabe', async () => {
  const alerta = (id: string) => ({ ...CUENTA.alerts[0], id, city: id });
  const alSegundo = (n: number, alerts: object[]) => laCuenta({ updatedAt: `2026-12-28T10:00:0${n}.000Z`, alerts });
  const soltar: Record<string, () => void> = {};
  const enMano = (id: string, respuesta: Respuesta): Contestar => () => new Promise((listo) => { soltar[id] = () => listo(respuesta); });
  const p = await abrirCuenta({
    '/api/account': () => alSegundo(1, [alerta('cali'), alerta('pasto')]),
    '/api/account/alerts/cali': enMano('cali', alSegundo(2, [alerta('pasto')])),
    '/api/account/alerts/pasto': enMano('pasto', alSegundo(3, [])),
  });
  await p.pulsar('alerts-list', '[data-delete-alert="cali"]');
  await p.pulsar('alerts-list', '[data-delete-alert="pasto"]');

  for (const id of ['pasto', 'cali']) {
    soltar[id]!();
    await p.asentar();
    assert.match(p.el('alerts-list').innerHTML, /Aún no tienes alertas/, `al contestar lo de ${id}`);
  }
  assert.deepEqual(JSON.parse(p.guardado.get('radar_cuenta_v1')!).alerts, [], 'si no, al volver sin red saldría «Alerta activa»');
});

test('mi cuenta: si al crear una alerta se pierde la respuesta, no se dice que no se creó', async () => {
  for (const contesta of [FALLOS['no hay conexión']!.contesta, averia]) {
    const p = await abrirCuenta({ '/api/account/alerts': contesta });
    const boton = { disabled: false };
    await p.el('alert-form').manejadores.submit![0]!({ preventDefault() {}, submitter: boton });

    assert.match(p.el('alert-message').textContent, /No pudimos confirmar si la alerta se guardó/);
    assert.equal(boton.disabled, false, 'se puede volver a pulsar');
  }
});

test('mi cuenta: si falla solo la configuración, la cuenta se ve y de los correos no se dice nada', async () => {
  for (const contesta of [averia, demasiadas, FALLOS['no hay conexión']!.contesta]) {
    const p = await abrirCuenta({ '/api/config': contesta });

    assert.equal(p.el('account-content').hidden, false);
    assert.equal(p.el('account-name').textContent, 'Ana');
    assert.equal(p.el('delivery-note').hidden, true, 'no se sabe si salen');
  }
});

test('mi cuenta: una descarga que falla se dice al lado del botón', async () => {
  for (const [boton, ruta] of [['export-csv-link', '/api/account/export.csv'], ['export-link', '/api/account/resumen']] as const) {
    for (const cual of ['no hay conexión', 'falla la base', 'nadie contesta']) {
      const { contesta, alCaboDe } = FALLOS[cual]!;
      const p = await abrirCuenta({ [ruta]: contesta });
      await p.pulsar(boton);
      await p.avanzar(alCaboDe);
      assert.match(p.el('export-message').textContent, /No se pudo preparar la descarga/, cual);
    }
  }
});
