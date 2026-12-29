/**
 * Lo guardado: los corazones, las simulaciones, Mi Radar y su alerta.
 *
 * LO QUE SE VE GUARDADO, LO ESTÁ: en la cuenta o, si nadie ha entrado, en este dispositivo. Cada
 * navegador llevaba su copia y se la subía a la cuenta en cuanto podía. Con dos aparatos, dos pestañas o
 * un envío que no contestaba, una copia atrasada deshacía lo último que esa persona había cambiado.
 *
 * La página es la de verdad y le contesta el servidor de verdad; detrás hay una base inventada.
 */
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import type { RadarAlert } from './commercial.js';
import {
  alRadar, asentar, cerrar, crearCuenta, simulacion, type ALaVista, type Guardado,
} from './demo/cuentas-de-prueba.js';
import {
  navegador, sesionDe, type Contestar, type MiRadar, type Navegador, type Pestana,
} from './demo/navegador-de-prueba.js';

after(cerrar);

const DESDE = '2026-12-01T10:00:00.000Z';
const miRadar = (city: string): MiRadar => ({ complete: true, city, budget: '900', type: [] });
const alerta = (city: string, active = true) => ({
  id: 'alerta-1', city, budget: '900', type: [], frequency: 'weekly' as const, active, createdAt: DESDE, updatedAt: DESDE,
});
const LO_DE_BETO: Guardado = {
  radar_preferences: miRadar('bogota'),
  radar_simulations: [simulacion('9')],
  radar_alerts: [alerta('bogota')],
  favorites: [{ kind: 'banco', id: '9', at: DESDE }],
};
const NADA: ALaVista = { ciudad: undefined, simulaciones: '', alerta: null, corazones: '' };

/** Abre el Radar y espera a que esté todo. */
async function abrir(nav: Navegador, red: Contestar = alRadar): Promise<Pestana> {
  const pestana = nav.abrir('la aplicación', red);
  void pestana.cargar();
  await asentar();
  return pestana;
}
/** Una red que la prueba estropea y arregla. */
function unaRed() {
  let actual = alRadar;
  return {
    contestar: ((url, opciones) => actual(url, opciones)) as Contestar,
    estropear: (como: Contestar) => { actual = como; },
    arreglar: () => { actual = alRadar; },
  };
}
const sesionCaducada: Contestar = () => Response.json({ ok: false }, { status: 401 });
/** Una red que retiene las respuestas hasta que la prueba las suelta, en el orden que quiera. */
function retenida() {
  const pendientes: Array<{ url: string; soltar(): Promise<void> }> = [];
  const contestar: Contestar = async (url, opciones) => {
    const respuesta = await alRadar(url, opciones);
    return new Promise((listo) => { pendientes.push({ url, soltar: () => { listo(respuesta); return asentar(); } }); });
  };
  return { contestar, pendientes };
}

test('una copia vieja del navegador solo sirve para enseñar algo mientras contesta la cuenta', async () => {
  const beto = crearCuenta(LO_DE_BETO);
  const nav = navegador(sesionDe(beto.id));
  await abrir(nav);
  beto.cambiarDesdeElTelefono(() => ({ radar_preferences: miRadar('cali'), radar_simulations: [], radar_alerts: [] }));
  const [enLaCuenta, escrituras] = [beto.tiene(), beto.escrituras()];

  const p = nav.abrir('la aplicación', alRadar);
  assert.deepEqual([p.aLaVista().ciudad, p.aLaVista().simulaciones], ['bogota', 'banco:9 500']);
  void p.cargar();
  await asentar();

  assert.deepEqual(p.aLaVista(), enLaCuenta);
  assert.deepEqual([beto.tiene(), beto.escrituras()], [enLaCuenta, escrituras], 'abrir el Radar no cambia nada');
  assert.equal(nav.abrir('la aplicación').aLaVista().ciudad, 'cali', 'y la próxima vez, ya de entrada');
});

/** Lo que dejaba la versión anterior. No dice de quién es. */
const DE_ANTES = {
  radar_guest_favorites_v1: '[{"kind":"banco","id":"1","property":{}}]',
  radar_preferences_v1: JSON.stringify(miRadar('cali')),
  radar_simulations_v1: JSON.stringify([simulacion('1')]),
  radar_alert_v1: '{"status":"draft","city":"cali","budget":"900","type":[],"frequency":"weekly"}',
};
test('lo que dejó la versión anterior ni se enseña ni llega a ninguna cuenta: puede ser de otra persona', async () => {
  const beto = crearCuenta(LO_DE_BETO);
  const enLaCuenta = beto.tiene();
  const [sinEntrar, conSesion] = [navegador(DE_ANTES), navegador({ ...DE_ANTES, ...sesionDe(beto.id) })];

  assert.deepEqual((await abrir(sinEntrar)).aLaVista(), NADA);
  assert.deepEqual(sinEntrar.guardado(), {});

  assert.deepEqual((await abrir(conSesion)).aLaVista(), enLaCuenta);
  assert.deepEqual([beto.tiene(), beto.escrituras()], [enLaCuenta, 0]);
});

