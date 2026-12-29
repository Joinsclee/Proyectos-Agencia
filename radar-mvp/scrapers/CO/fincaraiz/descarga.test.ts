/**
 * La descarga de FincaRaíz contra un portal de mentira que contesta como el de verdad:
 * con redirecciones, con páginas vacías y con «vuelva más tarde».
 */
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, test } from 'node:test';
import { crearDescarga, type RitmoDeDescarga } from './descarga.js';

type Respuesta = (peticion: IncomingMessage, respuesta: ServerResponse) => void;

let base = '';
let responder: Respuesta = () => {};
let pedidas: string[] = [];
const portal = createServer((peticion, respuesta) => {
  pedidas.push(peticion.url ?? '');
  responder(peticion, respuesta);
});

before(async () => {
  await new Promise<void>((listo) => { portal.listen(0, '127.0.0.1', listo); });
  base = `http://127.0.0.1:${(portal.address() as AddressInfo).port}`;
});
after(() => new Promise<void>((listo) => { portal.close(() => listo()); portal.closeAllConnections(); }));
beforeEach(() => { pedidas = []; });

const SIN_ESPERAS: RitmoDeDescarga = {
  reintentoMs: 0, pausaMinimaMs: 0, pausaMaximaMs: 0, frenoMs: 0, frenosSeguidosMaximo: 3,
};
const pagina = (avisos: number, lastPage: number, total = lastPage * 21): string => {
  const data = Array.from({ length: avisos }, (_, i) => ({ id: i + 1 }));
  const props = { pageProps: { fetchResult: { searchFast: { data, paginatorInfo: { lastPage, total } } } } };
  return `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props })}</script></html>`;
};
const enviar = (respuesta: ServerResponse, cuerpo: string) => { respuesta.setHeader('content-type', 'text/html'); respuesta.end(cuerpo); };
const redirigir = (respuesta: ServerResponse, a: string) => { respuesta.writeHead(301, { location: a }); respuesta.end(); };

test('lee una página y dice cuántas hay', async () => {
  responder = (peticion, respuesta) => (peticion.url === '/venta/inmuebles/tunja/boyaca'
    ? redirigir(respuesta, '/venta/tunja/boyaca') : enviar(respuesta, pagina(21, 34, 714)));

  const leida = await crearDescarga(SIN_ESPERAS).pagina(`${base}/venta/inmuebles/tunja/boyaca`, 1);

  assert.equal(leida.estado, 'leida');
  assert.deepEqual(leida.estado === 'leida' && [leida.data.length, leida.lastPage, leida.total], [21, 34, 714]);
});

test('un lugar que el portal no conoce no se confunde con el listado de todo el país', async () => {
  // El 29/12/2026 «vereda vanguardia» llevaba a /venta: 12.900 avisos de media Colombia con esa ciudad.
  responder = (peticion, respuesta) => (peticion.url === '/venta'
    ? enviar(respuesta, pagina(21, 8871)) : redirigir(respuesta, '/venta'));

  const leida = await crearDescarga(SIN_ESPERAS).pagina(`${base}/venta/inmuebles/vereda-vanguardia`, 1);

  assert.deepEqual(leida, { estado: 'lugar-desconocido' });
  assert.equal(pedidas.length, 2, 'no es un tropiezo: no se repite');
});

test('una página vacía que según el portal debería tener avisos es una página caída', async () => {
  responder = (_, respuesta) => enviar(respuesta, pagina(0, 34));

  const leida = await crearDescarga(SIN_ESPERAS).pagina(`${base}/venta/tunja/boyaca/pagina7`, 7);

  assert.equal(leida.estado, 'caida');
  assert.equal(pedidas.length, 3, 'se intenta tres veces');
});

test('un pueblo sin avisos está vacío, no caído', async () => {
  responder = (_, respuesta) => enviar(respuesta, pagina(0, 0));

  const leida = await crearDescarga(SIN_ESPERAS).pagina(`${base}/venta/curumani/cesar`, 1);

  assert.deepEqual(leida, { estado: 'leida', data: [], lastPage: 0, total: 0 });
});

