/**
 * Dos personas en el mismo navegador.
 *
 * Pasa en el computador de una oficina o de una casa. La sesión y lo que cada persona va
 * guardando viven en el mismo almacenamiento, y lo comparten todas las pestañas: sin
 * mirar de quién es cada cosa, la renovación tardía de Ana pisaba la sesión de Beto, y
 * las simulaciones y el presupuesto de Ana acababan escritos en la cuenta de Beto.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DONDE, navegador, sesionDe, turno, type Contestar, type Donde, type Navegador,
} from './demo/navegador-de-prueba.js';
import { leerPublico, tokenDe } from './demo/pagina-de-prueba.js';

/** Una pestaña de Ana con el token caducado, parada mientras el servidor le renueva la sesión. */
async function anaRenovando(donde: Donde) {
  const nav = navegador(sesionDe('ana'));
  let contestar!: (r: Response) => void;
  const enviadas: string[] = [];
  const pestana = nav.abrir(donde, (url, opciones) => {
    if (url === '/api/auth/refresh') return new Promise<Response>((listo) => { contestar = listo; });
    const quien = opciones?.headers?.Authorization ?? '';
    enviadas.push(quien);
    return Response.json({ ok: true }, { status: quien.endsWith(tokenDe('ana')) ? 401 : 200 });
  });
  const cuenta = pestana.pedir('/api/account');
  cuenta.catch(() => { /* lo mira cada prueba */ });
  await turno();
  return { nav, pestana, cuenta, enviadas, contestar: (r: Response) => contestar(r) };
}
/** La sesión que hay guardada. */
const guardada = (nav: Navegador) => {
  const { radar_token, radar_refresh } = nav.guardado();
  return { radar_token, radar_refresh };
};
const renovada = () => Response.json({ ok: true, token: tokenDe('ana', 2), refreshToken: 'refresco-ana-2' });
const rechazada = () => Response.json({ ok: false }, { status: 401 });

for (const donde of DONDE) {
  test(`en ${donde}, la renovación tardía de una persona no toca la sesión de la que entró después`, async () => {
    // Al entrar puede no venir refresco, y entonces el guardado sigue siendo el de Ana.
    for (const deBeto of [sesionDe('beto'), { radar_token: tokenDe('beto') }]) {
      for (const respuesta of [renovada, rechazada]) {
        const { nav, pestana, cuenta, enviadas, contestar } = await anaRenovando(donde);

        nav.guardar(deBeto);
        contestar(respuesta());

        await assert.rejects(cuenta);
        assert.deepEqual(guardada(nav), { ...sesionDe('ana'), ...deBeto });
        assert.equal(enviadas.length, 1, 'lo que pidió Ana no se repite como Beto');
        assert.ok(pestana.recargas() > 0, 'la pestaña sigue enseñando lo de Ana');
      }
    }
  });

  test(`en ${donde}, la renovación tardía no vuelve a abrir una sesión que se cerró`, async () => {
    const { nav, cuenta, contestar } = await anaRenovando(donde);

    nav.otraPestana.removeItem('radar_token');
    nav.otraPestana.removeItem('radar_refresh');
    contestar(renovada());

    await assert.rejects(cuenta);
    assert.deepEqual(guardada(nav), { radar_token: undefined, radar_refresh: undefined });
  });

  test(`en ${donde}, si ya la renovó otra pestaña de la misma persona, vale esa`, async () => {
    for (const respuesta of [renovada, rechazada]) {
      const { nav, pestana, cuenta, enviadas, contestar } = await anaRenovando(donde);

      nav.guardar(sesionDe('ana', 3));
      contestar(respuesta());

      assert.equal((await cuenta).status, 200);
      assert.equal(enviadas.at(-1), `Bearer ${tokenDe('ana', 3)}`);
      assert.deepEqual(guardada(nav), sesionDe('ana', 3));
      assert.equal(pestana.recargas(), 0);
    }
  });
}

type Peticion = { quien: string; contestar(r: Response): void };
/** Deja cada petición en manos de la prueba, y a la renovación le da la sesión que toque. */
function enMano(alRenovar: () => Response) {
  const peticiones: Peticion[] = [];
  let renovaciones = 0;
  const contestar: Contestar = (url, opciones) => {
    if (url === '/api/auth/refresh') { renovaciones += 1; return alRenovar(); }
    return new Promise((listo) => { peticiones.push({ quien: opciones?.headers?.Authorization ?? '', contestar: listo }); });
  };
  return { contestar, peticiones, renovaciones: () => renovaciones };
}