interface Cambio {
  hacer(p: Pestana): unknown;
  /** Lo que cambia en la cuenta. */
  queda: Partial<ALaVista>;
  /** Lo que tenía antes, si no vale lo de siempre. */
  antes?: Guardado;
}
const CAMBIOS: Record<string, Cambio> = {
  'guarda una simulación': { hacer: (p) => p.guardarSimulacion('5', 700), queda: { simulaciones: 'banco:5 700,banco:9 500' } },
  'cambia la que tenía': { hacer: (p) => p.guardarSimulacion('9', 800), queda: { simulaciones: 'banco:9 800' } },
  'borra la última que le quedaba': { hacer: (p) => p.borrarSimulacion('banco:9'), queda: { simulaciones: '' } },
  'vuelve a personalizar su Radar': {
    hacer: (p) => { void p.personalizar({ city: 'medellin', budget: '300', type: ['house'] }); },
    queda: { ciudad: 'medellin', alerta: 'medellin activa' },
  },
  'personaliza su Radar sin tener alerta': {
    hacer: (p) => { void p.personalizar({ city: 'medellin', budget: '300', type: ['house'] }); },
    queda: { ciudad: 'medellin' },
    antes: { ...LO_DE_BETO, radar_alerts: [] },
  },
  'activa la alerta': {
    hacer: (p) => { void p.activarAlerta(); }, queda: { alerta: 'bogota activa' }, antes: { ...LO_DE_BETO, radar_alerts: [] },
  },
  'guarda un inmueble': { hacer: (p) => { void p.corazon('banco', '5'); }, queda: { corazones: 'banco:5,banco:9' } },
  'quita un inmueble': { hacer: (p) => { void p.corazon('banco', '9'); }, queda: { corazones: '' } },
};
const SIN_CONFIRMAR = 'No pudimos confirmar si el cambio se guardó. En unos segundos verás cómo quedó.';
/** Por qué un cambio puede no saberse guardado. */
const SI_SE_GUARDO = 'la respuesta se pierde cuando ya estaba hecho';
const TROPIEZOS: Record<string, Contestar> = {
  'no hay red': () => { throw new TypeError('Failed to fetch'); },
  'el servidor no puede': () => new Response('<html>', { status: 502 }),
  'el servidor falla por dentro': () => Response.json({ error: 'Error interno del servidor' }, { status: 500 }),
  'nadie contesta': () => new Promise(() => {}),
  'algo por el camino contesta otra cosa': () => new Response('<html>Volvemos enseguida</html>'),
  [SI_SE_GUARDO]: async (url, opciones) => {
    await alRadar(url, opciones);
    throw new TypeError('Failed to fetch');
  },
};
const y = (lista: string, otra: string): string => [...lista.split(',').filter(Boolean), otra].sort().join();
for (const [que, { hacer, queda, antes = LO_DE_BETO }] of Object.entries(CAMBIOS)) {
  test(`si ${que}, queda en la cuenta y se ve`, async () => {
    const beto = crearCuenta(antes);
    const deseado = { ...beto.tiene(), ...queda };
    const envios: unknown[] = [];
    const p = await abrir(navegador(sesionDe(beto.id)), (url, opciones) => {
      if (opciones?.method) envios.push(opciones.keepalive);
      return alRadar(url, opciones);
    });

    hacer(p);
    await asentar();

    assert.deepEqual(beto.tiene(), deseado);
    assert.deepEqual(p.aLaVista(), deseado);
    assert.deepEqual(envios, [true], 'va de una vez, y llega aunque se cierre la pestaña nada más pulsar');
  });

  for (const [porque, tropiezo] of Object.entries(TROPIEZOS)) {
    test(`si ${que} y ${porque}, se dice, se enseña cómo quedó y se puede repetir`, async () => {
      const beto = crearCuenta(antes);
      const alAbrir = beto.tiene();
      const red = unaRed();
      const p = await abrir(navegador(sesionDe(beto.id)), red.contestar);

      red.estropear(tropiezo);
      hacer(p);
      await asentar();
      p.pasan(60_000);
      await asentar();
      assert.deepEqual(p.avisos, [SIN_CONFIRMAR]);
      assert.deepEqual(p.aLaVista(), alAbrir, 'mientras no se sepa, lo que había');

      red.arreglar();
      beto.cambiarDesdeElTelefono(({ radar_simulations = [], favorites = [] }) => ({
        radar_simulations: [...radar_simulations, simulacion('7')], favorites: [...favorites, { kind: 'portal', id: '7', at: DESDE }],
      }));
      p.pasan(20_000);
      await asentar();
      const conLoDelTelefono = (antesDeEso: ALaVista): ALaVista => ({
        ...antesDeEso, simulaciones: y(antesDeEso.simulaciones, 'banco:7 500'), corazones: y(antesDeEso.corazones, 'portal:7'),
      });
      const yaEstaba = porque === SI_SE_GUARDO;
      assert.deepEqual(p.aLaVista(), conLoDelTelefono({ ...alAbrir, ...(yaEstaba ? queda : {}) }));
      if (yaEstaba) return;

      hacer(p);
      await asentar();
      assert.deepEqual(beto.tiene(), conLoDelTelefono({ ...alAbrir, ...queda }), 'sin deshacer lo que se guardó entre tanto desde el teléfono');
      assert.equal(p.avisos.filter((aviso) => aviso === SIN_CONFIRMAR).length, 1);
    });
  }

  test(`si ${que} con la sesión caducada, se dice, y no queda nada suyo a la vista ni en el navegador`, async () => {
    const beto = crearCuenta(antes);
    const enLaCuenta = beto.tiene();
    const red = unaRed();
    const nav = navegador(sesionDe(beto.id));
    const p = await abrir(nav, red.contestar);

    red.estropear(sesionCaducada);
    hacer(p);
    await asentar();

    assert.deepEqual(p.avisos, ['Tu sesión expiró. Vuelve a entrar para seguir con tu cuenta.']);
    assert.deepEqual([p.aLaVista(), p.tarjeta(), p.lista()], [NADA, '', '']);
    assert.match(p.barra(), /Ingresar/);
    assert.deepEqual(nav.guardado(), { radar_cuenta_v1: JSON.stringify({ de: beto.id }) });
    assert.deepEqual(beto.tiene(), enLaCuenta);
    assert.equal(p.alAsistente(), 1, 'la conversación con el asistente también es suya');
  });
}

test('al caducar la sesión se cierra la ficha que enseña los números de su cuenta, y sigue abierta la que no', async () => {
  for (const [id, sigue] of [['9', false], ['5', true]] as const) {
    const beto = crearCuenta(LO_DE_BETO);
    const red = unaRed();
    const p = await abrir(navegador(sesionDe(beto.id)), red.contestar);
    p.abrirFicha(id);

    red.estropear(sesionCaducada);
    void p.corazon('banco', '1');
    await asentar();

    assert.equal(p.fichaAbierta(), sigue ? id : undefined);
  }
});

test('al caducar la sesión, de Guardados se pasa a Inicio, también cuando se descubre al abrirlo', async () => {
  for (const yaEstaba of [true, false]) {
    const beto = crearCuenta(LO_DE_BETO);
    const red = unaRed();
    const p = await abrir(navegador(sesionDe(beto.id)), red.contestar);
    if (yaEstaba) await p.verGuardados();

    red.estropear(sesionCaducada);
    void (yaEstaba ? p.corazon('banco', '9') : p.verGuardados());
    await asentar();

    assert.deepEqual([p.pestana(), p.hayGuardados()], ['home', false], yaEstaba ? 'ya estaba' : 'al abrirlo');
  }
});

test('cuando se sabe cómo quedó, también lo dice lo que estaba abierto', async () => {
  const beto = crearCuenta(LO_DE_BETO);
  const red = unaRed();
  const p = await abrir(navegador(sesionDe(beto.id)), red.contestar);
  red.estropear(TROPIEZOS[SI_SE_GUARDO]!);
  const calc = p.calculadora('5');
  calc.escribir(700);
  calc.guardar();
  await asentar();
  p.borrarSimulacion('banco:9');
  await asentar();
  assert.deepEqual([calc.boton(), p.lista().match(/Valor simulado \d+/g)], ['Guardar simulación', ['Valor simulado 500']]);

  red.arreglar();
  p.pasan(5_000);
  await asentar();

  assert.deepEqual([calc.boton(), p.lista().match(/Valor simulado \d+/g)], ['Simulación guardada ✓', ['Valor simulado 700']]);
  assert.match(p.tarjeta(), /Ver tu simulación guardada/);
});

test('lo que la cuenta rechaza se dice con su porqué y también se vuelve a mirar, si sigue dentro', async () => {
  for (const sigue of [true, false]) {
    const beto = crearCuenta({ ...LO_DE_BETO, radar_alerts: [] });
    const pedidas: string[] = [];
    const p = await abrir(navegador(sesionDe(beto.id)), (url, opciones) => { pedidas.push(url); return alRadar(url, opciones); });
    // Con la que se creó en otro aparato ya tiene la de su plan.
    beto.cambiarDesdeElTelefono(() => ({ radar_alerts: [alerta('cali')], radar_simulations: [], favorites: [] }));

    void p.activarAlerta();
    await asentar();
    assert.match(p.avisos.join(), /Tu plan permite una alerta/);
    if (!sigue) p.salir();
    const antes = pedidas.length;
    p.pasan(60_000);
    await asentar();

    assert.deepEqual(pedidas.slice(antes), sigue ? ['/api/favorites', '/api/account'] : []);
    if (sigue) assert.deepEqual(p.aLaVista(), { ...beto.tiene(), alerta: null }, 'la de Cali no es la de Mi Radar');
  }
});

test('varios cambios que no salen se comprueban juntos, una sola vez', async () => {
  const pedidas: string[] = [];
  const red = unaRed();
  const p = await abrir(navegador(sesionDe(crearCuenta(LO_DE_BETO).id)), (url, opciones) => { pedidas.push(url); return red.contestar(url, opciones); });
  red.estropear(TROPIEZOS['no hay red']!);
  ['5', '6', '7'].forEach((id) => { void p.corazon('banco', id); });
  await asentar();
  red.arreglar();
  const antes = pedidas.length;

  p.pasan(60_000);
  await asentar();

  assert.deepEqual(pedidas.slice(antes), ['/api/favorites', '/api/account']);
});

