/**
 * Manda la última sección que se pidió.
 *
 * Cada una espera sus listas, y con la base lenta da tiempo a pedir otra. La que se quedó atrás
 * seguía: ponía su ciudad en el panel nuevo y buscaba con ella, y si sus listas fallaban lo
 * borraba y enseñaba el país entero.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { abrirPanel, alLlegar, conCiudades, enCamino, paginaDeError } from './demo/panel-de-prueba.js';

const listasDeBancos = { 'con sus listas': () => conCiudades('medellin'), 'con un fallo': paginaDeError };
for (const [como, respuesta] of Object.entries(listasDeBancos)) {
  test(`una sección que llega tarde ${como} no toca la que se pidió después`, async () => {
    const bancos = enCamino();
    const p = await abrirPanel({ seccion: (fuente) => (fuente === 'bancos' ? bancos.respuesta : conCiudades('medellin', 'cali')) });
    await p.abrirEnlace('?tab=portal&city=medellin');
    void p.web.activarPestana('bancos');
    await p.web.activarPestana('portal');
    p.elegirCiudad('cali');
    const antes = p.busquedas.length;

    await bancos.soltar(respuesta());
    assert.equal(p.ciudad.value, 'cali');
    assert.ok(p.controles.includes('f-zone'), 'el panel de Portales tiene que seguir siendo el suyo');
    assert.equal(p.busquedas.length, antes, 'nadie pidió otra búsqueda');
  });
}

test('lo elegido acompaña aunque la sección de en medio no llegue a salir', async () => {
  const bancos = enCamino();
  const p = await abrirPanel({ seccion: (fuente) => (fuente === 'bancos' ? bancos.respuesta : conCiudades('medellin', 'cali')) });
  await p.abrirEnlace('?tab=portal&city=medellin');
  void p.web.activarPestana('bancos');
  await p.web.activarPestana('remates');
  await bancos.soltar(conCiudades('medellin'));
  assert.deepEqual(p.busquedas, ['tab=portal&city=medellin', 'tab=remates&city=medellin']);
});

test('lo elegido acompaña aunque los filtros de la sección de en medio fallen', async () => {
  const p = await abrirPanel({ seccion: (fuente) => (fuente === 'bancos' ? paginaDeError() : conCiudades('medellin')) });
  await p.abrirEnlace('?tab=portal&city=medellin');
  await p.web.activarPestana('bancos');
  assert.deepEqual(p.controles, [], 'los de Bancos no llegaron a salir');
  await p.web.activarPestana('remates');
  assert.equal(p.busquedas.at(-1), 'tab=remates&city=medellin');
});

test('un enlace que no llegó a abrirse también acompaña', async () => {
  const portal = enCamino();
  const p = await abrirPanel({ seccion: (fuente) => (fuente === 'portal' ? portal.respuesta : conCiudades('medellin')) });
  void p.abrirEnlace('?tab=portal&city=medellin');
  await p.web.activarPestana('bancos');
  await portal.soltar(conCiudades('medellin'));
  assert.deepEqual(p.busquedas, ['tab=bancos&city=medellin']);
  assert.deepEqual(p.direcciones.at(-1), { busqueda: 'tab=bancos&city=medellin', pasoNuevo: true });
});

test('de un enlace que no llegó a abrirse no se trae el banco, que es otro en cada sección', async () => {
  const remates = enCamino();
  const deBancos = { cities: ['medellin'], types: [], banks: [{ source: 'aval', count: 1 }, { source: 'bbva', count: 1 }] };
  const p = await abrirPanel({ seccion: (fuente) => (fuente === 'remates' ? remates.respuesta : Response.json(deBancos)) });
  void p.abrirEnlace('?tab=remates&city=medellin&bank=Bancolombia');
  await p.web.activarPestana('bancos');
  assert.deepEqual(p.busquedas, ['tab=bancos&city=medellin']);
});

test('«Atrás» no se trae la ciudad elegida después en otra sección, ni repite lo que ya se ve', async () => {
  const p = await abrirPanel();
  await p.abrirEnlace('?tab=portal');
  await p.web.activarPestana('bancos');
  p.elegirCiudad('cali');
  await p.volverA('?tab=portal');
  assert.deepEqual(p.busquedas, ['tab=portal', 'tab=bancos', 'tab=bancos&city=cali', 'tab=portal']);
  // El enlace «Saltar a los resultados» también deja un paso, y volver de él no cambia nada.
  await p.volverA('?tab=portal');
  assert.equal(p.busquedas.length, 4);
});

test('«Atrás» dos veces seguidas deja la búsqueda de la segunda', async () => {
  const [bancos, portal] = [enCamino(), enCamino()];
  const lentas: Record<string, Promise<Response>> = { bancos: bancos.respuesta, portal: portal.respuesta };
  const p = await abrirPanel({ seccion: (fuente) => lentas[fuente] ?? conCiudades('bogota') });
  await p.abrirEnlace('?tab=remates&city=bogota');
  await p.volverA('?tab=bancos&city=cali');
  await p.volverA('?tab=portal&city=medellin');
  await bancos.soltar(conCiudades('cali'));
  await portal.soltar(conCiudades('medellin'));
  assert.deepEqual(p.busquedas, ['tab=remates&city=bogota', 'tab=portal&city=medellin']);
  assert.ok(p.direcciones.every(({ pasoNuevo }) => !pasoNuevo), 'volver atrás no puede dejar pasos nuevos');
});

test('«Atrás» hasta la sección que aún no ha salido deja la búsqueda de ese paso', async () => {
  const bancos = enCamino();
  const listas = [bancos.respuesta];
  const p = await abrirPanel({ seccion: (fuente) => (fuente === 'bancos' && listas.shift()) || conCiudades('medellin') });
  await p.abrirEnlace('?tab=portal&city=medellin');
  void p.web.activarPestana('bancos');
  await p.volverA('?tab=bancos');
  await bancos.soltar(conCiudades('medellin'));
  assert.equal(p.web.buscado(), 'tab=bancos', 'esa dirección no llevaba ciudad');
});

test('«Limpiar» antes de que salgan los filtros no deja nada puesto ni borra lo que se elija después', async () => {
  const [primera, segunda] = [enCamino(), enCamino()];
  const listas = [primera.respuesta, segunda.respuesta];
  const p = await abrirPanel({ seccion: () => listas.shift() ?? conCiudades() });
  void p.abrirEnlace('?tab=portal&city=medellin');
  void p.limpiar();
  await segunda.soltar(conCiudades('medellin', 'cali'));
  assert.equal(p.ciudad.value, '');

  p.elegirCiudad('cali');
  await primera.soltar(conCiudades('medellin', 'cali'));
  assert.equal(p.web.buscado(), 'tab=portal&city=cali');
});

test('«Limpiar» con los filtros a la vista los vacía sin volver a pedir las listas', async () => {
  let pedidas = 0;
  const p = await abrirPanel({ seccion: () => { pedidas += 1; return conCiudades('medellin'); } });
  await p.abrirEnlace('?tab=bancos&city=currumani&priceMax=300');
  await p.limpiar();
  assert.equal(p.busquedas.at(-1), 'tab=bancos');
  assert.equal(pedidas, 1);
  assert.deepEqual(p.ciudad.options.map((o) => o.value), ['', 'medellin'], 'la que solo venía en el enlace ya no se ofrece');

  p.elegirCiudad('medellin');
  assert.equal(p.busquedas.at(-1), 'tab=bancos&city=medellin', 'los filtros tienen que seguir buscando');
});

const radar = { complete: true, city: 'cali', budget: '500', type: [] } as const;

test('«Aplicar preferencias» antes de que salgan los filtros busca con ellas', async () => {
  const [primera, segunda] = [enCamino(), enCamino()];
  const listas = [primera.respuesta, segunda.respuesta];
  const p = await abrirPanel({ radar: { ...radar, type: [] }, seccion: () => listas.shift() ?? conCiudades() });
  void p.abrirEnlace('?tab=portal&city=medellin');
  void p.web.aplicarRadar();
  await primera.soltar(conCiudades('medellin', 'cali'));
  await segunda.soltar(conCiudades('medellin', 'cali'));
  // Se buscaba en todo el país, y al salir los filtros seguían siendo los del enlace.
  assert.deepEqual(p.busquedas, ['tab=portal&city=cali&priceMax=500']);
});

test('«Limpiar» antes de que salgan los filtros tampoco deja puesto el Radar guardado', async () => {
  const p = await abrirPanel({ radar: { ...radar, type: [] } });
  void p.web.activarPestana('portal');
  await p.limpiar();
  assert.deepEqual(p.busquedas, ['tab=portal']);
});

test('lo que se escribía al cambiar de sección se busca una vez, en la nueva', async () => {
  const bancos = enCamino();
  const p = await abrirPanel({ seccion: (fuente) => (fuente === 'bancos' ? bancos.respuesta : conCiudades('medellin')) });
  await p.abrirEnlace('?tab=portal&city=medellin');
  p.cambiar('f-priceMax', '300');
  void p.web.activarPestana('bancos');
  await p.dejarDeEscribir();
  await bancos.soltar(conCiudades('medellin'));
  assert.deepEqual(p.busquedas, ['tab=portal&city=medellin', 'tab=bancos&city=medellin&priceMax=300']);
});

test('«Mis fichas» de un enlace se pone al saberse el plan', async () => {
  const p = await abrirPanel({ plan: 'free' });
  await p.abrirEnlace('?tab=portal&mias=1');
  await alLlegar();
  assert.deepEqual(p.busquedas, ['tab=portal', 'tab=portal&mias=1']);
});

test('«Mis fichas» no cae en la sección a la que se pasó antes de saberse el plan', async () => {
  const primero = enCamino();
  const p = await abrirPanel({ plan: 'free', listado: (busqueda) => (busqueda === 'tab=portal' ? primero.respuesta : undefined) });
  void p.abrirEnlace('?tab=portal&mias=1');
  await alLlegar();
  await p.web.activarPestana('bancos');
  await alLlegar();
  assert.ok(p.controles.includes('f-desbloqueadas'));
  assert.deepEqual(p.busquedas, ['tab=portal', 'tab=bancos']);
});

test('«Limpiar» también se lleva «Mis fichas», aunque todavía no se haya podido poner', async () => {
  const rearme = enCamino();
  const listas = [conCiudades('medellin'), rearme.respuesta];
  const p = await abrirPanel({ plan: 'free', seccion: () => listas.shift() ?? conCiudades('medellin') });
  await p.abrirEnlace('?tab=portal&mias=1');
  await p.limpiar();
  await rearme.soltar(conCiudades('medellin'));
  assert.deepEqual(p.busquedas, ['tab=portal', 'tab=portal']);
});

test('lo que se busca desde la caja manda, y lo que ella no ofrece se conserva', async () => {
  const p = await abrirPanel();
  await p.abrirEnlace('?tab=portal&city=medellin&beds=3');
  await p.buscar({ fuente: 'banco', ciudad: 'Cali' });
  assert.equal(p.busquedas.at(-1), 'tab=bancos&city=cali&beds=3');
});

test('buscar en todas las fuentes una ciudad que los bancos no tienen la deja puesta', async () => {
  const p = await abrirPanel({ seccion: (fuente) => (fuente === 'bancos' ? conCiudades('medellin') : conCiudades('medellin', 'calarca')) });
  const { ok } = await p.buscar({ ciudad: 'Calarcá' });
  // El panel ofrecía las ciudades de Bancos: sin esa opción se buscaba en todo el país.
  assert.deepEqual(p.busquedas, ['tab=todas&city=calarca']);
  assert.equal(ok, true);
});

test('si se pasa a otra sección, al asistente no se le da el total de esa', async () => {
  const bancos = enCamino();
  // La primera lista es la de la caja de búsqueda, y la segunda, la del panel.
  const listas = [conCiudades('medellin'), bancos.respuesta];
  const p = await abrirPanel({ seccion: (fuente) => (fuente === 'bancos' && listas.shift()) || conCiudades('medellin') });
  const encargo = p.buscar({ fuente: 'banco', ciudad: 'Medellín' });
  await alLlegar();
  await p.web.activarPestana('portal');
  await bancos.soltar(conCiudades('medellin'));
  assert.deepEqual(p.busquedas, ['tab=portal&city=medellin']);
  assert.equal((await encargo).ok, false);
});

const guardadosTarde = {
  llegan: () => Response.json({ properties: [], favorites: [] }),
  fallan: paginaDeError,
};
for (const [como, respuesta] of Object.entries(guardadosTarde)) {
  test(`los guardados que ${como} tarde no tapan la sección a la que se pasó`, async () => {
    const guardados = enCamino();
    const p = await abrirPanel({ guardados: () => guardados.respuesta });
    void p.web.activarPestana('guardados');
    await alLlegar();
    await p.web.activarPestana('bancos');
    const antes = p.resultado;
    await guardados.soltar(respuesta());
    assert.match(antes, /resultado/);
    assert.equal(p.resultado, antes);
  });
}
