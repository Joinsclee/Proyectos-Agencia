/**
 * La ciudad de una alerta se guardaba con la tilde que escribía la persona.
 *
 * Los inmuebles dicen «medellin» y la consulta del correo compara letra por letra:
 * una alerta para «Medellín» quedaba activa, se revisaba cada semana y nunca
 * encontraba nada. Aquí está lo que se corrige al guardar, lo que se deja igual al
 * leer, y el guion que arregla las que ya existen.
 */
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  abrirRespaldo, deshacerCiudades, revisarCiudades, type CuentaRevisable, type EntradaDeRespaldo,
} from '../scripts/corregir-ciudades-guardadas.js';
import { corregirCiudades } from './ciudades-guardadas.js';
import {
  AccountSyncSchema, RadarAlertInputSchema, RadarAlertSchema, RadarPreferencesSchema, readAlerts,
} from './commercial.js';

const pedida = (city: string) => ({ city, budget: '500', type: ['apartment'], frequency: 'weekly', active: true });
const guardada = (id: string, city: string) => ({
  ...pedida(city),
  id,
  createdAt: '2026-10-01T10:00:00.000Z',
  updatedAt: '2026-10-02T10:00:00.000Z',
  lastCheckedAt: '2026-12-23T10:00:00.000Z',
  lastDeliveryStatus: 'no_matches',
  lastMatchCount: 0,
});
const preferencias = (city: string) => ({ city, budget: '500', type: ['apartment'], complete: true });

test('la ciudad se guarda escrita como en los inmuebles', () => {
  const casos: Array<[string, string]> = [
    ['Medellín', 'medellin'], ['  Santa   Marta ', 'santa marta'], ['Cañasgordas', 'canasgordas'],
    ['bogota', 'bogota'],
    // El valor que ofrece hoy la lista para Pitalito: paréntesis y un espacio que no se ve.
    ['pitalito (huila)\u200b', 'pitalito'],
  ];
  for (const [elegida, enLaBase] of casos) {
    assert.equal(RadarAlertInputSchema.parse(pedida(elegida)).city, enLaBase, `alerta «${elegida}»`);
    assert.equal(RadarPreferencesSchema.parse(preferencias(elegida)).city, enLaBase, `preferencias «${elegida}»`);
  }
  const { active: _, ...deLaPagina } = pedida('Itagüí');
  assert.equal(AccountSyncSchema.parse({ alert: deLaPagina }).alert?.city, 'itagui');
});

test('una ciudad mal escrita se guarda con el nombre que llevan los inmuebles', () => {
  // La consulta del correo compara letra por letra: la alerta y los avisos pasan por la misma regla.
  assert.equal(RadarAlertInputSchema.parse(pedida('currumani')).city, 'curumani');
  // «villa nueva» no está entre las corregidas, y así siguen los inmuebles.
  assert.equal(RadarAlertInputSchema.parse(pedida('villa nueva')).city, 'villa nueva');
});

test('lo que no es una ciudad se sigue rechazando', () => {
  for (const texto of ['', 'a', '(huila)', '\u200b\u200b', '<script>', 'bogota; drop table', 'x'.repeat(81)]) {
    assert.equal(RadarAlertInputSchema.safeParse(pedida(texto)).success, false, `«${texto.slice(0, 20)}»`);
  }
});

test('leer una alerta vieja no la corrige: publicar el arreglo no puede disparar correos', () => {
  const vieja = guardada('a1', 'medellín');
  assert.equal(RadarAlertSchema.parse(vieja).city, 'medellín');
  assert.equal(readAlerts({ radar_alerts: [vieja] })[0].city, 'medellín');
});

