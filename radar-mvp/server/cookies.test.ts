/**
 * El aviso de cookies.
 *
 * Se corre el guion de verdad, sin navegador. Lo que depende de medidas (cuánto tapa en
 * un celular, que los términos abran por arriba) lo mira `e2e/radar-layout.test.ts`.
 */
import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { abrirPagina, leerPublico, type ElementoDePrueba } from './demo/pagina-de-prueba.js';

const abrirAviso = () => abrirPagina({ html: 'terminos.html', guiones: ['cookies.js'], direccion: '/terminos' });
const boton = (pagina: Awaited<ReturnType<typeof abrirAviso>>): ElementoDePrueba => {
  const uno = pagina.el('cookie-banner').querySelector('[data-cookie="si"]');
  assert.ok(uno, 'el aviso no trae su botón');
  return uno;
};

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
  const aviso = (await abrirAviso()).el('cookie-banner');
  const hoja = await leerPublico('cookies.css');
  for (const clase of new Set([aviso, ...aviso.querySelectorAll('[class]')].flatMap((e) => e.className.split(' ')))) {
    if (clase === 'sistema') continue; // La letra y los botones, que en Inicio no pone <body>.
    assert.match(hoja, new RegExp(`\\.${clase}(?![\\w-])`), `.${clase} no tiene estilo`);
  }
  assert.doesNotMatch(await leerPublico('sistema.css'), /\.cookie-/);
});

test('cookies: se acepta una vez y no se vuelve a preguntar en ninguna página', async () => {
  const pagina = await abrirAviso();
  assert.equal(pagina.focos.length, 0, 'informa: no le quita el sitio a quien ya está leyendo');
  pagina.pulsar(boton(pagina));
  assert.equal(pagina.hay('cookie-banner'), false);
  assert.match(pagina.contexto.document.cookie, /radar_cookies_v2=/);
  assert.match(pagina.contexto.document.cookie, /path=\/; max-age=15552000/);
});

test('cookies: nada de otra empresa que las ponga se carga con el aviso ni sin él', async () => {
  for (const archivo of ['ficha.js', 'mapa.js', 'index.html', 'login.html']) {
    assert.doesNotMatch(await leerPublico(archivo), /<iframe|googletagmanager|output=embed|connect\.facebook/, archivo);
  }
});
