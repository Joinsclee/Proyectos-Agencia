/** Los dos correos de la contraseña: qué dicen, a dónde llevan y qué pasa con lo que llega de fuera. */
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { textoDe } from './demo/pagina-de-prueba.js';

process.env.RESEND_API_KEY = 're_de_mentira';
process.env.ALERTS_FROM_EMAIL = 'radar@ejemplo.test';
const { supabase } = await import('../lib/supabase.js');
const { solicitarRecuperacion } = await import('./recuperar-password.js');

const ENLACE = 'https://base.radar.example/auth/v1/verify?token=abc&type=recovery';

/** Pide el enlace para una cuenta que entra por ahí y devuelve el correo que habría salido. */
async function correoPara(t: TestContext, proveedor: string) {
  const enviados: Array<{ subject: string; html: string; text: string }> = [];
  t.mock.method(supabase.auth.admin, 'generateLink', async () => ({
    data: { user: { identities: [{ provider: proveedor }] }, properties: { action_link: ENLACE } }, error: null,
  }));
  t.mock.method(globalThis, 'fetch', async (_: unknown, opciones: RequestInit) => {
    enviados.push(JSON.parse(String(opciones.body)));
    return Response.json({ id: 'correo-1' });
  });
  assert.equal((await solicitarRecuperacion({ email: 'alguien@ejemplo.test' })).ok, true);
  assert.equal(enviados.length, 1);
  return enviados[0]!;
}

test('el de cambiar la contraseña lleva el enlace, cuánto dura y qué hacer si no lo pidió', async (t) => {
  const { subject, html, text } = await correoPara(t, 'email');
  assert.equal(subject, 'Cambia tu contraseña de Radar');
  assert.ok(html.includes(`href="${ENLACE.replace('&', '&amp;')}"`), 'el botón lleva el enlace, escapado');
  for (const leido of [textoDe(html), text]) {
    assert.match(leido, /Elegir una contraseña nueva/);
    assert.match(leido, /sirve una sola vez y caduca en una hora/);
    assert.match(leido, /Si no pediste esto, no tienes que hacer nada/);
    assert.ok(leido.includes(ENLACE), 'la dirección también va escrita, por si el botón no abre');
  }
});

test('a quien entra con Google se le dice por dónde, y no recibe un enlace que no le sirve', async (t) => {
  const { subject, html, text } = await correoPara(t, 'google');
  assert.equal(subject, 'Tu cuenta de Radar entra con Google');
  assert.match(textoDe(html), /usa el botón de Google en la página de ingreso/);
  assert.match(text, /\/login/);
  assert.ok(!(html + text).includes('token=abc'));
});
