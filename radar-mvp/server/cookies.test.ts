/**
 * El aviso de cookies y su panel.
 *
 * Se corre el guion de verdad, sin navegador. Lo que depende de medidas (cuánto tapa en
 * un celular, que los términos abran por arriba) lo mira `e2e/radar-layout.test.ts`.
 */
import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { abrirPagina, leerPublico, type ElementoDePrueba } from './demo/pagina-de-prueba.js';

async function abrirAviso() {
  const pagina = await abrirPagina({ html: 'terminos.html', guiones: ['cookies.js'], direccion: '/terminos' });
  /** Un botón o una casilla de lo que haya pintado el guion. */
  const parte = (id: 'cookie-banner' | 'cookie-panel', selector: string): ElementoDePrueba => {
    const una = pagina.el(id).querySelector(selector);
    assert.ok(una, `en #${id} no hay ${selector}`);
    return una;
  };
  return {
    ...pagina,
    parte,
    configurar: () => pagina.pulsar(parte('cookie-banner', '[data-cookie="config"]')),
    /** Lo que quedó guardado sobre el mapa: sí, no, o `null` si aún no ha decidido. */
    mapas(): boolean | null {
      const guardado = /radar_cookies_v1=([^;]*)/.exec(pagina.contexto.document.cookie)?.[1];
      return guardado ? JSON.parse(decodeURIComponent(guardado)).elecciones.mapas : null;
    },
  };
}

test('cookies: la página que carga el aviso carga también sus estilos', async () => {
  const conAviso: string[] = [];
  for (const archivo of await readdir(new URL('./public/', import.meta.url))) {
    if (!archivo.endsWith('.html')) continue;
    const html = await leerPublico(archivo);
    if (!html.includes('src="/cookies.js"')) continue;
    conAviso.push(archivo);
    assert.match(html, /<link rel="stylesheet" href="\/cookies\.css">/, `${archivo} pinta el aviso sin estilos`);
  }
  assert.deepEqual(conAviso.sort(), ['index.html', 'terminos.html']);
});

test('cookies: todo lo que se pinta tiene estilo, y su estilo está solo en su hoja', async () => {
  const pagina = await abrirAviso();
  const pintadas = (id: string) => [pagina.el(id), ...pagina.el(id).querySelectorAll('[class]')].flatMap((e) => e.className.split(' '));
  const clases = pintadas('cookie-banner');
  pagina.configurar();
  const hoja = await leerPublico('cookies.css');
  for (const clase of new Set([...clases, ...pintadas('cookie-panel')])) {
    if (clase === 'sistema') continue; // La letra y los botones, que en Inicio no pone <body>.
    assert.match(hoja, new RegExp(`\\.${clase}(?![\\w-])`), `.${clase} no tiene estilo`);
  }
  assert.doesNotMatch(await leerPublico('sistema.css'), /\.cookie-/);
});

test('cookies: aceptar y rechazar se pintan igual', async () => {
  const { parte } = await abrirAviso();
  assert.equal(parte('cookie-banner', '[data-cookie="si"]').className, parte('cookie-banner', '[data-cookie="no"]').className);
});

test('cookies: el aviso toma el foco sin mover la página', async () => {
  const pagina = await abrirAviso();
  assert.equal(pagina.focos.length, 1);
  assert.ok(pagina.el('cookie-banner').contains(pagina.focos[0].elemento));
  assert.equal(pagina.focos[0].opciones?.preventScroll, true);
});

test('cookies: «Configurar» abre el panel con el foco en lo que se puede cambiar', async () => {
  const pagina = await abrirAviso();
  pagina.configurar();
  assert.equal(pagina.activo()?.dataset.cat, 'mapas');
  assert.equal(pagina.hay('cookie-banner'), false);
});

test('cookies: Escape en el panel es cancelar, y el aviso vuelve si no había decisión', async () => {
  const pagina = await abrirAviso();
  pagina.configurar();
  pagina.tecla('Escape');
  assert.equal(pagina.hay('cookie-panel'), false);
  assert.equal(pagina.activo(), pagina.parte('cookie-banner', '[data-cookie="config"]'));
  assert.equal(pagina.mapas(), null);
});

test('cookies: con la decisión tomada, al cerrar el panel el foco vuelve a quien lo abrió', async () => {
  const pagina = await abrirAviso();
  pagina.pulsar(pagina.parte('cookie-banner', '[data-cookie="si"]'));
  const enlace = pagina.poner('<a href="#" data-cookie="abrir-preferencias">');

  pagina.pulsar(enlace);
  pagina.tecla('Escape');
  assert.equal(pagina.activo(), enlace);
  assert.equal(pagina.mapas(), true);

  pagina.pulsar(enlace);
  pagina.parte('cookie-panel', '[data-cat="mapas"]').checked = false;
  pagina.pulsar(pagina.parte('cookie-panel', '[data-cookie="guardar"]'));
  assert.equal(pagina.activo(), enlace);
  assert.equal(pagina.mapas(), false);
  assert.equal(pagina.hay('cookie-banner'), false);
});

test('cookies: lo que se teclea en el panel no le llega a la ficha de debajo', async () => {
  const pagina = await abrirAviso();
  const recibidas: string[] = [];
  pagina.contexto.document.addEventListener('keydown', (suceso: { key: string }) => recibidas.push(suceso.key));
  pagina.configurar();
  for (const tecla of ['ArrowRight', 'Tab', 'Escape']) pagina.tecla(tecla);
  assert.deepEqual(recibidas, []);

  // Con el panel cerrado, la página vuelve a recibirlas.
  pagina.poner('<button>').focus();
  pagina.tecla('ArrowRight');
  assert.deepEqual(recibidas, ['ArrowRight']);
});

test('cookies: el tabulador da la vuelta dentro del panel', async () => {
  const pagina = await abrirAviso();
  pagina.configurar();
  const [primero, ultimo] = [pagina.parte('cookie-panel', '[data-cat="mapas"]'), pagina.parte('cookie-panel', '[data-cookie="guardar"]')];
  ultimo.focus();
  assert.equal(pagina.tecla('Tab').defaultPrevented, true);
  assert.equal(pagina.activo(), primero);
  assert.equal(pagina.tecla('Tab', { shiftKey: true }).defaultPrevented, true);
  assert.equal(pagina.activo(), ultimo);
});

test('cookies: Escape rechaza desde el aviso, y fuera de él no decide por nadie', async () => {
  const pagina = await abrirAviso();
  const aviso = pagina.activo();
  pagina.poner('<button>').focus();
  pagina.tecla('Escape');
  assert.equal(pagina.mapas(), null, 'cerrar una ficha con Escape no es decidir sobre las cookies');
  assert.equal(pagina.hay('cookie-banner'), true);

  aviso?.focus();
  pagina.tecla('Escape');
  assert.equal(pagina.mapas(), false);
  assert.equal(pagina.hay('cookie-banner'), false);
});
