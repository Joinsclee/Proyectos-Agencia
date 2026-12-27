/**
 * Un tropiezo del servicio de identidad no echa a nadie de su cuenta.
 *
 * Con un 429, un 5xx o un corte de red, el Radar contestaba 401 como si la sesión no
 * valiera. El navegador intentaba renovarla, fallaba por lo mismo y borraba las
 * credenciales: a quien la tenía bien le tocaba volver a entrar.
 *
 * El servidor se prueba por dentro (`VERCEL=1` lo importa sin abrir puerto) y las dos
 * copias de la renovación, la de la aplicación y la de las demás páginas, se ejecutan
 * con un navegador de mentira.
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
const app = await leer('app.js');
const RENOVACIONES = {
  'la aplicación': { guion: app.slice(app.indexOf('let renovando = null;'), app.indexOf('async function initAuth')), pedir: 'fetchConSesion' },
  'las demás páginas': { guion: await leer('sesion.js'), pedir: 'window.RadarSesion.fetch' },
};

/** Pide la cuenta con el token ya caducado. El Radar contesta eso a la renovación. */
function navegador({ guion, pedir }: { guion: string; pedir: string }, alRenovar: number) {
  const guardado = new Map([['radar_token', 'caducado'], ['radar_refresh', 'refresco']]);
  const contexto = vm.createContext({
    window: {},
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
  vm.runInContext(guion, contexto);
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
