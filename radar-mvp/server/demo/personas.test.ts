/**
 * Las cuentas inventadas de la demo «elegir».
 *
 * Sirven para mirar el Radar desde cada sitio —sin cuenta, gratis, sin cupo, Pro—
 * sin tocar la base. Si una cuenta de mentira no se comporta como la de verdad,
 * lo que se comprueba con ella es un producto que no existe.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { metadatosDeCuenta } from '../account-metadata.js';
import { entitledPlanFromMetadata, isAdminMetadata, readAlerts } from '../commercial.js';
import { estadoCupo, leerCupo } from '../cupo.js';
import { leerHitos } from '../bienvenida.js';
import { crearClienteDemo } from './cliente-falso.js';
import { cuentasDeLaDemo, personaDeToken, tokenDePersona, type Persona } from './personas.js';
import { arrancarServidor } from './servidor-de-prueba.js';

/** 31 de diciembre a las 23:30 en Bogotá, que en UTC ya es enero. */
const FIN_DE_MES = new Date('2027-01-01T04:30:00Z');

function loQueVe(persona: Persona, ahora: Date) {
  const vista = metadatosDeCuenta(cuentasDeLaDemo(ahora)[persona]);
  const plan = entitledPlanFromMetadata(vista, ahora);
  return {
    plan,
    restantes: estadoCupo(leerCupo(vista, ahora), plan === 'pro' ? 'suscrito' : 'free').restantes,
    admin: isAdminMetadata(vista),
  };
}

test('un token cualquiera no abre ninguna cuenta', () => {
  const ajenos = [null, '', 'gratis', 'demo-radar-crece', 'demo-radar-crece:', 'demo-radar-crece:root',
    'demo-radar-crece:constructor', 'demo-radar-crece:__proto__', 'eyJhbGciOiJIUzI1NiJ9.e30.x'];
  for (const token of ajenos) assert.equal(personaDeToken(token), null, String(token));

  assert.equal(tokenDePersona('sin-cupo'), 'demo-radar-crece:sin-cupo');
  assert.equal(personaDeToken('demo-radar-crece:sin-cupo'), 'sin-cupo');
});

test('cada cuenta tiene el plan y las fichas que dice su nombre', () => {
  assert.deepEqual(loQueVe('nueva', FIN_DE_MES), { plan: 'free', restantes: 20, admin: false });
  assert.deepEqual(loQueVe('gratis', FIN_DE_MES), { plan: 'free', restantes: 17, admin: false });
  assert.deepEqual(loQueVe('sin-cupo', FIN_DE_MES), { plan: 'free', restantes: 0, admin: false });
  assert.deepEqual(loQueVe('pro', FIN_DE_MES), { plan: 'pro', restantes: null, admin: false });
  assert.deepEqual(loQueVe('admin', FIN_DE_MES), { plan: 'pro', restantes: null, admin: true });
});

test('solo la cuenta nueva tiene la bienvenida pendiente, y la gratis trae una alerta', () => {
  const cuentas = cuentasDeLaDemo(FIN_DE_MES);
  assert.deepEqual(leerHitos(metadatosDeCuenta(cuentas.nueva)), []);
  assert.ok(leerHitos(metadatosDeCuenta(cuentas.gratis)).includes('bienvenida'));
  // `readAlerts` descarta en silencio lo que no cumple el esquema: si la alerta de
  // muestra se quedara vieja, «Tu cuenta» saldría vacía sin avisar.
  assert.equal(readAlerts(metadatosDeCuenta(cuentas.gratis)).length, 1);
});

test('gastar una ficha en una cuenta no toca a las demás', async () => {
  const cliente = crearClienteDemo();
  const cupoDe = async (persona: Persona) => {
    const { data } = await cliente.auth.getUser(tokenDePersona(persona));
    return leerCupo(metadatosDeCuenta(data.user)).desbloqueadas.length;
  };
  const { data } = await cliente.auth.getUser(tokenDePersona('gratis'));
  const antes = leerCupo(metadatosDeCuenta(data.user));

  await cliente.auth.admin.updateUserById(data.user.id, {
    app_metadata: { unlock_quota: { ...antes, desbloqueadas: [...antes.desbloqueadas, 'otra'] } },
  });

  assert.equal(await cupoDe('gratis'), 4);
  assert.equal(await cupoDe('sin-cupo'), 20);
  assert.equal(await cupoDe('nueva'), 0);
});

test('cada cambio en una cuenta de la demo es más nuevo que el anterior', async () => {
  // La página se queda con la respuesta más nueva: sin fecha, una atrasada volvía a enseñar lo de antes.
  const { admin } = crearClienteDemo().auth;
  for (const id of [cuentasDeLaDemo().gratis.id, 'la-demo-sin-elegir']) {
    const fechas = [(await admin.getUserById(id)).data.user.updated_at];
    for (const name of ['Ana', 'Beto', 'Ceci']) {
      fechas.push((await admin.updateUserById(id, { user_metadata: { name } })).data.user.updated_at);
    }

    assert.deepEqual(fechas, [...new Set(fechas)].sort());
    assert.equal((await admin.getUserById(id)).data.user.updated_at, fechas.at(-1), 'leerla no la cambia');
    assert.ok(fechas.every((fecha) => Date.parse(fecha) > 0));
  }
});

test('en «elegir», la web trata a cada cuenta como a una de verdad', async (t) => {
  const servidor = await arrancarServidor('elegir');
  t.after(() => servidor.parar());
  const pedir = async (ruta: string, token?: string) =>
    (await fetch(servidor.url + ruta, { headers: token ? { Authorization: `Bearer ${token}` } : {} })).json() as Promise<any>;

  assert.deepEqual(await pedir('/api/me'), { ok: false, user: null });
  assert.equal((await pedir('/api/me', 'demo-radar-crece:gratis')).user.plan, 'free');
  assert.equal((await pedir('/api/me', 'demo-radar-crece:pro')).user.plan, 'pro');
  // La cabecera y la entrada tienen que verse como en la web, no como en la demo.
  assert.equal((await pedir('/api/config')).modoDemo, false);
  assert.ok((await pedir('/api/portal')).total > 100, 'la muestra está cargada');

  const entrar = async (email: string) => (await fetch(`${servidor.url}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'cualquiera-vale' }),
  })).json() as Promise<any>;
  const sesion = await entrar('sin-cupo@radar.example');
  assert.equal((await pedir('/api/me', sesion.token)).user.email, 'sin-cupo@radar.example');
  assert.equal((await entrar('nadie@radar.example')).error, 'Correo o contraseña incorrectos.');
});

test('en «pro» la demo sigue como siempre: sin entrar, todo abierto', async (t) => {
  const servidor = await arrancarServidor('pro');
  t.after(() => servidor.parar());
  const yo = await (await fetch(`${servidor.url}/api/me`)).json() as any;
  assert.equal(yo.user.plan, 'pro');
  assert.equal(yo.user.email, 'demo@radarcrece.co');
  assert.equal((await (await fetch(`${servidor.url}/api/config`)).json() as any).modoDemo, true);
});
