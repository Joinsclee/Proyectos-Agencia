/**
 * Planes y Mi cuenta cuando la red, la base o la sesión fallan a mitad.
 *
 * Un botón que no recibía respuesta se quedaba apagado para siempre, debajo de «Activando tu
 * acceso completo…», y no quedaba más que recargar. Y si no se podía leer la cuenta, a quien ya
 * tenía Radar Pro se le ofrecía activarlo.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PLAN_CATALOG, planComparison } from './commercial.js';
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

async function abrir(html: string, guiones: string[], red: Red, guardado: Record<string, string> = {}, mandado: unknown[] = []) {
  const pagina = await abrirPagina({
    html, guiones, token: tokenDe('ana'), guardado,
    responder: (ruta, peticion) => {
      if (peticion?.body) mandado.push(JSON.parse(String(peticion.body)));
      return (red[ruta] ?? assert.fail(`nadie esperaba ${ruta}`))();
    },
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
  '/api/plans': () => ({ cuerpo: { plans: PLAN_CATALOG, comparison: planComparison() } }),
  '/api/config': () => ({ cuerpo: { demoPlanActivation: true } }),
  '/api/account': laCuenta,
};
const abrirPlanes = async (cambios: Red = {}, guardado?: Record<string, string>) => {
  const red = { ...PLANES, ...cambios };
  const pagina = await abrir('planes.html', ['marco.js', 'planes.js'], red, guardado);
  const cabezas = () => pagina.el('plans').innerHTML.split('<th scope="col"').slice(1);
  /** El botón de cada plan: lo que dice y a dónde lleva. Si no hay nada que hacer, no es un enlace. */
  const boton = (plan: 'gratis' | 'pro') => {
    const [, atributos = '', texto] = /<(?:a|p) class="boton[^"]*"([^>]*)>([^<]*)<\/(?:a|p)>/.exec(cabezas()[plan === 'pro' ? 1 : 0]!)!;
    return { texto, activa: atributos.includes('data-activate-demo'), href: /href="([^"]*)"/.exec(atributos)?.[1] };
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
    assert.equal(p.el('message').className, 'mensaje error');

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
  assert.deepEqual(p.boton('pro'), { texto: 'Es tu plan', activa: false, href: undefined });
});

test('planes: si no se pudo leer la cuenta, no se ofrece activar un plan que puede tener ya', async () => {
  for (const contesta of [averia, FALLOS['no hay conexión']!.contesta]) {
    const p = await abrirPlanes({ '/api/account': contesta });

    assert.deepEqual(p.boton('pro'), { texto: 'Volver a comprobar mi plan', activa: false, href: '/planes' });
    assert.match(p.dice(), /No pudimos comprobar qué plan tienes/);
    assert.match(textoDe(p.el('plans').innerHTML), /Radar Pro Gratis por ahora/, 'los planes se ven igual');
    assert.match(p.el('authbar').innerHTML, /href="\/cuenta"/, 'sigue dentro');
  }
});

test('planes: si no se pueden leer los planes, o lo que cuestan hoy, se dice en vez de enseñar un precio que no es', async () => {
  for (const ruta of ['/api/plans', '/api/config']) {
    for (const contesta of [averia, demasiadas]) {
      const p = await abrirPlanes({ [ruta]: contesta });

      assert.match(p.dice(), /No se pudieron cargar los planes/, ruta);
      assert.doesNotMatch(p.el('plans').innerHTML, /plan-price/, ruta);
      assert.equal(p.el('plans').hidden, true, 'no sigue la silueta de la espera');
      assert.match(p.el('authbar').innerHTML, /href="\/cuenta"/, 'sigue dentro');
    }
  }
});

