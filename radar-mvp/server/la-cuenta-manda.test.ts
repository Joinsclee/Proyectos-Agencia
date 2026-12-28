/**
 * Lo que vive en la cuenta y además se guarda en el navegador: Mi Radar, las simulaciones y la alerta.
 *
 * MANDA LA CUENTA. Cada navegador le subía su copia entera al abrirse, y el que llevaba semanas sin
 * usarse deshacía lo que esa persona hubiera cambiado desde el teléfono, sin que nadie guardara nada.
 * Ahora solo sube lo que se cambió en él, y se queda apuntado hasta que llega.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AccountSyncSchema, cambiarSimulaciones, type Simulation } from './commercial.js';
import {
  navegador, sesionDe, turno, type Contestar, type MiRadar, type Navegador, type Pestana,
} from './demo/navegador-de-prueba.js';

interface Cuenta { preferences: MiRadar | null; simulations: Simulation[]; alerts: Array<{ city: string }> }

const simulacion = (id: string, base = 500): Simulation => ({ key: `banco:${id}`, kind: 'banco', id, base });
const radarEn = (city: string): MiRadar => ({ complete: true, city, budget: '900', type: [] });
const LO_DE_BETO = (): Cuenta => ({
  preferences: radarEn('bogota'), simulations: [simulacion('9')], alerts: [{ city: 'bogota' }],
});

/** La cuenta en el servidor, con el esquema y la mezcla de verdad, y lo que le mandan. */
function servidorCon(cuenta: Cuenta) {
  const envios: string[] = [];
  const contestar: Contestar = (url, opciones) => {
    if (url === '/api/account/sync') {
      envios.push(opciones!.body!);
      const pedido = AccountSyncSchema.safeParse(JSON.parse(opciones!.body!));
      if (!pedido.success) return Response.json({ ok: false, error: 'Datos inválidos' }, { status: 400 });
      const { preferences, simulationChanges, alertDraft } = pedido.data;
      if (preferences) cuenta.preferences = preferences;
      if (simulationChanges) cuenta.simulations = cambiarSimulaciones(cuenta.simulations, simulationChanges);
      if (alertDraft) cuenta.alerts = [alertDraft];
    }
    return Response.json({ ok: true, account: cuenta });
  };
  return { contestar, envios };
}
const enLaCuenta = ({ preferences, simulations, alerts }: Cuenta) => ({
  ciudad: preferences?.city,
  simulaciones: simulations.map(({ key, base }) => `${key} ${base}`).sort().join(),
  alerta: alerts[0] ? `${alerts[0].city} active` : null,
});

/** Deja que termine todo lo que ya tiene respuesta. */
const asentar = async () => { for (let i = 0; i < 25; i += 1) await turno(); };
/** Abre el Radar y espera a la cuenta, como al cargar la página. */
async function abrir(nav: Navegador, contestar: Contestar): Promise<Pestana> {
  const pestana = nav.abrir('la aplicación', contestar);
  await pestana.sincronizar();
  await asentar();
  return pestana;
}

/** El computador que Beto no abre desde hace semanas. */
const elDeBeto = () => navegador({
  ...sesionDe('beto'),
  radar_dueno: 'beto',
  radar_preferences_v1: JSON.stringify(radarEn('cali')),
  radar_simulations_v1: JSON.stringify([simulacion('1')]),
  radar_alert_v1: JSON.stringify({ status: 'active', city: 'cali' }),
});

test('abrir un navegador con una copia vieja no cambia nada de la cuenta, y enseña lo que hay en ella', async () => {
  const cuenta = LO_DE_BETO();
  const { contestar, envios } = servidorCon(cuenta);
  const nav = elDeBeto();

  const p = await abrir(nav, contestar);

  assert.deepEqual(cuenta, LO_DE_BETO());
  assert.deepEqual(envios, []);
  assert.deepEqual(p.aLaVista(), enLaCuenta(cuenta));
  assert.deepEqual(nav.abrir('la aplicación').aLaVista(), enLaCuenta(cuenta), 'y la próxima vez, ya de entrada');
});

