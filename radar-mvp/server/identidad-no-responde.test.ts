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
const RENOVACIONES = {
  'la aplicación': { guion: `${sesion}\n${app.slice(app.indexOf('async function renovarSesion'), app.indexOf('async function initAuth'))}`, pedir: 'fetchConSesion' },
  'las demás páginas': { guion: sesion, pedir: 'RadarSesion.fetch' },
};

/** Pide la cuenta con el token ya caducado. El Radar contesta eso a la renovación. */
function navegador({ guion, pedir }: { guion: string; pedir: string }, alRenovar: number) {
  const guardado = new Map([['radar_token', 'caducado'], ['radar_refresh', 'refresco']]);
  const contexto = vm.createContext({
    atob,
    addEventListener() {},
    auth: { token: 'caducado' },
    authHeaders: () => ({}),
    renderAuthBar() {},
    showToast() {},
    localStorage: {
      getItem: (k: string) => guardado.get(k) ?? null,
      setItem: (k: string, v: string) => { guardado.set(k, v); },
      removeItem: (k: string) => { guardado.delete(k); },
    },
    fetch: async (url: string) => Response.json({ ok: false }, { status: url === '/api/auth/refresh' ? alRenovar : 401 }),
  });
  vm.runInContext(`window = globalThis;\n${guion}`, contexto);
  const pedirCuenta = vm.runInContext(pedir, contexto) as (url: string) => Promise<Response>;
  return { pedirCuenta: () => pedirCuenta('/api/account'), guardado: () => Object.fromEntries(guardado) };
}

for (const [donde, renovacion] of Object.entries(RENOVACIONES)) {
  test(`en ${donde}, si no se pudo renovar por un tropiezo la sesión se conserva`, async () => {
    for (const estado of [429, 500, 503]) {
      const { pedirCuenta, guardado } = navegador(renovacion, estado);

      // Como un corte de red: quien pide ya sabe enseñar «no se pudo cargar».
      await assert.rejects(pedirCuenta());

      assert.deepEqual(guardado(), { radar_token: 'caducado', radar_refresh: 'refresco' }, `con un ${estado}`);
    }
  });

  test(`en ${donde}, una sesión que ya no se puede renovar se cierra`, async () => {
    const { pedirCuenta, guardado } = navegador(renovacion, 401);

    assert.equal((await pedirCuenta()).status, 401);

    assert.deepEqual(guardado(), {});
  });
}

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
    ...Object.fromEntries(['paintFavs', 'renderRadarSetup', 'syncGuestFavorites', 'syncAccountContext', 'consumoDelPlan', 'conectarMenuDeCuenta',
      'aplicarVisibilidadDeCuenta', 'updateFavCount', 'sesionCaducada'].map((f) => [f, () => {}])),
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
