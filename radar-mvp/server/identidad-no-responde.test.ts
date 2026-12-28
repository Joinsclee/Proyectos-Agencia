/**
 * Un tropiezo del servicio de identidad no echa a nadie de su cuenta.
 *
 * Con un 429, un 5xx o un corte de red, el Radar contestaba 401 como si la sesión no
 * valiera. El navegador intentaba renovarla, fallaba por lo mismo y borraba las
 * credenciales: a quien la tenía bien le tocaba volver a entrar.
 *
 * El servidor se prueba por dentro (`VERCEL=1` lo importa sin abrir puerto) y lo que hace
 * el navegador, en la aplicación y en las demás páginas, con uno de mentira.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import vm from 'node:vm';
import { abrirPagina } from './demo/pagina-de-prueba.js';

process.env.VERCEL = '1';
process.env.SUPABASE_URL = 'https://base-de-mentira.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'clave-de-mentira-para-las-pruebas';
const { manejarPeticion } = await import('./index.js');

const irDeVerdad = globalThis.fetch;
const servidor = createServer(manejarPeticion);
let radar = '';
/** Lo que contesta el servicio de identidad. */
let identidad: () => Response;

before(async () => {
  await new Promise<void>((listo) => { servidor.listen(0, '127.0.0.1', listo); });
  radar = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  globalThis.fetch = (async (url: string | URL, opciones?: RequestInit) => {
    if (String(url).startsWith(radar)) return irDeVerdad(url, opciones);
    return String(url).includes('/auth/v1/') ? identidad() : Response.json([]);
  }) as typeof fetch;
});
after(() => { globalThis.fetch = irDeVerdad; servidor.close(); });

const consultarCuenta = () => fetch(`${radar}/api/account`, { headers: { Authorization: 'Bearer una-sesion' } });
const consultarListado = () => fetch(`${radar}/api/portal`, { headers: { Authorization: 'Bearer una-sesion' } });
const cambiarClave = () => fetch(`${radar}/api/auth/password`, { method: 'POST', body: JSON.stringify({ token: 'la-sesion-del-enlace-del-correo', password: 'una-clave-larga-1' }) });
const renovar = () => fetch(`${radar}/api/auth/refresh`, { method: 'POST', body: JSON.stringify({ refreshToken: 'un-refresco-largo' }) });

const TROPIEZOS: Record<string, () => Response> = {
  'demasiadas peticiones': () => Response.json({ code: 'over_request_rate_limit' }, { status: 429 }),
  'una avería suya': () => new Response('<html>Internal Server Error</html>', { status: 500 }),
  'un corte de red': () => { throw new TypeError('fetch failed'); },
};
for (const [cual, contesta] of Object.entries(TROPIEZOS)) {
  test(`con ${cual}, el Radar dice que no pudo comprobar la sesión, no que ya no valga`, async () => {
    identidad = contesta;
    // Ante un corte de red, el cliente de Supabase insiste en renovar casi medio minuto.
    const peticiones = [consultarCuenta, consultarListado, cambiarClave, ...(cual === 'un corte de red' ? [] : [renovar])];

    for (const pedir of peticiones) {
      const r = await pedir();
      assert.equal(r.status, 503, r.url);
      assert.match((await r.json()).error, /no está respondiendo/);
    }
  });
}