test('la alerta que se borró en Mi cuenta deja de salir como activa', async () => {
  const p = await abrir(elDeBeto(), servidorCon({ ...LO_DE_BETO(), alerts: [] }).contestar);

  assert.equal(p.aLaVista().alerta, null);
});

/** Lo que Beto puede cambiar aquí, y cómo queda su cuenta. */
const CAMBIOS: Record<string, { hacer(p: Pestana): unknown; queda: Partial<ReturnType<typeof enLaCuenta>> }> = {
  'guarda una simulación': { hacer: (p) => p.guardarSimulacion('5', 700), queda: { simulaciones: 'banco:5 700,banco:9 500' } },
  'cambia la que tenía': { hacer: (p) => p.guardarSimulacion('9', 800), queda: { simulaciones: 'banco:9 800' } },
  'borra la última que le quedaba': { hacer: (p) => p.borrarSimulacion('banco:9'), queda: { simulaciones: '' } },
  'vuelve a personalizar su Radar': {
    hacer: (p) => p.personalizar({ city: 'medellin', budget: '300', type: ['house'] }),
    queda: { ciudad: 'medellin', alerta: 'medellin active' },
  },
};
for (const [que, { hacer, queda }] of Object.entries(CAMBIOS)) {
  const deseada = { ...enLaCuenta(LO_DE_BETO()), ...queda };
  /** Lo mismo, con lo que guardó entre tanto desde el teléfono. */
  const conLoDelTelefono = {
    ...deseada, simulaciones: [...deseada.simulaciones.split(',').filter(Boolean), 'banco:7 500'].sort().join(),
  };

  test(`si ${que}, llega a la cuenta`, async () => {
    const cuenta = LO_DE_BETO();
    const p = await abrir(elDeBeto(), servidorCon(cuenta).contestar);

    await hacer(p);
    await asentar();

    assert.deepEqual(enLaCuenta(cuenta), deseada);
    assert.deepEqual(p.aLaVista(), deseada);
  });

  test(`si ${que} y no hay red, se ve aquí y llega al volver a abrir el Radar`, async () => {
    const cuenta = LO_DE_BETO();
    const { contestar } = servidorCon(cuenta);
    const nav = elDeBeto();
    let hayRed = true;
    const red: Contestar = (url, opciones) => {
      if (!hayRed) throw new TypeError('Failed to fetch');
      return contestar(url, opciones);
    };
    const p = await abrir(nav, red);

    hayRed = false;
    await hacer(p);
    await asentar();
    assert.deepEqual(enLaCuenta(cuenta), enLaCuenta(LO_DE_BETO()));
    const { ciudad, simulaciones } = p.aLaVista();
    assert.deepEqual({ ciudad, simulaciones }, { ciudad: deseada.ciudad, simulaciones: deseada.simulaciones });

    cuenta.simulations = [...cuenta.simulations, simulacion('7')];
    hayRed = true;
    const otraVez = await abrir(nav, red);

    assert.deepEqual(enLaCuenta(cuenta), conLoDelTelefono);
    assert.deepEqual(otraVez.aLaVista(), conLoDelTelefono);
  });

  test(`si ${que} con la sesión caducada, llega al volver a entrar`, async () => {
    const cuenta = LO_DE_BETO();
    const { contestar } = servidorCon(cuenta);
    const nav = elDeBeto();
    let caducada = false;
    const red: Contestar = (url, opciones) => (caducada ? Response.json({ ok: false }, { status: 401 }) : contestar(url, opciones));
    const p = await abrir(nav, red);
    caducada = true;
    await p.pedir('/api/account');
    assert.equal(nav.guardado().radar_token, undefined);

    await hacer(p);
    await asentar();
    cuenta.simulations = [...cuenta.simulations, simulacion('7')];
    caducada = false;
    nav.guardar(sesionDe('beto', 2));
    await abrir(nav, red);

    assert.deepEqual(enLaCuenta(cuenta), conLoDelTelefono);
  });
}

