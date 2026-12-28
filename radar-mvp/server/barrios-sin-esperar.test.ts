/**
 * La lista de barrios ayuda a acotar, pero buscar no puede depender de ella.
 *
 * La búsqueda iba detrás: al recargar con una ciudad puesta, si la lista tardaba la pantalla
 * se quedaba en «Preparando el portal…», y si se caía no salía de ahí nunca.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  abrirPanel, alLlegar, conBarrios, conListado, enCamino, nunca, paginaDeError,
} from './demo/panel-de-prueba.js';

const ENLACE_CON_BARRIO = '?tab=portal&city=medellin&zone=laureles';

/** Portales, a la vista y sin nada elegido. */
async function enPortales(barrios?: (ciudad: string) => Response | Promise<Response>) {
  const p = await abrirPanel({ barrios });
  await p.ir('portal');
  return p;
}

test('un enlace con ciudad y barrio se busca tal cual, sin esperar a la lista', async () => {
  const p = await abrirPanel({ barrios: nunca });
  await p.abrirEnlace(ENLACE_CON_BARRIO);
  assert.deepEqual(p.busquedas, ['tab=portal&city=medellin&zone=laureles']);
  assert.equal(p.barrio.options[0].textContent, 'Cargando…');
});

test('al llegar la lista se conserva el barrio, y si ya lo quitaron no vuelve', async () => {
  const p = await abrirPanel();
  await p.abrirEnlace(ENLACE_CON_BARRIO);
  await alLlegar();
  assert.deepEqual([p.barrio.value, p.barrio.options.length, p.barrio.disabled], ['laureles', 3, false]);

  const barrios = enCamino();
  const otra = await abrirPanel({ barrios: () => barrios.respuesta });
  await otra.abrirEnlace(ENLACE_CON_BARRIO);
  otra.cambiar('f-zone', '');
  await barrios.soltar(conBarrios('belen', 'laureles'));
  assert.equal(otra.barrio.seLee, 'Todos los barrios');
  assert.equal(otra.busquedas.at(-1), 'tab=portal&city=medellin');
});

test('sin ciudad no hay barrios que ofrecer, y al quitarla se va el que hubiera', async () => {
  const p = await abrirPanel();
  await p.abrirEnlace(ENLACE_CON_BARRIO);
  p.elegirCiudad('');
  assert.deepEqual([p.barrio.seLee, p.barrio.disabled], ['Elige una ciudad primero', true]);
  assert.equal(p.busquedas.at(-1), 'tab=portal');
});

test('al cambiar de ciudad, el barrio de la anterior se quita al momento', async () => {
  const p = await abrirPanel({ barrios: nunca });
  await p.abrirEnlace(ENLACE_CON_BARRIO);
  p.elegirCiudad('cali');
  // Con él puesto se buscaba «Laureles» en Cali, y salía «Sin resultados».
  assert.equal(p.busquedas.at(-1), 'tab=portal&city=cali');
});

test('los barrios de una ciudad que ya no está puesta no se pintan', async () => {
  const deMedellin = enCamino();
  const p = await enPortales((ciudad) => (ciudad === 'cali' ? conBarrios('granada') : deMedellin.respuesta));
  p.elegirCiudad('medellin');
  p.elegirCiudad('cali');
  await deMedellin.soltar(conBarrios('laureles'));
  assert.deepEqual(p.barrio.options.map((o) => o.value), ['', 'granada']);
});

test('si la lista se cae lo dice, y la búsqueda siguiente la vuelve a pedir', async () => {
  let caida = true;
  const p = await enPortales(() => (caida ? paginaDeError() : conBarrios('belen', 'laureles')));
  p.elegirCiudad('medellin');
  await alLlegar();
  assert.deepEqual([p.barrio.seLee, p.barrio.disabled], ['No disponibles', true]);

  caida = false;
  p.cambiar('f-order', 'recent');
  await alLlegar();
  assert.deepEqual([p.barrio.options.length, p.barrio.disabled], [3, false]);
  p.cambiar('f-order', 'precio_desc');
  assert.deepEqual(p.listasPedidas, ['portal', 'portal/medellin', 'portal/medellin'], 'con la lista puesta no hay nada que pedir');
});

test('aunque la lista se caiga, el barrio que venía en el enlace se puede quitar', async () => {
  const p = await abrirPanel({ barrios: paginaDeError });
  await p.abrirEnlace(ENLACE_CON_BARRIO);
  await alLlegar();
  assert.deepEqual([p.barrio.value, p.barrio.disabled], ['laureles', false]);
});

test('buscar en otra ciudad desde la caja solo pide los barrios de la nueva', async () => {
  const p = await abrirPanel();
  await p.abrirEnlace('?tab=bancos&city=medellin');
  // De Bancos se trae Medellín, y encima el asistente pide Cali.
  await p.buscar({ fuente: 'portal', ciudad: 'Cali' });
  assert.deepEqual(p.listasPedidas.filter((l) => l.includes('/')), ['portal/cali']);
});

test('buscar otra vez en la misma ciudad conserva el barrio, y en otra lo quita', async () => {
  const p = await abrirPanel();
  await p.abrirEnlace(ENLACE_CON_BARRIO);
  await p.buscar({ fuente: 'portal', ciudad: 'Medellín', tipo: 'house' });
  assert.equal(p.busquedas.at(-1), 'tab=portal&city=medellin&zone=laureles&type=house');
  await p.buscar({ fuente: 'portal', ciudad: 'Cali' });
  assert.equal(p.busquedas.at(-1), 'tab=portal&city=cali&type=house');
});

test('al entrar en Portales con una ciudad ya elegida se ofrecen sus barrios, pedidos una vez', async () => {
  const p = await abrirPanel();
  for (let vez = 0; vez < 2; vez += 1) {
    await p.ir('bancos');
    p.elegirCiudad('medellin');
    await p.ir('portal');
    await alLlegar();
    // Desde Bancos no viaja ningún barrio, y el desplegable se quedaba en «Elige una ciudad primero».
    assert.equal(p.barrio.options.length, 3);
  }
  assert.deepEqual(p.listasPedidas.filter((l) => l.includes('/')), ['portal/medellin']);
});

test('una ciudad sin barrios se vuelve a preguntar cuando se vuelve a elegir', async () => {
  let hay: string[] = [];
  const p = await enPortales(() => conBarrios(...hay));
  p.elegirCiudad('medellin');
  await alLlegar();
  assert.equal(p.barrio.seLee, 'Sin barrios en esta ciudad');
  hay = ['laureles'];
  p.elegirCiudad('');
  p.elegirCiudad('medellin');
  await alLlegar();
  assert.equal(p.barrio.options.length, 2);
});

test('al saberse que la cuenta es gratuita no vuelve el barrio que se acababa de quitar', async () => {
  const listado = enCamino();
  const p = await abrirPanel({
    plan: 'free', barrios: nunca, listado: (busqueda) => (busqueda.includes('zone=') ? undefined : listado.respuesta),
  });
  await p.abrirEnlace(ENLACE_CON_BARRIO);
  p.cambiar('f-zone', '');
  await listado.soltar(conListado('free'));
  assert.ok(p.controles.includes('f-zone'), 'el panel tiene que seguir teniendo barrio');
  assert.equal(p.puesto, 'tab=portal&city=medellin');
});
