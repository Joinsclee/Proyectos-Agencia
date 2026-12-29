/**
 * La pantalla de la contraseña nueva deja a la persona dentro de verdad.
 *
 * Cambiar la contraseña cierra todas las sesiones, también la del enlace del correo.
 * La pantalla guardaba esa misma: decía «Listo. Entrando…» y quien acababa de
 * recuperar su cuenta aparecía sin sesión.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const guion = await readFile(new URL('./public/auth-callback.js', import.meta.url), 'utf8');

/** Abre la pantalla con el enlace del correo, escribe la contraseña y la guarda. */
async function ponerContrasena(respuesta: unknown, token = 'la-del-enlace') {
  const elementos = new Map<string, any>();
  const elemento = (id: string) => {
    if (!elementos.has(id)) {
      const manejadores: Record<string, (e: unknown) => unknown> = {};
      elementos.set(id, {
        style: {}, value: '', textContent: '', className: '', manejadores, focus() {},
        addEventListener(nombre: string, f: (e: unknown) => unknown) { manejadores[nombre] = f; },
      });
    }
    return elementos.get(id);
  };
  const guardado = new Map<string, string>();
  let destino = '';

  vm.runInNewContext(guion, {
    document: { getElementById: elemento },
    location: {
      hash: `#access_token=${token}&refresh_token=refresco-del-enlace&type=recovery`,
      search: '',
      replace(a: string) { destino = a; },
    },
    history: { replaceState() {} },
    localStorage: { setItem(k: string, v: string) { guardado.set(k, v); } },
    sessionStorage: { getItem: () => null, removeItem() {} },
    fetch: async () => ({ json: async () => respuesta }),
    URLSearchParams,
    atob,
    console,
  });
  elemento('nueva').value = 'nueva-de-ana-2';
  await elemento('form-nueva').manejadores.submit({ preventDefault() {} });

  return { guardado: Object.fromEntries(guardado), destino, aviso: elemento('aviso-nueva').textContent, dice: elemento('msg').textContent };
}

test('guarda la sesión nueva que devuelve el servidor, no la del enlace', async () => {
  const r = await ponerContrasena({ ok: true, token: 'la-nueva', refreshToken: 'refresco-nuevo' });

  assert.deepEqual(r.guardado, { radar_token: 'la-nueva', radar_refresh: 'refresco-nuevo' });
  assert.equal(r.destino, '/');
});

test('si no llega una sesión nueva, lleva a entrar en vez de guardar una que ya no vale', async () => {
  const r = await ponerContrasena({ ok: true });

  assert.deepEqual(r.guardado, {});
  assert.equal(r.destino, '/login');
  assert.match(r.aviso, /contraseña/i);
});

test('antes de pedir la contraseña dice de qué cuenta es', async () => {
  const datos = Buffer.from(JSON.stringify({ email: 'ana@ejemplo.test' })).toString('base64url');

  assert.match((await ponerContrasena({ ok: true }, `x.${datos}.x`)).dice, /cuenta ana@ejemplo\.test/);
  assert.equal((await ponerContrasena({ ok: true })).dice, 'Con esta contraseña entrarás a partir de ahora.');
});

interface Vuelta { cuenta?: () => Promise<unknown>; destino?: string; guarda?: unknown; search?: string; sesion?: string }

/** Abre la vuelta con esa dirección, y con la marca que deja `login.js` al salir hacia el proveedor si la hubo. */
async function volver(hash: string, marca: string | null, { cuenta = async () => ({ account: {} }), destino: iba, guarda = { ok: true }, search = '', sesion }: Vuelta = {}) {
  const elementos = new Map<string, any>();
  const guardado = new Map<string, string>(sesion ? [['radar_token', sesion]] : []);
  const pestana = new Map<string, string>([...(marca ? [['radar_oauth', marca]] : []), ...(iba ? [['radar_oauth_destino', iba]] : [])] as Array<[string, string]>);
  const mandado: unknown[] = [];
  const elemento = (id: string) => {
    if (!elementos.has(id)) {
      const manejadores: Record<string, (e: unknown) => unknown> = {};
      elementos.set(id, {
        hidden: id.startsWith('form'), checked: false, textContent: '', manejadores, focus() {},
        addEventListener(nombre: string, f: (e: unknown) => unknown) { manejadores[nombre] = f; },
      });
    }
    return elementos.get(id);
  };
  let destino = '';
  vm.runInNewContext(guion, {
    document: {
      getElementById: elemento,
    },
    location: { hash, search, replace(a: string) { destino = a; } },
    history: { replaceState() {} },
    localStorage: { getItem: (k: string) => guardado.get(k) ?? null, setItem(k: string, v: string) { guardado.set(k, v); } },
    sessionStorage: { getItem: (k: string) => pestana.get(k) ?? null, removeItem(k: string) { pestana.delete(k); } },
    fetch: async (ruta: string, { headers, body }: { headers: Record<string, string>; body?: string }) => {
      if (body) mandado.push([ruta, headers.Authorization, JSON.parse(body)]);
      return { json: () => (body ? Promise.resolve(guarda) : cuenta()) };
    },
    // Nadie espera de verdad: el plazo vence en cuanto terminan las promesas en curso.
    setTimeout: (f: (valor: unknown) => void, _ms: number, valor: unknown) => { setImmediate(() => setImmediate(f, valor)); },
    URLSearchParams,
    console: { error() {} },
  });
  const asentar = async () => { for (let i = 0; i < 6; i += 1) await new Promise((listo) => setImmediate(listo)); };
  await asentar();
  return {
    mandado, elemento, asentar,
    get guardado() { return Object.fromEntries(guardado); },
    get destino() { return destino; },
    pestana: Object.fromEntries(pestana),
    titulo: elementos.get('title')?.textContent ?? '', texto: elementos.get('msg')?.textContent ?? '',
  };
}