test('lo que se guarda sin sesión donde ya entró su dueño también le llega', async () => {
  const cuenta = LO_DE_BETO();
  const { contestar } = servidorCon(cuenta);
  const nav = elDeBeto();
  ['radar_token', 'radar_refresh'].forEach((clave) => nav.otraPestana.removeItem(clave));
  nav.abrir('la aplicación').guardarSimulacion('5', 700);

  nav.guardar(sesionDe('beto', 2));
  await abrir(nav, contestar);

  assert.equal(enLaCuenta(cuenta).simulaciones, 'banco:5 700,banco:9 500');
});

test('activar la alerta la deja en la cuenta, y si no llega se dice', async () => {
  const cuenta = { ...LO_DE_BETO(), alerts: [] };
  const { contestar } = servidorCon(cuenta);
  let falla = true;
  const red: Contestar = (url, opciones) => (
    falla && url === '/api/account/sync' ? new Response('<html>', { status: 502 }) : contestar(url, opciones)
  );
  const p = await abrir(elDeBeto(), red);

  await p.activarAlerta();
  assert.equal(p.aLaVista().alerta, 'bogota draft');
  // Ya tiene la sesión iniciada: pedirle que entre no arregla nada.
  assert.doesNotMatch(`${p.avisos.at(-1)} ${p.tarjeta()}`, /inicia sesión/i);
  assert.match(p.avisos.at(-1)!, /todavía no/i);

  falla = false;
  await p.activarAlerta();
  assert.deepEqual(enLaCuenta(cuenta), p.aLaVista());
  assert.match(p.avisos.at(-1)!, /guardada en tu cuenta/i);
  assert.match(p.tarjeta(), /Alerta activa/);
});

test('dos cambios seguidos llegan en su orden, y ninguno se ve deshecho mientras tanto', async () => {
  const cuenta = LO_DE_BETO();
  const { contestar } = servidorCon(cuenta);
  const enEspera: Array<() => void> = [];
  const p = await abrir(elDeBeto(), (url, opciones) => (url === '/api/account/sync'
    ? new Promise((listo) => { enEspera.push(() => listo(contestar(url, opciones))); })
    : contestar(url, opciones)));

  p.guardarSimulacion('5', 600);
  await asentar();
  p.guardarSimulacion('5', 700);
  p.borrarSimulacion('banco:9');
  await asentar();
  assert.equal(enEspera.length, 1, 'el segundo espera a que llegue el primero');

  enEspera.shift()!();
  await asentar();
  assert.equal(p.aLaVista().simulaciones, 'banco:5 700', 'la respuesta del primero no trae todavía lo demás');

  while (enEspera.length) { enEspera.shift()!(); await asentar(); }
  assert.equal(enLaCuenta(cuenta).simulaciones, 'banco:5 700');
});

test('un envío que se queda a medias no deja esperando para siempre a los que vienen detrás', async () => {
  const cuenta = LO_DE_BETO();
  const { contestar } = servidorCon(cuenta);
  let sePierde = false;
  const p = await abrir(elDeBeto(), (url, opciones) => (sePierde ? new Promise(() => {}) : contestar(url, opciones)));
  sePierde = true;
  p.guardarSimulacion('5', 700);
  await asentar();
  sePierde = false;
  p.guardarSimulacion('6', 100);
  await asentar();
  assert.equal(enLaCuenta(cuenta).simulaciones, 'banco:9 500');

  p.pasan(60_000);
  await asentar();
  assert.equal(enLaCuenta(cuenta).simulaciones, 'banco:5 700,banco:6 100,banco:9 500');
});