test('lo que la cuenta termina de guardar cuando ya se había mirado también acaba viéndose', async () => {
  const beto = crearCuenta(LO_DE_BETO);
  const pedidas: string[] = [];
  const red = unaRed();
  const p = await abrir(navegador(sesionDe(beto.id)), (url, opciones) => { pedidas.push(url); return red.contestar(url, opciones); });
  let elCambio: Parameters<Contestar> | undefined;
  red.estropear((...peticion) => { elCambio = peticion; throw new TypeError('Failed to fetch'); });
  p.guardarSimulacion('5', 700);
  await asentar();
  red.arreglar();
  const antes = pedidas.length;

  // A los 5, 25 y 85 segundos. El servidor puede tardar 120: tres llamadas a la base, de 40 como mucho.
  for (const espera of [5_000, 20_000, 60_000]) {
    p.pasan(espera);
    await asentar();
    assert.equal(p.aLaVista().simulaciones, 'banco:9 500', 'el servidor sigue con ello');
  }
  await alRadar(...elCambio!);
  for (let vuelta = 0; vuelta < 5; vuelta += 1) {
    p.pasan(60_000);
    await asentar();
  }

  assert.equal(p.aLaVista().simulaciones, 'banco:5 700,banco:9 500');
  assert.equal(pedidas.slice(antes).filter((url) => url === '/api/account').length, 4, 'y deja de mirar');
});

/** Guardados con el único inmueble de Beto a la vista, y las veces que se ha pedido la lista. */
async function enGuardados() {
  const beto = crearCuenta(LO_DE_BETO);
  const red = unaRed();
  let listas = 0;
  const p = await abrir(navegador(sesionDe(beto.id)), async (url, opciones) => {
    if (url !== '/api/favorites?full=1') return red.contestar(url, opciones);
    listas += 1;
    const datos = await (await alRadar(url, opciones)).json();
    return Response.json({ ...datos, properties: datos.favorites });
  });
  await p.verGuardados();
  assert.equal(p.guardados(), '9');
  return { beto, red, p, listas: () => listas };
}

test('en Guardados, si se quita uno y volver a ponerlo falla, deja de salir', async () => {
  const { red, p, listas } = await enGuardados();
  const { contestar, pendientes } = retenida();
  red.estropear(contestar);
  void p.corazon('banco', '9');
  void p.corazon('banco', '9');
  await asentar();
  red.estropear(TROPIEZOS['no hay red']!);
  await pendientes[0]!.soltar();

  assert.deepEqual([p.guardados(), p.aLaVista().corazones, p.avisos], ['Sin guardados aún', '', [SIN_CONFIRMAR]]);
  assert.equal(listas(), 2);
});

test('en Guardados, lo que se quitó sin saberse deja de salir cuando se sabe', async () => {
  const { red, p, listas } = await enGuardados();

  red.estropear(TROPIEZOS[SI_SE_GUARDO]!);
  void p.corazon('banco', '9');
  await asentar();
  assert.equal(p.guardados(), '9');
  red.arreglar();
  for (let vuelta = 0; vuelta < 3; vuelta += 1) {
    p.pasan(60_000);
    await asentar();
  }

  assert.equal(p.guardados(), 'Sin guardados aún');
  assert.equal(listas(), 2, 'y solo se vuelve a pedir si cambió');
});

test('una pestaña que llevaba tiempo abierta no deshace lo que se cambió en otra', async () => {
  const beto = crearCuenta(LO_DE_BETO);
  const nav = navegador(sesionDe(beto.id));
  const [vieja, otra] = [await abrir(nav), await abrir(nav)];

  otra.borrarSimulacion('banco:9');
  void otra.personalizar({ city: 'medellin', budget: '300', type: ['house'] });
  await asentar();
  vieja.guardarSimulacion('5', 700);
  await asentar();

  const enLaCuenta = { ...beto.tiene(), ciudad: 'medellin', simulaciones: 'banco:5 700', alerta: 'medellin activa' };
  assert.deepEqual(beto.tiene(), enLaCuenta);
  assert.deepEqual(vieja.aLaVista(), enLaCuenta);
});

test('dos respuestas que se cruzan dejan lo último, en la página y en el navegador', async () => {
  for (const pestanas of ['la misma pestaña', 'dos pestañas']) {
    const beto = crearCuenta(LO_DE_BETO);
    const nav = navegador(sesionDe(beto.id));
    const { contestar, pendientes } = retenida();
    const red = unaRed();
    const una = await abrir(nav, red.contestar);
    const otra = pestanas === 'dos pestañas' ? await abrir(nav, red.contestar) : una;
    red.estropear(contestar);

    una.guardarSimulacion('5', 700);
    await asentar();
    otra.borrarSimulacion('banco:9');
    await asentar();
    await pendientes[1]!.soltar();
    await pendientes[0]!.soltar();

    assert.equal(beto.tiene().simulaciones, 'banco:5 700');
    assert.deepEqual(otra.aLaVista(), beto.tiene(), pestanas);
    assert.deepEqual(nav.abrir('la aplicación').aLaVista().simulaciones, 'banco:5 700', 'ni la próxima vez');
  }
});

test('dos respuestas que se cruzan dejan lo último también con el navegador lleno, que no guarda la copia', async () => {
  const beto = crearCuenta(LO_DE_BETO);
  const nav = navegador(sesionDe(beto.id));
  const { contestar, pendientes } = retenida();
  const red = unaRed();
  const p = await abrir(nav, red.contestar);
  nav.llenar();
  red.estropear(contestar);

  p.guardarSimulacion('5', 700);
  await asentar();
  p.borrarSimulacion('banco:9');
  await asentar();
  await pendientes[1]!.soltar();
  await pendientes[0]!.soltar();

  assert.deepEqual(p.aLaVista(), beto.tiene());
});

test('una lectura que llega tarde no vuelve a enseñar lo que se borró en otra pestaña', async () => {
  const beto = crearCuenta(LO_DE_BETO);
  const nav = navegador(sesionDe(beto.id));
  const otra = await abrir(nav);
  const { contestar, pendientes } = retenida();
  const p = nav.abrir('la aplicación', contestar);
  void p.cargar();
  await asentar();
  await pendientes[0]!.soltar();
  assert.deepEqual(pendientes.map(({ url }) => url), ['/api/favorites', '/api/account']);

  otra.borrarSimulacion('banco:9');
  await asentar();
  await pendientes[1]!.soltar();

  assert.equal(p.aLaVista().simulaciones, '');
});

test('la copia del navegador no manda sobre la cuenta ni aunque diga ser más nueva', async () => {
  // Pasa si la base se recupera de una copia de seguridad.
  const beto = crearCuenta(LO_DE_BETO);
  const copia = { de: beto.id, updatedAt: '2027-06-01T00:00:00.000Z', preferences: miRadar('cali'), simulations: [], alerts: [] };
  const nav = navegador({ ...sesionDe(beto.id), radar_cuenta_v1: JSON.stringify(copia) });

  assert.deepEqual((await abrir(nav)).aLaVista(), beto.tiene());
  assert.equal(nav.abrir('la aplicación').aLaVista().ciudad, 'bogota', 'y tampoco la próxima vez');
});

test('la alerta que se borró en otro aparato no vuelve por cambiar Mi Radar, y la que está en pausa sigue en pausa', async () => {
  for (const [desdeElTelefono, queda] of [[[], null], [[alerta('bogota', false)], 'medellin en pausa']] as const) {
    const beto = crearCuenta(LO_DE_BETO);
    const p = await abrir(navegador(sesionDe(beto.id)));
    assert.match(p.tarjeta(), /Alerta semanal Activa\./);
    beto.cambiarDesdeElTelefono(() => ({ radar_alerts: [...desdeElTelefono] }));

    void p.personalizar({ city: 'medellin', budget: '300', type: [] });
    await asentar();

    assert.deepEqual([beto.tiene().alerta, p.aLaVista().alerta], [queda, queda]);
    assert.match(p.tarjeta(), queda ? /Alerta semanal En pausa/ : /Activar alerta/);
    assert.doesNotMatch(p.tarjeta(), /Alerta semanal Activa\./);
  }
});

