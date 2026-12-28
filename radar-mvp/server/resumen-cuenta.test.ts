/**
 * El resumen imprimible dice lo mismo que Mi cuenta.
 *
 * Se le pide al servidor: la plantilla estaba bien y lo que le llegaba no. Leía nombres que
 * la cuenta no tiene, así que a todo el mundo le decía que no había guardado nada.
 */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { textoDe } from './demo/pagina-de-prueba.js';
import { tokenDePersona, type Persona } from './demo/personas.js';
import { arrancarServidor, type ServidorDePrueba } from './demo/servidor-de-prueba.js';
import { construirResumenCuenta, type CuentaResumible } from './resumen-cuenta.js';

let servidor: ServidorDePrueba;
before(async () => { servidor = await arrancarServidor('elegir'); });
after(() => servidor?.parar());

const pedirResumen = async (cuenta: Persona) => {
  const res = await fetch(`${servidor.url}/api/account/resumen`, {
    headers: { Authorization: `Bearer ${tokenDePersona(cuenta)}` },
  });
  assert.equal(res.status, 200);
  return textoDe(await res.text());
};

test('una cuenta gratis lee sus preferencias, sus guardados y sus revisiones', async () => {
  const resumen = await pedirResumen('gratis');
  assert.match(resumen, /Plan Explorador Estado de la suscripción Sin suscripción/);
  assert.match(resumen, /Ciudad Medellín Presupuesto Hasta \$400 millones Tipo de inmueble Apartamento y Casa/);
  assert.match(resumen, /Fecha Coincidencias Estado \d{1,2} de [a-z]+ de 20\d\d 6 Enviado/);
  assert.match(resumen, /2 inmuebles guardados en tu cuenta/);
});

test('una cuenta Pro sin guardados lee su plan activo, sin palabras de dentro', async () => {
  const resumen = await pedirResumen('pro');
  assert.match(resumen, /Plan Radar Pro Estado de la suscripción Activa/);
  assert.match(resumen, /Todavía no has guardado ningún inmueble/);
  assert.doesNotMatch(resumen, /\b(active|none|free|sent|apartment|undefined|null)\b/);
});

const CUENTA: CuentaResumible = {
  email: 'alguien@radar.example', name: undefined, plan: 'free', subscriptionStatus: 'none',
  preferences: { city: 'cucuta', budget: '', type: [], complete: true }, alerts: [], deliveryHistory: [],
};
const leer = (cambios: Partial<CuentaResumible>, guardados = 0) =>
  textoDe(construirResumenCuenta({ ...CUENTA, ...cambios }, guardados, '2026-12-27T15:00:00.000Z'));

test('cada revisión y cada estado de la suscripción se dicen como en Mi cuenta', () => {
  const revision = (status: 'sent' | 'no_matches' | 'failed', matchCount: number) => ({
    id: status, alertId: 'a', attemptedAt: '2026-12-20T12:00:00.000Z', status, matchCount,
  });
  const resumen = leer({ deliveryHistory: [revision('no_matches', 0), revision('failed', 4)] });
  assert.match(resumen, /20 de diciembre de 2026 0 Sin coincidencias/);
  assert.match(resumen, /20 de diciembre de 2026 4 Reintento pendiente/);

  for (const [estado, texto] of [
    ['interested', 'Solicitud recibida'], ['trialing', 'En prueba'], ['past_due', 'Pago pendiente'], ['canceled', 'Cancelada'],
  ] as const) {
    assert.match(leer({ subscriptionStatus: estado }), new RegExp(`Estado de la suscripción ${texto}`), estado);
  }
});

test('sin presupuesto ni tipo elegidos lo dice, y un solo guardado va en singular', () => {
  assert.match(leer({}, 1), /Ciudad Cúcuta Presupuesto Sin límite Tipo de inmueble Cualquier tipo/);
  assert.match(leer({}, 1), /1 inmueble guardado en tu cuenta/);
  assert.match(leer({ preferences: { ...CUENTA.preferences!, budget: '1200' } }), /Hasta \$1\.200 millones/);
  assert.doesNotMatch(leer({ preferences: null }), /Presupuesto/);
});