for (const donde of DONDE) {
  test(`en ${donde}, un 401 que llega tarde no cierra la sesión que ya renovó otra pestaña`, async () => {
    const nav = navegador(sesionDe('ana'));
    const { contestar, peticiones, renovaciones } = enMano(renovada);
    const cuenta = nav.abrir(donde, contestar).pedir('/api/account');
    await turno();
    peticiones[0]!.contestar(rechazada());
    await turno();
    assert.equal(peticiones[1]!.quien, `Bearer ${tokenDe('ana', 2)}`);

    // Mientras el Radar contesta, otra pestaña renueva la que acababa de renovarse.
    nav.guardar(sesionDe('ana', 3));
    peticiones[1]!.contestar(rechazada());
    await turno();

    assert.deepEqual(guardada(nav), sesionDe('ana', 3));
    assert.equal(peticiones[2]?.quien, `Bearer ${tokenDe('ana', 3)}`);
    peticiones[2]!.contestar(Response.json({ ok: true }));
    assert.equal((await cuenta).status, 200);
    assert.equal(renovaciones(), 1);
  });

  test(`en ${donde}, si al llegar el 401 ya hay otra sesión guardada, se repite con ella y no se gasta su refresco`, async () => {
    const nav = navegador(sesionDe('ana'));
    const { contestar, peticiones, renovaciones } = enMano(renovada);
    const cuenta = nav.abrir(donde, contestar).pedir('/api/account');
    await turno();

    nav.guardar(sesionDe('ana', 3));
    peticiones[0]!.contestar(rechazada());
    await turno();

    assert.equal(peticiones[1]?.quien, `Bearer ${tokenDe('ana', 3)}`);
    assert.equal(renovaciones(), 0);
    peticiones[1]!.contestar(Response.json({ ok: true }));
    assert.equal((await cuenta).status, 200);
  });
}

test('un listado que contesta como a cualquiera se repite con la sesión buena', async () => {
  for (const yaRenovada of [false, true]) {
    const nav = navegador(sesionDe('ana'));
    const { contestar, peticiones, renovaciones } = enMano(renovada);
    const listado = nav.abrir('la aplicación', contestar).listado('/api/portal');
    await turno();

    if (yaRenovada) nav.guardar(sesionDe('ana', 2));
    peticiones[0]!.contestar(Response.json({ plan: 'anonimo' }));
    await turno();

    assert.equal(peticiones[1]?.quien, `Bearer ${tokenDe('ana', 2)}`);
    assert.equal(renovaciones(), yaRenovada ? 0 : 1);
    peticiones[1]!.contestar(Response.json({ plan: 'suscrito' }));
    assert.equal((await listado).plan, 'suscrito');
  }
});

test('si la sesión del listado ya no se puede renovar, se cierra y se dice una sola vez', async () => {
  const nav = navegador(sesionDe('ana'));
  const { contestar, peticiones } = enMano(rechazada);
  const pestana = nav.abrir('la aplicación', contestar);
  const listados = [pestana.listado('/api/portal'), pestana.listado('/api/home')];
  await turno();

  peticiones.forEach((p) => p.contestar(Response.json({ plan: 'anonimo' })));

  assert.deepEqual((await Promise.all(listados)).map(({ plan }) => plan), ['anonimo', 'anonimo']);
  assert.deepEqual(guardada(nav), { radar_token: undefined, radar_refresh: undefined });
  assert.equal(pestana.avisos.filter((aviso) => /expiró/.test(aviso)).length, 1);
  assert.equal(pestana.recargas(), 0, 'quita ella misma lo que es de la cuenta');
});

test('al caducar la sesión, las demás páginas se vuelven a cargar: lo que enseñan es de su cuenta', async () => {
  const nav = navegador(sesionDe('ana'));
  const pestana = nav.abrir('las demás páginas', rechazada);

  await pestana.pedir('/api/account/alerts', { method: 'POST' });

  assert.equal(pestana.recargas(), 1);
  assert.deepEqual(guardada(nav), { radar_token: undefined, radar_refresh: undefined }, 'y ya no hay con qué volver a caducar');
});

test('si con la sesión recién renovada el listado sigue igual, la sesión no se cierra', async () => {
  // Puede ser una copia guardada por el camino: cerrarla echaría a quien la tiene bien.
  const nav = navegador(sesionDe('ana'));
  const { contestar, peticiones } = enMano(renovada);
  const listado = nav.abrir('la aplicación', contestar).listado('/api/portal');
  await turno();
  peticiones[0]!.contestar(Response.json({ plan: 'anonimo' }));
  await turno();
  peticiones[1]!.contestar(Response.json({ plan: 'anonimo' }));

  assert.equal((await listado).plan, 'anonimo');
  assert.deepEqual(guardada(nav), sesionDe('ana', 2));
});

test('un listado que falla al repetirlo es un fallo, no la vista de quien no tiene cuenta', async () => {
  const { contestar, peticiones } = enMano(renovada);
  const listado = navegador(sesionDe('ana')).abrir('la aplicación', contestar).listado('/api/portal');
  await turno();
  peticiones[0]!.contestar(Response.json({ plan: 'anonimo' }));
  await turno();
  peticiones[1]!.contestar(new Response('<html>', { status: 502 }));

  await assert.rejects(listado, /502/);
});