test('quien salió hacia Google desde aquí entra con lo que trae la vuelta', async () => {
  const r = await volver('#access_token=la-de-ana&refresh_token=refresco-de-ana', 'google');

  assert.deepEqual(r.guardado, { radar_token: 'la-de-ana', radar_refresh: 'refresco-de-ana' });
  assert.equal(r.destino, '/');
  assert.deepEqual(r.pestana, {}, 'la marca vale para una vuelta');
});

/**
 * Un enlace con la sesión de otro dejaba a la persona dentro de una cuenta ajena sin
 * notarlo: lo que guardara o pagara después quedaba en manos de quien mandó el enlace.
 */
test('una sesión que llega en un enlace, sin haber salido de aquí, no entra', async () => {
  const r = await volver('#access_token=la-del-atacante&refresh_token=refresco-del-atacante', null);

  assert.deepEqual(r.guardado, {});
  assert.equal(r.destino, '');
  assert.match(r.texto, /vuelve a intentarlo/i);
});

test('si el ingreso falla, la marca se gasta y el aviso sigue nombrando al proveedor', async () => {
  const r = await volver('#error=access_denied', 'azure');

  assert.deepEqual(r.pestana, {}, 'si no, un enlace ajeno abierto luego en esa pestaña entraría');
  assert.match(r.texto, /Microsoft/);
});

const VUELTA = '#access_token=la-de-ana&refresh_token=refresco-de-ana';
const nueva = async () => ({ account: { needsConsent: true } });

test('una cuenta que acaba de nacer pasa por las casillas antes de entrar', async () => {
  for (const correos of [false, true]) {
    const r = await volver(VUELTA, 'google', { cuenta: nueva, destino: '/planes' });
    assert.deepEqual([r.guardado, r.destino, r.elemento('form-casillas').hidden], [{}, '', false], 'todavía no ha entrado');

    await r.elemento('form-casillas').manejadores.submit({ preventDefault() {} });
    assert.deepEqual([r.mandado, r.destino], [[], ''], 'sin los términos no se guarda nada');

    r.elemento('acepta-terminos').checked = true;
    r.elemento('acepta-correos').checked = correos;
    await r.elemento('form-casillas').manejadores.submit({ preventDefault() {} });
    assert.deepEqual(r.mandado, [['/api/account/consents', 'Bearer la-de-ana', { terms: true, emails: correos }]]);
    assert.deepEqual(r.guardado, { radar_token: 'la-de-ana', radar_refresh: 'refresco-de-ana' });
    assert.equal(r.destino, '/planes');
  }
});

test('si no se pudo guardar lo que aceptó, se dice y no entra', async () => {
  const r = await volver(VUELTA, 'google', { cuenta: nueva, guarda: { ok: false } });
  r.elemento('acepta-terminos').checked = true;
  await r.elemento('form-casillas').manejadores.submit({ preventDefault() {} });
  assert.match(r.elemento('aviso-casillas').textContent, /No pudimos guardar/);
  assert.equal(r.elemento('guardar-casillas').disabled, false, 'se puede volver a intentar');
  assert.deepEqual([r.guardado, r.destino], [{}, '']);
});

test('quien ya tenía cuenta entra sin que se le pregunte nada, también si no se puede leer', async () => {
  for (const cuenta of [
    async () => ({ account: { needsConsent: false } }), async () => { throw new Error('502'); }, () => new Promise(() => {}),
  ]) {
    const r = await volver(VUELTA, 'google', { cuenta });
    assert.equal(r.destino, '/');
    assert.equal(r.guardado.radar_token, 'la-de-ana');
  }
});

test('a quien entró sin pasar por las casillas se le piden después, y vuelve a donde estaba', async () => {
  const r = await volver('', null, { cuenta: nueva, search: '?aceptar=1', sesion: 'la-de-ana', destino: '/cuenta' });
  assert.deepEqual([r.elemento('form-casillas').hidden, r.destino], [false, '']);
  r.elemento('acepta-terminos').checked = true;
  await r.elemento('form-casillas').manejadores.submit({ preventDefault() {} });
  assert.deepEqual([r.mandado.length, r.destino, r.guardado], [1, '/cuenta', { radar_token: 'la-de-ana' }]);

  const sinSesion = await volver('', null, { cuenta: nueva, search: '?aceptar=1' });
  assert.equal(sinSesion.elemento('form-casillas').hidden, true);
});

test('la vuelta nunca lleva fuera de Radar', async () => {
  for (const destino of ['https://otra.example', '//otra.example', '/\\otra.example', 'javascript:alert(1)']) {
    assert.equal((await volver(VUELTA, 'google', { destino })).destino, '/', destino);
  }
});