test('al terminar de personalizar se ve hecho y sube a la cuenta sin esperar al listado', async () => {
  const cuenta = LO_DE_BETO();
  const { contestar } = servidorCon(cuenta);
  const p = await abrir(elDeBeto(), (url, opciones) => (url === '/api/portal' ? new Promise(() => {}) : contestar(url, opciones)));

  void p.personalizar({ city: 'medellin', budget: '300', type: ['house'] });
  await asentar();

  assert.match(p.avisos.join(), /quedó personalizado/);
  assert.match(p.tarjeta(), /medellin/i);
  assert.equal(enLaCuenta(cuenta).ciudad, 'medellin');
});

test('una pestaña que llevaba tiempo abierta no deshace lo que se cambió en otra', async () => {
  const cuenta = LO_DE_BETO();
  const { contestar } = servidorCon(cuenta);
  const nav = elDeBeto();
  const [vieja, otra] = [await abrir(nav, contestar), await abrir(nav, contestar)];

  otra.borrarSimulacion('banco:9');
  await otra.personalizar({ city: 'medellin', budget: '300', type: ['house'] });
  await asentar();
  vieja.guardarSimulacion('5', 700);
  await asentar();

  assert.deepEqual(enLaCuenta(cuenta), { ciudad: 'medellin', simulaciones: 'banco:5 700', alerta: 'medellin active' });
  assert.deepEqual(vieja.aLaVista(), enLaCuenta(cuenta));
});

test('si la cuenta contesta cuando ya no hay nadie, o hay otra persona, no deja aquí nada de su dueño', async () => {
  for (const quienSigue of ['nadie', 'ana']) {
    const { contestar } = servidorCon(LO_DE_BETO());
    const nav = navegador(sesionDe('beto'));
    let soltar = () => {};
    const p = nav.abrir('la aplicación', (url, opciones) => (url.startsWith('/api/account')
      ? new Promise((listo) => { soltar = () => listo(contestar(url, opciones)); })
      : contestar(url, opciones)));
    p.sincronizar().catch(() => { /* la página se está yendo */ });
    await asentar();

    if (quienSigue === 'nadie') p.salir();
    else { nav.guardar(sesionDe(quienSigue)); nav.abrir('la aplicación'); }
    const antes = nav.guardado();
    soltar();
    await asentar();

    assert.deepEqual(nav.guardado(), antes, `sigue ${quienSigue}`);
  }
});

test('lo que la cuenta no admite se dice, y no deja atascado lo que venga detrás', async () => {
  const cuenta = LO_DE_BETO();
  const { contestar } = servidorCon(cuenta);
  const nav = elDeBeto();
  const p = await abrir(nav, contestar);
  await p.personalizar({ city: 'medellin', budget: '300', type: ['un tipo que ya no existe'] });
  await asentar();
  assert.match(p.avisos.at(-1)!, /no se pudo guardar/i);
  assert.equal(p.aLaVista().ciudad, 'bogota', 'se vuelve a ver lo que hay en la cuenta');

  p.guardarSimulacion('5', 700);
  await asentar();
  assert.equal(enLaCuenta(cuenta).simulaciones, 'banco:5 700,banco:9 500');
});

test('lo que la cuenta no admite no se lleva por delante lo demás que estaba por subir', async () => {
  const cuenta = LO_DE_BETO();
  const { contestar } = servidorCon(cuenta);
  let hayRed = true;
  const p = await abrir(elDeBeto(), (url, opciones) => {
    if (!hayRed) throw new TypeError('Failed to fetch');
    return contestar(url, opciones);
  });
  hayRed = false;
  p.guardarSimulacion('5', 700);
  await p.personalizar({ city: 'medellin', budget: '300', type: ['un tipo que ya no existe'] });
  p.borrarSimulacion('banco:9');
  await asentar();

  hayRed = true;
  p.guardarSimulacion('6', 100);
  await asentar();

  assert.match(p.avisos.at(-1)!, /no se pudo guardar/i);
  assert.deepEqual(enLaCuenta(cuenta), { ...enLaCuenta(LO_DE_BETO()), simulaciones: 'banco:5 700,banco:6 100' });
  assert.deepEqual(p.aLaVista(), enLaCuenta(cuenta));
});