test('corregir una cuenta cambia la ciudad de sus alertas y preferencias, y nada más', () => {
  const antes = {
    name: 'Cuenta inventada',
    favorites: [{ kind: 'portal', id: '1' }],
    radar_preferences: preferencias('bogotá'),
    radar_alerts: [guardada('a1', 'medellín'), guardada('a2', 'cali'), null, { id: 'rota' }],
  };
  const copia = structuredClone(antes);

  const { metadatos, cambios } = corregirCiudades(antes);

  assert.deepEqual(metadatos, {
    name: 'Cuenta inventada',
    favorites: [{ kind: 'portal', id: '1' }],
    radar_preferences: preferencias('bogota'),
    // `updatedAt` se queda como estaba: si cambiara, la alerta vencería en el acto.
    radar_alerts: [guardada('a1', 'medellin'), guardada('a2', 'cali'), null, { id: 'rota' }],
  });
  assert.deepEqual(cambios, [
    { campo: 'alerta', id: 'a1', antes: 'medellín', despues: 'medellin' },
    { campo: 'preferencias', antes: 'bogotá', despues: 'bogota' },
  ]);
  assert.deepEqual(antes, copia, 'lo que entra no se toca');
  assert.deepEqual(corregirCiudades(metadatos), { metadatos, cambios: [] }, 'la segunda vez no hay nada que hacer');
});

test('una cuenta sin alertas ni preferencias sale igual', () => {
  for (const cuenta of [{}, { name: 'Sin nada' }, { radar_alerts: null, radar_preferences: null }]) {
    assert.deepEqual(corregirCiudades(cuenta), { metadatos: cuenta, cambios: [] });
  }
});

/** Las cuentas de Supabase, de mentira: guarda lo que se le escribe y en qué orden. */
function cuentasDeMentira(cuentas: CuentaRevisable[], alLeer: (cuenta: CuentaRevisable) => CuentaRevisable = (c) => c) {
  const pasos: string[] = [];
  const escrito: Array<Record<string, unknown>> = [];
  let actuales = cuentas;
  return {
    pasos,
    escrito,
    cuenta: (id: string) => actuales.find((c) => c.id === id),
    admin: {
      listUsers: async ({ page, perPage }: { page: number; perPage: number }) => ({
        data: { users: actuales.slice((page - 1) * perPage, page * perPage) }, error: null,
      }),
      getUserById: async (id: string) => {
        const cuenta = actuales.find((c) => c.id === id);
        return { data: { user: cuenta ? alLeer(cuenta) : null }, error: null };
      },
      updateUserById: async (id: string, cambio: { user_metadata: Record<string, unknown> }) => {
        pasos.push(`escribe ${id}`);
        escrito.push(cambio);
        // Supabase mezcla las claves que llegan con las que ya hay.
        actuales = actuales.map((c) => (c.id === id
          ? { ...c, user_metadata: { ...c.user_metadata, ...cambio.user_metadata } } : c));
        return { error: null };
      },
    },
  };
}

const conTilde = (id: string, email = `${id}@radar.example`): CuentaRevisable => ({
  id,
  email,
  user_metadata: {
    name: 'Nombre inventado',
    radar_preferences: preferencias('medellín'),
    radar_alerts: [guardada('a1', 'medellín'), { ...guardada('a2', 'bogotá'), active: false }],
  },
});
const alDia = (id: string): CuentaRevisable => ({
  id, email: `${id}@radar.example`, user_metadata: { radar_alerts: [guardada('a1', 'cali')] },
});

test('sin permiso para escribir, el guion solo cuenta', async () => {
  const { admin, pasos } = cuentasDeMentira([conTilde('u1'), alDia('u2'), conTilde('u3', 'e2e_1@test.com')]);

  const resultado = await revisarCiudades(admin, { escribir: false, respaldar: () => { pasos.push('respalda'); } });

  assert.deepEqual(pasos, []);
  assert.deepEqual(resultado, {
    revisadas: 2,
    dePrueba: 1,
    porCorregir: 1,
    alertas: 2,
    alertasActivas: 1,
    preferencias: 1,
    ciudades: [
      { antes: 'medellín', despues: 'medellin', veces: 2 },
      { antes: 'bogotá', despues: 'bogota', veces: 1 },
    ],
    escritas: 0,
    errores: [],
  });
});

