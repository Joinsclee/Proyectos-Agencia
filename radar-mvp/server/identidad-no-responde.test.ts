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
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import vm from 'node:vm';
import {
  DONDE, navegador, sesionDe, turno, type Contestar, type Donde,
} from './demo/navegador-de-prueba.js';
import { abrirPagina, leerPublico } from './demo/pagina-de-prueba.js';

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

/** Lo que hace el Radar con el token que caducó: 401. Con cualquier otro contesta bien. */
const segunElToken: Contestar = (_, opciones) => (
  Response.json({}, { status: opciones?.headers?.Authorization === `Bearer ${sesionDe('ana').radar_token}` ? 401 : 200 })
);
/** Una página de Ana con el token ya caducado. El Radar contesta eso a la renovación. */
function conElTokenCaducado(donde: Donde, alRenovar: () => Response | Promise<Response>, contestar = segunElToken) {
  const nav = navegador(sesionDe('ana'));
  const pagina = nav.abrir(donde, (url, opciones) => (url === '/api/auth/refresh' ? alRenovar() : contestar(url, opciones)));
  return {
    pedirCuenta: (opciones?: { method?: string; plazo?: number }) => pagina.pedir('/api/account', opciones),
    pasan: pagina.pasan,
    sesion() {
      const { radar_token, radar_refresh } = nav.guardado();
      return radar_token || radar_refresh ? { radar_token, radar_refresh } : null;
    },
  };
}
const queContesta = (status: number) => () => Response.json({ ok: false }, { status });
const renovada = () => Response.json({ token: sesionDe('ana', 2).radar_token, refreshToken: sesionDe('ana', 2).radar_refresh });
/** Lo que ya puede contestar sin esperar a nada más. */
const alMomento = <T>(respuesta: Promise<T>): Promise<T> => (
  Promise.race([respuesta, turno().then(turno).then(() => assert.fail('sigue esperando'))])
);

for (const donde of DONDE) {
  test(`en ${donde}, si no se pudo renovar por un tropiezo la sesión se conserva`, async () => {
    for (const estado of [429, 500, 503]) {
      const { pedirCuenta, sesion } = conElTokenCaducado(donde, queContesta(estado));

      // Como un corte de red: quien pide ya sabe enseñar «no se pudo cargar».
      await assert.rejects(pedirCuenta());

      assert.deepEqual(sesion(), sesionDe('ana'), `con un ${estado}`);
    }
  });

  test(`en ${donde}, una sesión que ya no se puede renovar se cierra`, async () => {
    const { pedirCuenta, sesion } = conElTokenCaducado(donde, queContesta(401));

    assert.equal((await pedirCuenta()).status, 401);

    assert.equal(sesion(), null);
  });

  test(`en ${donde}, a una renovación que no contesta se la deja de esperar, y lo que llegue tarde aún vale`, async () => {
    const contestar: Array<(r: Response) => void> = [];
    const { pedirCuenta, sesion, pasan } = conElTokenCaducado(donde, () => new Promise((llega) => { contestar.push(llega); }));
    for (const intento of [1, 2]) {
      const cuenta = pedirCuenta();
      await turno();
      assert.equal(contestar.length, intento, 'reintentar no puede quedarse con la que no contestó');
      pasan(25_000);
      // La búsqueda se quedaba en «Buscando…». Así falla como sin conexión, y se ofrece reintentar.
      await assert.rejects(Promise.race([cuenta, turno()]));
      assert.deepEqual(sesion(), sesionDe('ana'));
    }

    // El refresco es de un solo uso: si el servidor ya lo canjeó, perder la respuesta cierra la sesión.
    contestar[0]!(renovada());
    await turno();
    contestar[1]!(queContesta(401)());
    await turno();
    assert.deepEqual(sesion(), sesionDe('ana', 2));
    assert.equal((await alMomento(pedirCuenta())).status, 200);
  });

  test(`en ${donde}, si las renovaciones siempre llegan tarde, reintentar sale en cuanto llega una`, async () => {
    // Contestan a los 30 s, y la página deja de esperar a los 25.
    const contestar: Array<(r: Response) => void> = [];
    const { pedirCuenta, pasan } = conElTokenCaducado(donde, () => new Promise((llega) => { contestar.push(llega); }));
    const primera = pedirCuenta();
    await turno();
    pasan(25_000);
    await assert.rejects(alMomento(primera), /no contesta/);

    const reintento = pedirCuenta();
    await turno();
    contestar[0]!(renovada());

    assert.equal((await alMomento(reintento)).status, 200);
  });

  test(`en ${donde}, a lo que no contesta se lo deja de esperar: a una lectura enseguida, a un envío más tarde`, async () => {
    const { pedirCuenta, pasan } = conElTokenCaducado(donde, queContesta(401), () => new Promise(() => {}));
    const lectura = pedirCuenta();
    // Dejar de esperarlo no deshace lo que el servidor ya hizo, y el asistente tarda hasta 90 s.
    const envio = pedirCuenta({ method: 'POST' });
    const informe = pedirCuenta({ plazo: 90_000 });

    pasan(25_000);
    await assert.rejects(alMomento(lectura), /El servidor no contesta/);
    await assert.rejects(alMomento(informe), /sigue esperando/);

    pasan(90_000);
    await assert.rejects(alMomento(informe), /El servidor no contesta/);
    await assert.rejects(alMomento(envio), /sigue esperando/);

    // Sin esto, el botón que lo mandó se quedaba apagado para siempre.
    pasan(120_000);
    await assert.rejects(alMomento(envio), /El servidor no contesta/);
  });
}