test('cambiar Mi Radar cambia su alerta, y no la de otra búsqueda', async () => {
  const otras = [{ ...alerta('pasto'), id: 'alerta-2' }, { ...alerta('bogota'), id: 'alerta-3', type: ['house' as const] }];
  const laSuya = { ...alerta('bogota'), type: ['house', 'lot'] as RadarAlert['type'] };
  for (const [alertas, quedan] of [
    [[...otras, laSuya], 'bogota 900,medellin 300,pasto 900'],
    [otras, 'bogota 900,pasto 900'],
  ] as const) {
    const beto = crearCuenta({
      ...LO_DE_BETO, plan: 'pro', radar_preferences: { ...miRadar('Bogotá'), type: ['lot', 'house'] }, radar_alerts: [...alertas],
    });
    const p = await abrir(navegador(sesionDe(beto.id)));

    void p.personalizar({ city: 'medellin', budget: '300', type: ['house'] });
    await asentar();

    assert.equal(beto.alertas(), quedan);
    assert.deepEqual(p.avisos, ['Tu Radar quedó guardado en tu cuenta.']);
  }
});

test('sin alerta para Mi Radar se ofrece activarla, si cabe en su plan', async () => {
  const deOtraBusqueda: Guardado = { ...LO_DE_BETO, radar_alerts: [alerta('pasto')] };
  const conPlanPro = crearCuenta({ ...deOtraBusqueda, plan: 'pro' });
  const pro = await abrir(navegador(sesionDe(conPlanPro.id)));
  assert.match(pro.tarjeta(), /Activar alerta/);
  void pro.activarAlerta();
  await asentar();
  assert.equal(conPlanPro.alertas(), 'bogota 900,pasto 900');
  assert.match(pro.tarjeta(), /Alerta semanal Activa\./);

  const gratis = await abrir(navegador(sesionDe(crearCuenta(deOtraBusqueda).id)));
  assert.doesNotMatch(gratis.tarjeta(), /Alerta semanal Activa|Activar alerta/);
  assert.match(gratis.tarjeta(), /Ya usas en otras búsquedas las alertas de tu plan.*Administrar/);
});

test('con el navegador lleno lo que se guarda llega igual a la cuenta', async () => {
  const beto = crearCuenta(LO_DE_BETO);
  const nav = navegador({ ...sesionDe(beto.id), radar_onboarding_v1: '1' });
  nav.llenar();
  const p = await abrir(nav);
  assert.deepEqual(p.aLaVista(), beto.tiene());

  p.guardarSimulacion('5', 700);
  await asentar();

  assert.equal(beto.tiene().simulaciones, 'banco:5 700,banco:9 500');
  assert.deepEqual(p.aLaVista(), beto.tiene());
});

test('si en el navegador ya no cabe la cuenta, no se queda dentro la de otro día', async () => {
  const beto = crearCuenta(LO_DE_BETO);
  const nav = navegador(sesionDe(beto.id));
  const p = await abrir(nav);
  nav.llenar();

  p.guardarSimulacion('5', 700);
  await asentar();

  assert.deepEqual(nav.abrir('la aplicación').aLaVista(), NADA);
});

test('lo que no cabe en la cuenta se rechaza diciendo cómo hacer sitio', async () => {
  const favorites = Array.from({ length: 300 }, (_, n) => ({ kind: 'portal', id: `${n}-4444-4444-8444-444444444444`, at: DESDE }));
  const beto = crearCuenta({ ...LO_DE_BETO, favorites });
  const p = await abrir(navegador(sesionDe(beto.id)));
  const antes = p.aLaVista();

  p.guardarSimulacion('5', 700);
  await asentar();
  void p.corazon('banco', '5');
  await asentar();

  const llena = 'Tu cuenta está llena. Quita algún guardado o alguna simulación para añadir más.';
  assert.deepEqual(p.avisos, [llena, llena]);
  assert.deepEqual(p.aLaVista(), antes);
});

// ---------- Sin haber entrado ----------

test('las simulaciones de quien no ha entrado se quedan en este dispositivo, también las de otra pestaña', async () => {
  const nav = navegador({});
  const [una, otra] = [await abrir(nav), await abrir(nav)];

  const calc = una.calculadora('1');
  calc.escribir(100);
  calc.guardar();
  otra.guardarSimulacion('2', 200);
  await asentar();
  una.guardarSimulacion('3', 300);
  await asentar();

  const todas = 'banco:1 100,banco:2 200,banco:3 300';
  assert.equal(una.aLaVista().simulaciones, todas);
  assert.equal((await abrir(nav)).aLaVista().simulaciones, todas);
  assert.equal(una.avisos.at(-1), 'Simulación guardada en este dispositivo.');
  assert.match(calc.estado(), /Al entrar en tu cuenta, pasa a ella/);
});

test('sin haber entrado y con el navegador lleno, se dice que no cabe', async () => {
  const nav = navegador({ radar_onboarding_v1: '1' });
  const p = await abrir(nav);
  nav.llenar();

  p.guardarSimulacion('1', 100);
  await asentar();

  assert.deepEqual(p.avisos, ['No se pudo guardar en este dispositivo: no queda espacio en el navegador.']);
  assert.equal(p.aLaVista().simulaciones, '');
});

/** Un navegador donde alguien guardó estas dos sin haber entrado. */
async function conDosSimulaciones(): Promise<Navegador> {
  const nav = navegador({});
  const p = await abrir(nav);
  p.guardarSimulacion('9', 100);
  p.guardarSimulacion('1', 100);
  await asentar();
  return nav;
}

test('al entrar, las de este dispositivo pasan a la cuenta y no le cambian nada', async () => {
  const beto = crearCuenta(LO_DE_BETO);
  const nav = await conDosSimulaciones();

  nav.guardar(sesionDe(beto.id));
  const p = await abrir(nav);

  assert.equal(beto.tiene().simulaciones, 'banco:1 100,banco:9 500', 'si chocan, manda la cuenta');
  assert.deepEqual(p.aLaVista(), beto.tiene());
  assert.deepEqual(p.avisos, ['Las simulaciones que guardaste en este dispositivo ya están en tu cuenta.']);
  const escrituras = beto.escrituras();
  assert.deepEqual((await abrir(nav)).avisos, []);
  assert.equal(beto.escrituras(), escrituras, 'y solo pasan una vez');
});

test('si no se pudieron pasar se dice, siguen aquí, y pasan la próxima vez sin deshacer lo que cambió entre tanto', async () => {
  const contestaSinEllas: Contestar = (_, opciones) => alRadar('/api/account', { headers: opciones?.headers });
  for (const [porque, tropiezo] of Object.entries({ ...TROPIEZOS, 'la cuenta contesta sin ellas': contestaSinEllas })) {
    const beto = crearCuenta({ ...LO_DE_BETO, radar_simulations: [] });
    const nav = await conDosSimulaciones();
    nav.guardar(sesionDe(beto.id));
    const p = await abrir(nav, (url, opciones) => (url === '/api/account/sync' ? tropiezo : alRadar)(url, opciones));
    assert.equal(p.aLaVista().ciudad, 'bogota', 'la cuenta se ve sin esperarlas');
    p.pasan(60_000);
    await asentar();
    assert.deepEqual(p.avisos, ['No pudimos pasar a tu cuenta las simulaciones de este dispositivo. Lo intentaremos la próxima vez.'], porque);

    beto.cambiarDesdeElTelefono(({ radar_simulations = [] }) => ({
      radar_simulations: [...radar_simulations.filter(({ id }) => id !== '1'), simulacion('1', 777)],
    }));
    await abrir(nav);

    assert.equal(beto.tiene().simulaciones, 'banco:1 777,banco:9 100', porque);
  }
});

