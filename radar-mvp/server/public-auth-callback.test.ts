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
async function ponerContrasena(respuesta: unknown) {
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
      hash: '#access_token=la-del-enlace&refresh_token=refresco-del-enlace&type=recovery',
      search: '',
      replace(a: string) { destino = a; },
    },
    history: { replaceState() {} },
    localStorage: { setItem(k: string, v: string) { guardado.set(k, v); } },
    sessionStorage: { getItem: () => null, removeItem() {} },
    fetch: async () => ({ json: async () => respuesta }),
    URLSearchParams,
    console,
  });
  elemento('nueva').value = 'nueva-de-ana-2';
  await elemento('form-nueva').manejadores.submit({ preventDefault() {} });

  return { guardado: Object.fromEntries(guardado), destino, aviso: elemento('aviso-nueva').textContent };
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
