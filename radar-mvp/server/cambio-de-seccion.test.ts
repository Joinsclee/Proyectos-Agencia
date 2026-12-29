/**
 * Lo elegido se queda puesto, y manda lo último que se pide.
 *
 * Los filtros esperaban a sus listas. Con la base lenta daba tiempo a cambiar de sección, volver
 * atrás, limpiar o buscar otra cosa, y mientras tanto lo elegido no tenía dónde quedarse: se
 * perdía, o volvía a aparecer después. Ahora salen al momento y las listas llegan cuando llegan.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  abrirPanel, alLlegar, conCiudades, conListado, enCamino, nunca, paginaDeError,
} from './demo/panel-de-prueba.js';

const radar = (city: string) => ({ complete: true as const, city, budget: '500', type: [] });

test('los filtros salen al momento, y buscar no espera a sus listas', async () => {
  const p = await abrirPanel({ seccion: nunca });
  void p.ir('portal');
  assert.deepEqual(p.controles, [
    'f-order', 'f-city', 'f-type', 'f-opp', 'f-zone', 'f-priceMin', 'f-priceMax',
    'f-areaMin', 'f-areaMax', 'f-bedroomsMin', 'f-stratumMin', 'f-stratumMax', 'f-desbloqueadas',
  ]);
  assert.deepEqual([p.ciudad.seLee, p.ciudad.disabled], ['Cargando…', true]);
  await alLlegar();
  assert.match(p.resultado, /inmueble/);
});

test('cada sección ofrece lo suyo al llegar sus listas', async () => {
  const deBancos = { cities: ['cali'], types: ['house'], banks: [{ source: 'aval', count: 9 }, { source: 'bbva', count: 4 }] };
  const p = await abrirPanel({ seccion: (fuente) => (fuente === 'bancos' ? Response.json(deBancos) : conCiudades('yopal')) });
  const seOfrece = (id: string) => p.lista(id).options.map((o) => o.textContent);

  await p.ir('bancos');
  assert.deepEqual(seOfrece('f-city'), ['Todas las ciudades', 'Cali']);
  assert.deepEqual(seOfrece('f-type'), ['Todos los tipos', 'house']);
  assert.deepEqual(seOfrece('f-bank'), ['Todos los bancos', 'aval (9)', 'bbva (4)']);

  await p.ir('remates');
  assert.deepEqual(seOfrece('f-city'), ['Todas las ciudades', 'Yopal']);
  assert.deepEqual(seOfrece('f-bank'), ['Todos los demandantes', 'Solo bancos (todos)', 'Banco de ejemplo (3)']);
});

test('al volver a Bancos, cada banco dice las fichas que tiene ahora', async () => {
  let fichas = 6;
  const p = await abrirPanel({
    seccion: () => Response.json({ cities: ['cali'], types: ['house'], banks: [{ source: 'bbva', count: fichas }] }),
  });
  await p.ir('bancos');
  await p.ir('portal');
  fichas = 2;
  await p.ir('bancos');
  // Decía «bbva (6)» y al elegirlo salían dos.
  assert.equal(p.lista('f-bank').options.at(-1)?.textContent, 'bbva (2)');

  // Las de Portales no llevan cifras: con las que ya se tienen basta.
  await p.ir('portal');
  assert.deepEqual(p.listasPedidas, ['bancos', 'portal', 'bancos']);
});

test('lo que llega tarde de una visita a Bancos no estropea la lista de la siguiente', async () => {
  const tarde = { 'un error': paginaDeError(), 'una lista vacía': Response.json({}) };
  for (const [que, respuesta] of Object.entries(tarde)) {
    const primera = enCamino();
    let visitas = 0;
    const p = await abrirPanel({
      seccion: (fuente) => (fuente === 'bancos' && (visitas += 1) === 1 ? primera.respuesta : conCiudades('cali')),
    });
    void p.ir('bancos');
    await p.ir('portal');
    await p.ir('bancos');
    await primera.soltar(respuesta);

    await p.limpiar();
    assert.deepEqual(p.listasPedidas, ['bancos', 'portal', 'bancos'], que);
  }
});

test('si las listas se caen lo dicen, lo demás sigue filtrando y la búsqueda siguiente las recupera', async () => {
  let caida = true;
  const p = await abrirPanel({ seccion: () => (caida ? paginaDeError() : conCiudades('medellin')) });
  await p.ir('bancos');
  await alLlegar();
  assert.deepEqual([p.ciudad.seLee, p.ciudad.disabled], ['No disponibles', true]);

  caida = false;
  p.cambiar('f-priceMax', '300');
  await p.dejarDeEscribir();
  assert.equal(p.busquedas.at(-1), 'tab=bancos&priceMax=300');
  assert.deepEqual([p.ciudad.seLee, p.ciudad.options.length, p.ciudad.disabled], ['Todas las ciudades', 2, false]);
});

test('lo que traía el enlace se puede quitar aunque su lista no llegue', async () => {
  const p = await abrirPanel({ seccion: nunca });
  void p.abrirEnlace('?tab=portal&city=medellin');
  assert.deepEqual([p.ciudad.seLee, p.ciudad.disabled], ['Medellín', false]);
  p.elegirCiudad('');
  assert.equal(p.busquedas.at(-1), 'tab=portal');
});

const listasDeBancos = { 'con sus listas': () => conCiudades('medellin'), 'con un fallo': paginaDeError };
for (const [como, respuesta] of Object.entries(listasDeBancos)) {
  test(`una sección que llega tarde ${como} no toca la que se pidió después`, async () => {
    const bancos = enCamino();
    const p = await abrirPanel({ seccion: (fuente) => (fuente === 'bancos' ? bancos.respuesta : conCiudades('medellin', 'cali')) });
    await p.abrirEnlace('?tab=portal&city=medellin');
    void p.ir('bancos');
    await p.ir('portal');
    p.elegirCiudad('cali');
    const antes = p.busquedas.length;

    await bancos.soltar(respuesta());
    assert.equal(p.ciudad.value, 'cali');
    assert.ok(p.controles.includes('f-zone'), 'el panel de Portales tiene que seguir siendo el suyo');
    assert.equal(p.busquedas.length, antes, 'nadie pidió otra búsqueda');
  });
}

const listasEnMedio = { 'no llegan': nunca, fallan: paginaDeError };
for (const [como, respuesta] of Object.entries(listasEnMedio)) {
  test(`lo elegido acompaña aunque las listas de la sección de en medio ${como}`, async () => {
    const p = await abrirPanel({ seccion: (fuente) => (fuente === 'bancos' ? respuesta() : conCiudades('medellin')) });
    await p.abrirEnlace('?tab=portal&city=medellin&beds=3');
    void p.ir('bancos');
    await alLlegar();
    await p.ir('portal');
    assert.deepEqual(p.busquedas, [
      'tab=portal&city=medellin&beds=3', 'tab=bancos&city=medellin&beds=3', 'tab=portal&city=medellin&beds=3',
    ]);
  });
}

test('un enlace se busca al momento, y a la sección siguiente no le lleva el banco, que allí es otro', async () => {
  const p = await abrirPanel({ seccion: nunca, listado: nunca });
  void p.abrirEnlace('?tab=remates&city=medellin&bank=Bancolombia');
  void p.ir('bancos');
  assert.deepEqual(p.busquedas, ['tab=remates&city=medellin&bank=Bancolombia', 'tab=bancos&city=medellin']);
  assert.deepEqual(p.direcciones.at(-1), { busqueda: 'tab=bancos&city=medellin', pasoNuevo: true });
});

test('la dirección dice lo elegido aunque el listado no haya llegado', async () => {
  const p = await abrirPanel({ listado: nunca });
  void p.abrirEnlace('?tab=portal&city=medellin');
  await alLlegar();
  p.elegirCiudad('cali');
  // Se quedaba en Medellín: al recargar, o al mandar el enlace, se buscaba otra ciudad.
  assert.deepEqual(p.direcciones.at(-1), { busqueda: 'tab=portal&city=cali', pasoNuevo: false });
});

test('«Atrás» no se trae la ciudad elegida después en otra sección, ni repite lo que ya se ve', async () => {
  const p = await abrirPanel();
  await p.abrirEnlace('?tab=portal');
  await p.ir('bancos');
  p.elegirCiudad('cali');
  await p.volverA('?tab=portal');
  assert.deepEqual(p.busquedas, ['tab=portal', 'tab=bancos', 'tab=bancos&city=cali', 'tab=portal']);
  // El enlace «Saltar a los resultados» también deja un paso, y volver de él no cambia nada.
  await p.volverA('?tab=portal');
  assert.equal(p.busquedas.length, 4);
});

test('«Atrás» dos veces seguidas deja la búsqueda de la segunda', async () => {
  const deBancos = enCamino();
  const p = await abrirPanel({
    seccion: nunca, listado: (busqueda) => (busqueda === 'tab=bancos&city=cali' ? deBancos.respuesta : undefined),
  });
  void p.abrirEnlace('?tab=remates&city=bogota');
  await p.volverA('?tab=bancos&city=cali');
  await p.volverA('?tab=portal&city=medellin&page=2');
  await deBancos.soltar(conListado('pro', 0));
  assert.equal(p.busquedas.at(-1), 'tab=portal&city=medellin&page=2');
  assert.equal(p.puesto, 'tab=portal&city=medellin&page=2');
  assert.match(p.resultado, /inmueble/, 'el listado de Bancos, que venía vacío, se pintó encima');
  assert.ok(p.direcciones.every(({ pasoNuevo }) => !pasoNuevo), 'volver atrás no puede dejar pasos nuevos');
});

test('«Limpiar» vacía los filtros al momento, sin pedir otra vez las listas ni sumar un paso', async () => {
  const p = await abrirPanel();
  await p.abrirEnlace('?tab=bancos&city=currumani&priceMax=300');
  await p.limpiar();
  assert.equal(p.busquedas.at(-1), 'tab=bancos');
  // Un paso nuevo borra «Adelante».
  assert.deepEqual(p.direcciones.at(-1), { busqueda: 'tab=bancos', pasoNuevo: false });
  assert.deepEqual(p.listasPedidas, ['bancos']);
  assert.ok(!p.ciudad.options.some((o) => o.value === 'currumani'), 'la que solo venía en el enlace ya no se ofrece');

  p.elegirCiudad('medellin');
  assert.equal(p.busquedas.at(-1), 'tab=bancos&city=medellin', 'los filtros tienen que seguir buscando');
});

test('«Limpiar» antes de que lleguen las listas no deja nada puesto ni borra lo que se elija después', async () => {
  const listas = enCamino();
  const p = await abrirPanel({ seccion: () => listas.respuesta });
  void p.abrirEnlace('?tab=portal&city=medellin');
  await p.limpiar();
  assert.equal(p.puesto, 'tab=portal');
  assert.ok(p.direcciones.every(({ pasoNuevo }) => !pasoNuevo), 'un paso nuevo borra «Adelante»');

  p.cambiar('f-bedroomsMin', '3');
  await listas.soltar(conCiudades('medellin'));
  assert.equal(p.puesto, 'tab=portal&beds=3');
});

test('lo que se escribía al cambiar de sección o limpiar se busca una vez', async () => {
  const p = await abrirPanel();
  await p.abrirEnlace('?tab=portal&city=medellin');
  p.cambiar('f-priceMax', '300');
  await p.ir('bancos');
  await p.dejarDeEscribir();
  p.cambiar('f-priceMin', '100');
  await p.limpiar();
  await p.dejarDeEscribir();
  assert.deepEqual(p.busquedas, ['tab=portal&city=medellin', 'tab=bancos&city=medellin&priceMax=300', 'tab=bancos']);
});

test('Mi Radar se pone solo la primera vez que se entra en Portales, y lo que ya se había elegido manda', async () => {
  const p = await abrirPanel({ radar: radar('cali') });
  await p.ir('bancos');
  p.elegirCiudad('medellin');
  await p.ir('portal');
  assert.equal(p.busquedas.at(-1), 'tab=portal&city=medellin&priceMax=500');
  await p.limpiar();
  await p.ir('bancos');
  await p.ir('portal');
  assert.equal(p.busquedas.at(-1), 'tab=portal');
});

test('un enlace se busca tal cual: Mi Radar no le añade su ciudad ni su presupuesto', async () => {
  const p = await abrirPanel({ radar: radar('cali') });
  await p.abrirEnlace('?tab=portal&beds=3');
  assert.deepEqual(p.busquedas, ['tab=portal&beds=3']);
});

test('«Aplicar preferencias» no quita lo que Mi Radar no dice, aunque falten las listas', async () => {
  const p = await abrirPanel({ radar: radar('cali'), seccion: nunca });
  void p.abrirEnlace('?tab=portal&city=medellin&beds=3');
  void p.aplicarRadar();
  await alLlegar();
  assert.equal(p.busquedas.at(-1), 'tab=portal&city=cali&priceMax=500&beds=3');
});

test('«Aplicar preferencias» quita el tipo que hubiera puesto si Mi Radar trae varios o le vale cualquiera', async () => {
  // Buscando lotes, dejaba «Lote» con la ciudad y el presupuesto de otra cosa: «Sin resultados».
  for (const type of [['house', 'apartment'], []]) {
    const p = await abrirPanel({ radar: { ...radar('cali'), type } });
    await p.abrirEnlace('?tab=portal&type=lot');
    await p.aplicarRadar();
    assert.equal(p.busquedas.at(-1), 'tab=portal&city=cali&priceMax=500');
  }
});

test('Mi Radar no vuelve solo después de haberlo aplicado y limpiado', async () => {
  const p = await abrirPanel({ radar: radar('cali'), seccion: nunca });
  void p.abrirEnlace('?tab=portal');
  void p.aplicarRadar();
  void p.ir('bancos');
  await p.limpiar();
  void p.ir('portal');
  await alLlegar();
  assert.equal(p.busquedas.at(-1), 'tab=portal');
});

test('«Personalizar en 3 pasos» trae puesta su ciudad y ofrece las grandes, y las demás cuando llegan', async () => {
  const listas = enCamino();
  const p = await abrirPanel({ radar: radar('pereira'), seccion: () => listas.respuesta });
  const [ciudad, grandes] = [p.lista('setup-city'), ['bogota', 'medellin', 'cali', 'barranquilla', 'cartagena']];
  const ofrece = () => ciudad.options.map((o) => o.value);
  void p.ir('portal');
  p.personalizar();
  // Mientras no llegaba la lista se cambiaba por Bogotá sin decirlo.
  assert.equal(ciudad.seLee, 'Pereira');
  assert.deepEqual(ofrece().sort(), [...grandes, 'pereira'].sort());

  await listas.soltar(conCiudades('tunja', 'cali'));
  assert.equal(ciudad.seLee, 'Pereira');
  assert.deepEqual(ofrece().sort(), [...grandes, 'pereira', 'tunja'].sort());

  // Tras «Limpiar» el panel ya no la tiene: solo la sabe Mi Radar.
  await p.limpiar();
  p.personalizar();
  assert.equal(ciudad.seLee, 'Pereira');
});

test('las ciudades vecinas son siempre las de la ciudad elegida, y solo se ofrecen en Portales', async () => {
  const p = await abrirPanel({ listado: nunca });
  void p.abrirEnlace('?tab=portal&city=medellin');
  assert.deepEqual(p.vecinas, ['envigado']);
  await alLlegar();
  p.elegirCiudad('cali');
  assert.deepEqual(p.vecinas, ['yumbo'], 'mientras se busca en Cali seguían las de Medellín');
  void p.ir('guardados');
  assert.deepEqual(p.vecinas, [], 'en Guardados se quedaban, y pulsarlas no hacía nada');
});

test('pulsar una ciudad vecina busca en ella, sin el barrio de la otra', async () => {
  const p = await abrirPanel();
  await p.abrirEnlace('?tab=portal&city=medellin&zone=laureles&beds=3');
  p.pulsarVecina('envigado');
  assert.equal(p.busquedas.at(-1), 'tab=portal&city=envigado&beds=3');
});

test('«Mis fichas» de un enlace se busca a la primera, y se ve al saberse que la cuenta es gratuita', async () => {
  const listado = enCamino();
  const p = await abrirPanel({ listado: () => listado.respuesta });
  void p.abrirEnlace('?tab=portal&mias=1');
  assert.equal(p.misFichasALaVista, false);
  await listado.soltar(conListado('free'));
  assert.equal(p.misFichasALaVista, true);
  assert.deepEqual(p.busquedas, ['tab=portal&mias=1']);
  await p.ir('bancos');
  assert.equal(p.busquedas.at(-1), 'tab=bancos&mias=1', 'acompaña como lo demás');
});

test('«Mis fichas» se quita, también de la dirección, si la cuenta ya no es gratuita', async () => {
  let plan = 'free';
  const p = await abrirPanel({ listado: () => conListado(plan) });
  await p.abrirEnlace('?tab=portal&city=cali&mias=1');
  plan = 'pro';
  p.cambiar('f-order', 'recent');
  await alLlegar();
  // El servidor ya no lo atiende: se veían todas con el filtro puesto.
  assert.equal(p.misFichasALaVista, false);
  assert.equal(p.puesto, 'tab=portal&order=recent&city=cali');
  assert.deepEqual(p.direcciones.at(-1), { busqueda: 'tab=portal&order=recent&city=cali', pasoNuevo: false });
});

test('al saberse el plan no se pierde lo elegido, aunque las listas se hayan caído', async () => {
  const p = await abrirPanel({ plan: 'free', seccion: paginaDeError });
  await p.abrirEnlace('?tab=portal&city=medellin&beds=3');
  await alLlegar();
  assert.equal(p.puesto, 'tab=portal&city=medellin&beds=3');
  assert.deepEqual(p.busquedas, ['tab=portal&city=medellin&beds=3']);
});

test('lo que se busca desde la caja manda, y lo que ella no ofrece se conserva', async () => {
  const p = await abrirPanel();
  await p.abrirEnlace('?tab=portal&city=medellin&beds=3');
  await p.buscar({ fuente: 'banco', ciudad: 'Cali' });
  assert.equal(p.busquedas.at(-1), 'tab=bancos&city=cali&beds=3');
});

test('una búsqueda del asistente sale sin esperar a ninguna lista, y acompaña a la sección siguiente', async () => {
  const p = await abrirPanel({ seccion: nunca });
  await p.abrirPortada();
  // Calarcá no está entre las ciudades de los bancos: se buscaba en todo el país.
  const encargo = p.buscar({ ciudad: 'Calarcá', tipo: 'house' });
  await alLlegar();
  assert.deepEqual(p.busquedas, ['tab=todas&city=calarca&type=house']);
  assert.equal((await encargo).ok, true);
  void p.ir('bancos');
  assert.equal(p.busquedas.at(-1), 'tab=bancos&city=calarca&type=house');
});

test('lo que el asistente no dice se queda como estaba, aunque la caja no tenga sus listas', async () => {
  const p = await abrirPanel({ seccion: nunca });
  await p.abrirPortada();
  void p.abrirEnlace('?tab=bancos&city=medellin');
  void p.buscar({ tipo: 'house' });
  await alLlegar();
  assert.equal(p.busquedas.at(-1), 'tab=bancos&city=medellin&type=house');
});

const despues = {
  'se pasa a otra sección': (p: Awaited<ReturnType<typeof abrirPanel>>) => p.ir('portal'),
  'se elige otra ciudad': (p: Awaited<ReturnType<typeof abrirPanel>>) => { p.elegirCiudad('cali'); return alLlegar(); },
};
for (const [que, hacer] of Object.entries(despues)) {
  test(`si ${que} antes de que salga lo del asistente, no se le da ese total ni se pisa`, async () => {
    const encargada = enCamino();
    const p = await abrirPanel({
      listado: (busqueda) => (busqueda === 'tab=bancos&city=medellin' ? encargada.respuesta : undefined),
    });
    await p.ir('bancos');
    const encargo = p.buscar({ fuente: 'banco', ciudad: 'Medellín' });
    await alLlegar();
    await hacer(p);
    const [puesto, busquedas] = [p.puesto, p.busquedas.length];
    await encargada.soltar(conListado('pro', 84));
    assert.equal((await encargo).ok, false);
    assert.deepEqual([p.puesto, p.busquedas.length], [puesto, busquedas]);
  });
}

test('la caja de la portada ofrece lo de la fuente elegida y conserva la ciudad', async () => {
  const p = await abrirPanel({ seccion: (fuente) => (fuente === 'todas' ? conCiudades('calarca', 'cali') : conCiudades('cali')) });
  await p.abrirPortada();
  await alLlegar();
  p.cambiar('b-city', 'calarca');
  p.cambiar('b-fuente', 'bancos');
  await alLlegar();
  assert.deepEqual(p.listasPedidas, ['todas', 'bancos']);
  assert.deepEqual(p.lista('b-city').options.map((o) => o.value), ['', 'cali', 'calarca']);
  // Se cambiaba por «Todas las ciudades» y se buscaba en el país entero.
  assert.equal(p.lista('b-city').seLee, 'Calarcá');
});

const guardadosTarde = {
  llegan: () => Response.json({ properties: [], favorites: [] }),
  fallan: paginaDeError,
};
for (const [como, respuesta] of Object.entries(guardadosTarde)) {
  test(`los guardados que ${como} tarde no tapan la sección a la que se pasó`, async () => {
    const guardados = enCamino();
    const p = await abrirPanel({ guardados: () => guardados.respuesta });
    void p.ir('guardados');
    await alLlegar();
    await p.ir('bancos');
    const antes = p.resultado;
    await guardados.soltar(respuesta());
    assert.match(antes, /inmueble/);
    assert.equal(p.resultado, antes);
  });
}

const listadoTarde = { llega: conListado, falla: paginaDeError };
for (const [como, respuesta] of Object.entries(listadoTarde)) {
  test(`un listado que ${como} tarde no tapa los guardados`, async () => {
    const listado = enCamino();
    const p = await abrirPanel({ listado: () => listado.respuesta, guardados: guardadosTarde.llegan });
    void p.ir('bancos');
    await p.ir('guardados');
    await listado.soltar(respuesta());
    assert.equal(p.resultado, '0 guardados');
  });
}

test('todo lo que se pide tiene un plazo: con la base muda, nada se queda esperando para siempre', async () => {
  const p = await abrirPanel({ guardados: guardadosTarde.llegan });
  await p.abrirPortada();
  for (const seccion of ['portal', 'bancos', 'remates', 'guardados']) await p.ir(seccion);
  await p.buscar({ fuente: 'portal', ciudad: 'Cali' });
  assert.deepEqual(p.sinPlazo, []);
});