test('una que ya pasó sin que se supiera no vuelve después de borrarla', async () => {
  const beto = crearCuenta({});
  const nav = await conDosSimulaciones();
  nav.guardar(sesionDe(beto.id));
  const red = unaRed();
  red.estropear((url, opciones) => (url === '/api/account/sync' ? TROPIEZOS[SI_SE_GUARDO]! : alRadar)(url, opciones));
  const p = await abrir(nav, red.contestar);
  red.arreglar();

  p.guardarSimulacion('5', 700);
  await asentar();
  p.borrarSimulacion('banco:1');
  await asentar();
  await abrir(nav);

  assert.equal(beto.tiene().simulaciones, 'banco:5 700,banco:9 100');
});

test('una que ya pasó no vuelve aunque se borre desde el teléfono antes de saberse que había pasado', async () => {
  const beto = crearCuenta({});
  const nav = await conDosSimulaciones();
  nav.guardar(sesionDe(beto.id));
  const { contestar, pendientes } = retenida();
  const p = await abrir(nav, (url, opciones) => (url === '/api/account/sync' && !pendientes.length ? contestar : alRadar)(url, opciones));

  beto.cambiarDesdeElTelefono(({ radar_simulations = [] }) => ({ radar_simulations: radar_simulations.filter(({ id }) => id !== '1') }));
  p.guardarSimulacion('5', 700);
  await asentar();
  await pendientes[0]!.soltar();
  await abrir(nav);

  assert.equal(beto.tiene().simulaciones, 'banco:5 700,banco:9 100');
});

test('las de este dispositivo que la cuenta no entiende no se mandan ni se dan por guardadas', async () => {
  const deOtraEpoca = [{ kind: 'subasta' }, { key: 1 }, { id: 1 }, { base: '500' }, { base: null }, { base: 0 }];
  for (const cambio of deOtraEpoca) {
    const beto = crearCuenta({});
    const nav = navegador({ ...sesionDe(beto.id), radar_guest_simulations_v1: JSON.stringify([{ ...simulacion('1'), ...cambio }]) });

    const p = await abrir(nav);

    assert.equal(nav.guardado().radar_guest_simulations_v1, undefined, 'ni se vuelven a mirar en cada visita');
    assert.deepEqual([beto.tiene().simulaciones, beto.escrituras(), p.avisos], ['', 0, []], JSON.stringify(cambio));
  }
});

test('lo que se guardó antes de entrar y no pudo pasar espera a su dueño aunque cierre la sesión', async () => {
  for (const quienEntra of ['su dueño', 'otra persona']) {
    const [ana, beto] = [crearCuenta({}), crearCuenta(LO_DE_BETO)];
    const nav = await conDosSimulaciones();
    nav.guardar(sesionDe(ana.id));
    const p = await abrir(nav, (url, opciones) => (url === '/api/account/sync' ? TROPIEZOS['el servidor no puede']! : alRadar)(url, opciones));

    p.salir();
    assert.equal((await abrir(nav)).aLaVista().simulaciones, 'banco:1 100,banco:9 100', 'era la única copia');
    nav.guardar(sesionDe(quienEntra === 'su dueño' ? ana.id : beto.id, 2));
    await abrir(nav);

    assert.equal(ana.tiene().simulaciones, quienEntra === 'su dueño' ? 'banco:1 100,banco:9 100' : '');
    assert.equal(beto.tiene().simulaciones, 'banco:9 500');
  }
});

test('con el navegador lleno, las que no pudieron pasar también esperan a su dueño, y no son de quien entre después', async () => {
  for (const [como, quienEntra] of ['cierra la sesión', 'le caduca'].flatMap((una) => ['su dueño', 'otra persona'].map((quien) => [una, quien]))) {
    const [ana, beto] = [crearCuenta({}), crearCuenta(LO_DE_BETO)];
    const nav = await conDosSimulaciones();
    nav.guardar(sesionDe(ana.id));
    nav.llenar();
    const red = unaRed();
    red.estropear((url, opciones) => (url === '/api/account/sync' ? TROPIEZOS['el servidor no puede']! : alRadar)(url, opciones));
    const p = await abrir(nav, red.contestar);

    red.estropear(sesionCaducada);
    if (como === 'le caduca') await p.pedir('/api/account'); else p.salir();
    nav.hacerSitio();
    nav.guardar(sesionDe(quienEntra === 'su dueño' ? ana.id : beto.id, 2));
    await abrir(nav);

    assert.equal(ana.tiene().simulaciones, quienEntra === 'su dueño' ? 'banco:1 100,banco:9 100' : '', `${como}, entra ${quienEntra}`);
    assert.equal(beto.tiene().simulaciones, 'banco:9 500', `${como}, entra ${quienEntra}`);
  }
});

test('lo que se guarda sin entrar donde caducó una sesión es de su dueño, y no de quien entre después', async () => {
  for (const quienEntra of ['su dueño', 'otra persona']) {
    const [ana, beto] = [crearCuenta({}), crearCuenta(LO_DE_BETO)];
    const nav = navegador(sesionDe(ana.id));
    const red = unaRed();
    const p = await abrir(nav, red.contestar);
    red.estropear(sesionCaducada);
    await p.pedir('/api/account');
    const calc = p.calculadora('5');
    calc.escribir(700);
    calc.guardar();
    await asentar();
    assert.equal(p.aLaVista().simulaciones, 'banco:5 700');
    assert.match(calc.estado(), /Si entras con la misma cuenta de antes, pasa a ella/);

    nav.guardar(sesionDe(quienEntra === 'su dueño' ? ana.id : beto.id, 2));
    await abrir(nav);

    assert.equal(ana.tiene().simulaciones, quienEntra === 'su dueño' ? 'banco:5 700' : '');
    assert.equal(beto.tiene().simulaciones, 'banco:9 500');
  }
});

/** Ana tiene una simulación en su cuenta, le caduca la sesión y la cambia: se le dice que pasará a su cuenta. */
async function conUnaCambiadaAlCaducar() {
  const ana = crearCuenta({ radar_simulations: [{ ...simulacion('5', 300), savedAt: DESDE }] });
  const nav = navegador(sesionDe(ana.id));
  const red = unaRed();
  const p = await abrir(nav, red.contestar);
  red.estropear(sesionCaducada);
  await p.pedir('/api/account');
  p.guardarSimulacion('5', 280);
  await asentar();
  nav.guardar(sesionDe(ana.id, 2));
  return { ana, nav };
}

test('la que se cambió al caducar la sesión pasa a la cuenta, aunque allí estuviera con otros números', async () => {
  const { ana, nav } = await conUnaCambiadaAlCaducar();

  const p = await abrir(nav);

  assert.deepEqual([ana.tiene().simulaciones, p.aLaVista().simulaciones], ['banco:5 280', 'banco:5 280']);
  assert.deepEqual(p.avisos, ['Las simulaciones que guardaste en este dispositivo ya están en tu cuenta.']);
  assert.deepEqual((await abrir(nav)).avisos, [], 'y solo pasa una vez');
});

test('si después se cambió en otro aparato, vale la del otro aparato', async () => {
  const { ana, nav } = await conUnaCambiadaAlCaducar();
  ana.cambiarDesdeElTelefono(() => ({ radar_simulations: [{ ...simulacion('5', 250), savedAt: '2999-01-01T00:00:00.000Z' }] }));

  const p = await abrir(nav);

  assert.deepEqual([ana.tiene().simulaciones, p.aLaVista().simulaciones, p.avisos], ['banco:5 250', 'banco:5 250', []]);
});

test('si no pudo pasar y entre tanto se borra o se cambia en la cuenta, no vuelve la próxima vez', async () => {
  for (const [hacer, queda] of [
    [(p: Pestana) => p.borrarSimulacion('banco:5'), ''],
    [(p: Pestana) => p.guardarSimulacion('5', 200), 'banco:5 200'],
  ] as const) {
    const { ana, nav } = await conUnaCambiadaAlCaducar();
    const red = unaRed();
    red.estropear((url, opciones) => (url === '/api/account/sync' ? TROPIEZOS['el servidor no puede']! : alRadar)(url, opciones));
    const p = await abrir(nav, red.contestar);
    red.arreglar();

    hacer(p);
    await asentar();
    await abrir(nav);

    assert.equal(ana.tiene().simulaciones, queda);
  }
});