test('un tropiezo suelto se repite y no se pierde la página', async () => {
  let veces = 0;
  responder = (_, respuesta) => {
    veces += 1;
    if (veces === 1) { respuesta.statusCode = 500; respuesta.end(); return; }
    enviar(respuesta, pagina(21, 2));
  };

  assert.equal((await crearDescarga(SIN_ESPERAS).pagina(`${base}/venta/tunja/boyaca`, 1)).estado, 'leida');
});

test('si el portal pide calma, frenan todas las páginas y no solo la que lo recibió', async () => {
  let calma = false;
  const horas: number[] = [];
  responder = (_, respuesta) => {
    horas.push(Date.now());
    if (!calma) { calma = true; respuesta.statusCode = 429; respuesta.end(); return; }
    enviar(respuesta, pagina(21, 2));
  };
  const descarga = crearDescarga({ ...SIN_ESPERAS, frenoMs: 80 });

  const primera = descarga.pagina(`${base}/venta/tunja/boyaca`, 1);
  while (!calma) await new Promise((listo) => { setTimeout(listo, 2); });
  await new Promise((listo) => { setTimeout(listo, 20); });
  const segunda = descarga.pagina(`${base}/venta/tunja/boyaca/pagina2`, 2);

  assert.deepEqual([(await primera).estado, (await segunda).estado], ['leida', 'leida']);
  assert.ok(horas.slice(1).every((h) => h - horas[0]! >= 70), 'nadie vuelve a llamar antes de tiempo');
});

test('la misma negativa a varias páginas a la vez cuenta como una', async () => {
  let negativas = 0;
  responder = (_, respuesta) => {
    if (negativas < 5) { negativas += 1; respuesta.statusCode = 429; respuesta.end(); return; }
    enviar(respuesta, pagina(21, 9));
  };
  const descarga = crearDescarga({ ...SIN_ESPERAS, frenoMs: 40 });

  const leidas = await Promise.all([1, 2, 3, 4, 5].map((n) => descarga.pagina(`${base}/venta/tunja/boyaca/pagina${n}`, n)));

  assert.deepEqual(leidas.map((p) => p.estado), Array(5).fill('leida'));
});

test('lo que se espera por pedir calma el portal no gasta los intentos de la página', async () => {
  let negativas = 0;
  responder = (_, respuesta) => {
    if (negativas < 4) { negativas += 1; respuesta.statusCode = 429; respuesta.end(); return; }
    enviar(respuesta, pagina(21, 9));
  };

  const leida = await crearDescarga({ ...SIN_ESPERAS, frenosSeguidosMaximo: 6 }).pagina(`${base}/venta/tunja/boyaca`, 1);

  assert.equal(leida.estado, 'leida');
});

test('una página que siempre se niega se deja, aunque las demás sigan llegando', async () => {
  responder = (peticion, respuesta) => {
    if (peticion.url?.endsWith('pagina2')) { respuesta.statusCode = 403; respuesta.end(); return; }
    enviar(respuesta, pagina(21, 9));
  };
  const descarga = crearDescarga(SIN_ESPERAS);
  let acabada = false;

  const negada = descarga.pagina(`${base}/venta/tunja/boyaca/pagina2`, 2).finally(() => { acabada = true; });
  while (!acabada && pedidas.length < 200) await descarga.pagina(`${base}/venta/tunja/boyaca/pagina3`, 3);

  assert.ok(acabada, 'se insistía sin fin');
  assert.equal((await negada).estado, 'caida');
});

test('si el portal cierra la puerta, se deja de insistir', async () => {
  responder = (_, respuesta) => { respuesta.statusCode = 403; respuesta.end(); };
  const descarga = crearDescarga(SIN_ESPERAS);

  for (let n = 1; n <= 5; n += 1) assert.equal((await descarga.pagina(`${base}/venta/tunja/boyaca/pagina${n}`, n)).estado, 'caida');

  assert.equal(pedidas.length, 3, 'tres negativas seguidas bastan');
});