/** Lo que una persona va dejando en el navegador. Lo que llega a su cuenta lo prueba `la-cuenta-manda`. */
const SIN_ENTRAR = {
  radar_guest_simulations_v1: '[{"key":"banco:1","kind":"banco","id":"1","base":300}]',
  radar_setup_dismissed_v1: '1',
};
const LO_DE_ANA = {
  ...SIN_ENTRAR,
  radar_cuenta_v1: '{"de":"ana","updatedAt":"2026-12-01T10:00:00.000Z","preferences":{"complete":true,"city":"cali","budget":"300"}}',
};
const DEL_APARATO = { radar_onboarding_v1: '1' };
const personal = (guardado: Record<string, string>) => Object.fromEntries(Object.keys(LO_DE_ANA).flatMap((k) => (k in guardado ? [[k, guardado[k]]] : [])));

test('lo que dejó una persona no pasa a la cuenta de la siguiente', () => {
  const nav = navegador({ ...sesionDe('ana'), ...LO_DE_ANA, ...DEL_APARATO });
  nav.abrir('la aplicación');
  assert.deepEqual(personal(nav.guardado()), LO_DE_ANA, 'a Ana no se le toca nada');

  // La sesión de Ana caducó, o Beto entró encima sin que nadie la cerrara.
  nav.guardar(sesionDe('beto'));
  nav.abrir('la aplicación');

  assert.deepEqual(personal(nav.guardado()), { radar_cuenta_v1: '{"de":"beto"}' });
  assert.equal(nav.guardado().radar_onboarding_v1, '1', 'lo que es del aparato se queda');
});

test('lo que alguien preparó antes de tener cuenta sí pasa a la suya', () => {
  const nav = navegador(SIN_ENTRAR);
  nav.abrir('la aplicación');

  nav.guardar(sesionDe('ana'));
  nav.abrir('la aplicación');

  assert.deepEqual(personal(nav.guardado()), { ...SIN_ENTRAR, radar_cuenta_v1: '{"de":"ana"}' });
});

test('lo que contesta la cuenta de quien ya no está no se apunta en este navegador', () => {
  for (const quienSigue of ['nadie', 'otra persona']) {
    const nav = navegador(sesionDe('ana'));
    const pestana = nav.abrir('las demás páginas');
    if (quienSigue === 'nadie') pestana.salir(); else nav.guardar(sesionDe('beto'));
    const antes = nav.guardado();

    pestana.recordarCuenta({ updatedAt: '2026-12-01T10:00:00.000Z', preferences: { city: 'cali' } });

    assert.deepEqual(nav.guardado(), antes, `sigue ${quienSigue}`);
  }
});

test('cerrar sesión se lleva la sesión y lo personal, menos lo que no llegó a pasar a su cuenta', () => {
  const alSalirCon = (loSuyo: Record<string, string>) => {
    const nav = navegador({ ...sesionDe('ana'), ...loSuyo, ...DEL_APARATO });
    nav.abrir('las demás páginas').salir();
    return nav.guardado();
  };
  const { radar_guest_simulations_v1: sinPasar, ...loDemas } = LO_DE_ANA;

  assert.deepEqual(alSalirCon(loDemas), DEL_APARATO);
  assert.deepEqual(alSalirCon(LO_DE_ANA), {
    ...DEL_APARATO, radar_guest_simulations_v1: sinPasar, radar_cuenta_v1: '{"de":"ana"}',
  }, 'es la única copia, y sigue a nombre de su dueña');
});

test('la sesión solo la cierra sesion.js, y la aplicación la carga antes de leer nada', async () => {
  for (const guion of ['app.js', 'cuenta.js', 'comparador.js', 'planes.js', 'pago.js', 'admin.js', 'asistente.js']) {
    assert.doesNotMatch(await leerPublico(guion), /removeItem\('radar_(token|refresh)'\)/, guion);
  }
  const portada = await leerPublico('index.html');
  assert.ok(portada.indexOf('src="/sesion.js"') > 0);
  assert.ok(portada.indexOf('src="/sesion.js"') < portada.indexOf('src="/app.js"'));
});

test('si cambia la persona en otra pestaña, esta se vuelve a cargar; si solo se renovó, no', () => {
  const nav = navegador({ ...sesionDe('ana'), ...LO_DE_ANA });
  const pestana = nav.abrir('la aplicación');

  nav.guardar(sesionDe('ana', 2));
  assert.equal(pestana.recargas(), 0);

  nav.guardar(sesionDe('beto'));
  assert.ok(pestana.recargas() > 0);
});

test('volver atrás después de cerrar sesión no enseña la página de antes', () => {
  // El navegador guarda la página entera y la devuelve tal cual, sin haberle avisado de nada.
  for (const desde of ['la misma página', 'otra pestaña']) {
    const nav = navegador(sesionDe('ana'));
    const cuenta = nav.abrir('las demás páginas');
    cuenta.suceso('pageshow', { persisted: true });
    assert.equal(cuenta.recargas(), 0);

    (desde === 'otra pestaña' ? nav.abrir('las demás páginas') : cuenta).salir();
    const antes = cuenta.recargas();
    cuenta.suceso('pageshow', { persisted: true });

    assert.ok(cuenta.recargas() > antes, `cerrando desde ${desde}`);
  }
});