// ---------- Quién está delante ----------

test('la copia de una persona no se le enseña a la siguiente ni un momento', async () => {
  const [ana, beto] = [crearCuenta({ radar_preferences: miRadar('cali'), radar_simulations: [simulacion('1')] }), crearCuenta({})];
  const nav = navegador(sesionDe(ana.id));
  await abrir(nav);

  nav.guardar(sesionDe(beto.id));
  const p = nav.abrir('la aplicación', alRadar);

  assert.deepEqual(p.aLaVista(), NADA);
  void p.cargar();
  await asentar();
  assert.deepEqual(beto.tiene(), NADA);
});

test('si la cuenta contesta cuando ya no hay nadie, o hay otra persona, no deja aquí nada de su dueño', async () => {
  for (const quienSigue of ['nadie', 'otra persona']) {
    const beto = crearCuenta(LO_DE_BETO);
    const nav = navegador(sesionDe(beto.id));
    const { contestar, pendientes } = retenida();
    const red = unaRed();
    const p = await abrir(nav, red.contestar);
    red.estropear(contestar);
    p.guardarSimulacion('5', 700);
    await asentar();

    if (quienSigue === 'nadie') p.salir();
    else { nav.guardar(sesionDe('ana')); nav.abrir('la aplicación'); }
    const antes = nav.guardado();
    await pendientes[0]!.soltar();

    assert.deepEqual(nav.guardado(), antes, `sigue ${quienSigue}`);
  }
});

test('lo que se pulse en una pestaña que quedó de otra persona no es de quien venga después', async () => {
  const beto = crearCuenta(LO_DE_BETO);
  const enLaCuenta = beto.tiene();
  for (const loQuePaso of ['entró Beto', 'cerró la sesión en otra pestaña']) {
    const ana = crearCuenta({});
    const nav = navegador(sesionDe(ana.id));
    const [deAna, otra] = [await abrir(nav), await abrir(nav)];
    if (loQuePaso === 'entró Beto') nav.guardar(sesionDe(beto.id));
    else otra.salir();
    const antes = nav.guardado();

    deAna.guardarSimulacion('5', 700); // Se está volviendo a cargar, pero todavía responde.
    void deAna.corazon('banco', '5');
    await asentar();

    assert.ok(deAna.recargas() > 0);
    assert.deepEqual(nav.guardado(), antes, loQuePaso);
    assert.deepEqual([beto.tiene(), ana.tiene()], [enLaCuenta, NADA], loQuePaso);
  }
});

test('«Cerrar sesión» en una pestaña que quedó de otra persona no borra lo de quien entró después', async () => {
  const [ana, beto] = [crearCuenta({}), crearCuenta(LO_DE_BETO)];
  const nav = navegador(sesionDe(ana.id));
  const deAna = await abrir(nav);
  nav.guardar(sesionDe(beto.id));
  await abrir(nav);
  const antes = nav.guardado();

  deAna.salir();

  assert.deepEqual(nav.guardado(), antes);
});

test('en la demo, donde la sesión no dice de quién es, también se guarda y se recuerda', async () => {
  const ana = crearCuenta(LO_DE_BETO);
  const nav = navegador({ radar_token: 'demo-radar-crece:ana', radar_refresh: 'demo-radar-crece:ana' });
  const comoAna: Contestar = (url, opciones) => (
    alRadar(url, { ...opciones, headers: { ...opciones?.headers, Authorization: `Bearer ${sesionDe(ana.id).radar_token}` } })
  );
  const p = await abrir(nav, comoAna);

  p.guardarSimulacion('5', 700);
  await asentar();

  assert.equal(ana.tiene().simulaciones, 'banco:5 700,banco:9 500');
  assert.equal(nav.abrir('la aplicación').aLaVista().simulaciones, 'banco:5 700,banco:9 500');
});

// ---------- Los corazones ----------

test('un corazón que se toca mientras llega la lista se queda como se tocó', async () => {
  for (const loPrimero of ['la lista', 'el corazón']) {
    const beto = crearCuenta(LO_DE_BETO);
    const { contestar, pendientes } = retenida();
    const p = navegador(sesionDe(beto.id)).abrir('la aplicación', contestar);
    void p.cargar();
    await asentar();
    void p.corazon('banco', '5');
    await asentar();
    assert.deepEqual(pendientes.map(({ url }) => url), ['/api/favorites', '/api/favorites/toggle']);

    const [lista, corazon] = pendientes;
    await (loPrimero === 'la lista' ? lista! : corazon!).soltar();
    assert.match(p.aLaVista().corazones, /banco:5/);
    await (loPrimero === 'la lista' ? corazon! : lista!).soltar();

    assert.equal(p.aLaVista().corazones, 'banco:5,banco:9', `llega antes ${loPrimero}`);
    assert.equal(beto.tiene().corazones, 'banco:5,banco:9');
  }
});

test('una lista de guardados que se pidió antes no pisa a otra más nueva', async () => {
  const beto = crearCuenta({ ...LO_DE_BETO, favorites: [] });
  const { contestar, pendientes } = retenida();
  const p = navegador(sesionDe(beto.id)).abrir('la aplicación', contestar);
  void p.cargar();
  await asentar();
  beto.cambiarDesdeElTelefono(() => ({ favorites: LO_DE_BETO.favorites }));
  void p.verGuardados();
  await asentar();
  assert.deepEqual(pendientes.map(({ url }) => url), ['/api/favorites', '/api/favorites?full=1']);

  await pendientes[1]!.soltar();
  assert.equal(p.aLaVista().corazones, 'banco:9');
  await pendientes[0]!.soltar();

  assert.equal(p.aLaVista().corazones, 'banco:9');
});

test('si se arrepiente antes de que conteste, queda lo último que quiso', async () => {
  const beto = crearCuenta(LO_DE_BETO);
  const { contestar, pendientes } = retenida();
  const red = unaRed();
  const p = await abrir(navegador(sesionDe(beto.id)), red.contestar);
  red.estropear(contestar);

  void p.corazon('banco', '5');
  void p.corazon('banco', '5');
  await asentar();
  assert.equal(p.aLaVista().corazones, 'banco:9');
  assert.equal(pendientes.length, 1, 'el segundo espera: a la vez podrían llegar cambiados');
  await pendientes[0]!.soltar();
  assert.equal(p.aLaVista().corazones, 'banco:9', 'ni se enciende un momento');
  await pendientes[1]!.soltar();

  assert.deepEqual([beto.tiene().corazones, p.aLaVista().corazones, p.avisos], ['banco:9', 'banco:9', []]);
});

test('lo último que toca se manda siempre, aunque sea lo mismo que ya iba: entre tanto pudo cambiarse en otro aparato', async () => {
  const beto = crearCuenta(LO_DE_BETO);
  const { contestar, pendientes } = retenida();
  const red = unaRed();
  const p = await abrir(navegador(sesionDe(beto.id)), red.contestar);
  red.estropear(contestar);
  void p.corazon('banco', '9');
  await asentar();
  red.arreglar();
  beto.cambiarDesdeElTelefono(() => ({ favorites: LO_DE_BETO.favorites }));

  void p.corazon('banco', '9');
  void p.corazon('banco', '9');
  await pendientes[0]!.soltar();

  assert.deepEqual([beto.tiene().corazones, p.aLaVista().corazones, p.avisos], ['', '', []]);
});