test('al escribir, guarda antes el respaldo y manda solo lo que cambió', async () => {
  const { admin, pasos, escrito, cuenta } = cuentasDeMentira([alDia('u1'), conTilde('u2')]);
  const respaldo: EntradaDeRespaldo[] = [];

  const resultado = await revisarCiudades(admin, {
    escribir: true,
    respaldar: (entrada) => { pasos.push(`respalda ${entrada.id}`); respaldo.push(entrada); },
  });

  assert.deepEqual(pasos, ['respalda u2', 'escribe u2']);
  assert.equal(resultado.escritas, 1);
  assert.deepEqual(Object.keys(escrito[0]), ['user_metadata']);
  assert.deepEqual(Object.keys(escrito[0].user_metadata as object).sort(), ['radar_alerts', 'radar_preferences']);
  assert.equal(cuenta('u2')?.user_metadata?.name, 'Nombre inventado');
  assert.deepEqual(readAlerts(cuenta('u2')?.user_metadata).map((a) => a.city), ['medellin', 'bogota']);
  // El respaldo vive en un archivo: lleva el identificador, nunca el correo ni el nombre.
  assert.deepEqual(respaldo, [{
    id: 'u2',
    cambios: [
      { campo: 'alerta', id: 'a1', antes: 'medellín', despues: 'medellin' },
      { campo: 'alerta', id: 'a2', antes: 'bogotá', despues: 'bogota' },
      { campo: 'preferencias', antes: 'medellín', despues: 'medellin' },
    ],
  }]);
});

test('si el respaldo no se puede guardar, no se escribe ninguna cuenta', async () => {
  const { admin, pasos } = cuentasDeMentira([conTilde('u1')]);
  await assert.rejects(
    revisarCiudades(admin, { escribir: true, respaldar: () => { throw new Error('disco lleno'); } }),
    /disco lleno/,
  );
  assert.deepEqual(pasos, []);
});

test('si la persona cambió su alerta mientras tanto, manda lo último que guardó', async () => {
  const { admin, pasos } = cuentasDeMentira([conTilde('u1')], (cuenta) => ({ ...alDia(cuenta.id) }));
  const resultado = await revisarCiudades(admin, { escribir: true, respaldar: () => {} });
  assert.deepEqual(pasos, []);
  assert.equal(resultado.escritas, 0);
});

test('revisa todas las páginas, y no dice «cero» si no pudo leer las cuentas', async () => {
  const muchas = Array.from({ length: 1000 }, (_, i) => alDia(`u${i}`));
  const { admin } = cuentasDeMentira([...muchas, conTilde('la-ultima')]);
  const resultado = await revisarCiudades(admin, { escribir: false, respaldar: () => {} });
  assert.equal(resultado.revisadas, 1001);
  assert.equal(resultado.porCorregir, 1);

  await assert.rejects(revisarCiudades({
    ...admin, listUsers: async () => ({ data: { users: [] }, error: { message: 'sin permiso' } }),
  }, { escribir: false, respaldar: () => {} }), /sin permiso/);
});

test('deshacer devuelve la ciudad anterior y respeta lo que la persona cambió después', async () => {
  const { admin, cuenta } = cuentasDeMentira([{
    id: 'u1',
    email: 'u1@radar.example',
    user_metadata: {
      radar_preferences: preferencias('medellin'),
      // La primera sigue como la dejó el guion; la segunda la cambió la persona.
      radar_alerts: [guardada('a1', 'medellin'), guardada('a2', 'cali')],
    },
  }]);

  const resultado = await deshacerCiudades(admin, [{
    id: 'u1',
    cambios: [
      { campo: 'alerta', id: 'a1', antes: 'medellín', despues: 'medellin' },
      { campo: 'alerta', id: 'a2', antes: 'bogotá', despues: 'bogota' },
      { campo: 'preferencias', antes: 'medellín', despues: 'medellin' },
    ],
  }]);

  assert.deepEqual(resultado, { devueltas: 1, errores: [] });
  assert.deepEqual(readAlerts(cuenta('u1')?.user_metadata).map((a) => a.city), ['medellín', 'cali']);
  assert.deepEqual(cuenta('u1')?.user_metadata?.radar_preferences, preferencias('medellín'));
});

test('el respaldo cae en la carpeta que git ignora, se ejecute desde donde se ejecute', (t) => {
  // Lleva identificadores de cuentas y el repositorio es público: desde la raíz, una ruta
  // relativa lo dejaba en una carpeta que git sí subiría.
  const desde = process.cwd();
  t.after(() => process.chdir(desde));
  process.chdir(tmpdir());
  const { archivo } = abrirRespaldo();
  const proyecto = fileURLToPath(new URL('..', import.meta.url));
  assert.equal(dirname(archivo), join(proyecto, 'artifacts', 'ciudades-guardadas'));
});