test('planes: a quien se le acabó la sesión se le ofrece entrar, como a cualquiera', async () => {
  const p = await abrirPlanes({ '/api/account': () => ({ status: 401, cuerpo: { ok: false } }) });

  assert.deepEqual([p.boton('gratis').href, p.boton('pro').href], ['/login', '/login?next=/planes']);
  assert.match(p.el('authbar').innerHTML, /href="\/login/);
  assert.equal(p.dice(), '');
});

// ─────────────────────────────  Mi cuenta  ─────────────────────────────

const MI_CUENTA: Red = {
  '/api/account': laCuenta,
  '/api/config': () => ({ cuerpo: {} }),
  '/api/facets?source=todas': () => ({ cuerpo: { cities: ['cali'] } }),
};
const abrirCuenta = async (cambios: Red, mandado: any[] = []) => {
  const red = { ...MI_CUENTA, ...cambios };
  return { ...await abrir('cuenta.html', ['nombres.js', 'marco.js', 'cuenta.js'], red, { radar_refresh: 'refresco' }, mandado), red };
};

type Cuenta = Awaited<ReturnType<typeof abrirCuenta>>;

test('a quien entró sin aceptar los términos se le mandan las casillas, y como mucho una vez por minuto', async () => {
  const falta = { '/api/account': () => laCuenta({ needsConsent: true }) };
  for (const p of [await abrirCuenta(falta), await abrirPlanes(falta)]) {
    assert.deepEqual(p.destinos, ['/auth/callback?aceptar=1']);
    assert.ok(p.pestana.get('radar_oauth_destino'), 'para volver a donde estaba');
    const otraVez = () => p.contexto.RadarSesion.pasarPorLasCasillas({ needsConsent: true });
    assert.equal(otraVez(), false, 'si allí no se pudo leer la cuenta, no se quedan mandándose una a la otra');
    await p.avanzar(60_000);
    assert.equal(otraVez(), true);
  }
  assert.deepEqual((await abrirCuenta({})).destinos, []);
});
const guardarAlerta = async (p: Cuenta) => {
  await p.el('alert-form').manejadores.submit![0]!({ preventDefault() {} });
  await p.asentar();
};
/** La frase, con lo que hay elegido en cada desplegable. */
const frase = (p: Cuenta) => ['alert-type', 'alert-city', 'alert-budget'].map((id) => {
  const { value, innerHTML } = p.el(id) as unknown as { value: string; innerHTML: string };
  return new RegExp(`<option value="${value}">([^<]*)<`).exec(innerHTML)?.[1];
});

test('la cuenta dice qué alertas no salen porque el plan no las cubre', async () => {
  const dos = ['cali', 'pasto'].map((id) => ({ ...CUENTA.alerts[0], id, city: id }));
  const p = await abrirCuenta({ '/api/account': () => laCuenta({ alerts: dos, alertasSinCubrir: [dos[1].id] }) });

  const [cali, pasto] = p.el('alerts-list').innerHTML.split('</li>').map(textoDe);
  assert.match(cali, /^Casas en Cali, hasta \$300 millones Activa/);
  assert.match(pasto, /Pasto, .*En espera/);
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
    assert.equal(p.el('alerts-list').innerHTML, '');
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
    assert.equal(p.el('alerts-list').innerHTML, '', `al contestar lo de ${id}`);
  }
  assert.deepEqual(JSON.parse(p.guardado.get('radar_cuenta_v1')!).alerts, [], 'si no, al volver sin red saldría «Alerta activa»');
});

test('mi cuenta: si al crear una alerta se pierde la respuesta, no se dice que no se creó', async () => {
  for (const contesta of [FALLOS['no hay conexión']!.contesta, averia]) {
    const p = await abrirCuenta({ '/api/account/alerts': contesta });
    await guardarAlerta(p);

    assert.match(p.el('alert-message').textContent, /No pudimos confirmar si la alerta se guardó/);
    assert.equal(p.el('alert-save').disabled, false, 'se puede volver a pulsar');
  }
});

test('mi cuenta: con sitio para una alerta, la frase es la que ya tiene, y guardarla la cambia', async () => {
  const mandado: unknown[] = [];
  const p = await abrirCuenta({ '/api/account/alerts': () => laCuenta() }, mandado);
  assert.deepEqual(frase(p), ['casas', 'Cali', '$300 millones']);
  await guardarAlerta(p);
  assert.deepEqual(mandado, [{ id: 'cali', city: 'cali', budget: '300', type: ['house'], frequency: 'weekly', active: true }]);
  assert.equal(p.el('alert-message').textContent, 'Alerta guardada.');
});

test('mi cuenta: una alerta con varios tipos, o con un precio que no está en la lista, se enseña y se guarda tal cual', async () => {
  const mandado: Array<{ type: string[]; budget: string }> = [];
  const suya = { ...CUENTA.alerts[0], type: ['apartment', 'house', 'lot'], budget: '430' };
  const p = await abrirCuenta({ '/api/account': () => laCuenta({ alerts: [suya] }), '/api/account/alerts': () => laCuenta({ alerts: [suya] }) }, mandado);
  assert.deepEqual(frase(p), ['apartamentos, casas y lotes', 'Cali', '$430 millones']);
  assert.match(textoDe(p.el('alerts-list').innerHTML), /^Apartamentos, casas y lotes en Cali, hasta \$430 millones/);
  await guardarAlerta(p);
  assert.deepEqual([mandado[0]!.type, mandado[0]!.budget], [['apartment', 'house', 'lot'], '430']);
});

