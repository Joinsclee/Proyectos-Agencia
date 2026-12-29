/**
 * El asistente, visto desde la página.
 *
 * Mandaba el token tal cual, sin saber renovarlo: pasada una hora, a quien paga le decía que
 * iniciara sesión y le quitaba el clip de adjuntar. Y como comparaba tokens y no personas, la
 * conversación se vaciaba cuando otra pestaña renovaba la sesión.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { abrirPagina, tokenDe, type Respuesta } from './demo/pagina-de-prueba.js';

const CADUCADO = tokenDe('ana');
const RESPUESTAS: Record<string, Respuesta> = {
  '/api/auth/refresh': { cuerpo: { token: tokenDe('ana', 2), refreshToken: 'refresco-2' } },
  '/api/config': { cuerpo: { asistenteReady: true } },
  '/api/account': { cuerpo: { account: { plan: 'pro' } } },
  '/api/asistente': { cuerpo: { ok: true, respuesta: 'Una venta que ordena un juez.' } },
};

/** Lo que el Radar solo contesta a quien tiene cuenta. */
const CON_SESION = ['/api/account', '/api/asistente'];

/** La página abierta por Ana una hora después de entrar: el Radar ya no reconoce su token. */
async function abrirAsistente(cambios: Record<string, Respuesta | Promise<Respuesta>> = {}) {
  const pagina = await abrirPagina({
    html: 'index.html', guiones: ['asistente.js'], token: CADUCADO, guardado: { radar_refresh: 'refresco' },
    responder: (ruta, { headers }) => {
      const { Authorization = `Bearer ${CADUCADO}` } = (headers ?? {}) as Record<string, string>;
      return CON_SESION.includes(ruta) && Authorization === `Bearer ${CADUCADO}`
        ? { status: 401, cuerpo: { ok: false, error: 'Inicia sesión para usar el asistente' } }
        : cambios[ruta] ?? RESPUESTAS[ruta];
    },
  });
  return {
    ...pagina,
    hilo: () => pagina.el('asistente-hilo').innerHTML,
    preguntar(texto: string) {
      pagina.el('asistente-texto').value = texto;
      pagina.pulsar(pagina.el('asistente-enviar'));
      return pagina.asentar();
    },
    /** Lo que pasa cuando otra pestaña cambia la sesión guardada. */
    async cambiarLaSesion(token: string) {
      pagina.guardado.set('radar_token', token);
      await pagina.contexto.__radarAsistente.iniciar();
    },
  };
}

test('pasada una hora, el asistente sigue reconociendo a quien paga', async () => {
  const p = await abrirAsistente();
  assert.equal(p.el('asistente-btn').hidden, false);
  assert.equal(p.el('asistente-adjuntar').hidden, false);

  p.guardado.set('radar_token', CADUCADO);
  await p.preguntar('¿Qué es un remate?');

  assert.match(p.hilo(), /Una venta que ordena un juez/);
  assert.equal(p.el('asistente-error').hidden, true);
});

test('la conversación se queda si otra pestaña renueva la sesión, y se va si entra otra persona', async () => {
  const p = await abrirAsistente();
  await p.preguntar('¿Qué es un remate?');

  await p.cambiarLaSesion(tokenDe('ana', 3));
  assert.match(p.hilo(), /¿Qué es un remate\?/);

  await p.cambiarLaSesion(tokenDe('beto'));
  assert.doesNotMatch(p.hilo(), /¿Qué es un remate\?/);
});

test('el clip solo se quita cuando se sabe que la cuenta es gratis', async () => {
  const gratis = await abrirAsistente({ '/api/account': { cuerpo: { account: { plan: 'free' } } } });
  assert.equal(gratis.el('asistente-adjuntar').hidden, true);

  const sinSaber = await abrirAsistente({ '/api/account': { status: 503, cuerpo: { ok: false } } });
  assert.equal(sinSaber.el('asistente-adjuntar').hidden, false);
});

test('a una respuesta que no llega se la deja de esperar, y se puede volver a preguntar', async () => {
  const p = await abrirAsistente({ '/api/asistente': new Promise(() => {}) });
  await p.preguntar('¿Qué es un remate?');

  // El servidor le da 90 s al asistente antes de contestar que no pudo.
  await p.avanzar(90_000);
  assert.equal(p.el('asistente-enviar').disabled, true);

  await p.avanzar(30_000);
  assert.equal(p.el('asistente-enviar').disabled, false);
  assert.match(p.el('asistente-error').textContent, /Vuelve a intentarlo/);
});
