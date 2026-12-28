/**
 * La lista de barrios ayuda a acotar, pero buscar no puede depender de ella.
 *
 * La búsqueda iba detrás: al recargar con una ciudad puesta, si la lista tardaba la pantalla
 * se quedaba en «Preparando el portal…», y si se caía no salía de ahí nunca.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { abrirPanel, alLlegar, conBarrios, conCiudades, enCamino, paginaDeError } from './demo/panel-de-prueba.js';

const nunca = () => new Promise<Response>(() => {});

/** Portales con sus filtros ya a la vista. */
async function filtrosDePortales(barrios: (ciudad: string) => Response | Promise<Response>) {
  const p = await abrirPanel({ barrios });
  await p.web.activarPestana('portal');
  return p;
}

const enlaceConBarrio = { filtros: { city: 'medellin', zone: 'laureles' } };

test('un enlace con ciudad y barrio se busca tal cual, sin esperar a la lista', async () => {
  const p = await filtrosDePortales(nunca);
  p.web.aplicarEstadoDeLaUrl(enlaceConBarrio);
  p.web.traerBarrios();
  // Sin `await`: es lo que lee la búsqueda, que sale en la línea siguiente.
  assert.deepEqual([p.ciudad.value, p.barrio.value], ['medellin', 'laureles']);
  assert.equal(p.barrio.options[0].textContent, 'Cargando barrios…');
});

test('al llegar la lista se conserva el barrio, y si ya lo quitaron no vuelve', async () => {
  const p = await filtrosDePortales(() => conBarrios('belen', 'laureles'));
  p.web.aplicarEstadoDeLaUrl(enlaceConBarrio);
  p.web.traerBarrios();
  await alLlegar();
  assert.deepEqual([p.barrio.value, p.barrio.options.length, p.barrio.disabled], ['laureles', 3, false]);

  const otra = await filtrosDePortales(() => conBarrios('belen', 'laureles'));
  otra.web.aplicarEstadoDeLaUrl(enlaceConBarrio);
  otra.web.traerBarrios();
  otra.barrio.value = '';
  await alLlegar();
  assert.equal(otra.barrio.seLee, 'Todos los barrios');
});

test('al cambiar de ciudad, el barrio de la anterior se quita al momento', async () => {
  const p = await filtrosDePortales(nunca);
  p.web.aplicarEstadoDeLaUrl(enlaceConBarrio);
  p.elegirCiudad('cali');
  // Con él puesto se buscaba «Laureles» en Cali, y salía «Sin resultados».
  assert.equal(p.barrio.value, '');
});

test('los barrios de una ciudad que ya no está puesta no se pintan', async () => {
  const deMedellin = enCamino();
  const p = await filtrosDePortales((ciudad) => (ciudad === 'cali' ? conBarrios('granada') : deMedellin.respuesta));
  p.elegirCiudad('medellin');
  p.elegirCiudad('cali');
  await deMedellin.soltar(conBarrios('laureles'));
  assert.deepEqual(p.barrio.options.map((o) => o.value), ['', 'granada']);
});

test('si la lista se cae lo dice, y la búsqueda siguiente la vuelve a pedir', async () => {
  let caida = true;
  const p = await filtrosDePortales(() => (caida ? paginaDeError() : conBarrios('belen', 'laureles')));
  p.elegirCiudad('medellin');
  await alLlegar();
  assert.deepEqual([p.barrio.seLee, p.barrio.disabled], ['Barrios no disponibles', true]);

  caida = false;
  p.web.traerBarrios();
  await alLlegar();
  assert.deepEqual([p.barrio.options.length, p.barrio.disabled], [3, false]);
  p.web.traerBarrios();
  assert.deepEqual(p.barriosPedidos, ['medellin', 'medellin'], 'con la lista puesta no hay nada que pedir');
});

test('aunque la lista se caiga, el barrio que venía en el enlace se puede quitar', async () => {
  const p = await filtrosDePortales(paginaDeError);
  p.web.aplicarEstadoDeLaUrl(enlaceConBarrio);
  p.web.traerBarrios();
  await alLlegar();
  assert.deepEqual([p.barrio.value, p.barrio.disabled], ['laureles', false]);
});

test('si la ciudad cambia antes de buscar, solo se piden los barrios de la definitiva', async () => {
  const p = await filtrosDePortales(() => conBarrios('granada'));
  // De Bancos se trae Medellín, y encima el asistente pide Cali.
  p.web.restaurarFiltrosCompatibles(new Map([['f-city', 'medellin']]));
  p.web.aplicarEstadoDeLaUrl({ filtros: { city: 'cali' } });
  p.web.traerBarrios();
  assert.deepEqual(p.barriosPedidos, ['cali']);
});

test('al entrar en Portales con una ciudad ya elegida se ofrecen sus barrios, pedidos una vez', async () => {
  const p = await abrirPanel();
  for (let vez = 0; vez < 2; vez += 1) {
    await p.web.activarPestana('bancos');
    p.elegirCiudad('medellin');
    await p.web.activarPestana('portal');
    await alLlegar();
    // Desde Bancos no viaja ningún barrio, y el desplegable se quedaba en «Elige una ciudad primero».
    assert.equal(p.barrio.options.length, 3);
  }
  assert.deepEqual(p.barriosPedidos, ['medellin']);
});

test('una ciudad sin barrios se vuelve a preguntar cuando se vuelve a elegir', async () => {
  let hay: string[] = [];
  const p = await filtrosDePortales(() => conBarrios(...hay));
  p.elegirCiudad('medellin');
  await alLlegar();
  assert.equal(p.barrio.seLee, 'Sin barrios en esta ciudad');
  hay = ['laureles'];
  p.elegirCiudad('medellin');
  await alLlegar();
  assert.equal(p.barrio.options.length, 2);
});

test('al saberse que la cuenta es gratuita el panel se rearma con lo que hay puesto', async () => {
  const p = await filtrosDePortales(() => conBarrios('belen', 'laureles'));
  p.web.aplicarEstadoDeLaUrl(enlaceConBarrio);
  p.web.traerBarrios();
  await p.web.reconstruirFiltrosConservandoValores();
  assert.deepEqual([p.ciudad.value, p.barrio.value], ['medellin', 'laureles']);

  const rearme = p.web.reconstruirFiltrosConservandoValores();
  p.barrio.value = '';
  await rearme;
  assert.deepEqual([p.ciudad.value, p.barrio.value], ['medellin', ''], 'volvió el barrio que se acababa de quitar');
  assert.deepEqual(p.barriosPedidos, ['medellin']);
});

test('si el panel se rearma tarde, no toca los filtros de la sección a la que se pasó', async () => {
  const deBancos = enCamino();
  let bancosTarda = false;
  const p = await abrirPanel({ seccion: () => (bancosTarda ? deBancos.respuesta : conCiudades('medellin', 'cali')) });
  await p.web.activarPestana('bancos');
  p.elegirCiudad('medellin');
  bancosTarda = true;
  const rearme = p.web.reconstruirFiltrosConservandoValores();

  bancosTarda = false;
  await p.web.activarPestana('portal');
  p.elegirCiudad('cali');
  await deBancos.soltar(conCiudades('medellin'));
  await rearme;
  // El listado enseñaba Cali y el panel volvía a decir Medellín.
  assert.equal(p.ciudad.value, 'cali');
});