test('mi cuenta: con Radar Pro se añaden alertas hasta cinco, y se cambia la que se elija', async () => {
  const pro = (n: number) => laCuenta({
    plan: 'pro', entitlements: { maxAlerts: 5 },
    alerts: Array.from({ length: n }, (_, i) => ({ ...CUENTA.alerts[0], id: `a${i}`, budget: String(100 + i * 100) })),
  });
  const mandado: Array<{ id?: string }> = [];
  const p = await abrirCuenta({ '/api/account': () => pro(2), '/api/account/alerts': () => pro(5) }, mandado);
  await guardarAlerta(p);
  assert.equal(mandado[0]!.id, undefined, 'una nueva');
  assert.equal(p.el('alert-form').hidden, true, 'no cabe otra');
  assert.match(p.el('alert-limit').textContent, /Ya tienes las cinco/);

  await p.pulsar('alerts-list', '[data-edit-alert="a2"]');
  assert.equal(p.el('alert-form').hidden, false);
  assert.equal(frase(p)[2], '$300 millones');
  await guardarAlerta(p);
  assert.equal(mandado[1]!.id, 'a2');
});

test('mi cuenta: lo que queda del mes se cuenta en el plan gratuito y no en Radar Pro', async () => {
  const cupo = (limite: number, restantes: number) => ({ limite, restantes, periodo: '2026-12', ilimitado: false });
  const cuenta = { cupo: cupo(20, 13), cupoReportes: cupo(20, 0), consultas: cupo(30, 30) };
  const queda = async (cambios: object, asistenteReady: boolean) => {
    const p = await abrirCuenta({ '/api/account': () => laCuenta({ ...cuenta, ...cambios }), '/api/config': () => ({ cuerpo: { asistenteReady } }) });
    return p.el('queda').hidden ? null : [p.el('queda-vuelve').textContent, textoDe(p.el('queda-lista').innerHTML)];
  };
  assert.deepEqual(await queda({}, true), ['El 1 de enero vuelve a empezar.',
    'Oportunidades completas Te quedan 13 de 20 Preguntas a Mateo Te quedan 30 de 30 Reportes para descargar Ya usaste los 20']);
  assert.doesNotMatch((await queda({}, false))![1]!, /Mateo/, 'sin asistente no se cuentan sus preguntas');
  const sinLimite = { limite: null, restantes: null, ilimitado: true };
  assert.equal(await queda({ plan: 'pro', cupo: sinLimite, cupoReportes: sinLimite, consultas: sinLimite }, true), null);
});

for (const { id, ruta, con, manda, alQuitar } of [
  { id: 'acepta-correos', ruta: '/api/account/consents', con: (si: boolean) => ({ consents: { terms: true, emails: si } }), manda: { emails: false }, alQuitar: /no te enviaremos/ },
  { id: 'aviso-remates', ruta: '/api/account/aviso-remates', con: (si: boolean) => ({ avisoRemates: si }), manda: { active: false }, alQuitar: /no te avisaremos/ },
]) {
  test(`mi cuenta: la casilla «${id}» enseña lo que hay guardado, también si no se pudo cambiar`, async () => {
    const mandado: unknown[] = [];
    const p = await abrirCuenta({ '/api/account': () => laCuenta(con(true)), [ruta]: () => laCuenta(con(false)) }, mandado);
    const casilla = p.el(id) as unknown as { checked: boolean; disabled: boolean };
    const cambiar = async (a: boolean) => {
      casilla.checked = a;
      await p.el(id).manejadores.change![0]!({ target: casilla });
    };
    assert.equal(casilla.checked, true);
    await cambiar(false);
    assert.deepEqual([mandado, casilla.checked], [[manda], false]);
    assert.match(p.el('correos-message').textContent, alQuitar);

    p.red[ruta] = averia;
    await cambiar(true);
    assert.deepEqual([casilla.checked, casilla.disabled], [false, false]);
    assert.match(p.el('correos-message').textContent, /No pudimos guardar el cambio/);
  });
}

test('mi cuenta: el aviso de remates se ofrece solo si hay quien lo mande, y quien ya lo tiene puede quitarlo', async () => {
  const seVe = async (listo: boolean, puesto: boolean) => {
    const p = await abrirCuenta({ '/api/account': () => laCuenta({ avisoRemates: puesto }), '/api/config': () => ({ cuerpo: { avisoRemates: listo } }) });
    return !p.el('casilla-remates').hidden;
  };
  assert.deepEqual([await seVe(false, false), await seVe(true, false), await seVe(false, true)], [false, true, true]);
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
