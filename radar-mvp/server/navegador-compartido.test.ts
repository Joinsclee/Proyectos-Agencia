/**
 * Dos personas en el mismo navegador.
 *
 * Pasa en el computador de una oficina o de una casa. La sesión y lo que cada persona va
 * guardando viven en el mismo almacenamiento, y lo comparten todas las pestañas: sin
 * mirar de quién es cada cosa, la renovación tardía de Ana pisaba la sesión de Beto, y
 * las simulaciones y el presupuesto de Ana acababan escritos en la cuenta de Beto.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';

const leer = (archivo: string) => readFile(new URL(`./public/${archivo}`, import.meta.url), 'utf8');
const [app, sesion] = await Promise.all([leer('app.js'), leer('sesion.js')]);
const trozo = (desde: string, hasta: string) => app.slice(app.indexOf(desde), app.indexOf(hasta));
const PAGINAS = {
  'la aplicación': {
    guion: [
      sesion,
      trozo('const GUEST_FAVS_KEY', '/** Debe coincidir con CUPO_MENSUAL_FREE'),
      trozo('function readStoredJson', 'const favSet = new Set('),
      trozo('const propertyCache', 'async function initAuth'),
      trozo('async function sumarLaCuenta', '/**\n * La bienvenida de una cuenta nueva.'),
      trozo('function normalizeRadarPreferences', '/**\n * ¿Ya se aplicó solo el Radar guardado'),
      trozo('function persistRadarAlert', 'function prepareRadarAlert'),
      trozo('function persistSimulations', '/**\n * La lista de simulaciones guardadas'),
    ].join('\n'),
    pedir: 'fetchConSesion',
  },
  'las demás páginas': { guion: sesion, pedir: 'RadarSesion.fetch' },
};
type Donde = keyof typeof PAGINAS;
const DONDE = Object.keys(PAGINAS) as Donde[];

/** Un token como los de Supabase: lo que dice quién es va dentro, en `sub`. */
const tokenDe = (persona: string, vuelta = 1) =>
  ['e30', Buffer.from(JSON.stringify({ sub: persona, vuelta, name: 'Íñigo Ñáñez' })).toString('base64url'), 'firma'].join('.');
const sesionDe = (persona: string, vuelta = 1) => ({ radar_token: tokenDe(persona, vuelta), radar_refresh: `refresco-${persona}-${vuelta}` });

type Contestar = (url: string, opciones?: { headers?: Record<string, string>; body?: string }) => Response | Promise<Response>;

/** Un navegador: un almacenamiento y las pestañas que lo comparten. */
function navegador(inicial: Record<string, string>) {
  const guardado = new Map(Object.entries(inicial));
  const pestanas: Array<{ oyentes: Array<[string, (e: object) => void]> }> = [];
  const almacen = (propia?: object) => {
    const avisar = (key: string) => pestanas.filter((p) => p !== propia)
      .forEach((p) => p.oyentes.filter(([tipo]) => tipo === 'storage').forEach(([, f]) => f({ key })));
    return {
      getItem: (k: string) => guardado.get(k) ?? null,
      setItem: (k: string, v: string) => { guardado.set(k, String(v)); avisar(k); },
      removeItem: (k: string) => { if (guardado.delete(k)) avisar(k); },
    };
  };
  return {
    guardado: () => Object.fromEntries(guardado),
    /** Lo que hace otra pestaña con el almacenamiento. */
    otraPestana: almacen(),
    abrir(donde: Donde, contestar: Contestar = () => Response.json({ ok: true })) {
      const pestana = { oyentes: [] as Array<[string, (e: object) => void]>, recargas: 0 };
      const avisos: string[] = [];
      pestanas.push(pestana);
      const localStorage = almacen(pestana);
      const contexto = vm.createContext({
        localStorage, atob, AbortController, fetch: async (url: string, opciones?: object) => contestar(url, opciones),
        addEventListener: (tipo: string, f: (e: object) => void) => { pestana.oyentes.push([tipo, f]); },
        location: { reload() { pestana.recargas += 1; } },
        renderAuthBar() {}, showToast: (texto: string) => { avisos.push(texto); }, darLaBienvenidaSiHaceFalta() {}, setTimeout() {},
      });
      vm.runInContext('window = globalThis;', contexto);
      vm.runInContext(PAGINAS[donde].guion, contexto);
      return {
        pedir: vm.runInContext(`(url) => ${PAGINAS[donde].pedir}(url)`, contexto) as (url: string) => Promise<Response>,
        /** Un listado o una ficha, que a una sesión caducada le contestan como a cualquiera. */
        listado: (url: string) => vm.runInContext('pedirJSON', contexto)(url) as Promise<{ plan: string }>,
        avisos,
        sincronizar: () => vm.runInContext('syncAccountContext()', contexto) as Promise<void>,
        salir: () => vm.runInContext('RadarSesion.salir()', contexto),
        suceso: (tipo: string, e: object) => pestana.oyentes.filter(([t]) => t === tipo).forEach(([, f]) => f(e)),
        recargas: () => pestana.recargas,
      };
    },
  };
}
const guardar = (nav: ReturnType<typeof navegador>, cosas: Record<string, string>) =>
  Object.entries(cosas).forEach(([k, v]) => nav.otraPestana.setItem(k, v));