test('la cuenta que llega con «Personalizar» abierto no lo vuelve a pintar', async () => {
  const p = elDeBeto().abrir('la aplicación', servidorCon(LO_DE_BETO()).contestar);
  p.empezarAPersonalizar();
  const antes = p.pintadas();

  await p.cargar();
  await asentar();
  assert.equal(p.pintadas(), antes, 'se perdería el foco de lo que se está eligiendo');

  p.dejarDePersonalizar();
  assert.match(p.tarjeta(), /bogota/i, 'al cerrarlo se ve lo que trajo la cuenta');
});

test('la bienvenida sale una vez, también si lo que había que subir no llega', async () => {
  for (const estado of [200, 503]) {
    const { contestar } = servidorCon({ preferences: null, simulations: [], alerts: [] });
    const p = await abrir(
      navegador({ ...sesionDe('ana'), radar_simulations_v1: JSON.stringify([simulacion('1')]) }),
      (url, opciones) => (url === '/api/account/sync' && estado !== 200 ? new Response('', { status: estado }) : contestar(url, opciones)),
    );
    assert.equal(p.bienvenidas(), 1);

    p.guardarSimulacion('5', 700);
    await asentar();
    assert.equal(p.bienvenidas(), 1);
  }
});

test('si la cuenta no se puede leer se sabe, para volver a pedirla', async () => {
  const p = elDeBeto().abrir('la aplicación', () => new Response('<html>', { status: 502 }));

  await assert.rejects(p.sincronizar());
  assert.equal(p.aLaVista().ciudad, 'cali', 'mientras, se sigue viendo lo de este navegador');
});

/** Lo que alguien preparó aquí antes de tener la sesión iniciada. */
const SIN_DUENO = {
  radar_guest_favorites_v1: '[]',
  radar_preferences_v1: JSON.stringify(radarEn('cali')),
  radar_simulations_v1: JSON.stringify([simulacion('1', 300)]),
  radar_alert_v1: JSON.stringify({ status: 'draft', city: 'cali', budget: '900', type: [], frequency: 'weekly' }),
};

test('lo que había sin dueño se suma a la cuenta de quien entra, y no le quita nada', async () => {
  const cuenta = LO_DE_BETO();
  // La versión anterior no apuntaba de quién era: puede ser de Ana, que ya se fue.
  const nav = navegador({ ...SIN_DUENO, ...sesionDe('beto') });

  const p = await abrir(nav, servidorCon(cuenta).contestar);

  assert.deepEqual(enLaCuenta(cuenta), { ciudad: 'bogota', simulaciones: 'banco:1 300,banco:9 500', alerta: 'bogota active' });
  assert.deepEqual(p.aLaVista(), enLaCuenta(cuenta));
});

test('lo que se guardó aquí mirando sin cuenta no cambia lo que ya tenía quien entra', async () => {
  const cuenta = LO_DE_BETO();
  const nav = navegador({});
  const sinCuenta = nav.abrir('la aplicación');
  sinCuenta.guardarSimulacion('9', 300);
  sinCuenta.guardarSimulacion('1', 300);

  nav.guardar(sesionDe('beto'));
  await abrir(nav, servidorCon(cuenta).contestar);

  assert.equal(enLaCuenta(cuenta).simulaciones, 'banco:1 300,banco:9 500');
});

test('lo que no llegó a la cuenta de una persona no acaba en la de la siguiente', async () => {
  for (const cierraLaSesion of [true, false]) {
    const cuenta = LO_DE_BETO();
    const nav = navegador(sesionDe('ana'));
    const p = nav.abrir('la aplicación', () => { throw new TypeError('Failed to fetch'); });
    p.guardarSimulacion('5', 700);
    await asentar();
    if (cierraLaSesion) p.salir();

    nav.guardar(sesionDe('beto'));
    await abrir(nav, servidorCon(cuenta).contestar);

    assert.deepEqual(cuenta, LO_DE_BETO(), cierraLaSesion ? 'cerrando la sesión' : 'entrando encima');
  }
});