const app = await leerPublico('app.js');
const trozo = (desde: string, hasta: string) => app.slice(app.indexOf(desde), app.indexOf(hasta));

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

test('si la tabla de parecidos no llega se dice, en vez de quedarse en «Buscando los parecidos…»', async () => {
  const red = redMuerta();
  const caja = { hidden: true, innerHTML: '', dataset: {} as Record<string, string> };
  const boton = { dataset: { comparables: '7' }, setAttribute() {} };
  const contexto: Record<string, any> = {
    ...red,
    $: () => caja,
    PLAZO_DE_COMPARAR_MS: 25_000,
    pedirJSON: (url: string) => red.fetch(url, { signal: red.AbortSignal.timeout() }),
  };
  vm.runInNewContext(trozo('async function verComparables(', '/** Abre a Mateo con el inmueble'), contexto);
  void contexto.verComparables(boton);
  assert.match(caja.innerHTML, /Buscando los parecidos/);

  await red.pasaElPlazo();
  assert.match(caja.innerHTML, /No se pudo cargar/);
  assert.equal(caja.dataset.cargado, undefined, 'al volver a abrirla se pide otra vez');
});

test('si no se puede cargar la cuenta al entrar, no se enseña a la persona como desconectada', async () => {
  let contestar: () => Response = queContesta(503);
  const pagina = navegador(sesionDe('ana')).abrir('la aplicación', () => contestar());
  await pagina.cargar();

  assert.doesNotMatch(pagina.barra(), /Ingresar/);
  assert.match(pagina.barra(), /Tu cuenta/);

  contestar = () => Response.json({ ok: true, user: { name: 'Ana Prueba' }, favorites: [], account: {} });
  pagina.pasan(5_000);
  await turno();
  assert.equal(pagina.deQuien(), 'Ana Prueba');
});

test('la cuenta que no carga se vuelve a pedir unas pocas veces, cada vez más espaciadas', async () => {
  let pedidas = 0;
  const pagina = navegador(sesionDe('ana')).abrir('la aplicación', () => { pedidas += 1; return queContesta(503)(); });
  await pagina.cargar();
  for (const [ms, van] of [[4_999, 1], [5_000, 2], [19_999, 2], [20_000, 3], [59_999, 3], [60_000, 4], [Infinity, 4]] as const) {
    pagina.pasan(ms);
    await turno();
    assert.equal(pedidas, van, `esperando ${ms} ms`);
  }
  assert.deepEqual(pagina.avisos, ['No pudimos cargar tu cuenta. Lo intentamos de nuevo en unos segundos.'], 'se dice una vez');
});

/** La página de la cuenta con una sesión guardada, y qué secciones acaba enseñando. */
async function paginaDeCuenta(contestar: () => Response) {
  const secciones = new Map<string, { hidden: boolean; addEventListener(): void }>();
  const seccion = (id: string) => {
    if (!secciones.has(id)) secciones.set(id, { hidden: true, addEventListener() {} });
    return secciones.get(id)!;
  };
  const guion = await leerPublico('cuenta.js');
  vm.runInContext(guion, vm.createContext({
    localStorage: { getItem: () => 'vigente' },
    document: { getElementById: seccion },
    RadarSesion: { fetch: async () => contestar() },
    RadarMarco: { pintarCuenta() {} },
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