const turno = () => new Promise((listo) => setImmediate(listo));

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
const renovada = () => Response.json({ ok: true, token: tokenDe('ana', 2), refreshToken: 'refresco-ana-2' });
const rechazada = () => Response.json({ ok: false }, { status: 401 });

for (const donde of DONDE) {
  test(`en ${donde}, la renovación tardía de una persona no toca la sesión de la que entró después`, async () => {
    for (const respuesta of [renovada, rechazada]) {
      const { nav, pestana, cuenta, enviadas, contestar } = await anaRenovando(donde);

      guardar(nav, sesionDe('beto'));
      contestar(respuesta());

      await assert.rejects(cuenta);
      const { radar_token, radar_refresh } = nav.guardado();
      assert.deepEqual({ radar_token, radar_refresh }, sesionDe('beto'));
      assert.equal(enviadas.length, 1, 'lo que pidió Ana no se repite como Beto');
      assert.ok(pestana.recargas() > 0, 'la pestaña sigue enseñando lo de Ana');
    }
  });

  test(`en ${donde}, la renovación tardía no vuelve a abrir una sesión que se cerró`, async () => {
    const { nav, cuenta, contestar } = await anaRenovando(donde);

    nav.otraPestana.removeItem('radar_token');
    nav.otraPestana.removeItem('radar_refresh');
    contestar(renovada());

    await assert.rejects(cuenta);
    assert.deepEqual([nav.guardado().radar_token, nav.guardado().radar_refresh], [undefined, undefined]);
  });

  test(`en ${donde}, si ya la renovó otra pestaña de la misma persona, vale esa`, async () => {
    for (const respuesta of [renovada, rechazada]) {
      const { nav, pestana, cuenta, enviadas, contestar } = await anaRenovando(donde);

      guardar(nav, sesionDe('ana', 3));
      contestar(respuesta());

      assert.equal((await cuenta).status, 200);
      assert.equal(enviadas.at(-1), `Bearer ${tokenDe('ana', 3)}`);
      const { radar_token, radar_refresh } = nav.guardado();
      assert.deepEqual({ radar_token, radar_refresh }, sesionDe('ana', 3));
      assert.equal(pestana.recargas(), 0);
    }
  });
}

/** La sesión que hay guardada. */
const guardada = (nav: ReturnType<typeof navegador>) => {
  const { radar_token, radar_refresh } = nav.guardado();
  return { radar_token, radar_refresh };
};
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
    guardar(nav, sesionDe('ana', 3));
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

    guardar(nav, sesionDe('ana', 3));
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

    if (yaRenovada) guardar(nav, sesionDe('ana', 2));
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