test('si se arrepiente y el primer envío falla, también se manda lo último que quiso', async () => {
  for (const elSegundo of ['llega', 'también falla']) {
    const beto = crearCuenta(LO_DE_BETO);
    const { contestar, pendientes } = retenida();
    const red = unaRed();
    const p = await abrir(navegador(sesionDe(beto.id)), red.contestar);
    red.estropear(async (url, opciones) => { await contestar(url, opciones); return new Response('<html>', { status: 502 }); });

    void p.corazon('banco', '5');
    void p.corazon('banco', '5');
    await asentar();
    assert.equal(beto.tiene().corazones, 'banco:5,banco:9', 'el primero se guardó, aunque no se sepa');
    if (elSegundo === 'llega') red.arreglar(); else red.estropear(TROPIEZOS['no hay red']!);
    await pendientes[0]!.soltar();

    assert.equal(p.aLaVista().corazones, 'banco:9');
    assert.equal(beto.tiene().corazones, elSegundo === 'llega' ? 'banco:9' : 'banco:5,banco:9');
    assert.deepEqual(p.avisos, elSegundo === 'llega' ? [] : [SIN_CONFIRMAR]);
  }
});

test('si un envío falla y el siguiente sale, se vuelve a mirar: el que falló puede guardarse después', async () => {
  const beto = crearCuenta(LO_DE_BETO);
  const red = unaRed();
  const p = await abrir(navegador(sesionDe(beto.id)), red.contestar);
  let elPrimero: Parameters<Contestar> | undefined;
  let cortar = (_: Error): void => {};
  red.estropear((...peticion) => { elPrimero = peticion; return new Promise((_, fallar) => { cortar = fallar; }); });
  void p.corazon('banco', '5');
  void p.corazon('banco', '5');
  await asentar();
  red.arreglar();
  cortar(new TypeError('Failed to fetch'));
  await asentar();
  assert.deepEqual([p.aLaVista().corazones, p.avisos], ['banco:9', []], 'el segundo dice que no está');

  await alRadar(...elPrimero!);
  p.pasan(5_000);
  await asentar();

  assert.deepEqual([beto.tiene().corazones, p.aLaVista().corazones], ['banco:5,banco:9', 'banco:5,banco:9']);
});

test('si otra petición descubre que la sesión caducó, el corazón que iba no se manda otra vez ni lo tapa con otro aviso', async () => {
  const beto = crearCuenta(LO_DE_BETO);
  const red = unaRed();
  const p = await abrir(navegador(sesionDe(beto.id)), red.contestar);
  let envios = 0;
  let cortar = (_: Error): void => {};
  red.estropear((url, opciones) => {
    if (url !== '/api/favorites/toggle') return sesionCaducada(url, opciones);
    envios += 1;
    return new Promise((_, fallar) => { cortar = fallar; });
  });
  void p.corazon('banco', '5');
  void p.corazon('banco', '5');
  await p.pedir('/api/account');
  cortar(new TypeError('Failed to fetch'));
  await asentar();

  assert.deepEqual(p.avisos, ['Tu sesión expiró. Vuelve a entrar para seguir con tu cuenta.']);
  assert.deepEqual([envios, p.aLaVista()], [1, NADA]);
});

test('si la sesión caduca con un corazón tocado dos veces, se dice una sola vez y no se insiste', async () => {
  const beto = crearCuenta(LO_DE_BETO);
  const red = unaRed();
  const p = await abrir(navegador(sesionDe(beto.id)), red.contestar);
  let envios = 0;
  red.estropear((url, opciones) => { if (url === '/api/favorites/toggle') envios += 1; return sesionCaducada(url, opciones); });

  void p.corazon('banco', '5');
  void p.corazon('banco', '5');
  await asentar();

  assert.deepEqual(p.avisos, ['Tu sesión expiró. Vuelve a entrar para seguir con tu cuenta.']);
  assert.deepEqual([envios, p.aLaVista()], [1, NADA]);
});

test('si se arrepiente y cierra la pestaña antes de que conteste, también llega lo último que quiso', async () => {
  const beto = crearCuenta(LO_DE_BETO);
  const { contestar, pendientes } = retenida();
  const envios: unknown[] = [];
  const red = unaRed();
  const p = await abrir(navegador(sesionDe(beto.id)), red.contestar);
  red.estropear((url, opciones) => { envios.push(opciones?.keepalive); return contestar(url, opciones); });
  void p.corazon('banco', '5');
  void p.corazon('banco', '5');
  void p.corazon('banco', '9');
  await asentar();
  assert.equal(beto.tiene().corazones, 'banco:5', 'el arrepentimiento todavía no ha salido');

  p.suceso('pagehide', {});
  await asentar();
  assert.equal(beto.tiene().corazones, '');
  assert.deepEqual(envios, [true, true, true], 'y el que ya iba no se repite');

  // El navegador puede devolver la página tal como estaba.
  while (pendientes.length) await pendientes.shift()!.soltar();
  assert.deepEqual([beto.tiene().corazones, p.aLaVista().corazones, p.avisos], ['', '', []]);
});

test('quitar un corazón que ya se quitó en otro aparato no lo vuelve a poner', async () => {
  const beto = crearCuenta(LO_DE_BETO);
  const p = await abrir(navegador(sesionDe(beto.id)));
  beto.cambiarDesdeElTelefono(() => ({ favorites: [] }));

  await p.corazon('banco', '9');

  assert.deepEqual([beto.tiene().corazones, p.aLaVista().corazones], ['', '']);
});

// ---------- La calculadora y la lista ----------

test('la calculadora solo dice «guardada» de los números que lo están', async () => {
  const beto = crearCuenta({});
  const { contestar, pendientes } = retenida();
  const red = unaRed();
  const p = await abrir(navegador(sesionDe(beto.id)), red.contestar);
  red.estropear(contestar);
  const calc = p.calculadora('5');
  calc.escribir(700);
  assert.equal(calc.boton(), 'Guardar simulación');

  calc.guardar();
  calc.guardar();
  await asentar();
  assert.deepEqual([calc.boton(), calc.estado(), p.avisos], ['Guardando…', '', []]);
  calc.escribir(800);
  assert.equal(calc.boton(), 'Guardando…');
  assert.equal(pendientes.length, 1, 'el segundo toque no manda otra');
  await pendientes[0]!.soltar();
  assert.equal(calc.boton(), 'Actualizar simulación', 'los números cambiaron por el camino');
  assert.deepEqual(p.avisos, ['Simulación guardada en tu cuenta.']);

  calc.escribir(700);
  assert.equal(calc.boton(), 'Simulación guardada ✓');
  assert.match(calc.estado(), /en tu cuenta/);
  calc.escribirArriendo(3);
  assert.equal(calc.boton(), 'Actualizar simulación');
});

test('la ficha se abre con la administración que se guardó, aunque fuera cero', async () => {
  for (const [guardada, sale] of [[{ monthlyAdmin: 0 }, '$0'], [{ monthlyAdmin: 120_000 }, '$120.000'], [{}, '$380.000']] as const) {
    const p = await abrir(navegador(sesionDe(crearCuenta({ radar_simulations: [{ ...simulacion('5'), ...guardada }] }).id)));

    assert.equal(p.administracion('5', 380_000), sale);
    assert.equal(p.administracion('6', 380_000), '$380.000', 'sin simulación, la del anuncio');
  }
});

test('si no se pudo guardar, la calculadora vuelve a ofrecerlo', async () => {
  const red = unaRed();
  const p = await abrir(navegador(sesionDe(crearCuenta({}).id)), red.contestar);
  red.estropear(TROPIEZOS['no hay red']!);
  const calc = p.calculadora('5');
  calc.escribir(700);

  calc.guardar();
  await asentar();

  assert.deepEqual([calc.boton(), calc.estado()], ['Guardar simulación', '']);
});

