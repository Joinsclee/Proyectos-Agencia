/**
 * Mi Radar vive en la cuenta, y en un navegador nuevo llega con ella.
 *
 * Con la base lenta da tiempo a entrar antes en Portales, y se veía el país entero debajo de «Casa
 * en Calarcá». Mi Radar es un punto de partida: vale también si llega tarde, pero nunca le cambia
 * los filtros a quien ya eligió los suyos.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  abrirPanel, alLlegar, conCuenta, conListado, enCamino, nunca, paginaDeError,
} from './demo/panel-de-prueba.js';

type Panel = Awaited<ReturnType<typeof abrirPanel>>;

const miRadar = (city: string, ...type: string[]) => ({ complete: true as const, city, budget: '500', type });
const casasEnCalarca = () => conCuenta(miRadar('calarca', 'house'));

for (const [como, listado] of Object.entries({ 'en camino': nunca, 'a la vista': () => conListado() })) {
  test(`si la cuenta llega con el listado de Portales ${como}, se busca con Mi Radar y con lo que se traía`, async () => {
    const cuenta = enCamino();
    const p = await abrirPanel({ cuenta: () => cuenta.respuesta, listado });
    void p.ir('bancos');
    p.cambiar('f-priceMax', '300');
    void p.ir('portal');
    await alLlegar();
    assert.equal(p.busquedas.at(-1), 'tab=portal&priceMax=300');

    await cuenta.soltar(casasEnCalarca());
    const busqueda = 'tab=portal&city=calarca&type=house&priceMax=300';
    assert.equal(p.busquedas.at(-1), busqueda);
    assert.deepEqual(p.direcciones.at(-1), { busqueda, pasoNuevo: false });
  });
}

test('la cuenta que falla y llega al volver a pedirla también trae Mi Radar, haya o no uno en este navegador', async () => {
  for (const radar of [undefined, miRadar('medellin', 'house')]) {
    let respuesta = paginaDeError;
    const p = await abrirPanel({ radar, porSumar: true, cuenta: () => respuesta() });
    await p.ir('portal');
    await alLlegar();
    respuesta = casasEnCalarca;
    await p.reintentarLaCuenta();
    assert.equal(p.busquedas.at(-1), 'tab=portal&city=calarca&type=house&priceMax=500');
  }
});

const elecciones: Record<string, (p: Panel) => unknown> = {
  'eligió un filtro': (p) => p.cambiar('f-bedroomsMin', '3'),
  'está escribiendo un precio': (p) => p.cambiar('f-priceMax', '3'),
  'limpió los filtros': (p) => p.limpiar(),
  'pulsó una ciudad vecina': (p) => p.pulsarVecina('envigado'),
  'buscó desde la caja': (p) => p.buscar({ fuente: 'portal', ciudad: 'Cali' }),
  'abrió un enlace': (p) => p.abrirEnlace('?tab=portal&beds=3'),
};
for (const [que, elegir] of Object.entries(elecciones)) {
  test(`si la persona ya ${que}, la cuenta que llega después no le cambia nada`, async () => {
    const cuenta = enCamino();
    const p = await abrirPanel({ cuenta: () => cuenta.respuesta });
    await p.ir('bancos');
    p.elegirCiudad('medellin');
    await p.ir('portal');
    await elegir(p);
    await alLlegar();
    const [puesto, busquedas] = [p.puesto, p.busquedas.length];

    await cuenta.soltar(casasEnCalarca());
    assert.deepEqual([p.puesto, p.busquedas.length], [puesto, busquedas]);
  });
}

test('si al llegar la cuenta se está en otra sección, Mi Radar espera a que se vuelva a Portales', async () => {
  const cuenta = enCamino();
  const p = await abrirPanel({ cuenta: () => cuenta.respuesta });
  await p.ir('portal');
  await p.ir('bancos');
  await cuenta.soltar(casasEnCalarca());
  assert.deepEqual(p.busquedas, ['tab=portal', 'tab=bancos']);
  await p.ir('portal');
  assert.equal(p.busquedas.at(-1), 'tab=portal&city=calarca&type=house&priceMax=500');
});

test('el Mi Radar de la cuenta sustituye al que había en este navegador, entero', async () => {
  // Sin nada por sumar, el de aquí es una copia de otro día: lo pudo cambiar desde el teléfono.
  for (const porSumar of [true, undefined] as const) {
    const cuenta = enCamino();
    const p = await abrirPanel({ radar: miRadar('medellin', 'house'), porSumar, cuenta: () => cuenta.respuesta });
    await p.ir('portal');
    // Con varios tipos no se pone ninguno: el de antes tampoco se puede quedar.
    await cuenta.soltar(conCuenta(miRadar('calarca', 'house', 'apartment')));
    assert.deepEqual(p.busquedas, ['tab=portal&city=medellin&type=house&priceMax=500', 'tab=portal&city=calarca&priceMax=500']);
  }
});

const loMismo = { 'trae el mismo Mi Radar': miRadar('medellin', 'house'), 'no trae ninguno': null };
for (const [que, preferencias] of Object.entries(loMismo)) {
  test(`si la cuenta ${que}, no se repite la búsqueda`, async () => {
    const cuenta = enCamino();
    const p = await abrirPanel({ radar: miRadar('medellin', 'house'), porSumar: true, cuenta: () => cuenta.respuesta });
    await p.ir('portal');
    await cuenta.soltar(conCuenta(preferencias));
    assert.deepEqual(p.busquedas, ['tab=portal&city=medellin&type=house&priceMax=500']);
  });
}