/** Lo que una persona va dejando en el navegador y la aplicación sube a su cuenta al entrar. */
const LO_DE_ANA = {
  radar_guest_favorites_v1: '[{"kind":"banco","id":"1","property":{}}]',
  radar_preferences_v1: '{"complete":true,"city":"cali","budget":"300"}',
  radar_simulations_v1: '[{"key":"banco:1","kind":"banco","id":"1","base":300}]',
  radar_alert_v1: '{"status":"draft","city":"cali"}',
  radar_setup_dismissed_v1: '1',
};
const DEL_APARATO = { radar_onboarding_v1: '1' };
const personal = (guardado: Record<string, string>) => Object.fromEntries(Object.keys(LO_DE_ANA).flatMap((k) => (k in guardado ? [[k, guardado[k]]] : [])));

test('lo que dejó una persona no pasa a la cuenta de la siguiente', () => {
  const nav = navegador({ ...sesionDe('ana'), ...LO_DE_ANA, ...DEL_APARATO });
  nav.abrir('la aplicación');
  assert.deepEqual(personal(nav.guardado()), LO_DE_ANA, 'a Ana no se le toca nada');

  // La sesión de Ana caducó, o Beto entró encima sin que nadie la cerrara.
  guardar(nav, sesionDe('beto'));
  nav.abrir('la aplicación');

  assert.deepEqual(personal(nav.guardado()), {});
  assert.equal(nav.guardado().radar_onboarding_v1, '1', 'lo que es del aparato se queda');
});

test('lo que alguien preparó antes de tener cuenta sí pasa a la suya', () => {
  const nav = navegador(LO_DE_ANA);
  nav.abrir('la aplicación');

  guardar(nav, sesionDe('ana'));
  nav.abrir('la aplicación');

  assert.deepEqual(personal(nav.guardado()), LO_DE_ANA);
});

test('cerrar sesión se lleva la sesión y lo personal', () => {
  const nav = navegador({ ...sesionDe('ana'), ...LO_DE_ANA, ...DEL_APARATO });

  nav.abrir('las demás páginas').salir();

  assert.deepEqual(nav.guardado(), DEL_APARATO);
});

test('la sesión solo la cierra sesion.js, y la aplicación la carga antes de leer nada', async () => {
  for (const guion of ['app.js', 'cuenta.js', 'comparador.js', 'planes.js', 'pago.js', 'admin.js', 'asistente.js']) {
    assert.doesNotMatch(await leer(guion), /removeItem\('radar_(token|refresh)'\)/, guion);
  }
  const portada = await leer('index.html');
  assert.ok(portada.indexOf('src="/sesion.js"') > 0);
  assert.ok(portada.indexOf('src="/sesion.js"') < portada.indexOf('src="/app.js"'));
});

