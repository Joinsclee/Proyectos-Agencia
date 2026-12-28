/**
 * De la alerta que crea una persona a los inmuebles que saldrían en su correo.
 *
 * Con datos de muestra y sin enviar nada: se guarda la alerta como lo hace
 * «Tu cuenta» y se pasa por la misma consulta que arma el correo.
 */
import assert from 'node:assert/strict';
import { before, test } from 'node:test';

let cuenta: typeof import('../account.js');
let correo: typeof import('../notifications.js');
let personas: typeof import('./personas.js');

before(async () => {
  // El cliente se elige al cargar `lib/supabase`, así que el entorno va antes.
  process.env.RADAR_DEMO_DATOS = '1';
  process.env.RADAR_DEMO_QUIEN = 'elegir';
  const { rellenarTablas } = await import('./cliente-falso.js');
  const { tablasDeMuestra } = await import('./muestra.js');
  rellenarTablas(tablasDeMuestra());
  personas = await import('./personas.js');
  cuenta = await import('../account.js');
  correo = await import('../notifications.js');
});

test('una alerta creada para «Medellín» encuentra los inmuebles de Medellín', async () => {
  const guardado = await cuenta.saveAlert(personas.ID_DE_PERSONA.nueva, { city: 'Medellín', budget: '', type: '' });
  assert.ok(guardado.ok);
  const [alerta] = guardado.account.alerts;
  assert.equal(alerta.city, 'medellin');

  const hallados = await correo.alertMatches(alerta, true);
  assert.ok(hallados.length > 0, 'la muestra tiene oportunidades en Medellín');
  assert.deepEqual([...new Set(hallados.map((i) => i.city))], ['medellin']);
});

test('una alerta que ya estaba guardada con tilde sigue sin encontrar nada hasta que se corrija', async () => {
  // Es a propósito: el arreglo de las viejas lo decide una persona, no una publicación.
  const guardado = await cuenta.saveAlert(personas.ID_DE_PERSONA['sin-cupo'], { city: 'medellin', budget: '', type: '' });
  assert.ok(guardado.ok);
  const vieja = { ...guardado.account.alerts[0], city: 'medellín' };
  assert.deepEqual(await correo.alertMatches(vieja, true), []);
});

test('quien llega al límite de alertas lee por qué, y conserva la que tenía', async () => {
  // Decía «Error interno del servidor»: el límite se lanzaba como un fallo.
  const id = personas.ID_DE_PERSONA.gratis;
  const otra = await cuenta.saveAlert(id, { city: 'cali', budget: '', type: '' });
  assert.deepEqual(otra, { ok: false, error: 'Tu plan permite una alerta. Elimina la que tienes para crear otra.' });
  assert.deepEqual((await cuenta.getAccount(id)).alerts.map((a) => a.city), ['medellin']);
});
