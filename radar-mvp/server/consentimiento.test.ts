/** Las dos casillas de crear cuenta: qué se guarda, con qué fecha y a quién se le piden. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { registerUser } from './auth.js';
import {
  CambioDeConsentimientoSchema, FALTAN_LOS_TERMINOS, conConsentimientos, faltaAceptar, leerConsentimientos,
} from './consentimiento.js';

const AYER = new Date('2026-12-30T10:00:00Z');
const HOY = new Date('2026-12-31T10:00:00Z');

test('cada respuesta se guarda con su fecha, y la que no se dio no se inventa', () => {
  assert.deepEqual(conConsentimientos({}, { terms: true, emails: false }, AYER), {
    terms: { accepted: true, at: AYER.toISOString() }, emails: { accepted: false, at: AYER.toISOString() },
  });
  assert.deepEqual(conConsentimientos({}, { terms: true }, AYER), { terms: { accepted: true, at: AYER.toISOString() } });
});

test('repetir una respuesta conserva la fecha en que se dio, y cambiarla pone la nueva', () => {
  const antes = conConsentimientos({}, { terms: true, emails: false }, AYER);
  assert.deepEqual(conConsentimientos(antes, { terms: true, emails: false }, HOY), antes);
  assert.deepEqual(conConsentimientos(antes, { emails: true }, HOY), { ...antes, emails: { accepted: true, at: HOY.toISOString() } });
});

test('desde una página no se pueden retirar los términos ni guardar otra cosa', () => {
  for (const malo of [{}, { terms: false }, { emails: 'sí' }, { emails: true, plan: 'pro' }]) {
    assert.equal(CambioDeConsentimientoSchema.safeParse(malo).success, false, JSON.stringify(malo));
  }
});

test('lo que no se entiende se lee como no aceptado', () => {
  for (const consents of [undefined, 'sí', { terms: true }, { terms: { accepted: true, at: 'ayer' } }]) {
    assert.deepEqual(leerConsentimientos({ consents }), {});
  }
});

test('las casillas se piden a una cuenta nueva que no pasó por ellas, y a ninguna de las que ya había', () => {
  const aceptado = { consents: conConsentimientos({}, { terms: true }, AYER) };
  assert.equal(faltaAceptar('2027-01-10T10:00:00Z', {}), true);
  assert.equal(faltaAceptar('2027-01-10T10:00:00Z', aceptado), false);
  assert.equal(faltaAceptar('2026-11-02T10:00:00Z', {}), false, 'ya tenía cuenta');
  assert.equal(faltaAceptar(undefined, {}), false, 'sin fecha no se sabe si es nueva');
});

test('sin aceptar los términos el servidor no crea la cuenta', async () => {
  const datos = { name: 'Ana', email: 'ana@radar.example', password: 'una-clave-larga' };
  for (const acceptTerms of [undefined, false, 'true']) {
    const resultado = await registerUser({ ...datos, ...(acceptTerms === undefined ? {} : { acceptTerms }) });
    assert.equal(resultado.ok, false);
    if (acceptTerms !== 'true') assert.equal(resultado.error, FALTAN_LOS_TERMINOS);
  }
});