test('si cambia la persona en otra pestaña, esta se vuelve a cargar; si solo se renovó, no', () => {
  const nav = navegador({ ...sesionDe('ana'), ...LO_DE_ANA });
  const pestana = nav.abrir('la aplicación');

  guardar(nav, sesionDe('ana', 2));
  assert.equal(pestana.recargas(), 0);

  guardar(nav, sesionDe('beto'));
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

type Simulacion = { key: string; kind: string; id: string; base: number };
interface Cuenta { preferences: { city: string } | null; simulations: Simulacion[]; alerts: Array<{ city: string }> }
const simulacion = (id: string): Simulacion => ({ key: `banco:${id}`, kind: 'banco', id, base: 500 });
const LO_DE_BETO = (): Cuenta => ({
  preferences: { complete: true, city: 'bogota', budget: '900', type: [] } as Cuenta['preferences'],
  simulations: [simulacion('9')],
  alerts: [{ city: 'bogota' }],
});

/** Como la cuenta de verdad (`syncAccount`): lo que manda la página sustituye a lo que había. */
const servidorCon = (cuenta: Cuenta): Contestar => (url, opciones) => {
  if (url === '/api/account/sync') {
    const { preferences, simulations, alertDraft } = JSON.parse(opciones!.body!);
    if (preferences) cuenta.preferences = preferences;
    if (simulations) cuenta.simulations = simulations;
    if (alertDraft) cuenta.alerts = [alertDraft];
  }
  return Response.json({ ok: true, account: cuenta });
};
const claves = ({ simulations }: Cuenta) => simulations.map(({ key }) => key).sort();

test('lo que había sin dueño se suma a la cuenta de quien entra, y no le quita nada', async () => {
  const cuenta = LO_DE_BETO();
  // La versión anterior no apuntaba de quién era: puede ser de Ana, que ya se fue.
  const nav = navegador({ ...LO_DE_ANA, ...sesionDe('beto') });

  await nav.abrir('la aplicación', servidorCon(cuenta)).sincronizar();

  assert.deepEqual(claves(cuenta), ['banco:1', 'banco:9']);
  assert.equal(cuenta.preferences!.city, 'bogota');
  assert.deepEqual(cuenta.alerts.map(({ city }) => city), ['bogota']);
  assert.equal(JSON.parse(nav.guardado().radar_simulations_v1).length, 2, 'y en el navegador se ven las dos');
});

test('quien crea su cuenta se lleva todo lo que preparó sin ella', async () => {
  const cuenta: Cuenta = { preferences: null, simulations: [], alerts: [] };

  await navegador({ ...LO_DE_ANA, ...sesionDe('ana') }).abrir('la aplicación', servidorCon(cuenta)).sincronizar();

  assert.deepEqual(claves(cuenta), ['banco:1']);
  assert.equal(cuenta.preferences!.city, 'cali');
  assert.deepEqual(cuenta.alerts.map(({ city }) => city), ['cali']);
});

test('si no se pudo sumar, la próxima vez se vuelve a leer la cuenta antes de mandar nada', async () => {
  for (const fallo of ['/api/account', '/api/account/sync']) {
    const cuenta = LO_DE_BETO();
    const nav = navegador({ ...LO_DE_ANA, ...sesionDe('beto') });
    let falla = true;
    const contestar: Contestar = (url, opciones) =>
      (falla && url === fallo ? Response.json({ ok: false }, { status: 503 }) : servidorCon(cuenta)(url, opciones));

    await nav.abrir('la aplicación', contestar).sincronizar();
    assert.deepEqual(claves(cuenta), ['banco:9'], fallo);

    falla = false;
    cuenta.simulations.push(simulacion('7')); // Guardada entre tanto desde otro aparato.
    await nav.abrir('la aplicación', contestar).sincronizar();
    assert.deepEqual(claves(cuenta), ['banco:1', 'banco:7', 'banco:9'], fallo);
  }
});

test('una pestaña que se abrió antes de sumar tampoco pisa la cuenta', async () => {
  const cuenta = LO_DE_BETO();
  const nav = navegador({ ...LO_DE_ANA, ...sesionDe('beto') });
  const [una, otra] = [nav.abrir('la aplicación', servidorCon(cuenta)), nav.abrir('la aplicación', servidorCon(cuenta))];

  await una.sincronizar();
  await otra.sincronizar();

  assert.deepEqual(claves(cuenta), ['banco:1', 'banco:9']);
});

test('una vez sumado, lo que se borra aquí se borra también de la cuenta', async () => {
  const cuenta = LO_DE_BETO();
  const nav = navegador({ ...LO_DE_ANA, ...sesionDe('beto') });
  await nav.abrir('la aplicación', servidorCon(cuenta)).sincronizar();

  guardar(nav, { radar_simulations_v1: JSON.stringify([simulacion('9')]) });
  await nav.abrir('la aplicación', servidorCon(cuenta)).sincronizar();

  assert.deepEqual(claves(cuenta), ['banco:9']);
});
