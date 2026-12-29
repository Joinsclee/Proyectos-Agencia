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

/** Abre la vuelta con esa dirección, y con la marca que deja `login.js` al salir hacia el proveedor si la hubo. */
function volver(hash: string, marca: string | null, search = '') {
  const elementos = new Map<string, any>();
  const guardado = new Map<string, string>();
  const pestana = new Map<string, string>(marca ? [['radar_oauth', marca]] : []);
  let destino = '';
  vm.runInNewContext(guion, {
    document: {
      getElementById(id: string) {
        if (!elementos.has(id)) elementos.set(id, { style: {}, textContent: '', focus() {}, addEventListener() {} });
        return elementos.get(id);
      },
    },
    location: { hash, search, replace(a: string) { destino = a; } },
    history: { replaceState() {} },
    localStorage: { setItem(k: string, v: string) { guardado.set(k, v); } },
    sessionStorage: { getItem: (k: string) => pestana.get(k) ?? null, removeItem(k: string) { pestana.delete(k); } },
    fetch: async () => ({ json: async () => ({}) }),
    URLSearchParams,
    console: { error() {} },
  });
  return {
    guardado: Object.fromEntries(guardado), pestana: Object.fromEntries(pestana), destino,
    titulo: elementos.get('title')?.textContent ?? '', texto: elementos.get('msg')?.textContent ?? '',
  };
}

test('quien salió hacia Google desde aquí entra con lo que trae la vuelta', () => {
  const r = volver('#access_token=la-de-ana&refresh_token=refresco-de-ana', 'google');

  assert.deepEqual(r.guardado, { radar_token: 'la-de-ana', radar_refresh: 'refresco-de-ana' });
  assert.equal(r.destino, '/');
  assert.deepEqual(r.pestana, {}, 'la marca vale para una vuelta');
});

/**
 * Un enlace con la sesión de otro dejaba a la persona dentro de una cuenta ajena sin
 * notarlo: lo que guardara o pagara después quedaba en manos de quien mandó el enlace.
 */
test('una sesión que llega en un enlace, sin haber salido de aquí, no entra', () => {
  const r = volver('#access_token=la-del-atacante&refresh_token=refresco-del-atacante', null);

  assert.deepEqual(r.guardado, {});
  assert.equal(r.destino, '');
  assert.match(r.texto, /vuelve a intentarlo/i);
});

test('si el ingreso falla, la marca se gasta y el aviso sigue nombrando al proveedor', () => {
  const r = volver('#error=access_denied', 'azure');

  assert.deepEqual(r.pestana, {}, 'si no, un enlace ajeno abierto luego en esa pestaña entraría');
  assert.match(r.texto, /Microsoft/);
});