test('una sesión que el servicio rechaza sigue siendo un 401', async () => {
  identidad = () => Response.json({ error_code: 'bad_jwt', msg: 'token is expired' }, { status: 403 });
  assert.equal((await consultarCuenta()).status, 401);

  identidad = () => Response.json({ error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' }, { status: 400 });
  assert.equal((await renovar()).status, 401);
});

const leer = (archivo: string) => readFile(new URL(`./public/${archivo}`, import.meta.url), 'utf8');
const [app, sesion] = await Promise.all([leer('app.js'), leer('sesion.js')]);
const trozo = (desde: string, hasta: string) => app.slice(app.indexOf(desde), app.indexOf(hasta));
const RENOVACIONES = {
  'la aplicación': {
    guion: [sesion, trozo('const auth = {', 'const favKey'), trozo('const propertyCache', 'async function initAuth')].join('\n'),
    pedir: 'fetchConSesion',
  },
  'las demás páginas': { guion: sesion, pedir: 'RadarSesion.fetch' },
};

type Contestar = (opciones: RequestInit) => Response | Promise<Response>;
type Peticion = RequestInit & { plazo?: number };
/** Lo que hace el Radar con un token que caducó: 401. Con cualquier otro contesta bien. */
const segunElToken: Contestar = ({ headers }) => (
  Response.json({}, { status: (headers as Record<string, string>).Authorization === 'Bearer caducado' ? 401 : 200 })
);

/** Pide la cuenta con el token ya caducado. El Radar contesta eso a la renovación. */
function navegador({ guion, pedir }: { guion: string; pedir: string }, alRenovar: () => Response | Promise<Response>, contestar = segunElToken) {
  const guardado = new Map([['radar_token', 'caducado'], ['radar_refresh', 'refresco']]);
  /** Lo que la página deja para dentro de un rato. */
  let relojes: Array<{ vence: () => void; ms: number }> = [];
  const contexto = vm.createContext({
    atob, AbortController,
    addEventListener() {},
    renderAuthBar() {},
    showToast() {},
    localStorage: {
      getItem: (k: string) => guardado.get(k) ?? null,
      setItem: (k: string, v: string) => { guardado.set(k, v); },
      removeItem: (k: string) => { guardado.delete(k); },
    },
    setTimeout: (vence: () => void, ms: number) => { relojes = [...relojes, { vence, ms }]; },
    fetch: async (url: string, opciones: RequestInit = {}) => (url === '/api/auth/refresh' ? alRenovar() : contestar(opciones)),
  });
  vm.runInContext(`window = globalThis;\n${guion}`, contexto);
  const pedirCuenta = vm.runInContext(pedir, contexto) as (url: string, opciones?: Peticion) => Promise<Response>;
  return {
    pedirCuenta: (opciones?: Peticion) => pedirCuenta('/api/account', opciones),
    guardado: () => Object.fromEntries(guardado),
    /** Pasa ese rato entero. */
    pasan(ms: number) {
      const vencidos = relojes.filter((reloj) => reloj.ms <= ms);
      relojes = relojes.filter((reloj) => !vencidos.includes(reloj));
      vencidos.forEach(({ vence }) => vence());
    },
  };
}
const queContesta = (status: number) => () => Response.json({ ok: false }, { status });
const turno = () => new Promise((listo) => setImmediate(listo));
/** Lo que ya puede contestar sin esperar a nada más. */
const alMomento = <T>(respuesta: Promise<T>): Promise<T> => (
  Promise.race([respuesta, turno().then(turno).then(() => assert.fail('sigue esperando'))])
);

for (const [donde, renovacion] of Object.entries(RENOVACIONES)) {
  test(`en ${donde}, si no se pudo renovar por un tropiezo la sesión se conserva`, async () => {
    for (const estado of [429, 500, 503]) {
      const { pedirCuenta, guardado } = navegador(renovacion, queContesta(estado));

      // Como un corte de red: quien pide ya sabe enseñar «no se pudo cargar».
      await assert.rejects(pedirCuenta());

      assert.deepEqual(guardado(), { radar_token: 'caducado', radar_refresh: 'refresco' }, `con un ${estado}`);
    }
  });

  test(`en ${donde}, una sesión que ya no se puede renovar se cierra`, async () => {
    const { pedirCuenta, guardado } = navegador(renovacion, queContesta(401));

    assert.equal((await pedirCuenta()).status, 401);

    assert.deepEqual(guardado(), {});
  });

  test(`en ${donde}, a una renovación que no contesta se la deja de esperar, y lo que llegue tarde aún vale`, async () => {
    const contestar: Array<(r: Response) => void> = [];
    const { pedirCuenta, guardado, pasan } = navegador(renovacion, () => new Promise((llega) => { contestar.push(llega); }));
    for (const intento of [1, 2]) {
      const cuenta = pedirCuenta();
      await turno();
      assert.equal(contestar.length, intento, 'reintentar no puede quedarse con la que no contestó');
      pasan(25_000);
      // La búsqueda se quedaba en «Buscando…». Así falla como sin conexión, y se ofrece reintentar.
      await assert.rejects(Promise.race([cuenta, turno()]));
      assert.deepEqual(guardado(), { radar_token: 'caducado', radar_refresh: 'refresco' });
    }

    // El refresco es de un solo uso: si el servidor ya lo canjeó, perder la respuesta cierra la sesión.
    contestar[0]!(Response.json({ token: 'nuevo', refreshToken: 'refresco-2' }));
    await turno();
    contestar[1]!(queContesta(401)());
    await turno();
    assert.deepEqual(guardado(), { radar_token: 'nuevo', radar_refresh: 'refresco-2' });
    assert.equal((await alMomento(pedirCuenta())).status, 200);
  });

  test(`en ${donde}, si las renovaciones siempre llegan tarde, reintentar sale en cuanto llega una`, async () => {
    // Contestan a los 30 s, y la página deja de esperar a los 25.
    const contestar: Array<(r: Response) => void> = [];
    const { pedirCuenta, pasan } = navegador(renovacion, () => new Promise((llega) => { contestar.push(llega); }));
    const primera = pedirCuenta();
    await turno();
    pasan(25_000);
    await assert.rejects(alMomento(primera), /no contesta/);

    const reintento = pedirCuenta();
    await turno();
    contestar[0]!(Response.json({ token: 'nuevo', refreshToken: 'refresco-2' }));

    assert.equal((await alMomento(reintento)).status, 200);
  });

  test(`en ${donde}, a una lectura que no contesta se la deja de esperar; a un envío no`, async () => {
    const nunca: Contestar = ({ signal }) => new Promise((_, fallar) => { signal?.addEventListener('abort', () => fallar(signal.reason)); });
    const { pedirCuenta, pasan } = navegador(renovacion, queContesta(401), nunca);
    const lectura = pedirCuenta();
    // Dejar de esperarlo no deshace lo que el servidor ya hizo.
    const envio = pedirCuenta({ method: 'POST' });
    const informe = pedirCuenta({ plazo: 90_000 });

    pasan(25_000);
    await assert.rejects(alMomento(lectura), /El servidor no contesta/);
    await assert.rejects(alMomento(informe), /sigue esperando/);

    pasan(90_000);
    await assert.rejects(alMomento(informe), /El servidor no contesta/);
    await assert.rejects(alMomento(envio), /sigue esperando/);
  });
}

/** Una red que se muere a mitad: no contesta nunca, y solo se sale de ahí si la página deja de esperar. */
function redMuerta() {
  let rendirse = () => {};
  return {
    window: {},
    fetch: (_: string, { signal }: RequestInit = {}) => new Promise((_, fallar) => {
      signal?.addEventListener('abort', () => fallar(signal.reason));
    }),
    AbortSignal: {
      timeout() {
        const corte = new AbortController();
        rendirse = () => corte.abort();
        return corte.signal;
      },
    },
    async pasaElPlazo() { rendirse(); await new Promise((listo) => setImmediate(listo)); },
  };
}

test('si la configuración no llega, la página pide la cuenta y abre la ficha del enlace igual', async () => {
  const red = redMuerta();
  const hecho: string[] = [];
  vm.runInNewContext(trozo('async function detectarModoDemo', '// Sin `await` y sin bloquear nada'), {
    ...red,
    capaDeEntrada: null,
    initAuth: () => { hecho.push('la cuenta'); },
    abrirLoDeEntrada: () => { hecho.push('la ficha'); },
  });

  await red.pasaElPlazo();
  assert.deepEqual(hecho, ['la cuenta', 'la ficha']);
});

test('si la comparación de precios no llega se dice, en vez de quedarse en «Recalculando…»', async () => {
  const red = redMuerta();
  const caja = { hidden: true, innerHTML: '', dataset: {} };
  const boton = { dataset: { comparables: '7' }, classList: { add() {}, remove() {} } };
  const escucha = "document.addEventListener('click', async (e) => {\n  const boton = e.target.closest?.('[data-comparables]');";
  vm.runInNewContext(trozo(escucha, '/**\n * Cuánto se aparta del precio medio'), {
    ...red,
    $: () => caja,
    document: { addEventListener: (_: string, pulsar: (e: object) => void) => pulsar({ target: { closest: () => boton } }) },
  });
  assert.match(caja.innerHTML, /Recalculando/);

  await red.pasaElPlazo();
  assert.match(caja.innerHTML, /No se pudo cargar/);
});

/** La portada al arrancar con una sesión guardada, hasta donde le toca a la cuenta. */
async function portada(contestar: () => Response) {
  const barra = { innerHTML: '' };
  const esperas: Array<{ f: () => void; ms: number }> = [];
  const avisos: string[] = [];
  const favSet = new Set(['banco:guardado-sin-cuenta']);
  const contexto = vm.createContext({
    favSet,
    auth: { token: 'vigente', user: null, account: null },
    $: (id: string) => (id === 'authbar' ? barra : null),
    fetchConSesion: async () => contestar(),
    showToast: (texto: string) => { avisos.push(texto); },
    setTimeout: (f: () => void, ms: number) => { esperas.push({ f, ms }); },
    favKey: (kind: string, id: string) => `${kind}:${id}`,
    ...Object.fromEntries(['esc', 'ic'].map((f) => [f, String])),
    ...Object.fromEntries(['paintFavs', 'refrescarMiRadar', 'ponerRadarDeLaCuenta', 'syncGuestFavorites', 'syncAccountContext', 'consumoDelPlan', 'conectarMenuDeCuenta',
      'aplicarVisibilidadDeCuenta', 'updateFavCount'].map((f) => [f, () => {}])),
  });
  const trozo = (desde: string, hasta: string) => app.slice(app.indexOf(desde), app.indexOf(hasta));
  vm.runInContext(`window = globalThis;
    ${trozo('const REINTENTOS_DE_LA_CUENTA', 'async function syncGuestFavorites')}
    ${trozo('function renderAuthBar', 'function conectarMenuDeCuenta')}`, contexto);
  await vm.runInContext('initAuth()', contexto);
  return {
    barra: () => barra.innerHTML,
    guardados: () => [...favSet],
    avisos,
    esperas,
    async pasaElTiempo() { esperas.shift()?.f(); await new Promise((listo) => setImmediate(listo)); },
  };
}
const CUENTA_DE_ANA = { ok: true, user: { name: 'Ana Prueba' }, favorites: [{ kind: 'banco', id: '7' }] };

test('si no se puede cargar la cuenta al entrar, no se enseña a la persona como desconectada', async () => {
  let respuesta = () => Response.json({ ok: false }, { status: 503 });
  const pagina = await portada(() => respuesta());

  assert.doesNotMatch(pagina.barra(), /Ingresar/);
  assert.match(pagina.barra(), /Cerrar sesión/);
  assert.deepEqual(pagina.guardados(), ['banco:guardado-sin-cuenta']);
  assert.match(pagina.avisos.join(), /No pudimos cargar tu cuenta/);

  respuesta = () => Response.json(CUENTA_DE_ANA);
  await pagina.pasaElTiempo();
  assert.match(pagina.barra(), /Ana Prueba/);
  assert.deepEqual(pagina.guardados(), ['banco:7']);
  assert.equal(pagina.esperas.length, 0);
});

test('la cuenta que no carga se vuelve a pedir unas pocas veces, cada vez más espaciadas', async () => {
  const pagina = await portada(() => Response.json({ ok: false }, { status: 503 }));
  const esperas: number[] = [];
  while (pagina.esperas.length && esperas.length < 10) { esperas.push(pagina.esperas[0]!.ms); await pagina.pasaElTiempo(); }

  assert.ok(esperas.length >= 2 && esperas.length <= 5, `${esperas.length} intentos`);
  assert.deepEqual(esperas, [...esperas].sort((a, b) => a - b));
  assert.equal(pagina.avisos.length, 1, 'se dice una vez, no en cada intento');
});

/** La página de la cuenta con una sesión guardada, y qué secciones acaba enseñando. */
async function paginaDeCuenta(contestar: () => Response) {
  const secciones = new Map<string, { hidden: boolean; addEventListener(): void }>();
  const seccion = (id: string) => {
    if (!secciones.has(id)) secciones.set(id, { hidden: true, addEventListener() {} });
    return secciones.get(id)!;
  };
  const guion = await readFile(new URL('./public/cuenta.js', import.meta.url), 'utf8');
  vm.runInContext(guion, vm.createContext({
    localStorage: { getItem: () => 'vigente' },
    document: { getElementById: seccion },
    RadarSesion: { fetch: async () => contestar() },
  }));
  await new Promise((listo) => setImmediate(listo));
  return ['signed-out', 'load-failed', 'account-content'].filter((id) => !seccion(id).hidden);
}

test('la página de la cuenta solo pide iniciar sesión cuando la sesión no vale', async () => {
  assert.deepEqual(await paginaDeCuenta(() => Response.json({ ok: false }, { status: 401 })), ['signed-out']);
  assert.deepEqual(await paginaDeCuenta(() => Response.json({ ok: false }, { status: 503 })), ['load-failed']);
  assert.deepEqual(await paginaDeCuenta(() => { throw new TypeError('sin conexión'); }), ['load-failed']);
});

test('al panel de administración se le da más tiempo: hace cuentas sobre toda la base', async () => {
  const { el, avanzar } = await abrirPagina({
    html: 'admin.html', guiones: ['nombres.js', 'admin.js'], token: 'una-sesion', responder: () => new Promise(() => {}),
  });
  const dice = () => el('admin-message').innerHTML;

  await avanzar(60_000);
  assert.doesNotMatch(dice(), /no contesta/);
  await avanzar(60_000);
  assert.match(dice(), /El servidor no contesta/);
});