test('la lista dice cuál se está borrando, y no se repinta encima de lo que se haya abierto después', async () => {
  const beto = crearCuenta({ radar_simulations: [simulacion('1'), simulacion('2')] });
  const { contestar, pendientes } = retenida();
  const red = unaRed();
  const p = await abrir(navegador(sesionDe(beto.id)), red.contestar);
  red.estropear(contestar);

  p.borrarSimulacion('banco:1');
  p.borrarSimulacion('banco:1');
  p.borrarSimulacion('banco:2');
  await asentar();
  assert.equal(p.lista().match(/Borrando…/g)?.length, 2);
  assert.equal(pendientes.length, 2, 'el segundo toque no manda otra');
  await pendientes[0]!.soltar();
  assert.equal(p.lista().match(/Borrando…/g)?.length, 1, 'la otra sigue en camino');
  assert.ok(p.alTeclado() > 0, 'el botón que tenía el foco ya no está: el teclado sigue en la ventana');

  p.abrirOtraCosa('La ficha de otro inmueble');
  await pendientes[1]!.soltar();
  assert.equal(p.lista(), 'La ficha de otro inmueble');
  p.abrirLista();
  assert.match(p.lista(), /Todavía no has guardado ninguna/);
});

// ---------- Mi Radar ----------

test('mientras se guarda, Mi Radar lo dice y no se puede pulsar dos veces', async () => {
  const beto = crearCuenta({ ...LO_DE_BETO, radar_alerts: [] });
  const { contestar, pendientes } = retenida();
  const red = unaRed();
  const p = await abrir(navegador(sesionDe(beto.id)), red.contestar);
  red.estropear(contestar);

  void p.activarAlerta();
  assert.match(p.tarjeta(), /Activando…/);
  void p.activarAlerta();
  await asentar();
  assert.equal(pendientes.length, 1);
  await pendientes[0]!.soltar();
  assert.match(p.tarjeta(), /Alerta semanal Activa\..*Administrar/);
  assert.deepEqual(p.avisos, ['Alerta semanal guardada en tu cuenta.']);

  void p.personalizar({ city: 'medellin', budget: '300', type: [] });
  assert.match(p.tarjeta(), /Guardando…/);
  void p.guardarMiRadar();
  p.dejarDePersonalizar();
  await asentar();
  assert.equal(pendientes.length, 2);
  await pendientes[1]!.soltar();
  assert.match(p.tarjeta(), /medellin/);
  assert.deepEqual(p.avisos.slice(1), ['Tu Radar quedó guardado en tu cuenta.']);
});

test('Mi Radar se aplica al quedar guardado, y solo si se sigue en Portales', async () => {
  for (const [seccion, busquedas] of [['portal', 1], ['bancos', 0]] as const) {
    const { contestar, pendientes } = retenida();
    const red = unaRed();
    const p = await abrir(navegador(sesionDe(crearCuenta({}).id)), red.contestar);
    red.estropear(contestar);

    void p.personalizar({ city: 'medellin', budget: '300', type: [] });
    p.irA(seccion);
    await asentar();
    assert.equal(p.busquedas(), 0);
    await pendientes[0]!.soltar();

    assert.equal(p.busquedas(), busquedas, seccion);
  }
});

test('si Mi Radar no se pudo guardar, sigue abierto con lo elegido', async () => {
  const beto = crearCuenta(LO_DE_BETO);
  const red = unaRed();
  const p = await abrir(navegador(sesionDe(beto.id)), red.contestar);
  red.estropear(TROPIEZOS['el servidor no puede']!);

  void p.personalizar({ city: 'medellin', budget: '300', type: ['house'] });
  await asentar();
  assert.match(p.tarjeta(), /Paso 3 de 3.*Guardar y ver resultados/);
  assert.equal(p.busquedas(), 0);

  red.arreglar();
  void p.guardarMiRadar();
  await asentar();
  assert.deepEqual([beto.tiene().ciudad, p.aLaVista().ciudad], ['medellin', 'medellin']);
});

test('la cuenta que llega con «Personalizar» abierto no lo vuelve a pintar', async () => {
  const beto = crearCuenta(LO_DE_BETO);
  const nav = navegador(sesionDe(beto.id));
  await abrir(nav);
  beto.cambiarDesdeElTelefono(() => ({ radar_preferences: miRadar('cali') }));
  const { contestar, pendientes } = retenida();
  const p = nav.abrir('la aplicación', contestar);
  p.pintarMiRadar();
  void p.cargar();
  await asentar();
  p.empezarAPersonalizar();
  const antes = p.pintadas();

  while (pendientes.length) await pendientes.shift()!.soltar();
  assert.equal(p.pintadas(), antes, 'se perdería el foco de lo que se está eligiendo');

  p.dejarDePersonalizar();
  assert.match(p.tarjeta(), /cali/, 'al cerrarlo se ve lo que trajo la cuenta');
});

// ---------- Al entrar ----------

test('la bienvenida sale una vez, también si lo de este dispositivo no pudo pasar', async () => {
  for (const tropiezo of [alRadar, TROPIEZOS['el servidor no puede']!]) {
    const nav = await conDosSimulaciones();
    nav.guardar(sesionDe(crearCuenta({}).id));
    const p = await abrir(nav, (url, opciones) => (url === '/api/account/sync' ? tropiezo : alRadar)(url, opciones));

    p.guardarSimulacion('5', 700);
    await asentar();

    assert.equal(p.bienvenidas(), 1);
  }
});

test('la cuenta que no carga se vuelve a pedir, y mientras se ve lo último que se supo de ella', async () => {
  const beto = crearCuenta(LO_DE_BETO);
  const nav = navegador(sesionDe(beto.id));
  await abrir(nav);
  const red = unaRed();
  red.estropear((url, opciones) => (url === '/api/account' ? TROPIEZOS['el servidor no puede']! : alRadar)(url, opciones));

  const p = await abrir(nav, red.contestar);
  assert.deepEqual(p.aLaVista(), beto.tiene());
  assert.deepEqual(p.avisos, ['No pudimos cargar tu cuenta. Lo intentamos de nuevo en unos segundos.']);

  beto.cambiarDesdeElTelefono(() => ({ radar_preferences: miRadar('cali') }));
  red.arreglar();
  p.pasan(5_000);
  await asentar();
  assert.equal(p.aLaVista().ciudad, 'cali');
  assert.deepEqual([p.bienvenidas(), p.avisos.length], [1, 1]);
});

test('una lista de guardados que no se entiende no apaga los corazones', async () => {
  const red = unaRed();
  const p = await abrir(navegador(sesionDe(crearCuenta(LO_DE_BETO).id)), red.contestar);

  red.estropear(TROPIEZOS['algo por el camino contesta otra cosa']!);
  void p.cargar();
  await asentar();

  assert.equal(p.aLaVista().corazones, 'banco:9');
  assert.deepEqual(p.avisos, ['No pudimos cargar tu cuenta. Lo intentamos de nuevo en unos segundos.']);
});

test('lo que quedó a medias en el navegador no impide abrir el Radar', async () => {
  const beto = crearCuenta(LO_DE_BETO);
  for (const cosa of [null, 5, 'x', {}, [null], [{}], [5]]) {
    for (const guardado of [
      { radar_cuenta_v1: JSON.stringify({ de: beto.id, preferences: cosa, simulations: cosa, alerts: cosa }) },
      { radar_cuenta_v1: JSON.stringify(cosa) },
      { radar_guest_simulations_v1: JSON.stringify(cosa) },
    ]) {
      const p = await abrir(navegador({ ...sesionDe(beto.id), ...guardado }));
      assert.deepEqual([p.aLaVista(), p.avisos], [beto.tiene(), []], JSON.stringify(guardado));
    }
    const sinEntrar = await abrir(navegador({ radar_guest_simulations_v1: JSON.stringify(cosa) }));
    assert.deepEqual(sinEntrar.aLaVista(), NADA);
  }
});

test('una cuenta que llega sin sus listas se enseña igual', async () => {
  const p = await abrir(navegador(sesionDe('ana')), () => Response.json({ ok: true, account: { plan: 'free' } }));

  assert.deepEqual(p.aLaVista(), NADA);
  assert.equal(p.bienvenidas(), 1);
});