test('lo que se pulse en una pestaña que quedó de otra persona no llega a la cuenta de quien entró después', async () => {
  const cuenta = LO_DE_BETO();
  const nav = navegador(sesionDe('ana'));
  const deAna = nav.abrir('la aplicación');
  nav.guardar(sesionDe('beto'));
  const deBeto = await abrir(nav, servidorCon(cuenta).contestar);

  deAna.guardarSimulacion('5', 700); // Se está volviendo a cargar, pero todavía responde.
  deBeto.guardarSimulacion('6', 100);
  await asentar();

  assert.equal(enLaCuenta(cuenta).simulaciones, 'banco:6 100,banco:9 500');
});

test('quien crea su cuenta se lleva todo lo que preparó sin ella', async () => {
  const cuenta: Cuenta = { preferences: null, simulations: [], alerts: [] };

  await abrir(navegador({ ...SIN_DUENO, ...sesionDe('ana') }), servidorCon(cuenta).contestar);

  assert.deepEqual(enLaCuenta(cuenta), { ciudad: 'cali', simulaciones: 'banco:1 300', alerta: 'cali active' });
});

test('si no se pudo sumar, se suma la próxima vez y sin pisar lo que haya cambiado entre tanto', async () => {
  for (const fallo of ['/api/account', '/api/account/sync']) {
    const cuenta = LO_DE_BETO();
    const { contestar } = servidorCon(cuenta);
    const nav = navegador({ ...SIN_DUENO, ...sesionDe('beto') });
    let falla = true;
    const red: Contestar = (url, opciones) => (
      falla && url === fallo ? Response.json({ ok: false }, { status: 503 }) : contestar(url, opciones)
    );

    await abrir(nav, red).catch(() => { /* la cuenta no contesta */ });
    assert.equal(enLaCuenta(cuenta).simulaciones, 'banco:9 500', fallo);

    falla = false;
    cuenta.simulations = [...cuenta.simulations, simulacion('7')]; // Guardada entre tanto desde otro aparato.
    await abrir(nav, red);
    assert.equal(enLaCuenta(cuenta).simulaciones, 'banco:1 300,banco:7 500,banco:9 500', fallo);
  }
});

test('si no se pudo leer al abrir, se lee con el primer cambio, y se suma lo que hubiera de antes', async () => {
  const cuenta = LO_DE_BETO();
  const { contestar } = servidorCon(cuenta);
  let falla = true;
  const p = navegador({ ...SIN_DUENO, ...sesionDe('beto') })
    .abrir('la aplicación', (url, opciones) => (falla ? new Response('', { status: 503 }) : contestar(url, opciones)));
  await assert.rejects(p.sincronizar());

  falla = false;
  p.guardarSimulacion('5', 700);
  await asentar();

  assert.equal(enLaCuenta(cuenta).simulaciones, 'banco:1 300,banco:5 700,banco:9 500');
  assert.equal(p.bienvenidas(), 1);
});

test('una pestaña que se abrió antes de sumar tampoco pisa la cuenta', async () => {
  const cuenta = LO_DE_BETO();
  const { contestar } = servidorCon(cuenta);
  const nav = navegador({ ...SIN_DUENO, ...sesionDe('beto') });
  const [una, otra] = [nav.abrir('la aplicación', contestar), nav.abrir('la aplicación', contestar)];

  await una.sincronizar();
  una.borrarSimulacion('banco:1');
  await asentar();
  await otra.sincronizar();

  assert.equal(enLaCuenta(cuenta).simulaciones, 'banco:9 500', 'lo que ya se sumó y se borró no vuelve');
});

test('una cuenta que llega sin sus listas se enseña igual', async () => {
  const p = await abrir(navegador(sesionDe('ana')), () => Response.json({ ok: true, account: { plan: 'free' } }));

  assert.deepEqual(p.aLaVista(), { ciudad: undefined, simulaciones: '', alerta: null });
  assert.equal(p.bienvenidas(), 1);
});
