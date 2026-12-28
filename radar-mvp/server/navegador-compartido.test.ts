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
const PAGINAS = {
  'la aplicación': {
    guion: `${sesion}\n${app.slice(app.indexOf('async function renovarSesion'), app.indexOf('async function initAuth'))}`,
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

type Contestar = (url: string, opciones?: { headers?: Record<string, string> }) => Response | Promise<Response>;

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
      pestanas.push(pestana);
      const localStorage = almacen(pestana);
      const contexto = vm.createContext({
        localStorage, atob, fetch: async (url: string, opciones?: object) => contestar(url, opciones),
        addEventListener: (tipo: string, f: (e: object) => void) => { pestana.oyentes.push([tipo, f]); },
        location: { reload() { pestana.recargas += 1; } },
        auth: { token: localStorage.getItem('radar_token'), user: null },
        renderAuthBar() {}, showToast() {},
      });
      vm.runInContext('window = globalThis; authHeaders = () => (auth.token ? { Authorization: `Bearer ${auth.token}` } : {});', contexto);
      vm.runInContext(PAGINAS[donde].guion, contexto);
      return {
        pedir: vm.runInContext(`(url) => ${PAGINAS[donde].pedir}(url)`, contexto) as (url: string) => Promise<Response>,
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
  const nav = navegador(sesionDe('ana'));
  const cuenta = nav.abrir('las demás páginas');
  cuenta.suceso('pageshow', { persisted: true });
  assert.equal(cuenta.recargas(), 0);

  // El navegador guarda la página entera y la devuelve tal cual, sin haberle avisado de nada.
  const otra = navegador(sesionDe('ana'));
  const guardada = otra.abrir('las demás páginas');
  otra.abrir('las demás páginas').salir();
  const antes = guardada.recargas();
  guardada.suceso('pageshow', { persisted: true });
  assert.ok(guardada.recargas() > antes);
});
